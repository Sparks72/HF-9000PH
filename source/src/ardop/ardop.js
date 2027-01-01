/* ==========================================================================
   ArdopStation – Winlink over ARDOP with nothing but the connected radio: the
   modem is ardopcf (MIT, Rick Muething, John Wiseman, Peter LaRue) compiled to
   WebAssembly, as in DJ0CU's own ARDOP program. Its sound goes through the
   radio's USB sound card, its PTT through the HF-9000PH's transmit protection
   (TX ENABLE, band plan, SWR, timeout). It never answers calls: it transmits only
   in a connection the operator has started.
   Same events and link object as PtcStation: 'text', 'link', 'state', 'mail'.
   ========================================================================== */
import { runWinlink, bin2str, str2bin, isCallish } from '../ptc/station.js';

const RATE = 12000;
const WORKLETS = `
class Cap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(120); this.n = 0; this.peak = 0; }
  process(inputs) { const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) { const v = Math.max(-1, Math.min(1, ch[i])); this.buf[this.n++] = v * 32767; const a = v < 0 ? -v : v; if (a > this.peak) this.peak = a;
      if (this.n === 120) { this.port.postMessage({ s: this.buf.slice(0), p: this.peak }); this.n = 0; this.peak = 0; } }
    return true; }
}
class Play extends AudioWorkletProcessor {
  constructor() { super(); this.q = []; this.cur = null; this.pos = 0; this.played = 0; this.tick = 0;
    this.port.onmessage = e => { const d = e.data; if (d.s) this.q.push(d.s); if (d.flush) { this.q = []; this.cur = null; } }; }
  process(inputs, outputs) { const o = outputs[0], out = o[0]; let i = 0;
    while (i < out.length) {
      if (!this.cur || this.pos >= this.cur.length) { this.cur = this.q.shift() || null; this.pos = 0; if (!this.cur) break; }
      const k = Math.min(out.length - i, this.cur.length - this.pos); for (let j = 0; j < k; j++) out[i + j] = this.cur[this.pos + j] / 32768;
      i += k; this.pos += k; this.played += k; }
    for (; i < out.length; i++) out[i] = 0; for (let c = 1; c < o.length; c++) o[c].set(out);
    if (++this.tick % 4 === 0 && this.played) { this.port.postMessage({ played: this.played }); this.played = 0; }
    return true; }
}
registerProcessor('ardop-cap', Cap); registerProcessor('ardop-play', Play);`;
const workletURL = () => 'data:application/javascript;charset=utf-8,' + encodeURIComponent(WORKLETS);

/** the modem waits for a timer or for the next block of sound, whichever comes first */
const waiters = new Set();
const modemWait = ms => new Promise(res => { const w = () => { if (waiters.delete(w)) { clearTimeout(t); res(); } }, t = setTimeout(w, Math.max(1, ms)); waiters.add(w); });
export const wakeModems = () => { for (const w of [...waiters]) w(); };

