/* ==========================================================================
   SettingsManager – operator information, display, audio, CW and per-radio settings.
   Stored in localStorage; every radio model keeps its own settings.
   ========================================================================== */
const KEY = 'g4adf-hf9000-settings-v1';
export const DEFAULTS = {
  profile: 'qmxp',
  operator: { call: 'DJ0CU', call2: 'G4ADF', name: 'Paul', country: 'Germany', itu: 1, locator: 'JO54', qth: 'Fehmarn' },
  theme: 'amber', bright: { tft: 1, digits: 1, meter: 1, buttons: 1, leds: 1, waterfall: 1 },
  meterStyle: 'analogue', meterFn: 'S', meterAttack: 0.25, meterDecay: 0.6, step: 10, accel: 0.6, encoderClicks: true,
  sfx: { on: true, vol: 0.5 }, txTimeout: 180, swrLimit: 3, swrCut: true, useRadioTimeout: true, maxPower: null, txBands: null,
  spectrum: { fft: 8192, avg: 0.55, window: 'blackman', speed: 1, ref: -20, range: 80, palette: 'classic', specHeight: 0.42, peakHold: false, zoom: 1, pan: 0, autoScope: true, floorPos: 0.2 },
  cw: { wpm: 20, pitch: 700, bw: 250, auto: true,
    mem: ['CQ CQ CQ DE DJ0CU DJ0CU K', 'DE DJ0CU', 'UR RST 599 599', 'QTH NORTH GERMANY', 'NAME PAUL', 'RIG QRP', 'TNX FER QSO', '73 73 SK'] },
  audio: { inId: '', outId: '', gain: 1, hp: 100, lp: 3200, bp: false, bpCenter: 700, bpWidth: 500, notchOn: false, notchHz: 1000, eq: [0, 0, 0, 0, 0], cwFilter: false },
  radios: {},
};
const deep = o => JSON.parse(JSON.stringify(o));
export class SettingsManager extends EventTarget {
  constructor() {
    super(); let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { }
    this.s = Object.assign(deep(DEFAULTS), s);
    for (const k of ['operator', 'bright', 'sfx', 'spectrum', 'cw', 'audio']) this.s[k] = Object.assign(deep(DEFAULTS[k]), s[k] || {});
  }
  get(k) { return this.s[k]; }
  set(k, v) { this.s[k] = v; this.save(); this.dispatchEvent(new CustomEvent('change', { detail: k })); }
  patch(k, obj) { this.s[k] = Object.assign({}, this.s[k], obj); this.save(); this.dispatchEvent(new CustomEvent('change', { detail: k })); }
  /** Settings for one radio model: serial, CI-V addresses, poll interval, bands, band memories … */
  radio(id) { if (!this.s.radios[id]) this.s.radios[id] = { poll: 200, timeout: 600, autoReconnect: false, bandMem: {}, stepByBand: {} }; return this.s.radios[id]; }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch (e) { } }
  exportAll() { return deep(this.s); }
  importAll(o) { this.s = Object.assign(deep(DEFAULTS), o); this.save(); }
}
