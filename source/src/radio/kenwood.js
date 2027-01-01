/* ==========================================================================
   Kenwood-style ASCII CAT drivers
   - QMXDriver   QRP Labs QMX / QMX+  (CAT manual firmware 1.04_003: Kenwood TS-480 subset + QRP Labs extensions)
   - QDXDriver   QRP Labs QDX         (digital-only, single-tone FSK; frequency, VFO and TX commands only)
   - GenericKenwoodDriver  Kenwood TS-480 command set (the de-facto common subset)
   Every command and format here is taken from the manufacturers' CAT references.
   ========================================================================== */
import { RadioDriver, cmd } from './driver.js';
import { pad, clamp } from './common.js';

const num = s => { const m = /[-+]?\d+/.exec(s); return m ? parseInt(m[0], 10) : NaN; };

export class KenwoodDriver extends RadioDriver {
  get kw() { return this.p.kw; }      // dialect table from the profile
  has(c) { return this.kw.cmds.has(c); }
  get(c, extra = '') { return cmd(c + extra + ';', { poll: true, key: 'get:' + c + extra, expect: f => f.text.startsWith(c) || f.text === '?;', timeout: this.cfg.timeout || 600 }); }
  set(s, key) { return cmd(s, { key: key || 'set:' + s.slice(0, 2), gap: 30 }); }

  connectCommands() {
    const out = [];
    if (this.has('ID')) out.push(this.get('ID'));
    if (this.has('VN')) out.push(this.get('VN'));
    return out;
  }
  pollCommands(cycle, st) {
    const out = [];
    if (this.has('IF')) out.push(this.get('IF')); else { out.push(this.get('FA')); if (this.has('MD')) out.push(this.get('MD')); }
    if (this.has('FB') && (st.split || st.vfo === 'B' || cycle % 4 === 0)) out.push(this.get('FB'));
    if (this.keyed) out.push(this.get('KD'));
    if (st.tx) { for (const c of this.kw.txMeters) if (this.has(c.slice(0, 2))) out.push(this.get(c)); }
    else if (this.has('SM')) out.push(this.get('SM', this.kw.smArg ?? ''));
    if (cycle % 6 === 3) for (const c of this.kw.slowPoll) if (this.has(c.slice(0, 2))) out.push(this.get(c));
    return out;
  }

  parse(f, st) {
    const t = f.text, c = t.slice(0, 2), v = t.slice(2, -1);
    switch (c) {
      // frequency reports are taken only when they are exactly what the TS-480 format says: 11 digits.
      // A reply damaged on the USB line (a lost byte, two replies run together) is ignored, never shown.
      case 'FA': if (!/^\d{11}$/.test(v)) return false; st.freqA = +v; return true;
      case 'FB': if (!/^\d{11}$/.test(v)) return false; st.freqB = +v; return true;
      case 'IF': {   // TS-480 layout: freq(11) step/spaces(5) rit(±dddd) ritOn xitOn bank ch(2) tx mode vfo scan split tone toneNo(2)
        // every field must look right, or the whole reply is ignored (a damaged one could change VFO, split or TX)
        if (v.length < 33 || v.length > 36 || !/^\d{11}$/.test(v.slice(0, 11)) || !/^[+-]\d{4}$/.test(v.slice(16, 21)) ||
            !/^[01]{2}$/.test(v.slice(21, 23)) || !/^[01]$/.test(v[26]) || !/^[01]$/.test(v[28]) || !this.modeFromCode(v[27])) return false;
        const hz = parseInt(v.slice(0, 11), 10), rit = parseInt(v.slice(16, 21), 10);
        st.ritOffset = isNaN(rit) ? 0 : rit; st.rit = v[21] === '1'; st.xit = v[22] === '1';
        st.tx = v[26] === '1' || !!st.keyDown; const m = this.modeFromCode(v[27]); if (m) st.mode = m;
        st.vfo = v[28] === '1' ? 'B' : 'A'; st.split = v[30] === '1';
        if (st.vfo === 'B') st.freqB = hz; else st.freqA = hz;
        return true;
      }
      case 'MD': { const m = this.modeFromCode(v[0]); if (m) st.mode = m; return true; }
      case 'TQ': st.tx = v === '1'; return true;
      case 'KD': if (!/^[01]$/.test(v)) return false; st.hasKD = true; st.keyDown = v === '1' && !this.released; if (st.keyDown) st.tx = true; if (v === '0' && this.released) this.keyed = false; return true;   // QMX key state (newer firmware)
      case 'FR': st.vfo = v === '1' ? 'B' : 'A'; if (v === '2') st.split = true; return true;
      case 'SP': if (this.kw.splitViaSP && /^[01]$/.test(v)) { st.split = v === '1'; return true; } return false;
      case 'FT': if (this.kw.ftIsSplit) st.split = v !== '0' && v !== (st.vfo === 'B' ? '1' : '0'); return true;
      case 'SM': { const n = num(this.kw.smArg ? v.slice(1) : v); if (!isNaN(n)) st.sDb = this.kw.smToDb(n, this.cfg); return true; }
      case 'PC': { const n = num(v); if (isNaN(n)) return true; if (this.kw.pcIsReading) st.po = n / 10; else st.pwr = n; return true; }
      case 'SW': { const n = num(v); st.swr = isNaN(n) ? null : n / 100; return true; }
      case 'AG': { const n = num(v.slice(1)); if (!isNaN(n)) st.af = n / this.kw.agMax; return true; }
      case 'RG': { const n = num(v); if (!isNaN(n)) st.rf = clamp(n / this.kw.rgMax, 0, 1); return true; }
      case 'SQ': { const n = num(v.slice(1)); if (!isNaN(n)) st.sql = n / 255; return true; }
      case 'SS': if (!/^\d+$/.test(v)) return false; st.ssbSource = +v; return true;   // QMX: where the SSB sound comes from, 0 = USB
      case 'KS': { const n = num(v); if (!isNaN(n)) st.cwSpeed = n; return true; }
      case 'RT': st.rit = v === '1'; return true;
      case 'XT': st.xit = v === '1'; return true;
      case 'LK': st.lock = v !== '0'; return true;
      case 'ID': st.identity = 'ID' + v; return true;
      case 'VN': st.firmware = v; return true;
      case 'RM': { const n = num(v.slice(1)); const k = v[0]; if (k === '1') st.swrRaw = n; else if (k === '3') st.alc = n / 30; return true; }
      case 'NB': st.nb = v === '1'; return true;
      case 'NR': st.nr = v !== '0'; return true;
      case 'BC': st.anf = v !== '0'; return true;
      case 'VX': st.vox = v === '1'; return true;
      case 'PA': st.pre = num(v) || 0; return true;
      case 'RA': st.att = num(v) > 0; return true;
    }
    return false;
  }
  modeFromCode(ch) { for (const [m, c] of Object.entries(this.kw.modes)) if (c === ch) return m; return null; }

