/* ==========================================================================
   RTTY – a complete RTTY station inside the HF-9000PH, like RADE: the RTTY mode
   button opens it. The decoders, the squelch and the AFSK transmitter are those of
   "RTTY Station for QMX" (DJ0CU); here they listen to the HF-9000PH's own receiver
   and transmit through its transmit protection and the radio's USB sound card.

   Receive: the receiver audio (USB audio, or the PC's own I/Q receiver) at 8 kHz →
            three decoders side by side (Normal, Flutter, Plain), the best one printed.
            A signal clicked on the band scope lands at 1500 Hz, where the decoders listen.
   Transmit: AFSK tones (mark/space around the receive frequency), USOS, diddles,
            1 / 1.5 / 2 stop bits. PTT through the HF-9000PH (TX ENABLE, band plan …).
   ========================================================================== */
import { Channel, BaudotEncoder, codesToItems, B_LTRS, findCall, BAUDS, SHIFTS } from '../rtty/dsp.js';

const WORKLETS = `
class RttyDown8k extends AudioWorkletProcessor {
  constructor(){
    super();
    this.R = Math.max(1, Math.round(sampleRate / 8000)); const L = 127, fc = 3400 / sampleRate; this.L = L;
    this.h = new Float32Array(L); let s = 0;
    for (let n = 0; n < L; n++){ const m = n - (L - 1) / 2, w = .42 - .5 * Math.cos(2 * Math.PI * n / (L - 1)) + .08 * Math.cos(4 * Math.PI * n / (L - 1));
      this.h[n] = (m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m)) * w; s += this.h[n]; }
    for (let n = 0; n < L; n++) this.h[n] /= s;
    this.x = new Float32Array(L * 2); this.xi = 0; this.ph = 0; this.b = new Float32Array(256); this.n = 0; this.on = true;
    this.port.onmessage = e => { if ('on' in e.data) this.on = e.data.on; };
  }
  process(inputs){
    const ch = inputs[0] && inputs[0][0]; if (!ch || !this.on) return true;
    const L = this.L, x = this.x, h = this.h;
    for (let i = 0; i < ch.length; i++){
      x[this.xi] = x[this.xi + L] = ch[i]; this.xi = (this.xi + 1) % L;
      if (++this.ph < this.R) continue; this.ph = 0;
      let acc = 0; const base = this.xi; for (let k = 0; k < L; k++) acc += h[k] * x[base + k];
      this.b[this.n++] = acc;
      if (this.n === 256){ this.port.postMessage({ fs: sampleRate / this.R, b: this.b }, [this.b.buffer]); this.b = new Float32Array(256); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('rtty-down8k', RttyDown8k);
class RttyFsk extends AudioWorkletProcessor {
  constructor(){
    super(); this.q = []; this.cur = null; this.left = 0; this.ph = 0; this.fm = 1585; this.fsp = 1415; this.baud = 45.45;
    this.running = false; this.tune = false; this.ending = false; this.reqd = false;
    this.port.onmessage = e => { const m = e.data;
      if (m.cfg) { this.fm = m.cfg.fm; this.fsp = m.cfg.fs; this.baud = m.cfg.baud; }
      if (m.start) { this.running = true; this.ending = false; this.q = []; this.cur = null; this.left = 0; this.reqd = false; }
      if (m.items) { for (const it of m.items) this.q.push(it); this.reqd = false; }
      if (m.end) this.ending = true;
      if (m.abort) { this.running = false; this.q = []; this.cur = null; this.left = 0; this.tune = false; this.ending = false; }
      if ('tune' in m) this.tune = m.tune;
    };
  }
  process(_, outputs){
    const o = outputs[0], out = o[0]; if (!out) return true;
    const sr = sampleRate, spb = sr / this.baud;
    for (let i = 0; i < out.length; i++) {
      let f;
      if (this.tune) f = this.fm;
      else if (!this.running) { out[i] = 0; continue; }
      else {
        if (this.left <= 0) {
          const it = this.q.shift();
          if (it) { this.cur = it; this.left += it.bits * spb; if (it.tag != null) this.port.postMessage({ sent: it.tag }); }
          else if (this.ending) { this.running = false; this.ending = false; this.port.postMessage({ done: true }); out[i] = 0; continue; }
          else { this.cur = { mark: true, bits: 1 }; this.left += spb; }
        }
        f = this.cur.mark ? this.fm : this.fsp; this.left -= 1;
      }
      this.ph += 6.283185307179586 * f / sr; if (this.ph > 6.283185307179586) this.ph -= 6.283185307179586;
      out[i] = Math.sin(this.ph) * 0.9;
    }
    for (let c = 1; c < o.length; c++) o[c].set(out);
    if (this.running && !this.ending && this.q.length < 24 && !this.reqd) { this.reqd = true; this.port.postMessage({ need: true }); }
    return true;
  }
}
registerProcessor('rtty-fsk', RttyFsk);
`;
const workletURL = () => 'data:application/javascript;charset=utf-8,' + encodeURIComponent(WORKLETS);

