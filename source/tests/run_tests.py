"""Browser tests of the built HF-9000PH against simulated radios (protocol and simulation tests, not hardware)."""
import asyncio, json, sys
from playwright.async_api import async_playwright
import os
SRC = os.environ.get('HF_SRC', 'file:///home/claude/hf9000/dist/HF9000PH.html?test')   # HF_SRC: test another build, e.g. dist/HF9000PH_flat.html
FAKE = open('/home/claude/hf9000/tests/fakeserial.js').read()

PROFILE_TEST = r"""
async ([pid, kind]) => {
  const A = window.HF, sleep = ms => new Promise(r => setTimeout(r, ms)), out = window.__p = [];
  const ok = (c, name, extra = '') => out.push((c ? 'PASS ' : 'FAIL ') + pid + ': ' + name + (c ? '' : '  ' + extra));
  window.__step = 'start';
  if (A.radio.connected) await A.radio.disconnect();
  ok(A.tx.ptt(true) === false && A.tx.phase === 'rx', 'never transmits while not connected');
  SIM.use(kind); A.radio.selectProfile(pid);
  window.__step = 'connect'; await A.radio.connect(); window.__step = 'connected'; const sim = SIM.sim, port = SIM.port;
  await sleep(1500);
  ok(port.signals.length && port.signals[0].dataTerminalReady === false && port.signals[0].requestToSend === false, 'DTR and RTS set OFF right after opening', JSON.stringify(port.signals));
  ok(A.radio.status === 'CONNECTED', 'status CONNECTED', A.radio.status);
  ok(A.radio.state.freqA === 7074000, 'reads radio frequency', A.radio.state.freqA);
  ok(A.radio.state.mode === 'USB-D', 'reads radio mode', A.radio.state.mode);
  ok(!A.tx.armed && A.tx.phase === 'rx' && !sim.tx, 'connected in receive, transmitter disarmed');
  A.radio.setFreq(14074000); await sleep(900); ok(sim.freq === 14074000, 'panel → radio frequency', sim.freq);
  const before = sim.log.length; for (let i = 1; i <= 60; i++) { A.radio.setFreq(14074000 + i * 10); await sleep(3); }
  await sleep(1200); const sets = sim.log.slice(before).filter(b => kind === 'civ' ? b[4] === 0x05 : /^F[AB]\d/.test(String.fromCharCode(...b))).length;
  ok(sim.freq === 14074600, 'fast tuning ends on the right frequency', sim.freq); ok(sets < 40, 'fast tuning is coalesced (no flooding)', sets + ' frequency commands for 60 steps');
  sim.dial(7012340); await sleep(1600); ok(A.radio.state.freqA === 7012340, 'radio dial → panel (physical tuning followed)', A.radio.state.freqA);
  A.radio.setMode('CW'); await sleep(800); ok(sim.mode === 'CW', 'panel → radio mode', sim.mode);
  A.radio.setMode('USB-D'); await sleep(800);
  ok(A.tx.ptt(true) === false && !sim.tx, 'PTT refused while not armed');
  A.tx.arm(); A.radio.setFreq(14074000); await sleep(900);
  ok(A.tx.ptt(true) === true, 'PTT accepted when armed'); ok(A.tx.phase === 'pending', 'amber: pending until the radio confirms', A.tx.phase);
  await sleep(1200); ok(sim.tx === true && A.tx.phase === 'tx', 'red: transmission confirmed by the radio', sim.tx + ' ' + A.tx.phase);
  A.tx.ptt(false); await sleep(1000); ok(!sim.tx && A.tx.phase === 'rx', 'back to receive', sim.tx + ' ' + A.tx.phase);
  A.radio.setFreq(14400000); await sleep(800); ok(A.tx.ptt(true) === false && !sim.tx, 'out-of-band frequency refused (14.400 MHz)');
  A.radio.setFreq(14074000); await sleep(800);
  A.settings.set('txTimeout', 2); A.tx.ptt(true); await sleep(3800); ok(!sim.tx && A.tx.phase === 'rx', 'transmit timeout returns to receive', sim.tx + ' ' + A.tx.phase);
  A.settings.set('txTimeout', 180);
  A.tx.ptt(true); await sleep(1300); const wasTx = sim.tx; sim.silent = true; await sleep(3200);
  ok(wasTx && !sim.tx, 'CAT watchdog sends receive when the radio stops answering', wasTx + ' ' + sim.tx); sim.silent = false; await sleep(800);
  A.tx.ptt(true); await sleep(1200); A.tx.emergency(); await sleep(700); ok(!sim.tx, 'emergency STOP returns to receive');
  await A.radio.disconnect(); ok(!A.tx.armed && !A.radio.connected, 'release port disarms');
  ok(port.signals[port.signals.length - 1].dataTerminalReady === false, 'DTR/RTS left OFF on release');
  // the queue never ran two commands at once and nothing malformed crashed it
  return out;
}
"""
LOST_TEST = r"""
async () => {
  const A = window.HF, sleep = ms => new Promise(r => setTimeout(r, ms)), out = [];
  const ok = (c, name, extra = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'usb: ' + name + (c ? '' : '  ' + extra));
  SIM.use('kw'); A.radio.selectProfile('qmxp'); await A.radio.connect(); await sleep(1200);
  A.tx.arm(); A.radio.setFreq(7074000); await sleep(700); A.tx.ptt(true); await sleep(1200);
  navigator.serial._fire('disconnect', SIM.port); await sleep(400);
  ok(!A.radio.connected && A.radio.status === 'CONNECTION LOST', 'USB disconnection detected', A.radio.status);
  ok(!A.tx.armed && A.tx.phase === 'rx', 'disarmed after loss', A.tx.phase);
  ok(document.querySelectorAll('.toast.danger').length > 0, 'loud warning shown while transmitting');
  ok(SIM.sim.log.some(b => String.fromCharCode(...b) === 'QB1;') && SIM.sim.log.some(b => String.fromCharCode(...b).startsWith('QC')), "radio's own CAT timeout armed (QB1 / QC)");
  return out;
}
"""
CW_TEST = r"""
async () => {
  // generated Morse (keyed 700 Hz tone with 5 ms edges plus white noise) played into the receive chain
  const A = window.HF, sleep = ms => new Promise(r => setTimeout(r, ms));
  await A.audio.start(); A.audio.cwConfig({ pitch: 700, auto: true, bw: 250 });
  const M = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
  const make = (text, wpm, noise) => {
    const fs = A.audio.ctx.sampleRate, dit = 1.2 / wpm, keys = []; let t = .3;
    for (const ch of text) { if (ch === ' ') { t += 4 * dit; continue; } for (const e of M[ch]) { const d = e === '.' ? dit : 3 * dit; keys.push([t, t + d]); t += d + dit; } t += 2 * dit; }
    const n = Math.ceil((t + .5) * fs), buf = A.audio.ctx.createBuffer(1, n, fs), x = buf.getChannelData(0);
    for (let i = 0; i < n; i++) x[i] = (Math.random() * 2 - 1) * noise;
    for (const [a, b] of keys) { const i0 = Math.floor(a * fs), i1 = Math.floor(b * fs), r = .005 * fs; for (let i = i0; i < i1; i++) { const env = Math.min(1, (i - i0) / r, (i1 - i) / r); x[i] += .3 * env * Math.sin(2 * Math.PI * 700 * i / fs); } }
    return buf;
  };
  const res = [];
  for (const [wpm, noise] of [[18, .004], [28, .004], [22, .02]]) {
    A.win.cwText = ''; await sleep(300);
    const src = A.audio.ctx.createBufferSource(); src.buffer = make('CQ CQ DE DJ0CU DJ0CU K CQ CQ DE DJ0CU DJ0CU K', wpm, noise); src.connect(A.audio.inGain); src.start();
    await new Promise(r => src.onended = r); await sleep(400); src.disconnect();
    res.push({ wpm, noise, text: A.win.cwText.trim(), est: A.win.cwStat && Math.round(A.win.cwStat.wpm), conf: A.win.cwStat && +A.win.cwStat.conf.toFixed(2) });
  }
  return res;
}
"""
DSP_TEST = r"""
async () => {
  // each computer-DSP stage, measured on generated signals in an offline audio graph
  const A = window.HF, out = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'dsp: ' + n + (c ? '' : '  ' + e));
  const fs = 48000, N = fs * 2, src = A.audio.constructor.RXDSP_SOURCE;
  const url = 'data:application/javascript;base64,' + btoa(unescape(encodeURIComponent(src)));
  const run = async (fill, params) => {
    const c = new OfflineAudioContext(1, N, fs); await c.audioWorklet.addModule(url);
    const b = c.createBuffer(1, N, fs), x = b.getChannelData(0); fill(x);
    const s = c.createBufferSource(); s.buffer = b; const n = new AudioWorkletNode(c, 'hf-rxdsp', { outputChannelCount: [1], processorOptions: params });
    s.connect(n); n.connect(c.destination); s.start(); const r = await c.startRendering(); return { x, y: r.getChannelData(0) };
  };
  const rms = (a, i0 = fs, i1 = N) => { let s = 0; for (let i = i0; i < i1; i++) s += a[i] * a[i]; return Math.sqrt(s / (i1 - i0)); };
  const peak = (a, i0 = fs, i1 = N) => { let p = 0; for (let i = i0; i < i1; i++) p = Math.max(p, Math.abs(a[i])); return p; };
  const tone = (f, i) => Math.sin(2 * Math.PI * f * i / fs), noise = () => Math.random() * 2 - 1;
  const goertzel = (a, f, i0 = fs, i1 = N) => { const w = 2 * Math.PI * f / fs, k = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = i0; i < i1; i++) { const s0 = a[i] + k * s1 - s2; s2 = s1; s1 = s0; } return Math.sqrt(s1 * s1 + s2 * s2 - k * s1 * s2) / (i1 - i0); };
  const db = v => 20 * Math.log10(v + 1e-12);
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .2 * tone(1000, i) + .02 * noise(); }, { anf: true });
    const d = db(goertzel(r.y, 1000)) - db(goertzel(r.x, 1000)); ok(d < -15, 'automatic notch removes a steady 1 kHz carrier (' + d.toFixed(1) + ' dB)', d); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .05 * noise(); }, { nr: true, nrLevel: .6 });
    const d = db(rms(r.y)) - db(rms(r.x)); ok(d < -6, 'noise reduction lowers band noise (' + d.toFixed(1) + ' dB)', d); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = (Math.floor(i / (.12 * fs)) % 2 ? .3 * tone(700, i) : 0) + .02 * noise(); }, { nr: true, nrLevel: .6 });
    const d = db(goertzel(r.y, 700)) - db(goertzel(r.x, 700)); ok(d > -3, 'noise reduction keeps a keyed CW signal (' + d.toFixed(1) + ' dB)', d); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .02 * noise() + .05 * tone(800, i) + (i % 2400 < 3 ? .9 : 0); }, { nb: true, nbLevel: .5 });
    ok(peak(r.y) < .3 && peak(r.x) > .8, 'noise blanker removes impulses (peak ' + peak(r.x).toFixed(2) + ' → ' + peak(r.y).toFixed(2) + ')', peak(r.y)); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .005 * tone(1000, i); }, { agc: 'M' });
    const d = db(rms(r.y)) - db(rms(r.x)); ok(d > 20, 'AGC brings a weak signal up (' + d.toFixed(1) + ' dB)', d); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .002 * noise(); }, { sql: .5 });
    ok(rms(r.y) < rms(r.x) * .05, 'squelch closes on weak noise', rms(r.y)); }
  { const r = await run(x => { for (let i = 0; i < N; i++) x[i] = .3 * tone(1000, i); }, { sql: .5 });
    ok(rms(r.y) > rms(r.x) * .8, 'squelch opens on a strong signal', rms(r.y)); }

  // I/Q receiver: a test band like the QMX sends in I/Q mode (left = I, right = Q, dial 12 kHz above the centre)
  const iqUrl = 'data:application/javascript;base64,' + btoa(unescape(encodeURIComponent(A.audio.constructor.IQRX_SOURCE)));
  const runIq = async (sigs, params) => {
    const c = new OfflineAudioContext(1, N, fs); await c.audioWorklet.addModule(iqUrl);
    const b = c.createBuffer(2, N, fs), I = b.getChannelData(0), Q = b.getChannelData(1);
    for (let n = 0; n < N; n++) { let i = 0, q = 0; for (const [f, a, am] of sigs) { const env = am ? 1 + .8 * Math.sin(2 * Math.PI * am * n / fs) : 1; i += a * env * Math.cos(2 * Math.PI * f * n / fs); q += a * env * Math.sin(2 * Math.PI * f * n / fs); } I[n] = i + (Math.random() - .5) * 1e-4; Q[n] = q + (Math.random() - .5) * 1e-4; }
    const s = c.createBufferSource(); s.buffer = b; const nd = new AudioWorkletNode(c, 'hf-iqrx', { outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', processorOptions: params });
    s.connect(nd); nd.connect(c.destination); s.start(); return (await c.startRendering()).getChannelData(0);
  };
  { const y = await runIq([[13000, .01]], { offset: 12000, lo: 300, hi: 2700, shift: 0 });
    ok(goertzel(y, 1000) > .1, 'I/Q USB: a station 1 kHz above the dial is heard as a 1 kHz tone', goertzel(y, 1000)); }
  { const y1 = await runIq([[13000, .01]], { offset: 12000, lo: 300, hi: 2700, shift: 0 }), y2 = await runIq([[11000, .01], [13000, .0001]], { offset: 12000, lo: 300, hi: 2700, shift: 0 });
    const rej = db(goertzel(y1, 1000)) - db(goertzel(y2, 1000) * 100); ok(goertzel(y2, 1000) < goertzel(y1, 1000), 'I/Q USB: the other sideband (1 kHz below the dial) is rejected'); }
  { const y = await runIq([[12700, .01]], { offset: 12700, lo: 250, hi: 1150, shift: -700 });
    ok(goertzel(y, 700) > .1, 'I/Q CW: a carrier on the dial is heard at the 700 Hz pitch', goertzel(y, 700)); }
  { const y = await runIq([[12000, .01, 400]], { offset: 12000, lo: -4500, hi: 4500, shift: 0, am: true });
    ok(goertzel(y, 400) > .05, 'I/Q AM: 400 Hz modulation is recovered', goertzel(y, 400)); }
  { const y = await runIq([[13000, .01], [20000, .01]], { offset: 12000, lo: 300, hi: 2700, shift: 0 });
    const d = db(goertzel(y, 8000)) - db(goertzel(y, 1000)); ok(d < -40, 'I/Q: a station 8 kHz away is not heard (' + d.toFixed(0) + ' dB)', d); }
  return out;
}
"""
STORE_TEST = r"""
async () => {
  const A = window.HF, out = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'store: ' + n + (c ? '' : '  ' + e));
  await A.mem.clear(); await A.log.clear();
  await A.mem.put({ ch: 1, freq: 7030000, mode: 'CW', call: 'DL1ABC', name: 'Hans', loc: 'Hamburg', notes: 'QRP' }); await A.mem.put({ ch: 500, freq: 14074000, mode: 'USB-D' });
  const m = await A.mem.list(); ok(m.length === 2 && m[0].band === '40m' && m[1].ch === 500, '500-channel memories stored with band', JSON.stringify(m.map(x => [x.ch, x.band])));
  ok(await A.mem.nextFree() === 2, 'next free memory');
  await A.log.add({ call: 'G3XYZ', date: '2026-12-17', time: '08:15:00', freq: 7030500, band: '40m', mode: 'CW', rstS: '599', rstR: '579', name: 'John', qth: 'York', loc: 'IO93', power: '5', radio: 'QMX+', ant: 'Loop', comment: 'Test, with "quotes"' });
  await A.log.add({ call: 'OH2BH', date: '2026-12-17', time: '08:30:00', freq: 14074000, band: '20m', mode: 'USB-D', rstS: '-10', rstR: '-12' });
  const adif = await A.log.toADIF(); ok(/<CALL:5>G3XYZ/.test(adif) && /<FREQ:8>7.030500/.test(adif) && /<MODE:3>SSB <SUBMODE:3>USB/.test(adif) && /<EOR>/.test(adif), 'ADIF export', adif.slice(0, 300));
  const csv = await A.log.toCSV(), Q = String.fromCharCode(34); ok(csv.includes(Q + 'Test, with ' + Q + Q + 'quotes' + Q + Q + Q), 'CSV export quotes commas and quotes');
  await A.log.clear(); const n1 = await A.log.fromADIF(adif); const l1 = await A.log.list();
  ok(n1 === 2 && l1[0].call === 'G3XYZ' && l1[0].freq === 7030500 && l1[0].time === '08:15:00' && l1[1].mode === 'USB', 'ADIF import round trip', JSON.stringify(l1[0]));
  await A.log.clear(); const n2 = await A.log.fromCSV(csv); const l2 = await A.log.list(); ok(n2 === 2 && l2[0].comment === 'Test, with "quotes"', 'CSV import round trip', JSON.stringify(l2[0]));
  return out;
}
"""
UI_TEST = r"""
async () => {
  const A = window.HF, out = window.__ui = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'ui: ' + n + (c ? '' : '  ' + e)), sleep = ms => new Promise(r => setTimeout(r, ms));
  for (const t of ['connect', 'sound', 'radio', 'cat', 'audio', 'display', 'spectrum', 'cwset', 'digital', 'transmit', 'keys', 'bandplan', 'diag', 'backup']) { A.win.open('settings', t); await sleep(60); ok(document.getElementById('setBody').innerHTML.length > 200, 'settings tab ' + t); }
  A.win.close('settings');
  for (const w of ['cw', 'memories', 'log', 'keypad', 'digi']) { A.win.open(w); await sleep(150); ok(A.win.isOpen(w), 'window ' + w); A.win.close(w); }
  // buttons
  A.radio.setFreq(7074000); A.press('band:20'); await sleep(50); ok(Math.abs(A.radio.freq - 14074000) < 300000 && A.radio.freq >= 14000000, 'band button 20 m', A.radio.freq);
  const f20 = A.radio.freq; A.radio.setFreq(14025000); A.press('band:40'); A.press('band:20'); ok(A.radio.freq === 14025000, 'band memory remembers the last 20 m frequency', A.radio.freq);
  A.press('mode:CW'); ok(A.radio.state.mode === 'CW', 'mode button'); A.press('mode:USB-D');
  A.press('step'); ok(A.win.isOpen('step') && document.querySelectorAll('button.stp').length === 5, 'STEP opens five step buttons'); document.querySelector('button.stp[data-v="100"]').click(); ok(A.settings.get('step') === 100 && !A.win.isOpen('step'), 'choosing 100 Hz');
  { A.settings.set('step', 100); const g = A.radio.freq; A.knobDelta('vfo', 3.6, 5); ok(A.radio.freq % 100 === 0 && A.radio.freq !== g, '100 Hz step lands on the 100 Hz grid', A.radio.freq); A.settings.set('step', 1000); const g2 = A.radio.freq; A.knobDelta('vfo', 3.6, 5); ok(A.radio.freq - g2 <= 1000 && A.radio.freq % 1000 === 0, '1 kHz step', A.radio.freq - g2); A.settings.set('step', 5); A.knobDelta('vfo', 3.6, 5); ok(A.radio.freq % 5 === 0, '5 Hz step'); A.radio.setFreq(7074000); }
  A.press('vfoAB'); ok(A.radio.state.vfo === 'B', 'A/B'); A.press('vfoAB');
  A.press('split'); ok(A.radio.state.split, 'split'); A.press('split');
  A.press('lock'); A.knobDelta('vfo', 36); const fl = A.radio.freq; A.knobDelta('vfo', 36); ok(A.radio.freq === fl, 'LOCK stops tuning'); A.press('lock');
  A.settings.set('step', 10); const f0 = A.radio.freq; A.knobDelta('vfo', 36, 10); ok(A.radio.freq === f0 + 100, 'slow VFO rotation: 10 steps of 10 Hz', A.radio.freq - f0);
  const f1 = A.radio.freq; for (let i = 0; i < 10; i++) { A.knobDelta('vfo', 36, 1800); await sleep(20); } ok(A.radio.freq - f1 > 1000, 'a fast spin (5 turns a second) speeds up', A.radio.freq - f1);
  A.settings.set('step', 1); const f2 = A.radio.freq; A.knobDelta('vfo', 3.6, 5); ok(A.radio.freq === f2 + 1, 'single-hertz tuning', A.radio.freq - f2); A.settings.set('step', 10);
  A.knobVals.cwPitch = 700; A.knobDelta('cwPitch', 30); ok(A.settings.get('cw').pitch > 700, 'pitch knob', A.settings.get('cw').pitch);
  A.radio.selectProfile('qmxp');
  A.press('nb'); ok(A.local.nb && A.audio.dsp.nb, 'QMX+: NB runs in the computer DSP'); A.press('nb');
  A.press('nr'); ok(A.local.nr && A.audio.dsp.nr, 'QMX+: NR runs in the computer DSP'); A.press('nr');
  A.press('anf'); ok(A.local.anf && A.audio.dsp.anf, 'QMX+: auto notch runs in the computer DSP'); A.press('anf');
  A.press('agcF'); ok(A.local.agc === 'F' && A.audio.dsp.agc === 'F', 'QMX+: AGC fast in the computer DSP'); A.press('agcF'); ok(A.audio.dsp.agc === 'off', 'AGC off again');
  A.knobVals.sql = 0; A.knobDelta('sql', 60); ok(A.audio.dsp.sql > .1, 'QMX+: SQL knob drives the computer squelch', A.audio.dsp.sql); A.knobDelta('sql', -300);
  A.knobDelta('ifShift', 60); ok(A.audio.ifShift > 0, 'QMX+: IF SHIFT moves the audio passband', A.audio.ifShift); A.knobDelta('ifShift', -60);
  const nt = document.querySelectorAll('.toast').length; A.press('att'); ok(A.ctlRoute('att') === 'none' && document.querySelectorAll('.toast').length > nt && /attenuator/.test([...document.querySelectorAll('.toast')].pop().textContent), 'QMX+: ATT explains why it is not available');
  ok(A.ctlRoute('vox') === 'radio' && A.ctlRoute('rit') === 'radio' && A.ctlRoute('cwSpeed') === 'radio', 'QMX+: VOX, RIT and key speed go to the radio');
  A.radio.selectProfile('ic7300'); ok(A.ctlRoute('nb') === 'radio' && A.ctlRoute('att') === 'radio', 'IC-7300: NB and ATT go to the radio'); A.radio.selectProfile('qmxp');
  { const was = A.audio.source; A.audio.source = 'audio'; ok(A.ctlRoute('af') === 'local', 'AF is the PC volume while the radio is heard through the PC');
    A.settings.set('pcVol', .5); A.knobDelta('af', 30); ok(A.settings.get('pcVol') > .5 && A.audio.afLocal > 1, 'turning AF up raises the PC loudspeaker gain', A.audio.afLocal); A.audio.source = was; }
  { A.audio.setLocalAf(1); const top = A.audio.afLocal; A.audio.setLocalAf(.5); const mid = A.audio.afLocal; ok(Math.abs(mid - 1) < 1e-9 && top > 30, 'AF: half way is unity gain, fully right is +30 dB for weak signals', mid + ' / ' + top); A.audio.setLocalAf(A.settings.get('pcVol') ?? .5); }
  A.press('meter'); ok(A.settings.get('meterFn') !== 'S', 'meter function'); A.settings.set('meterFn', 'S');
  A.win.open('keypad'); for (const k of ['3', '5', '7', '3']) document.querySelector('.keys button[data-k="' + k + '"]').click(); document.getElementById('k_ent').click(); ok(A.radio.freq === 3573000, 'keypad ENTER guesses kHz for 3573', A.radio.freq);
  A.win.open('keypad'); for (const k of ['7', '.', '0', '3', '0', '5']) document.querySelector('.keys button[data-k="' + k + '"]').click(); document.getElementById('k_ent').click(); ok(A.radio.freq === 7030500, 'keypad MHz entry', A.radio.freq);
  A.win.open('keypad'); for (const k of ['1', '4', '0', '7', '4']) document.querySelector('.keys button[data-k="' + k + '"]').click(); document.querySelector('.keys button.unit[data-u="kHz"]').click(); ok(A.radio.freq === 14074000, 'keypad kHz entry', A.radio.freq);
  // spectrum click-to-tune and digit wheel maths
  A.radio.setMode('CW'); A.spectrum.tuneTo(A.radio, 14012340); ok(A.radio.freq === 14012340, 'CW click-to-tune puts the carrier on the dial', A.radio.freq);
  { // a click a little beside a carrier on the audio band scope: the click lands on the carrier, which is then heard at 1 kHz
    const S = A.spectrum, src0 = Object.getOwnPropertyDescriptor(S, 'source'); Object.defineProperty(S, 'source', { get: () => 'audio', configurable: true });
    A.radio.setMode('USB'); A.radio.setFreq(7072900); const L = 2048, db = new Float32Array(L).fill(-120); db[Math.round(700 / (24000 / L))] = -70;
    S.onFrame({ db, fs: 48000, iq: false }); S.prepare(A.radio, 1000);
    const f = S.snapToSignal(A.radio, 7073640); S.tuneTo(A.radio, f);
    ok(Math.abs(f - 7073600) < 20 && Math.abs(A.radio.freq - 7072600) <= 20, 'scope click beside a carrier lands on it; tone at 1 kHz', f + ' / ' + A.radio.freq);
    const g = S.snapToSignal(A.radio, 7075500); ok(g === 7075500, 'scope click on plain noise tunes exactly where clicked', g);
    delete S.source; if (src0) Object.defineProperty(S, 'source', src0); S.raw = null; }
  A.radio.setMode('USB'); A.spectrum.tuneTo(A.radio, 14200000); ok(A.radio.freq === 14199000, 'USB click-to-tune: the clicked signal is heard at 1 kHz', A.radio.freq);
  A.radio.setMode('LSB'); A.spectrum.tuneTo(A.radio, 7150000); ok(A.radio.freq === 7151000, 'LSB click-to-tune: the clicked signal is heard at 1 kHz', A.radio.freq);
  A.radio.setMode('USB-D'); A.spectrum.tuneTo(A.radio, 14075800); ok(A.radio.freq === 14074300, 'data click-to-tune places the signal at 1500 Hz audio', A.radio.freq);
  return out;
}
"""
async def click_test(pg):
    """Real mouse clicks, as a person would make them, on the windows' buttons and drop-downs."""
    out = []
    ok = lambda c, n: out.append(('PASS ' if c else 'FAIL ') + 'click: ' + n)
    await pg.evaluate("HF.win.connectDialog()")
    await pg.click('button.radio[data-p="ic7300"]', timeout=30000); await pg.wait_for_timeout(300)
    ok(await pg.evaluate("HF.radio.profileId") == 'ic7300', 'radio chosen by clicking its button')
    await pg.click('button.radio[data-p="qmxp"]', timeout=30000); await pg.wait_for_timeout(300)
    ok(await pg.evaluate("HF.radio.profileId") == 'qmxp', 'QMX+ chosen by clicking')
    n0 = await pg.evaluate("window.__req || 0")
    await pg.click('#cd_conn', timeout=30000); await pg.wait_for_timeout(1500)
    ok(await pg.evaluate("(window.__req || 0)") > n0, 'CONNECT opens Chrome\'s port list')
    ok(await pg.evaluate("HF.win.isOpen('settings') && HF.win.curTab === 'connect'"), 'CONNECT window is the Connect tab of Settings')
    await pg.click('.tabs button[data-t="sound"]', timeout=30000); await pg.wait_for_timeout(500)
    ok(await pg.evaluate("HF.win.curTab === 'sound' && !!document.getElementById('cd_tone') && !!document.getElementById('cd_iq')"), 'Sound tab shows the sound cards, loudspeakers and I/Q switch')
    await pg.click('#cd_aud', timeout=30000); await pg.wait_for_timeout(400)
    ok(await pg.evaluate("HF.win.curTab === 'audio' && document.querySelector('.tabs button.on').dataset.t === 'audio'"), 'More audio settings button opens the Audio (advanced) tab')
    await pg.click('.tabs button[data-t="radio"]', timeout=30000); await pg.wait_for_timeout(300)
    await pg.click('#s_prof', timeout=30000); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
    ok(await pg.evaluate("HF.radio.profileId") != 'qmxp', 'radio drop-down works with the mouse and keyboard')
    await pg.evaluate("HF.radio.selectProfile('qmxp'); HF.win.close('settings')")
    await pg.evaluate("HF.win.open('cw')"); await pg.click('#cw_clr', timeout=30000); ok(True, 'CW window button clickable')
    await pg.evaluate("HF.win.close('cw')")
    return out
