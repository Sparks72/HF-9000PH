/* ==========================================================================
   4.25: the SSB window. Everything for speech in one place: how wide to listen, what to do against noise, and which microphone to talk into.
   ========================================================================== */
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WIDTHS = [1800, 2100, 2400, 2700, 3000];
export function openSsb(win) {
  const A = win.app, S = A.settings, w = win.frame('ssb', 'SSB – LISTEN AND TALK', `
    <h3>Listen</h3>
    <div class="row"><button class="big" data-side="LSB">LSB<br><small>160, 80, 40 m</small></button><button class="big" data-side="USB">USB<br><small>60 m and above 10 MHz</small></button><span class="stat" id="sb_state"></span></div>
    <div class="row"><span class="note" style="min-width:90px">Filter width</span><button class="big" data-w="0">OFF</button>${WIDTHS.map(x => `<button class="big" data-w="${x}">${(x / 1000).toFixed(1)} kHz</button>`).join('')}</div>
    <div class="grid2"><label class="rng"><span>Low cut</span><input type="range" id="sb_lo" min="50" max="1000" step="10"><b id="sb_lo_v"></b></label><label class="rng"><span>High cut</span><input type="range" id="sb_hi" min="1300" max="3600" step="50"><b id="sb_hi_v"></b></label></div>
    <div class="row"><button class="big" data-b="nr">NOISE REDUCTION</button><button class="big" data-b="anf">AUTO NOTCH</button><button class="big" data-b="nb">PULSES (NB)</button><button class="big" id="sb_led">LED NOISE</button><button class="big" id="sb_agc">AGC</button></div>
    <label class="rng"><span>Noise reduction / blanker strength</span><input type="range" id="sb_nr" min="0" max="1" step="0.05"><b id="sb_nr_v"></b></label>
    <p class="note" id="sb_noise"></p>
    <h3>Talk</h3>
    <div class="row"><button class="big" data-mic="radio">MICROPHONE ON THE RADIO</button><button class="big" data-mic="pc">MICROPHONE ON THE PC</button></div>
    <div id="sb_pc"><div class="row"><label class="fld" style="flex:1"><span>Your microphone</span><select id="sb_mic"></select></label></div>
      <div class="row"><span class="note">Level</span><div class="bar" style="flex:1;height:20px"><i id="sb_lvl"></i></div><b id="sb_clip" class="clip">TOO LOUD</b></div>
      <label class="rng"><span>Microphone gain</span><input type="range" id="sb_gain" min="0" max="2" step="0.05"><b id="sb_gain_v"></b></label><div class="row"><span class="stat" id="sb_ready"></span></div></div>
    <p class="note" id="sb_hint"></p>`, 'wide2');
  w.style.width = '790px'; w.style.maxWidth = '96vw';
  const $ = id => w.querySelector('#' + id), filter = p => { S.patch('ssb', p); A.syncKnobs(true); win.ssbShow(); };
  const audio = () => S.get('audio'); let want = audio().txRoute ? 'pc' : 'radio';
  w.querySelectorAll('[data-side]').forEach(b => b.onclick = () => A.press('mode:' + b.dataset.side));
  w.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { const x = +b.dataset.w; if (x) { A.ssbWidth(x); filter({}); } else filter({ on: false }); });
  $('sb_lo').oninput = e => filter({ on: true, lo: Math.min(+e.target.value, S.get('ssb').hi - 300) }); $('sb_hi').oninput = e => filter({ on: true, hi: +e.target.value });
  w.querySelectorAll('[data-b]').forEach(b => b.onclick = () => A.press(b.dataset.b)); $('sb_agc').onclick = () => A.press('agc');
  $('sb_led').onclick = () => { if (A.audio.source !== 'iq') return A.toast('The LED noise filter needs the I/Q BAND (QMX, QMX+): it has to see the whole band. Press I/Q BAND first.', 'info', 6000); filter({ led: !S.get('ssb').led }); };
  $('sb_nr').oninput = e => { const v = +e.target.value; if (A.ctlRoute('nrLevel') === 'radio') A.radio.setControl('nrLevel', v); else { A.knobVals.nrLevel = v; A.audio.setDsp({ nrLevel: v, nbLevel: v }); A.syncKnobs(true); } };
  $('sb_gain').oninput = e => { const g = +e.target.value; S.patch('ssb', { gain: g }); A.txAudio.setMicGain(g); A.syncKnobs(true); };
  const list = async () => {
    const pat = A.radioAudioPattern(), ins = (await A.audio.devices()).inputs.filter(d => !/^(default|communications)$/.test(d.deviceId)), mine = ins.filter(d => d.label && !pat.test(d.label)); if (!$('sb_mic')) return;
    $('sb_mic').innerHTML = (mine.length ? '<option value="">Choose…</option>' : '<option value="">No microphone found</option>') + mine.map(d => `<option value="${esc(d.deviceId)}"${d.deviceId === audio().micId ? ' selected' : ''}>${esc(d.label)}</option>`).join(''); return { ins, mine };
  };
  const connect = async () => { A.txAudio.close(); await A.startMic(); win.ssbShow(); };
  w.querySelectorAll('[data-mic]').forEach(b => b.onclick = async () => {
    want = b.dataset.mic; w.dataset.mic = want;
    if (want === 'radio') { S.patch('audio', { txRoute: false }); A.txAudio.close(); return win.ssbShow(); }
    win.ssbShow(); let l = await list(); if (l && !l.ins.some(d => d.label)) { if (!(await A.allowAudioNames())) return; l = await list(); }
    S.patch('audio', { txRoute: true }); if (l && l.mine.length === 1 && !l.mine.some(d => d.deviceId === audio().micId)) { S.patch('audio', { micId: l.mine[0].deviceId }); await list(); }
    if (audio().micId) await connect(); win.ssbShow();
  });
  $('sb_mic').onchange = async e => { S.patch('audio', { micId: e.target.value, txRoute: true }); if (e.target.value) await connect(); else A.txAudio.close(); win.ssbShow(); };
  w.dataset.mic = want; win.ssbShow = () => show(win); win.ssbShow(); if (want === 'pc') { list(); if (!A.txAudio.ready) connect(); }
  A.rigOut().then(() => win.ssbShow());
}
const put = (e, t) => { if (e && e.textContent !== t) e.textContent = t; }, lit = (e, on) => { if (e) e.classList.toggle('go', !!on); };
/** state of every button; called when something changes and a few times a second */
function show(win) {
  const w = win.root.querySelector('.win[data-n="ssb"]'); if (!w) return; const A = win.app, S = A.settings, f = S.get('ssb'), st = A.radio.state, $ = id => w.querySelector('#' + id), iq = A.audio.source === 'iq', q = /^qmx/.test(A.radio.profileId), qdx = A.radio.profileId === 'qdx', pc = w.dataset.mic === 'pc', live = document.activeElement;
  w.querySelectorAll('[data-side]').forEach(b => lit(b, st.mode === b.dataset.side)); w.querySelectorAll('[data-w]').forEach(b => { const x = +b.dataset.w; lit(b, x ? f.on && f.hi - f.lo === x : !f.on); });
  const set = (id, v, t) => { const e = $(id); if (e !== live && +e.value !== v) e.value = v; put($(id + '_v'), t); }; set('sb_lo', f.lo, f.lo + ' Hz'); set('sb_hi', f.hi, f.hi + ' Hz');
  put($('sb_state'), !/^(LSB|USB)$/.test(st.mode) ? 'Now: ' + st.mode + ' – press LSB or USB' : A.audio.source === 'none' ? 'No sound yet: press LISTEN' : f.on ? `You hear ${f.lo} to ${f.hi} Hz` : 'As wide as the radio sends it');
  w.querySelectorAll('[data-b]').forEach(b => lit(b, A.buttonState(b.dataset.b).on)); lit($('sb_led'), f.led && iq); const agc = A.ctlRoute('agcF') === 'radio' ? st.agc : A.local.agc; lit($('sb_agc'), agc && agc !== 'off'); put($('sb_agc'), 'AGC ' + ({ F: 'FAST', M: 'MEDIUM', S: 'SLOW' }[agc] || 'OFF'));
  const nr = A.knobDef('nrLevel').get(); set('sb_nr', Math.round(nr * 20) / 20, Math.round(nr * 100) + ' %'); set('sb_gain', f.gain, Math.round(f.gain * 50) + ' %');
  const c = A.audio.cleanStat; put($('sb_noise'), f.led && iq ? (c && c.lines ? `LED noise found: ${c.lines} lines, ${Math.round(c.f0)} Hz apart – removed.` : 'LED noise filter: looking for evenly spaced lines. None found at the moment.') : iq ? 'LED noise filter: against lamps, dimmers and power supplies that make evenly spaced lines on the scope.' : 'With a QMX or QMX+ and the I/Q BAND, the pulse blanker works better and the LED noise filter can be used.');
  w.querySelectorAll('[data-mic]').forEach(b => lit(b, b.dataset.mic === w.dataset.mic)); $('sb_pc').style.display = pc ? '' : 'none';
  put($('sb_ready'), A.txAudio.ready ? `Ready: ${A.txAudio.label} → ${A.rigOutName || 'radio'}. ${A.tx.armed ? 'Click PTT and talk.' : 'Press TX ENABLE, then PTT.'}` : !A.radio.connected ? 'Connect the radio first (CONNECT).' : !S.get('audio').micId ? 'Choose your microphone.' : A.rigOutName ? 'The microphone is not connected.' : 'The sound card of the radio was not found. Choose it in SETTINGS, Audio (advanced), "Transceiver USB audio output".');
  put($('sb_hint'), qdx ? 'The QDX cannot transmit speech: it is for digital modes only.' : !pc ? 'Use the microphone and the PTT of the radio as always. Nothing else to set here.' + (q ? ' In the menu of the QMX, SSB, Input must be "Ext. mic" or "Auto".' : '')
    : q ? 'In the menu of the QMX, SSB, Input must be "Auto" or "USB" (firmware 1_03 or newer for "Auto"). Use LSB or USB, not USB-D. Try it on a dummy load first.' : 'Most radios take the sound of the PC only in the data modes: choose USB-D or LSB-D, and in the menu of the radio set the data-mode input to USB (IC-7300: DATA MOD = USB). Try it on a dummy load first and watch the ALC.');
}
/** the level bar, every frame */
export function ssbTick(win) {
  const w = win.root.querySelector('.win[data-n="ssb"]'); if (!w) return; const A = win.app, t = performance.now(); if (t - (win.ssbT || 0) > 250) { win.ssbT = t; show(win); }
  if (w.dataset.mic !== 'pc') return; const p = A.txAudio.level(); win.ssbPk = Math.max(p, (win.ssbPk || 0) * .93); if (p > .97) win.ssbClip = t;
  const i = w.querySelector('#sb_lvl'); i.style.width = Math.max(0, Math.min(1, (20 * Math.log10(win.ssbPk + 1e-6) + 50) / 50)) * 100 + '%'; w.querySelector('#sb_clip').classList.toggle('on', t - (win.ssbClip || -9e9) < 1200);
}
