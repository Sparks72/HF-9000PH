/* ==========================================================================
   Windows – settings (12 tabs), CW operating panel, memory channels, logbook,
   frequency keypad, digital modes and dialogs. Plain HTML styled like the
   transceiver's own menu screens; large controls for easy operation.
   ========================================================================== */
import { PROFILES, PROFILE_ORDER, DEFAULT_TEMPLATES } from '../radio/profiles.js';
import { BANDS, bandOf, STEPS, DIGI_PRESETS, MODES } from '../radio/common.js';
import { THEMES, PALETTES } from './tft.js';
import { METER_FNS } from './meter.js';
import { MEMORY_COUNT, LOG_FIELDS, backupAll, restoreAll, download } from '../store.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtMHz = hz => hz ? (hz / 1e6).toFixed(6) : '';
const sel = (id, opts, val) => `<select id="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const chk = (id, label, on) => `<label class="chk"><input type="checkbox" id="${id}"${on ? ' checked' : ''}> ${label}</label>`;
const rng = (id, label, min, max, step, val, unit = '') => `<label class="rng"><span>${label}</span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><b id="${id}_v">${val}${unit}</b></label>`;
// A box is a plain button showing its value until it is clicked; only then does it become a text box, and it goes back when you leave it.
// So a settings page has one text box at most: dictation extensions (Dragon) do heavy work for every text box on a page.
const fld = (id, label, val, type = 'text', extra = '') => `<label class="fld"><span>${label}</span><input id="${id}" type="button" data-tx="${type}" value="${esc(val)}" ${extra}></label>`;
let waking = false;
const wake = (el, all) => {   // Chrome only starts editing properly when the box takes the focus after it has become a text box
  if (el.type !== 'button' || !el.isConnected) return;
  waking = true; el.blur(); el.type = el.dataset.tx; el.focus(); waking = false;
  if (all || el.type !== 'text') el.select(); else el.setSelectionRange(el.value.length, el.value.length);
};
const sleep = el => { if (el.type === 'button') return; const v = el.value; el.type = 'button'; el.value = v; };   // set again: an emptied box would otherwise show its old text
const TABS = [['connect', 'Connect radio'], ['sound', 'Sound'], ['radio', 'Radio & operator'], ['cat', 'CAT (advanced)'], ['audio', 'Audio (advanced)'], ['display', 'Display'], ['spectrum', 'Spectrum & waterfall'], ['cwset', 'CW'], ['digital', 'Digital modes'], ['rade', 'FreeDV'], ['rtty', 'RTTY'], ['ptc', 'Winlink · PTC'], ['transmit', 'Transmit protection'], ['keys', 'Keyboard'], ['bandplan', 'Band plan'], ['diag', 'Diagnostics'], ['backup', 'Backup & restore']];

import { PactorUI, parseGateways } from './pactor.js';
import { VERSION } from '../version.js';
import { RTTY_MACROS, BAUDS as RTTY_BAUDS, SHIFTS as RTTY_SHIFTS } from '../dsp/rtty.js';
import { openRttyWindow } from './rttywin.js';
import { openSsb, ssbTick } from './ssbwin.js';
const BUILD = (() => { try { return document.querySelector('meta[name=hf9000ph-version]').dataset.build || ''; } catch { return ''; } })();
import { shareableSettings } from '../store.js';
export class Windows {
  static z = 30;
  constructor(app) {
    this.app = app; this.root = document.getElementById('windows'); this.stack = []; this.cwText = ''; this.cwStat = null; this.termDirty = true;
    app.radio.addEventListener('log', () => { this.termDirty = true; });
    const box = e => !waking && e.target.dataset && e.target.dataset.tx ? e.target : null; let down = false;
    addEventListener('pointerdown', () => { down = true; }, true); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, () => { down = false; }, true);
    this.root.addEventListener('click', e => { const b = box(e); if (b) wake(b); });
    this.root.addEventListener('focusin', e => { const b = box(e); if (b && !down) setTimeout(() => { if (document.activeElement === b) wake(b, true); }); });   // reached with the Tab key
    this.root.addEventListener('focusout', e => { const b = box(e); if (b && document.hasFocus()) sleep(b); });
    this.pactor = new PactorUI(this, app);
    // operator-edited band plan edges
    const bp = app.settings.get('bandPlan'); if (bp) for (const b of BANDS) if (bp[b.id]) { b.lo = bp[b.id].lo; b.hi = bp[b.id].hi; }
  }
  isOpen(n) { return n === 'cw' && !!this.pop && !this.pop.closed || !!this.root.querySelector(`.win[data-n="${n}"]`); }
  closeTop() { const w = this.stack.pop(); if (w) w.remove(); }
  close(n) { if (n === 'cw' && this.pop) { const o = this.pop; this.pop = null; o.close(); } const w = this.root.querySelector(`.win[data-n="${n}"]`); if (w) { w.remove(); this.stack = this.stack.filter(x => x !== w); } }
  frame(n, title, body, wide = '') {
    this.close(n);
    const w = document.createElement('div'); w.className = 'win ' + wide; w.dataset.n = n;
    w.innerHTML = `<div class="wh"><span>${title}</span><button class="x" title="Close">✕</button></div><div class="wb">${body}</div>`;
    this.root.appendChild(w); this.stack.push(w); w.style.zIndex = ++Windows.z;
    w.querySelector('.x').onclick = () => this.close(n);
    const h = w.querySelector('.wh'); let d = null;
    h.onpointerdown = e => { if (e.target.closest('button')) return; d = { x: e.clientX - w.offsetLeft, y: e.clientY - w.offsetTop }; h.setPointerCapture(e.pointerId); };
    h.onpointermove = e => { if (d) { w.style.left = e.clientX - d.x + 'px'; w.style.top = Math.max(0, e.clientY - d.y) + 'px'; w.style.transform = 'none'; } };
    h.onpointerup = () => d = null;
    // bring to front with z-index only: moving the element in the page during a press would cancel the click
    w.addEventListener('pointerdown', () => { w.style.zIndex = ++Windows.z; });
    return w;
  }
  open(n, tab) {
    const t0 = performance.now(); try { return this.openInner(n, tab); } finally { const ms = performance.now() - t0; window.__hfBusy = (window.__hfBusy || 0) + ms; window.__hfStep && window.__hfStep('window ' + n + ' – opened in ' + Math.round(ms) + ' ms'); }
  }
  openInner(n, tab) {
    const f = { settings: () => this.settings(tab), cw: () => this.cw(), ssb: () => openSsb(this), memories: () => this.memories(), log: () => this.logbook(), keypad: () => this.keypad(), digi: () => this.digi(), pactor: () => this.pactor.open(tab) }[n];
    if (f) f();
  }
  $(id) { return document.getElementById(id) || (this.pop && !this.pop.closed ? this.pop.document.getElementById(id) : null); }
  /* 4.23: the CW panel in a window of its own, for a second monitor. The panel itself moves there with everything in it, and comes back when that window is closed. */
  popOut(w) {
    const A = this.app, o = window.open('', 'hf9000ph_cw', 'popup,width=900,height=760'); if (!o) return A.toast('Chrome did not open the window. Click the sign at the right end of the address line, allow pop-up windows for this page, and press the button again.', 'warn', 12000);
    const d = o.document, b = w.querySelector('.pop'); d.title = 'CW – HF-9000PH'; d.documentElement.className = document.documentElement.className; d.body.className = document.body.className; for (const [k, v] of Object.entries(document.documentElement.dataset)) d.documentElement.dataset[k] = v; for (const [k, v] of Object.entries(document.body.dataset)) d.body.dataset[k] = v; d.documentElement.style.cssText = document.documentElement.style.cssText;
    for (const s of document.querySelectorAll('style')) d.head.append(d.importNode(s, true)); for (const f of document.fonts) try { d.fonts.add(f); } catch (e) { }
    const css = d.createElement('style'); css.textContent = 'html, body { margin: 0; height: 100%; overflow: hidden; background: #111820; } #windows .win.cwwin { position: static; transform: none; width: 100%; max-width: none; min-width: 0; height: 100vh; max-height: none; border: 0; border-radius: 0; box-sizing: border-box; } #windows .wh { cursor: default; } #windows .wb { flex: 1; display: flex; flex-direction: column; min-height: 0; } #windows .cwtext { flex: 1 1 200px; height: auto; min-height: 120px; }'; d.head.append(css);
    const box = d.createElement('div'); box.id = 'windows'; d.body.replaceChildren(box); this.stack = this.stack.filter(x => x !== w); box.append(d.adoptNode(w)); this.pop = o; b.textContent = 'BACK TO THE CONSOLE'; const t = this.$('cw_text'); t.scrollTop = t.scrollHeight;
    o.addEventListener('keydown', e => { if (e.key === 'Escape') { if (A.ardop && A.ardop.link.state !== 'free') A.ardop.abort(); if (A.tx.phase !== 'rx') A.tx.emergency(); } else if (/^F[1-8]$/.test(e.key)) { e.preventDefault(); this.cwMemory(+e.key.slice(1) - 1); } });   // STOP with ESC works here too
    o.addEventListener('pagehide', () => { if (this.pop !== o) return; this.pop = null; this.root.append(document.adoptNode(w)); this.stack.push(w); b.textContent = 'OWN WINDOW'; w.style.zIndex = ++Windows.z; const t = this.$('cw_text'); t.scrollTop = t.scrollHeight; });
    addEventListener('pagehide', () => { if (this.pop === o) { this.pop = null; o.close(); } }, { once: true });
  }
  on(id, ev, fn) { const e = this.$(id); if (e) e.addEventListener(ev, fn); }

  /* ======================= SETTINGS ======================= */
  settings(tab = 'connect') {
    const w = this.frame('settings', 'SETTINGS   ·   HF-9000PH version ' + VERSION + (BUILD ? '  ·  built ' + BUILD : ''), `<div class="tabs">${TABS.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div class="tb" id="setBody"></div>`, 'big');
    w.querySelectorAll('.tabs button').forEach(b => b.onclick = () => this.showTab(b.dataset.t));
    this.tab(tab);
  }
  /** Switch tabs from code (e.g. a button that leads to another tab) and keep the tab row in step. */
  showTab(t) { const w = this.$('setBody') && this.$('setBody').closest('.win'); if (w) w.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === t)); this.tab(t); }
  tab(t) {
    const t0 = performance.now(); try { return this.tabInner(t); } finally { const ms = performance.now() - t0; window.__hfBusy = (window.__hfBusy || 0) + ms; window.__hfStep && window.__hfStep('SETTINGS tab ' + t + ' – drawn in ' + Math.round(ms) + ' ms, ' + (this.$('setBody') ? this.$('setBody').querySelectorAll('input:not([type=checkbox]):not([type=range]), textarea').length : 0) + ' text boxes'); }
  }
  tabInner(t) {
    const A = this.app, s = A.settings, r = A.radio, p = r.profile, rc = r.cfg, body = this.$('setBody'); this.curTab = t;
    if (t === 'connect' || t === 'sound') { clearInterval(this.cdTimer); return this.renderConnect(body, t); }
    const op = s.get('operator');
    const H = {
      radio: () => `<h3>Radio model</h3><div class="row">${sel('s_prof', PROFILE_ORDER.map(k => [k, PROFILES[k].name]), r.profileId)}</div><p class="note">${esc(p.notes)}</p>
        <h3>Bands fitted to this radio</h3><div class="row wrap">${BANDS.map(b => chk('s_band_' + b.id, b.label, (rc.bands || p.caps.bands).includes(b.id))).join('')}</div>
        ${p.civ ? `<h3>CI-V</h3><div class="row">${fld('s_civ', 'Radio address (hex)', rc.civAddr || p.civ.addr)}${fld('s_ctrl', 'Controller address (hex)', rc.ctrlAddr || 'E0')}</div>` : ''}
        ${p.kw && p.kw.smToDb && r.profileId.startsWith('q') ? `<h3>S-meter calibration</h3><div class="row">${fld('s_s9', 'SM reading that equals S9 (dB)', rc.s9Ref ?? 73, 'number')}</div>` : ''}
        ${r.profileId === 'yaesu' ? `<h3>Yaesu dialect</h3><div class="row">${sel('s_ydig', [[9, '9-digit frequency (FTDX10, FT-710, FTDX101)'], [8, '8-digit frequency (FT-991, FT-950, FT-2000)']], rc.freqDigits || 9)}</div>` : ''}
        <h3>Operator</h3><div class="grid2">${fld('s_call', 'Callsign', op.call)}${fld('s_call2', 'Secondary callsign', op.call2)}${fld('s_name', 'Operator', op.name)}${fld('s_country', 'Country', op.country)}${fld('s_itu', 'ITU region', op.itu, 'number')}${fld('s_loc', 'Locator', op.locator)}${fld('s_qth', 'QTH', op.qth)}</div>
        <div class="row"><button class="big" id="s_save_radio">Save</button></div>`,
      cat: () => {
        const ser = Object.assign({}, p.serial, rc.serial || {});
        return `<h3>Serial port – ${esc(p.name)}</h3>
        <div class="row"><button class="big ${r.connected ? '' : 'go'}" id="c_conn">${r.connected ? 'Reconnect' : 'Choose port and connect'}</button><button class="big" id="c_rel" ${r.connected ? '' : 'disabled'}>Release CAT port</button><span class="stat">${esc(r.status)}</span></div>
        <p class="note">Web Serial needs Chrome or Edge. The port is opened with DTR and RTS set to the levels below <b>immediately</b>, so nothing is keyed by accident. "Release CAT port" closes it so WSJT-X, JTDX, JS8Call, fldigi or HRD can use it – only one program can own a serial port at a time.</p>
        <div class="grid3">${sel('c_baud', [4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800].map(b => [b, b + ' baud']), ser.baudRate)}${sel('c_bits', [[8, '8 data bits'], [7, '7 data bits']], ser.dataBits)}${sel('c_stop', [[1, '1 stop bit'], [2, '2 stop bits']], ser.stopBits)}
          ${sel('c_par', [['none', 'No parity'], ['even', 'Even parity'], ['odd', 'Odd parity']], ser.parity)}${sel('c_flow', [['none', 'No flow control'], ['hardware', 'RTS/CTS flow control']], ser.flowControl)}
          ${sel('c_dtr', [[0, 'DTR OFF'], [1, 'DTR ON']], ser.dtr ? 1 : 0)}${sel('c_rts', [[0, 'RTS OFF'], [1, 'RTS ON']], ser.rts ? 1 : 0)}</div>
        <div class="grid3">${fld('c_poll', 'Polling interval (ms)', rc.poll || 200, 'number', 'min=50 max=5000')}${fld('c_to', 'Command timeout (ms)', rc.timeout || 600, 'number', 'min=100 max=5000')}${chk('c_auto', 'Reconnect automatically when the radio reappears', rc.autoReconnect)}</div>
        ${chk('c_log', 'Log CAT traffic in the diagnostic terminal', r.terminalOn !== false)}
        ${r.profileId === 'custom' ? `<h3>Command templates (JSON)</h3><textarea id="c_tpl" rows="9">${esc(JSON.stringify(rc.templates || DEFAULT_TEMPLATES, null, 1))}</textarea>` : ''}
        <div class="row"><button class="big" id="c_save">Save CAT settings</button></div>`;
      },
      audio: () => `<div class="row"><button class="big go huge" id="a_simple">Simple set-up: radio sound card and PC loudspeakers</button></div>
        <div id="a_allowbox"></div>
        <h3>Receive audio</h3><div class="grid2"><label class="fld"><span>Transceiver USB audio input</span><select id="a_in"><option value="__none">None</option></select></label><label class="fld"><span>Loudspeakers or headphones</span><select id="a_out"><option value="">System default</option></select></label></div>
        <div class="row"><button class="big go" id="a_use">Use these devices</button></div>
        <h3>I/Q mode – wide waterfall</h3><div class="row">${chk('a_iq', 'I/Q mode (QMX / QMX+): the radio sends 48 kHz of the band; the waterfall shows all of it and the computer plays the station on the dial. Click a signal to tune to it.', s.get('audio').iq)}${fld('a_iqo', 'I/Q fine correction (Hz, normally 0)', s.get('audio').iqOffset || 0, 'number')}</div>
        <h3>DUAL RX – the second receiver (I/Q mode)</h3><div class="row">${sel('a_dto', [['split', 'Main VFO left ear, second VFO right ear'], ['mix', 'Both VFOs in both ears'], ['b', 'Only the second VFO']], s.get('audio').dualTo || 'split')}</div><div class="grid2">${rng('a_dvol', 'Volume of the second receiver', 0, 150, 5, Math.round((s.get('audio').dualVol ?? .9) * 100), ' %')}</div>
        <p class="note">Browser echo cancellation, noise suppression and automatic gain control are switched off for radio audio. Received audio is never sent to the radio's USB output.</p>
        <h3>Transmit audio (SSB / data over USB)</h3><div class="grid2"><label class="fld"><span>Microphone</span><select id="a_mic"><option value="">None</option></select></label><label class="fld"><span>Transceiver USB audio output</span><select id="a_txo"><option value="">None</option></select></label></div>
        <div class="row">${chk('a_txr', 'Route the microphone to the radio only while transmission is confirmed', s.get('audio').txRoute)}</div>
        <h3>Levels</h3><div class="lvls"><div>IN <div class="bar"><i id="a_lin"></i></div><b id="a_clip" class="clip">CLIP</b></div><div>OUT <div class="bar"><i id="a_lout"></i></div><b id="a_oclip" class="clip">CLIP</b></div></div>
        <h3>Local audio processing (in this computer, not in the radio)</h3>
        <div class="grid2">${rng('a_gain', 'Input gain', 0, 4, .05, s.get('audio').gain, '×')}${rng('a_hp', 'High-pass', 20, 800, 10, s.get('audio').hp, ' Hz')}${rng('a_lp', 'Low-pass', 1000, 8000, 50, s.get('audio').lp, ' Hz')}${rng('a_bpc', 'Band-pass centre', 300, 3000, 10, s.get('audio').bpCenter, ' Hz')}${rng('a_bpw', 'Band-pass width', 50, 3000, 10, s.get('audio').bpWidth, ' Hz')}${rng('a_nh', 'Notch', 200, 3500, 10, s.get('audio').notchHz, ' Hz')}</div>
        <div class="row">${chk('a_bp', 'Band-pass filter (not in LSB and USB: there the SSB window has a better one)', s.get('audio').bp)}${chk('a_cwf', 'Narrow CW filter (at the CW pitch)', s.get('audio').cwFilter)}${chk('a_n', 'Notch filter', s.get('audio').notchOn)}</div>
        <h3>Graphic equaliser</h3><div class="eq">${['120 Hz', '400 Hz', '1 kHz', '2.2 kHz', '3.5 kHz'].map((l, i) => `<label><input type="range" orient="vertical" id="a_eq${i}" min="-12" max="12" step="1" value="${s.get('audio').eq[i]}"><span>${l}</span></label>`).join('')}</div>
        <h3>Recording</h3><div class="row"><button class="big" id="a_rec">${A.audio.recording ? '■ Stop and save WAV' : '● Record to WAV'}</button><button class="big" id="a_rep">⟲ Replay the last 30 seconds</button></div>`,
      display: () => `<h3>Display theme</h3><div class="row">${sel('d_theme', Object.entries(THEMES).map(([k, v]) => [k, v.name]), s.get('theme'))}</div>
        <h3>Frequency digits</h3><div class="row">${sel('d_digits', [['font', 'Normal (smooth figures)'], ['seg', 'Seven-segment LCD'], ['dot', 'Dot matrix']], s.get('digitStyle') || 'font')}</div>
        <h3>Graphics quality</h3><div class="row">${sel('d_gfx', [['auto', 'Automatic – lowers itself if the knobs would turn unevenly'], ['high', 'High'], ['medium', 'Medium (faster)'], ['low', 'Low (fastest, for older computers)']], s.get('gfx') || 'auto')}</div>
        <h3>Brightness</h3><div class="grid2">${[['tft', 'Main TFT display'], ['digits', 'Frequency digits'], ['meter', 'Analogue meter'], ['buttons', 'Button illumination'], ['leds', 'Status LEDs'], ['waterfall', 'Waterfall display']].map(([k, l]) => rng('d_b_' + k, l, .1, 1.5, .05, s.get('bright')[k])).join('')}</div>
        <h3>Meter</h3><div class="grid3">${sel('d_ms', [['analogue', 'Analogue moving-coil meter'], ['digital', 'High-resolution display (dB, dBm, peak, last 20 s)']], s.get('meterStyle'))}${sel('d_mf', METER_FNS.map(f => [f.id, f.label]), s.get('meterFn'))}</div>
        <div class="grid2">${rng('d_atk', 'Needle attack', .05, 1, .05, s.get('meterAttack'))}${rng('d_dec', 'Needle decay', .05, 1, .05, s.get('meterDecay'))}</div>
        <h3>Tuning</h3><div class="grid3">${sel('d_step', STEPS.map(v => [v, v >= 1000 ? v / 1000 + ' kHz' : v + ' Hz']), s.get('step'))}</div><div class="grid2">${rng('d_acc', 'Speed-up when the dial is spun fast (0 = off)', 0, 1.5, .05, s.get('accel'))}</div>
        <h3>Last two frequency digits (10 Hz and 1 Hz)</h3><div class="row">${sel('d_low', [['normal', 'Normal'], ['dim', 'Dimmed'], ['hide', 'Hidden']], s.get('lowDigits') || 'normal')}</div>
        <h3>Help tips</h3><div class="row">${chk('d_tips', 'Show help tips when the pointer rests on a knob or button', s.get('helpTips') !== false)}</div>
        <h3>Sound effects</h3><div class="row">${chk('d_sfx', 'Sound effects', s.get('sfx').on)}${chk('d_enc', 'Encoder clicks', s.get('encoderClicks'))}</div><div class="grid2">${rng('d_sv', 'Effects volume', 0, 1, .05, s.get('sfx').vol)}</div>`,
      spectrum: () => { const sp = s.get('spectrum'); return `<h3>Source: ${esc(A.spectrum.sourceLabel)}</h3>
        ${r.profile.caps.scope ? `<div class="row">${chk('p_nat', 'Use the radio\'s own scope data (IC-7300 27 00) – experimental, not yet checked on a real IC-7300', A.spectrum.nativeOn)}</div>` : ''}
        <div class="grid3">${sel('p_fft', [1024, 2048, 4096, 8192, 16384, 32768].map(n => [n, 'FFT ' + n]), sp.fft)}${sel('p_win', [['blackman', 'Blackman-Harris window'], ['hann', 'Hann window']], sp.window)}${sel('p_pal', [['classic', 'Traditional blue–yellow–red'], ['rainbow', 'Rainbow'], ['ice', 'Ice blue'], ['phosphor', 'Green phosphor'], ['mono', 'Monochrome'], ['contrast', 'High contrast']], sp.palette)}</div>
        <div class="grid2">${rng('p_avg', 'Averaging', 0, .95, .05, sp.avg)}${rng('p_spd', 'Waterfall speed', .1, 2, .05, sp.speed)}${rng('p_fpos', 'Noise floor height (automatic level)', 0, 60, 5, Math.round((sp.floorPos ?? .2) * 100), ' %')}${rng('p_rng', 'Range – fewer dB shows the noise in more detail', 30, 140, 1, sp.range, ' dB')}${rng('p_ref', 'Reference level (when the automatic level is off)', -80, 20, 1, sp.ref, ' dB')}${rng('p_h', 'Spectrum height vs waterfall', .15, .85, .01, sp.specHeight)}${rng('p_zoom', 'Zoom', 1, 32, .25, sp.zoom || 1, '×')}</div>
        <div class="row">${chk('p_auto', 'Automatic level: keep the noise floor at the height above', sp.autoScope !== false)}</div>
        <div class="row">${chk('p_hc', 'I/Q mode: hide the QMX\'s centre hump (its own oscillator, 12 kHz below the dial – not a signal)', sp.hideCentre !== false)}</div><div class="row">${chk('p_ctr', 'I/Q mode: keep the tuned frequency in the centre: the band moves past it. Off: the band stands still and the yellow triangle moves; zoom in once or twice for plenty of room. (The QMX sends the band from 36 kHz below to 12 kHz above the dial, so at full width the right-hand edge stays dark – zoom in once with the mouse wheel to fill it.)', !!sp.centreDial)}</div>
        <div class="row">${chk('p_peak', 'Peak hold', sp.peakHold)}<button class="big" id="p_frz">${A.spectrum.frozen ? 'Resume' : 'Freeze'}</button><button class="big" id="p_reset">Reset zoom and pan</button></div>
        <p class="note">Mouse wheel over the spectrum zooms, Shift + wheel pans, Ctrl + wheel raises or lowers the noise floor. Click a signal to tune to it (CW: to the carrier; USB-D/DATA: signal placed at ${s.get('digiOffset') ?? 1500} Hz audio; SSB: clicked point becomes the carrier). With audio from a receiver the spectrum covers only the receiver's audio passband.</p>`; },
      cwset: () => { const c = s.get('cw'); return `<div class="grid2">${rng('w_wpm', 'Speed', 5, 60, 1, c.wpm, ' WPM')}${rng('w_pitch', 'Sidetone / pitch', 300, 1000, 10, c.pitch, ' Hz')}${rng('w_bw', 'CW filter bandwidth', 50, 1000, 10, c.bw, ' Hz')}${rng('w_sv', 'Sidetone volume', 5, 100, 5, c.sideVol ?? 40, ' %')}</div>
        <div class="row">${chk('w_side', 'Sidetone from the PC while I send (in I/Q mode)', c.side)}</div>
        <div class="row">${chk('w_auto', 'Automatic speed detection', c.auto)}</div><h3>CW memories</h3>${c.mem.map((m, i) => fld('w_m' + i, 'F' + (i + 1), m)).join('')}<div class="row"><button class="big" id="w_save">Save</button></div>`; },
      ptc: () => { const c = Object.assign({ baud: '57600', start: '', close: '', password: '', gateways: '' }, s.get('ptc') || {}), gw = parseGateways(c.gateways).length;
        const ac = Object.assign({ bw: 2000, drive: 70 }, s.get('ardop') || {});
        return `<h3>Winlink</h3><div class="row"><label>Winlink password <input type="password" id="pc_pw" value="${esc(c.password)}" autocomplete="off"></label><button class="big" id="pc_openwl">Open the Winlink window</button></div>
        <p class="note">Leave the password empty only for your very first connection: Winlink then creates your account and sends your password to your inbox. It is kept only in this browser. Your callsign and locator come from <b>Radio &amp; operator</b>.</p>
        <h3>ARDOP – with the connected radio over USB</h3><div class="grid2">${rng('ar_drive', 'Transmit drive', 10, 100, 5, ac.drive, ' %')}</div>
        <p class="note">Set the drive so that the radio shows little or no ALC. The bandwidth follows the chosen gateway. ARDOP uses upper sideband; speech processor and compression off.</p>
        <h3>SCS PTC (Pactor)</h3><p class="note">The SCS PTC on its own USB / COM port, in WA8DED host mode. The program gives Pactor host-mode channel 31 (PTCH 31) and puts your own setting back when the PTC is released; the link state comes from the PTC's own replies. Connect it in the Winlink window, tab <b>Pactor terminal</b>.</p>
        <div class="row"><label>PTC port speed <select id="pc_baud">${['9600', '19200', '38400', '57600', '115200'].map(b => `<option ${b === String(c.baud) ? 'selected' : ''}>${b}</option>`).join('')}</select></label></div>
        <div class="row"><label>Radio control <select id="pc_trx"><option value="">The radio has its own cable to the PC</option><option value="ptc" ${c.trx === 'ptc' ? 'selected' : ''}>Through the modem's control socket</option></select></label></div>
        <div class="row"><label>Speed to the radio <select id="pc_trxb"><option value="">as stored in the modem</option>${['1200', '4800', '9600', '19200', '38400', '57600', '115200'].map(b => `<option ${b === String(c.trxBaud) ? 'selected' : ''}>${b}</option>`).join('')}</select></label><label>Level <select id="pc_trxl"><option value="V">RS-232 (V24)</option><option value="T" ${c.trxLevel === 'T' ? 'selected' : ''}>TTL</option></select></label></div>
        <p class="note">Through the modem: choose the radio under CONNECT and press <b>CONNECT THROUGH THE MODEM</b> there, or choose it here and connect the PTC – the radio follows by itself. Speed and level are sent to the modem only if you choose a speed here. <i>New and not yet tried with a real modem.</i></p>
        <div class="row"><label><input type="checkbox" id="pc_trace" ${c.trace ? 'checked' : ''}> Show in the log what the program and the modem say to each other</label></div>
        <div class="row two"><label class="col">PTCStart – PTC commands sent after host mode is entered, one per line<textarea id="pc_start" rows="5" spellcheck="false" class="mono">${esc(c.start)}</textarea></label>
          <label class="col">PTCClose – PTC commands sent before leaving host mode<textarea id="pc_close" rows="5" spellcheck="false" class="mono">${esc(c.close)}</textarea></label></div>
        <label class="col">Winlink Pactor gateways – one per line: callsign, <b>dial</b> frequency (MHz or kHz), a note (${gw} understood)<textarea id="pc_gw" rows="6" spellcheck="false" class="mono" placeholder="DL0XYZ 14.1080 Hamburg">${esc(c.gateways)}</textarea></label>
        <p class="note">Winlink's channel list gives the <b>centre</b> frequency of a Pactor gateway; the dial is 1.5 kHz lower (USB). Check mail tunes the radio there over CAT and connects.</p>`; },
      rtty: () => { const R = A.rtty, c = R.cfg;
        return `<p class="note">RTTY runs in the PC, with the decoders, squelch and transmitter of RTTY Station for QMX. Press <b>START RTTY</b> below, or <b>RTTY</b> among the mode buttons: the radio goes to USB-D / DATA and the RTTY window opens. Click a signal on the band scope – it lands at 1500 Hz, where the decoders listen. Choose another mode to leave RTTY.</p>
        <h3>Status</h3><div class="row"><button class="big huge ${R.active ? '' : 'go'}" id="rt_go">${R.active ? 'LEAVE RTTY' : 'START RTTY'}</button>${R.active ? '<button class="big huge" id="rt_win">OPEN RTTY WINDOW</button>' : ''}<span class="stat">${R.active ? 'Listening at ' + R.centre + ' Hz' : 'Not running'}</span></div>
        <h3>Receive</h3><div class="grid3">${sel('rs_baud', RTTY_BAUDS.map(b => [b, b + ' baud']), c.baud)}${sel('rs_shift', RTTY_SHIFTS.map(x => [x, x + ' Hz shift']), c.shift)}${sel('rs_conf', [1, 2, 3, 4, 5].map(n => [n, 'Print after ' + n + ' good character' + (n > 1 ? 's' : '')]), c.confirmN)}</div>
        <div class="row">${chk('rs_rev', 'Rev (mark and space swapped)', c.rev)}${chk('rs_afc', 'AFC (follow a signal that drifts)', c.afc !== false)}</div>
        <div class="grid2">${rng('rs_sq', 'Squelch (0 = print everything)', 0, 90, 5, c.squelch)}</div>
        <h3>Transmit</h3><div class="grid3">${sel('rs_stop', [[1, '1 stop bit'], [1.5, '1.5 stop bits'], [2, '2 stop bits']], c.stopBits)}</div>
        <div class="row">${chk('rs_usos', 'Unshift on space (USOS)', c.usos !== false)}${chk('rs_did', 'Send diddles while waiting for text', c.diddle !== false)}${chk('rs_arx', 'Back to receive when the text has gone', c.autoRx)}</div>
        <div class="grid2">${rng('rs_drive', 'Drive to the radio', -24, 0, 1, c.drive ?? -6, ' dB')}</div>
        <h3>Macros</h3><p class="note">{MYCALL} {MYNAME} {MYQTH} {MYLOC} come from Radio &amp; operator; {CALL} {NAME} {RST} from the RTTY window; {SERIAL} = 001.</p>
        <div class="grid3">${sel('rm_pick', c.macros.slice(0, 8).map((m, i) => [i, 'Button ' + (i + 1) + ': ' + m.label]), 0)}</div>
        <div class="grid2" style="grid-template-columns:200px 1fr">${fld('rm_l', 'Button name', c.macros[0].label)}${fld('rm_t', 'Text it sends', c.macros[0].text)}</div>
        <div class="row"><button class="big go" id="rm_save">Save this macro</button><button class="big" id="rm_def">Back to the standard macros</button></div>`; },
      rade: () => { const R = A.rade, rc = R.cfg;
        const cs = (s.get('operator') || {}).call || '', low = R.v === 1;
        return `<p class="note">FreeDV is digital voice. Press <b>START FREEDV</b> below, or <b>FREEDV</b> among the mode buttons: the HF-9000PH sets the sideband, listens, and plays decoded speech on your PC loudspeakers. <b>PTT</b> starts an over through the normal transmit protection (TX ENABLE first); PTT again ends it. In this mode the band buttons go to the usual FreeDV frequencies.</p>
        <h3>Version</h3><div class="row"><button class="big huge ${R.v === 2 ? 'go' : ''}" id="rd_v2" aria-pressed="${R.v === 2}">${R.v === 2 ? '✓ ' : ''}V2 · FreeDV 3.0</button><button class="big huge ${low ? 'go' : ''}" id="rd_v1" aria-pressed="${low}">${low ? '✓ ' : ''}V1 · FreeDV 2.x</button></div>
        <p class="note">The two versions cannot hear each other. <b>V2</b> is what FreeDV has used since December 2026: upper sideband on every band, and only half as wide. <b>V1</b> is for stations that still have FreeDV 2.x: lower sideband below 10 MHz, except on 60 m. When you change the version on one of these bands, the dial moves by 3 kHz, so that the signal stays at the same place.</p>
        <h3>Status</h3><div class="row"><button class="big huge ${R.active ? '' : 'go'}" id="rd_go">${R.active ? 'LEAVE FREEDV' : 'START FREEDV'}</button><span class="stat" id="rd_stat">${R.loaded ? 'Running (started in ' + R.loadMs + ' ms)' : R.error ? 'Failed: ' + esc(R.error) : 'Not running. It loads when you start it and is unloaded again when you leave it.'}</span></div>
        <h3>Receive</h3><div class="row">${chk('rd_hear', 'Hear the band when nothing is decoded', rc.hearBand)}</div>
        <div class="row">${rng('rd_boost', 'Speech boost', 0, 12, 1, rc.boost, ' dB')}</div>
        <p class="note">V2 must be tuned to within 30 Hz. If a station is a little beside that, the display says <b>TUNE UP</b> or <b>TUNE DOWN</b>. A click on the middle of a signal on the band scope is usually exact.</p>
        <h3>Transmit</h3>${R.active ? `<div class="row rd-txrow"><button class="big huge" id="rd_txen"></button><button class="big huge" id="rd_ptt"></button><span class="stat" id="rd_txstat"></span></div>` : ''}
        <div class="row">${rng('rd_drive', 'Drive to the radio', -24, 0, 1, rc.drive, ' dB')}</div>
        <div class="row">${chk('rd_call', 'Send my callsign with the speech (V2)' + (cs ? ': ' + esc(cs) : ' – enter it under Radio & operator first'), rc.call)}</div>
        <div class="row">${chk('rd_bpf', 'Transmit filter (keeps the signal narrow)', rc.bpf)}</div>
        <p class="note">Start with the drive low and raise it while watching the radio's power. The ALC should hardly move. The average power is about half of the peak power all the time you transmit: mind the PA. Microphone and the radio's USB audio output are under <b>Audio (advanced)</b>; if they are left on automatic, the first microphone that is not a radio and the output named like the radio are used.</p>
        <p class="note">Compatible with FreeDV (freedv.org), not made by the FreeDV project. The signal is its RADE, built from its free rade_c 2.0.0.</p>
        <div class="row"><button class="big" id="rd_lic">Licences (RADE, Opus)</button></div><pre id="rd_lictext" class="lic" hidden></pre>`; },
      digital: () => `<p class="note">Presets for FT8, FT4, WSPR, JS8, RTTY and PSK31 are in the <b>DIGI</b> window. This application does not encode or decode those modes – use WSJT-X, JTDX, JS8Call or fldigi alongside it.</p>
        <div class="grid2">${fld('g_off', 'Click-to-tune audio offset for USB-D / DATA (Hz)', s.get('digiOffset') ?? 1500, 'number')}</div>
        <h3>Working with other software</h3><p class="note">A serial port can only be opened by one program at a time. Either release the CAT port here and let WSJT-X control the radio, or let this console keep CAT and set WSJT-X's rig to "None" with VOX or its own PTT method. The radio's USB audio can be shared between programs.</p>
        <div class="row"><button class="big" id="g_rel" ${r.connected ? '' : 'disabled'}>Release CAT port</button></div><div class="row"><button class="big" id="g_save">Save</button></div>`,
      transmit: () => `<p class="note">The console always starts RECEIVE ONLY. Transmission needs TX ENABLE plus confirmation, a connected radio that answers CAT, and a frequency inside an enabled amateur band. It is never started by connecting, reconnecting, recalling a memory or changing profile.</p>
        <div class="grid2">${fld('t_to', 'Transmit timeout (seconds)', s.get('txTimeout'), 'number', 'min=10 max=1800')}${fld('t_max', 'Maximum RF power (W, blank = radio maximum)', s.get('maxPower') ?? '', 'number')}${fld('t_swr', 'High-SWR warning above', s.get('swrLimit'), 'number', 'step=0.1')}</div>
        <div class="row">${chk('t_cut', 'Return to receive on high SWR (genuine telemetry only)', s.get('swrCut'))}${chk('t_rto', "Also arm the radio's own CAT transmit timeout where it has one (QMX / QDX)", s.get('useRadioTimeout'))}</div>
        <div class="row">${chk('t_inh', 'TX INHIBIT (block all transmission)', A.tx.inhibit)}${sel('t_ptt', [['toggle', 'PTT: click on / click off'], ['hold', 'PTT: hold to transmit']], s.get('pttMode') || 'toggle')}${chk('t_space', 'Space bar works as PTT', s.get('spaceIsPtt'))}</div>
        <p class="note warn">A browser cannot guarantee to end a transmission after a USB disconnection, crash or computer failure. Keep the radio's own timeout (time-out timer) switched on.</p><div class="row"><button class="big" id="t_save">Save</button></div>`,
      keys: () => `<table class="keys">${[['↑ / →', 'Tune up one step (Shift: ten steps)'], ['↓ / ←', 'Tune down one step (Shift: ten steps)'], ['Page Up / Down', 'Tune 100 steps'], ['S', 'Next tuning step'], ['V', 'Voice control on / off (say "Radio" and a command)'], ['Ctrl + Enter', 'Frequency keypad'], ['Ctrl + L', 'Logbook'], ['F1 … F8', 'CW memories (CW window open)'], ['Esc', 'Emergency receive while transmitting; close window'], ['F11', 'Full screen'], ['Space', 'PTT (if enabled under Transmit protection)'], ['Mouse wheel on a digit', 'Change that digit'], ['Double-click the frequency', 'Keypad'], ['Mouse wheel on the spectrum', 'Zoom (Shift: pan)'], ['Right-click the meter', 'Analogue / digital meter']].map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('')}</table>`,
      bandplan: () => `<p class="note">IARU Region 1 by default. Edit the edges for your licence; only bands ticked for transmit can be used.</p><table class="bp"><tr><th>Band</th><th>Lower edge (Hz)</th><th>Upper edge (Hz)</th><th>Transmit</th></tr>${BANDS.map(b => `<tr><td>${b.label}</td><td><input id="b_lo_${b.id}" type="button" data-tx="number" value="${b.lo}"></td><td><input id="b_hi_${b.id}" type="button" data-tx="number" value="${b.hi}"></td><td><input type="checkbox" id="b_tx_${b.id}" ${!s.get('txBands') || s.get('txBands').includes(b.id) ? 'checked' : ''}></td></tr>`).join('')}</table><div class="row"><button class="big" id="b_save">Save band plan</button></div>`,
      diag: () => `<div class="row"><span class="stat">${esc(r.profile.name)} · ${esc(r.status)} · sent ${r.queue.sent} · missed replies ${r.queue.misses}</span><button class="big go" id="g_rep" title="Version, browser, radio, sound, recent errors and the CAT log in one file – without your Winlink password">Save problem report</button> <button id="g_clear">Clear</button><button id="g_dl">Save log</button></div>
        <div class="term" id="term"></div><div class="row">${sel('g_kind', [['ascii', 'ASCII'], ['hex', 'Hex bytes']], 'ascii')}<input id="g_cmd" placeholder="Raw command (experts only – can change radio settings)" style="flex:1"><button id="g_send" ${r.connected ? '' : 'disabled'}>Send</button></div>`,
      backup: () => `<div class="row"><button class="big" id="k_b">Save complete backup (settings, memories, logbook)</button></div><div class="row"><label class="big file">Restore a backup…<input type="file" id="k_r" accept=".json"></label></div><p class="note">Everything is stored in this browser (localStorage and IndexedDB). Keep a backup before clearing browser data.</p>`,
    };
    body.innerHTML = H[t]();
    this.wireTab(t);
  }
  wireTab(t) {
    const A = this.app, s = A.settings, r = A.radio, rc = r.cfg, v = id => this.$(id) && this.$(id).value, c = id => this.$(id) && this.$(id).checked;
    const live = (id, fn, unit = '') => this.on(id, 'input', () => { this.$(id + '_v').textContent = this.$(id).value + unit; fn(+this.$(id).value); });
    if (t === 'radio') {
      this.on('s_prof', 'change', () => { if (r.connected) r.disconnect(); r.selectProfile(v('s_prof')); A.toast('Radio profile: ' + r.profile.name, 'info'); this.tab('radio'); });
      this.on('s_save_radio', 'click', () => {
        rc.bands = BANDS.filter(b => c('s_band_' + b.id)).map(b => b.id);
        if (this.$('s_civ')) { rc.civAddr = v('s_civ').replace(/[^0-9a-f]/gi, '').slice(-2).toUpperCase(); rc.ctrlAddr = v('s_ctrl').replace(/[^0-9a-f]/gi, '').slice(-2).toUpperCase(); }
        if (this.$('s_s9')) rc.s9Ref = +v('s_s9');
        if (this.$('s_ydig')) { rc.freqDigits = +v('s_ydig'); r.profile.y.freqDigits = rc.freqDigits; }
        s.set('operator', { call: v('s_call').toUpperCase(), call2: v('s_call2').toUpperCase(), name: v('s_name'), country: v('s_country'), itu: +v('s_itu'), locator: v('s_loc').toUpperCase(), qth: v('s_qth') });
        s.save(); A.toast('Saved', 'info', 1200);
      });
    }
    if (t === 'cat') {
      const save = () => { rc.serial = { baudRate: +v('c_baud'), dataBits: +v('c_bits'), stopBits: +v('c_stop'), parity: v('c_par'), flowControl: v('c_flow'), dtr: v('c_dtr') === '1', rts: v('c_rts') === '1' }; rc.poll = +v('c_poll'); rc.timeout = +v('c_to'); rc.autoReconnect = c('c_auto'); r.terminalOn = c('c_log');
        if (this.$('c_tpl')) try { rc.templates = JSON.parse(v('c_tpl')); } catch (e) { A.toast('Template JSON is not valid: ' + e.message, 'warn'); return false; } s.save(); return true; };
      this.on('c_save', 'click', () => save() && A.toast('Saved', 'info', 1200));
      this.on('c_conn', 'click', async () => { if (!save()) return; await A.connectRadio(true); this.tab('cat'); });
      this.on('c_rel', 'click', async () => { await r.disconnect(); this.tab('cat'); });
    }
    if (t === 'audio') {
      const a = s.get('audio');
      A.audio.devices().then(({ inputs, outputs }) => {
        const fill = (id, list, val) => { const e = this.$(id); if (!e) return; for (const d of list) { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('Device ' + d.deviceId.slice(0, 6)); if (d.deviceId === val) o.selected = true; e.appendChild(o); } };
        fill('a_in', inputs, a.inId); fill('a_out', outputs, a.outId); fill('a_mic', inputs, a.micId); fill('a_txo', outputs, a.txOutId);
        if (A.audio.source === 'none' && this.$('a_in')) this.$('a_in').value = '__none';
        if (!inputs.some(d => d.label) && this.$('a_allowbox')) { this.$('a_allowbox').innerHTML = '<div class="row"><button class="big huge" id="a_allow">Allow access to sound cards</button><span class="note">The lists only say "Device" until Chrome is allowed to read the sound-card names. Press this and click Allow.</span></div>'; this.on('a_allow', 'click', async () => { await A.allowAudioNames(); this.tab('audio'); }); }
      });
      this.on('a_simple', 'click', () => this.showTab('sound'));
      this.on('a_iq', 'change', async () => { await A.setIqMode(c('a_iq')); this.tab('audio'); });
      this.on('a_use', 'click', async () => {
        const inId = v('a_in'), iq = c('a_iq'); s.patch('audio', { inId: inId === '__none' ? '' : inId, outId: v('a_out'), iq, iqOffset: +v('a_iqo'), micId: v('a_mic'), txOutId: v('a_txo'), txRoute: c('a_txr') }); A.radio.setIq(iq);
        try {
          await A.audio.start();
          if (inId === '__none') A.audio.useNone(); else { const got = await A.chooseInput(inId, iq); A.toast('Audio input: ' + (got.sampleRate || '') + ' Hz, echo cancellation ' + (got.echoCancellation ? 'ON (browser refused to switch it off)' : 'off'), 'info'); }
          await A.audio.setOutput(v('a_out')); A.txAudio && A.txAudio.configure();
        } catch (e) { A.toast('Audio device: ' + e.message, 'warn'); }
      });
      const ap = (k, val) => { s.patch('audio', { [k]: val }); A.audio.applyFilters(); };
      live('a_gain', x => ap('gain', x), '×'); live('a_hp', x => ap('hp', x), ' Hz'); live('a_lp', x => ap('lp', x), ' Hz'); live('a_bpc', x => ap('bpCenter', x), ' Hz'); live('a_bpw', x => ap('bpWidth', x), ' Hz'); live('a_nh', x => ap('notchHz', x), ' Hz');
      this.on('a_bp', 'change', () => ap('bp', c('a_bp'))); this.on('a_cwf', 'change', () => ap('cwFilter', c('a_cwf'))); this.on('a_n', 'change', () => { ap('notchOn', c('a_n')); A.local.notch = c('a_n'); });
      this.on('a_dto', 'change', () => s.patch('audio', { dualTo: v('a_dto') })); live('a_dvol', x => s.patch('audio', { dualVol: x / 100 }), ' %');
      this.on('a_txr', 'change', () => s.patch('audio', { txRoute: c('a_txr') }));
      for (let i = 0; i < 5; i++) this.on('a_eq' + i, 'input', () => { const eq = s.get('audio').eq.slice(); eq[i] = +v('a_eq' + i); ap('eq', eq); });
      this.on('a_rec', 'click', () => { A.audio.record(!A.audio.recording); this.tab('audio'); });
      this.on('a_rep', 'click', () => A.audio.replay());
    }
    if (t === 'display') {
      this.on('d_theme', 'change', () => s.set('theme', v('d_theme')));
      this.on('d_digits', 'change', () => s.set('digitStyle', v('d_digits')));
      this.on('d_gfx', 'change', () => { s.set('gfx', v('d_gfx')); if (v('d_gfx') === 'auto') A.panel.setQuality(0); });
      for (const k of ['tft', 'digits', 'meter', 'buttons', 'leds', 'waterfall']) live('d_b_' + k, x => s.patch('bright', { [k]: x }));
      this.on('d_ms', 'change', () => s.set('meterStyle', v('d_ms'))); this.on('d_mf', 'change', () => s.set('meterFn', v('d_mf')));
      live('d_atk', x => s.set('meterAttack', x)); live('d_dec', x => s.set('meterDecay', x)); live('d_acc', x => s.set('accel', x)); live('d_sv', x => s.patch('sfx', { vol: x }));
      this.on('d_step', 'change', () => s.set('step', +v('d_step'))); this.on('d_sfx', 'change', () => s.patch('sfx', { on: c('d_sfx') })); this.on('d_enc', 'change', () => s.set('encoderClicks', c('d_enc'))); this.on('d_low', 'change', () => s.set('lowDigits', v('d_low'))); this.on('d_tips', 'change', () => { s.set('helpTips', c('d_tips')); if (!c('d_tips')) A.hideTip(); });
    }
    if (t === 'spectrum') {
      const sp = (k, x) => { s.patch('spectrum', { [k]: x }); A.spectrum.applyConfig(); };
      this.on('p_fft', 'change', () => sp('fft', +v('p_fft'))); this.on('p_win', 'change', () => sp('window', v('p_win'))); this.on('p_pal', 'change', () => sp('palette', v('p_pal')));
      live('p_avg', x => sp('avg', x)); live('p_spd', x => sp('speed', x)); live('p_ref', x => sp('ref', x), ' dB'); live('p_fpos', x => sp('floorPos', x / 100), ' %'); this.on('p_auto', 'change', () => sp('autoScope', c('p_auto'))); live('p_rng', x => sp('range', x), ' dB'); live('p_h', x => sp('specHeight', x)); live('p_zoom', x => sp('zoom', x), '×');
      this.on('p_peak', 'change', () => sp('peakHold', c('p_peak'))); this.on('p_hc', 'change', () => { sp('hideCentre', c('p_hc')); A.spectrum.dirty = true; }); this.on('p_ctr', 'change', () => { sp('centreDial', c('p_ctr')); sp('pan', 0); A.spectrum.dirty = true; }); this.on('p_frz', 'click', () => { A.spectrum.freeze(!A.spectrum.frozen); this.tab('spectrum'); }); this.on('p_reset', 'click', () => { sp('zoom', 1); sp('pan', 0); this.tab('spectrum'); });
      this.on('p_nat', 'change', () => { A.spectrum.nativeOn = c('p_nat'); if (r.connected && r.driver.scopeOn) r.send(r.driver.scopeOn(A.spectrum.nativeOn)); });
    }
    if (t === 'cwset') {
      const cw = x => { s.patch('cw', x); A.audio.cwConfig(x); A.audio.applyFilters(); };
      live('w_wpm', x => cw({ wpm: x, wpmFixed: x }), ' WPM'); live('w_pitch', x => { cw({ pitch: x }); A.audio.setSide(); }, ' Hz'); live('w_bw', x => cw({ bw: x }), ' Hz'); live('w_sv', x => { cw({ sideVol: x }); A.audio.setSide(); }, ' %'); this.on('w_side', 'change', () => { cw({ side: c('w_side') }); A.audio.setSide(); }); this.on('w_auto', 'change', () => cw({ auto: c('w_auto') }));
      this.on('w_save', 'click', () => { s.patch('cw', { mem: [0, 1, 2, 3, 4, 5, 6, 7].map(i => v('w_m' + i).toUpperCase()) }); A.toast('CW memories saved', 'info', 1200); });
    }
    if (t === 'ptc') {
      this.on('pc_openwl', 'click', () => this.open('pactor', 'mail'));
      live('ar_drive', x => { s.set('ardop', Object.assign({ bw: 2000 }, s.get('ardop') || {}, { drive: x })); const st = this.pactor.ar; if (st && st.running) st.t.cmd('DRIVELEVEL ' + x); }, ' %');
      const put = () => s.set('ptc', Object.assign({}, s.get('ptc') || {}, { baud: this.$('pc_baud').value, password: this.$('pc_pw').value, start: this.$('pc_start').value, close: this.$('pc_close').value, gateways: this.$('pc_gw').value, trx: this.$('pc_trx').value, trxBaud: this.$('pc_trxb').value, trxLevel: this.$('pc_trxl').value, trace: this.$('pc_trace').checked }));
      for (const id of ['pc_baud', 'pc_pw', 'pc_start', 'pc_close', 'pc_gw', 'pc_trx', 'pc_trxb', 'pc_trxl', 'pc_trace']) this.on(id, 'change', put);
    }
    if (t === 'rtty') {
      this.on('rt_go', 'click', async () => {
        const b = this.$('rt_go'); b.disabled = true;
        if (A.rtty.active) { await A.rtty.exit(); this.close('rtty'); A.toast('RTTY off – the radio stays in ' + A.radio.state.mode + '.', 'info', 3000); }
        else { A.sfx.play('button'); await A.rttyMode(true); }
        if (this.curTab === 'rtty' && this.isOpen('settings')) this.tab('rtty');
      });
      this.on('rt_win', 'click', () => openRttyWindow(A));
      { const rs = (k, x) => A.rtty.setCfg({ [k]: x });
        this.on('rs_baud', 'change', () => rs('baud', +v('rs_baud'))); this.on('rs_shift', 'change', () => rs('shift', +v('rs_shift'))); this.on('rs_conf', 'change', () => rs('confirmN', +v('rs_conf')));
        this.on('rs_rev', 'change', () => rs('rev', c('rs_rev'))); this.on('rs_afc', 'change', () => rs('afc', c('rs_afc'))); this.on('rs_stop', 'change', () => rs('stopBits', +v('rs_stop')));
        this.on('rs_usos', 'change', () => rs('usos', c('rs_usos'))); this.on('rs_did', 'change', () => rs('diddle', c('rs_did'))); this.on('rs_arx', 'change', () => rs('autoRx', c('rs_arx')));
        live('rs_sq', x => rs('squelch', x)); live('rs_drive', x => rs('drive', x), ' dB');
        // one macro at a time: only two text boxes on the page (dictation extensions such as Dragon slow down with many)
        this.on('rm_pick', 'change', () => { const m = A.rtty.cfg.macros[+v('rm_pick')] || {}; this.$('rm_l').value = m.label || ''; this.$('rm_t').value = m.text || ''; });
        this.on('rm_save', 'click', () => { const i = +v('rm_pick'), m = A.rtty.cfg.macros.slice(0, 8).map(x => Object.assign({}, x)); m[i] = { label: (v('rm_l') || ('M' + (i + 1))).trim(), text: v('rm_t') };
          rs('macros', m); this.$('rm_pick').options[i].textContent = 'Button ' + (i + 1) + ': ' + m[i].label; A.toast('RTTY macro ' + (i + 1) + ' saved', 'info'); if (this.isOpen('rtty')) openRttyWindow(A); });
        this.on('rm_def', 'click', () => { rs('macros', RTTY_MACROS); this.tab('rtty'); if (this.isOpen('rtty')) openRttyWindow(A); }); }
    }
    if (t === 'rade') {
      const put = p => { s.set('rade', Object.assign({}, A.rade.cfg, p)); A.rade.lastGain = null; };
      this.on('rd_hear', 'change', () => put({ hearBand: c('rd_hear') }));
      for (const n of [2, 1]) this.on('rd_v' + n, 'click', async () => { if (A.rade.tx.on) return A.toast('End the over first', 'warn'); A.sfx.play('button'); await A.rade.setVersion(n); this.tab('rade'); });
      this.on('rd_call', 'change', () => put({ call: c('rd_call') }));
      this.on('rd_bpf', 'change', () => put({ bpf: c('rd_bpf') }));
      this.on('rd_go', 'click', async () => {   // the same as the RADE mode button; leaving keeps the radio on FreeDV's sideband
        const b = this.$('rd_go'); b.disabled = true;
        if (A.rade.active) { await A.rade.exit(); A.audio.applyFilters(); A.toast('FreeDV off – the radio stays in ' + A.radio.state.mode + '. Choose another mode with the mode buttons.', 'info', 3500); }
        else { A.sfx.play('button'); b.textContent = 'STARTING…'; await A.radeMode(); }
        if (this.curTab === 'rade' && this.isOpen('settings')) this.tab('rade');
      });
      // V3.14: transmit from this tab, with the PC microphone – the same as the panel's TX ENABLE and PTT
      if (A.rade.active) {
        const R = A.rade, upd = () => {
          const pt = this.$('rd_ptt'), te = this.$('rd_txen'), st = this.$('rd_txstat');
          if (!pt || !document.body.contains(pt)) { R.removeEventListener('change', upd); clearInterval(this._rdT); return; }
          const on = R.tx.on, armed = A.tx.armed;
          te.textContent = armed ? 'TX ENABLED ✓' : 'TX ENABLE'; te.className = 'big huge' + (armed ? '' : ' go'); te.disabled = !A.radio.connected;
          pt.textContent = on ? (R.tx.ending ? 'ENDING…' : '■ END OVER') : '● TRANSMIT'; pt.className = 'big huge ' + (on ? 'danger' : 'go'); pt.disabled = !armed || R.tx.ending;
          st.textContent = !A.radio.connected ? 'Connect the radio first (CONNECT).' : !armed ? 'Press TX ENABLE first: transmitting is blocked until you allow it.'
            : on ? 'Transmitting FreeDV – speak into the PC microphone. Press END OVER to go back to receive.' : 'Ready: TRANSMIT starts an over with the PC microphone; press it again (END OVER) to receive. Pressing TX ENABLED blocks transmitting again.';
        };
        R.addEventListener('change', upd); clearInterval(this._rdT); this._rdT = setInterval(upd, 400); upd();
        this.on('rd_txen', 'click', () => { A.press('txen'); setTimeout(upd, 100); });
        this.on('rd_ptt', 'click', async () => { A.sfx.play('button'); if (R.tx.on) { await R.endOver(); upd(); } else { const ok = await R.startOver(); upd(); if (!ok) this.$('rd_txstat').textContent = 'Not started – the message at the bottom of the screen says why.'; } });
      }
      live('rd_drive', x => put({ drive: x }), ' dB'); live('rd_boost', x => put({ boost: x }), ' dB');
      this.on('rd_lic', 'click', () => { const p = this.$('rd_lictext'); p.textContent = (globalThis.__hfText || {})['rade-licences'] || 'Licence text missing'; p.hidden = !p.hidden; });
    }
    if (t === 'digital') { this.on('g_save', 'click', () => { s.set('digiOffset', +v('g_off')); A.toast('Saved', 'info', 1200); }); this.on('g_rel', 'click', async () => { await r.disconnect(); this.tab('digital'); }); }
    if (t === 'transmit') {
      this.on('t_save', 'click', () => { s.set('txTimeout', Math.max(10, +v('t_to'))); s.set('maxPower', v('t_max') === '' ? null : +v('t_max')); s.set('swrLimit', +v('t_swr')); s.set('swrCut', c('t_cut')); s.set('useRadioTimeout', c('t_rto')); s.set('pttMode', v('t_ptt')); s.set('spaceIsPtt', c('t_space')); A.tx.inhibit = c('t_inh'); A.toast('Transmit protection saved', 'info', 1200); });
      this.on('t_inh', 'change', () => { A.tx.inhibit = c('t_inh'); if (A.tx.inhibit && A.tx.phase !== 'rx') A.tx.ptt(false); });
    }
    if (t === 'bandplan') this.on('b_save', 'click', () => { const bp = {}; for (const b of BANDS) { b.lo = +v('b_lo_' + b.id); b.hi = +v('b_hi_' + b.id); bp[b.id] = { lo: b.lo, hi: b.hi }; } s.set('bandPlan', bp); s.set('txBands', BANDS.filter(b => c('b_tx_' + b.id)).map(b => b.id)); A.toast('Band plan saved', 'info', 1200); });
    if (t === 'diag') {
      this.termDirty = true; this.renderTerm();
      this.on('g_clear', 'click', () => { r.terminal.length = 0; this.termDirty = true; });
      this.on('g_rep', 'click', () => download('HF9000PH_problem_report_' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.txt', this.problemReport()));
      this.on('g_dl', 'click', () => download('HF9000PH_CAT_log.txt', r.terminal.map(l => `${l.ts} ${l.kind.toUpperCase().padEnd(5)} ${l.label}${l.hex ? '  [' + l.hex + ']' : ''}`).join('\n')));
      this.on('g_send', 'click', () => { const txt = v('g_cmd'); if (!txt) return; let bytes; if (v('g_kind') === 'hex') bytes = new Uint8Array(txt.trim().split(/[\s,]+/).map(h => parseInt(h, 16) & 255)); else bytes = new TextEncoder().encode(txt);
        if (/^\s*(TX|KD1|TQ1)/i.test(txt) || (v('g_kind') === 'hex' && /1C\s*00\s*01/i.test(txt))) return A.toast('Transmit commands are blocked in the terminal – use PTT', 'warn');
        r.queue.push([{ out: bytes, gap: 50, label: txt }]); });
    }
    if (t === 'backup') {
      this.on('k_b', 'click', async () => download('HF9000PH_backup_' + new Date().toISOString().slice(0, 10) + '.json', await backupAll(s, A.mem, A.log), 'application/json'));
      this.on('k_r', 'change', async e => { const f = e.target.files[0]; if (!f) return; try { await restoreAll(await f.text(), s, A.mem, A.log); A.toast('Backup restored – reloading', 'info'); setTimeout(() => location.reload(), 1200); } catch (err) { A.toast('Restore failed: ' + err.message, 'warn'); } });
    }
  }
  renderTerm() {
    const el = this.$('term'); if (!el || !this.termDirty) return; this.termDirty = false;
    const lines = this.app.radio.terminal.slice(-300);
    el.innerHTML = lines.map(l => `<div class="t ${l.kind}"><span>${l.ts}</span><b>${l.kind === 'tx' ? '→' : l.kind === 'rx' ? '←' : l.kind.toUpperCase()}</b><i>${esc(l.label)}</i>${l.hex && l.kind !== 'info' ? `<em>${esc(l.ascii)}  │  ${l.hex}</em>` : ''}</div>`).join('');
    el.scrollTop = el.scrollHeight;
  }
  /* ======================= CW ======================= */
  cw() {
    if (this.pop && !this.pop.closed) { this.pop.focus(); return; }
    const c = this.app.settings.get('cw');
    this.frame('cw', 'CW OPERATING PANEL', `<div class="cwtop"><div class="cwi"><span>SPEED</span><b id="cw_wpm">–</b><small>WPM</small></div><div class="cwi"><span>SIGNAL</span><div class="bar"><i id="cw_lvl"></i></div></div><div class="cwi"><span>TUNING</span><div class="tun"><i id="cw_tun"></i></div></div><div class="cwi"><span>CONFIDENCE</span><div class="bar"><i id="cw_conf"></i></div></div><div class="cwi"><span>KEY</span><b id="cw_key" class="keyled"></b></div></div>
      <div class="cwtext" id="cw_text">${esc(this.cwText)}</div>
      <div class="row">${chk('cw_auto', 'Automatic speed', c.auto)}<label class="rng"><span>Pitch</span><input type="range" id="cw_p" min="300" max="1000" step="10" value="${c.pitch}"><b id="cw_p_v">${c.pitch} Hz</b></label><button id="cw_clr">Clear</button></div>
      <div class="row"><span class="stat" id="cw_src"></span><button class="big" id="cw_tone" disabled>NOTE HEARD: –</button></div>
      <h3>Transmit</h3><textarea id="cw_buf" rows="2" placeholder="Type text to send…"></textarea>
      <div class="row"><button class="big go" id="cw_send">Send</button><button class="big stop" id="cw_stop">■ STOP</button>${chk('cw_prac', 'Local practice mode (no RF – plays here only)', this.practice)}</div>
      <div class="mem">${c.mem.map((m, i) => `<button data-i="${i}" title="${esc(m)}"><b>F${i + 1}</b>${esc(this.app.rtty.expand(m))}</button>`).join('')}</div>
      <p class="note" id="cw_note"></p>`, 'cwwin');
    const A = this.app, note = this.$('cw_note'), w = this.root.querySelector('.win[data-n="cw"]'), own = document.createElement('button'); own.className = 'pop'; own.textContent = 'OWN WINDOW'; own.title = 'Opens this panel as a window of its own, which can go to a second monitor'; own.onclick = () => { if (this.pop) this.pop.close(); else this.popOut(w); }; w.querySelector('.wh .x').before(own);
    note.textContent = !A.radio.connected ? 'No radio connected: practice mode plays on the computer only.' : A.radio.supports('cwText') ? `Text is sent by the radio's own keyer (${A.radio.profile.name}), so timing does not depend on the browser.` : 'This radio has no documented CAT keyer: CW transmit from text is not available.';
    this.on('cw_auto', 'change', () => { A.settings.patch('cw', { auto: this.$('cw_auto').checked }); A.audio.cwConfig({ auto: this.$('cw_auto').checked }); });
    this.on('cw_p', 'input', () => { const p = +this.$('cw_p').value; this.$('cw_p_v').textContent = p + ' Hz'; A.settings.patch('cw', { pitch: p }); A.audio.cwConfig({ pitch: p }); A.audio.applyFilters(); });
    this.on('cw_tone', 'click', () => { const f = this.cwTone; if (!f) return; const e = this.$('cw_p'); e.value = f; e.dispatchEvent(new Event('input')); A.toast('CW pitch set to ' + f + ' Hz', 'info', 2500); });
    this.on('cw_clr', 'click', () => { this.cwText = ''; this.$('cw_text').textContent = ''; });
    this.on('cw_send', 'click', () => this.cwSend(this.$('cw_buf').value));
    this.on('cw_stop', 'click', () => { A.audio.stopMorse(); A.tx.emergency(); A.radio.stopCW(); });
    this.on('cw_prac', 'change', () => { this.practice = this.$('cw_prac').checked; });
    this.root.querySelectorAll('.mem button').forEach(b => b.onclick = () => this.cwMemory(+b.dataset.i));
  }
  /** CW window: where the sound comes from, and the strongest note in it, to be taken over as the pitch with one press */
  cwInput() {
    const A = this.app, t = performance.now(), au = A.audio, S = A.spectrum; if (t - (this.cwInT || 0) < 300) return; this.cwInT = t;
    const put = (id, x) => { const e = this.$(id); if (e && e.textContent !== x) e.textContent = x; };
    put('cw_src', au.source === 'none' ? 'No sound: press LISTEN' : au.source === 'iq' ? 'Listening to the radio (I/Q)' : 'Listening to: ' + au.deviceLabel);
    const b = this.$('cw_tone'); let f = 0;
    if (au.source === 'audio' && S.raw && !S.iq && A.radio.state.cwPitch == null) {
      const hz = S.fs / 2 / S.raw.length, a = Math.round(300 / hz), z = Math.round(1000 / hz), part = Array.from(S.raw.subarray(a, z + 1)), m = part.slice().sort((x, y) => x - y)[part.length >> 1]; let k = 0; for (let i = 1; i < part.length; i++) if (part[i] > part[k]) k = i;
      if (part[k] > m + 18 && k > 0 && k < part.length - 1) { f = Math.round((a + k) * hz / 10) * 10; this.cwToneT = t; }
    }
    if (f && Math.abs(f - (this.cwTone || 0)) >= 20) this.cwTone = f; else if (!f && t - (this.cwToneT || 0) > 6000) this.cwTone = 0;
    const p = A.settings.get('cw').pitch, off = this.cwTone && Math.abs(this.cwTone - p) > 40; if (b.disabled === !!off) b.disabled = !off;
    put('cw_tone', !this.cwTone ? 'NOTE HEARD: –' : off ? `NOTE HEARD: ${this.cwTone} Hz – PRESS TO USE IT` : `NOTE HEARD: ${this.cwTone} Hz – OK`);
  }
  cwMemory(i) { const A = this.app, t = A.settings.get('cw').mem[i]; if (!t) return; if (/\{MYCALL\}/.test(t) && !(A.settings.get('operator') || {}).call) return this.ownCall(() => this.cwMemory(i)); this.cwSend(A.rtty.expand(t)); }
  cwSend(text) {
    const A = this.app, c = A.settings.get('cw'); text = (text || '').trim(); if (!text) return;
    if (this.practice || !A.radio.connected) { A.audio.start().then(() => A.audio.playMorse(text, c.wpm, c.pitch)); return; }
    if (!A.radio.supports('cwText')) return A.toast('This radio has no CAT keyer for text', 'info');
    if (!['CW', 'CW-R'].includes(A.radio.state.mode)) return A.toast('Select CW mode first', 'info');
    if (A.radio.state.cwSpeed === 0) return A.toast('Key speed is 0 (straight key) – turn KEY SPEED up to send text', 'warn', 5000);
    const why = A.tx.blockReason(); if (why) return A.toast(why, 'warn');
    A.radio.sendCW(text); A.toast('Sending: ' + text, 'info', 1500);
  }
  cwUpdate(d) {
    if (!d) return; if (d.text) { this.cwText = (this.cwText + d.text).slice(-4000); const el = this.$('cw_text'); if (el) { el.textContent = this.cwText; el.scrollTop = el.scrollHeight; } }
    this.cwStat = d;
  }
  /* ======================= MEMORIES ======================= */
  async memories() {
    this.frame('memories', 'MEMORY CHANNELS · ' + MEMORY_COUNT + ' software memories', `<p class="note">These memories are kept in this browser, separate from the radio's own memory channels. Click a row to recall it; double-click to edit.</p>
      <div class="row"><input id="m_q" placeholder="Search…" style="flex:1"><button class="big go" id="m_new">Store current frequency</button></div>
      <div class="edit" id="m_edit" hidden></div><div class="tablewrap"><table class="list" id="m_tab"></table></div>`, 'big');
    const A = this.app; let rows = await A.mem.list(), sort = 'ch', dir = 1;
    const cols = [['ch', 'Ch'], ['freq', 'Frequency'], ['mode', 'Mode'], ['call', 'Callsign'], ['name', 'Station'], ['loc', 'Location'], ['band', 'Band'], ['filter', 'Filter'], ['notes', 'Notes'], ['date', 'Saved']];
    const draw = () => {
      const q = (this.$('m_q').value || '').toLowerCase(), list = rows.filter(m => !q || JSON.stringify(m).toLowerCase().includes(q)).sort((a, b) => (a[sort] > b[sort] ? 1 : a[sort] < b[sort] ? -1 : 0) * dir);
      this.$('m_tab').innerHTML = `<tr>${cols.map(([k, l]) => `<th data-k="${k}">${l}${sort === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr>` + list.map(m => `<tr data-ch="${m.ch}">${cols.map(([k]) => `<td>${k === 'freq' ? fmtMHz(m.freq) : k === 'date' ? esc((m.date || '').slice(0, 16).replace('T', ' ')) : esc(m[k])}</td>`).join('')}<td><button class="del" data-ch="${m.ch}">✕</button></td></tr>`).join('');
      this.$('m_tab').querySelectorAll('th').forEach(th => th.onclick = () => { if (sort === th.dataset.k) dir = -dir; else { sort = th.dataset.k; dir = 1; } draw(); });
      this.$('m_tab').querySelectorAll('tr[data-ch]').forEach(tr => { tr.onclick = e => { if (e.target.classList.contains('del')) return; const m = rows.find(x => x.ch === +tr.dataset.ch); A.radio.setFreq(m.freq); if (m.mode && A.radio.modeOk(m.mode)) A.radio.setMode(m.mode); A.sfx.play('memory'); A.toast('Memory ' + m.ch + ' recalled (receive only)', 'info', 1200); }; tr.ondblclick = () => edit(rows.find(x => x.ch === +tr.dataset.ch)); });
      this.$('m_tab').querySelectorAll('.del').forEach(b => b.onclick = async () => { await A.mem.del(+b.dataset.ch); rows = await A.mem.list(); draw(); });
    };
    const edit = m => {
      const e = this.$('m_edit'); e.hidden = false;
      e.innerHTML = `<div class="grid3">${fld('me_ch', 'Channel', m.ch, 'number', 'min=1 max=500')}${fld('me_f', 'Frequency (MHz)', fmtMHz(m.freq))}${sel('me_mode', MODES.map(x => [x, x]), m.mode)}${fld('me_call', 'Callsign', m.call || '')}${fld('me_name', 'Station name', m.name || '')}${fld('me_loc', 'Location', m.loc || '')}${fld('me_fil', 'Filter', m.filter || '')}${fld('me_notes', 'Notes', m.notes || '')}</div><div class="row"><button class="big go" id="me_ok">Save memory</button><button class="big" id="me_x">Cancel</button></div>`;
      this.on('me_ok', 'click', async () => { const n = { ch: +this.$('me_ch').value, freq: Math.round(parseFloat(this.$('me_f').value) * 1e6), mode: this.$('me_mode').value, call: this.$('me_call').value.toUpperCase(), name: this.$('me_name').value, loc: this.$('me_loc').value, filter: this.$('me_fil').value, notes: this.$('me_notes').value };
        if (!(n.ch >= 1 && n.ch <= MEMORY_COUNT) || !(n.freq > 0)) return A.toast('Check channel (1–500) and frequency', 'warn'); if (m.ch !== n.ch) await A.mem.del(m.ch); await A.mem.put(n); rows = await A.mem.list(); e.hidden = true; A.sfx.play('memory'); draw(); });
      this.on('me_x', 'click', () => e.hidden = true);
    };
    this.on('m_q', 'input', draw);
    this.on('m_new', 'click', async () => { const ch = await A.mem.nextFree(); if (!ch) return A.toast('All 500 memories are used', 'warn'); edit({ ch, freq: A.radio.freq, mode: A.radio.state.mode, filter: A.radio.state.filter }); });
    draw();
  }
  async quickMemory() { const A = this.app, ch = await A.mem.nextFree(); if (!ch) return A.toast('All 500 memories are used', 'warn'); await A.mem.put({ ch, freq: A.radio.freq, mode: A.radio.state.mode, filter: A.radio.state.filter }); A.sfx.play('memory'); A.toast('Stored in memory ' + ch, 'info', 1500); if (this.isOpen('memories')) this.memories(); }
  /* ======================= LOGBOOK ======================= */
  async logbook() {
    const A = this.app, r = A.radio, op = A.settings.get('operator'), now = new Date();
    const auto = { date: now.toISOString().slice(0, 10), time: now.toISOString().slice(11, 19), freq: r.freq, band: (bandOf(r.freq) || {}).label || '', mode: r.state.mode, radio: r.profile.name, power: r.state.pwr ?? '' };
    const L = { call: 'Callsign', date: 'UTC date', time: 'UTC time', freq: 'Frequency (MHz)', band: 'Band', mode: 'Mode', rstS: 'RST sent', rstR: 'RST rcvd', name: 'Name', qth: 'QTH', loc: 'Locator', power: 'Power (W)', radio: 'Radio', ant: 'Antenna', comment: 'Comments' };
    this.frame('log', 'LOGBOOK', `<div class="grid5">${LOG_FIELDS.map(k => fld('l_' + k, L[k], k === 'freq' ? fmtMHz(auto.freq) : auto[k] ?? (k.startsWith('rst') ? (r.state.mode.startsWith('CW') ? '599' : '59') : ''))).join('')}</div>
      <div class="row"><button class="big go" id="l_add">Save QSO (Ctrl+Enter)</button><button class="big" id="l_now">Refresh from radio</button><input id="l_q" placeholder="Search log…" style="flex:1"></div>
      <div class="row"><button id="l_ea">Export ADIF</button><label class="file">Import ADIF<input type="file" id="l_ia" accept=".adi,.adif,.txt"></label><button id="l_ec">Export CSV</button><label class="file">Import CSV<input type="file" id="l_ic" accept=".csv"></label></div>
      <div class="tablewrap"><table class="list" id="l_tab"></table></div>`, 'big');
    let rows = await A.log.list(), sort = 'id', dir = -1;
    const draw = () => {
      const q = (this.$('l_q').value || '').toLowerCase(), list = rows.filter(x => !q || JSON.stringify(x).toLowerCase().includes(q)).sort((a, b) => (a[sort] > b[sort] ? 1 : a[sort] < b[sort] ? -1 : 0) * dir);
      this.$('l_tab').innerHTML = `<tr>${LOG_FIELDS.map(k => `<th data-k="${k}">${L[k]}${sort === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}<th></th></tr>` + list.map(x => `<tr>${LOG_FIELDS.map(k => `<td>${k === 'freq' ? fmtMHz(x.freq) : esc(x[k])}</td>`).join('')}<td><button class="del" data-id="${x.id}">✕</button></td></tr>`).join('');
      this.$('l_tab').querySelectorAll('th').forEach(th => th.onclick = () => { if (sort === th.dataset.k) dir = -dir; else { sort = th.dataset.k; dir = 1; } draw(); });
      this.$('l_tab').querySelectorAll('.del').forEach(b => b.onclick = async () => { if (!confirm('Delete this QSO?')) return; await A.log.del(+b.dataset.id); rows = await A.log.list(); draw(); });
    };
    const save = async () => { const q = {}; for (const k of LOG_FIELDS) q[k] = this.$('l_' + k).value.trim(); q.call = q.call.toUpperCase(); q.loc = q.loc.toUpperCase(); q.freq = Math.round(parseFloat(q.freq) * 1e6) || null; if (!q.call) return A.toast('Enter a callsign', 'warn'); await A.log.add(q); rows = await A.log.list(); draw(); A.toast('QSO with ' + q.call + ' logged', 'info', 1500); this.$('l_call').value = ''; this.$('l_name').value = ''; this.$('l_qth').value = ''; this.$('l_loc').value = ''; this.$('l_comment').value = ''; this.$('l_call').focus(); };
    this.on('l_add', 'click', save); this.$('l_call').focus();
    this.root.querySelector('.win[data-n="log"]').addEventListener('keydown', e => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); save(); } });
    this.on('l_now', 'click', () => { const n = new Date(); this.$('l_date').value = n.toISOString().slice(0, 10); this.$('l_time').value = n.toISOString().slice(11, 19); this.$('l_freq').value = fmtMHz(r.freq); this.$('l_band').value = (bandOf(r.freq) || {}).label || ''; this.$('l_mode').value = r.state.mode; });
    this.on('l_q', 'input', draw);
    this.on('l_ea', 'click', async () => download('HF9000PH_log.adi', await A.log.toADIF()));
    this.on('l_ec', 'click', async () => download('HF9000PH_log.csv', await A.log.toCSV(), 'text/csv'));
    this.on('l_ia', 'change', async e => { const f = e.target.files[0]; if (!f) return; const n = await A.log.fromADIF(await f.text()); rows = await A.log.list(); draw(); A.toast(n + ' QSOs imported', 'info'); });
    this.on('l_ic', 'change', async e => { const f = e.target.files[0]; if (!f) return; const n = await A.log.fromCSV(await f.text()); rows = await A.log.list(); draw(); A.toast(n + ' QSOs imported', 'info'); });
    draw();
  }
  /* ======================= KEYPAD ======================= */
  keypad() {
    const w = this.frame('keypad', 'FREQUENCY ENTRY', `<div class="kpd" id="k_disp">${(this.app.radio.freq / 1e6).toFixed(6)}</div>
      <div class="keys">${['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0', '⌫'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div>
      <p class="note">Type the frequency, then press its unit – for example 7074 then kHz, or 14.074 then MHz. ENTER works it out by itself.</p>
      <div class="keys">${['MHz', 'kHz', 'Hz'].map(u => `<button class="unit" data-u="${u}">${u}</button>`).join('')}</div>
      <div class="keys"><button id="k_clr">Clear</button><button class="go" id="k_ent">ENTER</button><button id="k_esc">Cancel</button></div>`, 'kp');
    let s = '', fresh = true; const disp = this.$('k_disp');
    const press = k => { if (fresh) { s = ''; fresh = false; } if (k === '⌫') s = s.slice(0, -1); else if (k === '.' && s.includes('.')) return; else s += k; disp.textContent = s || '0'; };
    w.querySelectorAll('.keys button[data-k]').forEach(b => b.onclick = () => press(b.dataset.k));
    this.on('k_clr', 'click', () => { s = ''; fresh = false; disp.textContent = '0'; });
    this.on('k_esc', 'click', () => this.close('keypad'));
    // ENTER without a unit: below 75 it is MHz, below 75 000 kHz, otherwise Hz
    const enter = u => { const v = parseFloat(s || disp.textContent); if (!u) u = v < 75 ? 'MHz' : v < 75000 ? 'kHz' : 'Hz'; const hz = Math.round(v * { Hz: 1, kHz: 1e3, MHz: 1e6 }[u]); if (!(hz >= 30000 && hz <= 74000000)) return this.app.toast('Enter a frequency between 30 kHz and 74 MHz', 'warn'); this.app.radio.setFreq(hz); this.app.sfx.play('button'); this.close('keypad'); };
    w.querySelectorAll('.keys button.unit').forEach(b => b.onclick = () => enter(b.dataset.u));
    this.on('k_ent', 'click', () => enter());
    w.addEventListener('keydown', e => { if (/^[0-9.]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Enter') enter(); else if (e.key === 'Escape') this.close('keypad'); e.stopPropagation(); });
    w.tabIndex = 0; w.focus();
  }
  /* ======================= DIGITAL MODES ======================= */
  digi() {
    const A = this.app, r = A.radio, b = bandOf(r.freq), caps = r.profile.caps;
    const compat = caps.singleTone ? 'QDX transmits one tone at a time (FSK from the USB audio): FT8, FT4, WSPR, JS8 and RTTY work; PSK31 (phase modulation) and multi-tone or voice modes do not.' : r.profileId.startsWith('qm') ? 'QMX digital mode (DIGI) also transmits single-tone FSK from the USB audio: PSK31 is not supported in DIGI mode.' : 'Use USB-D (data mode) with the radio\'s USB audio for all of these modes.';
    this.frame('digi', 'DIGITAL MODES', `<p class="note">${esc(compat)}</p><table class="list digi"><tr><th>Mode</th><th>${b ? b.label : 'Band'} dial frequency</th><th></th></tr>${Object.entries(DIGI_PRESETS).map(([m, t]) => { const f = b && t[b.id]; const ok = !(caps.singleTone && m === 'PSK31') && !(r.profileId.startsWith('qm') && m === 'PSK31'); return `<tr><td>${m}</td><td>${f ? fmtMHz(f) + ' MHz' : '–'}</td><td>${f ? `<button class="go" data-f="${f}" ${ok ? '' : 'disabled title="Not supported by this radio"'}>Tune (USB-D)</button>` : ''}</td></tr>`; }).join('')}</table>
      <p class="note">This console does not decode or encode FT8, FT4, WSPR, JS8, RTTY or PSK31. Run WSJT-X, JTDX, JS8Call or fldigi for that. If they need CAT control, release the port here first.</p><div class="row"><button class="big" id="dg_rel" ${r.connected ? '' : 'disabled'}>Release CAT port</button></div>`);
    this.root.querySelectorAll('.digi button[data-f]').forEach(bt => bt.onclick = () => { r.setFreq(+bt.dataset.f); if (r.modeOk('USB-D')) r.setMode('USB-D'); else if (r.modeOk('DATA')) r.setMode('DATA'); });
    this.on('dg_rel', 'click', async () => { await r.disconnect(); this.digi(); });
  }
  /* ======================= DIALOGS ======================= */
  /** STEP: five large buttons for the main dial's tuning step. */
  stepDialog() {
    const A = this.app, s = A.settings, cur = s.get('step'), lbl = v => v >= 1000 ? v / 1000 + ' kHz' : v + ' Hz';
    const w = this.frame('step', 'TUNING STEP – MAIN DIAL', `<p class="note">How far one click of the main dial (or one turn of the mouse wheel) moves the frequency.</p>
      <div class="steps">${[1, 5, 10, 100, 1000].map(v => `<button class="big huge stp ${v === cur ? 'sel' : ''}" data-v="${v}">${lbl(v)}</button>`).join('')}</div>`, 'dlg wide2');
    w.querySelectorAll('button.stp').forEach(b => b.onclick = () => { s.set('step', +b.dataset.v); A.sfx.play('button'); A.showTip('vfo', 'STEP ' + lbl(+b.dataset.v)); this.close('step'); });
  }
  /** The CAT button: choose the radio with large buttons and connect in one press. */
  /** CONNECT and AUDIO buttons: the Settings window, on its Connect or Sound tab. */
  connectDialog(mode) { this.open('settings', mode === 'sound' ? 'sound' : 'connect'); }
  /** The Connect tab (choose and connect the radio) and the Sound tab (radio sound card, PC loudspeakers, I/Q). */
  renderConnect(host, mode) {
    const A = this.app, r = A.radio, soundOnly = mode === 'sound', radioOnly = mode === 'connect';
    let pick = !r.connected;   // the list of radios is shown only when choosing one
    const radioPart = () => { const pt = A.settings.get('ptc') || {}; return soundOnly ? '' : pick ? `<h3 class="step">① Your radio – press it, then CONNECT</h3>
      <div class="radios">${PROFILE_ORDER.map(id => `<button class="big radio ${id === r.profileId ? 'sel' : ''}" data-p="${id}">${esc(PROFILES[id].name)}</button>`).join('')}</div>
      <div class="row"><button class="big go huge" id="cd_conn">CONNECT</button><span class="stat" id="cd_stat">${esc(r.status)}</span></div>
      <details class="viamodem" ${pt.trx === 'ptc' ? 'open' : ''}><summary>My radio is wired to an SCS modem (PTC)</summary>
        <p class="note">For a radio on the modem's control socket. Works for normal operation and for Winlink: no plug to change. In Chrome's list choose the <b>modem's</b> port.</p>
        <div class="row"><label>Modem port <select id="cm_baud">${['9600', '19200', '38400', '57600', '115200'].map(b => `<option ${b === String(pt.baud || '57600') ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
          <label>Radio <select id="cm_trxb"><option value="">as stored in the modem</option>${['1200', '4800', '9600', '19200', '38400', '57600', '115200'].map(b => `<option ${b === String(pt.trxBaud) ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
          <label>Level <select id="cm_trxl"><option value="V">RS-232 (V24)</option><option value="T" ${pt.trxLevel === 'T' ? 'selected' : ''}>TTL</option></select></label></div>
        <div class="row"><button class="big go" id="cm_go">CONNECT THROUGH THE MODEM</button></div></details>
      <p class="note">The first time, Chrome shows a list of COM ports: pick the radio's. Connecting never transmits.</p>`
      : `<h3 class="step">① Your radio</h3><div class="row"><span class="stat big1">${esc(r.profile.name)} – ${esc(r.status)}</span><button class="big" id="cd_change">Change radio</button><button class="big" id="cd_rel" title="Closes the COM port: another program can then use the radio">DISCONNECT</button></div>`; };
    const body = () => radioOnly ? `${radioPart()}
      <p class="note">After connecting, the radio's sound card and your PC loudspeakers are chosen automatically. To check or change them, open the <b>Sound</b> tab.</p>
      <div class="row"><button class="big go" id="cd_tosound">Sound →</button><button class="big" id="cd_more">Baud rate, DTR/RTS and other CAT settings…</button></div>` : `
      <div class="row"><button class="big ${A.settings.get('audio').iq ? 'go' : ''}" id="cd_iq">${A.settings.get('audio').iq ? 'I/Q WIDE WATERFALL: ON' : 'I/Q WIDE WATERFALL: OFF'}</button><span class="note" style="max-width:520px">${A.radio.profile.caps.iq ? 'On: the QMX sends 48 kHz of the band, the waterfall shows all of it and the computer plays the station on the dial.' : 'Only for radios that send I/Q (QMX, QMX+).'}</span></div>
      <h3 class="step">② Sound from the radio – press the radio's sound card</h3>
      <div class="radios" id="cd_aud_list"><span class="note">Looking for sound cards…</span></div>
      <div class="row"><span class="note">Level</span><div class="bar" style="max-width:420px;height:20px"><i id="cd_lvl"></i></div><span class="stat" id="cd_astat"></span></div>
      <h3 class="step">③ Your PC loudspeakers – press where you want to hear the radio</h3>
      <div class="radios" id="cd_out_list"></div>
      <div class="row"><button class="big" id="cd_tone">Play test sound</button><span class="note">Out</span><div class="bar" style="max-width:300px;height:20px"><i id="cd_olvl"></i></div><span class="stat" id="cd_ostat"></span></div>
      <div class="row"><button class="big" id="cd_ssb">SSB: microphone and filter…</button><button class="big" id="cd_aud">More audio settings (microphone, filters, equaliser)…</button></div>`;
    const w = host; host.innerHTML = body();
    const redraw = () => { if (this.curTab !== mode) return; host.innerHTML = body(); wire(); };
    const fillAudio = async () => {
      const box = this.$('cd_aud_list'); if (!box) return;
      let { inputs } = await A.audio.devices();
      if (!inputs.some(d => d.label)) { let perm = 'unknown'; try { perm = (await navigator.permissions.query({ name: 'microphone' })).state; } catch (e) { }
        const fileNote = location.protocol === 'file:' ? '<p class="warnline">Opened as a file: Chrome may not ask for sound access. Start the HF-9000PH with Start_HF9000PH.bat instead.</p>' : '';
        box.innerHTML = perm === 'denied' ? '<div class="warnline">Chrome is BLOCKING the sound cards for this page.</div><p class="note">Click the small microphone sign (or padlock) at the end of the address bar → Microphone → <b>Allow</b> (Zulassen), then press F5.</p><button class="big go" id="cd_allow">Try again</button>'
          : fileNote + '<div class="row"><button class="big go huge" id="cd_allow">START RADIO SOUND</button><span class="note" style="max-width:420px">One press does it all: Chrome asks about the microphone – press <b>Allow</b> (Zulassen). The QMX sound card and your PC loudspeakers are then chosen automatically and you hear a short beep.</span></div>';
        this.on('cd_allow', 'click', async () => { await A.quickSound(); fillAudio(); });
        const ob0 = this.$('cd_out_list');
        if (ob0) { ob0.innerHTML = `<button class="big radio out ${!A.audio.outId ? 'sel' : ''}" data-o="">PC loudspeakers (Windows default)</button><span class="note">Other loudspeakers are listed by name after START RADIO SOUND.</span>`; ob0.querySelector('button').onclick = async () => { await A.audio.start(); await A.audio.setOutput(''); A.settings.patch('audio', { outId: '' }); A.audio.testTone(); fillAudio(); }; }
        return; }
      inputs = inputs.filter(d => !/^(default|communications)$/.test(d.deviceId));
      box.innerHTML = inputs.map(d => `<button class="big radio aud ${A.audio.source !== 'none' && A.audio.deviceId === d.deviceId ? 'sel' : ''}" data-d="${esc(d.deviceId)}">${esc(d.label || 'Sound card')}</button>`).join('') || '<span class="note">No sound card inputs found. Is the radio\'s USB cable plugged in?</span>';
      box.querySelectorAll('button.aud').forEach(b => b.onclick = async () => {
        try { await A.audio.start(); await A.safeOutput(); await A.chooseInput(b.dataset.d); A.settings.patch('audio', { inId: b.dataset.d });
          A.toast('Receive audio: ' + b.textContent + (A.micIn ? '. This is a microphone: I/Q is not used, and the loudspeakers are muted so that it does not howl.' : ''), 'info', A.micIn ? 7000 : undefined); }
        catch (e) { A.toast('Could not use this sound card: ' + e.message, 'warn', 8000); }
        fillAudio();
      });
      const ob = this.$('cd_out_list');
      if (ob) {
        await A.safeOutput();   // first make sure the radio is not the loudspeaker
        const { outputs } = await A.audio.devices(), pat = A.radioAudioPattern(), cur = A.audio.outId || '';
        const list = outputs.filter(d => !/^(default|communications)$/.test(d.deviceId));
        const def = outputs.find(d => d.deviceId === 'default');
        ob.innerHTML = `<button class="big radio out ${cur === '' ? 'sel' : ''}" data-o="" ${def && pat.test(def.label) ? 'disabled title="The Windows default is the radio"' : ''}>Windows default${def ? ' (' + esc(def.label.replace(/^Default - /, '')) + ')' : ''}</button>` +
          list.map(d => pat.test(d.label) ? `<button class="big radio out" disabled title="This is the radio's own sound card">${esc(d.label)} – radio, not used</button>` : `<button class="big radio out ${cur === d.deviceId ? 'sel' : ''}" data-o="${esc(d.deviceId)}">${esc(d.label)}</button>`).join('');
        ob.querySelectorAll('button.out:not([disabled])').forEach(b => b.onclick = async () => { try { await A.audio.start(); await A.audio.setOutput(b.dataset.o); A.settings.patch('audio', { outId: b.dataset.o }); A.audio.setMuted(A.local.mute); A.audio.testTone(); } catch (e) { A.toast('Could not use this output: ' + e.message, 'warn'); } fillAudio(); });
      }
    };
    clearInterval(this.cdTimer);
    if (!radioOnly) this.cdTimer = setInterval(() => {
      if (!this.isOpen('settings') || this.curTab !== 'sound') return clearInterval(this.cdTimer);
      const L = A.audio.levels, v = Math.max(0, Math.min(1, (20 * Math.log10(L.inPeak + 1e-6) + 70) / 70)), e = this.$('cd_lvl'), st = this.$('cd_astat');
      if (e) e.style.width = (A.audio.source === 'none' ? 0 : v * 100) + '%';
      const o = this.$('cd_olvl'), os = this.$('cd_ostat'), ov = Math.max(0, Math.min(1, (20 * Math.log10(L.outPeak + 1e-6) + 70) / 70));
      if (o) o.style.width = ov * 100 + '%';
      if (os) os.textContent = A.audio.muted ? 'MUTED – press MUTE on the panel' : L.outPeak < 1e-4 ? (A.audio.source === 'none' ? '' : 'no sound – turn up AF') : 'sound going out';
      if (st) st.textContent = A.audio.source === 'none' ? 'no sound card chosen' : A.audio.ctx && A.audio.ctx.state !== 'running' ? 'click anywhere to start audio' : L.inPeak < 1e-4 ? 'silent – is the radio receiving?' : 'audio OK';
    }, 150);
    const wire = () => {
      if (!radioOnly) fillAudio();
      this.on('cd_iq', 'click', async () => { await A.setIqMode(!A.settings.get('audio').iq); redraw(); });
      this.on('cd_tone', 'click', async () => { await A.audio.start(); await A.safeOutput(); A.audio.testTone(); });
      w.querySelectorAll('button.radio[data-p]').forEach(b => b.onclick = async () => { if (r.connected) await r.disconnect(); r.selectProfile(b.dataset.p); redraw(); });
      this.on('cd_conn', 'click', async () => { const ok = await A.connectRadio(true); pick = !ok && !r.connected; redraw(); });
      this.on('cm_go', 'click', async () => { A.settings.set('ptc', Object.assign({}, A.settings.get('ptc') || {}, { baud: this.$('cm_baud').value, trxBaud: this.$('cm_trxb').value, trxLevel: this.$('cm_trxl').value })); const ok = await A.connectViaModem(); pick = !ok && !r.connected; if (this.isOpen('settings') && this.$('cm_go') || ok) redraw(); });
      this.on('cd_rel', 'click', async () => { await r.disconnect(); pick = true; redraw(); });
      this.on('cd_change', 'click', () => { pick = true; redraw(); });
      this.on('cd_more', 'click', () => this.showTab('cat'));
      this.on('cd_aud', 'click', () => this.showTab('audio')); this.on('cd_ssb', 'click', () => { this.close('settings'); this.open('ssb'); });
      this.on('cd_tosound', 'click', () => this.showTab('sound'));
    };
    wire();
  }
  /** Asked once before the first transmission: whose callsign is on the air? */
  ownCall(then) {
    const A = this.app, have = ((A.settings.get('operator') || {}).call || '').toUpperCase();
    this.frame('owncall', 'YOUR CALLSIGN', `<p>${have ? 'This program is set to the callsign below. <b>Is it yours?</b> If not, type your own.' : 'Enter your own callsign. It is sent in Winlink, RTTY and the CW memories.'}</p>
      <div class="row ptcall"><label class="big">My callsign <input id="oc_call" spellcheck="false" autocomplete="off" maxlength="12" value="${esc(have)}"></label></div>
      <div class="row"><button class="big go" id="oc_ok">Yes, this is my callsign</button><button class="big" id="oc_x">Cancel</button></div>`, 'dlg');
    const ok = () => { const c = v('oc_call').trim().toUpperCase(); if (!/^[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}(\/[A-Z0-9]+|-\d{1,2})?$/.test(c) || !/[A-Z]/.test(c)) { A.toast('Please enter your callsign', 'warn'); this.$('oc_call').focus(); return; }
      A.settings.confirmCall(c); this.close('owncall'); if (then) then(); }, v = id => this.$(id).value;
    this.on('oc_ok', 'click', ok); this.on('oc_x', 'click', () => this.close('owncall')); this.on('oc_call', 'keydown', e => { if (e.key === 'Enter') ok(); });
    if (!have) this.$('oc_call').focus();
  }
  confirmArm(then) {
    const A = this.app, r = A.radio;
    if (!r.connected) return A.toast('Connect a radio first – press CONNECT', 'info');
    if (!A.settings.callConfirmed) return this.ownCall(() => this.confirmArm(then));
    const w = this.frame('arm', 'ENABLE TRANSMITTER', `<p>Transmission will be allowed on the <b>${esc(r.profile.name)}</b> until you press TX ENABLE again, change profile or disconnect.</p>
      <ul class="checks"><li>Antenna or dummy load connected</li><li>Frequency ${(r.freq / 1e6).toFixed(6)} MHz in ${esc((bandOf(r.freq) || {}).label || 'no amateur band')}</li><li>Timeout ${A.settings.get('txTimeout')} s${A.settings.get('useRadioTimeout') && r.driver.armTimeout ? ' (radio timeout armed as well)' : ''}</li><li>Maximum power ${A.settings.get('maxPower') ?? r.profile.caps.maxPower} W</li></ul>
      <div class="row"><button class="big danger" id="arm_ok">Enable transmitter</button><button class="big" id="arm_x">Cancel</button></div>`, 'dlg');
    this.on('arm_ok', 'click', () => { const ok = A.tx.arm(); this.close('arm'); if (ok && typeof then === 'function') then(); });
    this.on('arm_x', 'click', () => this.close('arm'));
  }
  /** A problem report for testers to send: everything useful, nothing secret (the Winlink password is left out). */
  problemReport() {
    const A = this.app, r = A.radio, st = r.state || {}, au = A.audio || {}, L = [];
    const add = (k, v) => L.push(k.padEnd(18) + ': ' + (v === undefined || v === null || v === '' ? '—' : v));
    L.push('HF-9000PH problem report', '='.repeat(60));
    add('Version', VERSION + (BUILD ? ' (built ' + BUILD + ')' : '')); add('Created', new Date().toISOString()); add('Page', location.protocol + '//' + location.host + location.pathname);
    add('Browser', navigator.userAgent); add('Screen', screen.width + '×' + screen.height + ' @' + (window.devicePixelRatio || 1) + 'x, window ' + innerWidth + '×' + innerHeight);
    try { const gl = A.panel.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); add('Graphics', x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch (e) { add('Graphics', 'unknown'); }
    add('Graphics quality', ['high', 'medium', 'low'][A.panel.quality] + ' (setting: ' + (A.settings.get('gfx') || 'auto') + ')');
    L.push('', '--- Radio');
    add('Model', r.profile && r.profile.name); add('Status', r.status); add('Connected', r.connected);
    add('Frequency', (st.vfo === 'B' ? st.freqB : st.freqA) + ' Hz, VFO ' + st.vfo + ', mode ' + st.mode + (st.split ? ', split' : ''));
    add('CAT queue', r.queue ? 'sent ' + r.queue.sent + ', missed replies ' + r.queue.misses : '');
    L.push('', '--- Sound');
    add('Audio', au.ctx ? au.ctx.state + ', ' + au.ctx.sampleRate + ' Hz' : 'not started'); add('Source', au.source); add('I/Q mode', !!A.settings.get('iq'));
    add('FreeDV', A.rade ? 'V' + A.rade.v + ', ' + (A.rade.active ? 'on' : 'off') + (A.rade.loaded ? ', engines loaded' : '') + (A.rade.error ? ', error: ' + A.rade.error : '') : '—');
    add('ARDOP', this.pactor && this.pactor.ar ? this.pactor.ar.status + ' · link ' + this.pactor.ar.link.state : 'off');
    add('PTC', this.pactor && this.pactor.active ? 'connected · ' + this.pactor.st.status : 'not connected');
    L.push('', '--- Recent errors (newest last)');
    const errs = window.__hfErrors || []; if (!errs.length) L.push('(none)'); else errs.slice(-30).forEach(e => L.push(e));
    L.push('', '--- Settings (Winlink password left out)', JSON.stringify(shareableSettings(A.settings), null, 1));
    L.push('', '--- CAT log (last 400 lines)');
    (r.terminal || []).slice(-400).forEach(l => L.push(`${l.ts} ${String(l.kind).toUpperCase().padEnd(5)} ${l.label}${l.hex ? '  [' + l.hex + ']' : ''}`));
    return L.join('\n');
  }
  tick() {
    const A = this.app;
    if (this.isOpen('settings') && this.curTab === 'diag') this.renderTerm();
    if (this.isOpen('settings') && this.curTab === 'audio' && this.$('a_lin')) {
      const L = A.audio.levels, db = v => Math.max(0, Math.min(1, (20 * Math.log10(v + 1e-6) + 60) / 60));
      this.$('a_lin').style.width = db(L.inPeak) * 100 + '%'; this.$('a_lout').style.width = db(L.outPeak) * 100 + '%';
      this.$('a_clip').classList.toggle('on', !!L.clip); this.$('a_oclip').classList.toggle('on', !!L.outClip);
    }
    if (this.isOpen('ssb')) ssbTick(this);
    if (this.isOpen('cw')) this.cwInput();
    if (this.isOpen('cw') && this.cwStat) {
      const d = this.cwStat; this.$('cw_wpm').textContent = d.wpm ? Math.round(d.wpm) : '–'; this.$('cw_lvl').style.width = d.level * 100 + '%';
      this.$('cw_tun').style.left = 50 + Math.max(-1, Math.min(1, d.tune * 3)) * 45 + '%'; this.$('cw_conf').style.cssText = `width:${d.conf * 100}%;background:${d.conf >= .62 ? '#2fae5a' : d.conf >= .45 ? '#d8d02c' : '#e0402c'}`; this.$('cw_key').classList.toggle('on', !!d.key);
    }
  }
}
