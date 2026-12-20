/* ==========================================================================
   AudioWorklet processors (loaded from Blob URLs) and the DSP Web Worker.
   - 'hf-tap'  : copies received audio (mono, or stereo I/Q) to the DSP worker through a MessagePort
   - DSP worker: FFT (1024–32768, Hann / Blackman-Harris, averaging), Goertzel CW decoder,
                 level meters, 30-second replay buffer and WAV recording
   ========================================================================== */

export const TAP_WORKLET = `
class HfTap extends AudioWorkletProcessor {
  constructor() { super(); this.port.onmessage = e => { if (e.data.port) this.out = e.data.port; if ('stereo' in e.data) this.stereo = e.data.stereo; }; this.buf = new Float32Array(4096); this.n = 0; this.stereo = false; }
  process(inputs) {
    const inp = inputs[0]; if (!inp || !inp[0]) return true;
    const L = inp[0], R = inp[1] || inp[0], st = this.stereo, per = st ? 2 : 1;
    for (let i = 0; i < L.length; i++) {
      if (st) { this.buf[this.n++] = L[i]; this.buf[this.n++] = R[i]; } else this.buf[this.n++] = L[i];
      if (this.n >= 2048 * per) { if (this.out) this.out.postMessage({ t: 'pcm', d: this.buf.slice(0, this.n), st, fs: sampleRate }); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('hf-tap', HfTap);
`;

/* 'hf-rxdsp': receive-audio processing done in the computer, for radios that cannot do it
   themselves over CAT (e.g. QMX). Order: noise blanker → automatic notch → noise reduction → AGC → squelch.
   Every stage is real signal processing on the radio's USB audio; nothing is synthesised. */
