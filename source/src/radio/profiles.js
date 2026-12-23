/* ==========================================================================
   RADIO PROFILES – the central place to add or change radios.
   A profile = driver class + dialect table + capabilities (modes, bands, controls, meters, TX, serial defaults).
   The front panel dims every control a profile does not list in caps.controls.
   ========================================================================== */
import { RadioDriver, cmd } from './driver.js';
import { QMXDriver, QDXDriver, GenericKenwoodDriver, QMX_KW, QDX_KW, KENWOOD_KW, ElecraftK3Driver, K3_KW } from './kenwood.js';
import { FT710Driver, YaesuAsciiDriver, LegacyYaesuDriver, FT710_Y } from './yaesu.js';
import { IC7300Driver, GenericIcomDriver, IC7300_CAL } from './icom.js';
import { pad } from './common.js';

const C = (...ids) => new Set(ids);
const ALL_BANDS = ['160', '80', '60', '40', '30', '20', '17', '15', '12', '10', '6'];

/* ---------- user-defined ASCII profile: every command is a template ---------- */
export class TemplateDriver extends RadioDriver {
  get t() { return this.cfg.templates || DEFAULT_TEMPLATES; }
  fill(s, v = {}) { return s.replace(/\{f(\d+)\}/g, (_, n) => pad(v.f, +n)).replace(/\{m\}/g, v.m ?? '').replace(/\{v\}/g, v.v ?? ''); }
  pollCommands() { const t = this.t, out = []; if (t.getFreq) out.push(cmd(t.getFreq, { poll: true, key: 'get:f', expect: f => new RegExp(t.freqReply).test(f.text) })); if (t.getMode) out.push(cmd(t.getMode, { poll: true, key: 'get:m', expect: f => new RegExp(t.modeReply).test(f.text) })); return out; }
  parse(f, st) {
    const t = this.t; let m = new RegExp(t.freqReply).exec(f.text); if (m) { st.freqA = parseInt(m[1], 10) * (t.freqUnit || 1); return true; }
    m = new RegExp(t.modeReply).exec(f.text); if (m) { for (const [k, c] of Object.entries(t.modes)) if (c === m[1]) st.mode = k; return true; }
    return false;
  }
  setFreq(vfo, hz) { return this.t.setFreq ? [cmd(this.fill(this.t.setFreq, { f: hz / (this.t.freqUnit || 1) }), { key: 'freq' })] : []; }
  setMode(mode) { const c = this.t.modes[mode]; return c != null && this.t.setMode ? [cmd(this.fill(this.t.setMode, { m: c }), { key: 'mode' })] : []; }
  setTx(on) { const s = on ? this.t.txOn : this.t.txOff; return s ? [cmd(s, { key: 'tx' })] : []; }
}
export const DEFAULT_TEMPLATES = { getFreq: 'FA;', freqReply: '^FA(\\d+);', setFreq: 'FA{f11};', freqUnit: 1, getMode: 'MD;', modeReply: '^MD(\\w);', setMode: 'MD{m};', modes: { LSB: '1', USB: '2', CW: '3', AM: '5' }, txOn: '', txOff: 'RX;' };

