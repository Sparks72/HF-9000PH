/* ==========================================================================
   PtcStation – the SCS PTC in WA8DED host mode on its own USB / COM port.
   The host-mode engine is World Wide Packet's (DJ0CU): entering host mode
   (JHOST1, or resync with ^A if the PTC is already in it), one exchange at a
   time, G polling through channel 255, L for unsent frames, PTCStart after
   host mode and PTCClose before JHOST0.
   Pactor runs on host-mode channel 31, set with PTCH 31 in terminal mode first (the PTC's own default is 4): "C call" (C %call robust, C !call long
   path) connects, D disconnects. Link state comes only from the PTC's own
   replies (CONNECTED to … / DISCONNECTED …) and is checked against its link
   status (L) before anything is sent. Channel 253 carries the radio's CAT. Nothing here runs or holds the
   port until the PTC is connected, and close() lets go of everything.
   Events: 'text' {ch, text, cls}, 'link' {ch, up, call, text}, 'state'.
   ========================================================================== */
import { WL, B2F } from './wl.js';
import { WL_VERSION } from '../version.js';

export const PACTOR_CH = 31;
const TRX_CH = 253;                    // virtual host-mode channel: a transparent line to the radio on the modem's control socket
// TERM 3 to 5 decorate the prompt: Ctrl-D before it, status bytes (30, S) and a status character after it
const plain = s => s.replace(/\x1e[\s\S]/g, '').replace(/[\x00-\x08\x0e-\x1f]/g, ''), PROMPT = { test: s => /(cmd|pac|trx|aud|fax|psk|sys|fsk|amtor|rtty|cw):[^\r\n]{0,8}$/i.test(plain(s)) };
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const bin2str = a => { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return s; };
export const str2bin = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
export const isCallish = s => /^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}(-\d{1,2})?$/i.test(String(s).trim());

export class PtcStation extends EventTarget {
  constructor(app) {
    super();
    this.app = app;
    this.ser = { port: null, reader: null, writer: null, buf: [], wake: null, open: false, host: false };
    this.H = { busy: Promise.resolve(), poll255: true, polls: 0, fails: 0 };
    this.pac = { state: 'free', call: '', since: 0, txq: [], unsent: 0, wl: null, wlPending: null, partial: '' };
    this.stopPoll = false; this.polling = false; this.status = 'PTC not connected'; this.statusCls = '';
    this.mycall = '';
  }
  get cfg() { return Object.assign({ baud: '57600', start: '', close: '', trx: '', trxBaud: '', trxLevel: 'V', password: '', gateways: '' }, this.app.settings.get('ptc') || {}); }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  say(text, cls) { this.emit('text', { ch: PACTOR_CH, text, cls: cls || 'sys' }); }
  setStatus(t, cls) { this.status = t; this.statusCls = cls || ''; this.emit('state'); }
  get connected() { return this.ser.host; }

