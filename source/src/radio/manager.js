/* ==========================================================================
   RadioManager – owns the selected profile, its driver, the serial port, the
   command queue and the shared radio state. The front panel only talks to this.
   Synchronisation rules:
   - a local change (knob, button) updates the panel at once and is queued for the radio;
   - for a short guard time after a local change, polled values for that field are ignored,
     so an old reply cannot snap the dial back (no feedback loop);
   - after that, the radio is the master: turning its own dial moves the panel.
   ========================================================================== */
import { PROFILES } from './profiles.js';
import { SerialManager } from './serial.js';
import { CATCommandQueue, sleep } from './queue.js';
import { newState, bandOf, clamp, hex, dec } from './common.js';

const GUARD_MS = 650;
// After the dial sets a frequency, the radio's reports are not shown until the radio reports that same frequency
// (a slow radio otherwise shows its older frequencies for a moment: the readout jumps back, then forward again).
// If the radio has not caught up within HOLD_MS, its report is shown (it may have refused or rounded the frequency).
const HOLD_MS = 2500;
const GUARDED = { freqA: 'freqA', freqB: 'freqB', mode: 'mode', af: 'af', rf: 'rf', sql: 'sql', pwr: 'pwr', mic: 'mic', cwSpeed: 'cwSpeed', cwPitch: 'cwPitch', split: 'split', vfo: 'vfo', rit: 'rit', xit: 'xit', att: 'att', pre: 'pre', agc: 'agc', nb: 'nb', nr: 'nr', anf: 'anf', notch: 'notch', vox: 'vox', bkin: 'bkin', moni: 'moni', lock: 'lock', monLevel: 'monLevel', nrLevel: 'nrLevel', tuner: 'tuner' };

export class RadioManager extends EventTarget {
  constructor(settings) {
    super();
    this.settings = settings;
    this.serial = new SerialManager();
    this.serial.log = (k, m) => this.logLine(k, null, m);
    this.queue = new CATCommandQueue(this.serial, () => this.driver, f => this.applyFrame(f), (k, b, l) => this.logLine(k, b, l));
    this.state = newState(); this.guard = {};
    this.connected = false; this.status = 'NOT CONNECTED'; this.cycle = 0; this.pollTimer = 0;
    this.terminal = []; this.terminalOn = true;
    this.serial.addEventListener('lost', () => this.onLost());
    this.serial.addEventListener('error', e => { this.logLine('err', null, 'Serial error: ' + (e.detail && e.detail.message)); this.onLost(); });
    this.serial.addEventListener('reappeared', e => { this.logLine('info', null, 'Radio reappeared – reconnecting'); this.connect(e.detail).catch(err => this.logLine('err', null, err.message)); });
    this.selectProfile(settings.get('profile') || 'qmxp');
  }
  get profile() { return PROFILES[this.profileId]; }
  get cfg() { return this.settings.radio(this.profileId); }
  supports(id) { return this.profile.caps.controls.has(id); }
  modeOk(m) { return this.profile.caps.modes.includes(m); }
  bandOk(id) { const list = this.cfg.bands || this.profile.caps.bands; return list.includes(id); }

