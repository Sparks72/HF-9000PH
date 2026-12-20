/* ==========================================================================
   G4ADF HF-9000PH – common radio definitions
   Bands (IARU Region 1 amateur allocations), modes, tuning steps and helpers
   shared by every driver. Edit BANDS to change the regional band plan.
   ========================================================================== */

/** Amateur bands, IARU Region 1. lo/hi in Hz are the TX limits used by TransmitProtection. */
export const BANDS = [
  { id: '160', label: '160m', lo: 1810000, hi: 2000000, def: 1836000, defMode: 'CW' },
  { id: '80', label: '80m', lo: 3500000, hi: 3800000, def: 3573000, defMode: 'USB-D' },
  { id: '60', label: '60m', lo: 5351500, hi: 5366500, def: 5357000, defMode: 'USB-D' },
  { id: '40', label: '40m', lo: 7000000, hi: 7200000, def: 7074000, defMode: 'USB-D' },
  { id: '30', label: '30m', lo: 10100000, hi: 10150000, def: 10136000, defMode: 'USB-D' },
  { id: '20', label: '20m', lo: 14000000, hi: 14350000, def: 14074000, defMode: 'USB-D' },
  { id: '17', label: '17m', lo: 18068000, hi: 18168000, def: 18100000, defMode: 'USB-D' },
  { id: '15', label: '15m', lo: 21000000, hi: 21450000, def: 21074000, defMode: 'USB-D' },
  { id: '12', label: '12m', lo: 24890000, hi: 24990000, def: 24915000, defMode: 'USB-D' },
  { id: '10', label: '10m', lo: 28000000, hi: 29700000, def: 28074000, defMode: 'USB-D' },
  { id: '6', label: '6m', lo: 50000000, hi: 52000000, def: 50313000, defMode: 'USB-D' },
];
export const bandOf = hz => BANDS.find(b => hz >= b.lo - 1000 && hz <= b.hi + 1000) || null;

/** Modes the front panel knows. Drivers map them to their own codes; unsupported ones are dimmed. */
export const MODES = ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'DATA', 'USB-D', 'LSB-D', 'RTTY'];
/** Which way the audio spectrum runs for a mode (+1 = audio frequency adds to dial, -1 = inverted). */
export const MODE_SIDE = { LSB: -1, 'LSB-D': -1, USB: 1, 'USB-D': 1, DATA: 1, CW: 1, 'CW-R': -1, RTTY: -1, AM: 1, FM: 1 };

export const STEPS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 100000];

/** Digital mode calling frequencies (dial, USB) – common IARU/WSJT-X defaults. */
export const DIGI_PRESETS = {
  FT8: { 160: 1840000, 80: 3573000, 60: 5357000, 40: 7074000, 30: 10136000, 20: 14074000, 17: 18100000, 15: 21074000, 12: 24915000, 10: 28074000, 6: 50313000 },
  FT4: { 80: 3575000, 40: 7047500, 30: 10140000, 20: 14080000, 17: 18104000, 15: 21140000, 12: 24919000, 10: 28180000, 6: 50318000 },
  WSPR: { 160: 1836600, 80: 3568600, 60: 5364700, 40: 7038600, 30: 10138700, 20: 14095600, 17: 18104600, 15: 21094600, 12: 24924600, 10: 28124600, 6: 50293000 },
  JS8: { 160: 1842000, 80: 3578000, 40: 7078000, 30: 10130000, 20: 14078000, 17: 18104000, 15: 21078000, 12: 24922000, 10: 28078000, 6: 50318000 },
  RTTY: { 80: 3590000, 40: 7040000, 30: 10142000, 20: 14080000, 17: 18100000, 15: 21080000, 10: 28080000 },
  PSK31: { 160: 1838000, 80: 3580000, 40: 7040000, 30: 10142000, 20: 14070000, 17: 18100000, 15: 21070000, 12: 24920000, 10: 28120000, 6: 50250000 },
};

/** Every control on the front panel. `cap` names the driver capability that enables it. */
export const CONTROL_IDS = ['af', 'rf', 'sql', 'pwr', 'mic', 'cwSpeed', 'cwPitch', 'ritKnob', 'ifShift', 'width', 'notchFreq', 'nrLevel', 'monLevel', 'multi',
  'att', 'pre', 'agcF', 'agcM', 'agcS', 'nb', 'nr', 'anf', 'notch', 'vox', 'bkin', 'keyer', 'tuner', 'moni', 'mute',
  'vfoAB', 'aeqb', 'swap', 'split', 'rit', 'xit', 'lock', 'tx', 'cwText', 'meterPo', 'meterSwr', 'meterAlc', 'meterComp', 'meterId', 'meterVd', 'meterTemp', 'meterS'];

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const pad = (n, w) => String(Math.round(Math.abs(n))).padStart(w, '0');
export const enc = s => new TextEncoder().encode(s);
export const dec = b => new TextDecoder('latin1').decode(b);
export const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

/** Piecewise-linear interpolation through documented calibration points [[raw, value], …]. */
export function interp(points, raw) {
  if (raw <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (raw <= points[i][0]) { const [x0, y0] = points[i - 1], [x1, y1] = points[i]; return y0 + (y1 - y0) * (raw - x0) / (x1 - x0); }
  return points[points.length - 1][1];
}

/** A fresh radio state. Unknown readings stay null and are displayed as N/A. */
export function newState() {
  return {
    freqA: 14074000, freqB: 14074000, vfo: 'A', mode: 'USB-D', filter: 'FIL1', split: false,
    rit: false, xit: false, ritOffset: 0, tx: false, lock: false,
    sDb: null,            // signal strength in dB relative to S9 (S9 = 0, S1 = -48)
    po: null, swr: null, alc: null, comp: null, id: null, vd: null, temp: null, poRaw: null, swrRaw: null,
    af: null, rf: null, sql: null, pwr: null, mic: null, cwSpeed: null, cwPitch: null, ifShift: null, width: null, notchFreq: null, nrLevel: null, monLevel: null,
    att: null, pre: null, agc: null, nb: null, nr: null, anf: null, notch: null, vox: null, bkin: null, keyer: null, tuner: null, moni: null,
    identity: '', firmware: '',
  };
}
