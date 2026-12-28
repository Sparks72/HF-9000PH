/* 4.23: the I/Q receiver with the keying of a real operator (the user's recording of 27.12.2026: 80 ms dots, 210 ms dashes, 55 ms gaps) */
import fs from 'fs'; const src = fs.readFileSync(process.argv[2] || 'src/dsp/worklets.js', 'utf8'), W = src.split('IQRX_WORKLET = `')[1].split('`;')[0];
let P; globalThis.sampleRate = 48000; globalThis.AudioWorkletProcessor = class { constructor() { this.port = {}; } }; globalThis.registerProcessor = (n, c) => { P = c; }; (0, eval)(W);
const F = 48000, KEY = 'q120 L80 q170 L80 q55 L75 q60 L75 q130 L210 q720 L215 q275 L80 q215 L80 q55 L80 q55 L75 q170 L210 q150 L215 q55 L75 q60 L75 q205 L85 q340 L210 q60 L75 q60 L75 q180 L210 q55 L80 q55 L215 q310 L80 q55 L80 q50 L85 q50 L210 q65 L205 q195 L75 q60 L80 q55 L210 q130 L80 q55 L210 q55 L215 q630 L220 q465 L215 q390 L215'.split(' ').map(s => [s[0] === 'L', +s.slice(1)]);
let sd = 5; const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; }, g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
export function run({ station = 0, txdB = 34, delay = .17, poll = .16, lead = 1.4, tail = 4 }) {
  const T = lead + KEY.reduce((a, k) => a + k[1], 0) / 1000 + tail, n = Math.round(T * F), k = new Uint8Array(n); let p = lead * F; for (const [on, ms] of KEY) { const l = ms * F / 1000; if (on) k.fill(1, p, p + l); p += l; } const end = p;
  const r = new P({ processorOptions: { offset: 12700, lo: 250, hi: 1150, shift: -700, am: false } }), y = new Float32Array(n), tx = 10 ** (txdB / 20) * .001; let ramp = 0, last = -1e9, seen = [];
  for (let i = 0; i + 128 <= n; i += 128) {
    const I = new Float32Array(128), Q = new Float32Array(128); for (let j = 0; j < 128; j++) { const t = (i + j) / F, a = station * .001 * 10 ** 0, w = 2 * Math.PI * 12700 * t; ramp += (k[i + j] - ramp) * .02; I[j] = .001 * g() * (1 - ramp) + tx * ramp * g() + (1 - ramp) * a * Math.cos(w); Q[j] = .001 * g() * (1 - ramp) + tx * ramp * g() + (1 - ramp) * a * Math.sin(w); }
    if (i / F - last > poll) { last = i / F; const q = Math.max(0, i - Math.round(delay * .3 * F)); if (k[q] && r.port.onmessage) r.port.onmessage({ data: { own: true } }); }
    const o = [new Float32Array(128)]; r.process([[I, Q]], [o]); y.set(o[0], i);
  }
  return { y, k, end, n };
}
const db = (y, a, b) => { let s = 0; for (let i = a | 0; i < (b | 0); i++) s += y[i] * y[i]; return 10 * Math.log10(s / (b - a) + 1e-12); };
for (const station of [0, .5, 3, 6, 12]) {
  const { y, k, end } = run({ station }), D = 1536 + 240, base = db(y, .7 * F, 1.3 * F); const gaps = [], marks = []; let a = 1.4 * F | 0; for (let i = a + 1; i < end; i++) if (k[i] !== k[i - 1]) { (k[i - 1] ? marks : gaps).push([a, i]); a = i; }
  const gl = gaps.slice(6).map(([a, b]) => db(y, a + D + 720, b + D - 240) - base), ml = marks.slice(4).map(([a, b]) => db(y, a + D + 480, b + D - 480)), fin = [0, .1, .3, 1].map(t => (db(y, end + D + 1000 + t * F, end + D + 1000 + (t + .1) * F) - base).toFixed(1));
  let pk = 0; for (let i = marks[5][0]; i < end + F; i++) pk = Math.max(pk, Math.abs(y[i])); let first = marks.findIndex(([a, b]) => db(y, a + D + 480, b + D - 480) < -60);
  console.log(`station ${station}: gaps against before ${(gl.reduce((a, b) => a + b, 0) / gl.length).toFixed(1)} dB (worst ${Math.min(...gl).toFixed(1)}), 55 ms gaps ${gl.filter((v, i) => gaps[i + 6][1] - gaps[i + 6][0] < 3000).map(v => v.toFixed(0)).slice(0, 8)}, own dots ${Math.max(...ml).toFixed(0)} dB, first muted element ${first}, peak ${pk.toFixed(2)}, after the last dot ${fin}`);
}