export const RTTY_MACROS = [
  { label: 'CQ', text: 'CQ CQ CQ DE {MYCALL} {MYCALL} {MYCALL} PSE K' },
  { label: 'ANSWER', text: '{CALL} DE {MYCALL} {MYCALL} K' },
  { label: 'REPORT', text: '{CALL} DE {MYCALL} TNX FER CALL UR RST {RST} {RST} NAME {MYNAME} {MYNAME} QTH {MYQTH} {MYQTH} LOC {MYLOC} HW? {CALL} DE {MYCALL} K' },
  { label: '73', text: '{CALL} TNX FER QSO {NAME} 73 ES GL {CALL} DE {MYCALL} SK' },
  { label: 'AGN', text: 'AGN AGN PSE' },
  { label: 'CQ TEST', text: 'CQ TEST {MYCALL} {MYCALL} CQ' },
  { label: 'EXCH', text: '{CALL} 599 {SERIAL} {SERIAL} {CALL}' },
  { label: 'TU', text: 'TU {MYCALL} TEST' },
];
const DEF = { baud: 45.45, shift: 170, rev: false, afc: true, squelch: 45, confirmN: 2, stopBits: 1.5, usos: true, diddle: true, autoRx: true, drive: -6, macros: RTTY_MACROS };
const KEY_MIN = 1.6;          // both tones must key on and off (a carrier sitting on one tone never prints)
const TX_LIMIT = 5 * 60e3;    // transmit safety limit

/** The tuning cross of the old terminal units: the sound through a narrow filter on the mark tone moves the spot sideways, through one on
    the space tone up and down. Tuned right it draws a cross; off tune the ellipses shrink and lean. It listens at the nominal tones, not where
    the automatic frequency control has gone, so it shows how the dial really stands. */
