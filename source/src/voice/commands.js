/* ==========================================================================
   VOICE COMMANDS – turns what was said into one radio action.
   Pure functions, no browser objects: easy to test.

   parseCommand('forty metres')           → { type: 'band', band: '40' }
   parseCommand('seven oh seven four')    → { type: 'freq', hz: 7074000 }
   findCommand('radio upper sideband')    → { heard: 'upper sideband', cmd: { type: 'mode', mode: 'USB' } }
   ========================================================================== */

export const CALL_WORD = 'radio';

const UNITS = { zero: 0, oh: 0, o: 0, nought: 0, nil: 0, one: 1, won: 1, two: 2, to: 2, too: 2, three: 3, tree: 3, four: 4, for: 4, fower: 4, five: 5, fife: 5, six: 6, seven: 7, eight: 8, ate: 8, nine: 9, niner: 9 };
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const BANDS = ['160', '80', '60', '40', '30', '20', '17', '15', '12', '10', '6'];

/** lower case, no punctuation except the decimal point inside numbers, single spaces */
export function normalise(text) {
  return String(text || '').toLowerCase()
    .replace(/(\d),(\d{3})\b/g, '$1$2')            // 14,230 → 14230
    .replace(/(\d)\.(?=\d)/g, '$1§')               // keep 7.074
    .replace(/[^a-z0-9§ \-]/g, ' ').replace(/-/g, ' ').replace(/§/g, '.')
    .replace(/\s+/g, ' ').trim();
}

const isNumWord = w => /^\d+(\.\d+)?$/.test(w) || w in UNITS || w in TEENS || w in TENS || w === 'hundred' || w === 'thousand' || w === 'point' || w === 'decimal' || w === 'dot' || w === 'and' || w === 'a';

/** Reads a number spoken in words, digits, or a mix, starting at words[i].
    Radio style "seven oh seven four" and "fourteen two three zero" are read digit group by digit group (7074, 14230);
    "seven thousand seventy four" and "five hundred" are added up. Returns { value, text, end } or null. */
export function readNumber(words, i = 0) {
  let j = i; const toks = [];
  while (j < words.length && isNumWord(words[j])) {
    if ((words[j] === 'and' || words[j] === 'a') && !(toks.length && j + 1 < words.length && isNumWord(words[j + 1]) && words[j + 1] !== 'and')) break;
    toks.push(words[j]); j++;
  }
  while (toks.length && (toks[toks.length - 1] === 'and' || toks[toks.length - 1] === 'a' || ['point', 'decimal', 'dot'].includes(toks[toks.length - 1]))) { toks.pop(); j--; }
  if (!toks.length || (toks.length === 1 && toks[0] === 'a')) return null;
  const pi = toks.findIndex(t => t === 'point' || t === 'decimal' || t === 'dot');
  const intToks = pi < 0 ? toks : toks.slice(0, pi), decToks = pi < 0 ? [] : toks.slice(pi + 1);
  const digitsOf = ts => { // each word gives its digits; "twenty one" joins to 21
    let s = '';
    for (let k = 0; k < ts.length; k++) {
      const t = ts[k];
      if (t === 'and' || t === 'a') continue;
      if (/^\d/.test(t)) s += t;
      else if (t in TENS) { if (k + 1 < ts.length && ts[k + 1] in UNITS && UNITS[ts[k + 1]] > 0) { s += TENS[t] + UNITS[ts[k + 1]]; k++; } else s += TENS[t]; }
      else if (t in TEENS) s += TEENS[t];
      else if (t in UNITS) s += UNITS[t];
    }
    return s;
  };
  let intText;
  if (intToks.some(t => t === 'hundred' || t === 'thousand')) {   // added up: "seven thousand seventy four", "five hundred", "a hundred"
    let total = 0, cur = 0;
    for (let k = 0; k < intToks.length; k++) {
      const t = intToks[k];
      if (t === 'a') { cur = cur || 1; continue; }
      if (t === 'and') continue;
      if (t === 'hundred') { cur = (cur || 1) * 100; continue; }
      if (t === 'thousand') { total += (cur || 1) * 1000; cur = 0; continue; }
      if (/^\d/.test(t)) cur += +t; else if (t in TENS) cur += TENS[t]; else if (t in TEENS) cur += TEENS[t]; else if (t in UNITS) cur += UNITS[t];
    }
    intText = String(total + cur);
  } else intText = digitsOf(intToks);
  if (intText.includes('.')) return { value: parseFloat(intText), text: intText, end: j, decimal: true };
  const decText = digitsOf(decToks);
  if (!intText && !decText) return null;
  const text = decText ? (intText || '0') + '.' + decText : intText;
  return { value: parseFloat(text), text, end: j, decimal: !!decText };
}

