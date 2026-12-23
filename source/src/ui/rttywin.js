/* ==========================================================================
   RTTY WINDOW – receive text, type-ahead transmit box, macros, call / name,
   speed, shift, Rev, AFC and squelch. Large controls, one click each.
   ========================================================================== */
import { BAUDS, SHIFTS } from '../dsp/rtty.js';

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let CSS_DONE = false;
function css() {
  if (CSS_DONE) return; CSS_DONE = true;
  const s = document.createElement('style'); s.textContent = `
#windows .win.rttywin { width: 940px; top: 3vh; }
.rtty .rtbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.rtty .rtpill { font: 800 20px system-ui; padding: 6px 16px; border-radius: 8px; background: #123a1c; color: #6dff9a; min-width: 70px; text-align: center; }
.rtty .rtpill.tx { background: #5a1010; color: #ffb0a0; }
.rtty select, .rtty input[type=text] { font: 600 17px system-ui; padding: 5px 8px; }
.rtty label.ck { font: 600 16px system-ui; display: flex; gap: 6px; align-items: center; cursor: pointer; }
.rtty .rtrx span { border: 0; padding: 0; margin: 0; background: none; display: inline; }
.rtty .rtrx { height: 300px; overflow-y: auto; background: #050807; border: 1px solid #2a2c31; border-radius: 8px; padding: 10px 12px; font: 500 21px/1.35 Consolas, "Courier New", monospace; color: #9fffc0; white-space: pre-wrap; word-break: break-word; }
.rtty .rtrx .k-tx { color: #ffcf7a; }
.rtty textarea::placeholder { text-transform: none; color: #6a6e76; }
.rtty textarea { width: 100%; box-sizing: border-box; height: 62px; font: 500 21px Consolas, "Courier New", monospace; text-transform: uppercase; background: #0b0d10; color: #ffe0a0; border: 1px solid #3c3f46; border-radius: 8px; padding: 8px; resize: vertical; }
.rtty .rtmac { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; margin: 8px 0; }
.rtty .rtmac button, .rtty .big2 { font: 700 17px system-ui; padding: 10px 6px; border-radius: 8px; cursor: pointer; }
.rtty .txb { font: 800 21px system-ui; padding: 10px 22px; border-radius: 9px; cursor: pointer; background: #1d4a26; color: #c8ffd6; border: 2px solid #3ccf6a; }
.rtty .txb.on { background: #7a1414; color: #fff; border-color: #ff6a5a; }
.rtty .rtmeter { width: 150px; height: 12px; background: #123; border-radius: 6px; overflow: hidden; display: inline-block; vertical-align: middle; }
.rtty .rtmeter div { height: 100%; background: #3cff8a; width: 0; transition: width .2s; }
.rtty .rtheard { font: 700 18px system-ui; color: #ffd27a; cursor: pointer; text-decoration: underline; }
.rtty .note { font-size: 14px; }
/* nothing that changes while receiving or transmitting may change the size of a row */
.rtty .rtbar.fix { flex-wrap: nowrap; } .rtty .rtbar.fix > * { flex: none; white-space: nowrap; }
.rtty .rtpill { box-sizing: border-box; width: 112px; padding: 6px 4px; white-space: nowrap; }
.rtty .rtbar > .rtsig { flex: 1 1 90px; min-width: 90px; display: flex; align-items: center; gap: 8px; } .rtty .rtsig .rtmeter { flex: 1 1 auto; width: auto; min-width: 30px; } .rtty .rtsig b { flex: none; width: 50px; font: 600 15px system-ui; text-align: right; font-variant-numeric: tabular-nums; }
.rtty .rtbar > .rtgrow { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .rtty #rt_tx { width: 190px; padding: 10px 4px; }
@media (max-width: 960px) { .rtty .rtbar.fix { flex-wrap: wrap; } }`;
  document.head.appendChild(s);
}

