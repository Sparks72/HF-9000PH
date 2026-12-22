/* ==========================================================================
   RTTY DSP CORE – taken unchanged from "RTTY Station for QMX" (DJ0CU),
   github.com/Sparks72/RTTY-Station-for-QMX: Baudot encoder, decimator,
   decoders (Normal / Flutter / Plain / Narrow) with AFC, ATC, auto baud and
   the noise probes the squelch uses. No DOM.
   ========================================================================== */

const TWO_PI = Math.PI * 2;
const BAUDS = [45.45, 50, 75, 100, 110, 150, 200, 300];
const SHIFTS = [170, 200, 425, 450, 850];

// ITA2 / US-TTY Baudot. Index = 5-bit code, bit 0 sent first.
const LTRS = ['\0','E','\n','A',' ','S','I','U','\r','D','R','J','N','F','C','K','T','Z','L','W','H','Y','P','Q','O','B','G','\x0e','M','X','V','\x0f'];
const FIGS = ['\0','3','\n','-',' ','\x07','8','7','\r','$','4',"'",',','!',':','(','5','"',')','2','#','6','0','1','9','?','&','\x0e','.','/',';','\x0f'];
const B_LTRS = 31, B_FIGS = 27;
const L_MAP = {}, F_MAP = {};
LTRS.forEach((c, i) => { if (/^[A-Z]$/.test(c)) L_MAP[c] = i; });
FIGS.forEach((c, i) => { if (/^[0-9\-'$!:(")#?&.\/;,]$/.test(c)) F_MAP[c] = i; });

class BaudotEncoder {
  constructor(usos = true) { this.usos = usos; this.state = 'L'; }
  reset() { this.state = 'L'; }
  encode(ch) {
    ch = ch.toUpperCase(); const out = [];
    if (ch === '\n') { out.push(8, 2); return out; }
    if (ch === ' ') { out.push(4); if (this.usos) this.state = 'L'; return out; }
    if (ch in L_MAP) { if (this.state !== 'L') { out.push(B_LTRS); this.state = 'L'; } out.push(L_MAP[ch]); return out; }
    if (ch in F_MAP) { if (this.state !== 'F') { out.push(B_FIGS); this.state = 'F'; } out.push(F_MAP[ch]); return out; }
    return out;
  }
}
// One char's codes -> list of {mark, bits, tag}
function codesToItems(codes, stopBits, tag) {
  const it = [];
  codes.forEach((c, j) => {
    const start = { mark: false, bits: 1 }; if (j === 0 && tag != null) start.tag = tag; it.push(start);
    for (let b = 0; b < 5; b++) it.push({ mark: !!((c >> b) & 1), bits: 1 });
    it.push({ mark: true, bits: stopBits });
  });
  return it;
}

// Low-pass + decimate to ~8 kHz
class Decimator {
  constructor(srIn, target = 8000) {
    this.D = Math.max(1, Math.round(srIn / target)); this.fs = srIn / this.D;
    const N = this.D === 1 ? 1 : this.D * 16 + 1; this.N = N;
    const h = new Float32Array(N), fc = 3500 / srIn, M = (N - 1) / 2; let sum = 0;
    for (let n = 0; n < N; n++) {
      const x = n - M; const sinc = x === 0 ? 2 * fc : Math.sin(TWO_PI * fc * x) / (Math.PI * x);
      const w = N === 1 ? 1 : 0.42 - 0.5 * Math.cos(TWO_PI * n / (N - 1)) + 0.08 * Math.cos(2 * TWO_PI * n / (N - 1));
      h[n] = sinc * w; sum += h[n];
    }
    for (let n = 0; n < N; n++) h[n] /= sum;
    this.h = h; this.buf = new Float32Array(2 * N); this.p = 0; this.c = 0;
  }
  process(x) {
    const out = new Float32Array(Math.ceil(x.length / this.D) + 1); let k = 0;
    const N = this.N, h = this.h, b = this.buf, D = this.D;
    for (let i = 0; i < x.length; i++) {
      b[this.p] = x[i]; b[this.p + N] = x[i]; this.p = (this.p + 1) % N;
      if (++this.c >= D) { this.c = 0; let acc = 0; const p = this.p; for (let j = 0; j < N; j++) acc += h[j] * b[p + j]; out[k++] = acc; }
    }
    return out.subarray(0, k);
  }
}

// Decoder engine types
const ENGINE_KINDS = {
  normal:  { label: 'Normal',  len: 1.0, atc: true, pkA: 0.25, pkD: 16, nfD: 48 },
  flutter: { label: 'Flutter', len: 0.55, atc: true, pkA: 0.15, pkD: 4, nfD: 12 },
  plain:   { label: 'Plain (no ATC)', len: 1.0, atc: false },
  narrow:  { label: 'Narrow', len: 1.3, atc: true, pkA: 0.25, pkD: 16, nfD: 48 },
};

class Engine {
  constructor(ch, kind, idx) { this.ch = ch; this.kind = kind; this.idx = idx; this.p = ENGINE_KINDS[kind] || ENGINE_KINDS.normal; this.reset(); }
  reset() {
    const spb = this.ch.spb, p = this.p;
    this.L = Math.max(4, Math.min(this.ch.R - 2, Math.round(p.len * spb)));
    this.smi = this.smq = this.ssi = this.ssq = 0; this.filled = 0; this.m = this.s = 0;
    this.mPk = this.sPk = 0; this.mNf = this.sNf = 0;
    this.aPkA = 1 / Math.max(1, (p.pkA || 0.25) * spb); this.aPkD = 1 / ((p.pkD || 16) * spb); this.aNfD = 1 / ((p.nfD || 48) * spb);
    this.prevD = 0; this.state = 0; this.t = 0; this.next = 0; this.bit = 0; this.code = 0; this.cl = 0;
    this.shift = 'L'; this.lastCR = false;
    if (this.stopRate === undefined) { this.stopRate = 0; this.clar = 0; this.score = 0; }
  }
  step(i, M) {
    const c = this.ch, L = this.L;
    this.smi += c.mi[i]; this.smq += c.mq[i]; this.ssi += c.si[i]; this.ssq += c.sq[i];
    if (this.filled >= L) { const j = (i - L) & M; this.smi -= c.mi[j]; this.smq -= c.mq[j]; this.ssi -= c.si[j]; this.ssq -= c.sq[j]; }
    else this.filled++;
    const m = Math.hypot(this.smi, this.smq) / L, s = Math.hypot(this.ssi, this.ssq) / L;
    this.m = m; this.s = s;
    let d;
    if (this.p.atc && c.atc) {
      const a = this.aPkA;
      this.mPk += (m - this.mPk) * (m > this.mPk ? a : this.aPkD);
      this.sPk += (s - this.sPk) * (s > this.sPk ? a : this.aPkD);
      this.mNf += (m - this.mNf) * (m < this.mNf ? a : this.aNfD);
      this.sNf += (s - this.sNf) * (s < this.sNf ? a : this.aNfD);
      const mc = Math.min(Math.max(m, this.mNf), this.mPk), sc = Math.min(Math.max(s, this.sNf), this.sPk);
      const mA = this.mPk - this.mNf, sA = this.sPk - this.sNf;
      d = (mc - this.mNf) * mA - (sc - this.sNf) * sA - 0.25 * (mA * mA - sA * sA);
    } else d = m - s;

    if (this.state === 0) {
      if (this.prevD > 0 && d <= 0 && this.filled >= L) { this.state = 1; this.t = 0; this.next = 0.5 * c.spb; this.bit = -1; this.code = 0; this.cl = 0; this.clMin = 1; this.sig = 0; this.sM = 0; this.nM = 0; this.sS = 0; this.nS = 0; this.mOnS = 0; this.sOnM = 0; this.startAt = c.nSamp; }
    } else {
      this.t++;
      if (this.t >= this.next) {
        const cb = Math.abs(m - s) / (m + s + 1e-12); this.cl += cb; if (cb < this.clMin) this.clMin = cb; this.sig += Math.max(m, s); if (d > 0) { this.sM += m; this.sOnM += s; this.nM++; } else { this.sS += s; this.mOnS += m; this.nS++; }
        if (this.bit === -1) { if (d > 0) this.state = 0; else { this.bit = 0; this.next += c.spb; } }
        else if (this.bit < 5) { if (d > 0) this.code |= 1 << this.bit; this.bit++; this.next += c.spb; }
        else { this.state = 0; this.key = this.nM && this.nS ? Math.min((this.sM / this.nM) / (this.mOnS / this.nS + 1e-12), (this.sS / this.nS) / (this.sOnM / this.nM + 1e-12)) : 0; c.emit(this, this.code, d > 0, this.cl / 7, this.clMin, c.noiseRef > 0 ? (this.nM && this.nS ? Math.min(this.sM / this.nM, this.sS / this.nS) : 0) / c.noiseRef * Math.sqrt(this.L / (c.pL || this.L)) : 99); }
      }
    }
    this.prevD = d;
  }
}

class Channel {
  constructor(fs, o = {}) {
    this.fs = fs; this.center = o.center ?? 1500; this.shift = o.shift ?? 170; this.baud = o.baud ?? 45.45;
    this.rev = !!o.rev; this.base = o.base ?? 0; this.front = null; this.afc = o.afc !== false; this.atc = o.atc !== false; this.usos = o.usos !== false;
    this.autoBaud = !!o.autoBaud; this.onChar = o.onChar || null; this.onBaud = o.onBaud || null; this.scopeOn = !!o.scope;
    this.R = 1024; while (this.R < fs / 30) this.R <<= 1;   // ring long enough for 1.3 bit at 45 Bd
    this.mi = new Float32Array(this.R); this.mq = new Float32Array(this.R); this.si = new Float32Array(this.R); this.sq = new Float32Array(this.R);
    this.idx = 0; this.pm = 0; this.ps = 0;
    this.spb = fs / this.baud; this.engines = []; this.setEngines(o.engines || ['normal']);
    this.afcAnchor = this.center; this.afcRange = o.afcRange ?? 100; this.afcBlock = Math.round(fs / 8); this.afcN = 0;
    this.aMr = this.aMi = this.aSr = this.aSi = 0; this.pmr = this.pmi = this.psr = this.psi = 0;
    this.abSums = [0, 0, 0, 0]; this.abFilled = 0; this.abSign = 0; this.abRun = 0; this.abN = 0; this.runs = [];
    this.scope = new Float32Array(2048); this.scopeW = 0; this.scN = 1e-9; this.scPh = 0;
    this.extra = {}; this.nSamp = 0; this.lastOk = -1e9;
    // noise reference: two probe filters 3.5 x shift either side of the signal; the quieter one is the noise level
    this.probe = o.probe !== false; this.pr = [new Float32Array(this.R), new Float32Array(this.R), new Float32Array(this.R), new Float32Array(this.R)];
    this.ps2 = [0, 0, 0, 0]; this.pph = [0, 0]; this.pL = 0; this.pFilled = 0; this.noiseRef = 0;
  }
  setEngines(kinds) { this.engines = kinds.map((k, i) => new Engine(this, k, i)); }
  setBaud(b) { this.baud = b; this.spb = this.fs / b; this.engines.forEach(e => e.reset()); }
  tune(center) { this.center = center; this.afcAnchor = center; }
  markFreq() { return this.center + (this.rev ? -1 : 1) * this.shift / 2; }
  spaceFreq() { return this.center - (this.rev ? -1 : 1) * this.shift / 2; }
  emit(e, code, ok, q, qmin = q, snr = 99) {
    e.stopRate += ((ok ? 1 : 0) - e.stopRate) * 0.08;
    e.clar += (q - e.clar) * 0.12;
    e.score = e.stopRate * e.clar;
    const cont = e.lastStop != null && (e.startAt - e.lastStop) < 2.0 * this.spb && (e.startAt - e.lastStop) >= 0;
    if (!ok) { e.lastStop = null; return; }
    e.lastStop = this.nSamp;
    if (q > 0.5) this.lastOk = this.nSamp;
    const wasCR = e.lastCR; e.lastCR = false; let ch = null;
    if (code === B_LTRS) e.shift = 'L';
    else if (code === B_FIGS) e.shift = 'F';
    else if (code === 0) { }
    else if (code === 8) { ch = '\n'; e.lastCR = true; }
    else if (code === 2) { if (!wasCR) ch = '\n'; }
    else { ch = (e.shift === 'L' ? LTRS : FIGS)[code]; if (code === 4 && this.usos) e.shift = 'L'; if (ch === '\x07') ch = null; }
    if (this.onChar) this.onChar(this, e.idx, ch, q, qmin, cont, snr, e.key);
  }
  // x = real audio, or I with y = Q for complex (I/Q) input. Tones are mixed at (freq - base).
  process(x, y) {
    const M = this.R - 1, mi = this.mi, mq = this.mq, si = this.si, sq = this.sq;
    let wM = TWO_PI * (this.markFreq() - this.base) / this.fs, wS = TWO_PI * (this.spaceFreq() - this.base) / this.fs;
    const engines = this.engines, nE = engines.length;
    for (let n = 0; n < x.length; n++) {
      const v = x[n], u = y ? y[n] : 0;
      this.pm += wM; if (this.pm > TWO_PI) this.pm -= TWO_PI; else if (this.pm < 0) this.pm += TWO_PI;
      this.ps += wS; if (this.ps > TWO_PI) this.ps -= TWO_PI; else if (this.ps < 0) this.ps += TWO_PI;
      this.nSamp++;
      const i = this.idx;
      const cm = Math.cos(this.pm), sm = Math.sin(this.pm), cs = Math.cos(this.ps), ss = Math.sin(this.ps);
      mi[i] = v * cm + u * sm; mq[i] = u * cm - v * sm;
      si[i] = v * cs + u * ss; sq[i] = u * cs - v * ss;
      if (this.probe) this.probeStep(v, u, i, M);
      for (let k = 0; k < nE; k++) engines[k].step(i, M);
      if (this.afcStep()) { wM = TWO_PI * (this.markFreq() - this.base) / this.fs; wS = TWO_PI * (this.spaceFreq() - this.base) / this.fs; }
      if (this.autoBaud) this.autoBaudStep(i, M);
      if (this.scopeOn && (n & 1)) this.scopeStep();
      this.idx = (i + 1) & M;
    }
  }
  probeStep(v, u, i, M) {
    const e = this.engines[0]; if (!e) return;
    const L = e.L, P = this.pr, a = this.ps2;
    if (L !== this.pL) { this.pL = L; this.pFilled = 0; a[0] = a[1] = a[2] = a[3] = 0; }
    for (let k = 0; k < 2; k++) {
      const f = this.center + (k ? 3.5 : -3.5) * this.shift - this.base;
      this.pph[k] += TWO_PI * f / this.fs; if (this.pph[k] > TWO_PI) this.pph[k] -= TWO_PI; else if (this.pph[k] < 0) this.pph[k] += TWO_PI;
      const c = Math.cos(this.pph[k]), s = Math.sin(this.pph[k]), re = v * c + u * s, im = u * c - v * s;
      a[2 * k] += re; a[2 * k + 1] += im;
      if (this.pFilled >= L) { const j = (i - L) & M; a[2 * k] -= P[2 * k][j]; a[2 * k + 1] -= P[2 * k + 1][j]; }
      P[2 * k][i] = re; P[2 * k + 1][i] = im;
    }
    if (this.pFilled < L) { this.pFilled++; return; }
    const n = Math.min(Math.hypot(a[0], a[1]), Math.hypot(a[2], a[3])) / L;
    this.noiseRef += (n - this.noiseRef) * (this.noiseRef === 0 ? 1 : 1 / (40 * this.spb));
  }
  afcStep() {
    const e = this.engines[0]; if (!e || e.filled < e.L) return false;
    const zr = e.smi, zi = e.smq, yr = e.ssi, yi = e.ssq;
    if (e.m > 2 * e.s) { this.aMr += zr * this.pmr + zi * this.pmi; this.aMi += zi * this.pmr - zr * this.pmi; }
    else if (e.s > 2 * e.m) { this.aSr += yr * this.psr + yi * this.psi; this.aSi += yi * this.psr - yr * this.psi; }
    this.pmr = zr; this.pmi = zi; this.psr = yr; this.psi = yi;
    if (++this.afcN < this.afcBlock) return false;
    this.afcN = 0; let changed = false;
    if (this.afc && e.clar > 0.4 && this.nSamp - this.lastOk < this.fs * 0.6) {
      const mM = Math.hypot(this.aMr, this.aMi), mS = Math.hypot(this.aSr, this.aSi);
      let err = 0, w = 0;
      if (mM > 0) { err += Math.atan2(this.aMi, this.aMr) * mM; w += mM; }
      if (mS > 0) { err += Math.atan2(this.aSi, this.aSr) * mS; w += mS; }
      if (w > 0) {
        err = err / w * this.fs / TWO_PI;
        const nc = Math.min(this.afcAnchor + this.afcRange, Math.max(this.afcAnchor - this.afcRange, this.center + Math.max(-3, Math.min(3, 0.3 * err))));
        if (Math.abs(nc - this.center) > 1e-3) { this.center = nc; changed = true; }
      }
    }
    this.aMr = this.aMi = this.aSr = this.aSi = 0;
    return changed;
  }
  autoBaudStep(i, M) {
    const L = Math.max(4, Math.round(this.fs / this.shift)), a = this.abSums;
    a[0] += this.mi[i]; a[1] += this.mq[i]; a[2] += this.si[i]; a[3] += this.sq[i];
    if (this.abFilled >= L) { const j = (i - L) & M; a[0] -= this.mi[j]; a[1] -= this.mq[j]; a[2] -= this.si[j]; a[3] -= this.sq[j]; }
    else { this.abFilled++; return; }
    const mf = Math.hypot(a[0], a[1]), sf = Math.hypot(a[2], a[3]);
    const c = (mf - sf) / (mf + sf + 1e-12);
    let sg = this.abSign; if (c > 0.3) sg = 1; else if (c < -0.3) sg = -1;
    this.abRun++;
    if (sg !== this.abSign) { if (this.abSign !== 0) this.runs.push({ len: this.abRun, mark: this.abSign > 0 }); this.abSign = sg; this.abRun = 0; }
    if (++this.abN >= this.fs * 2) {
      this.abN = 0;
      if (this.runs.length > 400) this.runs = this.runs.slice(-400);
      if (this.runs.length >= 60) {
        const b = estimateBaud(this.runs, this.fs);
        if (b && b !== this.baud) { this.setBaud(b); this.runs = []; if (this.onBaud) this.onBaud(this, b); }
      }
    }
  }
  scopeStep() {
    const e = this.engines[0]; if (!e) return;
    this.scN = Math.max(this.scN * 0.9997, e.m, e.s);
    this.scPh += 0.9; if (this.scPh > TWO_PI) this.scPh -= TWO_PI;
    const w = this.scopeW; this.scope[w] = e.m / this.scN * Math.cos(this.scPh); this.scope[w + 1] = e.s / this.scN * Math.sin(this.scPh);
    this.scopeW = (w + 2) & 2047;
  }
}

// I/Q front end: shift one frequency to 0 Hz and decimate (two-stage moving average).
class IQFront {
  constructor(fsIn, D, f) {
    this.fsIn = fsIn; this.D = D; this.fs = fsIn / D;
    this.b1r = new Float64Array(D); this.b1i = new Float64Array(D); this.b2r = new Float64Array(D); this.b2i = new Float64Array(D);
    this.p = 0; this.c = 0; this.s1r = this.s1i = this.s2r = this.s2i = 0; this.pr = 1; this.pi = 0; this.n = 0;
    this.setFreq(f);
  }
  setFreq(f) { this.f = f; const w = -TWO_PI * f / this.fsIn; this.wr = Math.cos(w); this.wi = Math.sin(w); }
  process(I, Q) {
    const D = this.D, len = Math.ceil(I.length / D) + 1, or = new Float32Array(len), oi = new Float32Array(len), g = 1 / (D * D);
    let k = 0;
    for (let i = 0; i < I.length; i++) {
      const a = I[i], b = Q[i], pr = this.pr, pi = this.pi;
      const xr = a * pr - b * pi, xi = a * pi + b * pr;
      this.pr = pr * this.wr - pi * this.wi; this.pi = pr * this.wi + pi * this.wr;
      if ((++this.n & 1023) === 0) { const m = Math.hypot(this.pr, this.pi); this.pr /= m; this.pi /= m; }
      const p = this.p;
      this.s1r += xr - this.b1r[p]; this.s1i += xi - this.b1i[p]; this.b1r[p] = xr; this.b1i[p] = xi;
      this.s2r += this.s1r - this.b2r[p]; this.s2i += this.s1i - this.b2i[p]; this.b2r[p] = this.s1r; this.b2i[p] = this.s1i;
      this.p = p + 1 === D ? 0 : p + 1;
      if (++this.c >= D) { this.c = 0; or[k] = this.s2r * g; oi[k] = this.s2i * g; k++; }
    }
    return { re: or.subarray(0, k), im: oi.subarray(0, k) };
  }
}
// Listen audio from complex baseband: shift the wanted signal to +shift Hz, keep 300-2700 Hz (upper sideband only), output real audio.
class SsbMon {
  constructor(fs) {
    this.fs = fs; const N = 97, M = 48, fc = 1250 / fs; this.N = N;
    this.hr = new Float32Array(N); this.hi = new Float32Array(N); let sum = 0; const h = new Float32Array(N);
    for (let n = 0; n < N; n++) { const x = n - M; h[n] = (x === 0 ? 2 * fc : Math.sin(TWO_PI * fc * x) / (Math.PI * x)) * (0.42 - 0.5 * Math.cos(TWO_PI * n / (N - 1)) + 0.08 * Math.cos(2 * TWO_PI * n / (N - 1))); sum += h[n]; }
    for (let n = 0; n < N; n++) { const a = TWO_PI * 1500 * (n - M) / fs; this.hr[n] = h[n] / sum * Math.cos(a); this.hi[n] = h[n] / sum * Math.sin(a); }
    this.br = new Float32Array(2 * N); this.bi = new Float32Array(2 * N); this.p = 0; this.ph = 0;
  }
  process(re, im, shift) {
    const out = new Float32Array(re.length), N = this.N, w = TWO_PI * shift / this.fs;
    for (let i = 0; i < re.length; i++) {
      const c = Math.cos(this.ph), s = Math.sin(this.ph); this.ph += w; if (this.ph > TWO_PI) this.ph -= TWO_PI; else if (this.ph < -TWO_PI) this.ph += TWO_PI;
      const zr = re[i] * c - im[i] * s, zi = re[i] * s + im[i] * c;
      this.br[this.p] = zr; this.br[this.p + N] = zr; this.bi[this.p] = zi; this.bi[this.p + N] = zi; this.p = (this.p + 1) % N;
      let yr = 0; const p = this.p;
      for (let k = 0; k < N; k++) yr += this.hr[N - 1 - k] * this.br[p + k] - this.hi[N - 1 - k] * this.bi[p + k];
      out[i] = 2 * yr;
    }
    return out;
  }
}

function estimateBaud(runs, fs) {
  let best = null, bestErr = 1e9;
  for (const b of BAUDS) {
    const spb = fs / b; let err = 0, n = 0, short = 0;
    for (const r of runs) {
      const q = r.len / spb;
      if (q < 0.6) { short++; continue; }
      if (q > 7.6) continue;
      let e = Math.abs(q - Math.round(q));
      if (r.mark) { const e2 = Math.abs(q - 0.5 - Math.round(q - 0.5)); if (e2 < e) e = e2; }
      err += e; n++;
    }
    if (n < 20 || short / runs.length > 0.15) continue;
    err /= n;
    if (err < bestErr) { bestErr = err; best = b; }
  }
  return bestErr < 0.17 ? best : null;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -TWO_PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < h; k++) {
        const a = i + k, b = a + h;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

const CALL_RE = /^(?:[A-Z]{1,2}[0-9]|[0-9][A-Z][0-9]?|[A-Z][0-9][A-Z]?[0-9]?)[A-Z0-9]*[A-Z](?:\/[A-Z0-9]{1,4})?$/;
function isCall(w) { return w.length >= 3 && w.length <= 12 && /[0-9]/.test(w) && /[A-Z]/.test(w) && CALL_RE.test(w) && !/^[0-9]+[A-Z]{1,2}$/.test(w) && !/^(5NN|5N9)$/.test(w); }
function findCall(text) {
  const t = text.toUpperCase();
  let m = t.match(/\bDE\s+([A-Z0-9\/]{3,12})\b(?![\s\S]*\bDE\s+[A-Z0-9\/]{3,12})/);
  if (m && isCall(m[1])) return m[1];
  const counts = {};
  for (const w of t.split(/[^A-Z0-9\/]+/)) if (isCall(w)) counts[w] = (counts[w] || 0) + 1;
  let best = '', bc = 0; for (const k in counts) if (counts[k] > bc) { bc = counts[k]; best = k; }
  return bc >= 2 ? best : '';
}
export { TWO_PI, BAUDS, SHIFTS, LTRS, FIGS, B_LTRS, B_FIGS, BaudotEncoder, codesToItems, Decimator, ENGINE_KINDS, Engine, Channel, IQFront, SsbMon, estimateBaud, fft, isCall, findCall };
