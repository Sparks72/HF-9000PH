/* ==========================================================================
   G4ADF HF-9000PH – Universal HF Transceiver Console
   Designed by DJ0CU
   Application controller: wires the managers together and handles every
   interaction with the front panel (mouse, wheel, keyboard, touch).
   ========================================================================== */
import { Rade, freedvBands, radeSideband } from './dsp/rade.js';
import * as T from 'three';
import { SettingsManager } from './settings.js';
import { RadioManager } from './radio/manager.js';
import { TransmitProtection } from './radio/tx.js';
import { BANDS, bandOf, STEPS, MODES, clamp } from './radio/common.js';
import { FrontPanel } from './ui/panel.js';
import { TFTRenderer } from './ui/tft.js';
import { MeterManager, METER_FNS } from './ui/meter.js';
import { AudioEngine, TxAudio, afDb } from './dsp/audio.js';
import { SpectrumAnalyser } from './dsp/spectrum.js';
import { SoundEffects } from './dsp/sfx.js';
import { MemoryManager, LogbookManager } from './store.js';
import { Windows } from './ui/windows.js';
import { tipFor, knobLine } from './ui/tips.js';
import { VoiceControl } from './voice/voice.js';
import { VERSION } from './version.js';
import { RttyModem } from './dsp/rtty.js';
import { BaudotEncoder, codesToItems, B_LTRS } from './rtty/dsp.js';
import { openRttyWindow } from './ui/rttywin.js';
import { CitoLink } from './dsp/cito.js';
import { openCito } from './ui/citowin.js';

/* recent errors, for the problem report (Settings → Diagnostics) */
window.__hfErrors = window.__hfErrors || [];
const noteErr = t => { const a = window.__hfErrors; a.push(new Date().toISOString().slice(11, 19) + '  ' + t); if (a.length > 60) a.shift(); };
window.addEventListener('error', e => noteErr((e.message || 'error') + (e.lineno ? ' (line ' + e.lineno + ')' : '')));
/* STEP RECORDER (3.24): the last 25 actions are kept in the browser. If the page stops responding, the next start shows
   them and they go into the problem report – so a freeze that cannot be repeated at the author's desk can still be found. */
const CRUMB_KEY = 'hf9000ph-steps';
const crumbs = (() => { try { return JSON.parse(localStorage.getItem(CRUMB_KEY) || '{}'); } catch (e) { return {}; } })();
const lastRun = crumbs.steps && crumbs.steps.length && !crumbs.clean ? { steps: crumbs.steps.slice(), start: crumbs.start } : null;   // the previous session did not close normally (a copy: crumbs is reused below)
const crumbSave = () => { try { localStorage.setItem(CRUMB_KEY, JSON.stringify(crumbs)); } catch (e) { } };
crumbs.steps = []; crumbs.clean = false; crumbs.start = new Date().toISOString(); crumbSave();
window.__hfBusy = 0;   // milliseconds spent in the HF-9000PH's own code (frames, buttons, windows, tabs)
const LOG = (...a) => console.info('%c[HF-9000PH]', 'color:#e8a030;font-weight:bold', ...a);
window.__hfStep = t => { LOG(t); crumbs.steps.push(new Date().toTimeString().slice(0, 8) + '  ' + t); if (crumbs.steps.length > 25) crumbs.steps.shift(); crumbs.alive = Date.now(); crumbSave(); };
addEventListener('pagehide', () => { crumbs.clean = true; crumbSave(); const A = window.HF; if (A && A.tx && (A.tx.tuning || A.cito && A.cito.keyed)) A.tx.ptt(false); if (A && A.cito && A.cito.ssBack != null) A.radio.send(A.radio.driver.setSource(A.cito.ssBack)); });   // closing the page: key up, and the QMX gets its own sound source back
if (lastRun) noteErr('LAST SESSION ENDED WITHOUT CLOSING (stuck or crashed?) – its last steps: ' + lastRun.steps.slice(-10).join('  |  '));
// Chrome's own account of every long pause: how much was this page's scripts, and how much its layout and drawing
try { new PerformanceObserver(l => { for (const e of l.getEntries()) { let js = 0, top = null; for (const x of e.scripts) { js += x.duration; if (!top || x.duration > top.duration) top = x; }
  const draw = e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0;
  if (e.duration > 1500) LOG('Long pause measured by Chrome: ' + (e.duration / 1000).toFixed(1) + ' s – this page\'s scripts ' + (js / 1000).toFixed(2) + ' s' + (top ? ' (longest: ' + (top.invoker || top.sourceFunctionName || '?') + ')' : '') + ', layout and drawing ' + (draw / 1000).toFixed(2) + ' s'); } }).observe({ type: 'long-animation-frame', buffered: true }); } catch (e) { }
{ let tick = performance.now(), busy0 = 0; setInterval(() => { const now = performance.now(), gap = now - tick, own = window.__hfBusy - busy0; tick = now; busy0 = window.__hfBusy;
  if (gap > 1500) {
    const msg = 'Page stuck for ' + (gap / 1000).toFixed(1) + ' s – the HF-9000PH\'s own code used ' + (own / 1000).toFixed(2) + ' s of it' + (own < gap * .3 ? ' (the rest was outside the HF-9000PH: an extension such as Dragon, other tabs, or the graphics card)' : '') + '. Just before: ' + (crumbs.steps.slice(-3).join('  |  ') || '(start)');
    console.warn('[HF-9000PH] ' + msg); if (gap > 3000) noteErr(msg);
  } }, 500); }