  setFreq(vfo, hz) {
    const c = vfo === 'B' ? 'FB' : 'FA'; if (!this.has(c)) return [];
    return [this.set(c + pad(hz, this.kw.freqDigits) + ';', 'freq' + vfo)];
  }
  setMode(mode) {
    if (!this.has('MD')) return []; const code = this.kw.modes[mode]; if (code == null) return [];
    return [this.set('MD' + code + ';', 'mode')];
  }
  setTx(on) {
    if (on) return this.has('TX') ? [cmd('TX;', { key: 'tx', gap: 40 })] : [];
    return this.has('RX') ? [cmd('RX;', { key: 'tx', gap: 40 })] : [];
  }
  vfoOp(op, st) {
    const out = [];
    if (op === 'A' || op === 'B') { if (this.has('FR')) out.push(this.set('FR' + (op === 'B' ? '1' : '0') + ';', 'vfo')); if (this.has('FT') && !st.split) out.push(this.set('FT' + (op === 'B' ? '1' : '0') + ';', 'ftx')); }
    // QMX: split is SP1 / SP0 (receive VFO A, transmit VFO B; the QMX cannot split the other way round, so A is selected first)
    if (op === 'split' && this.kw.splitViaSP) { if (!st.split && st.vfo === 'B' && this.has('FR')) out.push(this.set('FR0;', 'vfo')); out.push(this.set(st.split ? 'SP0;' : 'SP1;', 'split')); }
    else if (op === 'split') { if (this.kw.splitViaFR2 && this.has('FR')) out.push(this.set(st.split ? 'FR0;' : 'FR2;', 'vfo')); else if (this.has('FT')) out.push(this.set('FT' + (st.split ? (st.vfo === 'B' ? '1' : '0') : (st.vfo === 'B' ? '0' : '1')) + ';', 'ftx')); }
    if (op === 'aeqb') { const f = st.vfo === 'B' ? st.freqB : st.freqA; out.push(...this.setFreq(st.vfo === 'B' ? 'A' : 'B', f)); }
    if (op === 'swap') { out.push(...this.setFreq('A', st.freqB), ...this.setFreq('B', st.freqA)); }
    return out;
  }
  setRit(on, offset) {
    const out = [];
    if (this.has('RT')) out.push(this.set('RT' + (on ? '1' : '0') + ';', 'rt'));
    if (on && this.has('RC')) {   // clear, then apply the offset: correct whether the radio treats RU/RD as absolute or relative
      out.push(this.set('RC;', 'rc'));
      if (offset > 0 && this.has('RU')) out.push(this.set('RU' + this.kw.ritFmt(offset) + ';', 'ru'));
      if (offset < 0 && this.has('RD')) out.push(this.set('RD' + this.kw.ritFmt(-offset, true) + ';', 'rd'));
    }
    return out;
  }
  setControl(id, v, st) {
    const k = this.kw, out = [];
    const S = (s, key) => out.push(this.set(s, key || 'ctl:' + id));
    switch (id) {
      case 'af': if (this.has('AG')) S('AG0' + pad(clamp(v, 0, 1) * k.agMax, 3) + ';'); break;
      case 'rf': if (this.has('RG')) S('RG' + pad(clamp(v, 0, 1) * k.rgMax, k.rgDigits) + ';'); break;
      case 'sql': if (this.has('SQ')) S('SQ0' + pad(clamp(v, 0, 1) * 255, 3) + ';'); break;
      case 'pwr': if (this.has('PC') && !k.pcIsReading) S('PC' + pad(clamp(v, k.pwrMin, k.pwrMax), 3) + ';'); break;
      case 'cwSpeed': if (this.has('KS')) S('KS' + pad(clamp(v, k.ksMin ?? 5, 60), k.ksDigits) + ';'); break;
      case 'nb': if (this.has('NB')) S('NB' + (v ? 1 : 0) + ';'); break;
      case 'nr': if (this.has('NR')) S('NR' + (v ? 1 : 0) + ';'); break;
      case 'anf': if (this.has('BC')) S('BC' + (v ? 1 : 0) + ';'); break;
      case 'vox': if (this.has('VX')) S('VX' + (v ? 1 : 0) + ';'); else if (this.has('Q3')) S('Q3' + (v ? 1 : 0) + ';'); break;
      case 'att': if (this.has('RA')) S('RA' + (v ? '01' : '00') + ';'); break;
      case 'pre': if (this.has('PA')) S('PA' + (v ? 1 : 0) + ';'); break;
      case 'lock': if (this.has('LK')) S('LK' + (v ? 1 : 0) + ';'); break;
    }
    return out;
  }
  sendCW(text) {
    if (!this.has('KY')) return [];
    const t = text.toUpperCase().replace(/[^A-Z0-9 .,?/=+\-]/g, '');
    const out = [];
    if (this.kw.kyFixed24) for (let i = 0; i < t.length; i += 24) out.push(this.set('KY ' + t.slice(i, i + 24).padEnd(24, ' ') + ';', 'ky' + i));
    else { const n = this.kw.kyMax || 70; for (let i = 0; i < t.length; i += n) out.push(this.set('KY ' + t.slice(i, i + n) + ';', 'ky' + i)); }
    return out;
  }
  stopCW() { return this.setTx(false); }
}

