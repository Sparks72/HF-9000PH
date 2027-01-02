/* ==========================================================================
   ASK AI (4.16): "what is that?" for the signal on the dial.  One key beside
   the dial, the answer opens on the left over the meter; dial, display and
   STOP stay free.  Only there when the local server has found an API key.
   It listens and answers. It cannot tune, switch or transmit anything.
   ========================================================================== */
import MEASURE from 'text:measure.js';
import { AI_LIST } from '../voice/commands.js';
const MIN = 4, MAX = 15, KHZ = f => (f / 1000).toFixed(2) + ' kHz';
const SYSTEM = `You help a radio amateur at a short-wave receiver to find out what he is hearing. You get a clip of the sound, a picture of its waterfall, the frequency, the mode and MEASURED FACTS from a signal analyser.
The measured facts are right. Your own impression of the sound may be wrong. Never name a kind of signal that contradicts a measured fact, and do not claim to hear or see something that the facts exclude.
What fits what: speech rhythm: voice in SSB, AM or FM. One tone switched on and off: Morse. Two tones one at a time, about 170 Hz apart: amateur RTTY; 450 or 850 Hz apart: commercial or military teletype. About 50 Hz wide with several tones very close together: FT8, near 1840, 3573, 7074, 10136, 14074, 18100, 21074, 24915, 28074 kHz; about 90 Hz wide: FT4. About 30 to 60 Hz wide, one tone with its phase keyed: PSK31. About 6 Hz wide on a WSPR frequency: WSPR. Eight tones one at a time, 250 Hz apart from 750 to 2500 Hz, 8 ms each: ALE. An even block about 2 to 3 kHz wide without tones: a military or Pactor data modem, or digital speech. A tone sweeping between about 1500 and 2300 Hz, line by line: weather fax or SSTV. Regular pulses 5 to 100 times a second over the whole width: over-the-horizon radar or an electric fence. One steady carrier: a broadcast carrier, a beacon or a tuning transmitter. Several steady lines AT THE SAME TIME with equal spacing, or buzzing at 50, 100 or 120 a second: local interference from electronics such as switching power supplies, screens, USB devices or solar inverters.
If the facts say that nothing stands out, say that there is only noise. If nothing fits, say "I don't know" and say what was measured. Never invent or complete callsigns, names or words; mark what is unsure with [?].
Answer in plain English in at most three short sentences, without lists or markdown, because it is read aloud. Say first what it most likely is, then the reason, then how sure you are: fairly sure, a guess, or don't know.`;
const SAID = 'What is being said or sent in this clip? Write it down as heard, in its own language, and add the English meaning if it is another language. If it is not speech, or too weak to understand, say exactly that and do not guess.';
const WHAT = 'What is this signal?';

const CHOOSE = `You are the voice control of an amateur radio program. The operator said something that the program did not understand. Choose what he wants from the LIST and answer with JSON only, no other text:
{"do": ["phrase", ...], "say": "..."}
"do": one to five phrases, exactly as in the LIST, in the order to carry them out; replace <...> by a number in digits and leave out the remarks in brackets. Use the fewest that do what he wants. If nothing in the list fits, leave it empty.
"say": empty if the phrases say it all. If he asks something about the radio, answer from the STATE in one short sentence, or say in one short sentence what cannot be done. It is read aloud.
What he said comes from speech recognition and often has wrong words that only sound alike (for example "be a photo bee" for "VFO B", "forty meet us" for "40 metres"); think of what an operator would say. If you cannot tell, or it sounds like talk between other people, use {"do": [], "say": ""}.
You cannot transmit, key the transmitter, tune the antenna or switch VOX. If he asks for that, say: Please say Radio, transmit, or use the button.
Filters: FT8, data and FreeDV (RADE) need "filter wide", voice "filter normal", CW "filter narrow". When you change to another kind of signal and the filter in the STATE does not suit it, add the filter phrase.
Usual frequencies in kHz: FT8 1840 3573 7074 10136 14074 18100 21074 24915 28074; CW is in the lower part of each band; lower sideband below 10 MHz and upper sideband above it for voice.

LIST:
${AI_LIST.map(q => q[0]).join('\n')}`;

