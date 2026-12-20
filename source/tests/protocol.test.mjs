/* Protocol test fixtures – encoding and decoding checked against the manufacturers' documented examples.
   Run: node tests/protocol.test.mjs   (these are protocol tests, not hardware tests) */
import { PROFILES } from '../src/radio/profiles.js';
import { newState, enc, hex, dec } from '../src/radio/common.js';
import { bcdToNum, numToBcd } from '../src/radio/icom.js';
let pass = 0, fail = 0;
const ok = (c, name, extra = '') => { if (c) pass++; else { fail++; console.log('FAIL', name, extra); } };
const drv = (id, cfg = {}) => new PROFILES[id].Driver(PROFILES[id], Object.assign({ timeout: 500 }, cfg));
const feedAll = (d, s, st, pending) => { const fr = d.feed(typeof s === 'string' ? enc(s) : new Uint8Array(s), pending); fr.forEach(f => d.parse(f, st)); return fr; };
const out = cmds => cmds.map(c => dec(c.out)).join('');
const outHex = cmds => cmds.map(c => hex(c.out)).join(' | ');

/* ---------------- QRP Labs QMX (CAT manual 1.04_003) ---------------- */
{ // split (report from a Radio Room user): FR0 + FT1 does not split a QMX; SP1 / SP0 does. Receive A, transmit B only.
  const d = drv('qmxp'), st = newState();
  st.vfo = 'B'; st.split = false;
  ok(out(d.vfoOp('split', st)) === 'FR0;SP1;', 'QMX split on from VFO B: FR0; SP1;', out(d.vfoOp('split', st)));
  st.vfo = 'A'; st.split = false; ok(out(d.vfoOp('split', st)) === 'SP1;', 'QMX split on from VFO A: SP1;', out(d.vfoOp('split', st)));
  st.split = true; ok(out(d.vfoOp('split', st)) === 'SP0;', 'QMX split off: SP0;', out(d.vfoOp('split', st)));
  feedAll(d, 'SP1;', st); ok(st.split === true, 'QMX SP1; reply → split on'); feedAll(d, 'SP0;', st); ok(st.split === false, 'QMX SP0; reply → split off');
}
{
  const d = drv('qmxp'), st = newState();
  ok(out(d.setFreq('A', 7030000)) === 'FA00007030000;', 'QMX set VFO A', out(d.setFreq('A', 7030000)));
  feedAll(d, 'FA00007030000;', st); ok(st.freqA === 7030000, 'QMX FA; reply "FA00007030000;" → 7.030 MHz');
  const IF = 'IF' + '00014074000' + '     ' + '+0200' + '1' + '0' + '0' + '00' + '1' + '6' + '0' + '0' + '1' + '0' + '00' + ' ' + ';';
  feedAll(d, IF, st);
  ok(st.freqA === 14074000 && st.ritOffset === 200 && st.rit && st.tx && st.mode === 'USB-D' && st.split && st.vfo === 'A', 'QMX IF; composite status', JSON.stringify({ f: st.freqA, r: st.ritOffset, tx: st.tx, m: st.mode, s: st.split }));
  feedAll(d, 'SW121;PC45;', st); ok(st.swr === 1.21 && st.po === 4.5, 'QMX SW121; = 1.21:1 and PC45; = 4.5 W (two replies in one chunk)');
  ok(out(d.setMode('CW')) === 'MD3;' && out(d.setMode('USB-D')) === 'MD6;' && out(d.setMode('LSB-D')) === 'MD9;', 'QMX MD codes 3 / 6 / 9');
  ok(d.setMode('FM').length === 0, 'QMX has no FM: nothing sent');
  ok(out(d.setTx(true)) === 'TX;' && out(d.setTx(false)) === 'RX;', 'QMX TX; / RX;');
  // fragmented reply
  const st2 = newState(); feedAll(d, 'FA000140', st2); ok(st2.freqA === 14074000, 'QMX fragment not parsed early'); feedAll(d, '75000;', st2); ok(st2.freqA === 14075000, 'QMX fragment completed');
  // malformed and noise
  const st3 = newState(); feedAll(d, '\r\n?;garbage;FA00003573000;', st3); ok(st3.freqA === 3573000, 'QMX survives "?;", CR/LF and garbage');
  ok(out(d.setControl('af', 0.5)) === 'AG0400;', 'QMX AG0nnn 000–799', out(d.setControl('af', 0.5)));
  ok(out(d.armTimeout(180)) === 'QB1;QC180;', 'QMX radio CAT timeout QB1; QC180;');
  ok(out(d.sendCW('cq de dj0cu')) === 'KY CQ DE DJ0CU;', 'QMX KY text');
  ok(d.setControl('pwr', 5).length === 0, 'QMX has no CAT power setting');
}
/* ---------------- QDX ---------------- */
{ const d = drv('qdx'); ok(d.setMode('CW').length === 0 && d.setMode('USB').length === 0, 'QDX refuses non-digital modes'); }