  selectProfile(id) {
    if (!PROFILES[id]) id = 'qmxp';
    if (this.profileId && this.profileId !== id && !this.serial.isOpen) this.serial.port = null;   // a different radio: choose its port again
    this.profileId = id; this.settings.set('profile', id);
    this.driver = new this.profile.Driver(this.profile, this.cfg);
    this.emit('profile');
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  setStatus(s) { this.status = s; this.emit('status', s); }

  /* ---------- connection ---------- */
  async connect(port) {
    this.sentF = {};   // nothing sent to this radio yet
    const cfg = this.cfg, ser = Object.assign({}, this.profile.serial, cfg.serial || {}, { autoReconnect: !!cfg.autoReconnect });
    if (!port) { if (!this.serial.port || this.serial.isOpen) await this.serial.choose(); port = this.serial.port; }
    this.driver = new this.profile.Driver(this.profile, cfg);
    this.state = Object.assign(newState(), { freqA: this.state.freqA, freqB: this.state.freqB, mode: this.state.mode });
    this.emit('beforeConnect');
    await this.serial.open(ser, port);
    this.connected = true; this.cycle = 0;
    this.logLine('info', null, `Opened port at ${ser.baudRate} baud, ${ser.dataBits}${ser.parity[0].toUpperCase()}${ser.stopBits}, DTR ${ser.dtr ? 'ON' : 'OFF'}, RTS ${ser.rts ? 'ON' : 'OFF'}`);
    this.setStatus('CONNECTING');
    this.queue.push(this.driver.connectCommands());
    this.queue.push(this.driver.pollCommands(0, this.state));
    await sleep(Math.max(400, (cfg.timeout || 600) + 100));
    if (this.queue.lastRx === 0 || performance.now() - this.queue.lastRx > 3000) this.setStatus('NO REPLY – CHECK PORT AND BAUD');
    else this.setStatus('CONNECTED');
    if (this.profile.y && this.profile.y.expectId && this.state.identity && this.state.identity !== 'ID' + this.profile.y.expectId)
      this.logLine('warn', null, `Radio answered ${this.state.identity}, the ${this.profile.name} answers ID${this.profile.y.expectId}`);
    if (this.iqWanted && this.profile.caps.iq && this.driver.setIq) this.send(this.driver.setIq(true));   // back into I/Q mode after a reconnect
    this.startPolling();
    this.emit('connected');
  }
  async disconnect() {
    clearTimeout(this.pollTimer); this.queue.clear(); this.sentF = {};
    if (this.leaveWith && this.serial.isOpen) { try { await this.serial.write(new TextEncoder().encode(this.leaveWith)); await new Promise(r => setTimeout(r, 60)); } catch (e) { } } this.leaveWith = null;   // a setting lent by CITO goes back
    if (this.iqWanted && this.profile.caps.iq && this.serial.isOpen) { try { await this.serial.write(new TextEncoder().encode('Q90;')); await new Promise(r => setTimeout(r, 150)); } catch (e) { } }   // leave the radio in normal audio mode
    if (this.serial.isOpen) await this.serial.close();
    this.connected = false; this.setStatus('NOT CONNECTED – PORT RELEASED');
    this.logLine('info', null, 'Serial port released: other software can now open it');
    this.emit('disconnected');
  }
  onLost() {
    clearTimeout(this.pollTimer); this.queue.clear(); this.sentF = {};
    const wasTx = this.state.tx;
    this.connected = false; this.setStatus('CONNECTION LOST');
    this.emit('lost', { wasTx });
  }
  startPolling() {
    clearTimeout(this.pollTimer);
    const tick = () => {
      if (!this.connected) return;
      const ms = this.state.tx || this.txPending ? Math.min(150, this.cfg.poll || 200) : (this.cfg.poll || 200);
      if (!this.queue.hasPolls()) this.queue.push(this.driver.pollCommands(this.cycle++, this.state));
      if (this.queue.misses > 4) this.setStatus('RADIO NOT RESPONDING'); else if (this.status !== 'CONNECTED' && this.queue.misses === 0 && this.queue.lastRx) this.setStatus('CONNECTED');
      this.pollTimer = setTimeout(tick, ms);
    };
    tick();
  }

  /* ---------- incoming state with the feedback-loop guard ---------- */
  applyFrame(f) {
    const now = performance.now(), keep = {};
    for (const k in GUARDED) if (this.guard[k] > now) keep[k] = this.state[k];
    // a frequency the dial chose that is still waiting in the queue also wins over the radio's (older) report
    if (this.queue.items.some(c => c.key === 'set:FA')) keep.freqA = this.state.freqA;
    if (this.queue.items.some(c => c.key === 'set:FB')) keep.freqB = this.state.freqB;
    const before = this.state.freqA, beforeB = this.state.freqB, vfo0 = this.state.vfo, split0 = this.state.split;
    // which frequencies does this frame report? (-1 = not in this frame)
    this.state.freqA = this.state.freqB = -1;
    const ok = this.driver.parse(f, this.state);
    const rep = { freqA: this.state.freqA, freqB: this.state.freqB };
    if (rep.freqA === -1) this.state.freqA = before;
    if (rep.freqB === -1) this.state.freqB = beforeB;
    if (ok === false && f.text && /^(FA|FB|IF)/.test(f.text)) this.logLine('warn', null, 'Damaged reply ignored: ' + f.text);
    // hold the dial's frequency until the radio reports the frequency sent last (or HOLD_MS has passed)
    const sent = this.sentF || {};
    for (const k of ['freqA', 'freqB']) {
      if (!sent[k] || rep[k] === -1) continue;
      if (rep[k] === sent[k].f || now - sent[k].t >= HOLD_MS) delete sent[k];
      else keep[k] = k === 'freqA' ? before : beforeB;
    }
    for (const k in keep) this.state[k] = keep[k];
    // a jump of more than 100 kHz reported by the radio is shown only when a second report agrees
    // (a band change on the radio itself then appears one poll later; a one-off bad report never appears)
    for (const [k, b] of [['freqA', before], ['freqB', beforeB]]) {
      const v = this.state[k]; if (!(b > 0) || Math.abs(v - b) <= 100000) continue;
      const c = (this.jumpCand ||= {})[k];
      if (c && c.f === v && now - c.t < 3000) { delete this.jumpCand[k]; continue; }
      this.jumpCand[k] = { f: v, t: now }; this.state[k] = b;
      this.logLine('warn', null, 'Radio reported ' + (v / 1e6).toFixed(6) + ' MHz (' + (k === 'freqA' ? 'VFO A' : 'VFO B') + ') – shown only if the next report agrees');
    }
    // the same for a switch between VFO A and B (or split) reported by the radio: one report alone could be damaged
    for (const [k, b] of [['vfo', vfo0], ['split', split0]]) {
      const v = this.state[k]; if (v === b || k in keep) continue;
      const c = (this.jumpCand ||= {})[k];
      if (c && c.f === v && now - c.t < 3000) { delete this.jumpCand[k]; continue; }
      this.jumpCand[k] = { f: v, t: now }; this.state[k] = b;
      if (k === 'vfo' && b === 'A') this.state.freqB = beforeB; else if (k === 'vfo') this.state.freqA = before;   // its frequency went to the other VFO
    }
    for (const [k, b] of [['freqA', before], ['freqB', beforeB]]) if (b > 0 && Math.abs(this.state[k] - b) >= 500 && Math.abs(this.state[k] - b) <= 100000)
      this.logLine('info', null, `Radio moved ${k === 'freqA' ? 'VFO A' : 'VFO B'}: ${(b / 1e6).toFixed(6)} → ${(this.state[k] / 1e6).toFixed(6)} MHz (tuned on the radio, or a report taken from it)`);
    if (this.state.freqA !== before) this.emit('externalTune');
    this.emit('state');
  }
  touch(...keys) { const t = performance.now() + GUARD_MS; for (const k of keys) this.guard[k] = t; }
  /** Switch the radio's USB sound card between I/Q and normal audio (QMX / QMX+). */
  setIq(on) { this.iqWanted = on; if (this.connected && this.profile.caps.iq && this.driver.setIq) { this.send(this.driver.setIq(on)); this.logLine('info', null, on ? 'Radio set to I/Q mode (Q91)' : 'Radio set to audio mode (Q90)'); } }
  send(cmds) { if (this.connected && cmds && cmds.length) this.queue.push(cmds); return cmds && cmds.length > 0; }

  /* ---------- operator actions ---------- */
  get freq() { return this.state.vfo === 'B' ? this.state.freqB : this.state.freqA; }
  setFreq(hz, vfo = this.state.vfo) {
    if (this.state.lock) return;
    hz = Math.round(clamp(hz, 30000, 74000000));
    if (vfo === 'B') this.state.freqB = hz; else this.state.freqA = hz;
    this.touch(vfo === 'B' ? 'freqB' : 'freqA');
    (this.sentF ||= {})[vfo === 'B' ? 'freqB' : 'freqA'] = { f: hz, t: performance.now() };
    this.send(this.driver.setFreq(vfo, hz, this.state));
    this.emit('state');
  }
  tune(delta) { this.setFreq(this.freq + delta); }
  setMode(mode) {
    if (!this.modeOk(mode)) return false;
    this.state.mode = mode; this.touch('mode'); this.send(this.driver.setMode(mode, this.state)); this.emit('state'); return true;
  }
  setControl(id, v) {
    const key = { agcF: 'agc', agcM: 'agc', agcS: 'agc' }[id] || id;
    this.state[key] = key === 'agc' ? id.slice(3) : v; this.touch(key);
    if (id === 'pwr') { const max = this.settings.get('maxPower') ?? this.profile.caps.maxPower; v = Math.min(v, max); this.state.pwr = v; }
    const ok = this.send(this.driver.setControl(id, v, this.state)); this.emit('state'); return ok;
  }
  vfoOp(op) {
    const st = this.state, cmds = this.driver.vfoOp(op, st);
    if (op === 'A' || op === 'B') { st.vfo = op; this.touch('vfo'); }
    if (op === 'aeqb') { if (st.vfo === 'B') st.freqA = st.freqB; else st.freqB = st.freqA; this.touch('freqA', 'freqB'); }
    if (op === 'swap') { [st.freqA, st.freqB] = [st.freqB, st.freqA]; this.touch('freqA', 'freqB'); }
    if (op === 'split') { st.split = !st.split; this.touch('split'); if (st.split && this.driver.kw && this.driver.kw.splitViaSP && st.vfo === 'B') { st.vfo = 'A'; this.touch('vfo'); } }
    this.send(cmds); this.emit('state');
  }
  setRit(kind, on, offset = this.state.ritOffset) {
    this.state[kind] = on; this.state.ritOffset = offset; this.touch(kind);
    const cmds = kind === 'xit' && this.driver.setRit.length >= 3 ? this.driver.setRit(on, offset, 'xit') : this.driver.setRit(on, offset);
    this.send(cmds); this.emit('state');
  }
  sendCW(text) { return this.send(this.driver.sendCW(text)); }
  stopCW() { this.queue.clear(); this.queue.push(this.driver.stopCW(), { front: true }); }

  /* ---------- terminal log (timestamps, ASCII and hex) ---------- */
  logLine(kind, bytes, label) {
    if (kind === 'rxraw') return;
    const t = new Date(), ts = t.toISOString().slice(11, 23);
    const line = { ts, kind, ascii: bytes ? dec(bytes).replace(/[^\x20-\x7E]/g, '.') : '', hex: bytes ? hex(bytes) : '', label: label || '' };
    this.terminal.push(line); if (this.terminal.length > 2000) this.terminal.splice(0, 500);
    this.emit('log', line);
  }
}
