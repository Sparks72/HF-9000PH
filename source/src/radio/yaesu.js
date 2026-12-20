/* ==========================================================================
   Yaesu drivers
   - FT710Driver        Yaesu FT-710, "CAT Operation Reference Manual" (FT-710_CAT_OM_ENG_2306-C)
   - GenericYaesuDriver  modern ASCII Yaesu CAT with selectable dialect, or the documented
                         legacy 5-byte binary protocol of the FT-817/857/897 family.
   Notes from the FT-710 manual: FA/FB carry 9 digits; MD0x selects the mode; TX1 = CAT transmit,
   TX0 = receive; RMn reads meters (1 S, 3 COMP, 4 ALC, 5 PO, 6 SWR, 7 IDD, 8 VDD, value 000–255).
   Firmware MAIN V01-12 answers RM as RMn + nnn + "000", so only the first three digits are used.
   ========================================================================== */
import { RadioDriver, cmd } from './driver.js';
import { pad, clamp, hex } from './common.js';

const num = s => { const m = /[-+]?\d+/.exec(s); return m ? parseInt(m[0], 10) : NaN; };
export const YAESU_MODES = { LSB: '1', USB: '2', CW: '3', FM: '4', AM: '5', RTTY: '6', 'CW-R': '7', 'LSB-D': '8', 'USB-D': 'C', DATA: 'C' };
// FT-710 MD answers include extra codes (RTTY-U 9, DATA-FM A, FM-N B, AM-N D, PSK E, DATA-FM-N F)
const YAESU_MODE_IN = { 1: 'LSB', 2: 'USB', 3: 'CW', 4: 'FM', 5: 'AM', 6: 'RTTY', 7: 'CW-R', 8: 'LSB-D', 9: 'RTTY', A: 'FM', B: 'FM', C: 'USB-D', D: 'AM', E: 'USB-D', F: 'FM' };