  /* ---------- serial port ---------- */
  async portWrite(bytes) { if (this.ser.writer) await this.ser.writer.write(bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes)); }
  async readLoop() {
    const S = this.ser;
    while (S.open && S.port && S.port.readable) {
      S.reader = S.port.readable.getReader();
      try {
        for (;;) { const { value, done } = await S.reader.read(); if (done) break;
          for (const b of value) S.buf.push(b);
          if (S.wake) { const w = S.wake; S.wake = null; w(); } }
      } catch (e) { } finally { try { S.reader.releaseLock(); } catch (e) { } }
      if (!S.open) break;
      await sleep(50);
    }
  }
  waitData(ms) { return new Promise(r => { const t = setTimeout(() => { this.ser.wake = null; r(); }, ms); this.ser.wake = () => { clearTimeout(t); r(); }; }); }
  async readFor(ms) { const end = Date.now() + ms; while (Date.now() < end) await this.waitData(end - Date.now()); const s = bin2str(Uint8Array.from(this.ser.buf)); this.ser.buf = []; return s; }

  /** one host-mode answer from the buffer, or null if it is not complete yet */
  parseAnswer() {
    const b = this.ser.buf;
    if (b.length < 2) return null;
    const ch = b[0], code = b[1];
    if (code === 0) { b.splice(0, 2); return { ch, code, data: '' }; }
    if (code >= 1 && code <= 5) {
      const z = b.indexOf(0, 2); if (z < 0) return null;
      const data = bin2str(Uint8Array.from(b.slice(2, z))); b.splice(0, z + 1); return { ch, code, data };
    }
    if (code === 6 || code === 7) {
      if (b.length < 3) return null; const n = b[2] + 1;
      if (b.length < 3 + n) return null;
      const data = bin2str(Uint8Array.from(b.slice(3, 3 + n))); b.splice(0, 3 + n); return { ch, code, data };
    }
    b.shift(); return { ch, code: -1, data: '' };     // out of step
  }
  /** one exchange: frame out, answer back; exchanges never overlap */
  host(ch, code, data) {
    const run = async () => {
      if (!this.ser.host) throw new Error('not in host mode');
      const d = typeof data === 'string' ? str2bin(data) : data;
      if (!d.length || d.length > 256) throw new Error('frame length');
      await this.portWrite([ch, code, d.length - 1, ...d]);
      const end = Date.now() + 2500;
      for (;;) {
        const a = this.parseAnswer(); if (a) { this.H.fails = 0; return a; }
        if (Date.now() > end) { this.H.fails++; throw new Error('PTC does not answer'); }
        await this.waitData(end - Date.now());
      }
    };
    const p = this.H.busy.then(run, run); this.H.busy = p.catch(() => { }); return p;
  }
  async cmd(ch, t) {
    const a = await this.host(ch, 1, t);
    if (this.cfg.trace && t !== 'G' && t !== 'L') this.say('→ modem [' + ch + '] ' + t + '     ← ' + (a.data ? a.data.replace(/\s+/g, ' ').trim() : a.code === 2 ? 'refused' : 'OK'));
    return a;
  }

  /** Connect PTC: choose the port, open it, host mode, PTCStart, start polling. */
  async open(port) {
    if (this.ser.open) return true;
    if (!('serial' in navigator)) throw new Error('this browser cannot reach serial ports – use Chrome or Edge');
    const S = this.ser, cfg = this.cfg;
    try { S.port = port || await navigator.serial.requestPort(); await S.port.open({ baudRate: +cfg.baud || 57600, bufferSize: 16384 }); }
    catch (e) { S.port = null; if (e.name === 'NotFoundError') return false; throw new Error('could not open the PTC port: ' + e.message); }
    S.open = true; S.writer = S.port.writable.getWriter(); S.buf = [];
    this.readLoop();
    this.setStatus('Looking for the PTC…', 'amber');
    this.oldCh = this.oldTerm = undefined; this.setUp = false;
    if (!(await this.enterHost(true))) { this.setStatus('No answer from the PTC – check the speed and the cable', 'red'); await this.close(true); return false; }
    await this.afterHost();
    return true;
  }
  /** one command in the PTC's terminal mode; the answer up to the next prompt */
  async term(t, ms = 900) {
    const S = this.ser; S.buf = []; await this.portWrite(str2bin(t + '\r')); const end = Date.now() + ms; let s = '';
    while (Date.now() < end) { await this.waitData(end - Date.now()); s = bin2str(Uint8Array.from(S.buf)); if (PROMPT.test(s) && s.length > t.length) break; }
    s = plain(s); S.buf = []; if (this.cfg.trace) this.say('→ modem (terminal) ' + t + '     ← ' + (s.replace(/\s+/g, ' ').trim() || 'no answer')); return s;
  }
  /** Terminal mode, before host mode: what cannot be set in host mode. The PTC gives Pactor host-mode channel 4 unless told otherwise;
      a call on any other channel goes out as packet radio (found by a user with an SCS DR modem: "INVALID CALLSIGN: %…"). */
  async termSetup() {
    const op = this.app.settings.get('operator') || {};
    if (this.oldTerm === undefined) { const m = /TERM\w*\W+(\d)\b/i.exec(await this.term('TERM')); this.oldTerm = m ? +m[1] : null; }
    await this.term('TERM 0');                                 // the simplest terminal mode; put back on release
    await this.term('Quit');                                   // out of a sub-menu (pac:, trx: …); in the main menu it is refused, which is fine
    if (op.call) await this.term('MYcall ' + op.call.toUpperCase());
    if (this.oldCh === undefined) { const m = /PTChn?\W+(\d{1,2})\b/i.exec(await this.term('PTCH')); this.oldCh = m ? +m[1] : null; }
    await this.term('PTCH ' + PACTOR_CH);                      // checked, and set again, in host mode: pactorChannel()
    const c = this.trxCommand(); if (c) { const b = await this.term(c); if (/ERROR|INVALID|UNKNOWN/i.test(b)) this.say('PTC: ' + c + ' – ' + b.replace(/\s+/g, ' ').trim(), 'err'); }
  }
  /** type, speed and level of the modem's control socket, if the operator chose a speed; otherwise as stored in the modem */
  trxCommand() {
    const t = this.cfg, r = this.app.radio; if (t.trx !== 'ptc' || !t.trxBaud) return null;
    const kind = r.profile.civ ? 'I' : r.profile.y || r.profileId === 'yaesuLegacy' ? 'Y' : 'K';
    return 'TRX TY ' + kind + ' ' + t.trxBaud + ' ' + (kind === 'I' ? '$' + ((r.cfg.civ && r.cfg.civ.addr) || r.profile.civ.addr) : 'A') + ' ' + (t.trxLevel === 'T' ? 'T' : 'V');
  }
  /** fresh: a new start (the PTC is taken through terminal mode, to be set up there); otherwise only back into step, keeping a link */
  async enterHost(fresh) {
    const S = this.ser; S.host = false; S.buf = [];
    const prompt = async () => { S.buf = []; await this.portWrite(str2bin('\r')); return PROMPT.test(await this.readFor(500)); };
    let term = await prompt();
    if (!term) {
      // perhaps already in host mode but out of step: ^A until the PTC answers
      let synced = false;
      for (let i = 0; i < 40 && !synced; i++) {
        await this.portWrite([1]); await this.waitData(70);
        if (S.buf.length >= 3 && S.buf[1] === 2) { await this.readFor(150); synced = true; }
        else if (S.buf.length >= 2 && S.buf[1] === 0) { await this.readFor(100); synced = true; }
      }
      S.buf = [];
      if (synced && fresh) { S.host = true; await this.cmd(0, 'JHOST0').catch(() => { }); S.host = false; await this.readFor(400); term = await prompt(); }
      else if (!synced) { await this.portWrite(str2bin('\x1b\r')); await this.readFor(300); term = await prompt(); }
      if (!synced && !term) { await this.portWrite(str2bin('\x1bJHOST1\r')); await this.readFor(400); }
    }
    if (term) { await this.termSetup(); this.setUp = true; await this.portWrite(str2bin('\x1bJHOST1\r')); await this.readFor(400); }
    S.buf = []; S.host = true;
    try { const a = await this.cmd(0, 'I'); if (a.code === 1 || a.code === 0) return true; } catch (e) { }
    S.host = false; return false;
  }
  /** The Pactor channel once more in host mode, where # passes a command to the modem's normal command level. A user's SCS modem took it
      only this way (#PTC 31). Then the modem is asked what it has. */
  async pactorChannel() {
    const read = async () => { const a = await this.cmd(0, '#PTC').catch(() => null), m = a && /PTC\w*\W+(\d{1,2})\b/i.exec(a.data); return m ? +m[1] : null; };
    if (this.oldCh == null) this.oldCh = await read();
    const a = await this.cmd(0, '#PTC ' + PACTOR_CH).catch(() => null), n = await read();
    if (n === PACTOR_CH) this.say('Pactor channel ' + PACTOR_CH + ' set, confirmed by the modem');
    else if (n != null || (a && a.code === 2)) this.say('The modem did not take Pactor channel ' + PACTOR_CH + (n != null ? ', it has ' + n : '') + (a && a.data ? ' (' + a.data.replace(/\s+/g, ' ').trim() + ')' : ''), 'err');
    else this.say('Pactor channel ' + PACTOR_CH + ' sent to the modem (#PTC ' + PACTOR_CH + ')');
  }
  async afterHost() {
    const op = this.app.settings.get('operator') || {}, cfg = this.cfg;
    this.mycall = (op.call || '').toUpperCase();
    if (this.mycall) await this.cmd(0, 'I ' + this.mycall).catch(() => { });
    await this.pactorChannel();
    if (!this.setUp) for (const c of [this.mycall && 'MYcall ' + this.mycall, this.trxCommand()]) if (c) await this.cmd(0, '#' + c).catch(() => { });   // terminal mode was not reached: the same through #
    for (const l of (cfg.start || '').split(/\r?\n/)) if (l.trim()) { const a = await this.cmd(0, l.trim()).catch(() => null); if (a && a.code === 2) this.say('PTC: ' + l.trim() + ' – ' + a.data, 'err'); }
    // a Pactor link already up before we started?
    const a = await this.cmd(PACTOR_CH, 'C').catch(() => null), m = a && /CONNECTED to (\S+)/i.exec(a.data);
    if (m && !/DISCONNECTED/i.test(a.data)) this.linkUp(m[1], false, true);
    this.setStatus('PTC in host mode · ' + (this.mycall || 'no callsign set'), 'green');
    this.say('PTC in host mode, callsign ' + (this.mycall || '(none set – see Settings → Radio & operator)'));
    this.pollLoop();
  }
  /** Release PTC: PTCClose, back to terminal mode, port closed – nothing of it left running. */
  async close(quiet) {
    this.stopPoll = true;
    const S = this.ser;
    if (S.host && !quiet) {
      for (const l of (this.cfg.close || '').split(/\r?\n/)) if (l.trim()) await this.cmd(0, l.trim()).catch(() => { });
      if (this.oldCh && this.oldCh !== PACTOR_CH) await this.cmd(0, '#PTC ' + this.oldCh).catch(() => { });
      await this.cmd(0, 'JHOST0').catch(() => { });
      S.host = false; await this.readFor(300);
      if (this.oldCh && this.oldCh !== PACTOR_CH) await this.term('PTCH ' + this.oldCh);
      if (this.oldTerm) await this.term('TERM ' + this.oldTerm);   // other programs find the modem as it was
    }
    if (this.pac.wl) this.pac.wl.close();
    S.host = false; S.open = false;
    try { if (S.reader) await S.reader.cancel(); } catch (e) { }
    try { if (S.writer) S.writer.releaseLock(); } catch (e) { }
    try { if (S.port) await S.port.close(); } catch (e) { }
    S.port = S.reader = S.writer = null; S.buf = [];
    Object.assign(this.pac, { state: 'free', call: '', txq: [], unsent: 0, wl: null, wlPending: null });
    while (this.polling) await sleep(50);
    if (!quiet) this.setStatus('PTC not connected', '');
  }

  /* ---------- polling ---------- */
  async pollLoop() {
    if (this.polling) return; this.polling = true; this.stopPoll = false;
    let tick = 0;
    while (!this.stopPoll && this.ser.host) {
      let got = 0;
      try {
        await this.sendQueued();
        got = await this.pollOnce();
        if (++tick % 5 === 0 || this.pac.claim || this.pac.txq.length || this.pac.unsent) await this.statusOnce();
        this.H.polls++;
        if (this.statusCls === 'red') this.setStatus('PTC in host mode · ' + (this.mycall || 'no callsign set'), 'green');
      } catch (e) {
        if (this.stopPoll) break;
        this.setStatus('PTC does not answer', 'red');
        if (this.H.fails > 4) { await sleep(1000); if (await this.enterHost()) this.setStatus('PTC in host mode', 'green'); }
      }
      if (!got) await sleep(Date.now() < (this.catUntil || 0) ? 15 : 150);
    }
    this.polling = false;
  }
  async pollOnce() {
    let list = [];
    if (this.H.poll255) {
      const a = await this.host(255, 1, 'G');
      if (a.code === 1) list = Array.from(str2bin(a.data)).map(x => x - 1).filter(x => x === 0 || x === PACTOR_CH || (x === TRX_CH && this.trx));
      else if (a.code === 2) this.H.poll255 = false;
    }
    if (!this.H.poll255) list = [0, PACTOR_CH];
    if (this.trx && !list.includes(TRX_CH) && Date.now() < this.catUntil) list.unshift(TRX_CH);   // an answer from the radio is due
    let got = 0;
    for (const ch of list) for (let k = 0; k < 40; k++) {
      const a = await this.host(ch, 1, 'G');
      if (a.code === 0) break;
      got++; if (ch === TRX_CH) { if (this.trx && a.data) this.trx(str2bin(a.data)); } else this.onAnswer(a);
    }
    return got;
  }
  async statusOnce() {
    const a = await this.host(PACTOR_CH, 1, 'L');
    if (a.code === 1) { const f = a.data.trim().split(/\s+/).map(Number); this.pac.unsent = (f[2] || 0) + (f[3] || 0); this.linkState(f[5]); }
  }
  /** information frames to the Pactor channel, at most 4 outstanding */
  async sendQueued() {
    const c = this.pac;
    while (c.txq.length && c.unsent < 4) {
      const f = c.txq.shift();
      const a = await this.host(PACTOR_CH, 0, f);
      if (a.code === 2) { this.say(a.data, 'err'); c.txq = []; break; }
      c.unsent++;
      if (c.onSent) c.onSent(f.length);
    }
  }
  onAnswer(a) {
    switch (a.code) {
      case 1: if (a.data.trim()) this.emit('text', { ch: a.ch, text: a.data, cls: 'sys' }); break;
      case 2: this.emit('text', { ch: a.ch, text: a.data, cls: 'err' }); break;
      case 3: if (a.ch === PACTOR_CH) this.linkStatus(a.data); else this.emit('text', { ch: a.ch, text: a.data, cls: 'sys' }); break;
      case 7: if (a.ch === PACTOR_CH) this.received(a.data); break;
    }
  }
  /** the modem's own link state: 0 disconnected, 1 link setup, 3 disconnect requested, 2 and 4–6 connected */
  linkState(n) {
    const c = this.pac, k = c.claim; if (!k) return;
    if (n === undefined || isNaN(n) || n === 2 || n >= 4) { c.claim = null; this.linkUp(k.call, k.out); const h = c.held; c.held = ''; if (h) this.received(h); }
    else if (++k.n > 60) { c.claim = null; this.linkDown('The modem reported a connection to ' + k.call + ' but its link status says there is none'); }
  }
  linkStatus(t) {
    let m;
    if ((m = /CONNECTED to (\S+)/i.exec(t)) && !/DISCONNECTED/i.test(t)) { if (this.pac.state !== 'conn' && !this.pac.claim) this.pac.claim = { call: m[1], out: this.pac.state === 'setup', n: 0 }; return; }   // believed once the link status agrees
    if (/DISCONNECTED|LINK FAILURE|BUSY/i.test(t)) { this.linkDown(t.trim()); return; }
    this.say(t.trim());
  }
  linkUp(call, outgoing, quiet) {
    const c = this.pac; call = call.toUpperCase();
    c.state = 'conn'; c.call = call; c.since = Date.now(); c.partial = '';
    if (!quiet) this.say('Connected to ' + call, 'ok');
    this.emit('link', { ch: PACTOR_CH, up: true, call });
    if (c.wlPending && outgoing) { const k = c.wlPending; c.wlPending = null; this.winlink(k); }
  }
  linkDown(t) {
    const c = this.pac, was = c.call;
    c.state = 'free'; c.call = ''; c.txq = []; c.unsent = 0; c.wlPending = null; c.claim = null; c.held = '';
    if (c.wl) { c.wl.close(); }
    this.say(t || 'Disconnected', 'warn');
    this.emit('link', { ch: PACTOR_CH, up: false, call: was, text: t });
  }
  received(data) {
    const c = this.pac;
    if (c.claim) { c.held = (c.held || '') + data; return; }   // first words of the other station, before the link status was read
    if (c.wl) { c.wl.feed(data); return; }
    this.emit('text', { ch: PACTOR_CH, text: data, cls: 'rx' });
  }

  /* ---------- operating ---------- */
  /** kind: '' normal, '%' robust connect, '!' long path */
  async connect(call, kind = '', winlink = null) {
    call = call.trim().toUpperCase();
    if (!this.ser.host) throw new Error('connect the PTC first');
    if (!isCallish(call)) throw new Error(call + ' does not look like a callsign');
    if (this.pac.state !== 'free') throw new Error('already ' + (this.pac.state === 'conn' ? 'connected to ' + this.pac.call : 'calling'));
    this.pac.state = 'setup'; this.pac.call = call; this.pac.wlPending = winlink;
    this.say('Calling ' + call + (kind === '%' ? ' (robust connect)' : kind === '!' ? ' (long path)' : '') + (winlink ? ' for Winlink' : ''));
    this.emit('link', { ch: PACTOR_CH, up: false, call, calling: true });
    const a = await this.cmd(PACTOR_CH, 'C ' + kind + call);
    if (a.code === 2) { this.pac.state = 'free'; this.pac.wlPending = null; this.say('PTC: ' + a.data, 'err'); if (kind && /INVALID CALL/i.test(a.data)) this.say('The modem took this as packet radio, not Pactor: release the PTC, switch the modem off and on, and connect it again.', 'err'); this.emit('link', { ch: PACTOR_CH, up: false, call: '' }); }
  }
  /** first press: D (orderly); pressed again while still connected: DD (at once) */
  async disconnect() {
    if (!this.ser.host) return;
    const c = this.pac, now = Date.now(), force = c.dAt && now - c.dAt < 15000;
    c.dAt = now;
    if (c.wl) c.wl.close();
    await this.cmd(PACTOR_CH, force ? 'DD' : 'D').catch(() => { });
    this.say(force ? 'Disconnecting at once (DD)' : 'Disconnecting…');
    if (c.state === 'setup' && force) this.linkDown('Call abandoned');
  }
  /** The radio on the modem's control socket, as a serial port for the CAT driver: channel 253 passes the bytes through both ways. */
  radioPort() {
    const st = this; let ctl = null;
    return { viaPtc: true, getInfo: () => ({}), async open() { st.trx = b => { try { ctl.enqueue(b); } catch (e) { } }; }, async close() { st.trx = null; }, async setSignals() { },
      readable: new ReadableStream({ start(c) { ctl = c; }, cancel() { st.trx = null; } }),
      writable: new WritableStream({ async write(b) { for (let i = 0; i < b.length; i += 200) { st.catUntil = Date.now() + 900; const a = await st.host(TRX_CH, 0, b.slice(i, i + 200)); if (a.code === 2) throw new Error('modem: ' + a.data); } } }) };
  }
  sendText(text) {
    if (!this.ser.host) throw new Error('connect the PTC first');
    const s = text.replace(/\r?\n/g, '\r');
    for (let i = 0; i < s.length; i += 256) this.pac.txq.push(s.slice(i, i + 256));
  }
  /** a PTC command typed by the operator (on the Pactor channel) */
  async ptcCommand(t) {
    const a = await this.cmd(PACTOR_CH, t.trim());
    if (a.code === 1 || a.code === 2) this.emit('text', { ch: PACTOR_CH, text: a.data || 'OK', cls: a.code === 2 ? 'err' : 'sys' });
    else this.emit('text', { ch: PACTOR_CH, text: 'OK', cls: 'sys' });
  }

  /* ---------- Winlink over Pactor ---------- */
  winlink(job) { runWinlink(this, this.pac, job, s => { for (let i = 0; i < s.length; i += 256) this.pac.txq.push(s.slice(i, i + 256)); }); }
}
/** One Winlink mail exchange over a link that is up. st: the station (PTC or ARDOP), c: its link, write: sends bytes (a binary string). */
export function runWinlink(st, c, job, write) {
  const store = st.app.mail, target = c.call, op = st.app.settings.get('operator') || {}, cfg = st.app.settings.get('ptc') || {};
  st.say('Winlink session with ' + target);
  const sess = new B2F({
    master: false, mycall: st.mycall, target, locator: op.locator || '', password: cfg.password || '', name: 'HF9000PH', version: WL_VERSION,
    outbound: async () => (await store.all('out')).filter(m => !m.done).map(m => ({ mid: m.mid, subject: m.subject, data: m.raw })),
    hasMid: async mid => !!(await store.get(mid)),
    received: async (bytes, mid) => {
      let m; try { m = WL.parseMessage(bytes); } catch (e) { m = { mid, from: '?', to: [], subject: '(unreadable message)', body: '', files: [] }; }
      const rec = { mid: m.mid || mid, folder: 'in', from: m.from, to: m.to, cc: m.cc, subject: m.subject, date: wlIso(m.date), body: m.body, files: m.files || [], read: false, size: bytes.length, got: new Date().toISOString() };
      await store.put(rec);
      st.say('Received: “' + rec.subject + '” from ' + rec.from + (rec.files.length ? ' with ' + rec.files.length + ' attachment(s)' : ''), 'ok');
      st.emit('mail');
    },
    sent: async (mid, rejected) => { const m = await store.get(mid); if (m) { m.folder = 'sent'; m.sentAt = new Date().toISOString(); m.dup = rejected; await store.put(m); st.emit('mail'); } },
    write,
    log: (t, cls) => st.say(t, cls),
    progress: (t, frac) => { st.progress = t ? { text: t, frac } : null; st.emit('state'); }
  });
  c.wl = sess; st.emit('state');
  sess.run().then(r => {
    st.say('Winlink finished: ' + r.sent + ' sent, ' + r.received + ' received', 'ok');
    st.lastRun = r; if (job && job.done) job.done(r);
  }).catch(e => {
    st.say('Winlink stopped: ' + e.message, 'err');
    if (/unknown client/i.test(e.message)) {   // the central mail server lets only registered programs in
      const t = 'Your radio, modem and password are fine. Winlink\'s central server accepts only programs it has registered, and the HF-9000PH is not registered yet. Your mail stays in the outbox.';
      st.say(t, 'warn'); st.app.toast(t, 'warn', 12000);
    }
    if (job && job.done) job.done(null, e);
  }).finally(() => {
    c.wl = null; st.progress = null; st.emit('state'); st.emit('mail');
    if (c.state === 'conn') setTimeout(() => { if (c.state === 'conn' && !c.wl) st.disconnect(); }, 1500);
  });
}
function wlIso(d) { const m = /^(\d{4})\/(\d\d)\/(\d\d) (\d\d):(\d\d)/.exec(d || ''); return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00Z` : new Date().toISOString(); }

/* ---------- the mailbox: Winlink messages kept in this browser (IndexedDB) ---------- */
export class MailStore {
  constructor(name = 'hf9000ph-winlink') { this.name = name; this.db = null; }
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => { const s = r.result.createObjectStore('wl', { keyPath: 'mid' }); s.createIndex('folder', 'folder'); };
      r.onsuccess = () => { this.db = r.result; res(this.db); }; r.onerror = () => rej(r.error);
    });
  }
  async tx(mode, fn) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('wl', mode), st = t.objectStore('wl'); const q = fn(st); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); }
  get(mid) { return this.tx('readonly', s => s.get(mid)); }
  put(m) { return this.tx('readwrite', s => s.put(m)); }
  del(mid) { return this.tx('readwrite', s => s.delete(mid)); }
  async all(folder) { const a = await this.tx('readonly', s => s.getAll()); return (a || []).filter(m => !folder || m.folder === folder).sort((x, y) => (y.date || '').localeCompare(x.date || '')); }
  /** a new message into the outbox, built exactly as WWP builds it */
  async compose({ from, to, cc, subject, body, files }) {
    const mid = WL.makeMid(from), date = new Date(); date.setUTCSeconds(0, 0);
    const raw = WL.buildMessage({ mid, from, to, cc, subject, body, date, files: files || [] });
    const z = WL.encode(raw);
    const rec = { mid, folder: 'out', from, to, cc, subject, date: date.toISOString(), body, files: files || [], raw, size: raw.length, csize: z.length };
    await this.put(rec); return rec;
  }
}
// test mode only: the Winlink engine for the simulated gateway in the test kit
if (typeof window !== 'undefined' && /[?&]test\b/.test(location.search)) window.HFPTC = { WL, B2F };