const UNIT_HZ = { hz: 1, hertz: 1, cycles: 1, k: 1e3, khz: 1e3, kilohertz: 1e3, kilocycles: 1e3, kilo: 1e3, kc: 1e3, mhz: 1e6, megahertz: 1e6, meg: 1e6, megs: 1e6, megacycles: 1e6 };
/** a spoken frequency → Hz, or null. Without a unit: up to 60 is MHz, 100…60000 is kHz, above that Hz. */
export function toHz(num, unit) {
  if (!num) return null;
  let hz;
  if (unit && UNIT_HZ[unit]) hz = num.value * UNIT_HZ[unit];
  else if (num.decimal) hz = num.value < 60 ? num.value * 1e6 : num.value * 1e3;
  else if (num.value <= 60) hz = num.value * 1e6;
  else if (num.value >= 100 && num.value <= 60000) hz = num.value * 1e3;
  else hz = num.value;
  hz = Math.round(hz);
  return hz >= 100e3 && hz <= 60e6 ? hz : null;
}

const MODE_WORDS = [
  [/\b(upper side ?band|upper|u s b|usb)\b/, 'USB'], [/\b(lower side ?band|lower|l s b|lsb)\b/, 'LSB'],
  [/\b(c w r|cw r|cw reverse|reverse c w)\b/, 'CW-R'], [/\b(c w|cw|morse|see double you)\b/, 'CW'],
  [/\b(rade|raid|ray dee|freedv|free d v|digital voice)\b/, 'RADE'], [/\b(r t t y|rtty|teletype|ritty)\b/, 'RTTY'],
  [/\b(data|digital|ft ?8|f t 8|u s b d|usb d)\b/, 'USB-D'], [/\b(a m|am|amplitude modulation)\b/, 'AM'], [/\b(f m|fm|frequency modulation)\b/, 'FM'],
];
const SWITCHES = [
  [/\b(noise reduction|n r|nr)\b/, 'nr', 'noise reduction'], [/\b(noise blanker|blanker|n b|nb)\b/, 'nb', 'noise blanker'],
  [/\b(auto(matic)? notch|a notch)\b/, 'anf', 'automatic notch'], [/\b(manual notch|notch)\b/, 'notch', 'manual notch'],
  [/\b(attenuator|att)\b/, 'att', 'attenuator'], [/\b(pre ?amp(lifier)?|preamp)\b/, 'pre', 'preamplifier'],
  [/\bsplit\b/, 'split', 'split'], [/\b(monitor|moni)\b/, 'moni', 'monitor'], [/\b(tuner|a t u|atu)\b/, 'tuner', 'tuner'],
  [/\b(vox|vocks)\b/, 'vox', 'vox'], [/\b(break in|bk in)\b/, 'bkin', 'break in'], [/\b(rit)\b/, 'rit', 'R I T'], [/\b(xit)\b/, 'xit', 'X I T'],
];

