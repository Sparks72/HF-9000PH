/* ==========================================================================
   AudioWorklet processors (loaded from Blob URLs) and the DSP Web Worker.
   - 'hf-tap'  : copies received audio (mono, or stereo I/Q) to the DSP worker through a MessagePort
   - DSP worker: FFT (1024–32768, Hann / Blackman-Harris, averaging), CW decoder,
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
    this.n = 0; this.own = false; this.ownT = -1e9; this.catT = -1e9; this.want = -1e9; this.txL = 0; this.f = 0; this.fm = 0; this.gate = true; this.gg = 1; this.calm = 0; this.hist = []; this.er = new Float32Array(32); this.dl = new Float32Array(1024); this.dp = 0; this.sg = this.p.side || 0; this.sk = 0; this.sp = 0; this.so = new Float32Array(8192); this.hz = this.p.pitch || 700;   // break-in, see keyed()
    this.port.onmessage = e => { if ('side' in e.data) { this.sg = e.data.side; this.hz = e.data.pitch || 700; return; } if ('own' in e.data) { if (e.data.own) { this.catT = this.want = this.n; this.keyed(); } return; } Object.assign(this.p, e.data); this.key = ''; };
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
    this.fft(this.hRe, this.hIm, false); this.key = lo + '|' + hi; this.env = 0; this.hist = []; this.own = false;
  }
  /* 4.23: break-in in CW. While the operator keys, his own transmitter is 30 dB and more above the band and used to push the gain down; it came back at
     29 dB a second, so that nothing was heard for a second after every dot (measured in a user's recordings). Now: when the radio says that it transmits,
     the gain goes back to what it was before the first dot and stays there; only what is as strong as the own transmitter is muted, dot by dot. */
  tell() { if (this.own !== this.told) { this.told = this.own; if (this.port.postMessage) this.port.postMessage({ own: this.own }); } }
  keyed() {
    if (this.own) { this.ownT = this.n; return; } if (this.n - this.want > 24000) return; const h = this.hist; if (h.length < 3) return;
    let ref = 1e9, top = 0; for (let i = 0; i < h.length; i++) { if (h[i][0] < ref) ref = h[i][0]; if (i >= h.length - 14 && h[i][1] > top) top = h[i][1]; }
    if (ref <= 0 || top < ref * 6) return; this.own = true; this.tell(); this.ownT = this.n; this.txL = top * .6; this.env = ref; this.er.fill(ref);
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
    const target = .25, maxG = 4000; this.fm = 0; if (!this.own && this.n - this.want < 24000) this.keyed();
    for (let n = 0; n < B; n++) {
      const yr = this.wRe[B + n] / M, yi = this.wIm[B + n] / M; let s;
      if (p.am) { const a = Math.hypot(yr, yi); this.amDc += (a - this.amDc) * .0005; s = a - this.amDc; } else s = yr * 2;
      const as = Math.abs(s); this.f = as > this.f ? as : this.f * .993; if (this.f > this.fm) this.fm = this.f; this.n++;
      if (this.own) {
        if (this.gate) { const was = this.er[this.n / 48 + 13 & 31];   /* the gain of 19 ms ago */ if (this.f > Math.max(was * 4, this.txL * .5)) { this.gate = false; this.shut = this.n; this.calm = 0; this.er.fill(was); this.env = was; if (this.n - this.catT < 240000) this.ownT = this.n; } }
        else { this.txL += (Math.max(this.f, this.txL * .5) - this.txL) * .0002; this.calm = this.calm > 430 || this.f < this.txL * .42 ? this.calm + 1 : 0; if (this.calm > 960) this.gate = true;
          else if (this.n - this.shut > 14400 && this.n - this.catT > 19200) { this.own = false; this.want = -1e9; } }   /* closed for longer than a dash, and the radio is receiving: that is a station, not we */
        if (this.n - this.ownT > 72000) { this.own = false; this.gate = true; }
      } else this.gate = true;
      if (this.gate) { this.env = as > this.env ? this.env + (as - this.env) * .02 : this.env * .99993; if (this.n % 48 === 0) this.er[this.n / 48 & 31] = this.env; }
      let v = s * Math.min(maxG, target / (this.env + 1e-9)); v = v > 1 ? 1 : v < -1 ? -1 : v;
      this.gg += ((this.gate ? 1 : 0) - this.gg) * (this.gate ? .01 : .05); const old = this.dl[this.dp + 352 & 1023]; this.dl[this.dp] = v; this.dp = this.dp + 1 & 1023; v = this.gg < 1e-4 ? 0 : old * this.gg;   /* 14 ms late, so that the gate is closed before the dot comes, and before the crack of the T/R switch ahead of it. It was 5 ms in 4.23: a user recorded a click at every dot */
      /* sidetone: sounds while the own transmitter is heard, 5 ms soft edges. On its own output: never in the CW reader, the recording or the radio */
      this.sk += (this.own && !this.gate && this.calm < 48 ? 1 : -1) / 240; this.sk = this.sk < 0 ? 0 : this.sk > 1 ? 1 : this.sk; this.sp += 2 * Math.PI * this.hz / fs; if (this.sp > 6.283185307) this.sp -= 6.283185307; this.so[this.ow] = this.sk && this.sg ? this.sg * (.5 - .5 * Math.cos(Math.PI * this.sk)) * Math.sin(this.sp) : 0;
      this.out[this.ow] = v; this.ow = (this.ow + 1) & 8191; this.on++;
    }
    this.tell(); if (!this.own) { this.hist.push([this.env, this.fm]); if (this.hist.length > 30) this.hist.shift(); }
  }
  process(inputs, outputs) {
    const inp = inputs[0], y = outputs[0][0], z = outputs[1] && outputs[1][0]; if (!y) return true;
    const I = inp && inp[0], Q = inp && (inp[1] || inp[0]);
    for (let i = 0; i < y.length; i++) {
      if (I) { this.inI[this.fill] = I[i]; this.inQ[this.fill] = Q[i]; if (++this.fill === this.B) { this.block(); this.fill = 0; } }
      if (this.on > 0) { y[i] = this.out[this.or]; if (z) z[i] = this.so[this.or]; this.or = (this.or + 1) & 8191; this.on--; } else y[i] = 0;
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
// ---------------- CW decoder. Looks at the last seconds as a whole, five times a second: finds the exact note (±120 Hz around the pitch),
// listens through a filter as narrow as the speed allows, measures level, noise and speed, and prints only what is clearly Morse.
// The rules for dots, dashes and gaps are those of the flow chart in N. Kyriazis, "Morse decoding", Wireless World, February 1981, pp. 44-46, as in Paul's
// morse1981: a mark over 2 units is a dash, a gap of 4 units ends a word, marks and gaps under half a unit are interference and count to their
// surroundings, a mark over 8 units is a carrier and starts afresh. One difference: a letter ends after 2 units, not 1.5, because fading stretches the gaps.
const MORSE = {'.-':'A','-...':'B','-.-.':'C','-..':'D','.':'E','..-.':'F','--.':'G','....':'H','..':'I','.---':'J','-.-':'K','.-..':'L','--':'M','-.':'N','---':'O','.--.':'P','--.-':'Q','.-.':'R','...':'S','-':'T','..-':'U','...-':'V','.--':'W','-..-':'X','-.--':'Y','--..':'Z','-----':'0','.----':'1','..---':'2','...--':'3','....-':'4','.....':'5','-....':'6','--...':'7','---..':'8','----.':'9','-..-.':'/','..--..':'?','-...-':'=','.-.-.-':'.','--..--':',','.-.-.':'<AR>','...-.-':'<SK>','-.--.':'<KN>','.-...':'<AS>','-....-':'-','.----.':'’','---...':':','.--.-.':'@','.-.-':'Ä','---.':'Ö','..--':'Ü','----':'CH'};
const cw = { on: true, pitch: 700, bw: 250, auto: true, wpmFixed: 20, sql: 1, key: false, dit: 60, conf: [], text: '', level: 0, tune: 0, sent: 0 };
const CH = .004, CN = 1500, cR = new Float32Array(CN), cI = new Float32Array(CN);   // 6 s in steps of 4 ms
let cn = 0, cph = 0, ca = 0, cb = 0, cc = 0, da = 0, db_ = 0, cHop = 0, cHann = null, cDone = 0, cSpace = true, cLast = 0, cRun = 0, cK = 0, cPitch = 0, cTail = 0;   // cTail: ms by which a slowly dying tone lengthens the marks and shortens the gaps; below 0: a slowly rising one does the opposite
// Paul's rules, from his morse1981: a lost speed, noise or a note beside the pitch turn into E, T and I. They wait here until another letter shows that
// somebody is really sending. Of four or more in a row only real words (IT, TIE, TEE ...) and those that touch another letter are printed (SEE, EI9X, THAT).
const ETI = ['IT', 'TIE', 'TEE', 'TIT', 'EI'], junk = w => w.length > 3 || w === 'EEE' || w === 'TTT' || w === 'III';
let cDits = []; let cHold = '', cHoldT = 0, cHold0 = 0, cReal = -1e9;
const cPrint = s => { cw.text += s[0] === ' ' && (!cw.text || cw.text.endsWith(' ')) ? s.slice(1) : s; };
function cwPut(t, at) {
  if (t === ' ') { if (cHold) { if (!cHold.endsWith(' ')) cHold += ' '; } else if (cw.text && !cw.text.endsWith(' ')) cw.text += ' '; return; }
  if (t === 'E' || t === 'I' || t === 'T') { if (!cHold) { cHold0 = at; if (cw.text.endsWith(' ') || !cw.text) cHold = ' '; } cHold += t; cHoldT = at; if (cHold.length > 60) cHold = cHold.slice(0, 5) + cHold.slice(-50); return; }
  if (cHold) cwFree(true); cReal = at; if (t) cPrint(t);
}
function cwFree(real) {
  const h = cHold, few = h.replace(/ /g, '').length < 4, p = h.split(' '); cHold = '';
  if (few) { if (real || cHold0 - cReal < 750) cPrint(h); return; }
  const a = p.shift(), z = p.length ? p.pop() : ''; if (a && !junk(a)) cPrint(a); cPrint(' ');
  if (real || cHold0 - cReal < 750) for (const w of p) if (ETI.includes(w)) cPrint(w + ' ');
  if (z && (real ? !junk(z) : ETI.includes(z))) cPrint(z);
}
function cwReset() { cDits = []; cw.show = 0; cHold = ''; cReal = -1e9; cTail = 0; cLast = 0; cw.conf = []; cn = 0; cDone = 0; cRun = 0; cSpace = true; cR.fill(0); cI.fill(0); cw.level = 0; cw.key = false; }
function cwFeed(x) {
  if (!cw.on) return; if (cPitch !== cw.pitch) { cPitch = cw.pitch; cwReset(); }
  // every step weighs 8 ms of sound with a rounded window: a strong station 250 Hz or more away does not get in
  if (cHop !== Math.round(fs * CH)) { cHop = Math.round(fs * CH); cHann = new Float32Array(cHop).map((v, i) => .5 - .5 * Math.cos(Math.PI * (i + .5) / cHop)); }
  const hop = cHop, w = 2 * Math.PI * cw.pitch / fs, k0 = Math.cos(w), k1 = Math.sin(w); let c = Math.cos(cph), s = Math.sin(cph);
  for (let i = 0; i < x.length; i++) {
    const h0 = cHann[cc], xc = x[i] * c, xs = x[i] * s; ca += xc * (1 - h0); cb -= xs * (1 - h0); da += xc * h0; db_ -= xs * h0; const t = c * k0 - s * k1; s = s * k0 + c * k1; c = t;
    if (++cc >= hop) { const j = cn % CN; cR[j] = ca / hop; cI[j] = cb / hop; ca = da; cb = db_; da = db_ = cc = 0; cn++; if (++cRun >= 50) { cRun = 0; cwRead(false); } }
  }
  cph = Math.atan2(s, c);
}
/** level of the note df Hz from the pitch, through a window of W steps, for the last n steps */
function cwEnv(df, W, n) {
  const e = new Float32Array(n), re = new Float32Array(n), im = new Float32Array(n), a = -2 * Math.PI * df * CH; let sr = 0, si = 0; const h = W >> 1;
  for (let i = 0; i < n; i++) { const g = cn - n + i, j = g % CN, p = a * (g % 250000), c = Math.cos(p), s = Math.sin(p); re[i] = cR[j] * c - cI[j] * s; im[i] = cR[j] * s + cI[j] * c; }
  for (let i = 0; i < n + h; i++) { if (i < n) { sr += re[i]; si += im[i]; } if (i >= W) { sr -= re[i - W]; si -= im[i - W]; } if (i >= h) e[i - h] = Math.sqrt(sr * sr + si * si) / W; }
  return e;
}
function cwRead(end) {
  if (cw.conf.length && cn - cLast > 1000) cw.conf = [];   // nothing for 4 s: no confidence to show
  if (cHold && cn - cHoldT > 625) cwFree(false);   // 2.5 s without a real letter
  const n = Math.min(cn, CN); if (n < 200) return; const W = Math.max(4, Math.min(14, Math.round(.62 * cw.dit / 4)));
  // the exact note: where the peaks stand out most
  let bk = cK, bv = 0; for (let k = -13; k <= 13; k++) { const e = cwEnv(k * 10, 10, n); let v = 0; for (let i = 0; i < n; i += 2) { const p = e[i] * e[i]; v += p * p; } v *= Math.exp(-k * k / 144); if (k === cK) v *= 1.15; if (v > bv) { bv = v; bk = k; } } cK = bk;
  const e = cwEnv(cK * 10, W, n), side = [-190, -140, 140, 190].map(d => cwEnv(cK * 10 + d, W, n));
  // local top of the signal (follows fading) and the noise below it
  const R = Math.round(7 * cw.dit / 4), top = new Float32Array(n), dq = []; for (let i = 0, j = 0; i < n; i++) { for (; j < Math.min(n, i + R + 1); j++) { while (dq.length && e[dq[dq.length - 1]] <= e[j]) dq.pop(); dq.push(j); } while (dq[0] < i - R) dq.shift(); top[i] = e[dq[0]]; }
  const srt = Float32Array.from(e).sort(), med = srt[n >> 1]; const low = srt[Math.floor(n * .97)] * 0.01; let nz = Math.max(low, srt[Math.floor(n * .3)] * 1.25), on = new Uint8Array(n);
  for (let it = 0; it < 3; it++) { let q = 0, m = 0; for (let i = 0; i < n; i++) { const th = Math.max(.48 * top[i] + .12 * nz, 1.9 * nz); on[i] = e[i] > th ? 1 : 0; if (!on[i] && e[i] < .4 * top[i] + nz) { q += e[i]; m++; } } if (m > 20) nz = Math.max(low, q / m); }
  // marks and gaps; specks and nicks much shorter than a dot are filled in
  let seg = []; const build = () => { seg = []; let a = 0; for (let i = 1; i <= n; i++) if (i === n || on[i] !== on[a]) { seg.push([on[a], a, i - a]); a = i; } };
  const tiny = Math.max(2, .5 * cw.dit / 4 + Math.min(0, cTail / 4)); build(); for (const v of [0, 1]) { for (let i = 1; i < seg.length - 1; i++) if (seg[i][0] === v && seg[i][2] < (v ? tiny : Math.max(2, (.5 * cw.dit - Math.max(0, cTail)) / 4))) on.fill(1 - v, seg[i][1], seg[i][1] + seg[i][2]); build(); }
  const marks = seg.filter((s, i) => s[0] && i > 0 && i < seg.length - 1);
  // speed: the dot length that fits marks (1, 3) and gaps (1, 3, 7) best
  // (a strong station counts for more than the noise before it)
  let lm = 1e-12; for (const s of seg) { if (s[0]) { let q = 0; for (let i = s[1]; i < s[1] + s[2]; i++) q += e[i]; s[3] = q / s[2]; } else s[3] = 0; if (s[3] > lm) lm = s[3]; } for (let i = 1; i < seg.length - 1; i++) if (!seg[i][0]) seg[i][3] = Math.min(seg[i - 1][3], seg[i + 1][3]); for (const s of seg) s[3] = (s[3] / lm) ** 2;
  const fit = (d, a = 0, b = n, tl = cTail) => { let s = 0, m = 0; for (let i = 1; i < seg.length - 1; i++) { if (seg[i][1] + seg[i][2] <= a || seg[i][1] >= b) continue; const r = Math.max(.05, (seg[i][2] * 4 + (seg[i][0] ? -tl : tl)) / d), l = seg[i][0] ? Math.min(Math.abs(Math.log(r)), Math.abs(Math.log(r / 3))) : Math.min(Math.abs(Math.log(r)), Math.abs(Math.log(r / 3)), r > 5 ? 0 : 9); const wt = (seg[i][0] ? (seg[i][2] > 250 ? 0 : 1) : r > 5 ? 0 : .7) * seg[i][3]; s += wt * Math.min(1, l * l * 9); m += wt; } return m ? s / m : 1; };
  // d: length of a dot; t: how long the tone lingers. The usual speeds are taken for likely when there are only dots so far
  let err = 1, bt = cTail; if (marks.length >= 4) {
    // two answers: the note starts at once and may linger (t >= 0), or it swells up slowly, so that marks come short and gaps long (t < 0; some microphones).
    // The second is taken only when the first does not fit
    const best = [[9, cw.dit, cTail, 1], [9, cw.dit, cTail, 1]]; for (let d = cw.auto ? 22 : 1200 / cw.wpmFixed; d < 165; d *= 1.045) { const p = cw.auto ? .1 * Math.min(1, Math.abs(Math.log(d / cw.dit))) + .18 * Math.log(d / 60) ** 2 : 0; for (let q = -3; q < 5; q++) { const t = q * .15 * d, f = fit(d, 0, n, t), v = f + p + .015 * Math.abs(q), b = best[q < 0 ? 1 : 0]; if (v < b[0]) { b[0] = v; b[1] = d; b[2] = t; b[3] = f; } } if (!cw.auto) break; }
    const slow = marks.length >= 8 && best[0][3] > 0.12 && best[1][3] < 0.45 * best[0][3], bd = best[slow ? 1 : 0][1]; bt = best[slow ? 1 : 0][2];
    cw.dit += (bd - cw.dit) * (Math.abs(Math.log(bd / cw.dit)) > .3 ? 1 : .5); cTail += (bt - cTail) * .5;
  } if (!cw.auto) cw.dit = 1200 / cw.wpmFixed; err = fit(cw.dit);
  // is it Morse? level of the marks over the noise, and over the notes beside it (a crackle is as strong there)
  const stat = (a, b) => { let m = 0, l = 0, sd = 0, k = 0, o = 0; for (const s of marks) if (s[1] + s[2] > a && s[1] < b) { let q = 0, w = 0; for (let i = s[1]; i < s[1] + s[2]; i++) { q += e[i]; for (const z of side) w += z[i] / 4; } l += q / s[2]; sd += w / s[2]; o += (q / s[2]) / (w / s[2] + 1e-12) > 1.8 ? 1 : 0; k++; } return { k, l: k ? l / k / (nz + 1e-12) : 0, c: k ? l / (sd + 1e-12) : 0, o: k ? o / k : 0 }; };
  const all = stat(0, n); cw.level = Math.min(1, Math.max(0, Math.log10(all.l + 1e-9) / 1.5)); cw.tune = Math.max(-1, Math.min(1, cK / 8)); cw.key = !!on[n - 1];
  const d = cw.dit / 4, tl = cTail / 4, start = cn - n, good = (a, b) => { if (Math.abs(cK) > 12) return false;   /* the note is outside the range: print nothing rather than nonsense */ const s = stat(a - 45 * d, b + 25 * d), o = stat(a, b); return s.k >= 3 && s.l > 3 * cw.sql && s.c > 2.2 && s.o > .7 && fit(cw.dit, a - 45 * d, b + 25 * d) < .33 && o.l > .62 * s.l && o.c > 2.2; };   // and the letter itself as strong as its neighbours
  let sym = '', s0 = 0; 
  for (let i = 0; i < seg.length; i++) {
    const [v, a, len] = seg[i], abs = start + a; if (v) { if (abs < cDone || i === 0) { sym = ''; continue; } if (i === seg.length - 1) break; if (len > 8 * d + tl) { sym = ''; cDone = abs + len; continue; } if (!sym) s0 = a; sym += len > 2 * d + tl ? '-' : '.'; continue; }
    if (!sym) { if (!cSpace && cDone && abs + len >= cDone + 4 * d - tl && start + a <= cDone + 1) { cwPut(' '); cSpace = true; } continue; }
    if (len < 2 * d - tl) continue; if (i === seg.length - 1 && len < 26 && !end) break;   // wait until the letter is certainly over
    if (good(s0, a)) { const t = MORSE[sym] || (sym.length > 7 ? '' : '·'); if (cLast && start + s0 - cLast > 4 * d - tl && !cSpace) cwPut(' '); cwPut(t, start + s0); cSpace = false; cLast = abs; let q = 0; if (sym.length > 2 && t && t !== '·') { cDits.push(cw.dit); if (cDits.length > 9) cDits.shift(); cw.show = cDits.slice().sort((a, b) => a - b)[cDits.length >> 1]; }   /* 4.23: the speed of letters that were really read; noise alone gave some 48 WPM */ cw.conf.push(Math.max(0, 1 - err * 2)); if (cw.conf.length > 20) cw.conf.shift(); cDone = abs; }
    else if (n - a > 500) cDone = abs;   // two seconds old and still not Morse: forget it
    else break;
    sym = '';
  }
}
// ---------------- levels, replay ring and recording
const REPLAY = 48000 * 30; let rring = new Float32Array(REPLAY), rr = 0, rec = null, lvlT = 0, peak = 0, sq = 0, cnt = 0, clip = false;
let port = null;
onmessage = e => {
  const m = e.data;
  if (m.port) { port = m.port; port.onmessage = ev => pcm(ev.data); return; }
  if (m.t === 'cfg') { if (m.N) N = m.N; if (m.win) win = m.win; if (m.avg != null) avg = m.avg; if (m.lps) lps = m.lps; if (m.frozen != null) frozen = m.frozen; acc = null; }
  if (m.t === 'cw') Object.assign(cw, m.cfg);
  if (m.aud) { m.aud.onmessage = ev => { if (iq) sound(ev.data.d); }; return; }
  if (m.t === 'cwclear') { cw.text = ''; cw.sent = 0; cHold = ''; }
  if (m.t === 'replay') { const out = new Float32Array(REPLAY); out.set(rring.subarray(rr)); out.set(rring.subarray(0, rr), REPLAY - rr); postMessage({ t: 'replay', d: out, fs }, [out.buffer]); }
  if (m.t === 'clip') { const n = Math.min(REPLAY, Math.round(m.secs * fs)), out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = rring[(rr - n + i + REPLAY) % REPLAY]; postMessage({ t: 'clip', d: out, fs }, [out.buffer]); }
  if (m.t === 'recStart') rec = [];
  if (m.t === 'recStop') { const total = rec ? rec.reduce((a, b) => a + b.length, 0) : 0, out = new Int16Array(total); let o = 0; for (const b of rec || []) { out.set(b, o); o += b.length; } rec = null; postMessage({ t: 'rec', d: out, fs }, [out.buffer]); }
};
/** what the operator hears: for the CW reader, the replay and the recording. In I/Q mode it comes from the PC receiver, not from the radio's raw band signal */
function sound(x) {
  for (let i = 0; i < x.length; i++) { rring[rr] = x[i]; rr = (rr + 1) % REPLAY; }
  if (rec) { const q = new Int16Array(x.length); for (let i = 0; i < x.length; i++) q[i] = Math.max(-1, Math.min(1, x[i])) * 32767; rec.push(q); }
  cwFeed(x);
}
function pcm(m) {
  fs = m.fs; iq = m.st; const d = m.d, per = m.st ? 2 : 1, n = d.length / per, mono = new Float32Array(n), M = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const l = d[i * per], r = m.st ? d[i * per + 1] : 0;
    ring[2 * rp] = l; ring[2 * rp + 1] = r; rp = (rp + 1) % M; mono[i] = l;
    const a = Math.abs(l); if (a > peak) peak = a; sq += l * l; cnt++; if (a >= .99) clip = true;
  }
  if (!iq) sound(mono);
  since += n; const hop = fs / lps;
  if (since >= hop && !frozen) { since = 0; spectrum(); }
  lvlT += n; if (lvlT > fs / 20) {
    const conf = cw.conf.length ? 1 - cw.conf.reduce((a, b) => a + (1 - b), 0) / cw.conf.length : 0;
    const newText = cw.text.slice(cw.sent); cw.sent = cw.text.length;
    postMessage({ t: 'lvl', peak, rms: Math.sqrt(sq / Math.max(1, cnt)), clip, cw: { text: newText, wpm: !cw.auto ? cw.wpmFixed : cw.show ? 1200 / cw.show : 0, level: cw.level, tune: cw.tune, conf, key: cw.key } });
    lvlT = 0; peak = 0; sq = 0; cnt = 0; clip = false;
  }
}
`;