export class YaesuAsciiDriver extends RadioDriver {
  get y() { return this.p.y; }
  has(c) { return this.y.cmds.has(c); }
  get(c) { return cmd(c + ';', { poll: true, key: 'get:' + c, expect: f => f.text.startsWith(c.slice(0, 2)) || f.text === '?;', timeout: this.cfg.timeout || 600 }); }
  set(s, key) { return cmd(s, { key: key || 'set:' + s.slice(0, 3), gap: 30 }); }
  connectCommands() { return this.has('ID') ? [this.get('ID')] : []; }
  pollCommands(cycle, st) {
    const out = [this.get('IF')];
    if (this.has('FB') && (st.split || cycle % 4 === 0)) out.push(this.get('FB'));
    out.push(this.get('TX'));
    if (st.tx) { for (const m of this.y.txMeters) out.push(this.get('RM' + m)); }
    else out.push(this.get('SM0'));
    if (cycle % 6 === 3) for (const c of this.y.slowPoll) if (this.has(c.slice(0, 2))) out.push(this.get(c));
    return out;
  }
  parse(f, st) {
    const t = f.text, c = t.slice(0, 2), v = t.slice(2, -1);
    switch (c) {
      case 'FA': st.freqA = num(v); return true;
      case 'FB': st.freqB = num(v); return true;
      case 'IF': {   // mem(3) freq(fd) clar(±dddd) rxClar txClar mode vfo/mem ctcss fixed(2) shift
        const fd = this.y.freqDigits; if (v.length < 3 + fd + 8) return false;
        st.freqA = parseInt(v.slice(3, 3 + fd), 10);
        const o = 3 + fd; st.ritOffset = parseInt(v.slice(o, o + 5), 10) || 0; st.rit = v[o + 5] === '1'; st.xit = v[o + 6] === '1';
        const m = YAESU_MODE_IN[v[o + 7]]; if (m) st.mode = m; return true;
      }
      case 'MD': { const m = YAESU_MODE_IN[v[1]]; if (m) st.mode = m; return true; }
      case 'TX': st.tx = v !== '0' && v !== ''; return true;
      case 'SM': { const n = num(v.slice(1)); if (!isNaN(n)) st.sDb = this.y.smToDb(n); return true; }
      case 'RM': {   // RMn + nnn (+ "000" on some firmware): use the first three digits only
        const k = v[0], n = parseInt(v.slice(1, 4), 10); if (isNaN(n)) return true;
        if (k === '5') { st.poRaw = n; st.po = this.y.poCal ? this.y.poCal(n) : null; }
        else if (k === '6') { st.swrRaw = n; st.swr = this.y.swrCal ? this.y.swrCal(n) : null; }
        else if (k === '4') st.alc = n / 255; else if (k === '3') st.compRaw = n;
        else if (k === '7') st.idRaw = n; else if (k === '8') st.vdRaw = n;
        return true;
      }
      case 'PC': { const n = num(v); if (!isNaN(n)) st.pwr = n; return true; }
      case 'AG': { const n = num(v.slice(1)); if (!isNaN(n)) st.af = n / 255; return true; }
      case 'RG': { const n = num(v.slice(1)); if (!isNaN(n)) st.rf = n / 255; return true; }
      case 'SQ': { const n = num(v.slice(1)); if (!isNaN(n)) st.sql = n / 255; return true; }
      case 'MG': { const n = num(v); if (!isNaN(n)) st.mic = n / 100; return true; }
      case 'KS': { const n = num(v); if (!isNaN(n)) st.cwSpeed = n; return true; }
      case 'KP': { const n = num(v); if (!isNaN(n)) st.cwPitch = 300 + n * 10; return true; }
      case 'GT': { const n = num(v.slice(1)); st.agc = [null, 'F', 'M', 'S', 'F', 'M', 'S'][n] || null; return true; }
      case 'RA': st.att = num(v.slice(1)) > 0; return true;
      case 'PA': st.pre = num(v.slice(1)) || 0; return true;
      case 'NB': st.nb = v.slice(1) === '1'; return true;
      case 'NR': st.nr = v.slice(1) === '1'; return true;
      case 'BC': st.anf = v.slice(1) === '1'; return true;
      case 'VX': st.vox = v === '1'; return true;
      case 'BI': st.bkin = v === '1'; return true;
      case 'LK': st.lock = v !== '0'; return true;
      case 'ST': st.split = v === '1'; return true;
      case 'VS': st.vfo = v === '1' ? 'B' : 'A'; return true;
      case 'ID': st.identity = 'ID' + v; return true;
    }
    return false;
  }
  setFreq(vfo, hz) { return [this.set((vfo === 'B' ? 'FB' : 'FA') + pad(hz, this.y.freqDigits) + ';', 'freq' + vfo)]; }
  setMode(mode) { const c = YAESU_MODES[mode]; return c ? [this.set('MD0' + c + ';', 'mode')] : []; }
  setTx(on) { return [cmd(on ? 'TX1;' : 'TX0;', { key: 'tx', gap: 40 })]; }
  vfoOp(op, st) {
    switch (op) {
      case 'A': case 'B': return this.has('VS') ? [this.set('VS' + (op === 'B' ? 1 : 0) + ';', 'vs')] : [];
      case 'aeqb': return this.has('AB') ? [this.set(st.vfo === 'B' ? 'BA;' : 'AB;', 'ab')] : [];
      case 'swap': return this.has('SV') ? [this.set('SV;', 'sv')] : [];
      case 'split': return this.has('ST') ? [this.set('ST' + (st.split ? 0 : 1) + ';', 'st')] : [];
    }
    return [];
  }
  setControl(id, v) {
    const out = [], S = s => out.push(this.set(s, 'ctl:' + id));
    switch (id) {
      case 'af': S('AG0' + pad(clamp(v, 0, 1) * 255, 3) + ';'); break;
      case 'rf': S('RG0' + pad(clamp(v, 0, 1) * 255, 3) + ';'); break;
      case 'sql': S('SQ0' + pad(clamp(v, 0, 1) * 255, 3) + ';'); break;
      case 'pwr': S('PC' + pad(clamp(v, 5, 100), 3) + ';'); break;
      case 'mic': S('MG' + pad(clamp(v, 0, 1) * 100, 3) + ';'); break;
      case 'cwSpeed': S('KS' + pad(clamp(v, 4, 60), 3) + ';'); break;
      case 'cwPitch': S('KP' + pad(clamp((v - 300) / 10, 0, 75), 2) + ';'); break;
      case 'ifShift': { const h = Math.round(clamp(v, -1200, 1200) / 20) * 20; S('IS00' + (h < 0 ? '-' : '+') + pad(h, 4) + ';'); break; }
      case 'agcF': case 'agcM': case 'agcS': S('GT0' + { agcF: 1, agcM: 2, agcS: 3 }[id] + ';'); break;
      case 'att': S('RA0' + (v ? 1 : 0) + ';'); break;
      case 'pre': S('PA0' + (v ? 1 : 0) + ';'); break;
      case 'nb': S('NB0' + (v ? 1 : 0) + ';'); break;
      case 'nr': S('NR0' + (v ? 1 : 0) + ';'); break;
      case 'anf': S('BC0' + (v ? 1 : 0) + ';'); break;
      case 'notch': S('BP00' + (v ? '001' : '000') + ';'); break;
      case 'notchFreq': S('BP01' + pad(clamp(v / 10, 1, 320), 3) + ';'); break;
      case 'vox': S('VX' + (v ? 1 : 0) + ';'); break;
      case 'bkin': S('BI' + (v ? 1 : 0) + ';'); break;
      case 'keyer': S('KR' + (v ? 1 : 0) + ';'); break;
      case 'moni': S('ML0' + (v ? '001' : '000') + ';'); break;
      case 'monLevel': S('ML1' + pad(clamp(v, 0, 1) * 100, 3) + ';'); break;
      case 'tuner': S('AC00' + (v === 'tune' ? 2 : v ? 1 : 0) + ';'); break;
      case 'lock': S('LK' + (v ? 1 : 0) + ';'); break;
    }
    return out.filter(c => this.has(c.label.slice(0, 2)));
  }
  /** The FT-710 keys CW text from its keyer memories: write memory 5 (KM, max 50 characters), then play it (KY). */
  sendCW(text) {
    if (!this.has('KM')) return [];
    const t = text.toUpperCase().replace(/[^A-Z0-9 .,?/=+\-]/g, '').slice(0, 50);
    return [this.set('KM5' + t + ';', 'km'), this.set('KY05;', 'ky')];
  }
  stopCW() { return this.has('KY') ? [this.set('KY00;', 'ky')] : []; }
}