export class TuningCross {
  constructor(fs, fm, fsp) { this.key = [fs, fm, fsp].join(); this.fs = fs; this.fm = fm; this.fsp = fsp; this.ring = new Float32Array(2048); this.rw = 0; this.off = null; this.miss = 0; this.pm = new Float64Array(61); this.ps = new Float64Array(61); this.xy = new Float32Array(4096); this.w = 0; this.pk = 1e-6; this.dec = Math.exp(-1 / (fs * 1.2)); this.f = [fm, fsp, fm, fsp].map(f => { const w = 2 * Math.PI * f / fs, a = Math.sin(w) / (2 * f / 95), n = 1 + a; return { b: a / n, a1: -2 * Math.cos(w) / n, a2: (1 - a) / n, x1: 0, x2: 0, y1: 0, y2: 0 }; }); }
  /** the dial was put on the signal: forget what was measured before */
  moved() { this.off = null; this.pm.fill(0); this.ps.fill(0); this.miss = 9; }
  process(b) {
    const [m, s, m2, s2] = this.f, step = (q, x) => { const y = q.b * (x - q.x2) - q.a1 * q.y1 - q.a2 * q.y2; q.x2 = q.x1; q.x1 = x; q.y2 = q.y1; q.y1 = y; return y; };
    for (let i = 0; i < b.length; i++) { const x = step(m2, step(m, b[i])), y = step(s2, step(s, b[i])); this.pk = Math.max(this.pk * this.dec, Math.abs(x), Math.abs(y), 1e-6); const w = this.w; this.xy[w] = x / this.pk; this.xy[w + 1] = y / this.pk; this.w = (w + 2) & 4095; this.ring[this.rw & 2047] = b[i]; if (!(++this.rw & 1023) && this.rw >= 2048) this.measure(); }
  }
  /** Where the two tones really are: the power around both, 150 Hz to each side in 5 Hz steps, seven times a second. Only an offset at which
      both tones stand out counts, so a carrier or noise alone gives no answer. The decoder's own AFC cannot say this: 40 Hz off it still reports 0. */
  measure() {
    const N = 2048, W = this.win || (this.win = Float32Array.from({ length: N }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / N))), x = new Float32Array(N), n = 61, mid = 30, mean = new Float64Array(n);
    for (let i = 0; i < N; i++) x[i] = this.ring[(this.rw + i) & 2047] * W[i];
    const pw = f => { const c = 2 * Math.cos(2 * Math.PI * f / this.fs); let a = 0, b = 0; for (let i = 0; i < N; i++) { const t = x[i] + c * a - b; b = a; a = t; } return a * a + b * b - c * a * b; };
    for (let k = 0; k < n; k++) { const o = (k - mid) * 5; this.pm[k] += .15 * (pw(this.fm + o) - this.pm[k]); this.ps[k] += .15 * (pw(this.fsp + o) - this.ps[k]); }
    const sm = (p, k) => { let v = 0, g = 0; for (let j = -3; j <= 3; j++) if (p[k + j] !== undefined) { const q = 4 - Math.abs(j); v += q * p[k + j]; g += q; } return v / g; };
    let best = 0; for (let k = 0; k < n; k++) { mean[k] = Math.sqrt(sm(this.pm, k) * sm(this.ps, k)); if (mean[k] > mean[best]) best = k; }
    const med = Float64Array.from(mean).sort()[n >> 1], bal = Math.max(this.pm[best], this.ps[best]) / Math.max(1e-30, Math.min(this.pm[best], this.ps[best]));
    if (mean[best] < 4 * med || bal > 60 || best < 1 || best > n - 2) { if (++this.miss > 8) this.off = null; return; }
    let a = 0, g = 0; for (let k = Math.max(0, best - 5); k <= Math.min(n - 1, best + 5); k++) { a += mean[k] * (k - mid) * 5; g += mean[k]; }
    this.miss = 0; this.off = Math.round(a / g);
  }
}

export class RttyModem extends EventTarget {
  constructor(app) {
    super(); this.app = app; this.active = false; this.ch = null; this.tap = null;
    this.tx = { on: false, ending: false, tune: false }; this.queue = ''; this.best = 0; this.gates = [];
    this.text = []; this.heard = ''; this.snr = 0; this.level = 0; this.outCtx = this.outNode = this.outGain = null;
  }
  get cfg() { return Object.assign({}, DEF, this.app.settings.get('rtty') || {}); }
  setCfg(o) { this.app.settings.patch('rtty', o); this.applyCfg(); }
  get centre() { return this.app.settings.get('digiOffset') ?? 1500; }

  /* ---------- RTTY on / off ---------- */
  async enter() {
    window.__hfStep && window.__hfStep('RTTY start');
    const A = this.app, r = A.radio;
    if (A.rade && A.rade.active) await A.rade.exit();
    const m = ['USB-D', 'DATA', 'USB'].find(x => r.modeOk(x)); if (m && r.state.mode !== m) r.setMode(m);
    A.audio.applyFilters && A.audio.applyFilters();
    this.active = true; this.makeChannel(); this.gates = []; this.best = 0;
    window.__hfStep && window.__hfStep('RTTY receive starting');
    try { await this.startReceive(); window.__hfStep && window.__hfStep('RTTY receive running'); } catch (e) { A.toast('RTTY receive: ' + e.message, 'warn', 8000); }
    this.change(); return true;
  }
  async exit() {
    if (this.tx.on || this.tx.tune) await this.abort();
    this.active = false;
    if (this.tap) { this.tap.port.postMessage({ on: false }); try { this.app.audio.pre.disconnect(this.tap); } catch (e) { } this.tap.port.onmessage = null; try { this.tap.disconnect(); } catch (e) { } this.tap = null; }
    if (this.outCtx) { try { await this.outCtx.close(); } catch (e) { } this.outCtx = this.outNode = this.outGain = null; this.outId = null; }
    this.ch = this.cross = null; this.change();
  }
  change() { this.dispatchEvent(new CustomEvent('change')); }

