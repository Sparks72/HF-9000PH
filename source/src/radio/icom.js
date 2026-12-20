/* ==========================================================================
   Icom CI-V drivers (binary)
   - IC7300Driver       IC-7300, "CI-V Reference Guide" / full manual chapter 19
   - GenericIcomDriver  any CI-V radio: address, command subset and data-mode support are configurable
   Frame: FE FE <to> <from> <cmd> [sub] [data] FD.  OK = FB, NG = FA.
   Frequencies are 5 bytes of packed BCD, least significant byte first.
   Levels (14 xx) and meters (15 xx) are 2 bytes of BCD, 0000–0255.
   Echo: on the USB port the radio may echo our own frames – frames whose sender is the controller are dropped.
   Transceive: the radio may send unsolicited 00 (frequency) and 01 (mode) frames addressed to 00.
   ========================================================================== */
import { RadioDriver, cmd } from './driver.js';
import { clamp, interp, hex } from './common.js';

export const bcdToNum = (b, lsbFirst = true) => { let n = 0; const a = lsbFirst ? Array.from(b).reverse() : Array.from(b); for (const x of a) n = n * 100 + (x >> 4) * 10 + (x & 15); return n; };
export const numToBcd = (n, bytes, lsbFirst = true) => { const out = []; for (let i = 0; i < bytes; i++) { const v = n % 100; out.push(((Math.floor(v / 10)) << 4) | (v % 10)); n = Math.floor(n / 100); } return lsbFirst ? out : out.reverse(); };
const lvl = b => bcdToNum(b, false);                       // 14/15 xx: 2 bytes, most significant first ("0255" = 02 55)
const lvlBytes = v => numToBcd(Math.round(clamp(v, 0, 255)), 2, false);

const MODE_OUT = { LSB: 0x00, USB: 0x01, AM: 0x02, CW: 0x03, RTTY: 0x04, FM: 0x05, 'CW-R': 0x07 };
const MODE_IN = { 0: 'LSB', 1: 'USB', 2: 'AM', 3: 'CW', 4: 'RTTY', 5: 'FM', 7: 'CW-R', 8: 'RTTY' };
// IC-7300 documented meter calibration points (CI-V reference, command 15)
export const IC7300_CAL = {
  s: [[0, -54], [120, 0], [241, 60]],                       // 0000 = S0, 0120 = S9, 0241 = S9+60 dB
  po: [[0, 0], [143, 50], [213, 100]],                       // % of rated power
  swr: [[0, 1], [48, 1.5], [80, 2], [120, 3]],
  alc: [[0, 0], [120, 1]],                                   // 0000–0120 = ALC zone
  comp: [[0, 0], [130, 15], [241, 30]],                      // dB
  vd: [[0, 0], [13, 10], [241, 16]],                         // volts
  id: [[0, 0], [97, 10], [146, 15], [241, 25]],              // amps
};