/** one ardopcf modem */
export class Tnc {
  constructor(name) { this.name = name; this.h = {}; }
  on(ev, f) { this.h[ev] = f; return this; }
  emit(ev, ...a) { if (this.h[ev]) try { this.h[ev](...a); } catch (e) { console.error(e); } }
  async start() {
    if (typeof window.createArdop !== 'function') {
      const src = (globalThis.__hfText || {})['ardop-src']; if (!src) throw new Error('the ARDOP modem is missing from this copy of the HF-9000PH');
      const s = document.createElement('script'); s.textContent = src + '\n;window.createArdop = createArdop;'; document.head.appendChild(s); s.remove();
    }
    this.M = await window.createArdop({ print() { }, printErr() { }, ardopWait: modemWait,
      ardopTxPending: () => (this.txPending ? this.txPending() : 0) + this.M._ardop_tx_queued(), ardopTxTailMs: () => (this.txTail ? this.txTail() : 0),
      ardopTxStart: () => this.emit('txdata'), ardopOnCmd: s => s === 'PTT TRUE' ? this.emit('ptt', true) : s === 'PTT FALSE' ? this.emit('ptt', false) : this.emit('cmd', s),
      ardopOnData: (tag, b) => this.emit('data', tag, b), ardopOnGui: b => this.gui(b) });
    this.ptr = this.M._ardop_stage_ptr(); this.size = this.M._ardop_stage_size();
    this.M.ccall('ardop_start', 'number', ['string'], ['--nologfile 8515'], { async: true }).then(() => this.emit('stopped'), e => { console.error(e); this.emit('stopped'); });
    await new Promise(r => setTimeout(r, 50)); return this;
  }
  stage() { return new Int16Array(this.M.HEAP16.buffer, this.ptr, this.size); }
  cmd(s) { const n = this.M.lengthBytesUTF8(s) + 1, p = this.M._malloc(n); this.M.stringToUTF8(s, p, n); this.M._ardop_host_cmd(p); this.M._free(p); }
  send(b) { for (let o = 0; o < b.length; o += 8192) { const part = b.subarray(o, o + 8192); this.M.HEAPU8.set(part, this.M._ardop_host_stage()); this.M._ardop_host_data(part.length); } }
  rx(a) { for (let o = 0; o < a.length; o += this.size) { const part = a.subarray(o, o + this.size); this.stage().set(part); this.M._ardop_rx_push(part.length); } }
  pull() { const out = []; for (;;) { const k = this.M._ardop_tx_pull(4096); if (!k) break; out.push(this.stage().slice(0, k)); } if (!out.length) return null; const all = new Int16Array(out.reduce((a, c) => a + c.length, 0)); let o = 0; for (const c of out) { all.set(c, o); o += c.length; } return all; }
  gui(b) {
    if (b.length < 2 || b[1] !== 0x7c) return; const txt = n => new TextDecoder().decode(b.subarray(n));
    switch (b[0]) { case 0x74: return this.emit('state', txt(2)); case 0x46: return this.emit('txframe', txt(2)); case 0x66: return this.emit('rxframe', String.fromCharCode(b[2]), txt(3)); case 0x42: return this.emit('busy', true); case 0x62: return this.emit('busy', false); case 0x8a: return this.emit('quality', b[2]); }
  }
}

/** the radio's USB sound card as the modem's loudspeaker and microphone */
class RadioSound {
  constructor(app) { this.app = app; this.queued = 0; }
  async start(onRx) {
    const A = this.app;
    if (A.audio.source === 'none') { await A.audio.start(); await A.allowAudioNames(); await A.autoAudio(); }
    if (!A.audio.stream) throw new Error('no receive sound from the radio – choose its sound card under Settings → Sound');
    const out = await A.rade.rigOutDevice(); if (!out) throw new Error('the radio\'s USB sound card output was not found – choose it under Settings → Audio (advanced) → Transceiver USB audio output');
    const c = this.ctx = new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); await c.audioWorklet.addModule(workletURL());
    this.cap = new AudioWorkletNode(c, 'ardop-cap', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    this.play = new AudioWorkletNode(c, 'ardop-play', { numberOfInputs: 0, outputChannelCount: [2] });
    this.cap.port.onmessage = e => { this.hook(); onRx(e.data.s, e.data.p); };
    this.play.port.onmessage = e => { if (e.data.played) this.queued = Math.max(0, this.queued - e.data.played); };
    if (c.setSinkId) await c.setSinkId(out); this.play.connect(c.destination); this.hook(); await c.resume();
    this.watch = setInterval(() => this.hook(), 1000);
  }
  /** the receiver's sound was opened again (another device, mute …): listen to the new one */
  hook() { const st = this.app.audio.stream; if (!this.ctx || st === this.st) return; try { this.src && this.src.disconnect(); } catch (e) { } this.st = st; this.src = null; if (st) { this.src = this.ctx.createMediaStreamSource(st); this.src.connect(this.cap); } }
  send(s) { this.queued += s.length; this.play.port.postMessage({ s }, [s.buffer]); }
  flush() { this.queued = 0; if (this.play) this.play.port.postMessage({ flush: true }); }
  tail() { return this.ctx ? Math.round(((this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)) * 1000) + 40 : 0; }
  async stop() { clearInterval(this.watch); if (this.cap) this.cap.port.onmessage = null; const c = this.ctx; this.ctx = null; this.st = null; try { this.src && this.src.disconnect(); } catch (e) { } try { c && await c.close(); } catch (e) { } this.queued = 0; }
}

export class ArdopStation extends EventTarget {
  constructor(app, sound) {
    super(); this.app = app; this.sound = sound || new RadioSound(app); this.link = { state: 'free', call: '', wl: null, wlPending: null };
    this.running = false; this.keyed = false; this.status = 'ARDOP off'; this.statusCls = ''; this.progress = null; this.info = { state: '', heard: '', sent: '', quality: '', busy: false, level: 0 };
  }
  get cfg() { return Object.assign({ bw: 2000, drive: 70 }, this.app.settings.get('ardop') || {}); }
  emit(t, detail) { this.dispatchEvent(new CustomEvent(t, { detail })); }
  say(text, cls) { this.emit('text', { text, cls: cls || 'sys' }); }
  setStatus(t, cls) { this.status = t; this.statusCls = cls || ''; this.emit('state'); }