/** One command, from the words after the call word. Returns an object with type, or null. */
export function parseCommand(text) {
  const t = normalise(text); if (!t) return null;
  const w = t.split(' ');
  const has = re => re.test(t);
  if (/^(stop|stop stop|emergency stop|stop transmitting)$/.test(t)) return { type: 'stop' };
  if (has(/\b(stop listening|voice off|go to sleep|sleep|that s all)\b/)) return { type: 'voiceOff' };
  if (has(/\b(help|what can i say|commands)\b/)) return { type: 'help' };
  if (has(/^(undo|go back|back|cancel|previous)\b/)) return { type: 'undo' };
  if (has(/\b(what s the time|what is the time|time)\b/) && !has(/\d/)) return { type: 'time' };
  if (has(/\b(what s the frequency|what is the frequency|what frequency|where am i|status|report|read back|frequency please)\b/) || t === 'frequency') return { type: 'report' };
  if (has(/^(transmit|send|key up|key|go|talk)$/) || has(/^start (transmitting|transmit|over)$/)) return { type: 'tx', on: true };
  if (has(/^(receive|listen|over|stand ?by|unkey|end over|back to receive|rx)$/)) return { type: 'tx', on: false };
  if (has(/\b(mute|silence|quiet please)\b/) && !has(/\bun ?mute\b/)) return { type: 'mute', on: true };
  if (has(/\b(un ?mute|sound on)\b/)) return { type: 'mute', on: false };
  if (has(/\b(louder|volume up|turn it up|more volume)\b/)) return { type: 'volume', delta: .1 };
  if (has(/\b(quieter|softer|volume down|turn it down|less volume)\b/)) return { type: 'volume', delta: -.1 };
  { const m = t.match(/\bvolume (.*)$/); if (m) { const n = readNumber(m[1].split(' ')); if (n && n.value >= 0 && n.value <= 100) return { type: 'volume', set: n.value / 100 }; } }
  if (has(/^(vfo|v f o) ?(a|eh|b|bee)$/)) return { type: 'vfo', vfo: /(b|bee)$/.test(t) ? 'B' : 'A' };
  if (has(/\b(swap|a b swap|exchange)\b/)) return { type: 'press', id: 'swap', say: 'VFOs swapped' };
  if (has(/\b(a equals b|a to b|copy vfo|equalise)\b/)) return { type: 'press', id: 'aeqb', say: 'A copied to B' };
  if (has(/\b(un ?lock)\b/) && !has(/\block\b/) || has(/\bunlock\b/)) return { type: 'switch', id: 'lock', name: 'lock', on: false };
  if (has(/^lock( dial)?( on)?$/)) return { type: 'switch', id: 'lock', name: 'lock', on: true };
  { const m = t.match(/\ba ?g ?c (fast|medium|slow|off)\b/); if (m) return { type: 'agc', speed: m[1] }; }
  { const m = t.match(/^(store|save|write) (memory|this|it)( (.*))?$/) || t.match(/^memory (store|save|write)$/); if (m) return { type: 'memStore' }; }
  { const m = t.match(/^(memory|channel|recall memory|recall) (.+)$/); if (m) { const n = readNumber(m[2].split(' ')); if (n && n.value >= 1 && n.value <= 500 && !n.decimal) return { type: 'memRecall', ch: n.value }; } }
  { const m = t.match(/^step (.+)$/); if (m) { const ws = m[1].split(' '), n = readNumber(ws); if (n) { const u = ws[n.end] || ''; const hz = Math.round(n.value * (UNIT_HZ[u] || 1)); if (hz >= 1 && hz <= 100000) return { type: 'step', hz }; } } }
  { const m = t.match(/^filter (narrow|wide|normal|medium|(.+))$/); if (m) { if (m[2]) { const ws = m[2].split(' '), n = readNumber(ws); if (n) { const u = ws[n.end] || ''; const hz = Math.round(n.value * (UNIT_HZ[u] || 1)); if (hz >= 50 && hz <= 4000) return { type: 'filter', hz }; } } else return { type: 'filter', preset: m[1] }; } }
  // up / down: "up", "up five hundred", "down one k", "up two kilohertz"
  { const m = t.match(/^(up|down|higher|lower)( (.*))?$/); if (m && !(m[1] === 'lower' && has(/side ?band/))) {
      const dir = m[1] === 'up' || m[1] === 'higher' ? 1 : -1;
      if (!m[3]) return { type: 'tune', steps: dir };
      const ws = m[3].split(' '), n = readNumber(ws);
      if (n) { const u = ws[n.end] || '', hz = Math.round(n.value * (UNIT_HZ[u] || (n.value < 10 && !n.decimal ? 1e3 : 1))); if (hz >= 1 && hz <= 1e6) return { type: 'tune', hz: dir * hz }; }
      if (/^(a bit|a little|one step|step)$/.test(m[3])) return { type: 'tune', steps: dir };
  } }
  // bands: "forty metres", "40 m", "the twenty metre band", "band forty"
  { const m = t.match(/(?:^|\b)(?:band )?(.+?) ?(?:metres|meters|metre|meter|m)(?: band)?$/) || t.match(/^band (.+)$/);
    if (m) { const n = readNumber(normalise(m[1]).replace(/^the /, '').split(' ')); if (n && BANDS.includes(String(n.value))) return { type: 'band', band: String(n.value) }; } }
  // switches: "noise reduction on", "split off", "attenuator"
  // the whole utterance must be the switch (and on / off): "banana split" is not "split"
  { const on = /\b(on|in)$/.test(t) ? true : /\b(off|out)$/.test(t) ? false : null;
    const core = t.replace(/^(turn|switch|set|put) (the )?/, '').replace(/^the /, '').replace(/ (on|in|off|out)$/, '');
    for (const [re, id, name] of SWITCHES) if (new RegExp('^(?:' + re.source.replace(/\\b/g, '') + ')$').test(core)) return { type: 'switch', id, name, on }; }
  // modes
  { const core = t.replace(/^(mode|set mode|change mode|switch|switch to|go to|change to)( to)? /, '').replace(/ mode$/, '');
    for (const [re, mode] of MODE_WORDS) if (new RegExp('^(?:' + re.source.replace(/\\b/g, '') + ')$').test(core)) return { type: 'mode', mode }; }
  // a frequency: "seven oh seven four", "fourteen point two three", "frequency 14230", "go to 3.573"
  { const ws = t.replace(/^(frequency|freq|tune to|tune|go to|goto|qsy to|qsy|change to|set)( to)? /, '').split(' '), n = readNumber(ws);
    if (n && n.end >= ws.length - 1) { const u = ws[n.end]; if (n.end === ws.length || UNIT_HZ[u]) { const hz = toHz(n, u); if (hz) return { type: 'freq', hz }; } } }
  return null;
}