TIP_POINTS = r"""
() => {
  const A = HF, P = A.panel, el = P.renderer.domElement, b = el.getBoundingClientRect(); P.scene.updateMatrixWorld(true);
  const scr = v => { v.project(P.camera); return { x: (v.x + 1) / 2 * b.width + b.left, y: (1 - v.y) / 2 * b.height + b.top }; };
  const seen = {}, pts = [];
  for (const m of P.pick) { const c = m.userData.ctl; if (!c || c.type === 'tft') continue; const key = c.type + ':' + c.id; if (seen[key] || (c.type === 'knob' && c.part === 'slot')) continue; seen[key] = 1;
    const v = new HF.V3(); m.getWorldPosition(v); pts.push({ key, ...scr(v) }); }
  A.spectrum.prepare(A.radio, Math.round(A.tft.W - 28)); A.tft.draw(performance.now());
  const t = P.tftMesh, g = t.geometry.parameters, R = A.tft.specRect, W = A.tft.W, H = A.tft.H;
  const at = (x, y) => scr(t.localToWorld(new HF.V3((x / W - .5) * g.width, (.5 - y / H) * g.height, 0)));
  pts.push({ key: 'tft:scope', ...at(R.x + R.w * .4, R.y + R.h * .5) }); const K = A.tft.keypadRect; pts.push({ key: 'tft:keypad', ...at(K.x + K.w / 2, K.y + K.h / 2) });
  return pts;
}
"""
async def tip_test(pg, show):
    """The pointer is moved onto every knob, slider, button, lamp, the meter and the display: each must show a tip with a name and a help line."""
    out = []
    await pg.set_viewport_size({'width': 1600, 'height': 860}); await pg.evaluate("dispatchEvent(new Event('resize'))"); await pg.wait_for_timeout(500)
    pts = await pg.evaluate(TIP_POINTS)
    off = [p['key'] for p in pts if not (0 < p['x'] < 1600 and 0 < p['y'] < 860)]
    out.append(('PASS ' if not off else 'FAIL ') + 'every control is on screen at 1600 × 860' + ('' if not off else ': ' + ', '.join(off)))
    for p in pts:
        await pg.mouse.move(3, 3); await pg.wait_for_timeout(40)
        await pg.mouse.move(p['x'], p['y'], steps=2); await pg.wait_for_timeout(60)
        r = await pg.evaluate("({ key: HF.tipKey, vis: document.getElementById('tip').style.display !== 'none', t: document.getElementById('tipTitle').textContent, h: document.getElementById('tipHelp').textContent })")
        good = r['vis'] and r['key'] == p['key'] and len(r['t']) > 1 and len(r['h']) > 10
        out.append(('PASS ' if good else 'FAIL ') + 'tip ' + p['key'] + ('' if good else ' got ' + str(r)))
        if show: print('%-16s | %s | %s' % (p['key'], r['t'], r['h']))
    # help tips switched off (SETTINGS → Display): pointing at a knob shows nothing
    await pg.evaluate("HF.settings.set('helpTips', false)")
    for p in pts[:6]:
        await pg.mouse.move(3, 3); await pg.wait_for_timeout(40); await pg.mouse.move(p['x'], p['y'], steps=2); await pg.wait_for_timeout(60)
        vis = await pg.evaluate("document.getElementById('tip').style.display !== 'none'")
        out.append(('PASS ' if not vis else 'FAIL ') + 'tips off: no tip over ' + p['key'])
    r = await pg.evaluate("(() => { const a = []; HF.press('tips'); a.push(HF.settings.get('helpTips')); HF.press('tips'); a.push(HF.settings.get('helpTips')); return a; })()")
    out.append(('PASS ' if r == [True, False] else 'FAIL ') + 'TIPS button switches help tips on and off ' + str(r))
    await pg.evaluate("HF.settings.set('helpTips', true)")
    # I/Q: the tuned frequency in the centre when chosen
    r = await pg.evaluate("""(() => { const S = HF.spectrum, sp = HF.settings.get('spectrum'), src = HF.audio.source, fs = S.fs; HF.audio.source = 'iq'; S.fs = 48000;
      const r = { freq: 7030000, state: { mode: 'CW' } }; const a = S.view(r, Object.assign({}, sp, { zoom: 1, pan: 0, centreDial: false })), b = S.view(r, Object.assign({}, sp, { zoom: 1, pan: 0, centreDial: true }));
      HF.audio.source = src; S.fs = fs; return { a: (a.fLo + a.fHi) / 2, b: (b.fLo + b.fHi) / 2 }; })()""")
    out.append(('PASS ' if r['b'] == 7030000 and r['a'] < 7030000 - 10000 else 'FAIL ') + 'I/Q: "keep the tuned frequency in the centre" centres the panorama on the dial ' + str(r))
    # I/Q: the QMX's centre hump is bridged over in the panorama (the peak markers must not find it)
    r = await pg.evaluate("""(() => { const S = HF.spectrum, src = HF.audio.source, raw0 = S.raw, fs0 = S.fs, iq0 = S.iq, L = 4096, raw = new Float32Array(L).fill(-130);
      for (let i = -60; i <= 60; i++) raw[2048 + i] = -80 - Math.abs(i) * .4; raw[2048] = -60; raw[2600] = -70;   // hump in the middle, a real signal elsewhere
      HF.audio.source = 'iq'; S.raw = raw; S.fs = 48000; S.iq = true; S.dirty = true; const r = { freq: 7030000, state: { mode: 'USB-D' }, connected: true, profile: { name: 'QMX' } };
      HF.settings.patch('spectrum', { zoom: 1, pan: 0, hideCentre: true, centreDial: false }); S.peakT = 0; S.dialLog = null; S.prepare(r, 800); const pk1 = S.peaks.map(p => Math.round(p.f / 100) / 10);
      HF.settings.patch('spectrum', { hideCentre: false }); S.dirty = true; S.peakT = 0; S.prepare(r, 800); const pk2 = S.peaks.map(p => Math.round(p.f / 100) / 10);
      HF.settings.patch('spectrum', { hideCentre: true }); HF.audio.source = src; S.raw = raw0; S.fs = fs0; S.iq = iq0; S.dirty = true; return { on: pk1, off: pk2 }; })()""")
    hump = lambda pk: any(abs(f - 7018.0) < 1.2 for f in pk)
    out.append(('PASS ' if not hump(r['on']) and hump(r['off']) and any(abs(f - 7024.5) < 1 for f in r['on']) else 'FAIL ') + 'I/Q: the QMX centre hump is hidden, real signals still marked ' + str(r))
    await pg.mouse.move(3, 3); await pg.set_viewport_size({'width': 1920, 'height': 1080}); await pg.evaluate("dispatchEvent(new Event('resize'))")
    return out