window.addEventListener('unhandledrejection', e => noteErr('Unhandled: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));

const $ = id => document.getElementById(id);
// buttons the computer can do itself on the radio's USB receive audio when the radio cannot
const LOCAL_BUTTONS = ['nb', 'nr', 'anf', 'agcF', 'agcM', 'agcS', 'moni', 'mute', 'notch', 'lock'];
const TEST = /[?&]test/.test(location.search);

class App {
  constructor() {
    this.settings = new SettingsManager();
    this.radio = new RadioManager(this.settings);
    this.sfx = new SoundEffects(this.settings);
    this.audio = new AudioEngine(this.settings); this.txAudio = new TxAudio(this.settings);
    this.spectrum = new SpectrumAnalyser(this.audio, this.settings); this.spectrum.app = this;
    this.txAudio.rx = this.audio;
    this.rtty = new RttyModem(this);   // RTTY (decoders and AFSK from RTTY Station for QMX), started with the RTTY mode button
    this.rade = new Rade(this);   // FreeDV (RADE V2 and V1), started the first time FREEDV is chosen
    this.radio.iqWanted = !!this.settings.get('audio').iq;   // put the radio back into I/Q mode when it connects
    // version 1.9: the old I/Q wording invited ticking it for an ordinary QMX, which silences the speakers – reset it once
    if (!this.settings.get('iqReset19')) { this.settings.patch('audio', { iq: false }); this.settings.set('iqReset19', true); }
    this.audio.addEventListener('source', () => { delete this.knobVals.af; this.audio.setLocalAf(this.audio.source !== 'none' ? (this.settings.get('pcVol') ?? .5) : .5); });
    this.audio.onOutput = id => { this.sfx.setSink(id); this.rade.setSpeakerSink(id); }; const o0 = this.settings.get('audio').outId; if (o0) this.sfx.setSink(o0);
    this.mem = new MemoryManager(); this.log = new LogbookManager(); this.voice = new VoiceControl(this);
    this.tx = new TransmitProtection(this.radio, this.settings, (m, k) => this.toast(m, k));
    this.powered = true; this.knobVals = {}; this.local = { mute: false, notch: false, lock: false, nb: false, nr: false, anf: false, agc: 'off', moni: false };
    this.panel = new FrontPanel($('stage'), { test: TEST });
    this.settings.addEventListener('change', () => { if (this.panel) this.panel.dirty = true; });   // a look setting changed: draw the panel again
    const ctx = { radio: this.radio, settings: this.settings, spectrum: this.spectrum, tx: this.tx, rade: this.rade, rtty: this.rtty, powered: () => this.powered };
    this.tft = new TFTRenderer(this.panel.tftCanvas, ctx);
    this.meter = new MeterManager(this.panel.meterCanvas, ctx); this.meter.app = this;
    this.win = new Windows(this);
    this.pttSeq = 0; this.pttWait = this.iqAway = false;
    this.cito = new CitoLink(this);   // 4.26: Cito, started with the CITO mode button
    this.radio.driver.onScope = d => this.spectrum.nativeFrame(d);
    this.radio.addEventListener('profile', () => { this.radio.driver.onScope = d => this.spectrum.nativeFrame(d); this.syncKnobs(true); });
    this.radio.addEventListener('connected', () => { this.radio.driver.onScope = d => this.spectrum.nativeFrame(d); this.sfx.play('connect'); this.syncKnobs(true); this.startMic(); if (this.rade && this.rade.active) setTimeout(() => this.rade.applySideband(true), 600); });
    this.radio.addEventListener('disconnected', () => { this.sfx.play('disconnect'); const p = this.radio.serial.port; if (p && p.viaPtc) this.win.pactor.releasePtc(); });   // the radio's way was the modem: its port is free again too
    this.radio.addEventListener('lost', () => { this.sfx.play('warn'); this.toast('Connection to the radio lost', 'danger'); });
    this.radio.addEventListener('externalTune', () => this.saveBandState());
    this.tx.addEventListener('phase', e => { const cw = /^CW/.test(this.radio.state.mode); this.audio.setTxMute(e.detail !== 'rx', cw ? 60 : 300); /* 4.23: no relay sound in CW, it was heard as a thump after every dot */ if (e.detail === 'tx' && !cw) this.sfx.play('relay'); if (e.detail === 'rx' && !cw) this.sfx.play('relay', .7, 1.1);
      if (e.detail === 'tx' && /^(LSB|USB)$/.test(this.radio.state.mode) && !this.rade.active && !this.rtty.active && !this.cito.active && !this.ardop && this.settings.get('audio').txRoute && !this.txAudio.ready) this.toast('The PC microphone is not connected – press SSB', 'warn', 5000);
      this.txAudio.setActive(e.detail === 'tx' && !this.radio.state.mode.startsWith('CW') && !this.rade.active && !this.rtty.active && !this.cito.active && !this.ardop);   // in RADE / RTTY / CITO the modem audio goes to the radio, never the raw microphone
      if (e.detail === 'rx') this.iqReturn();
      if (e.detail === 'rx' && this.ardop && this.ardop.keyed) this.ardop.txLost();
      if (e.detail === 'rx' && this.rade.tx.on && !this.rade.tx.ending) this.rade.abort();
      if (e.detail === 'rx' && ((this.rtty.tx.on && !this.rtty.tx.ending) || this.rtty.tx.tune)) this.rtty.abort(); });   // STOP, ESC, no confirmation: the RTTY tones stop too
    this.radio.addEventListener('state', () => { if (this.radio.state.tx && /^CW/.test(this.radio.state.mode)) this.audio.keying(); });
    this.audio.addEventListener('cw', e => this.win.cwUpdate(e.detail));
    this.bindPointer(); this.bindKeys();
    this.syncKnobs(true);
    // the first user gesture starts audio (browsers require it)
    const go = () => { this.sfx.init(); this.audio.start().then(() => { this.audio.cwConfig(this.settings.get('cw')); this.spectrum.applyConfig(); this.safeOutput(); }); };
    addEventListener('pointerdown', go, { once: true, capture: true }); addEventListener('keydown', go, { once: true, capture: true });
    console.info('%c[HF-9000PH]', 'color:#e8a030;font-weight:bold', 'version ' + VERSION + ' started. Debug lines: every button, window and SETTINGS tab is listed here with how long it took; a stuck page is reported with how much of the time was the HF-9000PH itself.');
    if (lastRun && !TEST) setTimeout(() => this.toast('Last time the HF-9000PH stopped without closing normally. Its last steps are in SETTINGS → Diagnostics → problem report: ' + lastRun.steps.slice(-3).map(x => x.slice(10)).join(' → '), 'warn', 15000), 2500);
    if (TEST) { window.HF = this; this.V3 = T.Vector3; this.RTTYDSP = { BaudotEncoder, codesToItems, B_LTRS }; } else requestAnimationFrame(t => this.loop(t));
    window.HF = this;
    this.last = performance.now();
    if (!TEST && this.settings.get('autoConnect') !== false) setTimeout(() => this.autoConnect(), 300);
  }
  /* ---------------- connecting the radio ---------------- */
  /** Previously used port for this radio: reopen it without asking (Chrome remembers the permission). */
  async autoConnect() {
    const r = this.radio, pi = r.cfg.portInfo; if (!('serial' in navigator) || r.connected) return;
    const pt = this.settings.get('ptc') || {}, mi = this.settings.get('ptcPort');
    if (pt.trx === 'ptc') {   // last time the radio was reached through the SCS modem
      const port = mi && (await navigator.serial.getPorts()).find(p => { const i = p.getInfo(); return i.usbVendorId === mi.vid && i.usbProductId === mi.pid; });
      if (port) await this.connectViaModem(port); return;
    }
    if (!pi) return;
    try {
      const port = (await navigator.serial.getPorts()).find(p => { const i = p.getInfo(); return i.usbVendorId === pi.vid && i.usbProductId === pi.pid; });
      if (!port) return;
      await r.connect(port); this.toast('Connected to the ' + r.profile.name + ': ' + r.status, r.status === 'CONNECTED' ? 'info' : 'warn', 4500);
      await this.autoAudio();
    } catch (e) { this.toast('Could not reconnect the ' + r.profile.name + ': ' + this.portError(e), 'warn', 6000); }
  }
  /** The radio on the control socket of an SCS modem: opens the modem's port, the CAT runs through it. With or without Winlink. */
  async connectViaModem(port) {
    const r = this.radio, P = this.win.pactor; if (!('serial' in navigator)) { this.toast('This browser has no Web Serial: open the file in Chrome or Edge', 'warn', 6000); return false; }
    if (r.connected) await r.disconnect(); while (P.releasing) await new Promise(ok => setTimeout(ok, 50));
    this.settings.set('ptc', Object.assign({}, this.settings.get('ptc') || {}, { trx: 'ptc' }));
    await P.connectPtc(port); const ok = r.connected && r.status === 'CONNECTED';
    if (P.active) this.toast(ok ? r.profile.name + ' connected through the modem' : 'The modem answers, but the ' + r.profile.name + ' does not. Check the radio, the speed and the level under CONNECT.', ok ? 'info' : 'warn', ok ? 5000 : 9000);
    if (ok) await this.autoAudio();
    return ok;
  }
  /** CONNECT pressed: Chrome's port list (the user gesture allows it), open, then start the radio's USB audio. */
  async connectRadio() {
    const r = this.radio;
    if (!('serial' in navigator)) { this.toast('This browser has no Web Serial: open the file in Chrome or Edge', 'warn', 6000); return false; }
    let port;
    try { port = await r.serial.choose(); } catch (e) { this.toast(e.name === 'NotFoundError' ? 'No port chosen' : this.portError(e), 'info'); return false; }
    try {
      if (r.connected || r.serial.isOpen) await r.disconnect();
      if ((this.settings.get('ptc') || {}).trx) this.settings.set('ptc', Object.assign({}, this.settings.get('ptc'), { trx: '' }));   // own cable again
      await r.connect(port);
      const i = port.getInfo(); r.cfg.portInfo = { vid: i.usbVendorId, pid: i.usbProductId }; this.settings.save();
      this.toast('Connected to the ' + r.profile.name + ': ' + r.status, r.status === 'CONNECTED' ? 'info' : 'warn', 5000);
      if (r.status !== 'CONNECTED') this.toast('No CAT reply. Check that this is the radio\'s CAT port (not its second port) and the radio is switched on.', 'warn', 9000);
      await this.autoAudio(); return true;
    } catch (e) { this.toast('Could not open the port: ' + this.portError(e), 'warn', 8000); return false; }
  }
  portError(e) {
    const m = (e && e.message) || String(e);
    if (/Failed to open|in use|NetworkError|InvalidState/i.test(m + e.name)) return 'the port is busy – close WSJT-X, fldigi, the QMX terminal or any other program using it, then try again';
    return m;
  }
  /* ---------------- I/Q mode ---------------- */
  /** Where the dial sits in the I/Q band: the QMX puts it 12 kHz above the centre, plus the CW pitch in CW (as Radio Room). */
  iqDialOffset() {
    const r = this.radio, st = r.state, a = this.settings.get('audio');
    const pitch = st.cwPitch ?? this.settings.get('cw').pitch ?? 700, cw = /^CW/.test(st.mode);
    const base = /^q/.test(r.profileId) ? 12000 + (cw ? pitch : 0) : 0;
    return base - (a.iqOffset || 0);
  }
  /** 4.25: the SSB filter in the computer, moved by IF SHIFT. null when it is not plain speech in LSB or USB (RADE, RTTY and Winlink need the whole width). */
  ssbFilter() {
    const m = this.radio.state.mode; if (m !== 'LSB' && m !== 'USB' || this.rade.active || this.rtty.active || this.cito && this.cito.active || this.ardop) return null;
    const f = this.settings.get('ssb'), sh = f.on ? this.audio.ifShift || 0 : 0, lo = Math.max(50, f.lo + sh); return { on: f.on, lo, hi: Math.max(lo + 300, f.hi + sh) };
  }
  /** width → both edges: up to 2400 Hz the lower edge stays at 300 Hz, wider filters also take more of the bass */
  ssbWidth(w) { w = Math.max(1000, Math.min(3400, Math.round(w / 50) * 50)); const lo = w <= 2400 ? 300 : Math.round((300 - (w - 2400) * .2) / 10) * 10; this.settings.patch('ssb', { on: true, lo, hi: lo + w }); }
  /** the PC microphone for SSB: connected again by itself at every start (up to 4.24 only the button "Use these devices" did that) */
  async startMic() {
    const a = this.settings.get('audio'); if (!a.txRoute || !a.micId || this.txAudio.ready || this.micBusy) return this.txAudio.ready; this.micBusy = true;
    try {
      const out = await this.rigOut(); if (!out) throw new Error('the sound card of the radio was not found');
      if (out !== a.txOutId) this.settings.patch('audio', { txOutId: out }); await this.txAudio.configure(); this.txAudio.setMicGain(this.settings.get('ssb').gain); return this.txAudio.ready;
    } catch (e) { this.toast('PC microphone not connected: ' + (e.name === 'OverconstrainedError' || e.name === 'NotFoundError' ? 'it is not plugged in' : e.message) + '. Press SSB to choose it.', 'warn', 8000); return false; }
    finally { this.micBusy = false; }
  }
  /** where speech goes to the radio: the output chosen by the operator if it is still there, otherwise the one named like the radio. Never a loudspeaker by guess. */
  async rigOut() {
    const a = this.settings.get('audio'), outs = (await this.audio.devices()).outputs.filter(d => !/^(default|communications)$/.test(d.deviceId)), pat = /^q/.test(this.radio.profileId) ? /QMX|QDX|QRP|Digital Audio Interface/i : /USB Audio CODEC/i;
    const d = outs.find(x => x.deviceId === a.txOutId) || outs.find(x => pat.test(x.label)) || outs.find(x => this.radioAudioPattern().test(x.label)); this.rigOutName = d ? d.label : ''; if (d && a.txOutId && d.deviceId !== a.txOutId) { this.settings.patch('audio', { txOutId: d.deviceId }); this.radio.logLine('info', null, 'The remembered sound card of the radio has gone; now using "' + d.label + '"'); } return d ? d.deviceId : null;
  }
  /** Keep the PC receiver on the dial, in the right passband for the mode. */
  updateIq() {
    const note = this.radio.state.cwPitch ?? this.settings.get('cw').pitch ?? 700; if (this.audio.started && this.audio.cwNote !== note) this.audio.cwConfig({ pitch: note });   // the CW reader listens where the radio puts the note
    this.audio.setVoice(this.ssbFilter()); { const iq = this.audio.source === 'iq', nb = iq && this.local.nb ? 9 - 4.5 * (this.audio.dsp.nbLevel ?? .5) : 0; this.audio.setClean(iq && this.settings.get('ssb').led, nb); const own = this.local.nb && !iq; if (this.audio.dsp.nb !== own) this.audio.setDsp({ nb: own }); }
    if (this.audio.source !== 'iq') { if (this.audio.subWay && this.audio.subWay !== 'off') this.audio.setDual(null); return; }
    const st = this.radio.state, m = st.mode || 'USB', pitch = st.cwPitch ?? this.settings.get('cw').pitch ?? 700;
    let pb;
    if (this.cito.active && !/^(CW|LSB)/.test(m)) pb = { lo: 100, hi: 3000, shift: 0 };   // Cito needs 300 to 2700 Hz, and room for a station beside the dial
    else if (/^CW/.test(m)) pb = { lo: pitch - 450, hi: pitch + 450, shift: -pitch };
    else if (this.ssbFilter() && this.ssbFilter().on) { const f = this.ssbFilter(); pb = m === 'LSB' ? { lo: -f.hi, hi: -f.lo, shift: 0 } : { lo: f.lo, hi: f.hi, shift: 0 }; }
    else if (m === 'LSB') pb = { lo: -2700, hi: -300, shift: 0 };
    else if (m === 'LSB-D') pb = { lo: -3000, hi: -100, shift: 0 };
    else if (m === 'AM' || m === 'FM') pb = { lo: -4500, hi: 4500, shift: 0, am: true };
    else if (m === 'USB-D' || m === 'DATA') pb = { lo: 100, hi: 3000, shift: 0 };
    else pb = { lo: 300, hi: 2700, shift: 0 };
    const main = Object.assign({ offset: this.iqDialOffset(), am: false }, pb); this.audio.setIqParams(main);
    const a = this.settings.get('audio'), sub = this.subInfo(); this.audio.setDual(sub && sub.dual && sub.ok ? Object.assign({}, main, { offset: main.offset + sub.f - this.radio.freq }) : null, a.dualTo || 'split', a.dualVol ?? .9);
  }
  /** The other VFO while something uses it: DUAL RX (the second receiver plays it) or split (the radio transmits there). */
  subInfo() {
    const st = this.radio.state, dual = !!this.dual && this.audio.source === 'iq'; if (!dual && !st.split) return null;
    const vfo = st.vfo === 'B' ? 'A' : 'B', f = vfo === 'B' ? st.freqB : st.freqA; if (!f) return null;
    return { vfo, f, dual, split: !!st.split, ok: Math.abs(this.iqDialOffset() + f - this.radio.freq) < 20500 };
  }
  /** DUAL RX button: a second receiver in the PC on the other VFO. Both must lie within the 48 kHz that the radio sends in I/Q mode. */
  async dualPress() {
    const r = this.radio; if (this.dual) { this.dual = false; return this.toast('DUAL RX off', 'info', 1800); }
    if (!r.profile.caps.iq) return this.toast('DUAL RX needs a radio that sends I/Q over USB, such as the QMX', 'info');
    if (this.audio.source === 'none') return this.toast('Start the radio\'s sound first (LISTEN), then press DUAL RX again', 'warn');
    this.dual = true; if (!this.settings.get('audio').iq) await this.setIqMode(true);
    const s = this.subInfo(); this.toast(s && s.ok ? `DUAL RX: VFO ${s.vfo === 'B' ? 'A left, B' : 'B left, A'} right. Right-click a signal on the scope to put VFO ${s.vfo} there.` : `DUAL RX on – VFO ${s ? s.vfo : 'B'} is outside the 48 kHz: right-click a signal on the scope to put it there.`, 'info', 7000);
  }
  /** right mouse button on the scope: the other VFO goes there */
  placeSub(f) {
    const r = this.radio, vfo = r.state.vfo === 'B' ? 'A' : 'B'; if (!this.dual && !r.state.split) return this.toast('A right click places the second VFO – press DUAL RX or SPLIT first', 'info', 3500);
    if (r.state.lock || this.local.lock) return this.showTip('lock', 'LOCKED – press LOCK to tune');
    r.setFreq(this.spectrum.dialFor(r, this.spectrum.snapToSignal(r, f)), vfo); this.sfx.play('detent');
  }
  /** TUNE (QMX): a steady carrier for ten seconds, press again to stop */
  async tunePress() {
    if (this.rade.active) return this.toast('Leave FREEDV first: choose another mode, then press TUNE', 'info');
    if (this.rtty.active) return this.toast('RTTY has its own TUNE button, in the RTTY window (press RTTY)', 'info');
    if (this.cito.sending) return this.toast('CITO is sending – press STOP first', 'warn');
    if (this.ardop && this.ardop.link.state !== 'free') return this.toast('Winlink is connected – press STOP first', 'warn');
    const on = !this.tx.tuning; if (await this.tx.tune(10) && on) this.toast('TUNE: carrier on for 10 seconds at most. TUNE, STOP or ESC ends it. The SWR is in the display.', 'info', 5000);
  }
  /** I/Q mode on or off: the radio's sound card switches (Q91 / Q90) and the input is reopened in stereo or mono. */
  async setIqMode(on) {
    this.settings.patch('audio', { iq: on });
    this.radio.setIq(on);
    if (this.audio.source !== 'none' && this.audio.deviceId) { await new Promise(r => setTimeout(r, 250)); await this.audio.useDevice(this.audio.deviceId, on && !this.micIn); }
    this.toast(on ? 'I/Q mode: the waterfall shows 48 kHz of the band; the computer plays the station on the dial' : 'Normal audio mode', 'info', 4500);
  }
  /** The receive input. If the radio's own sound card is there but another input is chosen, that is a microphone: it carries no I/Q (the CW reader
      would hear nothing), and it would howl through the loudspeakers, so they are muted until the radio is chosen again. */
  async chooseInput(id, iq = this.settings.get('audio').iq) {
    const ins = (await this.audio.devices()).inputs, d = ins.find(x => x.deviceId === id), pt = this.radioAudioPattern();
    this.micIn = !!d && !pt.test(d.label) && ins.some(x => pt.test(x.label));
    if (this.micIn && !this.local.mute) { this.press('mute'); this.micMute = true; } else if (!this.micIn && this.micMute) { if (this.local.mute) this.press('mute'); this.micMute = false; }
    const got = await this.audio.useDevice(id, iq && !this.micIn); this.audio.deviceId = id; return got;
  }
  /** START RADIO SOUND: permission, the radio's sound card, safe PC loudspeakers and a test beep – in one press. */
  async quickSound() {
    await this.audio.start();
    if (!(await this.allowAudioNames())) return false;
    const ok = await this.autoAudio(); await this.safeOutput();
    this.audio.testTone(); return ok;
  }
  /** Chrome only reveals sound-card names after microphone permission has been given once. */
  async allowAudioNames() {
    try {
      const ask = navigator.mediaDevices.getUserMedia({ audio: true });
      const t = setTimeout(() => this.toast(location.protocol === 'file:' ? 'Chrome has not shown its microphone question. Pages opened as a file often get none – start the HF-9000PH with Start_HF9000PH.bat.' : 'Waiting for Chrome\'s microphone question – look for it under the address bar and press Allow (Zulassen).', 'warn', 12000), 6000);
      const st = await ask; clearTimeout(t); st.getTracks().forEach(t => t.stop()); return true;
    }
    catch (e) { this.toast('Chrome did not allow access to the sound cards: ' + e.name + ' – ' + e.message + (e.name === 'NotFoundError' ? ' (Windows reports no recording device: check the QMX USB cable)' : ''), 'danger', 20000); return false; }
  }
  /** Names of transceiver USB sound cards: received audio must never be played into one of these. */
  radioAudioPattern() { return /QMX|QDX|QRP|Digital Audio Interface|USB Audio CODEC|IC-7300|FT-710/i; }
  /** Make sure the loudspeaker output is NOT the radio's sound card (Windows often makes the radio the default device). */
  async safeOutput() {
    const pat = this.radioAudioPattern(), a = this.settings.get('audio');
    try {
      await this.audio.start();
      const outs = (await this.audio.devices()).outputs; if (!outs.some(d => d.label)) return;
      const chosen = a.outId && outs.find(d => d.deviceId === a.outId), def = outs.find(d => d.deviceId === 'default');
      const bad = chosen ? pat.test(chosen.label) : def && pat.test(def.label);
      if (chosen && !bad) { if (this.audio.outId !== a.outId) await this.audio.setOutput(a.outId); return; }
      if (!bad) return;
      const alt = outs.find(d => !/^(default|communications)$/.test(d.deviceId) && !pat.test(d.label));
      if (!alt) { this.audio.setMuted(true); this.toast('The only loudspeaker output is the radio itself – receive audio is muted so it cannot be fed back into the radio', 'danger'); return; }
      await this.audio.setOutput(alt.deviceId); this.settings.patch('audio', { outId: alt.deviceId });
      this.toast('Windows was sending sound to the radio. The HF-9000PH now plays the radio on: ' + alt.label, 'warn', 9000);
    } catch (e) { }
  }
  /** Pick the radio's own USB sound card as the receive input (QMX / QDX by name, Icom and Yaesu "USB Audio CODEC"). */
  async autoAudio() {
    const a = this.settings.get('audio'), pid = this.radio.profileId;
    const pat = /^q/.test(pid) ? /QMX|QDX|QRP|Digital Audio Interface/i : /USB Audio CODEC/i;
    try {
      await this.audio.start();
      let list = (await this.audio.devices()).inputs;
      if (!list.some(d => d.label)) { if (!(await this.allowAudioNames())) return false; list = (await this.audio.devices()).inputs; }
      let dev = a.inId && list.find(d => d.deviceId === a.inId);
      if (!dev || (!pat.test(dev.label) && list.some(d => pat.test(d.label)))) dev = list.find(d => pat.test(d.label) && !/^(default|communications)$/.test(d.deviceId)) || dev;
      if (!dev) { this.toast('Receive audio: press the ' + this.radio.profile.name + ' sound card on the Sound tab of SETTINGS', 'warn', 8000); this.win.connectDialog('sound'); return false; }
      if (this.audio.source !== 'none' && this.audio.deviceId === dev.deviceId) return true;
      await this.safeOutput();
      await this.chooseInput(dev.deviceId);
      this.settings.patch('audio', { inId: dev.deviceId });
      this.toast('Receive audio: ' + dev.label, 'info', 4000); return true;
    } catch (e) { this.toast('Receive audio not started: ' + e.message, 'warn', 6000); return false; }
  }
  /* ---------------- main loop ---------------- */
  loop(now) {
    if (!TEST) requestAnimationFrame(t => this.loop(t));
    const dt = Math.min(.1, (now - this.last) / 1000); this.last = now; this.frames = (this.frames || 0) + 1;
    this.frame(dt, now);
    // automatic graphics quality: if the computer cannot keep ~45 frames a second, lower the resolution and effects
    const want = this.settings.get('gfx') || 'auto';
    if (want !== 'auto') { const q = { high: 0, medium: 1, low: 2 }[want]; if (this.panel.quality !== q) this.panel.setQuality(q); }
    else if (document.visibilityState === 'visible') {
      this.ft = this.ft ? this.ft * .95 + dt * .05 : dt; this.ftN = (this.ftN || 0) + 1;
      if (this.ftN > 120 && this.ft > 1 / 45 && this.panel.quality < 2) { this.panel.setQuality(this.panel.quality + 1); this.ftN = 0; this.ft = 1 / 60; }
    }
  }
  frame(dt, now) {
    const t0 = performance.now(); try { this.frameInner(dt, now); } finally { window.__hfBusy += performance.now() - t0; }
  }
  frameInner(dt, now) {
    this.updateIq();
    if (this.rade.active) { this.rade.applySideband(false); this.rade.setVolume(); }
    // 3.26: the display (waterfall, scope, digits) is drawn 30 times a second; it and the meter are live 2D pictures over the panel
    if (TEST || now - (this.tftT || 0) >= 32) { this.tftT = now; this.spectrum.prepare(this.radio, Math.round(this.tft.W - 2 * (this.tft.scopePad ?? 14))); this.tft.draw(now); }
    this.meter.update(dt);
    if ((this.frames & 15) === 0 || TEST) this.panel.trackOverlays();
    this.animate(dt);
    // the 3D panel is drawn again only when something on it changed: a knob, a button, a lamp, the window size
    const sig = this.panel.signature();
    if (TEST || this.panel.dirty || this.moving || sig !== this.panelSig) { if (TEST) { this.panel.tftTex.needsUpdate = true; this.panel.meterTex.needsUpdate = true; } this.panel.render(this.moving); this.panelSig = sig; this.panel.dirty = false; this.renders = (this.renders || 0) + 1; }
  }
  /* ---------------- knobs ---------------- */
  knobDef(id) {
    const r = this.radio, st = r.state, caps = r.profile.caps, cw = this.settings.get('cw'), a = this.settings.get('audio');
    const lvl = (key, local) => ({ min: 0, max: 1, get: () => st[key] ?? this.knobVals[id] ?? .5, fmt: v => Math.round(v * 100) + ' %', local });
    const defs = {
      // AF: when the radio is heard through the PC, AF is the PC loudspeaker volume; otherwise it is the radio's own volume
      af: Object.assign(lvl('af', true), { get: () => this.audio.source !== 'none' ? (this.settings.get('pcVol') ?? .5) : (st.af ?? this.knobVals.af ?? .5), localFn: v => { this.audio.setLocalAf(v); this.settings.set('pcVol', v); }, localTxt: v => 'PC VOLUME ' + Math.round(v * 100) + ' %  (' + (v <= 0 ? 'off' : (afDb(v) >= 0 ? '+' : '') + Math.round(afDb(v)) + ' dB') + ')', localTag: 'PC LOUDSPEAKERS' }),
      rf: lvl('rf'),
      sql: Object.assign(lvl('sql', true), { get: () => st.sql ?? this.knobVals.sql ?? 0, localFn: v => this.audio.setDsp({ sql: v }), localTxt: v => v < .01 ? 'SQUELCH OPEN' : 'SQL ' + Math.round(v * 100) + ' %' }),
      mic: Object.assign(lvl('mic', true), { get: () => st.mic ?? this.settings.get('ssb').gain / 2, localFn: v => { this.settings.patch('ssb', { gain: Math.round(v * 200) / 100 }); this.txAudio.setMicGain(v * 2); } }),
      monLevel: Object.assign(lvl('monLevel', true), { localFn: v => this.txAudio.setMonitor(this.local.moni, v) }),
      nrLevel: Object.assign(lvl('nrLevel', true), { localFn: v => this.audio.setDsp({ nrLevel: v, nbLevel: v }) }),
      pwr: { min: caps.qrp ? .5 : 5, max: Math.min(caps.maxPower, this.settings.get('maxPower') || caps.maxPower), get: () => st.pwr ?? this.knobVals.pwr ?? caps.maxPower, fmt: v => v.toFixed(caps.qrp ? 1 : 0) + ' W' },
      // speed 0 on the QMX = straight key: the key gives a steady carrier for tuning; the keyer returns with the speed
      cwSpeed: { min: caps.straight0 ? 0 : 5, max: 60, get: () => st.cwSpeed ?? cw.wpm, fmt: v => Math.round(v) ? Math.round(v) + ' WPM' : 'STRAIGHT', localFn: v => this.settings.patch('cw', { wpm: Math.round(v) }), local: true },
      cwPitch: { min: 300, max: 1000, get: () => st.cwPitch ?? cw.pitch, fmt: v => Math.round(v / 10) * 10 + ' Hz', localFn: v => { this.settings.patch('cw', { pitch: Math.round(v / 10) * 10 }); this.audio.cwConfig({ pitch: Math.round(v / 10) * 10 }); this.audio.applyFilters(); }, local: true },
      ifShift: { min: -1200, max: 1200, get: () => st.ifShift ?? this.knobVals.ifShift ?? 0, fmt: v => (v > 0 ? '+' : '') + Math.round(v / 20) * 20 + ' Hz', local: true, localFn: v => this.audio.setIfShift(Math.round(v / 20) * 20) },
      width: st.mode === 'LSB' || st.mode === 'USB' ? { min: 1000, max: 3400, get: () => { const f = this.settings.get('ssb'); return f.on ? f.hi - f.lo : 2400; }, fmt: v => Math.round(v / 50) * 50 + ' Hz', localFn: v => this.ssbWidth(v), local: true } : { min: 50, max: 4000, get: () => a.bpWidth, fmt: v => Math.round(v / 10) * 10 + ' Hz', localFn: v => { this.settings.patch('audio', { bp: true, bpWidth: Math.round(v), bpCenter: st.mode.startsWith('CW') ? cw.pitch : 1500 }); this.settings.patch('cw', { bw: Math.round(v) }); this.audio.applyFilters(); this.audio.cwConfig({ bw: Math.round(v) }); }, local: true },
      notchFreq: { min: 200, max: 3200, get: () => st.notchFreq ?? a.notchHz, fmt: v => Math.round(v / 10) * 10 + ' Hz', localFn: v => { this.settings.patch('audio', { notchHz: Math.round(v) }); this.audio.applyFilters(); }, local: true },
    };
    return defs[id];
  }
  /** Is this knob or button handled by the radio, by local audio processing, or not at all? */
  ctlRoute(id) {
    const r = this.radio;
    if (id === 'af') return this.audio.source === 'none' && r.connected && r.supports('af') ? 'radio' : 'local';
    if (r.supports(id)) return 'radio';
    const d = this.knobDef(id); if (d && d.local) return 'local';
    if (LOCAL_BUTTONS.includes(id)) return 'local';
    return 'none';
  }
  syncKnobs(force) {
    for (const id in this.panel.knobs) {
      const d = this.knobDef(id); if (!d) continue; const v = d.get();
      if (force || !this.dragging || this.dragging.id !== id) this.knobVals[id] = v;
      const k = this.panel.knobs[id], f = (this.knobVals[id] - d.min) / (d.max - d.min);
      k.target = -(-150 + 300 * clamp(f, 0, 1)) * Math.PI / 180;
    }
  }
  knobDelta(id, deg, speed = 0) {
    if (!this.powered) return;
    const k = this.panel.knobs[id];
    if (id === 'vfo') return this.vfoDelta(deg, speed);
    if (id === 'ritKnob' || id === 'multi') {
      k.acc = (k.acc || 0) + deg; const steps = Math.trunc(k.acc / 15); if (!steps) { k.target -= deg * Math.PI / 180; return; }
      k.acc -= steps * 15; k.target -= deg * Math.PI / 180; this.sfx.play('detent', .8, 1.1);
      if (id === 'ritKnob') { const st = this.radio.state, kind = st.xit && !st.rit ? 'xit' : 'rit'; if (!st.rit && !st.xit) { this.toast('Switch RIT or XIT on first', 'info'); return; } this.radio.setRit(kind, true, clamp(st.ritOffset + steps * 10, -9990, 9990)); }
      else { const st = this.radio.state, other = st.vfo === 'A' ? 'B' : 'A'; this.radio.setFreq((other === 'B' ? st.freqB : st.freqA) + steps * this.settings.get('step'), other); }
      return;
    }
    const d = this.knobDef(id); if (!d) return;
    const route = this.ctlRoute(id); if (route === 'none') { this.flashUnsupported(id); return; }
    const v0 = this.knobVals[id] ?? d.get(), v = clamp(v0 + deg / 300 * (d.max - d.min), d.min, d.max);
    if (v === v0) return;
    this.knobVals[id] = v; const f = (v - d.min) / (d.max - d.min); k.target = -(-150 + 300 * f) * Math.PI / 180;
    if (Math.floor(v0 / (d.max - d.min) * 40) !== Math.floor(v / (d.max - d.min) * 40)) this.sfx.play('detent', .35, 1.25);
    if (route === 'radio') this.radio.setControl(id, v); else if (d.localFn) d.localFn(v);
    if (id === 'af' && route === 'radio') this.audio.setLocalAf(.5);   // unity gain in the PC when the radio's own volume is used
    this.showTip(id, knobLine(this, id, v));
  }
  vfoDelta(deg, speed) {
    const k = this.panel.knobs.vfo; k.target -= deg * Math.PI / 180;
    if (this.radio.state.lock || this.local.lock) { this.showTip('vfo', 'VFO LOCKED'); return; }
    k.acc = (k.acc || 0) + deg; const per = 3.6; const steps = Math.trunc(k.acc / per); if (!steps) return; k.acc -= steps * per;
    // acceleration from the turning speed averaged over about 150 ms (two mouse events 1 ms apart must not look like a
    // fast spin), and never more than about ten times the step; keys (speed 0) never accelerate
    const now = performance.now(), dt = Math.max(10, now - (this._vt || 0)); this._vt = now;
    if (dt > 250) this._vs = 0;
    this._vs = (this._vs || 0) + (Math.abs(deg) / dt * 1000 - (this._vs || 0)) * Math.min(1, dt / 150);
    // Normal turning, up to about one and a half turns a second (540°/s), moves exactly one STEP per click.
    // Only a fast spin speeds up, and then by whole steps (2×, 3× …), so the last digits stay in step with the dial.
    const accel = this.settings.get('accel'), sp = Math.min(speed, this._vs);
    const mult = sp > 540 ? Math.floor(clamp(1 + accel * Math.pow((sp - 540) / 360, 1.3) * 3, 1, 1 + accel * 15)) : 1;
    const step = this.settings.get('step'), delta = Math.round(steps * mult) * step;
    const f = this.radio.freq, nf = Math.round((f + delta) / step) * step;
    if (Math.abs(nf - f) >= 500) this.radio.logLine('info', null, `Main dial: ${nf - f > 0 ? '+' : ''}${nf - f} Hz in one move (turned ${deg.toFixed(1)}°, speed ${Math.round(speed)}°/s, ×${mult.toFixed(1)})`);
    this.radio.setFreq(nf);
    this.clicksDue = true;   // the click is sounded by the display loop: with CLICKS on or off the dial itself runs exactly the same code
  }
  /* ---------------- buttons ---------------- */
  press(id) {
    window.__hfStep && window.__hfStep('button ' + id);
    const t0 = performance.now(); try { return this.pressInner(id); } finally { window.__hfBusy += performance.now() - t0; }
  }
  pressInner(id) {
    const r = this.radio, st = r.state, s = this.settings;
    if (id === 'power') { this.powered = !this.powered; this.sfx.play('power'); if (!this.powered) this.audio.setMuted(true); else this.audio.setMuted(this.local.mute); return; }
    if (!this.powered) return;
    if (id === 'ptt') return this.pttPress();
    this.sfx.play('button');
    if (id.startsWith('ask')) return this.panel.ask && this.panel.ask.press(id);
    if (id.startsWith('band:')) return this.bandPress(id.slice(5));
    if (id.startsWith('mode:') && this.ardop) { if (this.ardop.link.state !== 'free') return this.toast('Winlink is connected – press STOP first', 'warn'); this.win.pactor.stopArdop().then(() => this.press(id)); return; }
    if (id === 'ptt' && this.ardop && this.ardop.link.state !== 'free') return this.toast('Winlink is transmitting by itself – STOP ends it', 'info');
    if (id === 'mode:RADE') return this.radeMode();
    if (id === 'mode:RTTY') return this.rttyMode();
    if (id === 'mode:CITO') return this.citoMode();
    if (id.startsWith('mode:')) { const m = id.slice(5); this.citoOff(); if (this.rade.active) this.rade.exit(); if (this.rtty.active) { this.rtty.exit(); this.win.close('rtty'); } if (!r.setMode(m)) this.toast(m + ' is not available on the ' + r.profile.name, 'info'); else { this.audio.applyFilters(); this.saveBandState(); } return; }
    if (id === 'tuner' && r.profile.caps.tuneKey) return this.tunePress();
    if (id === 'dual') return this.dualPress();
    switch (id) {
      case 'agcF': case 'agcM': case 'agcS': case 'att': case 'pre': case 'nb': case 'nr': case 'anf': case 'vox': case 'bkin': case 'keyer': case 'tuner': case 'moni': {
        const route = this.ctlRoute(id);
        if (route === 'radio') return r.setControl(id, id.startsWith('agc') ? true : !st[id]);
        if (route === 'local') return this.localButton(id);
        return this.flashUnsupported(id);
      }
      case 'notch': if (this.ctlRoute(id) === 'radio') return r.setControl('notch', !st.notch); this.local.notch = !this.local.notch; s.patch('audio', { notchOn: this.local.notch }); this.audio.applyFilters(); return this.toast('Manual notch ' + (this.local.notch ? 'on' : 'off') + ' (local audio filter)', 'info');
      case 'mute': this.local.mute = !this.local.mute; this.audio.setMuted(this.local.mute); return;
      case 'lock': if (this.ctlRoute(id) === 'radio') return r.setControl('lock', !st.lock); this.local.lock = !this.local.lock; return;
      case 'vfoAB': if (!r.supports(id)) return this.flashUnsupported(id); return r.vfoOp(st.vfo === 'A' ? 'B' : 'A');
      case 'aeqb': case 'swap': case 'split': if (!r.supports(id)) return this.flashUnsupported(id); this.sfx.play('relay', .4); return r.vfoOp(id);
      case 'rit': case 'xit': if (!r.supports(id)) return this.flashUnsupported(id); return r.setRit(id, !st[id]);
      case 'step': return this.win.stepDialog();
      case 'keypad': return this.win.open('keypad');
      case 'voice': this.voice.toggle(); return;
      case 'talk': this.voice.talk(); return;
      case 'tips': { const on = this.settings.get('helpTips') === false; this.hideTip(); this.settings.set('helpTips', on);
        const cb = $('d_tips'); if (cb) cb.checked = on;   // SETTINGS → Display, if open
        this.toast(on ? 'Help tips on' : 'Help tips off – press TIPS to bring them back', 'info', 2500); return; }
      case 'speak': this.showTip('speak', this.voice.speakOn().toUpperCase()); return;
      case 'clicks': { const on = !this.settings.get('encoderClicks'); this.settings.set('encoderClicks', on); this.showTip('clicks', 'DIAL CLICKS ' + (on ? 'ON' : 'OFF')); return; }
      case 'mrcl': return this.win.open('memories');
      case 'mwr': return this.win.quickMemory();
      case 'bstk': return this.bandPress((bandOf(r.freq) || {}).id, true);
      case 'cw': return this.win.open('cw');
      case 'digi': return this.win.open('digi');
      case 'pactor': return this.win.open('pactor');
      case 'log': return this.win.open('log');
      case 'audio': return this.win.connectDialog('sound');
      case 'meter': { const fns = METER_FNS.map(f => f.id), i = fns.indexOf(s.get('meterFn')); s.set('meterFn', fns[(i + 1) % fns.length]); return; }
      case 'scope': return this.win.open('settings', 'spectrum');
      case 'menu': return this.win.open('settings');
      case 'txen': return this.tx.armed ? this.tx.disarm('operator') : this.win.confirmArm();
      case 'stop': this.pttCancel(); this.cito.stop(); if (this.ardop) this.ardop.abort(); this.tx.emergency(); r.stopCW(); return;
      case 'cat': return this.win.connectDialog();
      case 'full': return this.win.open('settings');
      case 'multi': return;
    }
    if (this.panel.special) return this.panel.special(id, this);   // buttons only the flat panel has
  }
  /** FREEDV mode button (inside the program its name is still RADE): FreeDV's digital voice, decoded and encoded in this computer. */
  /** RTTY mode button: the PC's RTTY station (receive and AFSK transmit in USB-D / DATA), in its own window */
  async rttyMode(open) {
    await this.citoOff();
    const first = !this.rtty.active;
    if (!this.rtty.active) { await this.rtty.enter(); if (this.audio.source === 'none') this.autoAudio(); if (!this.panel.flat || open === true) this.toast('RTTY: listening at 1500 Hz – click a signal on the band scope. Choose another mode to leave RTTY.', 'info', 5000); }
    // the flat panel shows the tuning cross and the decoded text in its display: the first press only listens, the next one opens the window
    if (first && this.panel.flat && open !== true) return this.toast('RTTY: listening. Click a signal on the band scope; the text appears in the display. For the RTTY window (transmit, macros) press RTTY again or click the text.', 'info', 7000);
    openRttyWindow(this);
  }
  /** a click on the tuning cross: the dial goes to where the two tones belong, and the decoder back to its normal frequency */
  rttyCentre(e) {
    const R = this.rtty, r = this.radio, d = R.offTune; R.recentre(); if (R.tx.on || R.tx.tune) return;
    if (r.state.lock || this.local.lock) return this.toast('LOCKED – press LOCK to tune', 'warn', 2500);
    if (d == null) return this.toast('No RTTY signal found within 150 Hz. Click a signal on the band scope first.', 'info', 3500);
    this.sfx.play('button'); if (Math.abs(d) < 3) return; r.tune((/^(LSB|DATA-L|LSB-D)/.test(r.state.mode) ? -1 : 1) * d); if (R.cross) R.cross.moved();
  }
  /** CITO mode button: messages, pictures and files in bursts, in its own window. Closing the window goes on listening; another mode leaves it. */
  async citoMode() {
    if (this.cito.active) return openCito(this);
    if (this.rade.active) await this.rade.exit(); if (this.rtty.active) { await this.rtty.exit(); this.win.close('rtty'); }
    if (!openCito(this)) return; this.cito.enter(); if (this.audio.source === 'none') this.autoAudio();
  }
  async citoOff() { if (this.cito.active) { this.win.close('cito'); await this.cito.exit(); } }
  async radeMode() {
    await this.citoOff();
    if (this.rtty.active) { await this.rtty.exit(); this.win.close('rtty'); }
    if (this.rade.active) { this.toast(this.rade.name + ' is on. Choose another mode to leave it.', 'info'); return; }
    if (!this.rade.loaded) this.toast('Starting FreeDV…', 'info', 2500);
    if (await this.rade.enter()) {
      this.toast('FreeDV V' + this.rade.v + ': listening' + (this.audio.source === 'none' ? ' – choose the radio\'s sound card under Settings → Sound' : '') + '. PTT starts an over.', 'info', 5000);
      if (this.audio.source === 'none') this.autoAudio();
    }
  }
  /** 4.29: a QMX in I/Q mode sends the sound from the PC only in normal audio mode: out of I/Q for the over (FREEDV, and SSB with the PC microphone), back after it. CITO and RTTY do the same by themselves. */
  get iqNeeded() { const r = this.radio; return !!(r.connected && r.iqWanted && r.profile.caps.iq && r.driver.setIq) && (this.rade.active || /^(LSB|USB)$/.test(r.state.mode) && !!this.settings.get('audio').txRoute); }
  async pttAudio() {
    const r = this.radio, me = ++this.pttSeq; this.pttWait = true;
    if (!this.tx.blockReason()) { this.iqAway = true; r.send(r.driver.setIq(false)); await new Promise(x => setTimeout(x, 150)); }
    if (me !== this.pttSeq) { this.iqReturn(); return false; } this.pttWait = false;   // STOP or PTT again in the meantime
    const ok = this.tx.ptt(true); if (!ok) this.iqReturn(); return ok;
  }
  pttCancel() { this.pttSeq++; this.pttWait = false; }
  async iqReturn() { if (!this.iqAway) return; await new Promise(x => setTimeout(x, 80)); const r = this.radio; if (!this.iqAway || this.pttWait || this.tx.phase !== 'rx') return; this.iqAway = false; if (r.connected && r.iqWanted && r.driver.setIq) r.send(r.driver.setIq(true)); }
  pttPress() {
    if (this.cito.active) { if (this.cito.sending) { this.cito.stop(); if (this.tx.phase !== 'rx') this.tx.ptt(false); } else { openCito(this); this.toast('CITO: press SEND in the window', 'info', 3000); } return; }
    if (this.rtty.active) { if (this.rtty.tx.on || this.rtty.tx.tune) this.rtty.requestRx(); else { if (this.panel.flat && !this.win.isOpen('rtty')) openRttyWindow(this); this.rtty.send(''); } return; }
    if (this.rade.active) { if (!this.rade.tx.on) this.rade.startOver(); else this.rade.endOver(); return; }
    const mode = this.settings.get('pttMode') || 'toggle', ph = this.tx.phase;
    if (this.pttWait) { if (mode === 'toggle') this.pttCancel(); return; }
    if (ph === 'rx' && this.iqNeeded) { this.pttAudio(); return; }
    if (mode === 'toggle') { if (ph === 'rx') { if (this.tx.ptt(true) && /^CW/.test(this.radio.state.mode) && this.radio.profile.caps.tuneKey) this.toast('CW: PTT only switches the QMX to transmit. The key, the CW window or TUNE makes the signal.', 'info', 4500); } else this.tx.ptt(false); }
    else this.tx.ptt(true);
  }
  /** the PTC was connected or released: the PACTOR lamp follows, and a toast says so */
  /** the ARDOP station while it runs (Winlink over the radio's USB sound), otherwise null */
  get ardop() { const p = this.win && this.win.pactor; return p && p.ar || null; }
  pactorChanged() { const on = this.win.pactor.active; this.toast(on ? 'PTC connected in host mode – Pactor and Winlink ready' : 'PTC released – Pactor is off', on ? 'info' : 'info', 3500); }
  pttRelease() { if ((this.settings.get('pttMode') || 'toggle') !== 'hold') return; if (this.cito.active) return; if (this.rtty.active) { if (this.rtty.tx.on) this.rtty.requestRx(); return; } if (this.rade.active) { if (this.rade.tx.on) this.rade.endOver(); return; } if (this.pttWait) this.pttCancel(); if (this.tx.phase !== 'rx') this.tx.ptt(false); }
  /* band memories and band-stacking registers (three per band) */
  saveBandState() {
    const st = this.radio.state, b = bandOf(this.radio.freq); if (!b) return;
    const rc = this.settings.radio(this.radio.profileId), stack = rc.bandMem[b.id] || (rc.bandMem[b.id] = { i: 0, regs: [] });
    stack.regs[stack.i] = { f: this.radio.freq, mode: st.mode, filter: st.filter, step: this.settings.get('step') }; this.settings.save();
  }
  bandPress(id, cycle = false) {
    if (!id) return; const r = this.radio, b = BANDS.find(x => x.id === id);
    if (!r.bandOk(id)) return this.toast(b.label + ' is not available on this radio (set its bands in Settings → Radio)', 'info');
    if (this.rade.active && freedvBands(this.rade.v)[id]) { const f = freedvBands(this.rade.v)[id]; this.saveBandState(); r.setFreq(f); this.rade.applySideband(true); this.toast(this.rade.name + ': ' + (f / 1e6).toFixed(3) + ' MHz ' + (radeSideband(f, this.rade.v)) + ' – the usual FreeDV frequency', 'info', 3000); return; }   // FreeDV's frequency on that band
    const rc = this.settings.radio(r.profileId), cur = bandOf(r.freq);
    this.saveBandState();
    const stack = rc.bandMem[id] || (rc.bandMem[id] = { i: 0, regs: [] });
    if (cur && cur.id === id || cycle) stack.i = (stack.i + 1) % 3;
    const reg = stack.regs[stack.i] || { f: b.def, mode: b.defMode, step: this.settings.get('step') };
    if (!stack.regs[stack.i]) stack.regs[stack.i] = reg;
    r.setFreq(reg.f); if (reg.mode && r.modeOk(reg.mode)) r.setMode(reg.mode); if (reg.step) this.settings.set('step', reg.step);
    this.sfx.play('relay', .5); this.settings.save();
    this.toast(b.label + '  ·  band stack ' + (stack.i + 1) + ' of 3', 'info', 900);
  }
  /** Receive functions done in the computer for radios that cannot do them over CAT. */
  localButton(id) {
    const L = this.local, a = this.audio;
    if (id === 'nb' || id === 'nr' || id === 'anf') { L[id] = !L[id]; a.setDsp({ [id]: L[id] }); }
    else if (id.startsWith('agc')) { const m = id.slice(3); L.agc = L.agc === m ? 'off' : m; a.setDsp({ agc: L.agc }); }
    else if (id === 'moni') { L.moni = !L.moni; this.txAudio.setMonitor(L.moni); }
    const names = { nb: 'Noise blanker', nr: 'Noise reduction', anf: 'Automatic notch', moni: 'Transmit monitor' };
    const txt = id.startsWith('agc') ? (L.agc === 'off' ? 'AGC off' : 'AGC ' + { F: 'fast', M: 'medium', S: 'slow' }[L.agc]) : names[id] + (L[id] ? ' on' : ' off');
    this.showTip(id, txt + '  ·  COMPUTER DSP');
    if (a.source === 'none') this.toast(txt + ' – works on the radio\'s USB receive audio once that is connected', 'info');
  }
  flashUnsupported(id) { this.toast('The ' + this.radio.profile.name + ' ' + this.unsupportedReason(id), 'info', 4200); }
  /** why the selected radio cannot do this control, e.g. 'has no attenuator that can be switched over CAT' */
  unsupportedReason(id) {
    const r = this.radio;
    return { att: 'has no attenuator that can be switched over CAT', pre: 'has no preamplifier that can be switched over CAT', bkin: 'cannot switch break-in over CAT',
      keyer: 'cannot switch its keyer over CAT', tuner: 'has no antenna tuner that can be controlled over CAT', vox: 'cannot switch VOX over CAT', xit: 'has no XIT over CAT',
      rit: 'has no RIT over CAT', split: 'has no split over CAT', aeqb: 'has no A=B over CAT', swap: 'has no VFO swap over CAT', rf: 'has no RF gain control over CAT',
      cwSpeed: 'has no keyer speed control over CAT',
      sql: 'has no squelch control over CAT', mic: 'has no microphone gain control over CAT', monLevel: 'has no monitor level control over CAT', nrLevel: 'has no noise reduction level over CAT',
      pwr: r.profileId.startsWith('q') ? 'sets its output power from the supply voltage – it cannot be set over CAT' : 'has no power control over CAT' }[id] || 'cannot do this over CAT';
  }
  /** Is this button lit, usable, and in which lamp colour? (shared by the 3D panel and the flat panel) */
  buttonState(id) {
    const r = this.radio, st = r.state, pw = this.powered, band = bandOf(r.freq);
    let on = false, enabled = true, col = 0xffa630;
    if (id.startsWith('band:')) { on = band && band.id === id.slice(5); enabled = r.bandOk(id.slice(5)); }
    else if (id === 'mode:RADE') { on = this.rade.active; enabled = r.modeOk('USB'); }
    else if (id === 'mode:RTTY') { on = this.rtty.active; enabled = r.modeOk('USB') || r.modeOk('USB-D') || r.modeOk('DATA'); }
    else if (id === 'mode:CITO') { on = this.cito.active; enabled = r.modeOk('USB') || r.modeOk('USB-D') || r.modeOk('DATA'); }
    else if (id === 'tuner' && r.profile.caps.tuneKey) { on = !!this.tx.tuning; enabled = on || this.tx.armed; col = 0xff6a3a; }
    else if (id === 'dual') { on = !!this.dual; enabled = !!r.profile.caps.iq; }
    else if (id.startsWith('mode:')) { on = !this.rade.active && !this.rtty.active && !this.cito.active && st.mode === id.slice(5); enabled = r.modeOk(id.slice(5)); }
    else switch (id) {
      case 'agcF': case 'agcM': case 'agcS': { const rt = this.ctlRoute(id); on = rt === 'radio' ? st.agc === id.slice(3) : this.local.agc === id.slice(3); enabled = rt !== 'none'; col = 0x5bff8a; break; }
      case 'att': case 'pre': case 'nb': case 'nr': case 'anf': case 'vox': case 'bkin': case 'keyer': case 'tuner': case 'moni': { const rt = this.ctlRoute(id); on = rt === 'radio' ? !!st[id] : !!this.local[id]; enabled = rt !== 'none'; col = 0x5bff8a; break; }
      case 'notch': on = this.ctlRoute(id) === 'radio' ? !!st.notch : this.local.notch; col = 0x5bff8a; break;
      case 'mute': on = this.local.mute; col = 0xff6a3a; break;
      case 'lock': on = st.lock || this.local.lock; col = 0xff6a3a; break;
      case 'split': on = st.split; enabled = r.supports('split'); break;
      case 'rit': case 'xit': on = st[id]; enabled = r.supports(id); break;
      case 'aeqb': case 'swap': enabled = r.supports(id); break;
      case 'vfoAB': on = st.vfo === 'B'; break;
      case 'speak': on = this.settings.get('voiceSpeak') !== false; col = 0x5bff8a; break;
      case 'clicks': on = !!this.settings.get('encoderClicks'); col = 0x5bff8a; break;
      case 'tips': on = this.settings.get('helpTips') !== false; col = 0x5bff8a; break;
      case 'talk': on = !!this.voice.talking; col = 0x5bff8a; break;
      case 'voice': on = this.voice.on; col = this.voice.state === 'starting' ? 0xffc040 : 0x5bff8a; break;
      case 'pactor': on = this.win.pactor.active || this.win.pactor.ardopOn; col = 0x5bff8a; break;
      case 'txen': on = this.tx.armed; enabled = r.connected; col = 0xffa020; break;
      case 'stop': on = this.tx.phase !== 'rx'; col = 0xff2a1a; break;
      case 'cat': on = r.connected; col = r.status === 'CONNECTED' ? 0x5bff8a : 0xffc040; break;
      case 'power': on = pw; break;
    }
    if (!pw && id !== 'power') on = false;
    return { on: !!on, enabled: !!enabled, col };
  }
  /* ---------------- per-frame animation of lights and moving parts ---------------- */
  /** the main dial's click: at most one per screen update, never a queue of late clicks after a spin */
  soundClicks() { if (!this.clicksDue) return; this.clicksDue = false; if (this.settings.get('encoderClicks')) this.sfx.play('detent', .5, .97 + Math.random() * .06); }
  animate(dt) {
    this.soundClicks();
    const p = this.panel, r = this.radio, st = r.state, br = this.settings.get('bright'), pw = this.powered;
    this.syncKnobs(false);
    if (p.flat) { p.update(this, dt); this.win.tick(dt); this.moving = false; return; }   // 4.0: the flat panel shows the same states with page elements
    // knobs: the one being turned follows the hand exactly; others glide to their new position
    let moving = false;
    for (const [id, k] of Object.entries(p.knobs)) {
      const d = k.target - k.angle; if (Math.abs(d) < 1e-4) continue; if (k.apply) moving = true;   // a round knob turning casts the same shadow: no shadow redraw (smoother turning)
      k.angle = this.dragging && this.dragging.id === id ? k.target : k.angle + d * (1 - Math.exp(-dt * 30)); if (k.apply) k.apply(k.angle); else k.rot.rotation.z = k.angle;
    }
    for (const [id, o] of Object.entries(p.buttons)) {
      const { on, enabled, col } = this.buttonState(id);
      if (o.enabled !== enabled) { o.enabled = enabled; o.lmat && (o.lmat.opacity = enabled ? 1 : .28); }
      if (o.press > 0) moving = true; o.press = Math.max(0, o.press - dt * 6); o.grp.position.z = -o.press * .1;
      if (o.round) continue;
      const lit = pw ? (on ? 1 : 0) : 0;
      o.ledMat.color.setHex(lit ? col : 0x120a03).multiplyScalar(lit ? 2.2 * br.leds : 1);
      o.lmat.emissiveIntensity = pw ? (enabled ? .55 : .12) * br.buttons * (on ? 1.4 : 1) : 0;
      o.lmat.emissive.setHex(on ? col : 0xfff2de);
    }
    // power and PTT rings
    p.buttons.power.ringMat.color.setHex(pw ? 0x22ff66 : 0xff2a10).multiplyScalar(pw ? 1.6 * br.leds : .6);
    const ph = this.tx.phase, pc = ph === 'tx' || ph === 'tx-ext' ? 0xff2010 : ph.startsWith('pending') ? 0xffa010 : 0x20ff60;
    p.buttons.ptt.ringMat.color.setHex(pw ? pc : 0x050505).multiplyScalar(pw ? 2 * br.leds : 1);
    const led = (id, c, on) => p.leds[id].color.setHex(on && pw ? c : 0x0c0c0c).multiplyScalar(on && pw ? 2.4 * br.leds : 1);
    led('cat', r.status === 'CONNECTED' ? 0x30ff60 : 0xffb020, r.connected); led('rxaudio', 0x30ff60, this.audio.source !== 'none'); led('armed', 0xffa020, this.tx.armed);
    led('rx', 0x30ff60, !st.tx && ph === 'rx'); led('tx', 0xff2a10, st.tx || ph === 'tx');
    this.win.tick(dt); this.moving = moving;
  }
  /* ---------------- pointer, wheel, touch ---------------- */
  bindPointer() {
    if (this.panel.flat) return this.panel.bind(this);
    const el = this.panel.renderer.domElement, ray = new T.Raycaster(), ndc = new T.Vector2();
    const hit = e => { const b = el.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, this.panel.camera); const h = ray.intersectObjects(this.panel.pick, false)[0]; return h ? { ctl: h.object.userData.ctl, uv: h.uv, point: h.point } : null; };
    const centrePx = k => { const v = new T.Vector3(); k.grp.getWorldPosition(v); v.project(this.panel.camera); const b = el.getBoundingClientRect(); return { x: (v.x + 1) / 2 * b.width + b.left, y: (1 - v.y) / 2 * b.height + b.top }; };
    const radiusPx = k => { const c = centrePx(k), v = new T.Vector3(); k.grp.getWorldPosition(v); v.x += k.r / 10; v.project(this.panel.camera); const b = el.getBoundingClientRect(); return Math.abs((v.x + 1) / 2 * b.width + b.left - c.x); };
    const tftPx = uv => ({ x: uv.x * this.tft.W, y: (1 - uv.y) * this.tft.H });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerleave', () => { this.tipKey = null; this.hideTip(); this.tft.cursor = null; this.tft.hoverDigit = null; });
    el.addEventListener('pointerdown', e => {
      const h = hit(e); if (!h) { if (e.button === 0 && this.win.stack.length) this.win.closeTop(); return; }   // a click on the bare panel closes the top window, like ESC
      el.setPointerCapture(e.pointerId);
      if (h.ctl.type === 'knob' && this.panel.knobs[h.ctl.id].slider) {   // fader: drag the cap; a click in the slot moves it a notch that way
        const k = this.panel.knobs[h.ctl.id], b = el.getBoundingClientRect(), px = dx => { const v = new T.Vector3(); k.grp.getWorldPosition(v); v.x += dx; v.project(this.panel.camera); return (v.x + 1) / 2 * b.width + b.left; };
        const left = px(-k.len / 20), lenPx = Math.max(20, px(k.len / 20) - left);
        if (h.ctl.part !== 'cap') { const d = this.knobDef(h.ctl.id), v0 = this.knobVals[h.ctl.id] ?? (d ? d.get() : 0), f0 = d ? (v0 - d.min) / (d.max - d.min) : .5, f = (e.clientX - left) / lenPx; this.knobDelta(h.ctl.id, Math.sign(f - f0) * Math.min(30, Math.abs(f - f0) * 300)); }
        this.dragging = { id: h.ctl.id, slider: true, x: e.clientX, lenPx, t: performance.now() };
      }
      else if (h.ctl.type === 'knob') { const k = this.panel.knobs[h.ctl.id], c = centrePx(k), rp = radiusPx(k), d = Math.hypot(e.clientX - c.x, e.clientY - c.y); this.dragging = { id: h.ctl.id, c, rp, circ: d > rp * .35, a: Math.atan2(e.clientY - c.y, e.clientX - c.x), y: e.clientY, t: performance.now() }; }
      else if (h.ctl.type === 'button') { const o = this.panel.buttons[h.ctl.id]; o.press = 1; this.pressed = h.ctl.id; this.press(h.ctl.id); this.refreshTipAfterPress(h.ctl); }
      else if (h.ctl.type === 'tft') { const p = tftPx(h.uv), f = this.tft.freqAt(p.x, p.y);
        if (f != null && e.button === 0) { const f0 = this.radio.freq; this.spectrum.tuneTo(this.radio, this.spectrum.snapToSignal(this.radio, f)); this.radio.logLine('info', null, `Band scope click: ${(f0 / 1e6).toFixed(6)} → ${(this.radio.freq / 1e6).toFixed(6)} MHz`); this.sfx.play('detent'); }
        else if (e.button === 0 && this.tft.inKeypad(p.x, p.y)) { this.sfx.play('button'); this.win.open('keypad'); }
        else if (e.button === 0 && this.tft.modeAt(p.x, p.y)) this.press('mode:' + this.tft.modeAt(p.x, p.y));   // the mode list in the display: one click changes mode
        else if (e.button === 0 && this.tft.inRect(this.tft.connRect, p.x, p.y) && !this.radio.connected) this.press('cat');   // CONNECTION LOST / NOT CONNECTED: click to connect again
        else if (e.button === 0 && this.tft.inRect(this.tft.otherVfoRect, p.x, p.y)) this.press('vfoAB');                      // the small VFO becomes the main one
        else if (e.button === 0 && this.tft.digitAt(p.x, p.y) != null) {                                                          // a click on a digit: tuning step = that digit
          const st = Math.min(100000, Math.pow(10, this.tft.digitAt(p.x, p.y))); this.settings.set('step', st); this.sfx.play('button');
          this.showTip('step', { title: 'STEP ' + (st >= 1000 ? st / 1000 + ' kHz' : st + ' Hz'), help: 'The dial now moves this digit. Click another digit to change it.' }, e, 1800);
        } }   // the KEYPAD button in the display opens the frequency pad; a click on a digit does nothing
      else if (h.ctl.type === 'meter') { if (e.button === 2) { const s = this.settings; s.set('meterStyle', s.get('meterStyle') === 'digital' ? 'analogue' : 'digital'); } else this.press('meter'); }
    });
    el.addEventListener('pointermove', e => {
      const d = this.dragging;
      if (d) {
        const now = performance.now(), dtm = Math.max(1, now - d.t); let deg;
        if (d.slider) deg = (e.clientX - d.x) / d.lenPx * 300, d.x = e.clientX;
        else if (d.circ) {
          // turning round the knob: near its centre the angle swings wildly (a small slip across the middle looks like half a turn
          // backwards), so there the movement is ignored, and no single mouse event may turn the knob more than 45°
          const a = Math.atan2(e.clientY - d.c.y, e.clientX - d.c.x), r = Math.hypot(e.clientX - d.c.x, e.clientY - d.c.y);
          let da = a - d.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; d.a = a;
          deg = r < d.rp * .3 || Math.abs(da) > Math.PI / 2 ? 0 : clamp(da * 180 / Math.PI, -45, 45);
          if (!deg) { d.t = now; return; }
        }
        else { deg = clamp((d.y - e.clientY) * 1.2, -45, 45); d.y = e.clientY; }
        d.t = now; this.knobDelta(d.id, deg, Math.abs(deg) / dtm * 1000); return;
      }
      const h = hit(e); el.style.cursor = h && (h.ctl.type === 'knob' || h.ctl.type === 'button' || h.ctl.type === 'meter') ? 'pointer' : 'default';
      if (h && h.ctl.type === 'tft') { const p = tftPx(h.uv); this.tft.cursor = p; this.tft.hoverDigit = this.tft.digitAt(p.x, p.y); if (this.tft.freqAt(p.x, p.y) != null) el.style.cursor = 'default'; else if (this.tft.inKeypad(p.x, p.y) || this.tft.hoverDigit != null) el.style.cursor = 'pointer'; }
      else { this.tft.cursor = null; this.tft.hoverDigit = null; }
      this.hoverTip(h, e);
    });
    const up = e => { this.dragging = null; if (this.pressed === 'ptt') this.pttRelease(); this.pressed = null; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => {
      const h = hit(e); if (!h) return; e.preventDefault(); const dir = e.deltaY < 0 ? 1 : -1;
      if (h.ctl.type === 'knob') { const now = performance.now(), sp = this._wt ? 1000 / Math.max(8, now - this._wt) * 25 : 0; this._wt = now; this.knobDelta(h.ctl.id, h.ctl.id === 'vfo' ? dir * 3.6 : dir * (h.ctl.id === 'ritKnob' || h.ctl.id === 'multi' ? 15 : 6), sp); }
      else if (h.ctl.type === 'tft') {
        const p = tftPx(h.uv), dg = this.tft.digitAt(p.x, p.y);
        if (dg != null) { if (!(this.radio.state.lock || this.local.lock)) { this.radio.tune(dir * Math.pow(10, dg)); this.sfx.play('detent', .5); } }
        else if (this.tft.freqAt(p.x, p.y) != null) { const s = this.settings.get('spectrum'); if (e.ctrlKey || e.altKey) { if (s.autoScope !== false) { const fp = clamp(Math.round(((s.floorPos ?? .2) + dir * .05) * 20) / 20, 0, .6); this.settings.patch('spectrum', { floorPos: fp }); this.toast('Noise floor at ' + Math.round(fp * 100) + '% of the scope height', 'info', 1200); } else { const rf = clamp((s.ref ?? -20) - dir * 2, -80, 20); this.settings.patch('spectrum', { ref: rf }); this.toast('Reference level ' + rf + ' dB', 'info', 1200); } } else if (e.shiftKey) this.settings.patch('spectrum', { pan: clamp((s.pan || 0) - dir * .1, -1, 1) }); else this.settings.patch('spectrum', { zoom: clamp((s.zoom || 1) * (dir > 0 ? 1.25 : .8), 1, 32) }); }
      }
    }, { passive: false });
  }
  bindKeys() {
    addEventListener('keydown', e => {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const step = this.settings.get('step'), k = e.key;
      // pointer resting on a digit of the frequency: the arrow keys (and + / −) change that digit
      const dg = this.tft.hoverDigit, up = k === 'ArrowUp' || k === 'ArrowRight' || k === '+', dn = k === 'ArrowDown' || k === 'ArrowLeft' || k === '-';
      if (dg != null && (up || dn)) { e.preventDefault(); if (this.radio.state.lock || this.local.lock) return this.showTip('lock', 'LOCKED – press LOCK to tune'); this.radio.tune((up ? 1 : -1) * Math.pow(10, dg)); this.sfx.play('detent', .5); return; }
      if (k === 'ArrowUp' || k === 'ArrowRight') { e.preventDefault(); this.knobDelta('vfo', 3.6 * (e.shiftKey ? 10 : 1)); }
      else if (k === 'ArrowDown' || k === 'ArrowLeft') { e.preventDefault(); this.knobDelta('vfo', -3.6 * (e.shiftKey ? 10 : 1)); }
      else if (k === 'PageUp') this.radio.tune(step * 100); else if (k === 'PageDown') this.radio.tune(-step * 100);
      else if (k === 'Escape') { this.pttCancel(); if (this.cito.sending) { this.cito.stop(); if (this.tx.phase !== 'rx') this.tx.emergency(); return; } if (this.ardop && this.ardop.link.state !== 'free') { this.ardop.abort(); if (this.tx.phase !== 'rx') this.tx.emergency(); return; } if (this.tx.phase !== 'rx') this.tx.emergency(); this.win.closeTop(); }
      else if (k === 'F11') { e.preventDefault(); this.fullscreen(); }
      else if (/^F[1-8]$/.test(k) && this.win.isOpen('cw')) { e.preventDefault(); this.win.cwMemory(+k.slice(1) - 1); }
      else if (k === 's' || k === 'S') this.press('step');
      else if ((k === 'a' || k === 'A') && !e.ctrlKey && !e.altKey && this.panel.ask && this.panel.ask.box) this.press('askai');
      else if ((k === 't' || k === 'T') && !e.ctrlKey && !e.altKey && !e.repeat) this.press('talk');
      else if ((k === 'v' || k === 'V') && !e.ctrlKey && !e.altKey) this.press('voice');
      else if (k === 'l' && e.ctrlKey) { e.preventDefault(); this.win.open('log'); }
      else if (k === 'Enter' && e.ctrlKey) this.win.open('keypad');
      else if (k === ' ' && (this.settings.get('spaceIsPtt'))) { e.preventDefault(); this.pttPress(); }
    });
    addEventListener('keyup', e => { if (e.key === ' ' && this.settings.get('spaceIsPtt')) this.pttRelease(); });
  }
  /** Pointer over a control: its tip appears when the pointer arrives, stays up to 7 s, and goes when the pointer leaves.
      Moving within the same control only moves the tip (knob values are refreshed). */
  hoverTip(h, e) {
    if (this.settings.get('helpTips') === false) { if (this.tipKey) this.hideTip(); return; }   // switched off in SETTINGS → Display
    let key = null, extra = {};
    if (h && h.ctl.type === 'tft') { const p = { x: h.uv.x * this.tft.W, y: (1 - h.uv.y) * this.tft.H }; extra.zone = this.tft.freqAt(p.x, p.y) != null ? 'scope' : this.tft.inKeypad(p.x, p.y) ? 'keypad' : null; if (extra.zone) key = 'tft:' + extra.zone; }   // no tip over the digits: it would cover them
    else if (h) key = h.ctl.type + ':' + h.ctl.id;
    if (!key) { this.tipKey = null; this.hideTip(); return; }
    const t = $('tip');
    this._tipBelow = key === 'tft:keypad';   // under the pointer, so it does not cover the frequency
    if (key !== this.tipKey) { this.tipKey = key; const tip = tipFor(this, h.ctl, extra); if (!tip) { this.hideTip(); return; } this.showTip(key, tip, e, extra.zone === 'scope' ? 4000 : 7000); return; }
    if (t.style.display === 'none') return;
    if (h.ctl.type === 'knob') { const tip = tipFor(this, h.ctl, extra); if (tip) $('tipTitle').textContent = tip.title; }
    this.placeTip(e);
  }
  /** after a switch-type button is pressed, the tip shows its new state (buttons that open windows hide the tip) */
  refreshTipAfterPress(ctl) {
    if (this.settings.get('helpTips') === false) return;
    const key = 'button:' + ctl.id, live = /^(band:|mode:)/.test(ctl.id) || ['att', 'pre', 'agcF', 'agcM', 'agcS', 'nb', 'nr', 'anf', 'notch', 'vox', 'bkin', 'keyer', 'tuner', 'moni', 'mute', 'lock', 'vfoAB', 'aeqb', 'swap', 'split', 'rit', 'xit', 'meter', 'bstk', 'power', 'ptt', 'stop'].includes(ctl.id);
    if (!live) { this.hideTip(); return; }
    setTimeout(() => { if (this.tipKey !== key || $('tip').style.display === 'none') return; const tip = tipFor(this, ctl); if (tip) this.showTip(key, tip, null, 5000); }, 250);
  }
  /** text: a line, or { title, help } */
  showTip(id, text, e, ms = 1600) {
    const t = $('tip'); if (!text) return; const o = typeof text === 'string' ? { title: text } : text;
    $('tipTitle').textContent = o.title || ''; $('tipHelp').textContent = o.help || ''; $('tipHelp').style.display = o.help ? 'block' : 'none';
    t.style.display = 'block'; if (e) this.placeTip(e);
    clearTimeout(this.tipT); this.tipT = setTimeout(() => this.hideTip(), ms);
  }
  placeTip(e) {
    const t = $('tip'), w = t.offsetWidth, hgt = t.offsetHeight;
    let x = e.clientX + 18, y = this._tipBelow ? e.clientY + 28 : e.clientY - hgt - 14; if (x + w > innerWidth - 8) x = Math.max(8, e.clientX - w - 18); if (y < 8) y = e.clientY + 24;
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  hideTip() { $('tip').style.display = 'none'; }
  toast(msg, kind = 'info', ms = 3200) {
    const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = msg; $('toasts').appendChild(d);
    if (kind === 'danger' || kind === 'warn') this.sfx.play('warn', kind === 'danger' ? 1 : .5);
    setTimeout(() => { d.style.opacity = 0; setTimeout(() => d.remove(), 400); }, kind === 'danger' ? 9000 : ms);
  }
  fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => { }); }
}
// The embedded fonts must be ready before the panel engraving and display are painted.
window.addEventListener('DOMContentLoaded', async () => {
  try { await Promise.all(['500 20px Roboto', '600 20px Roboto', 'italic 900 20px Inter', '600 20px Inter', '300 20px "Inter Display"', '400 20px "Inter Display"'].map(f => document.fonts.load(f))); } catch (e) { }
  try { new App(); } catch (e) { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;position:fixed;top:10px;left:10px;z-index:200">' + e.stack + '</pre>'); }
});