export const RXDSP_WORKLET = `
class RxDsp extends AudioWorkletProcessor {
  constructor(opt) {
    super();
    this.p = Object.assign({ nb: false, nbLevel: .5, anf: false, nr: false, nrLevel: .5, agc: 'off', sql: 0 }, (opt && opt.processorOptions) || {});
    this.port.onmessage = e => Object.assign(this.p, e.data);
    const fs = sampleRate; this.fs = fs;
    // noise blanker: 1 ms look-ahead delay line, blank 2 ms around an impulse
    this.nbD = new Float32Array(64); this.nbI = 0; this.nbAvg = 1e-4; this.nbHold = 0; this.nbG = 1;
    // LMS automatic notch: 64 taps, 32-sample decorrelation delay
    this.L = 64; this.D = 32; this.w = new Float32Array(this.L); this.hist = new Float32Array(256); this.hi = 0;
    // spectral noise reduction: 512-point frames, 50 % overlap, sqrt-Hann windows
    this.N = 512; this.H = 256; this.win = new Float32Array(this.N); for (let i = 0; i < this.N; i++) this.win[i] = Math.sqrt(.5 - .5 * Math.cos(2 * Math.PI * i / this.N));
    this.inB = new Float32Array(this.N); this.outB = new Float32Array(this.N); this.fill = 0; this.outQ = new Float32Array(4096); this.qr = 0; this.qw = this.H; this.qn = this.H;
    this.re = new Float32Array(this.N); this.im = new Float32Array(this.N); this.Ps = new Float32Array(this.N / 2 + 1); this.Nz = new Float32Array(this.N / 2 + 1).fill(1e-9); this.G = new Float32Array(this.N / 2 + 1).fill(1); this.Mc = new Float32Array(this.N / 2 + 1).fill(Infinity); this.Mp = new Float32Array(this.N / 2 + 1).fill(Infinity); this.frames = 0;
    this.rev = new Uint16Array(this.N); for (let i = 0, b = Math.log2(this.N); i < this.N; i++) { let r = 0; for (let k = 0; k < b; k++) r |= ((i >> k) & 1) << (b - 1 - k); this.rev[i] = r; }
    // AGC and squelch
    this.env = 1e-4; this.hang = 0; this.agcG = 1; this.sqRms = 0; this.sqOpen = 0; this.sqHang = 0; this.sqG = 1;
  }
  fft(re, im, inv) {
    const n = re.length, rev = this.rev;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let s = 2; s <= n; s <<= 1) { const h = s >> 1, a = (inv ? 2 : -2) * Math.PI / s;
      for (let k = 0; k < h; k++) { const c = Math.cos(a * k), si = Math.sin(a * k);
        for (let i = k; i < n; i += s) { const j = i + h, tr = re[j] * c - im[j] * si, ti = re[j] * si + im[j] * c; re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti; } } }
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  nrFrame() {
    const N = this.N, re = this.re, im = this.im, B = N / 2, lv = this.p.nrLevel;
    for (let i = 0; i < N; i++) { re[i] = this.inB[i] * this.win[i]; im[i] = 0; }
    this.fft(re, im, false);
    const over = 1 + lv * 3, floor = Math.pow(10, -(6 + lv * 18) / 20);
    if (this.frames > 0 && this.frames % 160 === 0) { for (let k = 0; k <= B; k++) { this.Nz[k] = 2 * Math.min(this.Mp[k], this.Mc[k]); this.Mp[k] = this.Mc[k]; this.Mc[k] = Infinity; } }
    for (let k = 0; k <= B; k++) {
      const P = re[k] * re[k] + im[k] * im[k];
      this.Ps[k] = .7 * this.Ps[k] + .3 * P;
      // noise floor by minimum statistics: the lowest smoothed power seen over the last 0.85–1.7 s, corrected for its bias
      if (this.Ps[k] < this.Mc[k]) this.Mc[k] = this.Ps[k];
      if (this.frames < 24) this.Nz[k] = this.frames === 0 ? this.Ps[k] : Math.min(this.Nz[k], this.Ps[k] * 2);
      let g = 1 - over * this.Nz[k] / (this.Ps[k] + 1e-20); g = Math.max(floor, g);
      this.G[k] = g > this.G[k] ? .5 * this.G[k] + .5 * g : .85 * this.G[k] + .15 * g;
    }
    for (let k = 0; k <= B; k++) { const g = (this.G[Math.max(0, k - 1)] + this.G[k] * 2 + this.G[Math.min(B, k + 1)]) / 4; re[k] *= g; im[k] *= g; if (k > 0 && k < B) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    this.fft(re, im, true); this.frames++;
    for (let i = 0; i < N; i++) this.outB[i] += re[i] * this.win[i];
    for (let i = 0; i < this.H; i++) { this.outQ[this.qw] = this.outB[i]; this.qw = (this.qw + 1) & 4095; this.qn++; }
    this.outB.copyWithin(0, this.H); this.outB.fill(0, N - this.H);
    this.inB.copyWithin(0, this.H); this.fill = N - this.H;
  }
  process(inputs, outputs) {
    const x = inputs[0] && inputs[0][0], y = outputs[0][0]; if (!y) return true;
    if (!x) { y.fill(0); return true; }
    const p = this.p, fs = this.fs;
    const aAvg = 1 - Math.exp(-1 / (.05 * fs)), nbThr = 12 - p.nbLevel * 9;
    const dec = { F: .05, M: .3, S: 1.2 }[p.agc] || .3, hangN = { F: 0, M: .25 * fs, S: .5 * fs }[p.agc] || 0;
    const aAtt = 1 - Math.exp(-1 / (.002 * fs)), aDec = 1 - Math.exp(-1 / (dec * fs)), target = .25, maxG = 316;   // +50 dB
    const sqThr = Math.pow(10, (-85 + p.sql * 70) / 20), aSq = 1 - Math.exp(-1 / (.02 * fs));
    for (let i = 0; i < y.length; i++) {
      let v = x[i];
      // 1. noise blanker
      if (p.nb) {
        const a = Math.abs(v); const old = this.nbD[this.nbI]; this.nbD[this.nbI] = v; this.nbI = (this.nbI + 1) & 63; v = old;
        if (a > this.nbAvg * nbThr && a > 1e-3) this.nbHold = Math.round(.002 * fs) + 64; else this.nbAvg += (a - this.nbAvg) * aAvg;
        const tg = this.nbHold > 0 ? 0 : 1; if (this.nbHold > 0) this.nbHold--; this.nbG += (tg - this.nbG) * (tg ? .02 : .5); v *= this.nbG;
      }
      // 2. automatic notch (LMS predictor removes steady carriers, keeps speech)
      if (p.anf) {
        const L = this.L, h = this.hist; h[this.hi] = v; let yp = 0, pw = 1e-6;
        for (let k = 0; k < L; k++) { const s = h[(this.hi - this.D - k) & 255]; yp += this.w[k] * s; pw += s * s; }
        const e = v - yp, mu = .02 / pw;
        for (let k = 0; k < L; k++) this.w[k] = this.w[k] * .99995 + mu * e * h[(this.hi - this.D - k) & 255];
        this.hi = (this.hi + 1) & 255; v = e;
      }
      // 3. spectral noise reduction (fixed 256-sample latency)
      if (p.nr) {
        this.inB[this.fill++] = v; if (this.fill === this.N) this.nrFrame();
        if (this.qn > 0) { v = this.outQ[this.qr]; this.qr = (this.qr + 1) & 4095; this.qn--; } else v = 0;
      } else if (this.fill) { this.fill = 0; this.inB.fill(0); this.outB.fill(0); this.qr = 0; this.qw = this.H; this.qn = this.H; this.outQ.fill(0); }
      // 4. AGC (peak envelope, fast attack, hang, mode-dependent decay)
      if (p.agc !== 'off') {
        const a = Math.abs(v);
        if (a > this.env) { this.env += (a - this.env) * aAtt; this.hang = hangN; } else if (this.hang > 0) this.hang--; else this.env += (a - this.env) * aDec;
        const g = Math.min(maxG, target / Math.max(this.env, 1e-6)); this.agcG += (g - this.agcG) * .01; v *= this.agcG;
        if (v > .98) v = .98; else if (v < -.98) v = -.98;
      }
      // 5. squelch (opens on level, 300 ms hang)
      if (p.sql > .001) {
        this.sqRms += (x[i] * x[i] - this.sqRms) * aSq; const lvl = Math.sqrt(this.sqRms);
        if (lvl > sqThr * 1.25) { this.sqOpen = 1; this.sqHang = .3 * fs; } else if (lvl < sqThr) { if (this.sqHang > 0) this.sqHang--; else this.sqOpen = 0; }
        this.sqG += (this.sqOpen - this.sqG) * .003; v *= this.sqG;
      }
      y[i] = v;
    }
    return true;
  }
}
registerProcessor('hf-rxdsp', RxDsp);
`;