export const FT710_Y = {
  freqDigits: 9,
  cmds: new Set(['FA', 'FB', 'IF', 'MD', 'TX', 'SM', 'RM', 'PC', 'AG', 'RG', 'SQ', 'MG', 'KS', 'KP', 'KR', 'KM', 'KY', 'IS', 'GT', 'RA', 'PA', 'NB', 'NR', 'BC', 'BP', 'VX', 'BI', 'ML', 'AC', 'LK', 'ST', 'VS', 'SV', 'AB', 'BA', 'ID', 'XT']),
  // The manual gives raw 000–255 readings without a calibration table: the panel shows them as uncalibrated.
  smToDb: n => n <= 130 ? -54 + n / 130 * 54 : (n - 130) / 125 * 60,
  txMeters: ['5', '6', '4'], slowPoll: ['AG0', 'RG0', 'SQ0', 'PC', 'KS', 'GT0', 'RA0', 'PA0', 'NB0', 'NR0'],
  expectId: '0800',
};
export class FT710Driver extends YaesuAsciiDriver { }

/* ---------------- legacy 5-byte binary CAT (FT-817 / FT-857 / FT-897 family) ----------------
   Every command is 5 bytes: four parameter bytes then the opcode. Frequency is 4 bytes of BCD in 10 Hz units.
   Opcodes: 01 set frequency, 07 set mode, 03 read frequency and mode (5-byte reply), 08 PTT on, 88 PTT off,
   E7 read RX status (1 byte, S-meter in the low nibble), F7 read TX status (1 byte). */
const LEG_MODE = { LSB: 0x00, USB: 0x01, CW: 0x02, 'CW-R': 0x03, AM: 0x04, FM: 0x08, 'USB-D': 0x0A, DATA: 0x0A };
const LEG_MODE_IN = { 0: 'LSB', 1: 'USB', 2: 'CW', 3: 'CW-R', 4: 'AM', 6: 'FM', 8: 'FM', 0x0A: 'USB-D', 0x0C: 'USB-D', 0x88: 'FM' };
const toBcd = n => ((Math.floor(n / 10) % 10) << 4) | (n % 10);
export class LegacyYaesuDriver extends RadioDriver {
  nextFrame(pending) {   // replies have no markers: cut them by the length the outstanding command expects
    const n = pending && pending.replyLen; if (!n || this.buf.length < n) return null;
    const raw = this.buf.slice(0, n); this.buf = this.buf.slice(n); return { bytes: raw, op: pending.op };
  }
  describe(f) { return hex(f.bytes); }
  b(p, op, opts = {}) { return cmd(new Uint8Array([...p, op]), Object.assign({ gap: 60 }, opts)); }
  pollCommands(cycle, st) {
    const out = [this.b([0, 0, 0, 0], 0x03, { poll: true, key: 'get:03', replyLen: 5, op: 0x03, expect: f => f.op === 0x03 })];
    out.push(this.b([0, 0, 0, 0], st.tx ? 0xF7 : 0xE7, { poll: true, key: 'get:sm', replyLen: 1, op: st.tx ? 0xF7 : 0xE7, expect: f => f.op === 0xF7 || f.op === 0xE7 }));
    return out;
  }
  parse(f, st) {
    const b = f.bytes;
    if (f.op === 0x03) { let hz = 0; for (let i = 0; i < 4; i++) hz = hz * 100 + (b[i] >> 4) * 10 + (b[i] & 15); st.freqA = hz * 10; const m = LEG_MODE_IN[b[4]]; if (m) st.mode = m; return true; }
    if (f.op === 0xE7) { st.sDb = (b[0] & 15) <= 9 ? -54 + (b[0] & 15) * 6 : ((b[0] & 15) - 9) * 10; return true; }
    if (f.op === 0xF7) { st.tx = !(b[0] & 0x80); return true; }
    return false;
  }
  setFreq(vfo, hz) { const t = Math.round(hz / 10); return [this.b([toBcd(Math.floor(t / 1e6) % 100), toBcd(Math.floor(t / 1e4) % 100), toBcd(Math.floor(t / 100) % 100), toBcd(t % 100)], 0x01, { key: 'freqA' })]; }
  setMode(mode) { const c = LEG_MODE[mode]; return c == null ? [] : [this.b([c, 0, 0, 0], 0x07, { key: 'mode' })]; }
  setTx(on) { return [this.b([0, 0, 0, 0], on ? 0x08 : 0x88, { key: 'tx', replyLen: 1, op: on ? 0x08 : 0x88, expect: f => f.op === 0x08 || f.op === 0x88, timeout: 400 })]; }
}
