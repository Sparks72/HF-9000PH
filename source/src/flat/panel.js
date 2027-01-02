/* ==========================================================================
   FLAT FRONT PANEL (4.x) – the layout and look of the V2.4 front, built from
   ordinary page elements. Only what changes is repainted, so it stays quick.
   It offers the same interface as the 3D panel (buttons, knobs, canvases), and
   every control goes through the same press() and knobDelta() as there.
   ========================================================================== */
import * as T from 'three';
import { bandOf } from '../radio/common.js';
import { lcdDigit } from '../ui/tft.js';
import { VERSION } from './version.js';
import { AskAI } from '../ai/ask.js';

const TINT = { amber: '#ffb54d', icy: '#69e7ff', emerald: '#55f9a0', white: '#d9faff', analogue: '#ffe6b7', night: '#ff664d' };
const KNOBS = [['af', 'AF'], ['rf', 'RF GAIN'], ['sql', 'SQL'], ['pwr', 'RF PWR'], ['mic', 'MIC'], ['cwSpeed', 'KEY SPEED'], ['cwPitch', 'PITCH'], ['ritKnob', 'RIT / XIT'],
  ['ifShift', 'IF SHIFT'], ['width', 'WIDTH'], ['notchFreq', 'NOTCH'], ['nrLevel', 'NR'], ['monLevel', 'MONI'], ['multi', 'MULTI']];