TUNE_TEST = r"""
async () => {
  // a slow radio (900 ms to retune, 60 ms to answer): the readout must follow the dial and never jump back after it stops
  const A = HF, out = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'tune: ' + n + (c ? '' : '  ' + e)), sleep = ms => new Promise(r => setTimeout(r, ms));
  if (A.radio.connected) await A.radio.disconnect();
  SIM.use('kw'); A.radio.selectProfile('qmxp'); await A.radio.connect(); await sleep(1500);
  const sim = SIM.sim, kw0 = sim.kw.bind(sim), rep0 = sim.reply.bind(sim);
  sim.reply = t => setTimeout(() => rep0(t), 60);
  sim.kw = c => { if (/^FA\d+;$/.test(c)) { const v = +c.slice(2, -1); setTimeout(() => sim.freq = v, 900); return; } kw0(c); };
  const step0 = A.settings.get('step'), acc0 = A.settings.get('accel'); A.settings.set('step', 10); A.settings.set('accel', 0);
  // with the normal speed-up setting, turning at up to one and a half turns a second moves exactly one step per 3.6° click
  A.settings.set('accel', .6); let uneven = 0;
  for (const speed of [60, 200, 360, 500]) { A._vs = 0; A._vt = 0; for (let i = 0; i < 25; i++) { const f0 = A.radio.freq; A.vfoDelta(3.6, speed); A._vs = speed; if (A.radio.freq - f0 !== 10) uneven++; } }
  ok(uneven === 0, 'normal turning moves exactly one 10 Hz step per click of the dial', uneven + ' uneven steps');
  A.settings.set('accel', 0);
  const trace = []; let turning = true; const rec = setInterval(() => trace.push([A.radio.state.freqA, turning]), 8);
  let lag = 0;
  for (const [ms, deg] of [[1200, 7.2], [500, 0], [600, -7.2]]) { const end = performance.now() + ms; while (performance.now() < end) { if (deg) { const want = A.radio.freq + 20 * Math.sign(deg); A.vfoDelta(deg, 100); if (A.radio.state.freqA !== want) lag++; } await sleep(16); } }
  turning = false; const target = A.radio.state.freqA; await sleep(3000); clearInterval(rec);
  const jumps = []; for (let i = 1; i < trace.length; i++) { const d = trace[i][0] - trace[i - 1][0]; if (Math.abs(d) > 40) jumps.push(d); }
  const after = trace.filter(x => !x[1]); const moved = after.some(x => x[0] !== target);
  ok(lag === 0, 'the readout follows every step of the dial at once', lag + ' steps late');
  ok(!jumps.length, 'no jumps while the slow radio catches up', JSON.stringify(jumps.slice(0, 6)));
  ok(!moved && sim.freq === target, 'after the dial stops the readout stays put and the radio ends on it', target + ' / radio ' + sim.freq);
  sim.kw = kw0; sim.reply = rep0; A.settings.set('step', step0); A.settings.set('accel', acc0);
  await A.radio.disconnect(); return out;
}
"""
async def drag_test(pg):
    """Turning the main dial round with the mouse and slipping across its centre must never throw the frequency back."""
    import math
    await pg.evaluate("(async()=>{ if (HF.radio.connected) await HF.radio.disconnect(); SIM.use('kw'); HF.radio.selectProfile('qmxp'); await HF.radio.connect(); })()"); await pg.wait_for_timeout(1800)
    await pg.set_viewport_size({'width': 1600, 'height': 860}); await pg.evaluate("dispatchEvent(new Event('resize'))"); await pg.wait_for_timeout(400)
    c = next(q for q in await pg.evaluate(TIP_POINTS) if q['key'] == 'knob:vfo'); cx, cy, R = c['x'], c['y'], 55
    tr = []
    async def rec(): tr.append(await pg.evaluate("HF.radio.state.freqA"))
    await pg.mouse.move(cx + R, cy); await pg.mouse.down(); a = 0
    for i in range(40): a += .06; await pg.mouse.move(cx + R*math.cos(a), cy + R*math.sin(a)); await pg.wait_for_timeout(25); await rec()
    x0, y0, x1, y1 = cx + R*math.cos(a), cy + R*math.sin(a), cx - R*math.cos(a) + 3, cy - R*math.sin(a)
    for t in [i/6 for i in range(1, 7)]: await pg.mouse.move(x0 + (x1-x0)*t, y0 + (y1-y0)*t); await pg.wait_for_timeout(8); await rec()
    a = math.atan2(y1 - cy, x1 - cx)
    for i in range(30): a += .06; await pg.mouse.move(cx + R*math.cos(a), cy + R*math.sin(a)); await pg.wait_for_timeout(25); await rec()
    await pg.mouse.up()
    worst = min([tr[i] - tr[i-1] for i in range(1, len(tr))] + [0])
    await pg.evaluate("(async()=>{ await HF.radio.disconnect(); })()")
    await pg.set_viewport_size({'width': 1920, 'height': 1080}); await pg.evaluate("dispatchEvent(new Event('resize'))")
    return [('PASS ' if worst > -100 and tr[-1] > tr[0] else 'FAIL ') + 'drag: turning the dial round and slipping across its centre never throws the frequency back' + ('' if worst > -100 else '  worst step %d Hz' % worst)]