const serial = (baud, extra = {}) => Object.assign({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none', dtr: false, rts: false }, extra);

export const PROFILES = {
  qmx: {
    name: 'QRP Labs QMX', maker: 'QRP Labs', Driver: QMXDriver, kw: QMX_KW, serial: serial(115200),
    notes: 'QMX is a USB virtual COM port: the baud rate setting does not matter to it. Bands depend on the build – set them in Settings. TX meters: PC (power) and SW (SWR). No supply voltage or temperature over CAT.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'USB-D', 'LSB-D', 'DATA'], bands: ['80', '60', '40', '30', '20'], maxPower: 5, qrp: true, tx: true, cwText: true, radioTimeout: true, iq: true, straight0: true, tuneKey: true,
      controls: C('af', 'rf', 'cwSpeed', 'vfoAB', 'swap', 'aeqb', 'split', 'rit', 'tx', 'cwText', 'vox', 'meterS', 'meterPo', 'meterSwr') },
  },
  qmxp: {
    name: 'QRP Labs QMX+', maker: 'QRP Labs', Driver: QMXDriver, kw: QMX_KW, serial: serial(115200),
    notes: 'QMX+ covers 160–6 m. Same documented CAT command set as QMX.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'USB-D', 'LSB-D', 'DATA'], bands: ALL_BANDS.slice(), maxPower: 5, qrp: true, tx: true, cwText: true, radioTimeout: true, iq: true, straight0: true, tuneKey: true,
      controls: C('af', 'rf', 'cwSpeed', 'vfoAB', 'swap', 'aeqb', 'split', 'rit', 'tx', 'cwText', 'vox', 'meterS', 'meterPo', 'meterSwr') },
  },
  qdx: {
    name: 'QRP Labs QDX', maker: 'QRP Labs', Driver: QDXDriver, kw: QDX_KW, serial: serial(115200),
    notes: 'QDX is digital-only: it transmits a single tone (FSK) derived from the USB audio. SSB, CW and AM are not available.',
    caps: { modes: ['USB-D', 'DATA'], bands: ['80', '60', '40', '30', '20'], maxPower: 5, qrp: true, tx: true, singleTone: true, radioTimeout: true,
      controls: C('vfoAB', 'swap', 'aeqb', 'split', 'tx', 'meterS') },
  },
  ic7300: {
    name: 'Icom IC-7300', maker: 'Icom', Driver: IC7300Driver, civ: { addr: '94', cmds: new Set(['07', '1A06', '27']), cal: IC7300_CAL }, serial: serial(115200),
    notes: 'Default CI-V address 94h. Set "CI-V USB Echo Back" to match the radio; echoed frames are ignored either way. Meters use the calibration points in the CI-V reference.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'RTTY', 'USB-D', 'LSB-D', 'DATA'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, cwText: true, scope: true,
      controls: C('af', 'rf', 'sql', 'pwr', 'mic', 'cwSpeed', 'cwPitch', 'ifShift', 'notchFreq', 'nrLevel', 'monLevel', 'att', 'pre', 'agcF', 'agcM', 'agcS', 'nb', 'nr', 'anf', 'notch', 'vox', 'bkin', 'tuner', 'moni', 'lock',
        'vfoAB', 'aeqb', 'swap', 'split', 'rit', 'xit', 'ritKnob', 'tx', 'cwText', 'meterS', 'meterPo', 'meterSwr', 'meterAlc', 'meterComp', 'meterId', 'meterVd') },
  },
  ft710: {
    name: 'Yaesu FT-710', maker: 'Yaesu', Driver: FT710Driver, y: FT710_Y, serial: serial(38400, { stopBits: 1 }),
    notes: 'Use the Enhanced COM port (CAT-1), default 38400 baud. Meter readings are raw 000–255 values: the CAT manual gives no calibration, so power and SWR are shown as uncalibrated. RIT/clarifier offsets are not set over CAT in this version.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'RTTY', 'USB-D', 'LSB-D', 'DATA'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, cwText: true,
      controls: C('af', 'rf', 'sql', 'pwr', 'mic', 'cwSpeed', 'cwPitch', 'ifShift', 'notchFreq', 'monLevel', 'att', 'pre', 'agcF', 'agcM', 'agcS', 'nb', 'nr', 'anf', 'notch', 'vox', 'bkin', 'keyer', 'tuner', 'moni', 'lock',
        'vfoAB', 'aeqb', 'swap', 'split', 'tx', 'cwText', 'meterS', 'meterPo', 'meterSwr', 'meterAlc') },
  },
  icom: {
    name: 'Generic Icom CI-V', maker: 'Icom', Driver: GenericIcomDriver, civ: { addr: '94', cmds: new Set(['07', '1A06']), cal: null }, serial: serial(19200),
    notes: 'Set the radio\'s CI-V address (e.g. IC-7100 = 88h, IC-705 = A4h, IC-7610 = 98h). Meters are shown raw unless the model\'s calibration is known.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'RTTY', 'USB-D', 'LSB-D'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, cwText: true,
      controls: C('af', 'rf', 'sql', 'pwr', 'mic', 'att', 'pre', 'agcF', 'agcM', 'agcS', 'nb', 'nr', 'anf', 'vox', 'vfoAB', 'aeqb', 'swap', 'split', 'tx', 'cwText', 'meterS') },
  },
  yaesu: {
    name: 'Generic Yaesu CAT', maker: 'Yaesu', Driver: YaesuAsciiDriver, y: Object.assign({}, FT710_Y, { cmds: new Set(['FA', 'FB', 'IF', 'MD', 'TX', 'SM', 'RM', 'PC', 'AG', 'RG', 'SQ', 'KS', 'VS', 'SV', 'AB', 'BA', 'ST', 'LK', 'ID']) }), serial: serial(38400),
    notes: 'Modern Yaesu ASCII CAT (FTDX10, FTDX101, FT-991, FT-710 …). Frequency digits and dialect can be changed in Settings. For FT-817/857/897 choose the legacy binary dialect.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'RTTY', 'USB-D', 'LSB-D'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true,
      controls: C('af', 'rf', 'sql', 'pwr', 'vfoAB', 'aeqb', 'swap', 'split', 'tx', 'lock', 'meterS', 'meterPo', 'meterSwr', 'meterAlc') },
  },
  yaesuLegacy: {
    name: 'Yaesu legacy binary (FT-817/857/897)', maker: 'Yaesu', Driver: LegacyYaesuDriver, serial: serial(9600, { stopBits: 2 }),
    notes: 'Documented 5-byte binary CAT. Frequency resolution is 10 Hz. Only frequency, mode, PTT and the S-meter are available.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'USB-D'], bands: ALL_BANDS.slice(), maxPower: 5, qrp: true, tx: true, controls: C('tx', 'meterS') },
  },
  k3: {
    name: 'Elecraft K3 / K3S', maker: 'Elecraft', Driver: ElecraftK3Driver, kw: K3_KW, serial: serial(38400, { stopBits: 2 }),
    notes: 'Set the K3 to 38400 baud (CONFIG: RS232). USB-D, LSB-D and DATA use the K3\'s DATA A sub-mode, for sound cards and modems.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'USB-D', 'LSB-D', 'DATA'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, cwText: true,
      controls: C('af', 'rf', 'pwr', 'cwSpeed', 'att', 'pre', 'nb', 'lock', 'aeqb', 'swap', 'split', 'rit', 'xit', 'tx', 'cwText', 'meterS') },
  },
  kenwood: {
    name: 'Generic Kenwood CAT', maker: 'Kenwood', Driver: GenericKenwoodDriver, kw: KENWOOD_KW, serial: serial(9600),
    notes: 'Kenwood TS-480 command set, also used by many other radios. Commands a radio rejects are answered with "?;" and shown in the terminal.',
    caps: { modes: ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'RTTY'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, cwText: true,
      controls: C('af', 'rf', 'sql', 'pwr', 'cwSpeed', 'att', 'pre', 'nb', 'nr', 'anf', 'vox', 'lock', 'vfoAB', 'aeqb', 'swap', 'split', 'rit', 'xit', 'tx', 'cwText', 'meterS', 'meterAlc') },
  },
  custom: {
    name: 'User-defined CAT profile', maker: 'Custom', Driver: TemplateDriver, serial: serial(9600),
    notes: 'Write your own ASCII command templates in Settings → CAT. {f11} = frequency padded to 11 digits, {m} = mode code.',
    caps: { modes: ['LSB', 'USB', 'CW', 'AM'], bands: ALL_BANDS.slice(), maxPower: 100, tx: true, controls: C('tx', 'vfoAB') },
  },
};
export const PROFILE_ORDER = ['qmx', 'qmxp', 'qdx', 'ic7300', 'ft710', 'icom', 'yaesu', 'yaesuLegacy', 'k3', 'kenwood', 'custom'];