/** A whole utterance: the command after the call word "radio". Returns { heard, cmd } or { callOnly: true } or null. */
export function findCommand(text, { armed = false, transmitting = false } = {}) {
  const t = normalise(text); if (!t) return null;
  const w = t.split(' '), i = w.findIndex(x => x === CALL_WORD || x === 'radios' || x === 'radial');
  if (i >= 0) {
    const rest = w.slice(i + 1).join(' ').replace(/^(please|now) /, '').replace(/ please$/, '');
    if (!rest) return { callOnly: true };
    return { heard: rest, cmd: parseCommand(rest) };
  }
  // without the call word only "stop", "receive" while transmitting, or anything just after a bare "radio"
  if (/^(stop|stop stop|emergency stop)$/.test(t)) return { heard: t, cmd: { type: 'stop' } };
  if (transmitting && /^(receive|stop transmitting|end over|over)$/.test(t)) return { heard: t, cmd: { type: 'tx', on: false } };
  if (armed) return { heard: t, cmd: parseCommand(t) };
  return null;
}

const MODE_SAY = { USB: 'upper sideband', LSB: 'lower sideband', CW: 'C W', 'CW-R': 'C W reverse', AM: 'A M', FM: 'F M', DATA: 'data', 'USB-D': 'data, upper sideband', 'LSB-D': 'data, lower sideband', RTTY: 'R T T Y', RADE: 'RADE digital voice' };
export const modeSay = m => MODE_SAY[m] || m;
/** 7074000 → "7.074", 14230850 → "14.23085": read aloud as "seven point zero seven four" */
export function freqSay(hz) { let s = (hz / 1e6).toFixed(6).replace(/0+$/, ''); const [a, b] = s.split('.'); return a + '.' + (b || '').padEnd(3, '0'); }

export const HELP_LINES = [
  'Radio, forty metres', 'Radio, seven oh seven four', 'Radio, upper sideband  ·  C W  ·  data  ·  RADE',
  'Radio, up five hundred  ·  down one k', 'Radio, louder  ·  quieter  ·  mute', 'Radio, noise reduction on  ·  filter narrow',
  'Radio, memory three  ·  store memory', 'Radio, what frequency?  ·  time', 'Radio, transmit  ·  receive', 'Radio, undo  ·  stop listening', 'Stop – always, without "Radio"',
];