/* ---------------- dialect tables ---------------- */
const QMX_CMDS = ['FA', 'FB', 'FR', 'FT', 'IF', 'MD', 'TQ', 'TX', 'RX', 'KY', 'KS', 'SM', 'SW', 'PC', 'AG', 'RG', 'RT', 'RU', 'RD', 'RC', 'ID', 'VN', 'Q3', 'QB', 'QC', 'SA', 'TB', 'LC', 'KD'];
export const QMX_KW = {
  cmds: new Set(QMX_CMDS), freqDigits: 11,
  modes: { LSB: '1', USB: '2', CW: '3', AM: '5', 'USB-D': '6', DATA: '6', 'CW-R': '7', 'LSB-D': '9' },
  agMax: 799, rgMax: 100, rgDigits: 2, pcIsReading: true, ksDigits: 2, ksMin: 0, ftIsSplit: false, splitViaFR2: false, splitViaSP: true,
  // SM; returns the S-meter in dB. The radio's absolute reference depends on the build, so the operator sets the S9 reading in Settings.
  smToDb: (n, cfg) => n - (cfg.s9Ref ?? 73),
  txMeters: ['PC', 'SW'], slowPoll: ['AG', 'RG', 'KS'],
  ritFmt: (n, neg) => (neg ? '-' : '') + Math.round(n),
};
export const QDX_KW = Object.assign({}, QMX_KW, {
  cmds: new Set(['FA', 'FB', 'FR', 'FT', 'IF', 'TQ', 'TX', 'RX', 'ID', 'VN', 'QB', 'QC']),
  modes: { 'USB-D': '2', DATA: '2' }, txMeters: [], slowPoll: [],
});
export const KENWOOD_KW = {
  cmds: new Set(['FA', 'FB', 'FR', 'FT', 'IF', 'MD', 'TX', 'RX', 'AG', 'RG', 'SQ', 'PC', 'KS', 'KY', 'SM', 'RM', 'RT', 'XT', 'RU', 'RD', 'RC', 'NB', 'NR', 'BC', 'VX', 'PA', 'RA', 'LK', 'ID']),
  freqDigits: 11, modes: { LSB: '1', USB: '2', CW: '3', FM: '4', AM: '5', RTTY: '6', 'CW-R': '7', DATA: '6' },
  agMax: 255, rgMax: 255, rgDigits: 3, pcIsReading: false, pwrMin: 5, pwrMax: 100, ksDigits: 3, ftIsSplit: true, splitViaFR2: false,
  smArg: '0', smToDb: n => n <= 15 ? -54 + n / 15 * 54 : (n - 15) / 15 * 60,   // TS-480: 0000–0015 = S0–S9, 0015–0030 = S9…+60 (approximate)
  txMeters: ['RM'], slowPoll: ['AG', 'RG', 'SQ', 'PC', 'KS'],
  ritFmt: n => pad(n, 5),
  kyFixed24: true,
};

