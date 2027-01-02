/* ==========================================================================
   SpectrumAnalyser – turns FFT frames from the DSP worker (or the IC-7300's own
   scope data) into the display trace and waterfall lines, maps them onto RF
   frequency for the selected mode, and handles click-to-tune.
   Sources, always labelled on screen:
     RADIO-NATIVE SPECTRUM  scope data sent by the radio over CAT (IC-7300 27 00)
     USB I/Q SPECTRUM       genuine I/Q from the radio's USB sound card (e.g. QMX in IQ mode)
     USB AUDIO SPECTRUM     the receiver's demodulated audio passband (a few kHz wide)
   Wideband RF spectrum is never invented from narrowband audio.
   ========================================================================== */
import { MODE_SIDE } from '../radio/common.js';
import { bcdToNum } from '../radio/icom.js';

/** the bins around the centre replaced by a straight line between the quiet levels on each side */
export function bridgeCentre(raw, k) {
  const L = raw.length, c = L >> 1, lo = c - k, hi = c + k; if (lo < 9 || hi > L - 10) return raw;
  const r = raw.slice(), side = (a, b) => { const v = Array.from(raw.slice(a, b)).sort((x, y) => x - y); return v[v.length >> 1]; };
  const a = side(lo - 8, lo), b = side(hi + 1, hi + 9);
  for (let i = lo; i <= hi; i++) r[i] = a + (b - a) * (i - lo) / (hi - lo);
  return r;
}
export class SpectrumAnalyser {
  constructor(audio, settings) {
    this.audio = audio; this.settings = settings; this.raw = null; this.display = null; this.peakDisplay = null; this.peaks = []; this.newLines = 0; this.frozen = false; this.native = null; this.nativeOn = false; this.fs = 48000; this.iq = false;
    audio.addEventListener('spectrum', e => { if (!this.nativeOn) this.onFrame(e.detail); });
    this.applyConfig();
  }
  get source() { return this.nativeOn ? 'native' : this.audio.source; }
  /** Centre frequency of the I/Q band: the dial minus where the radio puts the dial in it. */
  iqCentre(dial) { return dial - (this.app && this.app.iqDialOffset ? this.app.iqDialOffset() : -(this.settings.get('audio').iqOffset || 0)); }
  get sourceLabel() { return { native: 'RADIO-NATIVE SPECTRUM', iq: 'USB I/Q SPECTRUM', audio: 'USB AUDIO SPECTRUM'}[this.source] || 'NO RECEIVE AUDIO'; }
  applyConfig() { const s = this.settings.get('spectrum'); this.audio.config({ N: s.fft, win: s.window, avg: s.avg, lps: Math.round(8 + s.speed * 24), frozen: this.frozen }); }
  freeze(on) { this.frozen = on; this.applyConfig(); }
  onFrame(m) { if (this.frozen) return; this.raw = m.db; this.fs = m.fs; this.iq = m.iq; this.rawSpanFn = null; this.newLines++; this.dirty = true; }
  /** RF range shown across the display for the current mode, zoom and pan. */
  view(radio, s) {
    const dial = radio.freq, mode = radio.state.mode, z = Math.max(1, s.zoom || 1), pan = s.pan || 0;
    if (this.nativeOn && this.native) return { fLo: this.native.lo, fHi: this.native.hi };
    // I/Q: centred on the QMX's own centre (its local oscillator, 12 kHz below the dial), or on the dial if chosen in SETTINGS → Spectrum
    if (this.source === 'iq') { 
      // 4.7: zooming goes in on the dial (it keeps its place on the screen), and it never leaves the picture. Before, the zoom went in on
      // the middle of the I/Q band, 12 kHz away, and from about 2x on the tuned frequency was outside.
      const half = this.fs / 2 / z, iqc = this.iqCentre(dial), c0 = (s.centreDial ? dial : dial + (iqc - dial) / z) + pan * half, inside = c => Math.max(dial - .94 * half, Math.min(dial + .94 * half, c));
      if (s.centreDial) { this.hold = null; const c = inside(c0); return { fLo: c - half, fHi: c + half }; }
      // 4.11: with the centre setting off the band stands still and the dial moves over it. Only when the dial comes to the edge, or too
      // much of the picture lies outside the 48 kHz that the radio sends, the picture turns a page; after a jump it starts afresh.
      const h = this.hold, w = 2 * half, lo = iqc - this.fs / 2, hi = iqc + this.fs / 2; let c;
      if (!h || Math.abs(dial - h.c) > 3 * h.half) c = c0;
      else if (h.half !== half) c = dial - (h.dial - h.c) / h.half * half;                 // zoom: the dial keeps its place on the screen
      else {
        c = h.c + (pan - h.pan) * half; const seen = Math.min(c + half, hi) - Math.max(c - half, lo), was = Math.min(inside(c0) + half, hi) - Math.max(inside(c0) - half, lo);
        if (Math.abs(dial - c) > .94 * half || (dial !== h.dial && seen < .75 * w && seen < was)) c = dial > h.c || (dial === h.c && dial > h.dial) ? dial + (.5 - Math.max(.1, 1 - (hi - dial) / w)) * w : dial + (.5 - Math.min(.9, (dial - lo) / w)) * w;
      }
      c = inside(c); this.hold = { c, half, pan, dial }; return { fLo: c - half, fHi: c + half };
    }
    const maxA = Math.min(this.fs / 2, 4000) / z * (z > 1 ? 1 : 1), a0 = Math.max(0, pan * maxA), a1 = a0 + maxA;
    const side = MODE_SIDE[mode] || 1, off = mode === 'CW' || mode === 'CW-R' ? this.settings.get('cw').pitch * side : 0;
    const f0 = dial + side * a0 - off, f1 = dial + side * a1 - off;
    return { fLo: Math.min(f0, f1), fHi: Math.max(f0, f1), side, a0, a1 };
  }
  /** Re-sample the latest frame into display pixels (max-hold per pixel), find peaks. */
  prepare(radio, pixels) {
    const s = this.settings.get('spectrum'), v = this.view(radio, s);
    // the sound on its way to the scope is a little older than the dial: each line is drawn where the radio was tuned when it was received,
    // so that signals stand still while the dial moves
    const t = performance.now(), L_ = this.dialLog || (this.dialLog = []); if (!L_.length || L_[L_.length - 1][1] !== radio.freq) L_.push([t, radio.freq]); while (L_.length > 1 && L_[1][0] < t - 160) L_.shift(); const heard = s.centreDial ? radio.freq : L_[0][1];
    if (this.nativeOn && this.native) { this.display = this.native.data; this.wfLine = this.display; this.dirty = false; return; }
    if (this.source === 'none') {
      this.display = null; this.raw = null;
      this.message = radio.connected ? ['NO RECEIVE AUDIO', 'Press  CONNECT  and then the ' + radio.profile.name + ' sound card'] : ['NO RADIO CONNECTED', 'Press  CONNECT,  choose your radio,  then the green  CONNECT'];
      return;
    }
    if (!this.raw) { this.display = null; this.message = ['WAITING FOR AUDIO', 'from ' + (this.audio.deviceLabel || 'the radio') + ' – click anywhere once if it does not start']; return; }
    if (!this.dirty && this.display && this.display.length === pixels && this._v === v.fLo + ':' + v.fHi) return;
    this._v = v.fLo + ':' + v.fHi; this.dirty = false;
    let raw = this.raw; const L = raw.length, out = new Float32Array(pixels), binHz = this.iq ? this.fs / L : this.fs / 2 / L;
    // I/Q: the QMX's own local oscillator shows as a hump in the middle of its band (12 kHz below the dial), growing on the
    // higher bands. It is not a signal: bridged over (±1 kHz) unless switched off in SETTINGS → Spectrum.
    if (this.iq && s.hideCentre !== false) raw = bridgeCentre(raw, Math.ceil(1000 / binHz));
    for (let p = 0; p < pixels; p++) {
      const fa = v.fLo + (v.fHi - v.fLo) * p / pixels, fb = v.fLo + (v.fHi - v.fLo) * (p + 1) / pixels;
      let a, b;
      if (this.iq) { const c = this.iqCentre(heard); a = (fa - c) / binHz + L / 2; b = (fb - c) / binHz + L / 2; }
      else { const side = v.side, off = (radio.state.mode === 'CW' || radio.state.mode === 'CW-R') ? this.settings.get('cw').pitch * side : 0; a = side * (fa - radio.freq + off) / binHz; b = side * (fb - radio.freq + off) / binHz; }
      let lo = Math.floor(Math.min(a, b)), hi = Math.ceil(Math.max(a, b)); if (hi <= lo) hi = lo + 1;
      let m = -200; for (let i = lo; i < hi; i++) if (i >= 0 && i < L && raw[i] > m) m = raw[i];
      out[p] = m < -199 ? -160 : m;
    }
    this.display = out; this.wfLine = out;
    if (s.peakHold) { if (!this.peakDisplay || this.peakDisplay.length !== pixels) this.peakDisplay = out.slice(); for (let i = 0; i < pixels; i++) this.peakDisplay[i] = Math.max(out[i], this.peakDisplay[i] - .08); } else this.peakDisplay = null;
    // peak detection: local maxima well above the median
    const sorted = Array.from(out).sort((x, y) => x - y), med = sorted[sorted.length >> 1], pk = [];
    // look for a drop on both sides wider than one FFT bin (zoomed in, one bin covers several pixels); on a flat top take the middle
    const k = Math.max(3, Math.ceil(binHz / ((v.fHi - v.fLo) / pixels) * 1.5));
    for (let i = 1; i < pixels - 1; i++) {
      if (!(out[i] > med + 14 && out[i] > out[i - 1])) continue;
      let j = i; while (j + 1 < pixels && out[j + 1] === out[i]) j++;
      if (j + 1 >= pixels || out[j + 1] > out[i]) { i = j; continue; }
      const l = i - k, r = j + k;
      if (l >= 0 && r < pixels && out[i] > out[l] + 3 && out[i] > out[r] + 3) pk.push({ i: (i + j) >> 1, db: out[i] });
      i = j;
    }
    // keep only the strongest peak in each stretch of about an eighth of the screen, at most 4, and refresh them
    // twice a second so the labels stand still long enough to read
    const now = performance.now(), gap = Math.max(8, pixels / 8);
    if (now - (this.peakT || 0) > 500 || this.peakSpan !== v.fHi - v.fLo) {
      pk.sort((x, y) => y.db - x.db); const keep = [];
      for (const p of pk) { if (keep.length >= 4) break; if (keep.every(k => Math.abs(k.i - p.i) >= gap)) keep.push(p); }
      this.peaks = keep.map(p => ({ f: v.fLo + (v.fHi - v.fLo) * (p.i + .5) / pixels, db: p.db }));
      this.peakT = now; this.peakSpan = v.fHi - v.fLo;
    } else for (const p of this.peaks) { const i = Math.round((p.f - v.fLo) / (v.fHi - v.fLo) * pixels - .5); if (i >= 0 && i < pixels) p.db = out[i]; }
  }
  /** Receiver passband on the RF axis (for shading). */
  passband(radio, d = radio.freq) {
    const st = radio.state, cw = this.settings.get('cw'), side = MODE_SIDE[st.mode] || 1;
    if (this.cito && side > 0 && !/^CW/.test(st.mode)) return [d + 300, d + 2700];   // exactly as wide as a Cito signal
    if (this.rade && !/^CW/.test(st.mode)) return side > 0 ? [d + this.rade.lo, d + this.rade.hi] : [d - this.rade.hi, d - this.rade.lo];   // and a FreeDV signal
    if (st.mode === 'CW' || st.mode === 'CW-R') return [d - cw.bw / 2, d + cw.bw / 2];
    if (st.mode === 'AM' || st.mode === 'FM') return [d - 3000, d + 3000];
    const f = this.settings.get('ssb'), a = (st.mode === 'LSB' || st.mode === 'USB') && f && f.on ? [f.lo, f.hi] : [150, 2950]; return side > 0 ? [d + a[0], d + a[1]] : [d - a[1], d - a[0]];
  }
  /** A click close to a signal lands on the signal itself: the strongest point within a few pixels, if it stands out from the noise. */
  snapToSignal(radio, f) {
    const d = this.display; if (!d || !d.length) return f;
    const v = this.view(radio, this.settings.get('spectrum')), N = d.length, span = v.fHi - v.fLo;
    if (this.cito || this.rade) {   // a Cito signal is 2400 Hz wide, FreeDV V2 860, V1 1500: the click goes to its middle, if one is there now; otherwise exactly where the mouse points
      const n = Math.max(3, Math.round((this.cito ? 2400 : this.rade.hi - this.rade.lo) / span * N)), c = Math.round((f - v.fLo) / span * N - .5), med = Array.from(d).sort((a, b) => a - b)[N >> 1]; let best = f, bv = med + 5;
      for (let m = Math.max(n >> 1, c - (n >> 1)); m <= Math.min(N - 1 - (n >> 1), c + (n >> 1)); m++) { let s = 0; for (let i = m - (n >> 1); i <= m + (n >> 1); i++) s += Math.min(d[i], med + 25); s /= (n >> 1) * 2 + 1; if (s > bv + .05) { bv = s; best = v.fLo + span * (m + .5) / N; } } return best;
    }
    const c = Math.round((f - v.fLo) / span * N - .5), w = Math.max(6, Math.round(N / 70));
    let best = -1, bv = -999; for (let i = Math.max(0, c - w); i <= Math.min(N - 1, c + w); i++) if (d[i] > bv) { bv = d[i]; best = i; }
    const sorted = Array.from(d).sort((a, b) => a - b), med = sorted[N >> 1];
    return best >= 0 && bv > med + 6 ? v.fLo + span * (best + .5) / N : f;
  }
  /** Click on the spectrum: tune so the signal lands where the mode expects it. */
  tuneTo(radio, f) { radio.setFreq(this.dialFor(radio, f)); }
  dialFor(radio, f) {
    const m = radio.state.mode;
    let dial;
    if (this.cito && !/^(CW|LSB)/.test(m)) return Math.round((f - 1500) / 10) * 10;   // the middle of a Cito signal is heard at 1500 Hz
    if (this.rade && /^(USB|LSB)/.test(m)) return Math.round((m.startsWith('LSB') ? f + 1500 : f - 1500) / 100) * 100;   // FreeDV too; its stations stand on whole 100 Hz, and V2 must be right to 30 Hz
    if (m === 'CW' || m === 'CW-R') dial = f;                                 // CW: the clicked carrier is heard at the pitch
    else if (m === 'USB-D' || m === 'DATA') dial = f - (this.settings.get('digiOffset') ?? 1500);   // data: signal at 1500 Hz audio
    else if (m === 'LSB-D') dial = f + (this.settings.get('digiOffset') ?? 1500);
    else if (m === 'USB') dial = f - 1000;                                     // SSB voice: the clicked signal is heard at about 1 kHz,
    else if (m === 'LSB') dial = f + 1000;                                     // the middle of a voice signal's sound
    else dial = f;                                                             // AM / FM: the clicked carrier is tuned
    const step = 10; return Math.round(dial / step) * step;
  }
  /** IC-7300 scope waveform (27 00). Division 1 carries the centre/edge frequencies, later divisions the data (0–160). */
  nativeFrame(d) {
    const div = bcdToNum([d[1]], false), max = bcdToNum([d[2]], false);
    if (div === 1) { this._nat = { mode: d[3], f1: bcdToNum(d.slice(4, 9)), f2: bcdToNum(d.slice(9, 14)), parts: [] }; if (max === 1 && d.length > 15) this._nat.parts.push(d.slice(15)); }
    else if (this._nat) this._nat.parts.push(d.slice(3));
    if (this._nat && div === max) {
      const n = this._nat, all = []; for (const p of n.parts) all.push(...p);
      const lo = n.mode === 0 ? n.f1 - n.f2 : n.f1, hi = n.mode === 0 ? n.f1 + n.f2 : n.f2;
      const ref = this.settings.get('spectrum').ref, range = this.settings.get('spectrum').range;
      this.native = { lo, hi, data: Float32Array.from(all, v => ref - range + v / 160 * range) }; this.newLines++;
    }
  }
}