  /** start the modem and its sound; the radio goes to upper sideband with sound over USB */
  async open() {
    if (this.running) return; const A = this.app, r = A.radio;
    if (!r.connected) throw new Error('connect a radio first');
    if (r.modeOk && !['USB', 'USB-D', 'DATA'].some(m => r.modeOk(m))) throw new Error('this radio has no upper sideband or data mode');
    this.setStatus('Starting ARDOP…', 'amber');
    try {
      await A.citoOff(); if (A.rade.active) await A.rade.exit(); if (A.rtty.active) { await A.rtty.exit(); A.win.close('rtty'); }
      // ARDOP turns round between receive and transmit within a fraction of a second: the QMX's I/Q mode cannot be switched that fast
      if (A.settings.get('audio').iq) { this.iqBack = true; await A.setIqMode(false); }
      const t = this.t = new Tnc('HF9000PH');
      t.txPending = () => this.sound.queued; t.txTail = () => this.sound.tail();
      t.on('txdata', () => this.pump()).on('ptt', on => this.key(on)).on('cmd', s => this.onCmd(s)).on('data', (tag, b) => { if (tag === 'ARQ' && this.link.wl) this.link.wl.feed(bin2str(b)); else if (tag === 'ARQ') this.say(bin2str(b), 'rx'); });
      t.on('state', s => { this.info.state = s; this.emit('info'); }).on('txframe', f => { this.info.sent = f; this.emit('info'); }).on('rxframe', (k, f) => { this.info.heard = f + (k === 'O' ? ' ✓' : k === 'F' ? ' ✗' : ''); this.emit('info'); }).on('quality', q => { this.info.quality = q; }).on('busy', b => { this.info.busy = b; this.emit('info'); });
      await t.start(); let n = 0;
      await this.sound.start((s, p) => { if (!this.t) return; if (!this.keyed) t.rx(this.mayTx ? s : s.fill(0)); this.pump(); wakeModems(); this.info.level = Math.max(this.info.level * .9, p); if (++n % 25 === 0) this.emit('info'); });
      this.running = true; this.setup();
      this.setStatus('ARDOP ready · ' + r.profile.name + ' · USB sound', 'green');
    } catch (e) { await this.close(); throw e; }
  }
  setup() {
    this.mycall = ((this.app.settings.get('operator') || {}).call || '').toUpperCase(); const t = this.t;
    if (this.mycall) t.cmd('MYCALL ' + this.mycall); t.cmd('LISTEN FALSE'); t.cmd('ARQBW ' + this.cfg.bw + 'MAX'); t.cmd('DRIVELEVEL ' + this.cfg.drive); t.cmd('ARQTIMEOUT 90');
  }
  setMode() { const r = this.app.radio, m = /^q/.test(r.profileId) ? 'USB' : ['USB-D', 'DATA', 'USB'].find(x => r.modeOk(x)); if (m && r.state.mode !== m) { r.setMode(m); this.app.audio.applyFilters(); } return m; }
  async close() {
    this.abort(true); this.running = false; const t = this.t; this.t = null; if (t && t.M) { t.h = {}; try { t.cmd('CLOSE'); } catch (e) { } }
    await this.sound.stop(); if (this.iqBack) { this.iqBack = false; if (this.app.radio.connected) await this.app.setIqMode(true); }
    this.setStatus('ARDOP off', '');
  }