export class QMXDriver extends KenwoodDriver {
  connectCommands() { return [...super.connectCommands()]; }
  /** Arm the radio's own CAT transmit timeout (QB/QC, documented) so a lost USB link cannot leave it transmitting. */
  armTimeout(seconds) { return [this.set('QB1;', 'qb'), this.set('QC' + Math.max(5, Math.round(seconds)) + ';', 'qc')]; }
  disarmTimeout() { return [this.set('QB0;', 'qb')]; }
  /** Key down for a steady carrier in CW (KD1). TX; alone only switches the QMX to transmit, without a signal. */
  askKey() { return [this.get('KD')]; }
  setKey(on) { if (!on) return this.setTx(false); this.keyed = true; this.released = false; return [cmd('KD1;', { key: 'tx', gap: 40 })]; }
  setTx(on) { if (on || !this.keyed) return super.setTx(on); this.released = true; return [cmd('KD0;RX;', { key: 'tx', gap: 40 })]; }   // key up first, then receive, in one go
  /** SSB sound source: 0 = the PC by USB */
  askSource() { return [this.get('SS')]; }
  setSource(n) { return [this.set('SS' + n + ';', 'ss')]; }
  /** I/Q mode: Q91 = the USB sound card carries the whole 48 kHz band as I/Q, Q90 = normal demodulated audio (as in Radio Room). */
  setIq(on) { return [this.set(on ? 'Q91;' : 'Q90;', 'iq')]; }
}
export class QDXDriver extends QMXDriver { setIq() { return []; } askKey() { return []; } }
/* Elecraft K3 / K3S – Programmer's Reference F8. S-meter in the basic form: 6 = S9, then 3 steps for 20 dB. */
export const K3_KW = {
  cmds: new Set(['FA', 'FB', 'FR', 'FT', 'IF', 'MD', 'TX', 'RX', 'AG', 'RG', 'PC', 'KS', 'KY', 'SM', 'RT', 'XT', 'NB', 'PA', 'RA', 'LK', 'ID']), freqDigits: 11,
  modes: { LSB: '1', USB: '2', CW: '3', FM: '4', AM: '5', 'USB-D': '6', DATA: '6', 'CW-R': '7', 'LSB-D': '9' },
  agMax: 255, rgMax: 250, rgDigits: 3, pcIsReading: false, pwrMin: 0, pwrMax: 100, ksDigits: 3, ksMin: 8, ftIsSplit: true,
  smToDb: n => n <= 6 ? -54 + n / 6 * 54 : (n - 6) / 3 * 20, txMeters: [], slowPoll: ['AG', 'RG', 'PC', 'KS'], kyMax: 24, ritFmt: n => pad(n, 4),
};
export class ElecraftK3Driver extends KenwoodDriver {
  /** data modes: MD6 / MD9 and the sub-mode DATA A (DT0), the one for sound cards and modems */
  setMode(mode) { const o = super.setMode(mode); if (o.length && /-D$|^DATA$/.test(mode)) o.push(this.set('DT0;', 'dt')); return o; }
  setControl(id, v, st) { if (id === 'af') return [this.set('AG' + pad(clamp(v, 0, 1) * 255, 3) + ';', 'ctl:af')]; return super.setControl(id, v, st); }
  parse(f, st) { if (/^AG\d{3};$/.test(f.text)) { st.af = +f.text.slice(2, 5) / 255; return true; } return super.parse(f, st); }
  /** the K3 always receives on VFO A; FT1 = split, FR0 ends it */
  vfoOp(op, st) { if (op === 'A' || op === 'B') return []; if (op === 'split') return [this.set(st.split ? 'FR0;' : 'FT1;', 'split')]; return super.vfoOp(op, st); }
  setRit(on, offset) { const o = [this.set('RT' + (on ? '1' : '0') + ';', 'rt')]; if (on) o.push(this.set('RO' + (offset < 0 ? '-' : '+') + pad(Math.min(9999, Math.abs(offset)), 4) + ';', 'rc')); return o; }
}
export class GenericKenwoodDriver extends KenwoodDriver { }