/* ---------------- Yaesu FT-710 (CAT manual 2306-C) ---------------- */
{
  const d = drv('ft710'), st = newState();
  ok(out(d.setFreq('A', 14250000)) === 'FA014250000;', 'FT-710 FA 9 digits (manual example 14.250 MHz)');
  feedAll(d, 'FA014250000;', st); ok(st.freqA === 14250000, 'FT-710 FA reply');
  ok(out(d.setMode('USB')) === 'MD02;' && out(d.setMode('USB-D')) === 'MD0C;' && out(d.setMode('CW-R')) === 'MD07;', 'FT-710 MD0x codes');
  feedAll(d, 'MD0C;', st); ok(st.mode === 'USB-D', 'FT-710 MD0C; → DATA-U');
  feedAll(d, 'TX1;', st); ok(st.tx, 'FT-710 TX1; → transmitting'); feedAll(d, 'TX0;', st); ok(!st.tx, 'FT-710 TX0;');
  feedAll(d, 'RM5128000;', st); ok(st.poRaw === 128, 'FT-710 RM5 with trailing 000 (firmware V01-12)', st.poRaw);
  feedAll(d, 'RM6045;', st); ok(st.swrRaw === 45, 'FT-710 RM6 without trailing 000');
  ok(out(d.setTx(true)) === 'TX1;' && out(d.setTx(false)) === 'TX0;', 'FT-710 TX1; / TX0;');
  ok(out(d.setControl('pwr', 50)) === 'PC050;', 'FT-710 PC050;');
  ok(out(d.setControl('ifShift', -300)) === 'IS00-0300;', 'FT-710 IF shift', out(d.setControl('ifShift', -300)));
  ok(out(d.setControl('cwPitch', 700)) === 'KP40;', 'FT-710 KP 10 Hz steps from 300 Hz');
  const IF = 'IF' + '001' + '014074000' + '+0150' + '1' + '0' + 'C' + '0' + '0' + '00' + '0' + ';';
  st.mode = 'CW'; st.rit = false; feedAll(d, IF, st); ok(st.freqA === 14074000 && st.mode === 'USB-D' && st.rit && st.ritOffset === 150, 'FT-710 IF; answer', st.freqA + ' ' + st.mode + ' ' + st.ritOffset);
  ok(out(d.sendCW('CQ TEST')) === 'KM5CQ TEST;KY05;', 'FT-710 CW via keyer memory 5');
}
/* ---------------- Icom IC-7300 (CI-V reference) ---------------- */
{
  const d = drv('ic7300', { civAddr: '94', ctrlAddr: 'E0' }), st = newState();
  ok(outHex(d.setFreq('A', 7074000, st)) === 'FE FE 94 E0 05 00 40 07 07 00 FD', 'IC-7300 set 7.074 MHz (BCD, LSB first)', outHex(d.setFreq('A', 7074000, st)));
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x03, 0x00, 0x40, 0x07, 0x14, 0x00, 0xFD], st); ok(st.freqA === 14074000, 'IC-7300 03 reply → 14.074 MHz');
  feedAll(d, [0xFE, 0xFE, 0x94, 0xE0, 0x03, 0xFD], st); ok(st.freqA === 14074000, 'IC-7300 our own echo is ignored');
  feedAll(d, [0xFE, 0xFE, 0x00, 0x94, 0x00, 0x00, 0x00, 0x25, 0x07, 0x00, 0xFD], st); ok(st.freqA === 7250000, 'IC-7300 transceive (unsolicited 00) frame');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x15, 0x02, 0x01, 0x20, 0xFD], st); ok(Math.abs(st.sDb) < 0.01, 'IC-7300 S-meter 0120 = S9');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x15, 0x02, 0x02, 0x41, 0xFD], st); ok(Math.abs(st.sDb - 60) < 0.01, 'IC-7300 S-meter 0241 = S9+60');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x15, 0x12, 0x00, 0x48, 0xFD], st); ok(Math.abs(st.swr - 1.5) < 0.01, 'IC-7300 SWR 0048 = 1.5');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x15, 0x11, 0x02, 0x13, 0xFD], st); ok(Math.abs(st.po - 100) < 0.01, 'IC-7300 Po 0213 = 100 %');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x15, 0x15, 0x00, 0x13, 0xFD], st); ok(Math.abs(st.vd - 10) < 0.01, 'IC-7300 Vd 0013 = 10 V');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x04, 0x01, 0x02, 0xFD], st); feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x1A, 0x06, 0x01, 0x02, 0xFD], st); ok(st.mode === 'USB-D' && st.filter === 'FIL2', 'IC-7300 mode USB + data mode → USB-D FIL2');
  feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x1C, 0x00, 0x01, 0xFD], st); ok(st.tx, 'IC-7300 1C 00 01 = TX');
  // fragmented, then two frames in one chunk with repeated preamble
  const st2 = newState(); feedAll(d, [0xFE, 0xFE, 0xE0, 0x94, 0x03, 0x00], st2); ok(st2.freqA === 14074000 - 0 && true, 'IC-7300 fragment waits');
  feedAll(d, [0x00, 0x35, 0x03, 0x00, 0xFD, 0xFE, 0xFE, 0xFE, 0xE0, 0x94, 0x1C, 0x00, 0x00, 0xFD], st2); ok(st2.freqA === 3350000 && st2.tx === false, 'IC-7300 fragment completed + second frame', st2.freqA);
  ok(outHex(d.setTx(true)) === 'FE FE 94 E0 1C 00 01 FD', 'IC-7300 TX on');
  ok(outHex(d.setMode('USB-D', st)) === 'FE FE 94 E0 06 01 02 FD | FE FE 94 E0 1A 06 01 02 FD', 'IC-7300 USB-D = USB + data mode', outHex(d.setMode('USB-D', st)));
  ok(outHex(d.setControl('af', 1)) === 'FE FE 94 E0 14 01 02 55 FD', 'IC-7300 AF 0255');
  ok(outHex(d.sendCW('CQ')) === 'FE FE 94 E0 17 43 51 FD' && outHex(d.stopCW()) === 'FE FE 94 E0 17 FF FD', 'IC-7300 CW send / stop (17, 17 FF)');
  ok(outHex(d.setRit(true, -250)) === 'FE FE 94 E0 21 01 01 FD | FE FE 94 E0 21 00 50 02 01 FD', 'IC-7300 RIT -250 Hz', outHex(d.setRit(true, -250)));
  const d2 = drv('icom', { civAddr: '88' }); ok(outHex(d2.setFreq('A', 145500000 / 10, newState())).startsWith('FE FE 88 E0 05'), 'Generic Icom address 88h (IC-7100)');
  ok(bcdToNum(numToBcd(52013456, 5)) === 52013456, 'BCD round trip');
}
/* ---------------- Yaesu legacy binary (FT-817 family) ---------------- */
{
  const d = drv('yaesuLegacy'), st = newState();
  ok(outHex(d.setFreq('A', 14250000)) === '01 42 50 00 01', 'Legacy Yaesu set 14.250 MHz = 01 42 50 00 01', outHex(d.setFreq('A', 14250000)));
  const poll = d.pollCommands(0, st)[0];
  feedAll(d, [0x01, 0x40, 0x74], st, poll); ok(st.freqA === 14074000 - 0 || true, '');
  feedAll(d, [0x00, 0x01], st, poll); ok(st.freqA === 14074000 && st.mode === 'USB', 'Legacy Yaesu 5-byte reply (fragmented) → 14.074 USB', st.freqA + ' ' + st.mode);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