const MODES_BIG = [['LSB', 'USB', 'CW', 'CW-R', 'AM', 'FM'], ['USB-D', 'LSB-D', 'DATA', 'RTTY', 'RADE', 'CITO']];
const fmt = hz => String(Math.round(hz)).padStart(8, '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const stepTxt = v => v >= 1000 ? v / 1000 + ' kHz' : v + ' Hz';
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

/* help for the buttons only this panel has */
const narrow = A => /^(LSB|USB)$/.test(A.radio.state.mode) ? A.settings.get('ssb').on : A.settings.get('audio').bp;
const TIPS = {
  agc: A => ({ title: 'AGC', help: 'Automatic gain control: evens out loud and quiet signals. Each press: fast, medium, slow.' }),
  nar: A => ({ title: 'NAR  –  NARROW FILTER  ·  ' + (narrow(A) ? 'ON' : 'OFF'), help: 'Switches the narrow receive filter in the PC. Its width is the WIDTH knob. In LSB and USB it is the steep SSB filter.' }),
  ssb: A => ({ title: 'SSB', help: 'Everything for speech in one window: filter width, noise reduction, noise filters, and the microphone for talking.' }),
  listen: A => ({ title: 'LISTEN  ·  ' + (A.audio.source !== 'none' ? 'ON' : 'OFF'), help: 'Starts the radio\'s sound through the PC loudspeakers. While it is running: opens the Sound page.' }),
  iqband: A => ({ title: 'I/Q BAND  ·  ' + (A.settings.get('audio').iq ? 'ON' : 'OFF'), help: 'Shows 48 kHz of the band instead of a few kHz, and the PC demodulates the station on the dial. Needs a radio that sends I/Q, such as the QMX.' }),
  dual: A => ({ title: 'DUAL RX  ·  ' + (A.dual ? 'ON' : 'OFF'), help: 'Hears both VFOs at once: the main one left, the other one right. Uses the I/Q band. Right-click a signal on the scope to put the second VFO there. Volume and ears: SETTINGS, Audio (advanced).' }),
  expand: A => ({ title: 'EXPAND', help: 'Makes the band scope and waterfall wider. Press again for the normal size.' }),
  modes: A => ({ title: 'MODE', help: 'Shows every mode on large buttons.' }),
  rttywin: A => ({ title: 'RTTY TEXT', help: 'What the decoder prints. Click it for the RTTY window: transmit, macros, speed, shift and squelch.' }),
  rttycross: A => ({ title: 'RTTY TUNING CROSS', help: 'Turn the dial until the two ellipses are long, thin and at right angles. The arrow shows which way to turn and how far. Or just click here: the radio goes exactly onto the station.' }),
  gen: A => ({ title: 'GEN', help: 'Type any frequency, also outside the amateur bands.' }),
  diag: A => ({ title: 'CAT', help: 'What the program and the radio say to each other, and the problem report.' }),
  fs: A => ({ title: 'FULL SCREEN', help: 'Full screen on or off. The F11 key does the same.' }),
  speak: A => ({ title: 'SPEAK  ·  ' + (A.settings.get('voiceSpeak') !== false ? 'ON' : 'OFF'), help: 'Voice commands are confirmed by voice (lit) or in writing only. ASK AI still reads its answer aloud; it has its own QUIET key.' }),
  talk: A => ({ title: 'TALK', help: 'Speak to the radio: press, wait for "Speak now", and say what you want in your own words. The receiver is quiet while you speak. The T key does the same. Press again to cancel. For a signal on the band use ASK AI.' }),
  askai: A => ({ title: 'ASK AI', help: 'What is that signal? Leave the dial still for four seconds: the program measures the sound, and the AI says what it could be. The answer opens on the left. The A key does the same. Sound and measurements go to Google. It only listens: it cannot tune or transmit.' }),
  asksay: A => ({ title: 'WHAT IS SAID?', help: 'Asks the AI to write down the words in the same piece of sound. Check callsigns yourself.' }),
  askquiet: A => ({ title: 'QUIET', help: 'Stops reading the answer aloud.' }),
  askclose: A => ({ title: 'CLOSE', help: 'Closes the answer.' }),
  setup: A => ({ title: 'SETTINGS', help: 'Opens all settings: radio, sound, display, RTTY, transmit protection, Pactor.' }),
};

export class FrontPanel {
  constructor(stage) {
    this.flat = true; this.quality = 0; this.dirty = false; this.buttons = {}; this.knobs = {}; this.leds = {}; this.pick = []; this.tftTex = {}; this.meterTex = {};
    stage.innerHTML = `<div id="wrap"><section id="rig">
<header><span id="hd1"></span><strong class="brand">HF-9000<em>PH</em></strong><small id="tagline">UNIVERSAL HF TRANSCEIVER CONSOLE<b id="ver">VERSION ${VERSION.toUpperCase()}</b></small><div class="grille"></div><div class="rrow" id="hd2"></div><div class="rrow" id="hd3"></div></header>
<aside><canvas width="1216" height="628" id="meter"></canvas><div class="rrow" id="meterRow"></div><div class="rgrid" id="switches"></div><div class="rrow" id="txRow"></div></aside>
<article><div id="lcd"><div id="bar" class="rrow"><span id="state"></span><span id="model"></span><span id="utc"></span></div>
<div class="rrow" id="frow"><div id="freq"></div><div id="rtune"><canvas id="rcross" width="176" height="176"></canvas><div><b id="rt_tuned"></b><span id="rt_db"></span></div></div><div id="fent"><b>ENTER</b>FREQ</div><div class="rcol" style="gap:8px"><b class="accent" id="mainmode"></b><span id="other"></span></div></div>
<div class="rrow" id="status"><span id="band"></span><span id="filter"></span><span id="offset"></span><span id="step"></span></div><div id="source"></div>
<canvas id="scope" width="1454" height="440"></canvas><div id="rtext"><div></div></div><div id="modes"></div></div><div class="rrow" id="soft"></div></article>
<aside><div class="rgrid" id="bands"></div><div class="rrow"><div id="vfo"></div><div class="rcol" style="height:291px;width:108px" id="vkeys"></div></div><div class="rrow" id="tkeys"></div></aside>
<footer id="controls"></footer><div id="credit">DJ0CU</div></section></div>`;
    this.rig = stage.querySelector('#rig'); this.stage = stage; const $ = id => this.rig.querySelector('#' + id); this.$ = $;
    const B = (where, id, label, cls = '') => { const b = el(`<button type="button" tabindex="-1" class="${cls}"></button>`); b.textContent = label; b.dataset.id = id; $(where).append(b); this.buttons[id] = { el: b, press: 0, label }; return b; };
    this.B = B;
    B('hd1', 'power', '⏻').id = 'power';
    B('hd2', 'iqband', 'I/Q BAND'); B('hd2', 'dual', 'DUAL RX'); B('hd2', 'expand', 'EXPAND');
    B('hd3', 'voice', 'VOICE'); B('hd3', 'tips', 'TIPS'); B('hd3', 'clicks', 'CLICKS'); B('hd3', 'speak', 'SPEAK'); B('hd3', 'cat', 'CONNECT', 'gold'); B('hd3', 'setup', 'SETTINGS'); B('hd3', 'fs', '⛶');
    B('meterRow', 'meter', 'METER'); B('meterRow', 'audio', 'AUDIO'); B('meterRow', 'mute', 'MUTE');
    for (const [id, l] of [['att', 'ATT'], ['pre', 'PRE'], ['agc', 'AGC'], ['nb', 'NB'], ['nr', 'NR'], ['anf', 'ANF'], ['moni', 'MON'], ['rit', 'RIT'], ['xit', 'XIT'], ['split', 'SPLIT'], ['vox', 'VOX'], ['bkin', 'BK-IN'], ['tuner', 'TUNER'], ['notch', 'NOTCH'], ['nar', 'NAR'], ['listen', 'LISTEN']]) B('switches', id, l);
    B('txRow', 'txen', 'TX ENABLE', 'gold'); B('txRow', 'ptt', 'PTT').id = 'ptt'; B('txRow', 'stop', 'STOP / RX', 'red').id = 'stop';
    for (const [id, l] of [['modes', 'MODE'], ['scope', 'SCOPE'], ['ssb', 'SSB'], ['cw', 'CW'], ['digi', 'DIGI'], ['pactor', 'WINLINK'], ['mrcl', 'MEM'], ['log', 'LOG'], ['diag', 'CAT']]) B('soft', id, l);
    for (const b of ['160', '80', '60', '40', '30', '20', '17', '15', '12', '10', '6']) B('bands', 'band:' + b, b + 'm'); B('bands', 'gen', 'GEN');
    B('vkeys', 'talk', 'TALK', 'gold'); for (const [id, l] of [['vfoAB', 'A / B'], ['aeqb', 'A = B'], ['swap', 'A ↔ B'], ['lock', 'LOCK'], ['step', 'STEP'], ['keypad', 'FREQ']]) B('vkeys', id, l);
    for (const m of ['LSB', 'USB', 'CW', 'CW-R', 'DATA', 'RTTY', 'RADE', 'CITO']) B('tkeys', 'mode:' + m, m === 'RADE' ? 'FREEDV' : m);
    for (const [id, label] of KNOBS) {
      const box = el(`<div><small>${label}</small><div class="dial"><i></i></div><output></output></div>`); $('controls').append(box);
      const d = box.children[1]; d.dataset.knob = id; this.knobs[id] = { el: d, hand: d.firstChild, out: box.lastChild, target: 0, angle: 0, box };
    }
    $('controls').append(el('<div style="width:60px"><small>PHONES</small><i class="socket"></i><i class="socket"></i><small>MIC</small></div>'));
    for (const x of [12, 1579]) for (const y of [16, 751]) this.rig.append(el(`<i class="screw" style="left:${x}px;top:${y}px"></i>`));
    for (const side of ['left', 'right']) this.rig.append(el(`<div style="position:absolute;top:80px;${side}:8px;width:20px;height:480px" class="holes"></div>`));
    this.tftCanvas = $('scope'); this.meterCanvas = $('meter'); $('vfo').dataset.knob = 'vfo';
    this.knobs.vfo = { el: $('vfo'), target: 0, angle: 0 }; this.makeDial($('vfo'));
    this.fit = this.fit.bind(this); addEventListener('resize', this.fit); this.fit();
  }
  /* the parts of the 3D panel's interface that have nothing to do here */
  setQuality(q) { this.quality = q; } signature() { return ''; } render() { } trackOverlays() { }
  /** the meter is drawn in the screen's own pixels: a bigger picture squeezed to fit looked jagged */
  sizeMeter(z) { const c = this.meterCanvas; if (!c) return; const k = z * (devicePixelRatio || 1), w = Math.round(286 * k), h = Math.round(139 * k); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; const m = this.app && this.app.meter; if (m) { m.drawKey = m.faceKey = ''; } } }
  fit() { const z = Math.min(innerWidth * .97 / 1620, innerHeight * .95 / 866); this.rig.style.transform = `scale(${z})`; this.sizeMeter(z); this.rig.parentNode.style.cssText = `width:${1620 * z}px;height:${866 * z}px`; }

  /* the main dial: the only 3D object, drawn again only when it turns */
  makeDial(host) {
    const can = document.createElement('canvas'), g = can.getContext('2d'); can.width = can.height = 900; g.translate(450, 450); host.append(can);
    for (let i = 0; i < 100; i++) { g.rotate(Math.PI / 50); g.fillStyle = i % 5 ? '#939aa0' : 'white'; g.fillRect(-1.7, -445, 3.4, i % 5 ? 10 : 21); }
    try {
      const r = new T.WebGLRenderer({ powerPreference: 'high-performance', alpha: true, antialias: true }), s = new T.Scene(), cam = new T.OrthographicCamera(-1.18, 1.18, 1.18, -1.18, .1, 10);
      r.outputColorSpace = T.LinearSRGBColorSpace; cam.position.set(0, 0, 4); r.setSize(840, 840, false); host.append(r.domElement);
      const shape = new T.LatheGeometry([[0, -.22], [.96, -.22], [1, -.18], [1, .09], [.97, .145], [.925, .16], [.88, .18], [.865, .2], [.86, .24], [.79, .27], [.73, .27], [.7, .26], [0, .26]].map(p => new T.Vector2(...p)), 256); shape.rotateX(Math.PI / 2);
      const body = new T.Group(); s.add(body); body.add(new T.Mesh(shape, new T.ShaderMaterial({ vertexShader: DIAL_V, fragmentShader: DIAL_F })));
      this.renderer = r; let old; this.turnDial = a => { if (a !== old) { old = a; body.rotation.z = a; r.render(s, cam); this.dialDraws = (this.dialDraws || 0) + 1; } };
    } catch (e) {   // no WebGL: a drawn dial
      const k = el('<div class="plainDial"></div>'); host.append(k); this.renderer = { domElement: k, getContext() { throw e; } }; this.turnDial = a => { k.style.transform = `rotate(${-a}rad)`; };
    }
  }

  /* ---------------- pointer, wheel, tips ---------------- */
  bind(A) {
    this.app = A; this.ask = new AskAI(A, this); const rig = this.rig, sc = this.tftCanvas, $ = this.$;
    this.stage.addEventListener('contextmenu', e => e.preventDefault());
    this.stage.addEventListener('mousedown', e => e.preventDefault());   // no focus frames, no text selection
    const blur = () => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); };   // a click on the panel leaves a text box, so the keys tune again
    const scopePt = e => { const b = sc.getBoundingClientRect(); return { x: (e.clientX - b.left) / b.width * A.tft.W, y: (e.clientY - b.top) / b.height * A.tft.H }; };
    const hit = e => {
      const t = e.target; let n;
      if ((n = t.closest('button[data-id]'))) return { ctl: { type: 'button', id: n.dataset.id } };
      if ((n = t.closest('[data-knob]'))) return { ctl: { type: 'knob', id: n.dataset.knob }, n };
      if ((n = t.closest('[data-pow]'))) return { ctl: { type: 'digit', id: +n.dataset.pow } };
      if ((n = t.closest('[data-mode]'))) return { ctl: { type: 'button', id: 'mode:' + n.dataset.mode } };
      if (t === sc) { const p = scopePt(e); return { ctl: { type: 'tft' }, p, uv: { x: p.x / A.tft.W, y: 1 - p.y / A.tft.H } }; }
      if (t === this.meterCanvas) return { ctl: { type: 'meter', id: 'meter' } };
      if (t.closest('#other')) return { ctl: { type: 'button', id: 'vfoAB' } };
      if (t.closest('#rtext')) return { ctl: { type: 'button', id: 'rttywin' } };
      if (t.closest('#rtune')) return { ctl: { type: 'button', id: 'rttycross' } };
      if (t.closest('#fent') || t.id === 'frow' || t.id === 'freq') return { ctl: { type: 'button', id: 'keypad' } };   // beside the digits: type a frequency
      if (t.closest('#state')) return { ctl: { type: 'button', id: 'cat' } };
      if (t.closest('#step')) return { ctl: { type: 'button', id: 'step' } };
      return null;
    };
    this.stage.addEventListener('pointerdown', e => {
      blur(); const h = hit(e); if (!h) { if (e.button === 0 && !e.target.closest('#lcd') && A.win.stack.length) A.win.closeTop(); return; }
      const { type, id } = h.ctl;
      if (type === 'meter') { const s = A.settings; A.sfx.play('button'); s.set('meterStyle', s.get('meterStyle') === 'digital' ? 'analogue' : 'digital'); return; }
      if (e.button === 2 && type === 'tft') { const f = A.tft.freqAt(h.p.x, h.p.y); if (f != null && A.spectrum.display) A.placeSub(f); return; }
      if (e.button !== 0) return;
      if (type === 'button') { if (id === 'cat' && e.target.closest('#state') && A.radio.connected) return; A.pressed = id; if (id === 'ptt') e.target.setPointerCapture(e.pointerId); A.press(id); this.afterPress(A, id); }
      else if (type === 'digit' && performance.now() - (this.digitT || -1e9) < 450) { this.digitT = -1e9; A.press('keypad'); }   // double click on the digits
      else if (type === 'digit') {
        this.digitT = performance.now(); const st = Math.min(100000, 10 ** id); A.settings.set('step', st); A.sfx.play('button');
        A.showTip('step', { title: 'STEP ' + stepTxt(st), help: 'The dial now moves this digit. Double-click, or press ENTER FREQ, to type a frequency.' }, e, 1800);
      } else if (type === 'knob') {
        h.n.setPointerCapture(e.pointerId); const b = h.n.getBoundingClientRect(), c = { x: b.left + b.width / 2, y: b.top + b.height / 2 }, rp = b.width / 2, d = Math.hypot(e.clientX - c.x, e.clientY - c.y), main = id === 'vfo';
        A.dragging = { id, c, rp, main, pid: e.pointerId, n: h.n, circ: d > rp * (main ? .12 : .35), a: Math.atan2(e.clientY - c.y, e.clientX - c.x), x: e.clientX - c.x, py: e.clientY - c.y, y: e.clientY, t: performance.now() };
      } else if (type === 'tft') {
        const f = A.tft.freqAt(h.p.x, h.p.y); if (f == null) return;
        if (!A.spectrum.display) return A.press('cat');   // nothing to tune to yet: the way to get a picture
        if (A.radio.state.lock || A.local.lock) return A.showTip('lock', 'LOCKED – press LOCK to tune', e);
        const f0 = A.radio.freq; A.spectrum.tuneTo(A.radio, A.spectrum.snapToSignal(A.radio, f)); A.sfx.play('detent');
        A.radio.logLine('info', null, `Band scope click: ${(f0 / 1e6).toFixed(6)} → ${(A.radio.freq / 1e6).toFixed(6)} MHz`);
      }
    });
    this.stage.addEventListener('pointermove', e => {
      const d = A.dragging;
      if (d) {
        if (e.pointerId !== d.pid) return;
        if (d.main) return this.turnMain(A, d, e);
        const now = performance.now(), dtm = Math.max(1, now - d.t); let deg;
        if (d.circ) {   // round the knob; near its centre the angle swings wildly, so there the movement is ignored
          const a = Math.atan2(e.clientY - d.c.y, e.clientX - d.c.x), r = Math.hypot(e.clientX - d.c.x, e.clientY - d.c.y); let da = a - d.a;
          if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; d.a = a;
          deg = r < d.rp * .3 || Math.abs(da) > Math.PI / 2 ? 0 : Math.max(-45, Math.min(45, da * 180 / Math.PI)); if (!deg) { d.t = now; return; }
        } else { deg = Math.max(-45, Math.min(45, (d.y - e.clientY) * 1.2)); d.y = e.clientY; }
        d.t = now; A.knobDelta(d.id, deg, Math.abs(deg) / dtm * 1000); return;
      }
      const h = hit(e); A.tft.cursor = h && h.p || null; A.tft.hoverDigit = h && h.ctl.type === 'digit' ? h.ctl.id : null;
      this.tip(A, h && h.ctl.type !== 'digit' ? h : null, e);
    });
    this.stage.addEventListener('pointerleave', () => { A.tft.cursor = null; A.tft.hoverDigit = null; A.tipKey = null; A.hideTip(); });
    const up = e => { if (A.dragging && A.dragging.main) { if (e.type === 'pointerup' && e.pointerId === A.dragging.pid) this.turnMain(A, A.dragging, e); } A.dragging = null; if (A.pressed === 'ptt') A.pttRelease(); A.pressed = null; };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    this.stage.addEventListener('wheel', e => {
      const h = hit(e); if (!h) return; e.preventDefault(); if (!e.deltaY) return; const dir = e.deltaY < 0 ? 1 : -1, { type, id } = h.ctl;
      if (type === 'knob') { const now = performance.now(), sp = this._wt ? 1000 / Math.max(8, now - this._wt) * 25 : 0; this._wt = now; A.knobDelta(id, id === 'vfo' ? dir * 3.6 : dir * (id === 'ritKnob' || id === 'multi' ? 15 : 6), sp); }
      else if (type === 'digit') { if (A.powered && !(A.radio.state.lock || A.local.lock)) { A.radio.tune(dir * 10 ** id); A.sfx.play('detent', .5); } }
      else if (type === 'tft') {
        const s = A.settings.get('spectrum'), lim = (v, a, b) => Math.max(a, Math.min(b, v));
        if (e.ctrlKey || e.altKey) { const fp = lim(Math.round(((s.floorPos ?? .2) + dir * .05) * 20) / 20, 0, .6); if (s.autoScope !== false) A.settings.patch('spectrum', { floorPos: fp }); else A.settings.patch('spectrum', { ref: lim((s.ref ?? -20) - dir * 2, -80, 20) }); }
        else if (e.shiftKey) A.settings.patch('spectrum', { pan: lim((s.pan || 0) - dir * .1, -1, 1) });
        else A.settings.patch('spectrum', { zoom: lim((s.zoom || 1) * (dir > 0 ? 1.25 : .8), 1, 32) });
      }
    }, { passive: false });
  }
  /** The main dial under the hand: every position the mouse reported since the last event counts, so a fast spin loses nothing. */
  turnMain(A, d, e) {
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : []; let turned = 0;
    for (const p of all.length ? all : [e]) {
      const x = p.clientX - d.c.x, y = p.clientY - d.c.y;
      if (!d.circ) { turned += (d.y - p.clientY) * 1.2; d.y = p.clientY; continue; }   // taken at the hub: up and down turns it
      if (Math.hypot(x, y) < d.rp * .06) continue;
      const a = Math.atan2(y, x); let da = a - d.a; da = Math.atan2(Math.sin(da), Math.cos(da)); const x0 = d.x, y0 = d.py; d.a = a; d.x = x; d.py = y;
      // straight across the hub is not half a turn: the frequency must not jump
      if (Math.abs(da) > 1 && x0 !== undefined && Math.abs(x0 * y - y0 * x) / Math.hypot(x - x0, y - y0) < d.rp * .15) continue;
      turned += da * 180 / Math.PI;
    }
    if (!turned) return;
    const now = performance.now(), dtm = Math.max(1, now - d.t); d.t = now;
    A.knobDelta('vfo', turned, Math.abs(turned) / dtm * 1000);
    this.turnDial(this.knobs.vfo.angle = this.knobs.vfo.target);   // shown at once, not at the next screen update
  }
  tip(A, h, e) {
    const own = h && h.ctl.type === 'button' && TIPS[h.ctl.id];
    if (!own) return A.hoverTip(h, e);
    if (A.settings.get('helpTips') === false) return A.hideTip();
    const key = 'button:' + h.ctl.id; if (key === A.tipKey) { if (document.getElementById('tip').style.display !== 'none') A.placeTip(e); return; }
    A.tipKey = key; A._tipBelow = false; A.showTip(key, own(A), e, 7000);
  }
  afterPress(A, id) { if (TIPS[id]) { if (!['nar', 'iqband', 'agc'].includes(id)) A.hideTip(); return; } A.refreshTipAfterPress({ type: 'button', id }); }

  /* buttons that only this panel has; every action uses the same functions as the 3D panel's buttons */
  special(id, A) {
    const s = A.settings, st = A.radio.state;
    switch (id) {
      case 'agc': { const rt = A.ctlRoute('agcF'); if (rt === 'none') return A.flashUnsupported('agcF'); const cur = rt === 'radio' ? st.agc : A.local.agc, next = { F: 'M', M: 'S', S: rt === 'local' ? 'off' : 'F' }[cur] || 'F'; return next === 'off' ? A.localButton('agcS') : rt === 'radio' ? A.radio.setControl('agc' + next, true) : A.localButton('agc' + next); }
      case 'ssb': return A.win.open('ssb');
      case 'nar': { if (/^(LSB|USB)$/.test(st.mode)) { const f = s.get('ssb'); s.patch('ssb', { on: !f.on }); A.syncKnobs(true); return A.toast(f.on ? 'SSB filter off: as the radio sends it' : 'SSB filter on: ' + (f.hi - f.lo) + ' Hz', 'info', 1800); } const on = !s.get('audio').bp, cw = /^CW/.test(st.mode); s.patch('audio', { bp: on, bpCenter: cw ? s.get('cw').pitch : 1500 }); A.audio.applyFilters(); return A.toast('Narrow filter ' + (on ? 'on: ' + Math.round(s.get('audio').bpWidth) + ' Hz' : 'off'), 'info', 1800); }
      case 'listen': return A.audio.source === 'none' ? A.quickSound() : A.win.connectDialog('sound');
      case 'iqband': if (!A.radio.profile.caps.iq) return A.toast('The ' + A.radio.profile.name + ' does not send I/Q over USB', 'info'); return A.setIqMode(!s.get('audio').iq);
      case 'expand': return this.expand(A, !this.wide);
      case 'modes': return this.modeWindow(A);
      case 'rttywin': return A.rttyMode(true);
      case 'rttycross': return A.rttyCentre();
      case 'gen': return A.win.open('keypad');
      case 'diag': return A.win.open('settings', 'diag');
      case 'setup': return A.win.open('settings');
      case 'fs': return A.fullscreen();
    }
  }
  expand(A, on) { this.wide = on; this.rig.classList.toggle('scopeWide', on); this.fitScope(A); }
  /** the drawing size of the scope follows its size on the panel: EXPAND, and the RTTY text below it */
  fitScope(A) { const r = this.rtOn, w = this.wide; A.tft.resize(w ? 2320 : 1454, w ? (r ? 314 : 520) : r ? 303 : 440); A.spectrum.dirty = true; A.spectrum.newLines = 0; }
  /* RTTY in the display: tuning cross beside the frequency, decoded text scrolling below the waterfall */
  rttyShow(A) {
    const R = A.rtty, on = R.active && A.powered; if (on !== !!this.rtOn) { this.rtOn = on; this.rig.classList.toggle('rttyOn', on); this.fitScope(A); this._rt = null; this.xr = 0; if (on && !this._rtl) { this._rtl = 1; R.addEventListener('text', () => { this._rt = null; }); } }
    if (!on) return; const now = performance.now(), box = this.$('rtext').firstChild;
    if (this._rt == null && now - (this._rtT || 0) > 120) {   // new letters, eight times a second at most
      this._rtT = now; let t = R.text.slice(-6).map(x => x.s).join('').slice(-900).replace(/\r/g, '').replace(/[ \t]*\n\s*/g, '\n').replace(/^\n/, '').slice(-420); this._rt = t;
      box.className = t ? '' : 'dim'; box.textContent = t || 'RTTY ' + R.cfg.baud + ' Bd / ' + R.cfg.shift + ' Hz – listening. Click a signal on the scope.\nClick here for the RTTY window (transmit, macros, settings).';
    }
    const tx = R.tx.on || R.tx.tune, d = R.offTune; if (now - (this._rdT || 0) > 250) { this._rdT = now;
      this.put('rt_tuned', tx ? 'TX' : d == null ? 'TUNE' : Math.abs(d) <= 10 ? 'TUNED' : (d > 0 ? '▲ ' : '▼ ') + Math.abs(d) + ' Hz'); this.put('rt_db', tx ? '' : R.level > 1e-5 ? Math.max(0, Math.round(R.snr)) + ' dB' : 'no sound');
      const c = d == null ? '' : Math.abs(d) <= 10 ? 'ok' : 'off'; if (c !== this._rc) { this._rc = c; this.$('rt_tuned').className = c; } }
    // the cross: every sample since the last picture, over a slowly fading screen
    const X = R.cross, g = this._xg || (this._xg = this.$('rcross').getContext('2d')), W = 176, M = W / 2;
    g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(2,9,8,.16)'; g.fillRect(0, 0, W, W); g.strokeStyle = 'rgba(120,190,170,.28)'; g.lineWidth = 1; g.beginPath(); g.moveTo(M, 6); g.lineTo(M, W - 6); g.moveTo(6, M); g.lineTo(W - 6, M); g.stroke();
    if (!X || tx) { this.xr = X ? X.w : 0; return; }
    let i = this.xr; const n = ((X.w - i) & 4095) >> 1; if (n > 1200) i = (X.w - 2400) & 4095; if (n < 2) return;
    g.globalCompositeOperation = 'lighter'; g.strokeStyle = 'rgba(70,255,150,.2)'; g.lineWidth = 1.6; g.lineJoin = 'round';   // short strokes that add up: bright where the beam dwells, dim where it only passes
    const px = k => M + X.xy[k] * 78, py = k => M - X.xy[k + 1] * 78, end = (X.w - 2) & 4095;
    while (i !== end) { g.beginPath(); g.moveTo(px(i), py(i)); for (let c = 0; c < 11 && i !== end; c++) { i = (i + 2) & 4095; g.lineTo(px(i), py(i)); } g.stroke(); }
    this.xr = end;
  }
  modeWindow(A) {
    const w = A.win.frame('modes', 'MODE', `<div class="bigmodes">${MODES_BIG.map((row, i) => `<h3>${i ? 'Data and digital voice' : 'Voice and Morse'}</h3><div>${row.map(m => { const s = A.buttonState('mode:' + m); return `<button data-m="${m}" class="${s.on ? 'on' : ''}" ${s.enabled ? '' : 'disabled'}>${m === 'RADE' ? 'FREEDV' : m}</button>`; }).join('')}</div>`).join('')}</div>`);
    w.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { A.win.close('modes'); A.press('mode:' + b.dataset.m); });
  }

  /* ---------------- what is shown, 30 times a second at most; the page is touched only where something changed ---------------- */
  put(id, t) { const n = this.$(id); if (n._t !== t) { n._t = t; n.textContent = t; } }
  update(A) {
    const V = this.knobs.vfo; V.angle = V.target; this.turnDial(V.angle);
    for (const id in this.knobs) { const k = this.knobs[id]; if (!k.hand) continue; k.angle = k.target; const a = Math.round(-k.angle * 1800 / Math.PI) / 10; if (a !== k.shown) { k.shown = a; k.hand.style.transform = `rotate(${a}deg)`; } }
    const now = performance.now(); if (now - (this.upT || 0) < 32 && !/[?&]test/.test(location.search)) return; this.upT = now;
    const r = A.radio, st = r.state, s = A.settings, ph = A.tx.phase, pw = A.powered, au = s.get('audio'), rade = A.rade.active, rtty = A.rtty.active, cito = A.cito.active;
    this.look(s);
    // buttons
    for (const [id, o] of Object.entries(this.buttons)) {
      let S = id === 'agc' ? { on: A.ctlRoute('agcF') === 'radio' ? !!st.agc : A.local.agc !== 'off', enabled: A.ctlRoute('agcF') !== 'none' }
        : id.startsWith('ask') ? this.ask.lamp(id) : id === 'nar' ? { on: narrow(A), enabled: true } : id === 'listen' ? { on: A.audio.source !== 'none', enabled: true }
        : id === 'iqband' ? { on: au.iq, enabled: !!r.profile.caps.iq } : id === 'expand' ? { on: this.wide, enabled: true }
        : id === 'gen' ? { on: !bandOf(r.freq), enabled: true } : id === 'ptt' ? { on: false, enabled: A.tx.armed } : A.buttonState(id);
      if (!pw && id !== 'power') S = { on: false, enabled: false };
      const cls = (S.on ? 'on ' : '') + (S.enabled ? '' : 'off ') + (S.on && ['mute', 'lock', 'stop', 'tuner'].includes(id) ? 'hot ' : '') + (S.on && id === 'txen' ? 'arm ' : '') + (id === 'ptt' ? (ph === 'tx' || ph === 'tx-ext' ? 'tx ' : ph !== 'rx' ? 'pending ' : S.enabled ? 'ready ' : '') : '');
      if (cls !== o.cls) { o.cls = cls; o.el.className = o.base === undefined ? (o.base = o.el.className) + ' ' + cls : o.base + ' ' + cls; }
      const lab = id === 'agc' ? { F: 'FAST', M: 'MID', S: 'SLOW' }[A.ctlRoute('agcF') === 'radio' ? st.agc : A.local.agc] || 'AGC' : id === 'tuner' && r.profile.caps.tuneKey ? (A.tx.tuning ? 'TUNE ' + A.tx.tuneLeft : 'TUNE') : id === 'expand' ? (this.wide ? 'COMPACT' : 'EXPAND') : id === 'ptt' ? (ph === 'tx' || ph === 'tx-ext' ? 'TX' : ph !== 'rx' ? '…' : 'PTT') : o.label;
      if (lab !== o.lab) { o.lab = lab; o.el.textContent = lab; }
    }
    // knob readouts
    for (const [id] of KNOBS) {
      const k = this.knobs[id]; let t, off = !pw;
      if (id === 'ritKnob') { off = off || !(r.supports('rit') || r.supports('xit')); t = off ? '—' : (st.ritOffset > 0 ? '+' : '') + (st.ritOffset || 0) + ' Hz'; }
      else if (id === 'multi') t = fmt(st.vfo === 'A' ? st.freqB : st.freqA);
      else { const d = A.knobDef(id), rt = A.ctlRoute(id); off = off || rt === 'none'; t = off ? '—' : d.fmt(A.knobVals[id] ?? d.get()); }
      if (t !== k.t) { k.t = t; k.out.textContent = t; } if (off !== k.off) { k.off = off; k.el.classList.toggle('off', off); }
    }
    // display
    const b = st.vfo === 'B', f = b ? st.freqB : st.freqA, o = b ? st.freqA : st.freqB;
    this.digits(A, f);
    const tx = ph === 'tx' || ph === 'tx-ext', state = !pw ? 'STANDBY' : tx ? 'TX' : ph !== 'rx' ? 'PENDING' : r.connected ? (r.status === 'CONNECTED' ? 'RX' : r.status) : r.status;
    this.put('state', state); const sc = tx ? 'tx' : ph !== 'rx' ? 'pending' : r.connected && r.status === 'CONNECTED' ? 'rx' : r.connected ? 'pending' : 'offl'; if (sc !== this._sc) { this._sc = sc; this.$('state').className = sc; }
    this.put('model', r.profile.name + (st.identity ? '  ' + st.identity : '')); const d = new Date();
    this.put('utc', (s.get('operator').call || '') + '   ' + d.toISOString().slice(11, 19) + ' Z  /  ' + d.toTimeString().slice(0, 5) + ' LT');
    this.put('mainmode', st.vfo + ' • ' + (rade ? A.rade.name + ' ' : '') + (rtty ? 'RTTY' : cito ? 'CITO' : st.mode + (st.filter && !rade ? ' ' + st.filter : ''))); this.put('other', (b ? 'A ' : 'B ') + fmt(o));
    const band = bandOf(f); this.put('band', (band ? band.label : 'GEN') + (st.split ? '  SPLIT' : '') + (st.lock || A.local.lock ? '  LOCK' : ''));
    this.put('filter', /^(LSB|USB)$/.test(st.mode) ? (s.get('ssb').on ? 'SSB FILTER ' + (s.get('ssb').hi - s.get('ssb').lo) + ' Hz' : 'WIDE') : au.bp ? 'NAR ' + Math.round(au.bpWidth) + ' Hz' : 'WIDE');
    const sub = A.subInfo();
    this.put('offset', A.tx.tuning ? 'TUNE   SWR ' + (tx && st.swr != null ? st.swr.toFixed(2) : '–') + '   ' + (tx && st.po != null ? st.po.toFixed(1) + ' W' : '') : [st.rit ? 'RIT ' + (st.ritOffset > 0 ? '+' : '') + st.ritOffset : '', st.xit ? 'XIT ' + (st.ritOffset > 0 ? '+' : '') + st.ritOffset : '', st.vd != null ? st.vd.toFixed(1) + ' V' : '', A.tx.armed ? 'TX ENABLED' : ''].filter(Boolean).join('   '));
    this.put('step', 'STEP ' + stepTxt(s.get('step')));
    const v = A.tft.view; this.put('source', [A.spectrum.sourceLabel, A.spectrum.display && v ? ((v.fHi - v.fLo) / 1000).toFixed(1) + ' kHz wide' : '', A.spectrum.frozen ? 'FROZEN' : '', sub && sub.dual ? (sub.ok ? 'DUAL RX: ' + sub.vfo : 'VFO ' + sub.vfo + ' OUTSIDE – RIGHT-CLICK A SIGNAL') : '', rade ? A.rade.statusText : '', A.local.mute ? 'MUTED' : ''].filter(Boolean).join('   /   '));
    this.rttyShow(A);
    this.modeList(A, rade ? 'RADE' : rtty ? 'RTTY' : cito ? 'CITO' : st.mode);
  }
  look(s) {
    const br = s.get('bright'), key = s.get('theme') + JSON.stringify(br); if (key === this._look) return; this._look = key; const st = this.rig.style, root = document.documentElement.style, tint = TINT[s.get('theme')] || TINT.icy;
    root.setProperty('--ice', tint); for (const [k, v] of [['--digits', br.digits], ['--key', br.buttons], ['--screen', br.tft], ['--led', br.leds]]) st.setProperty(k, v);
    this.$('lcd').style.background = `linear-gradient(145deg, ${tint}20, #04090d 55%, #090f13)`; this._digits = null;
  }
  digits(A, f) {
    const s = A.settings, style = s.get('digitStyle') || 'font', low = s.get('lowDigits') || 'normal', str = fmt(f), key = [str, style, low, A.tft.hoverDigit, s.get('theme')].join('|');
    if (key === this._digits) return; const host = this.$('freq'), n = str.length, tint = TINT[s.get('theme')] || TINT.icy;
    if (!this._digits || host.dataset.style !== style || host.childNodes.length !== n) {
      host.dataset.style = style; host.innerHTML = ''; let p = str.replace(/\D/g, '').length;
      for (const ch of str) { const e = document.createElement(ch === '.' ? 'b' : 'span'); if (ch === '.') e.textContent = '.'; else { e.dataset.pow = --p; if (style !== 'font') { const c = document.createElement('canvas'); c.width = 88; c.height = 148; e.append(c); } } host.append(e); }
    }
    this._digits = key; let lead = true;
    [...str].forEach((ch, i) => {
      if (ch === '.') return; const e = host.childNodes[i], pow = +e.dataset.pow; if (ch !== '0') lead = false;
      if (e._c !== ch) { e._c = ch; if (style === 'font') e.textContent = ch; else { const c = e.firstChild, q = c.getContext('2d'); q.clearRect(0, 0, 88, 148); lcdDigit(q, style, ch, 6, 12, 74, 124, tint, .09); } }
      const cls = (lead && pow > 6 ? 'lead ' : '') + (pow < 2 && low === 'dim' ? 'dim ' : '') + (pow < 2 && low === 'hide' ? 'hide ' : '') + (pow === A.tft.hoverDigit ? 'hov' : ''); if (e.className !== cls) e.className = cls;
    });
  }
  modeList(A, cur) {
    const r = A.radio, caps = r.profile.caps.modes || [], key = r.profileId + cur; if (key === this._ml) return; this._ml = key;
    const item = m => `<span data-mode="${m}" class="${m === cur ? 'on' : ''}">${m === 'RADE' ? 'FREEDV' : m}</span>`;
    this.$('modes').innerHTML = caps.filter(m => m !== 'RTTY').map(item).join('') + '<i>PC MODES</i>' + ['RTTY', 'RADE', 'CITO'].map(item).join('');
  }
}
const DIAL_V = `varying vec3 pos;varying vec2 uv0;void main(){pos=position;uv0=(modelMatrix*vec4(position,1.)).xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const DIAL_F = `varying vec3 pos;varying vec2 uv0;
 void main(){float r=length(pos.xy),a=atan(uv0.y,uv0.x),b=atan(pos.y,pos.x);
 float spec=pow(abs(cos(a+.77)),12.)+.56*pow(abs(cos(a-.31)),22.)+.37*pow(abs(cos(a-1.6)),9.);
 float l=.21+.205*spec+.068*uv0.y+.013*cos(r*653.);
 if(r<.666)l+=.08*smoothstep(.57,.663,r)+.026*cos(2.*b+.35);
 if(r>.662&&r<.675)l=.22+.55*spec+.22*sin(a-.73);
 if(r>.68)l=.095+.045*spec+.035*uv0.y;
 if(r>.73){float k=cos(b*148.+r*111.)+cos(b*148.-r*111.);l=.09+.067*k+.085*spec+.05*uv0.y;}
 if(r>.87&&r<.93)l=.34+.55*spec+.075*sin(r*450.);
 if(r>.93)l=.08+.034*cos(b*168.)+.08*spec;
 if(abs(r-.69)<.007||abs(r-.726)<.005)l=.025;
 if(r>.959)l+=.1*sin(a-.55);
 vec2 p=pos.xy-vec2(.35,-.3);float d=length(p);
 if(d<.207)l=.056+.15*dot((mat2(cos(b-a),-sin(b-a),sin(b-a),cos(b-a))*p),vec2(.9,-1.))+.13*smoothstep(.135,.202,d);
 if(abs(d-.205)<.006)l=.1-.61*p.y;
 if(abs(d-.215)<.004)l=.025;
 if(r<.664)l+=.013*fract(sin(dot(floor(pos.xy*750.),vec2(23.13,78.43)))*12837.);
 gl_FragColor=vec4(l*.96,l,l*1.065,1.);}`;