  /* ---------- receive ---------- */
  makeChannel() {
    const c = this.cfg;
    this.ch = new Channel(8000, { center: this.centre, shift: +c.shift, baud: +c.baud, rev: !!c.rev, afc: c.afc !== false, usos: c.usos !== false, engines: ['normal', 'flutter', 'plain'], onChar: (...a) => this.onChar(...a) });
  }
  applyCfg() { if (!this.ch) return; const c = this.cfg; this.ch.shift = +c.shift; this.ch.rev = !!c.rev; this.ch.afc = c.afc !== false; this.ch.usos = c.usos !== false; if (this.ch.baud !== +c.baud) this.ch.setBaud(+c.baud); this.ch.tune(this.centre); }
  /** back to the nominal 1500 Hz (after a click on the scope the signal sits there; AFC then follows it) */
  recentre() { if (this.ch) this.ch.tune(this.centre); }
  async startReceive() {
    const a = this.app.audio; await a.start();
    if (!this.tap) {
      await a.ctx.audioWorklet.addModule(workletURL());
      this.tap = new AudioWorkletNode(a.ctx, 'rtty-down8k', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      this.tap.port.onmessage = e => this.onAudio(e.data.b, e.data.fs);
    }
    try { a.pre.connect(this.tap); } catch (e) { }
    this.tap.port.postMessage({ on: true });
  }
  onAudio(b, fs) {
    if (!this.ch) return;
    if (fs && Math.abs(fs - this.ch.fs) > 1) { const c = this.ch; this.ch = null; this.ch = new Channel(fs, { center: c.center, shift: c.shift, baud: c.baud, rev: c.rev, afc: c.afc, usos: c.usos, engines: ['normal', 'flutter', 'plain'], onChar: (...a) => this.onChar(...a) }); }
    this.ch.process(b);
    this.crossStep(b, this.ch.fs);
    const e = this.ch.engines[0]; if (e) { const n = this.ch.noiseRef || 1e-9; this.snr = 20 * Math.log10(Math.max(e.m, e.s) / n + 1e-9); this.level = Math.max(e.m, e.s); }
  }
  crossStep(b, fs) {
    const c = this.cfg, sg = c.rev ? -1 : 1, fm = this.centre + sg * c.shift / 2, fsp = this.centre - sg * c.shift / 2;
    if (!this.cross || this.cross.key !== [fs, fm, fsp].join()) this.cross = new TuningCross(fs, fm, fsp);
    this.cross.process(b);
  }
  /** Hz the signal lies above the nominal frequency (dial must go up), or null while no RTTY signal is there */
  get offTune() { return this.cross ? this.cross.off : null; }
  /** one character from one decoder: the best decoder (with some hysteresis) is printed, through the squelch */
  onChar(ch, ei, c, q, qmin, cont, snr, key) {
    if (this.tx.on || this.tx.tune || this.app.tx.phase !== 'rx') return;
    const sc = ch.engines.map(e => e.score); let b = this.best; sc.forEach((v, i) => { if (v > sc[b] * 1.15 + 0.02) b = i; }); this.best = b;
    if (ei !== b) return;
    const g = this.gates[ei] || (this.gates[ei] = { run: [], printing: false }), thr = 1 + this.cfg.squelch / 30;
    let out;
    if (thr <= 1.001) out = c || '';
    else {
      const good = snr >= thr && key >= KEY_MIN;
      if (!good || !cont) { g.run = []; g.printing = false; }
      if (!good) out = '';
      else { g.run.push(c); if (g.printing) out = c || ''; else if (g.run.length >= (this.cfg.confirmN || 2)) { g.printing = true; out = g.run.filter(Boolean).join(''); g.run = []; } else out = ''; }
    }
    if (out) this.print(out, 'rx');
  }
  print(s, kind) {
    const t = this.text, last = t[t.length - 1];
    // pieces of at most 1500 letters, at most 20 kept (about 30 000 letters): the window never grows without end
    if (last && last.k === kind && last.s.length < 1500) last.s += s; else t.push({ k: kind, s });
    if (t.length > 20) t.splice(0, t.length - 20);
    if (kind === 'rx') { const recent = t.filter(x => x.k === 'rx').slice(-3).map(x => x.s).join('').slice(-300), c = findCall(recent); if (c && c !== this.app.settings.get('operator').call) this.heard = c; }
    this.dispatchEvent(new CustomEvent('text', { detail: { s, kind } }));
  }
  clear() { this.text = []; this.heard = ''; this.dispatchEvent(new CustomEvent('text', { detail: { clear: true } })); }

  /* ---------- transmit ---------- */
  tones() { const c = this.cfg, centre = this.ch ? this.ch.center : this.centre, sg = c.rev ? -1 : 1; return { fm: centre + sg * c.shift / 2, fs: centre - sg * c.shift / 2, baud: +c.baud }; }
  async ensureOut() {
    const out = await this.app.rade.rigOutDevice();
    if (!out) throw new Error('the radio\'s USB sound card output was not found – choose it under Settings → Audio (advanced) → Transceiver USB audio output');
    if (!this.outCtx) {
      this.outCtx = new AudioContext({ latencyHint: 'interactive' });
      await this.outCtx.audioWorklet.addModule(workletURL());
      this.outNode = new AudioWorkletNode(this.outCtx, 'rtty-fsk', { numberOfInputs: 0, outputChannelCount: [2] });
      this.outGain = this.outCtx.createGain(); this.outNode.connect(this.outGain).connect(this.outCtx.destination);
      this.outNode.port.onmessage = e => this.onTxMsg(e.data);
    }
    this.outGain.gain.value = Math.pow(10, (this.cfg.drive ?? -6) / 20);
    if (this.outId !== out) { if (this.outCtx.setSinkId) await this.outCtx.setSinkId(out); this.outId = out; }
    if (this.outCtx.state !== 'running') await this.outCtx.resume();
  }
  /** the QMX in I/Q mode must be in normal audio mode to transmit (as in RTTY Station for QMX) */
  iqWanted() { const r = this.app.radio; return !!(r.iqWanted && r.profile.caps.iq && r.driver.setIq); }
  async key(on) {
    const A = this.app, r = A.radio, sleep = ms => new Promise(res => setTimeout(res, ms));
    if (on) {
      const why = A.tx.blockReason && A.tx.blockReason(); if (why) { A.tx.notify ? A.tx.notify(why, 'warn') : A.toast(why, 'warn'); return false; }
      if (this.iqWanted()) { r.send(r.driver.setIq(false)); await sleep(150); }
      if (!A.tx.ptt(true)) { if (this.iqWanted()) r.send(r.driver.setIq(true)); return false; }
      return true;
    }
    if (A.tx.phase !== 'rx') A.tx.ptt(false);
    if (this.iqWanted()) { await sleep(80); r.send(r.driver.setIq(true)); }
    return true;
  }
  async startTx() {
    const A = this.app;
    if (!this.active) return false;
    if (this.tx.on) { this.tx.ending = false; this.change(); return true; }
    if (this.tx.tune) await this.stopTune();
    try { await this.ensureOut(); } catch (e) { A.toast('RTTY transmit: ' + e.message, 'warn', 9000); return false; }
    if (!(await this.key(true))) return false;
    this.tx.on = true; this.tx.ending = false; this.sentAny = false; this.enc = new BaudotEncoder(this.cfg.usos !== false); this.change();
    await new Promise(r => setTimeout(r, 80));
    const n = this.outNode, sb = +this.cfg.stopBits; n.port.postMessage({ cfg: this.tones() }); n.port.postMessage({ start: true });
    const pre = [{ mark: true, bits: 3 }]; for (let i = 0; i < 3; i++) pre.push(...codesToItems([B_LTRS], sb));
    n.port.postMessage({ items: pre });
    this.print('\n', 'tx');
    clearTimeout(this.watch); this.watch = setTimeout(() => { if (this.tx.on) { this.abort(); A.toast('RTTY: transmit stopped after 5 minutes (safety limit)', 'warn', 8000); } }, TX_LIMIT);
    return true;
  }
  /** text to send: added to the type-ahead queue; start = key up now */
  send(text, start = true) { this.queue += text.toUpperCase().replace(/\r/g, ''); this.change(); if (start && !this.tx.on) return this.startTx(); return Promise.resolve(true); }
  requestRx() { if (this.tx.tune) return this.stopTune(); if (!this.tx.on) return; if (this.tx.ending) return this.abort(); this.tx.ending = true; this.change(); }
  onTxMsg(m) { if (m.need) this.onNeed(); if (m.sent != null) this.print(m.sent, 'tx'); if (m.done) this.finish(); }
  onNeed() {
    if (!this.tx.on || !this.outNode) return;
    const n = this.outNode, sb = +this.cfg.stopBits, items = [];
    n.port.postMessage({ cfg: this.tones() });
    while (this.queue.length && items.length < 14) { const ch = this.queue[0]; this.queue = this.queue.slice(1); const codes = this.enc.encode(ch); if (codes.length) items.push(...codesToItems(codes, sb, ch)); }
    if (items.length) { this.sentAny = true; n.port.postMessage({ items }); this.change(); return; }
    // back to receive when told to, or (if chosen) once the text has gone – an over started with nothing typed waits for typing
    if (this.tx.ending || (this.cfg.autoRx && this.sentAny)) { n.port.postMessage({ items: codesToItems([B_LTRS], sb).concat([{ mark: true, bits: 2 }]) }); n.port.postMessage({ end: true }); this.tx.ending = true; this.change(); return; }
    n.port.postMessage({ items: this.cfg.diddle ? codesToItems([B_LTRS], sb) : [{ mark: true, bits: 7 }] });
  }
  async finish() { clearTimeout(this.watch); this.tx.on = false; this.tx.ending = false; await this.key(false); this.print('\n', 'tx'); this.change(); }
  /** STOP, Esc, the watchdog, a lost connection or leaving RTTY: silence at once and back to receive */
  async abort() {
    clearTimeout(this.watch); clearTimeout(this.tuneT);
    if (this.outNode) this.outNode.port.postMessage({ abort: true });
    const was = this.tx.on || this.tx.tune; this.tx.on = this.tx.ending = this.tx.tune = false; this.queue = '';
    if (was) await this.key(false);
    this.change();
  }
  async toggleTune() {
    if (this.tx.tune) return this.stopTune();
    if (this.tx.on) await this.abort();
    try { await this.ensureOut(); } catch (e) { this.app.toast('RTTY tune: ' + e.message, 'warn', 9000); return; }
    if (!(await this.key(true))) return;
    this.tx.tune = true; this.outNode.port.postMessage({ cfg: this.tones() }); this.outNode.port.postMessage({ tune: true }); this.change();
    this.tuneT = setTimeout(() => this.stopTune(), 10000);
  }
  async stopTune() { clearTimeout(this.tuneT); if (!this.tx.tune) return; if (this.outNode) this.outNode.port.postMessage({ tune: false }); this.tx.tune = false; await this.key(false); this.change(); }

  /** a macro: {MYCALL} {MYNAME} {MYQTH} {MYLOC} {CALL} {NAME} {RST} {SERIAL}; sent at once */
  expand(t, f = {}) {
    const op = this.app.settings.get('operator') || {}, map = { MYCALL: op.call, MYNAME: op.name, MYQTH: op.qth, MYLOC: op.locator, CALL: f.call || '', NAME: f.name || '', RST: f.rst || '599', SERIAL: String(f.serial || 1).padStart(3, '0') };
    return t.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] || '' : m)).replace(/\s+/g, ' ').trim().toUpperCase();
  }
  sendMacro(i, f) { const m = this.cfg.macros[i]; if (!m) return; return this.send((this.tx.on ? ' ' : '') + this.expand(m.text, f) + ' '); }
}
export { BAUDS, SHIFTS };
