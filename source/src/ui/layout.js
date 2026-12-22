/* ==========================================================================
   FRONT PANEL LAYOUT – every control's position in millimetres from the
   panel's top-left corner. Panel: 440 × 175 mm. Change positions here only.
   ========================================================================== */
export const PANEL = { w: 440, h: 175 };

// Knob-and-slider pairs: the everyday control on a large knob, its partner on a horizontal fader underneath.
// x = column centre, t = top of the cell: knob name, knob, the slider's name, then the slider's slot and scale.
export const KNOB_R = 6.8, SLIDER_LEN = 26, KNOB_DY = 13.2, SLIDER_DY = 29.2;
export const PAIRS = [
  { x: 26, t: 45, knob: { id: 'af', label: 'AF' }, slider: { id: 'rf', label: 'RF GAIN' } },
  { x: 64, t: 45, knob: { id: 'sql', label: 'SQL' }, slider: { id: 'pwr', label: 'RF PWR' } },
  { x: 26, t: 82, knob: { id: 'mic', label: 'MIC' }, slider: { id: 'monLevel', label: 'MONI' } },
  { x: 64, t: 82, knob: { id: 'width', label: 'WIDTH' }, slider: { id: 'ifShift', label: 'IF SHIFT' } },
  { x: 26, t: 119, knob: { id: 'nrLevel', label: 'NR' }, slider: { id: 'notchFreq', label: 'NOTCH' } },
  { x: 64, t: 119, knob: { id: 'cwPitch', label: 'PITCH' }, slider: { id: 'cwSpeed', label: 'KEY SPEED' } },
];
export const SINGLE_KNOBS = [
  { id: 'ritKnob', label: 'RIT / XIT', x: 416, y: 86, r: 8.5 },
  { id: 'multi', label: 'MULTI', x: 416, y: 119, r: 8.5 },
];
export const VFO = { x: 362, y: 119, r: 33 };

const row = (y, x0, w, gap, items, h = 8) => items.map((it, i) => Object.assign({ x: x0 + i * (w + gap) + w / 2, y: y + h / 2, w, h }, typeof it === 'string' ? { id: it, label: it } : it));
export const BUTTONS = [
  ...row(105, 92, 17, 2.3, ['160', '80', '60', '40', '30', '20', '17', '15', '12', '10', '6'].map(b => ({ id: 'band:' + b, label: b + 'm', group: 'band' }))),
  ...row(118.5, 92, 17.2, 2.0, ['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM', 'DATA', 'USB-D', 'LSB-D', 'RTTY', 'RADE'].map(m => ({ id: 'mode:' + m, label: m, group: 'mode' }))),   // RADE: FreeDV digital voice in this computer
  ...row(132, 92, 17, 2.3, [
    { id: 'att', label: 'ATT' }, { id: 'pre', label: 'PRE' }, { id: 'agcF', label: 'AGC-F' }, { id: 'agcM', label: 'AGC-M' }, { id: 'agcS', label: 'AGC-S' },
    { id: 'nb', label: 'NB' }, { id: 'nr', label: 'NR' }, { id: 'anf', label: 'A.NOTCH' }, { id: 'notch', label: 'M.NOTCH' }, { id: 'vox', label: 'VOX' }, { id: 'bkin', label: 'BK-IN' }]),
  ...row(145.5, 92, 17, 2.3, [
    { id: 'keyer', label: 'KEYER' }, { id: 'tuner', label: 'TUNER' }, { id: 'moni', label: 'MONI' }, { id: 'mute', label: 'MUTE' },
    { id: 'vfoAB', label: 'A / B' }, { id: 'aeqb', label: 'A = B' }, { id: 'swap', label: 'A ↔ B' }, { id: 'split', label: 'SPLIT' }, { id: 'rit', label: 'RIT' }, { id: 'xit', label: 'XIT' }, { id: 'lock', label: 'LOCK' }]),
  ...row(159, 92, 17, 2.3, [
    { id: 'keypad', label: 'FREQ' }, { id: 'mrcl', label: 'M.RCL' }, { id: 'mwr', label: 'M.WR' }, { id: 'bstk', label: 'B.STACK' }, { id: 'cw', label: 'CW' },
    { id: 'pactor', label: 'PACTOR' }, { id: 'log', label: 'LOG' }, { id: 'audio', label: 'AUDIO' }, { id: 'meter', label: 'METER' }, { id: 'scope', label: 'SCOPE' }, { id: 'menu', label: 'MENU' }]),
  { id: 'txen', label: 'TX ENABLE', x: 321, y: 163, w: 22, h: 8, kind: 'tx' },
  { id: 'stop', label: 'STOP', x: 344, y: 163, w: 20, h: 8, kind: 'stop' },
  { id: 'cat', label: 'CONNECT', x: 366.5, y: 163, w: 21, h: 8 },
  { id: 'full', label: 'SETTINGS', x: 389.5, y: 163, w: 21, h: 8 },   // id kept; full screen is on F11
  // beside the main dial: its step, and its click sound
  { id: 'step', label: 'STEP', x: 316, y: 100, w: 18, h: 8 },
  { id: 'clicks', label: 'CLICKS', x: 316, y: 113, w: 18, h: 8 },
  { id: 'voice', label: 'VOICE', x: 316, y: 126, w: 18, h: 8 },
  { id: 'tips', label: 'TIPS', x: 316, y: 139, w: 18, h: 8 },
];
export const POWER = { x: 14, y: 31, r: 5.2 };
export const PTT = { x: 420, y: 158, r: 10 };
export const TFT = { x: 92, y: 7, w: 210, h: 91 };
export const METER = { x: 310, y: 7, w: 122, h: 52 };
export const LEDS = [
  { id: 'cat', label: 'CAT', x: 318 }, { id: 'rxaudio', label: 'RX AUDIO', x: 340 }, { id: 'armed', label: 'TX EN', x: 362 }, { id: 'rx', label: 'RX', x: 384 }, { id: 'tx', label: 'TX', x: 406 },
].map(l => Object.assign(l, { y: 66 }));
export const SPEAKER = { x: 28, y: 22, w: 58, h: 20 };
export const SOCKETS = [{ id: 'phones', label: 'PHONES', x: 16, y: 163, r: 4.4 }, { id: 'mic', label: 'MIC', x: 44, y: 163, r: 6 }];
export const SCREWS = [[5, 5], [435, 5], [5, 170], [435, 170]];