export class IcomDriver extends RadioDriver {
  get rig() { return parseInt(this.cfg.civAddr ?? this.p.civ.addr, 16) & 0xFF; }
  get me() { return parseInt(this.cfg.ctrlAddr ?? 'E0', 16) & 0xFF; }
  has(c) { return this.p.civ.cmds.has(c); }
  nextFrame() {
    let s = -1; for (let i = 0; i + 1 < this.buf.length; i++) if (this.buf[i] === 0xFE && this.buf[i + 1] === 0xFE) { s = i; break; }
    if (s < 0) { if (this.buf.length && this.buf[this.buf.length - 1] !== 0xFE) this.buf = new Uint8Array(0); return null; }
    let st = s; while (st + 1 < this.buf.length && this.buf[st + 1] === 0xFE) st++;   // collapse repeated preambles
    const e = this.buf.indexOf(0xFD, st); if (e < 0) { this.buf = this.buf.slice(s); return null; }
    const body = this.buf.slice(st + 1, e); this.buf = this.buf.slice(e + 1);
    if (body.length < 3) return this.nextFrame();
    const fr = { to: body[0], from: body[1], cmd: body[2], data: body.slice(3), bytes: body };
    if (fr.from === this.me) return this.nextFrame();                                 // our own echo
    return fr;
  }
  describe(f) { return 'FE FE ' + hex(f.bytes) + ' FD'; }
  frame(cmdNo, sub = [], data = [], opts = {}) {
    const b = new Uint8Array([0xFE, 0xFE, this.rig, this.me, cmdNo, ...sub, ...data, 0xFD]);
    return cmd(b, Object.assign({ timeout: this.cfg.timeout || 500 }, opts));
  }
  /** A read: the reply repeats the command (and sub-command) bytes. */
  read(cmdNo, sub = [], key) {
    return this.frame(cmdNo, sub, [], { poll: true, key: key || 'get:' + cmdNo + ':' + sub.join('.'),
      expect: f => f.from === this.rig && (f.cmd === 0xFA || (f.cmd === cmdNo && sub.every((x, i) => f.data[i] === x))) });
  }
  /** A write: the radio answers FB (OK) or FA (NG). */
  write(cmdNo, sub, data, key) {
    return this.frame(cmdNo, sub, data, { key: key || 'set:' + cmdNo + ':' + sub.join('.'), expect: f => f.from === this.rig && (f.cmd === 0xFB || f.cmd === 0xFA) });
  }
  connectCommands() { return [this.read(0x19, [0x00], 'get:id')]; }
  pollCommands(cycle, st) {
    const out = [this.read(0x03), this.read(0x04), this.read(0x1C, [0x00])];
    if (this.has('1A06')) out.push(this.read(0x1A, [0x06]));
    if (st.tx) for (const s of [0x11, 0x12, 0x13, 0x14, 0x16]) out.push(this.read(0x15, [s]));
    else out.push(this.read(0x15, [0x02]));
    if (cycle % 5 === 2) out.push(this.read(0x15, [0x15]));
    if (cycle % 6 === 4) {
      for (const s of [0x01, 0x02, 0x03, 0x0A, 0x0B, 0x0C, 0x09]) out.push(this.read(0x14, [s]));
      for (const s of [0x02, 0x12, 0x22, 0x40, 0x41, 0x48, 0x46, 0x47, 0x45, 0x50]) out.push(this.read(0x16, [s]));
      out.push(this.read(0x11), this.read(0x0F), this.read(0x21, [0x00]), this.read(0x21, [0x01]), this.read(0x21, [0x02]));
    }
    return out;
  }
  parse(f, st) {
    if (f.from !== this.rig) return false;
    const d = f.data, cal = this.p.civ.cal;
    switch (f.cmd) {
      case 0x00: case 0x03: if (d.length >= 5) { const hz = bcdToNum(d.slice(0, 5)); if (st.vfo === 'B') st.freqB = hz; else st.freqA = hz; } return true;
      case 0x01: case 0x04: { const m = MODE_IN[d[0]]; if (m) st.baseMode = m; if (d[1]) st.filter = 'FIL' + d[1]; st.mode = this.combineMode(st); return true; }
      case 0x0F: st.split = d[0] === 1; return true;
      case 0x11: st.att = d[0] > 0; return true;
      case 0x19: if (d[0] === 0) st.identity = 'CI-V ' + hex(d.slice(1)); return true;
      case 0x1A: if (d[0] === 0x06) { st.dataMode = d[1] > 0; st.mode = this.combineMode(st); } return true;
      case 0x1C: if (d[0] === 0x00) st.tx = d[1] === 1; if (d[0] === 0x01) st.tuner = d[1] > 0; return true;
      case 0x21: if (d[0] === 0x00 && d.length >= 4) st.ritOffset = bcdToNum(d.slice(1, 3)) * (d[3] ? -1 : 1); if (d[0] === 0x01) st.rit = d[1] === 1; if (d[0] === 0x02) st.xit = d[1] === 1; return true;
      case 0x14: {
        const v = lvl(d.slice(1, 3)) / 255;
        const map = { 0x01: 'af', 0x02: 'rf', 0x03: 'sql', 0x0B: 'mic', 0x06: 'nrLevel', 0x15: 'monLevel' };
        if (map[d[0]]) st[map[d[0]]] = v;
        if (d[0] === 0x0A) st.pwr = Math.round(v * this.p.caps.maxPower);
        if (d[0] === 0x0C) st.cwSpeed = Math.round(6 + v * 42);           // 0000 = 6 WPM … 0255 = 48 WPM
        if (d[0] === 0x09) st.cwPitch = Math.round(300 + v * 600);        // 0000 = 300 Hz … 0255 = 900 Hz
        return true;
      }
      case 0x15: {
        const raw = lvl(d.slice(1, 3));
        switch (d[0]) {
          case 0x02: st.sDb = cal ? interp(cal.s, raw) : null; break;
          case 0x11: st.poRaw = raw; st.po = cal ? interp(cal.po, raw) / 100 * this.p.caps.maxPower : null; break;
          case 0x12: st.swrRaw = raw; st.swr = cal ? interp(cal.swr, raw) : null; break;
          case 0x13: st.alc = cal ? interp(cal.alc, raw) : raw / 255; break;
          case 0x14: st.comp = cal ? interp(cal.comp, raw) : null; break;
          case 0x15: st.vd = cal ? interp(cal.vd, raw) : null; break;
          case 0x16: st.id = cal ? interp(cal.id, raw) : null; break;
        }
        return true;
      }
      case 0x16: {
        const on = d[1] > 0, m = { 0x22: 'nb', 0x40: 'nr', 0x41: 'anf', 0x48: 'notch', 0x46: 'vox', 0x45: 'moni', 0x50: 'lock' };
        if (m[d[0]]) st[m[d[0]]] = on;
        if (d[0] === 0x02) st.pre = d[1];
        if (d[0] === 0x12) st.agc = [null, 'F', 'M', 'S'][d[1]] || null;
        if (d[0] === 0x47) st.bkin = d[1] > 0;
        return true;
      }
      case 0x27: if (d[0] === 0x00) { this.onScope && this.onScope(d); } return true;
      case 0xFB: case 0xFA: return true;
    }
    return false;
  }
  combineMode(st) {
    const b = st.baseMode || 'USB';
    if (st.dataMode) { if (b === 'USB') return 'USB-D'; if (b === 'LSB') return 'LSB-D'; }
    return b;
  }
  setFreq(vfo, hz, st) {
    // 05 sets the selected VFO. To set the other VFO, the documented route is: select it (07 00/01), set, select back.
    if (!st || (vfo === 'B') === (st.vfo === 'B')) return [this.write(0x05, [], numToBcd(Math.round(hz), 5), 'freq' + vfo)];
    if (!this.has('07')) return [];
    const there = vfo === 'B' ? 0x01 : 0x00, back = vfo === 'B' ? 0x00 : 0x01;
    return [this.write(0x07, [there], [], 'vfo:t'), this.write(0x05, [], numToBcd(Math.round(hz), 5), 'freq' + vfo + 'x'), this.write(0x07, [back], [], 'vfo:b')];
  }
  setMode(mode, st) {
    const data = mode === 'USB-D' || mode === 'LSB-D' || mode === 'DATA';
    const base = mode === 'USB-D' || mode === 'DATA' ? 'USB' : mode === 'LSB-D' ? 'LSB' : mode;
    if (MODE_OUT[base] == null) return [];
    const fil = parseInt((st && st.filter || 'FIL1').slice(3), 10) || 1;
    const out = [this.write(0x06, [], [MODE_OUT[base], fil], 'mode')];
    if (this.has('1A06')) out.push(this.write(0x1A, [0x06], data ? [0x01, fil] : [0x00, 0x00], 'datamode'));
    else if (data) return [];
    return out;
  }
  setTx(on) { return [this.write(0x1C, [0x00], [on ? 0x01 : 0x00], 'tx')]; }
  vfoOp(op, st) {
    switch (op) {
      case 'A': return [this.write(0x07, [0x00], [], 'vfo')];
      case 'B': return [this.write(0x07, [0x01], [], 'vfo')];
      case 'aeqb': return [this.write(0x07, [0xA0], [], 'aeqb')];
      case 'swap': return [this.write(0x07, [0xB0], [], 'swap')];
      case 'split': return [this.write(0x0F, [], [st.split ? 0x00 : 0x01], 'split')];
    }
    return [];
  }
  setRit(on, offset, which = 'rit') {
    const out = [this.write(0x21, [which === 'xit' ? 0x02 : 0x01], [on ? 1 : 0], which)];
    if (on) out.push(this.write(0x21, [0x00], [...numToBcd(Math.min(9999, Math.abs(Math.round(offset))), 2), offset < 0 ? 1 : 0], 'ritofs'));
    return out;
  }
  setControl(id, v) {
    const L = (s, val) => [this.write(0x14, [s], lvlBytes(val), 'ctl:' + id)];
    const B = (s, val) => [this.write(0x16, [s], [val], 'ctl:' + id)];
    switch (id) {
      case 'af': return L(0x01, v * 255); case 'rf': return L(0x02, v * 255); case 'sql': return L(0x03, v * 255);
      case 'pwr': return L(0x0A, v / this.p.caps.maxPower * 255); case 'mic': return L(0x0B, v * 255);
      case 'cwSpeed': return L(0x0C, (v - 6) / 42 * 255); case 'cwPitch': return L(0x09, (v - 300) / 600 * 255);
      case 'nrLevel': return L(0x06, v * 255); case 'monLevel': return L(0x15, v * 255); case 'notchFreq': return L(0x0D, v);
      case 'ifShift': return [...L(0x07, 128 + v / 1200 * 127), this.write(0x14, [0x08], lvlBytes(128 + v / 1200 * 127), 'ctl:pbt2')];
      case 'att': return [this.write(0x11, [], [v ? 0x20 : 0x00], 'ctl:att')];
      case 'pre': return B(0x02, v ? 1 : 0);
      case 'agcF': return B(0x12, 1); case 'agcM': return B(0x12, 2); case 'agcS': return B(0x12, 3);
      case 'nb': return B(0x22, v ? 1 : 0); case 'nr': return B(0x40, v ? 1 : 0); case 'anf': return B(0x41, v ? 1 : 0); case 'notch': return B(0x48, v ? 1 : 0);
      case 'vox': return B(0x46, v ? 1 : 0); case 'bkin': return B(0x47, v ? 1 : 0); case 'moni': return B(0x45, v ? 1 : 0); case 'lock': return B(0x50, v ? 1 : 0);
      case 'tuner': return [this.write(0x1C, [0x01], [v === 'tune' ? 2 : v ? 1 : 0], 'ctl:tuner')];
    }
    return [];
  }
  /** 17: send CW message, up to 30 characters per command; 17 FF stops sending. */
  sendCW(text) {
    const t = text.toUpperCase().replace(/[^A-Z0-9 .,?/=+\-@^*]/g, ''); const out = [];
    for (let i = 0; i < t.length; i += 30) out.push(this.write(0x17, [], Array.from(t.slice(i, i + 30), c => c.charCodeAt(0)), 'cw' + i));
    return out;
  }
  stopCW() { return [this.write(0x17, [], [0xFF], 'cwstop')]; }
  /** Spectrum scope (27 10 on, 27 11 output on). Waveform frames (27 00) are parsed by the SpectrumAnalyser. */
  scopeOn(on) { return this.has('27') ? [this.write(0x27, [0x10], [on ? 1 : 0], 'scope'), this.write(0x27, [0x11], [on ? 1 : 0], 'scopeout')] : []; }
}
export class IC7300Driver extends IcomDriver { }
export class GenericIcomDriver extends IcomDriver { }