export function openRttyWindow(A) {
  css();
  const R = A.rtty, c = R.cfg, W = A.win;
  const sel = (id, opts, v) => `<select id="${id}">${opts.map(([k, l]) => `<option value="${k}"${String(k) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const w = W.frame('rtty', 'RTTY  ·  decoders and transmitter from RTTY Station for QMX', `<div class="rtty">
    <div class="rtbar fix"><span class="rtpill" id="rt_state">RX</span>
      ${sel('rt_baud', BAUDS.map(b => [b, b + ' Bd']), c.baud)} ${sel('rt_shift', SHIFTS.map(s => [s, s + ' Hz']), c.shift)}
      <label class="ck"><input type="checkbox" id="rt_rev"${c.rev ? ' checked' : ''}> Rev</label>
      <label class="ck"><input type="checkbox" id="rt_afc"${c.afc !== false ? ' checked' : ''}> AFC</label>
      <label class="ck" title="Only print text when the tones stand this far above the noise">Squelch <input type="range" id="rt_sq" min="0" max="90" step="5" value="${c.squelch}" style="width:110px"></label>
      <span class="rtsig" title="Signal above the noise beside it"><span class="rtmeter"><div id="rt_lvl"></div></span> <b id="rt_snr">–</b></span>
      <button class="big2" id="rt_clear" title="Clear the receive text">Clear</button></div>
    <div class="rtrx" id="rt_rx"></div>
    <div class="rtbar fix" style="margin-top:8px">Call <input type="text" id="rt_call" size="10" value="${esc(R.call || '')}" style="text-transform:uppercase">
      Name <input type="text" id="rt_name" size="8" value="${esc(R.name || '')}"> RST <input type="text" id="rt_rst" size="4" value="${esc(R.rst || '599')}">
      <span class="rtheard rtgrow" id="rt_heard" title="Click to use this call"></span></div>
    <div class="rtmac">${c.macros.slice(0, 8).map((m, i) => `<button data-m="${i}" title="${esc(m.text)}">${esc(m.label)}</button>`).join('')}</div>
    <textarea id="rt_txt" placeholder="Type here – while transmitting, the text is sent as you type. Enter = transmit."></textarea>
    <div class="rtbar fix" style="margin-top:8px"><button class="txb" id="rt_tx">● TRANSMIT</button><button class="big2" id="rt_tune" title="Steady mark tone for 10 seconds (tuner / power check)">TUNE</button>
      <button class="big2" id="rt_ctr" title="Put the decoder back at 1500 Hz">Centre</button>
      <label class="ck"><input type="checkbox" id="rt_arx"${c.autoRx ? ' checked' : ''}> Back to receive when the text is sent</label>
      <span class="rtgrow" id="rt_q" style="font:600 15px system-ui;color:#ffcf7a"></span></div>
    <p class="note">Click a signal on the band scope: it lands at 1500 Hz, where the decoders listen. Transmit needs TX ENABLE; the PTT button and ESC work too. The radio is in ${esc(A.radio.state.mode || 'USB-D')}.</p>
  </div>`, 'rttywin');
  const $ = id => w.querySelector('#' + id), rx = $('rt_rx');
  const fields = () => ({ call: $('rt_call').value.trim().toUpperCase(), name: $('rt_name').value.trim().toUpperCase(), rst: $('rt_rst').value.trim() || '599' });
  const render = () => { rx.innerHTML = R.text.map(t => `<span class="k-${t.k}">${esc(t.s)}</span>`).join(''); rx.scrollTop = rx.scrollHeight; };
  const onText = e => { if (!document.body.contains(w)) { R.removeEventListener('text', onText); return; } if (e.detail.clear) return render(); const d = e.detail, last = rx.lastElementChild; if (last && last.className === 'k-' + d.kind && last.textContent.length < 1500) (last.firstChild && last.firstChild.appendData ? last.firstChild.appendData(d.s) : (last.textContent += d.s)); else { const s = document.createElement('span'); s.className = 'k-' + d.kind; s.textContent = d.s; rx.appendChild(s); } if (rx.childNodes.length > 24) render(); rx.scrollTop = rx.scrollHeight; };
  // the page is only touched when something changed (dictation extensions such as Dragon react to every change)
  const put = (id, k, val) => { const e = $(id); if (e && e['_' + k] !== val) { e['_' + k] = val; if (k === 'w') e.style.width = val; else if (k === 'c') e.classList.toggle(val[0], val[1]); else e.textContent = val; } };
  const upd = () => {
    if (!document.body.contains(w)) { R.removeEventListener('change', upd); clearInterval(t); return; }
    const on = R.tx.on || R.tx.tune;
    put('rt_state', 't', R.tx.tune ? 'TUNE' : R.tx.on ? (R.tx.ending ? 'TX → RX' : 'TX') : R.active ? 'RX' : 'OFF'); put('rt_state', 'c', ['tx', on]);
    put('rt_tx', 't', R.tx.on ? '■ RECEIVE' : '● TRANSMIT'); put('rt_tx', 'c', ['on', R.tx.on]); put('rt_tune', 'c', ['on', R.tx.tune]);
    put('rt_q', 't', R.queue.length ? R.queue.length + ' characters waiting' : '');
    put('rt_lvl', 'w', Math.round(Math.max(0, Math.min(100, R.snr * 4)) / 5) * 5 + '%'); put('rt_snr', 't', R.active && R.level > 1e-5 ? Math.max(0, Math.round(R.snr)) + ' dB' : '–');
    put('rt_heard', 't', R.heard && R.heard !== fields().call ? 'heard: ' + R.heard : '');
  };
  R.addEventListener('text', onText); R.addEventListener('change', upd); const t = setInterval(upd, 500);
  render(); upd();
  $('rt_baud').onchange = () => R.setCfg({ baud: +$('rt_baud').value });
  $('rt_shift').onchange = () => R.setCfg({ shift: +$('rt_shift').value });
  $('rt_rev').onchange = () => R.setCfg({ rev: $('rt_rev').checked });
  $('rt_afc').onchange = () => R.setCfg({ afc: $('rt_afc').checked });
  $('rt_sq').oninput = () => R.setCfg({ squelch: +$('rt_sq').value });
  $('rt_arx').onchange = () => R.setCfg({ autoRx: $('rt_arx').checked });
  $('rt_clear').onclick = () => R.clear();
  $('rt_ctr').onclick = () => R.recentre();
  $('rt_heard').onclick = () => { if (R.heard) { $('rt_call').value = R.heard; R.call = R.heard; upd(); } };
  for (const id of ['rt_call', 'rt_name', 'rt_rst']) $(id).oninput = () => { const f = fields(); R.call = f.call; R.name = f.name; R.rst = f.rst; };
  w.querySelectorAll('.rtmac button').forEach(b => b.onclick = () => R.sendMacro(+b.dataset.m, fields()));
  const ta = $('rt_txt');
  // typed text goes to the transmit queue; Enter starts the over (or adds a line break while transmitting)
  ta.addEventListener('keydown', e => {
    e.stopPropagation();   // typing here must not tune the radio or press panel keys
    if (e.key === 'Enter') { e.preventDefault(); const s = ta.value; ta.value = ''; if (R.tx.on) R.send(s + '\n', false); else R.send(s + ' '); }
    else if (e.key === 'Escape') { R.abort(); }
  });
  ta.addEventListener('input', () => { if (R.tx.on && ta.value) { R.send(ta.value, false); ta.value = ''; } });
  $('rt_tx').onclick = () => { if (R.tx.on) R.requestRx(); else { const s = ta.value; ta.value = ''; R.send(s ? s + ' ' : ''); } };
  $('rt_tune').onclick = () => R.toggleTune();
  return w;
}