/* 'hf-iqrx': the PC receiver for I/Q mode (same method as Radio Room). In I/Q mode the QMX sends the whole 48 kHz band
   (left = I, right = Q) and no demodulated audio. This mixes the station on the dial down to 0 Hz, filters it to the
   mode's passband with an overlap-save FFT filter (1025 taps), demodulates (SSB/CW: real part, AM: envelope) and applies AGC. */
export const IQRX_WORKLET = `
class IqRx extends AudioWorkletProcessor {
  constructor(opt) {
    super();
    this.p = Object.assign({ offset: 12000, lo: 300, hi: 2700, shift: 0, am: false }, (opt && opt.processorOptions) || {});
    this.port.onmessage = e => { Object.assign(this.p, e.data); this.key = ''; };
    const B = 1024, M = 2048; this.B = B; this.M = M;
    this.inI = new Float32Array(B); this.inQ = new Float32Array(B); this.fill = 0;
    this.hRe = new Float32Array(M); this.hIm = new Float32Array(M); this.wRe = new Float32Array(M); this.wIm = new Float32Array(M);
    this.histRe = new Float32Array(B); this.histIm = new Float32Array(B);
    this.out = new Float32Array(8192); this.or = 0; this.ow = B; this.on = B;   // one block of latency
    this.ph = 0; this.env = 0; this.amDc = 0; this.key = ''; this.dcI = 0; this.dcQ = 0;
    this.rev = new Uint16Array(M); for (let i = 0, b = Math.log2(M); i < M; i++) { let r = 0; for (let k = 0; k < b; k++) r |= ((i >> k) & 1) << (b - 1 - k); this.rev[i] = r; }
    this.cs = new Float32Array(M / 2); this.sn = new Float32Array(M / 2); for (let i = 0; i < M / 2; i++) { this.cs[i] = Math.cos(-2 * Math.PI * i / M); this.sn[i] = Math.sin(-2 * Math.PI * i / M); }
  }
  fft(re, im, inv) {
    const n = this.M, rev = this.rev;
    for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let size = 2; size <= n; size <<= 1) { const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let k = 0; k < half; k++) { const wr = this.cs[k * step], wi = inv ? -this.sn[k * step] : this.sn[k * step], a = i + k, b = a + half;
        const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } }
  }
  design() {
    const M = this.M, L = 1025, mid = (L - 1) / 2, fs = sampleRate, lo = this.p.lo, hi = this.p.hi, fc = (lo + hi) / 2, cut = (hi - lo) / 2;
    this.hRe.fill(0); this.hIm.fill(0);
    for (let n = 0; n < L; n++) {
      const m = n - mid, sinc = m === 0 ? 2 * cut / fs : Math.sin(2 * Math.PI * cut * m / fs) / (Math.PI * m);
      const w = .42 - .5 * Math.cos(2 * Math.PI * n / (L - 1)) + .08 * Math.cos(4 * Math.PI * n / (L - 1)), h = sinc * w, a = 2 * Math.PI * fc * m / fs;
      this.hRe[n] = h * Math.cos(a); this.hIm[n] = h * Math.sin(a);
    }
    this.fft(this.hRe, this.hIm, false); this.key = lo + '|' + hi; this.env = 0;
  }
  block() {
    const B = this.B, M = this.M, p = this.p, fs = sampleRate;
    if (this.key !== p.lo + '|' + p.hi) this.design();
    this.wRe.set(this.histRe, 0); this.wIm.set(this.histIm, 0);
    const step = -2 * Math.PI * (p.offset + p.shift) / fs; let ph = this.ph;
    for (let n = 0; n < B; n++) {
      this.dcI += (this.inI[n] - this.dcI) * .0005; this.dcQ += (this.inQ[n] - this.dcQ) * .0005;   // remove the DC spike at the centre
      const x = this.inI[n] - this.dcI, y = this.inQ[n] - this.dcQ, c = Math.cos(ph), s = Math.sin(ph);
      const re = x * c - y * s, im = x * s + y * c; this.wRe[B + n] = re; this.wIm[B + n] = im; this.histRe[n] = re; this.histIm[n] = im; ph += step;
    }
    this.ph = ph % (2 * Math.PI);
    this.fft(this.wRe, this.wIm, false);
    for (let k = 0; k < M; k++) { const a = this.wRe[k], b = this.wIm[k], hr = this.hRe[k], hi = this.hIm[k]; this.wRe[k] = a * hr - b * hi; this.wIm[k] = a * hi + b * hr; }
    this.fft(this.wRe, this.wIm, true);
    const target = .25, maxG = 4000;
    for (let n = 0; n < B; n++) {
      const yr = this.wRe[B + n] / M, yi = this.wIm[B + n] / M; let s;
      if (p.am) { const a = Math.hypot(yr, yi); this.amDc += (a - this.amDc) * .0005; s = a - this.amDc; } else s = yr * 2;
      const as = Math.abs(s); this.env = as > this.env ? this.env + (as - this.env) * .02 : this.env * .99993;
      let v = s * Math.min(maxG, target / (this.env + 1e-9)); v = v > 1 ? 1 : v < -1 ? -1 : v;
      this.out[this.ow] = v; this.ow = (this.ow + 1) & 8191; this.on++;
    }
  }
  process(inputs, outputs) {
    const inp = inputs[0], y = outputs[0][0]; if (!y) return true;
    const I = inp && inp[0], Q = inp && (inp[1] || inp[0]);
    for (let i = 0; i < y.length; i++) {
      if (I) { this.inI[this.fill] = I[i]; this.inQ[this.fill] = Q[i]; if (++this.fill === this.B) { this.block(); this.fill = 0; } }
      if (this.on > 0) { y[i] = this.out[this.or]; this.or = (this.or + 1) & 8191; this.on--; } else y[i] = 0;
    }
    return true;
  }
}
registerProcessor('hf-iqrx', IqRx);
`;