  /* ---------- transmit: only through the transmit protection ---------- */
  /** The modem may key the radio only while the operator's own call or connection exists, and for a few seconds after a normal
      disconnect (the closing frames). After STOP never: the modem itself can go on with a call whose answer arrives just then. */
  get mayTx() { return this.link.state !== 'free' || performance.now() < (this.closingUntil || 0); }
  key(on) {
    const tx = this.app.tx;
    if (!on) this.discard = false;
    if (on && !this.mayTx) { this.discard = true; this.pump(); setTimeout(() => this.t && this.t.cmd('ABORT'), 0); return; }
    if (on) { this.discard = false; if (!tx.ptt(true)) { this.say('Transmit is not allowed: ' + (tx.blockReason() || 'refused'), 'err'); this.discard = true; setTimeout(() => this.abort(), 0); return; } this.keyed = true; this.pump(); }
    else { this.keyed = false; if (tx.phase !== 'rx') tx.ptt(false); }
    this.emit('state');
  }
  /** the modem's sound goes to the radio while it is keyed; sound of a refused or stopped transmission is thrown away */
  pump() { if (!this.t || !(this.keyed || this.discard)) return; const s = this.t.pull(); if (s && this.keyed) this.sound.send(s); }
  /** the radio went back to receive although the modem was sending: STOP, Esc, SWR, timeout, a lost connection */
  txLost() { if (this.keyed) { this.keyed = false; this.say('Transmission stopped – the connection is ended', 'warn'); this.abort(); } }
  /** end everything at once */
  abort(quiet) {
    this.closingUntil = 0; this.discard = true;
    this.sound.flush(); if (this.t && this.t.M) { try { this.t.cmd('ABORT'); } catch (e) { } while (this.t.pull()); }
    if (this.keyed) { this.keyed = false; if (this.app.tx.phase !== 'rx') this.app.tx.ptt(false); }
    if (this.link.state !== 'free') this.linkDown(quiet ? '' : 'Stopped');
  }

  /* ---------- connection ---------- */
  onCmd(s) {
    let m;
    if ((m = /^CONNECTED (\S+)(?: (\d+))?/.exec(s))) {
      const c = this.link; if (c.state !== 'setup') { this.t.cmd('ABORT'); return; }   // an answer that came after STOP
      c.state = 'conn'; c.call = m[1].toUpperCase(); this.say('Connected to ' + c.call + (m[2] ? ' (' + m[2] + ' Hz)' : ''), 'ok'); this.emit('link', { up: true, call: c.call });
      if (c.wlPending) { const job = c.wlPending; c.wlPending = null; runWinlink(this, c, job, d => this.t && this.t.send(str2bin(d))); }
    } else if (/^DISCONNECTED/.test(s)) { if (this.link.state !== 'free') { this.closingUntil = performance.now() + 8000; this.linkDown('Disconnected'); } }
    else if (/^FAULT/.test(s)) this.say('ARDOP: ' + s, 'err');
    else if (/^STATUS (CONNECT TO|END ARQ CALL)/.test(s) || /^REJECTED/.test(s)) { if (this.link.state === 'setup') this.linkDown(/^REJECTEDBUSY/.test(s) ? 'The gateway reports a busy channel – try again later' : /^REJECTEDBW/.test(s) ? 'The gateway does not accept this bandwidth – choose another under Winlink settings' : 'No answer from ' + this.link.call); }
  }
  linkDown(t) {
    const c = this.link, was = c.call, job = c.wlPending; c.state = 'free'; c.call = ''; c.wlPending = null; if (c.wl) c.wl.close(); if (t) this.say(t, 'warn');
    this.emit('link', { up: false, call: was }); if (job && job.done) job.done(null, new Error('no connection'));
  }
  async connect(call, winlink, tries = 5) {
    call = String(call).trim().toUpperCase(); if (!this.running) throw new Error('ARDOP is not running');
    if (!isCallish(call)) throw new Error(call + ' does not look like a callsign');
    if (this.link.state !== 'free') throw new Error('already ' + (this.link.state === 'conn' ? 'connected' : 'calling'));
    this.setup(); if (!this.mycall) throw new Error('enter your callsign under Settings → Radio & operator first');
    if (this.app.settings.callConfirmed === false) throw new Error('confirm your callsign first (TX ENABLE asks for it)');
    const why = this.app.tx.blockReason(); if (why) throw new Error(why);
    Object.assign(this.link, { state: 'setup', call, wlPending: winlink, closing: false }); this.emit('state');
    for (let i = 0; i < 60 && this.info.state && this.info.state !== 'DISC'; i++) { this.t.cmd('ABORT'); await new Promise(r => setTimeout(r, 100)); }   // the last call must be over inside the modem too
    if (this.link.state !== 'setup' || !this.t) return;   // stopped meanwhile
    this.say('Calling ' + call + ' in ARDOP…'); this.emit('link', { up: false, call });
    this.t.cmd('ARQCALL ' + call + ' ' + tries);
  }
  disconnect() { const c = this.link; if (c.state === 'conn' && !c.closing) { c.closing = true; setTimeout(() => { c.closing = false; }, 8000); this.say('Disconnecting…'); this.t.cmd('DISCONNECT'); } else if (c.state !== 'free') this.abort(); }
}
if (typeof window !== 'undefined' && /[?&]test\b/.test(location.search)) window.HFARDOP = { Tnc, ArdopStation, wakeModems };