VOICE_TEST = r"""
async () => {
  const A = HF, V = A.voice, out = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'voice: ' + n + (c ? '' : '  ' + e)), sleep = ms => new Promise(r => setTimeout(r, ms));
  if (A.radio.connected) await A.radio.disconnect();
  SIM.use('kw'); A.radio.selectProfile('qmxp'); await A.radio.connect(); await sleep(1500);
  const sim = SIM.sim, say = t => { V.quietUntil = 0; V.armedUntil = V.armedUntil; return V.handleText(t); };
  A.local.lock = false;
  say('radio forty metres'); await sleep(900); ok(A.radio.freq >= 7e6 && A.radio.freq < 7.3e6 && sim.freq === A.radio.freq, '"Radio, forty metres" → 40 m band', A.radio.freq + ' ' + sim.freq);
  say('radio seven oh seven four'); await sleep(900); ok(A.radio.freq === 7074000 && sim.freq === 7074000, '"Radio, seven oh seven four" → 7.074 MHz on the radio', A.radio.freq + ' ' + sim.freq);
  ok(V.lastSaid === '7.074', 'spoken reply "7.074"', V.lastSaid);
  say('radio upper sideband'); await sleep(900); ok(A.radio.state.mode === 'USB', '"Radio, upper sideband" → USB', A.radio.state.mode);
  say('radio up five hundred'); await sleep(900); ok(A.radio.freq === 7074500, '"Radio, up five hundred" → +500 Hz', A.radio.freq);
  say('radio undo'); await sleep(900); ok(A.radio.freq === 7074000, '"Radio, undo" → back to 7.074', A.radio.freq);
  say('forty metres twenty metres'); await sleep(300); ok(A.radio.freq === 7074000, 'nothing happens without the call word', A.radio.freq);
  say('Radio.'); ok(V.armedUntil > performance.now(), 'a bare "Radio" waits for the command');
  say('twenty metres'); await sleep(900); ok(A.radio.freq >= 14e6 && A.radio.freq < 14.35e6, '…then "twenty metres" works without the call word', A.radio.freq);
  say('radio cw'); await sleep(900); ok(A.radio.state.mode === 'CW', '"Radio, CW" → CW', A.radio.state.mode);
  A.radio.setFreq(14230000); await sleep(800);
  say('radio what frequency'); ok(/^14\.230, C W/.test(V.lastSaid), '"Radio, what frequency" reads back frequency and mode', V.lastSaid);
  say('radio transmit'); await sleep(400); ok(A.tx.phase === 'rx' && !sim.tx && V.lastSaid === 'Transmit is not enabled', '"Radio, transmit" refused while TX ENABLE is off', A.tx.phase + ' ' + V.lastSaid);
  const af0 = A.knobVals.af ?? A.knobDef('af').get(); say('radio louder'); ok((A.knobVals.af ?? 0) > af0 + .05, '"Radio, louder" raises AF', af0 + ' → ' + A.knobVals.af);
  say('radio mute'); ok(A.local.mute === true, '"Radio, mute"'); say('radio unmute'); ok(A.local.mute === false, '"Radio, unmute"');
  say('radio step one k'); ok(A.settings.get('step') === 1000, '"Radio, step one k"', A.settings.get('step')); A.settings.set('step', 10);
  say('radio lock'); ok(A.local.lock || A.radio.state.lock, '"Radio, lock"'); const fl = A.radio.freq; say('radio ten metres'); await sleep(300); ok(A.radio.freq === fl && V.lastSaid === 'The dial is locked', 'locked dial: band change refused'); say('radio unlock'); await sleep(700); ok(!(A.local.lock || A.radio.state.lock), '"Radio, unlock"');
  say('radio banana split sundae'); ok(V.lastSaid === 'Say again', 'nonsense after "Radio" → "Say again"', V.lastSaid);
  await A.mem.put({ ch: 7, freq: 3573000, mode: 'USB-D' }); say('radio memory seven'); await sleep(1200); ok(A.radio.freq === 3573000, '"Radio, memory seven" recalls the memory', A.radio.freq); await A.mem.del(7);
  // the VOICE button: without speech recognition it explains and stays off
  const SR0 = V.SR; V.SR = null; A.press('voice'); await sleep(50); const bn = document.getElementById('voiceBanner');
  ok(!V.on && bn && /Chrome/.test(bn.textContent), 'VOICE button without speech recognition explains why', bn && bn.textContent); V.SR = SR0; bn.style.display = 'none';
  ok(!!A.panel.buttons.voice, 'VOICE button on the panel');
  V.SR = function () { }; await V.start(); ok(!V.on && /cannot run from a file/.test(document.getElementById('voiceBanner').textContent), 'opened as a file: says to use the .bat or the website'); V.SR = SR0;
  V.micFail({ name: 'NotReadableError', message: 'Could not start audio source' }); const t2 = document.getElementById('voiceBanner').textContent;
  ok(/Windows would not open the microphone/.test(t2) && /NotReadableError/.test(t2) && !/blocked/.test(t2), 'a busy microphone is reported as busy, with Chrome\'s own error', t2);
  // listening banner: microphone name, what was heard (even without "Radio"), and why there is an echo
  V.on = true; V.state = 'listening'; V.micName = 'Headset Microphone (USB)'; V.quietUntil = 0; V.handleText('hello there'); V.idleBanner();
  let t3 = document.getElementById('voiceBanner').textContent; ok(/Headset Microphone/.test(t3) && /Heard: "hello there"/.test(t3), 'listening banner names the microphone and shows what was heard', t3);
  const src0 = A.audio.source, lab0 = A.audio.deviceLabel; A.audio.source = 'audio'; A.audio.deviceLabel = 'Mikrofon (Realtek(R) Audio)'; V.idleBanner(); t3 = document.getElementById('voiceBanner').textContent;
  ok(/not the radio – that is the echo/.test(t3), 'receive audio from a PC microphone is named as the echo', t3);
  A.audio.deviceLabel = 'Lautsprecher (QMX Digital Audio Interface)'; V.idleBanner(); ok(!/echo/.test(document.getElementById('voiceBanner').textContent), 'no echo warning when receive audio is the QMX');
  // choosing the voice microphone in the banner saves it and restarts listening on it
  const dv0 = A.audio.devices, rs0 = V.restartMic; let restarted = 0; V.restartMic = () => restarted++;
  A.audio.devices = async () => ({ inputs: [{ deviceId: 'qmx1', label: 'Mikrofon (QMX Digital Audio Interface)' }, { deviceId: 'desk1', label: 'Mikrofon (Desk USB)' }], outputs: [] });
  V.idleBanner(); await sleep(100); const sel = document.getElementById('voiceMicSel');
  ok(sel && sel.options.length === 2 && /the radio – not for voice/.test(sel.options[0].text), 'banner lists the microphones and marks the QMX', sel && [...sel.options].map(o => o.text).join(' | '));
  sel.value = 'desk1'; sel.dispatchEvent(new Event('change')); ok(A.settings.get('voiceMic') === 'desk1' && restarted === 1, 'choosing the desk microphone saves it and restarts listening');
  // buttons in the box: Commands → list with ✕ Close back to listening; Hide; VOICE shows it again
  const btn = t => [...document.querySelectorAll('#voiceBanner button')].find(b => b.textContent.includes(t)), bnr = () => document.getElementById('voiceBanner');
  document.getElementById('voiceMain').click(); ok(/Listening/.test(document.getElementById('voiceMain').textContent), 'clicking the box itself does not open the list');
  btn('Commands').click(); ok(/You can say/.test(bnr().textContent) && !!btn('Close'), '📋 Commands shows the list with a Close button');
  btn('Close').click(); ok(/Listening/.test(document.getElementById('voiceMain').textContent) && !!btn('Hide'), '✕ Close goes back to the listening box');
  btn('Hide').click(); ok(bnr().style.display === 'none' && V.on, '▁ Hide hides the box, still listening');
  A.press('voice'); ok(bnr().style.display !== 'none' && V.on, 'VOICE shows the hidden box again (does not stop)');
  A.audio.devices = dv0; V.restartMic = rs0; A.settings.set('voiceMic', null);
  A.audio.source = src0; A.audio.deviceLabel = lab0; V.on = false; V.state = 'off'; V.lastHeard = '';
  document.getElementById('voiceBanner').style.display = 'none';
  // keyed from the radio itself (paddle on the QMX): the PC loudspeaker is muted at once, back 300 ms after receive
  sim.tx = true; let w = 0; while (!A.audio.txMute && w < 40) { await sleep(25); w++; }
  ok(A.audio.txMute === true && A.tx.phase === 'tx-ext', 'radio keyed by its own paddle → PC loudspeaker muted', 'after ' + w * 25 + ' ms, phase ' + A.tx.phase);
  sim.tx = false; await sleep(450); ok(A.audio.txMute === true || A.tx.phase !== 'rx', 'still muted just after receive (receiver settling)'); await sleep(400);
  ok(!A.audio.txMute && A.tx.phase === 'rx', 'sound back after receive', A.tx.phase);
  await A.radio.disconnect(); return out;
}
"""
RTTY_TEST = r"""
async () => {
  const A = HF, R = A.rtty, out = [], ok = (c, n, e = '') => out.push((c ? 'PASS ' : 'FAIL ') + 'rtty: ' + n + (c ? '' : '  ' + e)), sleep = ms => new Promise(r => setTimeout(r, ms));
  if (A.radio.connected) await A.radio.disconnect();
  SIM.use('kw'); A.radio.selectProfile('qmxp'); await A.radio.connect(); await sleep(1500);
  const sim = SIM.sim, kw0 = sim.kw.bind(sim), sent = []; sim.kw = c => { sent.push(c); kw0(c); };
  A.press('mode:RTTY'); await sleep(900);
  if (A.panel.flat) { ok(R.active && !A.win.isOpen('rtty'), 'flat panel: RTTY listens in the display first'); A.press('mode:RTTY'); await sleep(300); }
  ok(R.active && A.win.isOpen('rtty'), 'RTTY mode button starts RTTY and opens its window');
  ok(A.radio.state.mode === 'USB-D' || A.radio.state.mode === 'DATA', 'radio set to a data mode', A.radio.state.mode);
  A.settings.set('operator', { call: 'DJ0CU', name: 'Paul', qth: 'Fehmarn', locator: 'JO54', itu: 1 }); A.settings.set('callOk', 'DJ0CU');
  ok(A.panel.buttons['mode:RTTY'] && true, 'RTTY button on the panel');
  // receive: AFSK at 1500 Hz into the decoder (as the receiver tap delivers it)
  const afsk = (text, noise = 0, centre = 1500) => { const { BaudotEncoder, codesToItems, B_LTRS } = HF.RTTYDSP, enc = new BaudotEncoder(true), items = [{ mark: true, bits: 8 }, ...codesToItems([B_LTRS], 1.5), ...codesToItems([B_LTRS], 1.5)];
    for (const ch of text) items.push(...codesToItems(enc.encode(ch), 1.5)); items.push(...codesToItems([B_LTRS], 1.5), { mark: true, bits: 8 });
    const spb = 8000 / 45.45, o = []; let ph = 0, left = 0, s = 7; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    for (const it of items) { left += it.bits * spb; while (left >= 1) { left--; ph += 2 * Math.PI * (it.mark ? centre + 85 : centre - 85) / 8000; o.push(Math.sin(ph) * .3 + (rnd() - .5) * 2 * noise); } } return Float32Array.from(o); };
  const feed = x => { for (let i = 0; i < x.length; i += 256) R.onAudio(x.slice(i, i + 256), 8000); };
  R.clear(); feed(afsk('CQ CQ DE G0ABC G0ABC PSE K', .05));
  const rxText = R.text.filter(t => t.k === 'rx').map(t => t.s).join('');
  ok(rxText.includes('DE G0ABC G0ABC PSE K'), 'decodes RTTY at 1500 Hz', JSON.stringify(rxText));
  ok(R.heard === 'G0ABC' && /heard: G0ABC/.test(document.querySelector('#rt_heard').textContent + (await sleep(400), document.querySelector('#rt_heard').textContent)), 'the call heard is offered', R.heard);
  ok(/G0ABC/.test(document.getElementById('rt_rx').textContent), 'text shown in the RTTY window');
  R.clear(); const nz = new Float32Array(8000 * 4); let s2 = 3; for (let i = 0; i < nz.length; i++) { s2 = (s2 * 1103515245 + 12345) & 0x7fffffff; nz[i] = (s2 / 0x7fffffff - .5) * .6; } feed(nz);
  ok(!R.text.filter(t => t.k === 'rx').map(t => t.s).join('').trim(), 'squelch: noise alone prints nothing', JSON.stringify(R.text));
  R.clear(); feed(afsk('RYRYRY TEST 599', .05, 1530)); ok(R.text.map(t => t.s).join('').includes('TEST 599'), 'AFC copes with a signal 30 Hz off');
  // transmit: refused until TX ENABLE
  A.rade.rigOutDevice = async () => 'T'; R.outId = 'T';
  sent.length = 0; await R.send('TEST'); await sleep(300);
  ok(!R.tx.on && !sent.some(c => c === 'TX;' || c === 'TX1;'), 'no transmit without TX ENABLE', sent.join(' '));
  R.queue = '';
  // with TX ENABLE and the QMX in I/Q mode: Q90 before keying, the text goes out, back to receive and Q91
  A.tx.arm(); A.radio.setIq(true); await sleep(400); sent.length = 0;
  await R.send('CQ DE DJ0CU K'); await sleep(600);
  ok(R.tx.on && sim.tx, 'over started: radio transmitting', 'tx ' + R.tx.on + ' sim ' + sim.tx);
  const iTx = sent.findIndex(c => /^TX/.test(c)), iQ0 = sent.indexOf('Q90;');
  ok(iQ0 >= 0 && iQ0 < iTx, 'I/Q mode: normal audio mode (Q90) before keying', sent.join(' '));
  ok(!A.txAudio.active, 'the microphone is not sent to the radio in RTTY');
  let w = 0; while (R.tx.on && w < 80) { await sleep(100); w++; } await sleep(600);
  ok(!R.tx.on && !sim.tx && A.tx.phase === 'rx', 'back to receive when the text has gone (' + (w / 10) + ' s)', A.tx.phase);
  ok(sent.lastIndexOf('Q91;') > sent.findIndex(c => /^RX/.test(c)), 'I/Q mode restored after the over', sent.join(' '));
  ok(R.text.filter(t => t.k === 'tx').map(t => t.s).join('').includes('CQ DE DJ0CU K'), 'sent text echoed in the window');
  // macro with fields; ESC stops at once
  document.getElementById('rt_call').value = 'G0ABC'; document.getElementById('rt_call').dispatchEvent(new Event('input'));
  ok(R.expand(R.cfg.macros[1].text, { call: 'G0ABC' }) === 'G0ABC DE DJ0CU DJ0CU K', 'macro ANSWER filled in', R.expand(R.cfg.macros[1].text, { call: 'G0ABC' }));
  await R.sendMacro(2, { call: 'G0ABC', name: 'BOB' }); await sleep(500); ok(R.tx.on, 'REPORT macro transmits');
  A.tx.emergency(); await sleep(300); ok(!R.tx.on && R.queue === '', 'ESC / STOP ends the RTTY over at once');
  A.radio.setIq(false); await sleep(300);
  // leaving RTTY
  A.press('mode:USB'); await sleep(500); ok(!R.active && !A.win.isOpen('rtty') && A.radio.state.mode === 'USB', 'another mode leaves RTTY');
  // SETTINGS → RTTY: start / leave, defaults, macros
  A.win.open('settings', 'rtty'); await sleep(100); const q = id => document.getElementById(id);
  ok(!!q('rt_go') && /START RTTY/.test(q('rt_go').textContent), 'SETTINGS has an RTTY tab with START RTTY');
  q('rt_go').click(); await sleep(900); ok(R.active && A.win.isOpen('rtty') && /LEAVE RTTY/.test(q('rt_go').textContent), 'START RTTY starts it and opens the RTTY window');
  q('rs_baud').value = '50'; q('rs_baud').dispatchEvent(new Event('change')); ok(R.cfg.baud === 50 && R.ch.baud === 50, 'speed set in SETTINGS reaches the decoder', R.cfg.baud);
  q('rs_baud').value = '45.45'; q('rs_baud').dispatchEvent(new Event('change'));
  ok(document.querySelectorAll('#windows .win input[type=text], #windows .win input:not([type]), #windows .win textarea').length <= 6, 'only a few text boxes open (Dragon-friendly): ' + document.querySelectorAll('#windows .win input[type=text], #windows .win input:not([type]), #windows .win textarea').length);
  q('rm_pick').value = '2'; q('rm_pick').dispatchEvent(new Event('change')); ok(q('rm_l').value === 'REPORT', 'picking button 3 shows its macro', q('rm_l').value);
  q('rm_pick').value = '0'; q('rm_pick').dispatchEvent(new Event('change'));
  q('rm_l').value = 'CQ DX'; q('rm_t').value = 'CQ DX DE {MYCALL} K'; q('rm_save').click(); await sleep(100);
  ok(R.cfg.macros[0].label === 'CQ DX' && R.cfg.macros[2].label === 'REPORT' && [...document.querySelectorAll('.rtmac button')].some(b => b.textContent === 'CQ DX'), 'macro edited in SETTINGS shows in the RTTY window, the others kept');
  q('rm_def').click(); await sleep(100); ok(R.cfg.macros[0].label === 'CQ', 'standard macros restored');
  q('rt_go').click(); await sleep(500); ok(!R.active && !A.win.isOpen('rtty'), 'LEAVE RTTY stops it'); A.win.close('settings');
  sim.kw = kw0; A.tx.disarm && A.tx.disarm(); await A.radio.disconnect(); return out;
}
"""
async def digit_test(pg):
    """Pointer resting on a digit of the frequency, then the arrow keys: that digit changes."""
    await pg.set_viewport_size({'width': 1600, 'height': 860}); await pg.evaluate("dispatchEvent(new Event('resize'))"); await pg.wait_for_timeout(400)
    out = []
    for pw, name in [(3, 'kHz'), (1, '10 Hz')]:
        pt = await pg.evaluate("""(pw) => { const A = HF, P = A.panel, el = P.renderer.domElement, b = el.getBoundingClientRect(); P.scene.updateMatrixWorld(true);
          A.spectrum.prepare(A.radio, Math.round(A.tft.W - 28)); A.tft.draw(performance.now());
          const d = A.tft.digitRects.find(r => r.pow === pw), t = P.tftMesh, g = t.geometry.parameters, W = A.tft.W, H = A.tft.H;
          const v = t.localToWorld(new HF.V3(((d.x + d.w / 2) / W - .5) * g.width, (.5 - (d.y + d.h / 2) / H) * g.height, 0)); v.project(P.camera);
          return { x: (v.x + 1) / 2 * b.width + b.left, y: (1 - v.y) / 2 * b.height + b.top }; }""", pw)
        await pg.mouse.move(pt['x'] - 30, pt['y']); await pg.mouse.move(pt['x'], pt['y'], steps=3); await pg.wait_for_timeout(100)
        f0 = await pg.evaluate("HF.radio.freq")
        await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('ArrowUp'); await pg.keyboard.press('ArrowDown'); await pg.wait_for_timeout(100)
        f1 = await pg.evaluate("HF.radio.freq")
        out.append(('PASS ' if f1 - f0 == 10 ** pw else 'FAIL ') + 'digit: pointer on the %s digit, arrow keys up, up, down → +%d Hz' % (name, 10 ** pw) + ('' if f1 - f0 == 10 ** pw else '  got %d' % (f1 - f0)))
    # user suggestions (3.21): click a digit = tuning step; click the other VFO; click the status badge to connect;
    # the last two digits hidden but still tunable; a click outside a window closes it; TX ENABLE message names CONNECT
    TPT = """(q) => { const A = HF, P = A.panel, el = P.renderer.domElement, b = el.getBoundingClientRect(); P.scene.updateMatrixWorld(true);
      A.spectrum.prepare(A.radio, Math.round(A.tft.W - 28)); A.tft.draw(performance.now());
      let x, y; if (q.pow != null) { const d = A.tft.digitRects.find(r => r.pow === q.pow); x = d.x + d.w / 2; y = d.y + d.h / 2; } else { const r = A.tft[q.rect]; x = r.x + r.w / 2; y = r.y + r.h / 2; }
      const t = P.tftMesh, g = t.geometry.parameters, W = A.tft.W, H = A.tft.H;
      const v = t.localToWorld(new HF.V3((x / W - .5) * g.width, (.5 - y / H) * g.height, 0)); v.project(P.camera);
      return { x: (v.x + 1) / 2 * b.width + b.left, y: (1 - v.y) / 2 * b.height + b.top }; }"""
    for pw in (2, 1):
        pt = await pg.evaluate(TPT, {'pow': pw}); await pg.mouse.click(pt['x'], pt['y']); await pg.wait_for_timeout(100)
        st = await pg.evaluate("HF.settings.get('step')")
        out.append(('PASS ' if st == 10 ** pw else 'FAIL ') + 'click on the %d Hz digit sets the tuning step to %d Hz' % (10 ** pw, 10 ** pw) + ('' if st == 10 ** pw else ' got %s' % st))
    # 3.24: the mode list in the display – one click changes mode; the step recorder notes buttons and tabs
    await pg.evaluate("HF.tft.modeRects = HF.tft.modeRects || []"); await pg.evaluate("HF.tft.draw(performance.now())")
    pt = await pg.evaluate(TPT.replace("const r = A.tft[q.rect];", "const r = q.rect === 'mode' ? A.tft.modeRects.find(k => k.m === q.m) : A.tft[q.rect];"), {'rect': 'mode', 'm': 'USB'})
    await pg.evaluate("HF._press = HF.press; HF.pressed_ = []; HF.press = id => { HF.pressed_.push(id); }")
    await pg.mouse.click(pt['x'], pt['y']); await pg.wait_for_timeout(80)
    pr = await pg.evaluate("(() => { const p = HF.pressed_.filter(Boolean); HF.press = HF._press; return p; })()")
    out.append(('PASS ' if pr[:1] == ['mode:USB'] else 'FAIL ') + 'mode list in the display: click on USB chooses USB ' + str(pr))
    st = await pg.evaluate("(() => { HF.press('step'); HF.win.open('settings', 'display'); HF.win.tab('rtty'); HF.win.close('settings'); return JSON.parse(localStorage.getItem('hf9000ph-steps')).steps.slice(-4).join(' | '); })()")
    out.append(('PASS ' if 'button step' in st and 'SETTINGS tab rtty' in st else 'FAIL ') + 'step recorder notes buttons, windows and tabs: ' + st)
    await pg.evaluate("HF.settings.set('step', 10); while (HF.win.stack.length) HF.win.closeTop()"); await pg.wait_for_timeout(600)
    await pg.evaluate("HF._press = HF.press; HF.pressed_ = []; HF.press = id => { HF.pressed_.push(id); }")
    pt = await pg.evaluate(TPT, {'rect': 'otherVfoRect'}); dbg = await pg.evaluate("(p) => { const e = document.elementFromPoint(p.x, p.y); return (e && (e.id || e.tagName)) + ' win:' + HF.win.stack.map(w => w.n || w.id || '?').join(',') + ' rect:' + JSON.stringify(HF.tft.otherVfoRect); }", pt)
    await pg.mouse.click(pt['x'], pt['y']); await pg.wait_for_timeout(60)
    pt = await pg.evaluate(TPT, {'rect': 'connRect'}); await pg.mouse.click(pt['x'], pt['y']); await pg.wait_for_timeout(60)
    pr = await pg.evaluate("(() => { const p = HF.pressed_.filter(Boolean); HF.press = HF._press; return p; })()")
    out.append(('PASS ' if pr[:1] == ['vfoAB'] else 'FAIL ') + 'click on the other VFO selects it (A / B) ' + str(pr) + ('' if pr[:1] == ['vfoAB'] else ' ' + dbg))
    out.append(('PASS ' if pr[1:2] == ['cat'] else 'FAIL ') + 'click on NOT CONNECTED / CONNECTION LOST opens CONNECT ' + str(pr))
    await pg.evaluate("HF.win.closeTop()")
    await pg.evaluate("HF.settings.set('lowDigits', 'hide')")
    pt = await pg.evaluate(TPT, {'pow': 1}); await pg.mouse.move(pt['x'], pt['y'], steps=2); await pg.wait_for_timeout(60)
    f0 = await pg.evaluate("HF.radio.freq"); await pg.keyboard.press('ArrowUp'); await pg.wait_for_timeout(60); f1 = await pg.evaluate("HF.radio.freq")
    n = await pg.evaluate("HF.tft.digitRects.filter(r => r.pow === 0 || r.pow === 1).length")
    out.append(('PASS ' if n == 2 and f1 - f0 == 10 else 'FAIL ') + 'last two digits hidden: still tunable with the pointer and arrow keys (%d, %+d Hz)' % (n, f1 - f0))
    await pg.evaluate("HF.settings.set('lowDigits', 'normal'); HF.settings.set('step', 10)")
    await pg.evaluate("HF.win.open('settings', 'display')"); await pg.mouse.click(4, 4); await pg.wait_for_timeout(100)
    op = await pg.evaluate("HF.win.isOpen('settings')")
    out.append(('PASS ' if not op else 'FAIL ') + 'a click outside a window (on the bare background) closes it, like ESC')
    await pg.evaluate("HF.win.open('settings', 'display')"); pt = await pg.evaluate(TPT, {'pow': 3}); await pg.mouse.move(pt['x'], pt['y']); await pg.wait_for_timeout(50)
    op = await pg.evaluate("HF.win.isOpen('settings')"); await pg.evaluate("HF.win.close('settings')")
    out.append(('PASS ' if op else 'FAIL ') + 'pointer moving over the panel does not close a window')
    xs = await pg.evaluate("(() => { HF.win.open('settings', 'display'); const r = document.querySelector('.win .x').getBoundingClientRect(); HF.win.close('settings'); return [r.width, r.height]; })()")
    out.append(('PASS ' if xs[0] >= 50 and xs[1] >= 44 else 'FAIL ') + 'window close box is large (%dx%d px)' % tuple(xs))
    if not await pg.evaluate("HF.radio.connected"):
        await pg.evaluate("document.getElementById('toasts').innerHTML = ''; HF.press('txen')"); await pg.wait_for_timeout(100)
        t = await pg.evaluate("document.getElementById('toasts').textContent")
        out.append(('PASS ' if 'press CONNECT' in t else 'FAIL ') + 'TX ENABLE without a radio says "press CONNECT": ' + t)
    await pg.mouse.move(3, 3)
    await pg.set_viewport_size({'width': 1920, 'height': 1080}); await pg.evaluate("dispatchEvent(new Event('resize'))")
    return out
