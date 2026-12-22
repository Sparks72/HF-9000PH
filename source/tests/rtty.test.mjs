// RTTY core: text → Baudot → AFSK at 8 kHz (with noise) → the decoder → the same text
import { BaudotEncoder, codesToItems, Channel, B_LTRS, findCall } from '../src/rtty/dsp.js';
let pass = 0, fail = 0; const ok = (c, n, x = '') => { if (c) pass++; else { fail++; console.log('FAIL', n, x); } };
function afsk(text, { fs = 8000, centre = 1500, shift = 170, baud = 45.45, stop = 1.5, noise = 0, rev = false, seed = 1 } = {}) {
  const enc = new BaudotEncoder(true), items = [{ mark: true, bits: 8 }, ...codesToItems([B_LTRS], stop), ...codesToItems([B_LTRS], stop)];
  for (const ch of text) items.push(...codesToItems(enc.encode(ch), stop));
  items.push(...codesToItems([B_LTRS], stop), { mark: true, bits: 8 });
  const spb = fs / baud, out = []; let ph = 0, left = 0, s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const sg = rev ? -1 : 1, fm = centre + sg * shift / 2, fsp = centre - sg * shift / 2;
  for (const it of items) { left += it.bits * spb; while (left >= 1) { left--; ph += 2 * Math.PI * (it.mark ? fm : fsp) / fs; out.push(Math.sin(ph) * .5 + (rnd() - .5) * 2 * noise); } }
  return Float32Array.from(out);
}
function decode(x, o = {}) {
  let txt = ''; const ch = new Channel(8000, Object.assign({ center: 1500, shift: 170, baud: 45.45, engines: ['normal'], onChar: (c, ei, s) => { if (s) txt += s; } }, o));
  for (let i = 0; i < x.length; i += 256) ch.process(x.subarray(i, i + 256)); return txt;
}
const T = 'CQ CQ DE DJ0CU DJ0CU PSE K';
ok(decode(afsk(T)).includes(T), 'clean signal decodes', JSON.stringify(decode(afsk(T))));
ok(decode(afsk(T, { noise: .6 })).includes('DJ0CU'), 'noisy signal still decodes the call', JSON.stringify(decode(afsk(T, { noise: .6 }))));
ok(decode(afsk('RYRYRY 599 001', { centre: 1530 })).includes('599 001'), 'AFC pulls in a signal 30 Hz off');
ok(!decode(afsk(T, { rev: true })).includes('DJ0CU') && decode(afsk(T, { rev: true }), { rev: true }).includes(T), 'reversed signal needs Rev');
ok(findCall('CQ CQ DE DJ0CU DJ0CU K') === 'DJ0CU', 'call found in the text');
console.log(`rtty: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