export const DSP_WORKER = `
let fs = 48000, N = 8192, win = 'blackman', avg = .55, lps = 20, ring = new Float32Array(65536 * 2), rp = 0, since = 0, iq = false, frozen = false;
let acc = null, tw = null, rev = null, wnd = null, curN = 0, curWin = '';
function prep() {
  if (curN === N && curWin === win) return; curN = N; curWin = win;
  tw = new Float32Array(N); for (let i = 0; i < N / 2; i++) { tw[2 * i] = Math.cos(-2 * Math.PI * i / N); tw[2 * i + 1] = Math.sin(-2 * Math.PI * i / N); }
  rev = new Uint32Array(N); const bits = Math.log2(N); for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
  wnd = new Float32Array(N); let sum = 0;
  for (let i = 0; i < N; i++) { const x = 2 * Math.PI * i / (N - 1); wnd[i] = win === 'hann' ? .5 - .5 * Math.cos(x) : .35875 - .48829 * Math.cos(x) + .14128 * Math.cos(2 * x) - .01168 * Math.cos(3 * x); sum += wnd[i]; }
  for (let i = 0; i < N; i++) wnd[i] /= sum / N;
  acc = null;
}
function fft(re, im) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= N; size <<= 1) { const half = size >> 1, step = N / size;
    for (let i = 0; i < N; i += size) for (let k = 0; k < half; k++) { const wr = tw[2 * k * step], wi = tw[2 * k * step + 1], a = i + k, b = a + half;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } }
}
function spectrum() {
  prep(); const re = new Float32Array(N), im = new Float32Array(N), M = ring.length / 2;
  for (let i = 0; i < N; i++) { const k = ((rp - N + i) % M + M) % M; re[i] = ring[2 * k] * wnd[i]; im[i] = iq ? ring[2 * k + 1] * wnd[i] : 0; }
  fft(re, im);
  const L = iq ? N : N / 2, out = new Float32Array(L);
  if (!acc || acc.length !== L) acc = new Float32Array(L).fill(-140);
  for (let i = 0; i < L; i++) {
    const j = iq ? (i + N / 2) % N : i;   // I/Q: put negative frequencies on the left
    const p = (re[j] * re[j] + im[j] * im[j]) / (N * N) + 1e-20, db = 10 * Math.log10(p) + (iq ? 0 : 6);
    acc[i] = acc[i] * avg + db * (1 - avg); out[i] = acc[i];
  }
  postMessage({ t: 'spec', db: out, fs, iq, N }, [out.buffer]);
}
// ---------------- CW decoder (Goertzel tone detector, adaptive threshold, timing classifier)
const MORSE = {'.-':'A','-...':'B','-.-.':'C','-..':'D','.':'E','..-.':'F','--.':'G','....':'H','..':'I','.---':'J','-.-':'K','.-..':'L','--':'M','-.':'N','---':'O','.--.':'P','--.-':'Q','.-.':'R','...':'S','-':'T','..-':'U','...-':'V','.--':'W','-..-':'X','-.--':'Y','--..':'Z','-----':'0','.----':'1','..---':'2','...--':'3','....-':'4','.....':'5','-....':'6','--...':'7','---..':'8','----.':'9','-..-.':'/','..--..':'?','-...-':'=','.-.-.-':'.','--..--':',','.-.-.':'<AR>','...-.-':'<SK>','-.--.':'<KN>','.-...':'<AS>'};
const cw = { on: true, pitch: 700, bw: 250, auto: true, wpmFixed: 20, nf: 1e-4, pk: 1e-3, key: false, dur: 0, sym: '', dit: 60, conf: [], text: '', blockN: 0, buf: null, bi: 0, hop: 0, level: 0, tune: 0, sent: 0 };
function goertzel(x, f, n) { const k = 2 * Math.cos(2 * Math.PI * f / fs); let s1 = 0, s2 = 0; for (let i = 0; i < n; i++) { const s = x[i] + k * s1 - s2; s2 = s1; s1 = s; } return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)) / n; }
function cwBlock(x) {
  const stepMs = 1000 * x.length / fs;
  const m = goertzel(x, cw.pitch, x.length), lo = goertzel(x, cw.pitch - Math.max(60, cw.bw / 3), x.length), hi = goertzel(x, cw.pitch + Math.max(60, cw.bw / 3), x.length);
  cw.tune = (hi - lo) / (m + lo + hi + 1e-9);
  if (m < cw.nf) cw.nf = m; else cw.nf += (m - cw.nf) * 0.002;
  if (m > cw.pk) cw.pk = m; else cw.pk -= (cw.pk - cw.nf) * 0.0025;
  const snr = cw.pk / (cw.nf + 1e-12); cw.level = Math.min(1, Math.max(0, Math.log10(snr) / 2));
  const span = cw.pk - cw.nf, on = cw.nf + span * .55, off = cw.nf + span * .35;
  const valid = snr > 3.2;
  let key = cw.key; if (!cw.key && valid && m > on) key = true; else if (cw.key && (m < off || !valid)) key = false;
  if (key !== cw.key) {
    const d = cw.dur;
    if (cw.key) { // mark ended
      if (d >= 8) { const isDah = d > 2 * cw.dit; cw.sym += isDah ? '-' : '.'; cw.conf.push(Math.min(1, Math.abs(Math.log(d / (2 * cw.dit))) / 0.9));
        if (cw.auto) cw.dit = cw.dit * .82 + (isDah ? d / 3 : d) * .18; cw.dit = Math.min(240, Math.max(20, cw.dit)); }
    } else if (d > 2.2 * cw.dit && cw.sym) { emit(); if (d > 5.5 * cw.dit) cw.text += ' '; }
    cw.key = key; cw.dur = 0;
  }
  cw.dur += stepMs;
  if (!cw.key && cw.sym && cw.dur > 3 * cw.dit) emit();
  if (!cw.key && cw.dur > 6 * cw.dit && cw.text.length && cw.text[cw.text.length - 1] !== ' ' && cw.dur - stepMs <= 6 * cw.dit) cw.text += ' ';
  if (!cw.auto) cw.dit = 1200 / cw.wpmFixed;
}
function emit() { cw.text += MORSE[cw.sym] || (cw.sym.length > 7 ? '' : '·'); cw.sym = ''; if (cw.conf.length > 40) cw.conf.splice(0, cw.conf.length - 40); }
function cwFeed(mono) {
  if (!cw.on) return;
  const n = Math.round(fs * .006); if (!cw.buf || cw.buf.length !== n) { cw.buf = new Float32Array(n); cw.bi = 0; }
  for (let i = 0; i < mono.length; i++) { cw.buf[cw.bi++] = mono[i]; if (cw.bi >= n) { cwBlock(cw.buf); cw.bi = 0; } }
}
// ---------------- levels, replay ring and recording
const REPLAY = 48000 * 30; let rring = new Float32Array(REPLAY), rr = 0, rec = null, lvlT = 0, peak = 0, sq = 0, cnt = 0, clip = false;
let port = null;
onmessage = e => {
  const m = e.data;
  if (m.port) { port = m.port; port.onmessage = ev => pcm(ev.data); return; }
  if (m.t === 'cfg') { if (m.N) N = m.N; if (m.win) win = m.win; if (m.avg != null) avg = m.avg; if (m.lps) lps = m.lps; if (m.frozen != null) frozen = m.frozen; acc = null; }
  if (m.t === 'cw') Object.assign(cw, m.cfg);
  if (m.t === 'cwclear') { cw.text = ''; cw.sent = 0; }
  if (m.t === 'replay') { const out = new Float32Array(REPLAY); out.set(rring.subarray(rr)); out.set(rring.subarray(0, rr), REPLAY - rr); postMessage({ t: 'replay', d: out, fs }, [out.buffer]); }
  if (m.t === 'recStart') rec = [];
  if (m.t === 'recStop') { const total = rec ? rec.reduce((a, b) => a + b.length, 0) : 0, out = new Int16Array(total); let o = 0; for (const b of rec || []) { out.set(b, o); o += b.length; } rec = null; postMessage({ t: 'rec', d: out, fs }, [out.buffer]); }
};
function pcm(m) {
  fs = m.fs; iq = m.st; const d = m.d, per = m.st ? 2 : 1, n = d.length / per, mono = new Float32Array(n), M = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const l = d[i * per], r = m.st ? d[i * per + 1] : 0;
    ring[2 * rp] = l; ring[2 * rp + 1] = r; rp = (rp + 1) % M; mono[i] = l;
    const a = Math.abs(l); if (a > peak) peak = a; sq += l * l; cnt++; if (a >= .99) clip = true;
    rring[rr] = l; rr = (rr + 1) % REPLAY;
  }
  if (rec) { const q = new Int16Array(n); for (let i = 0; i < n; i++) q[i] = Math.max(-1, Math.min(1, mono[i])) * 32767; rec.push(q); }
  cwFeed(mono);
  since += n; const hop = fs / lps;
  if (since >= hop && !frozen) { since = 0; spectrum(); }
  lvlT += n; if (lvlT > fs / 20) {
    const conf = cw.conf.length ? 1 - cw.conf.reduce((a, b) => a + (1 - b), 0) / cw.conf.length : 0;
    const newText = cw.text.slice(cw.sent); cw.sent = cw.text.length;
    postMessage({ t: 'lvl', peak, rms: Math.sqrt(sq / Math.max(1, cnt)), clip, cw: { text: newText, wpm: 1200 / cw.dit, level: cw.level, tune: cw.tune, conf, key: cw.key } });
    lvlT = 0; peak = 0; sq = 0; cnt = 0; clip = false;
  }
}
`;