async def crash_note_test(pg):
    """the step recorder: a session that ended without closing is reported on the next start"""
    await pg.evaluate("addEventListener('pagehide', () => localStorage.setItem('hf9000ph-steps', JSON.stringify({ steps: ['10:47:01  window settings', '10:47:03  SETTINGS tab rtty'], clean: false })))")
    await pg.reload(); await pg.wait_for_function('window.HF && window.HF.panel', timeout=180000)
    e = await pg.evaluate("window.__hfErrors.join(' / ')")
    out = [('PASS ' if 'LAST SESSION ENDED WITHOUT CLOSING' in e and 'SETTINGS tab rtty' in e else 'FAIL ') + 'step recorder: an unclosed last session goes into the problem report  ' + e[:160]]
    # 3.26: the live screens lie exactly on their windows in the 3D panel (within 2 px), also after the page layout moved
    r = await pg.evaluate("""(() => { const P = HF.panel; HF.frame(.016, performance.now()); const el = P.renderer.domElement, b = el.getBoundingClientRect(), v = new HF.V3(), res = [];
      for (const o of P.overlays) { const g = o.mesh.geometry.parameters, want = [[-g.width / 2, g.height / 2], [g.width / 2, -g.height / 2]].map(([x, y]) => { o.mesh.localToWorld(v.set(x, y, 0)); v.project(P.camera); return [(v.x + 1) / 2 * b.width + b.left, (1 - v.y) / 2 * b.height + b.top]; });
        const M = new DOMMatrix(o.d.style.transform), cb = P.container.getBoundingClientRect(), pt = (x, y) => { const q = M.transformPoint(new DOMPoint(x, y, 0, 1)); return [q.x / q.w + cb.left, q.y / q.w + cb.top]; };
        const tl = pt(0, 0), br = pt(o.w, o.h); res.push(Math.max(Math.abs(tl[0] - want[0][0]), Math.abs(tl[1] - want[0][1]), Math.abs(br[0] - want[1][0]), Math.abs(br[1] - want[1][1]))); }
      return res; })()""")
    out.append(('PASS ' if r and max(r) < 2.5 else 'FAIL ') + 'live display and meter lie on their windows (off by %s px)' % [round(x, 1) for x in r])
    await pg.evaluate("document.body.style.paddingTop = '120px'"); await pg.wait_for_timeout(100)
    r2 = await pg.evaluate("(() => { HF.frame(.016, performance.now()); const P = HF.panel, o = P.overlays[0], b = P.renderer.domElement.getBoundingClientRect(), v = new HF.V3(), g = o.mesh.geometry.parameters; o.mesh.localToWorld(v.set(-g.width / 2, g.height / 2, 0)); v.project(P.camera); return Math.abs(o.d.getBoundingClientRect().top - ((1 - v.y) / 2 * b.height + b.top)); })()")
    out.append(('PASS ' if r2 < 2.5 else 'FAIL ') + 'live screens follow the panel when the page moves (off by %.1f px)' % r2)
    await pg.evaluate("document.body.style.paddingTop = ''")
    # 3.27: a backlog of waterfall lines (page not drawn for a while) is caught up in one step, not one full copy per line
    await pg.evaluate("(async () => { SIM.use('kw'); HF.radio.selectProfile('qmxp'); await HF.radio.connect(); await new Promise(r => setTimeout(r, 1200)); })()")
    t = await pg.evaluate("""(() => { const A = HF; A.spectrum.raw = A.spectrum.raw || new Float32Array(2048).fill(-120); A.spectrum.fs = 48000; A.spectrum.dirty = true; A.spectrum.prepare(A.radio, Math.round(A.tft.W - 28)); A.spectrum.display = A.spectrum.wfLine = new Float32Array(Math.round(A.tft.W - 28)).map((_, i) => -120 + (i % 97 === 0 ? 40 : 0)); A.spectrum.dirty = false; A.tft.draw(performance.now());
      const t1 = performance.now(); A.spectrum.newLines = 1; A.tft.draw(performance.now()); const one = performance.now() - t1;
      const t2 = performance.now(); A.spectrum.newLines = 6000; A.tft.draw(performance.now()); const many = performance.now() - t2; return [one, many, A.spectrum.newLines]; })()""")
    await pg.evaluate("HF.radio.disconnect()")
    out.append(('PASS ' if t[1] < t[0] * 4 + 40 and t[2] == 0 else 'FAIL ') + 'waterfall backlog of 6000 lines drawn as fast as one line (%.0f ms vs %.0f ms)' % (t[1], t[0]))
    r3 = await pg.evaluate("""(() => { const R = HF.rtty; R.clear(); for (let i = 0; i < 400; i++) R.print('CQ CQ DE G0ABC G0ABC PSE K CQ CQ DE G0ABC G0ABC PSE K ' + (i % 2 ? '' : '\\n'), i % 7 ? 'rx' : 'tx'); return R.text.reduce((n, t) => n + t.s.length, 0); })()""")
    out.append(('PASS ' if r3 <= 31000 else 'FAIL ') + 'RTTY text kept to about 30 000 letters (%d)' % r3)
    return out
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'])
        pg = await b.new_page(viewport={'width': 1920, 'height': 1080})
        pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        errs = []; pg.on('pageerror', lambda e: errs.append('PAGE ' + str(e))); pg.on('console', lambda m: errs.append(m.type + ' ' + m.text) if m.type == 'error' else None)
        await pg.add_init_script(FAKE)
        await pg.goto(SRC, timeout=180000); await pg.wait_for_function('window.HF && window.HF.panel', timeout=180000)
        await pg.mouse.click(5, 5); await pg.wait_for_timeout(1500)
        results = []
        which = sys.argv[1:] or ['ui', 'tune', 'drag', 'digit', 'click', 'tips', 'kw', 'yaesu', 'civ', 'lost', 'store', 'dsp', 'cw', 'voice', 'rtty', 'crash']
        if 'ui' in which:
            try: results += await asyncio.wait_for(pg.evaluate(UI_TEST), 120)
            except Exception as e: print('UI TEST STOPPED:', str(e)[:200]); print(await pg.evaluate('window.__ui'))
        for pid, kind in [('qmxp', 'kw'), ('ft710', 'yaesu'), ('ic7300', 'civ')]:
            if kind in which:
                try: results += await asyncio.wait_for(pg.evaluate(PROFILE_TEST, [pid, kind]), 150)
                except Exception as e: print(pid, 'STOPPED at', await pg.evaluate('window.__step'), str(e)[:150]); results += await pg.evaluate('window.__p'); print(await pg.evaluate('HF.radio.terminal.slice(-15).map(l=>l.ts+" "+l.kind+" "+l.label).join("\\n")'))
        if 'lost' in which: results += await pg.evaluate(LOST_TEST)
        if 'store' in which: results += await pg.evaluate(STORE_TEST)
        if 'dsp' in which: results += await asyncio.wait_for(pg.evaluate(DSP_TEST), 200)
        if 'tune' in which: results += await pg.evaluate(TUNE_TEST)
        if 'voice' in which: results += await asyncio.wait_for(pg.evaluate(VOICE_TEST), 120)
        if 'crash' in which: results += await crash_note_test(pg)
        if 'rtty' in which: results += await asyncio.wait_for(pg.evaluate(RTTY_TEST), 120)
        if 'drag' in which: results += await drag_test(pg)
        if 'digit' in which: results += await digit_test(pg)
        if 'click' in which: results += await click_test(pg)
        if 'tips' in which or 'tipshow' in which: results += await tip_test(pg, 'tipshow' in which)
        for r in results: print(r)
        if 'cw' in which:
            cw = await pg.evaluate(CW_TEST)
            for c in cw: print('CW', c)
        print('passed', sum(r.startswith('PASS') for r in results), 'failed', sum(r.startswith('FAIL') for r in results))
        print('\n'.join(errs[:20]) or 'no page errors')
        await b.close()
asyncio.run(main())