export class AskAI {
  constructor(app, panel) {
    this.app = app; this.panel = panel; this.state = 'off'; this.since = performance.now(); this.key = null; this.run = 0;
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) fetch('/ai/status').then(r => r.ok ? r.json() : null).then(s => { if (s && s.ai) this.enable(s); }).catch(() => { });
  }
  enable(s) {
    if (this.box) return; this.key = s.key; const p = this.panel, el = document.createElement('div'); this.state = 'idle';
    const col = p.$('vkeys'); p.B('vkeys', 'askai', 'ASK AI', 'gold'); col.style.height = '291px'; p.buttons.talk.el.after(p.buttons.askai.el); col.classList.add('eight');
    el.id = 'askBox'; el.hidden = true; el.innerHTML = '<div class="rrow" id="askHd"><b id="askTitle"></b></div><div id="askText"></div><div id="askFacts"></div><div class="rrow" id="askKeys"></div>'; p.rig.querySelector('aside').append(el); this.box = el;
    p.B('askHd', 'askclose', '✕'); p.B('askKeys', 'asksay', 'WHAT IS SAID?'); p.B('askKeys', 'askquiet', 'QUIET');
    this.last = ''; setInterval(() => this.watch(), 100);
  }
  /** what is heard now belongs to the dial only since it last moved, the mode last changed, the sound came on or the transmitter went off */
  watch() {
    const A = this.app, k = A.radio.freq + A.radio.state.mode + A.audio.source + A.tx.phase; if (k !== this.last) { this.last = k; this.since = performance.now(); }
    if (this.state !== 'listen') return; const have = (performance.now() - this.since) / 1000 - .4;
    if (A.tx.phase !== 'rx' || A.audio.source === 'none') return this.show('Stopped: there is no received sound at the moment.', 'idle');
    if (have >= MIN) this.go(Math.min(MAX, have)); else this.put('askText', 'Listening … ' + Math.max(1, Math.ceil(MIN - have)) + '\nPlease leave the dial still for a moment.');
  }
  /** VOICE: what was heard, the list of commands and the state of the radio → { do: [phrases of the list], say } */
  async command(heard) {
    const A = this.app, r = A.radio, st = r.state, s = A.settings, pc = v => v == null ? 'unknown' : Math.round(v * 100), on = v => v ? 'on' : 'off', k = id => { const d = A.knobDef(id); return A.knobVals[id] ?? (d && d.get()); }, sub = A.subInfo();
    const state = [`Radio: ${r.profile.name}, ${r.connected ? 'connected' : 'NOT connected'}`, `VFO ${st.vfo} in use, A ${KHZ(st.freqA)}, B ${KHZ(st.freqB)}, mode ${A.rade && A.rade.active ? 'FreeDV (RADE)' : st.mode}, step ${s.get('step')} Hz, dial ${st.lock || A.local.lock ? 'LOCKED' : 'free'}, split ${on(st.split)}, RIT ${on(st.rit)}`,
      `Sound: ${A.audio.source === 'none' ? 'NOT switched on (press LISTEN)' : 'running, from ' + (A.micIn ? 'a microphone, not from the radio' : A.audio.deviceLabel)}, mute ${on(A.local.mute)}, volume ${pc(k('af'))}, squelch ${pc(k('sql'))} (0 is open), RF gain ${pc(k('rf'))}`,
      `Filter ${s.get('audio').bp ? Math.round(s.get('audio').bpWidth) + ' Hz' : 'wide'}, dual receiver ${on(sub && sub.dual)}, scope zoom ${s.get('spectrum').zoom || 1}, key speed ${Math.round(k('cwSpeed') || 0)}, CW pitch ${Math.round(k('cwPitch') || 0)}`,
      st.sDb != null ? `S-meter ${st.sDb <= 0 ? 'S' + Math.max(0, Math.round((st.sDb + 54) / 6)) : 'S9 +' + Math.round(st.sDb) + ' dB'}` : '', `Open window: ${A.win.stack.length ? A.win.stack[A.win.stack.length - 1].dataset.n || 'yes' : 'none'}`].filter(Boolean).join('\n');
    try {
      const q = await fetch('/ai/ask', { method: 'POST', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ system: CHOOSE, text: 'STATE:\n' + state + '\n\nHE SAID (the recogniser\'s guesses, best first):\n' + heard.slice(0, 4).map(h => '- ' + h.slice(0, 200)).join('\n') }) }), a = await q.json(); if (a.error) return a;
      const m = a.text.match(/\{[\s\S]*\}/); if (!m) return { do: [], say: '' }; return JSON.parse(m[0]);
    } catch (e) { return { error: e.name === 'TimeoutError' ? 'The AI took too long. Please say it again.' : e instanceof SyntaxError ? 'The answer of the AI could not be read. Please say it again.' : 'The local server does not answer. Is the black window still open?' }; }
  }
  lamp(id) { return { on: id === 'askai' && (this.state === 'listen' || this.state === 'wait'), enabled: id !== 'asksay' || (this.state === 'idle' && !!this.clip) }; }
  put(id, t) { const e = this.panel.$(id); if (e.textContent !== t) e.textContent = t; }
  show(t, state) { this.box.hidden = false; this.put('askText', t); if (state) this.state = state; }
  press(id) {
    if (!this.box) return; const A = this.app;
    if (id === 'askclose') { this.run++; this.state = 'idle'; this.box.hidden = true; return this.quiet(); }
    if (id === 'askquiet') return this.quiet();
    if (id === 'asksay') { if (this.clip && this.state === 'idle') this.send(SAID, this.clip); return; }
    if (this.state === 'wait') return; this.quiet(); this.put('askFacts', ''); this.put('askTitle', 'ASK AI');
    if (A.audio.source === 'none') return this.show('There is no sound from the radio yet. Press LISTEN first.', 'idle');
    if (A.tx.phase !== 'rx') return this.show('The radio is transmitting. Ask again on receive.', 'idle');
    this.clip = null; this.show('Listening …', 'listen'); this.watch();
  }
  quiet() { try { speechSynthesis.cancel(); } catch (e) { } }
  async go(secs) {
    const A = this.app, run = ++this.run, st = A.radio.state, f = A.radio.freq; this.state = 'wait'; this.put('askTitle', KHZ(f) + '  ' + st.mode); this.put('askText', 'Measuring …');
    try {
      const { d, fs } = await A.audio.clip(secs), low = await this.rate(d, fs, 8000), wave = await this.rate(d, fs, 16000), m = await this.measure(low); if (run !== this.run) return;
      const sp = A.spectrum, view = A.tft.view, band = sp.source === 'iq' && view ? { png: A.tft.wf.toDataURL('image/png').split(',')[1], text: `Second picture: the waterfall of the band from ${KHZ(view.fLo)} (left) to ${KHZ(view.fHi)} (right), newest line at the top; the dial is at ${KHZ(f)}.` } : null;
      const cw = A.win.cwStat && A.win.cwStat.conf > .5 && A.win.cwText ? A.win.cwText.trim().slice(-60) : '', rtty = A.rtty.active;
      const about = [`Frequency on the dial: ${KHZ(f)}${/CW/.test(st.mode) ? '' : ' (the sound frequencies count from there)'}. Mode of the receiver: ${st.mode}. Time: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Radio: ${A.radio.profile.name}.`,
        'MEASURED FACTS:\n' + m.text, cw ? 'The program\'s own Morse decoder reads with good confidence: "' + cw + '".' : '', rtty ? 'The RTTY decoder is switched on.' : '',
        'First picture: the waterfall of the sound, 0 Hz (left) to 4000 Hz (right), time from top to bottom.', band ? band.text : ''].filter(Boolean).join('\n');
      this.clip = { about, audio: b64(wav(wave, 16000)), images: [picture(low), ...(band ? [band.png] : [])], facts: m.text }; this.put('askFacts', 'MEASURED\n' + m.text); await this.send(WHAT, this.clip);
    } catch (e) { if (run === this.run) this.show('That did not work: ' + (e && e.message || e), 'idle'); }
  }
  async send(question, c) {
    const run = ++this.run; this.state = 'wait'; this.put('askText', 'Asking the AI …'); this.quiet(); let a;
    try { const r = await fetch('/ai/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ system: SYSTEM, text: c.about + '\n\nQUESTION: ' + question, audio: c.audio, images: c.images }) }); a = await r.json(); }
    catch (e) { a = { error: 'The local server does not answer. Is the black window still open?' }; }
    if (run !== this.run) return; this.show(a.error || a.text, 'idle'); if (!a.error) this.app.voice.say(a.text.replace(/\[\?\]/g, ' unsure '), false, true);
  }
  async rate(d, fs, to) { const n = Math.round(d.length * to / fs), o = new OfflineAudioContext(1, n, to), b = o.createBuffer(1, d.length, fs), s = o.createBufferSource(); b.copyToChannel(d, 0); s.buffer = b; s.connect(o.destination); s.start(); return (await o.startRendering()).getChannelData(0); }
  /** measured beside the main program, so the dial and the scope do not stop for it */
  measure(x) {
    return new Promise((ok, bad) => {
      const w = new Worker('data:text/javascript;charset=utf-8,' + encodeURIComponent(MEASURE + '\nonmessage = e => { const r = measure(e.data); postMessage({ text: facts(r) }); };')), t = setTimeout(() => { w.terminate(); bad(new Error('the measurement took too long')); }, 15000);
      w.onmessage = e => { clearTimeout(t); w.terminate(); ok(e.data); }; w.onerror = e => { clearTimeout(t); w.terminate(); bad(new Error('the measurement failed (' + e.message + ')')); }; w.postMessage(x);
    });
  }
}
/* ---------- the clip as a WAV file and as a picture ---------- */
function wav(x, fs) {
  let p = 1e-6; for (const v of x) p = Math.max(p, Math.abs(v)); const g = Math.min(200, .8 / p) * 32767, n = x.length, b = new DataView(new ArrayBuffer(44 + n * 2)), t = (o, s) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); };
  t(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); t(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, fs, true); b.setUint32(28, fs * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); t(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, x[i] * g, true); return new Uint8Array(b.buffer);
}
function b64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); }
function picture(x) {
  const c = document.createElement('canvas'), N = 512, H = 300, W = 1000; c.width = W; c.height = H + 24; const g = c.getContext('2d'), rows = [], all = [], cs = new Float32Array(N), sn = new Float32Array(N); for (let i = 0; i < N; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); }
  for (let r = 0; r < H; r++) {
    const re = new Float32Array(N), im = new Float32Array(N), o = Math.floor(r / H * Math.max(0, x.length - N)); for (let i = 0; i < N; i++) re[i] = (x[o + i] || 0) * (.5 - .5 * cs[i]);
    for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
    for (let l = 2; l <= N; l <<= 1) for (let i = 0, h = l >> 1, st = N / l; i < N; i += l) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, wr = cs[k * st], wi = -sn[k * st], p = re[b] * wr - im[b] * wi, q = re[b] * wi + im[b] * wr; re[b] = re[a] - p; im[b] = im[a] - q; re[a] += p; im[a] += q; }
    const d = new Float32Array(N / 2); for (let k = 0; k < N / 2; k++) { d[k] = 10 * Math.log10(re[k] ** 2 + im[k] ** 2 + 1e-14); all.push(d[k]); } rows.push(d);
  }
  all.sort((a, b) => a - b); const lo = all[Math.floor(all.length * .4)], hi = Math.max(lo + 20, all[Math.floor(all.length * .998)]), im = g.createImageData(W, H);
  for (let r = 0; r < H; r++) for (let q = 0; q < W; q++) { const v = Math.max(0, Math.min(1, (rows[r][Math.floor(q / W * N / 2)] - lo) / (hi - lo))), i = 4 * (r * W + q); im.data[i] = 255 * Math.max(0, 2 * v - .7); im.data[i + 1] = 357 * v * v; im.data[i + 2] = 38 + 408 * v * (1 - v) + 255 * v * v; im.data[i + 3] = 255; }
  g.fillRect(0, 0, W, c.height); g.putImageData(im, 0, 0); g.fillStyle = '#fff'; g.font = '15px Arial'; for (let f = 500; f < 4000; f += 500) { g.fillRect(f / 4000 * W, H, 1, 5); g.fillText(f + ' Hz', f / 4000 * W - 22, H + 19); }
  return c.toDataURL('image/png').split(',')[1];
}
