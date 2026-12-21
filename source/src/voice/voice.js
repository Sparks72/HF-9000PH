/* ==========================================================================
   VOICE CONTROL – "Radio, forty metres".
   Chrome's own speech recognition, run on this PC (Chrome 139 or newer fetches its English pack once).
   Everything the voice does goes through the same paths as the panel buttons and knobs,
   so the transmit protection, the lock and the radio's own limits all still apply.
   ========================================================================== */
import { findCommand, modeSay, freqSay, HELP_LINES } from './commands.js';

const BAND_SAY = { 160: 'One sixty metres', 80: 'Eighty metres', 60: 'Sixty metres', 40: 'Forty metres', 30: 'Thirty metres', 20: 'Twenty metres', 17: 'Seventeen metres', 15: 'Fifteen metres', 12: 'Twelve metres', 10: 'Ten metres', 6: 'Six metres' };
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LANG = 'en-US', LOCAL = { langs: [LANG], processLocally: true };

export class VoiceControl {
  constructor(app) {
    this.app = app; this.on = false; this.state = 'off';   // off | starting | listening | error
    this.armedUntil = 0; this.quietUntil = 0; this.history = []; this.rec = null; this.track = null; this.online = false;
    this.SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  /* ---------------- banner (large, top centre) ---------------- */
  banner(main, sub = '', ms = 0) {
    let b = document.getElementById('voiceBanner');
    if (!b) {
      b = document.createElement('div'); b.id = 'voiceBanner';
      b.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9000;background:rgba(8,14,10,.92);border:2px solid #3cff8a;border-radius:12px;padding:10px 22px;color:#dfffe8;font:600 22px/1.3 system-ui,sans-serif;text-align:center;max-width:80vw;box-shadow:0 6px 30px #000a';
      b.innerHTML = '<div id="voiceMain"></div><div id="voiceSub" style="font:400 17px/1.35 system-ui,sans-serif;color:#9fd8b0;margin-top:4px;white-space:pre-line"></div><div id="voiceBtns" style="margin-top:6px"></div>';
      document.body.appendChild(b);
    }
    b.style.display = 'block'; b.style.borderColor = this.state === 'error' ? '#ff6a3a' : '#3cff8a';
    b.querySelector('#voiceMain').textContent = main; b.querySelector('#voiceSub').textContent = sub; b.querySelector('#voiceBtns').innerHTML = '';
    clearTimeout(this._bt); if (ms) this._bt = setTimeout(() => this.idleBanner(), ms);
    return b;
  }
  idleBanner() {
    if (!this.on || this.hidden) { const b = document.getElementById('voiceBanner'); if (b) b.style.display = 'none'; return; }
    if (this.state !== 'listening') return;
    const b = this.banner('🎤 Listening', 'Say "Radio" and a command'), x = b.querySelector('#voiceBtns');
    x.innerHTML = `<div style="font:400 15px system-ui;color:#9fd8b0">Voice microphone: <select id="voiceMicSel" title="The microphone you speak commands into. The radio's receive audio is set separately in SETTINGS → Audio." style="font:600 17px system-ui;padding:4px 8px;max-width:460px;cursor:pointer"><option>${esc(this.micName || 'Windows default microphone')}</option></select></div>
      ${this.plain ? '<div style="font:400 14px system-ui;color:#ffb070">Chrome is using the Windows default recording device – set your desk microphone as default in Windows, or update Chrome.</div>' : ''}
      <div style="margin:5px auto 2px;width:260px;height:10px;background:#123;border-radius:5px;overflow:hidden"><div id="voiceLvl" style="height:100%;width:0;background:#3cff8a;transition:width .1s"></div></div>
      <div id="voiceHeard" style="font:400 15px system-ui;color:#c8e8d0;min-height:19px">${this.lastHeard ? 'Heard: "' + esc(this.lastHeard) + '"' : 'Nothing heard yet – speak and watch the bar move'}</div>
      ${this.echoWarning() ? '<div style="font:600 15px system-ui;color:#ffb070;margin-top:4px;white-space:pre-line">' + esc(this.echoWarning()) + '</div>' : ''}`;
    const row = document.createElement('div'); row.style.marginTop = '6px'; x.appendChild(row);
    for (const [label, tip, fn] of [['📋 Commands', 'Show what you can say', () => this.showHelp()], ['▁ Hide', 'Hide this box – voice control keeps listening. Press VOICE to show it again.', () => this.hide()], ['■ Stop voice', 'Stop listening', () => this.stop('Voice control off')]]) {
      const b = document.createElement('button'); b.textContent = label; b.title = tip; b.style.cssText = 'font:600 17px system-ui;margin:4px 6px;padding:7px 16px;cursor:pointer;border-radius:8px'; b.onclick = e => { e.stopPropagation(); fn(); }; row.appendChild(b);
    }
    this.fillMicList();
  }
  hide() { this.hidden = true; const b = document.getElementById('voiceBanner'); if (b) b.style.display = 'none'; }
  /** fills the microphone list in the banner; choosing one restarts listening on it at once */
  async fillMicList() {
    const sel = document.getElementById('voiceMicSel'); if (!sel || sel._filled) return; sel._filled = true;
    const A = this.app, pat = A.radioAudioPattern ? A.radioAudioPattern() : /QMX/;
    let ins = []; try { ins = (await A.audio.devices()).inputs.filter(d => !/^(default|communications)$/.test(d.deviceId)); } catch { }
    if (!ins.length || !document.body.contains(sel)) return;
    const cur = this.track && this.track.getSettings ? this.track.getSettings().deviceId : null;
    sel.innerHTML = ins.map(d => `<option value="${esc(d.deviceId)}"${d.deviceId === cur ? ' selected' : ''}>${esc(d.label || 'Microphone')}${pat.test(d.label) ? '  (the radio – not for voice)' : ''}</option>`).join('');
    sel.onclick = e => e.stopPropagation();
    sel.onchange = () => { A.settings.set('voiceMic', sel.value); this.restartMic(); };
  }
  async restartMic() {
    const rec = this.rec; this.rec = null; try { rec && rec.abort(); } catch { } this.stopMeter();
    try { this.track && this.track.stop(); } catch { } this.track = null; this.plain = false; this.lastHeard = '';
    this.on = false; await this.start();
  }
  /** Why the operator may hear his own voice: receive audio taken from a microphone, or the transmit monitor */
  echoWarning() {
    const A = this.app, au = A.audio;
    if (au && au.source === 'audio' && au.deviceLabel && A.radioAudioPattern && !A.radioAudioPattern().test(au.deviceLabel)) return '⚠ Receive audio is coming from "' + au.deviceLabel + '", not the radio – that is the echo you hear.\nSETTINGS → Audio: choose the QMX as the receive input.';
    if (A.txAudio && A.txAudio.monitorOn) return '⚠ MONI (transmit monitor) is on – you hear your microphone. Press MONI to switch it off.';
    return '';
  }
  /** a level bar from the voice microphone: proves the chosen microphone reaches the voice engine. Plays nothing. */
  startMeter() {
    this.stopMeter(); if (!this.track) return;
    try {
      const ctx = new AudioContext(), src = ctx.createMediaStreamSource(new MediaStream([this.track])), an = ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
      const buf = new Float32Array(an.fftSize); this.meter = { ctx };
      this.meter.timer = setInterval(() => { an.getFloatTimeDomainData(buf); let e = 0; for (const v of buf) e += v * v; const db = 10 * Math.log10(e / buf.length + 1e-10); this.level = db; const el = document.getElementById('voiceLvl'); if (el) el.style.width = Math.max(0, Math.min(100, (db + 60) / 50 * 100)) + '%'; }, 100);
    } catch { }
  }
  stopMeter() { if (this.meter) { clearInterval(this.meter.timer); try { this.meter.ctx.close(); } catch { } this.meter = null; } }
  button(label, fn) { const b = document.createElement('button'); b.textContent = label; b.className = 'big'; b.style.cssText = 'font:600 17px system-ui;margin:4px 6px;padding:6px 14px;cursor:pointer'; b.onclick = e => { e.stopPropagation(); fn(); }; document.getElementById('voiceBtns').appendChild(b); }
  showHelp() { this.hidden = false; this.banner('You can say:', HELP_LINES.join('\n'), 60000); this.button('✕ Close', () => this.idleBanner()); }

  /* ---------------- speaking ---------------- */
  say(text) {
    if (!text) return; const ss = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null; this.lastSaid = text;
    if (!ss || this.app.settings.get('voiceSpeak') === false) return;
    try {
      ss.cancel(); const u = new SpeechSynthesisUtterance(text);
      const vs = ss.getVoices(), v = vs.find(x => x.lang === 'en-GB' && x.localService) || vs.find(x => x.lang === 'en-GB') || vs.find(x => /^en/.test(x.lang));
      if (v) u.voice = v; u.lang = v ? v.lang : 'en-GB'; u.rate = 1.05;
      this.quietUntil = performance.now() + 600 + text.length * 80;    // the radio must not hear itself speak
      u.onend = () => { this.quietUntil = performance.now() + 400; };
      ss.speak(u);
    } catch { /* no speech output: the banner still shows it */ }
  }

  /* ---------------- switching on and off ---------------- */
  /** VOICE button: on → shows the box if it was hidden, otherwise stops; off → starts */
  toggle() { if (this.on && this.hidden) { this.hidden = false; this.idleBanner(); return true; } return this.on ? this.stop('Voice control off') : this.start(); }
  async start() {
    const A = this.app;
    if (!this.SR) { this.state = 'error'; this.banner('Voice control needs Google Chrome', 'This browser has no speech recognition. Use Chrome 139 or newer on Windows.', 9000); return false; }
    this.on = true; this.hidden = false; this.state = 'starting'; this.banner('🎤 Starting voice control…');
    // Chrome does not allow speech recognition on a page opened as a file (file:///…)
    if (location.protocol === 'file:') { this.fail('Voice control cannot run from a file', 'Chrome only allows speech recognition on a web address.\nStart the HF-9000PH with Start_HF9000PH.bat (http://localhost…) or open sparks72.github.io/HF-9000PH.'); return false; }
    // offline (on this PC): Chrome 139+ fetches its English pack once, then works without the internet
    if (!this.online) {
      const SR = this.SR;
      try {
        let st = SR.available ? await SR.available(LOCAL) : SR.availableOnDevice ? await SR.availableOnDevice(LANG) : 'unknown';
        if (st === 'downloadable' || st === 'downloading') {
          this.banner('⬇ Fetching Chrome\'s English speech pack…', 'Only this once. After that voice control works without the internet.');
          const ok = SR.install ? await SR.install(LOCAL) : SR.installOnDevice ? await SR.installOnDevice(LANG) : false;
          st = ok ? 'available' : 'unavailable';
        }
        if (st === 'unavailable' || st === 'unknown') return this.offerOnline(st);
      } catch (e) { return this.offerOnline('error'); }
    }
    // the PC microphone – the one chosen for transmit, or the first input that is not the radio (never the QMX).
    // If that one cannot be opened, the Windows default microphone is tried.
    this.track = null; let err = null;
    let id = A.settings.get('voiceMic') || null; if (!id) try { id = A.rade && A.rade.micDevice ? await A.rade.micDevice() : A.settings.get('audio').micId; } catch { }
    for (const c of [id ? { deviceId: { exact: id } } : null, {}]) {
      if (!c) continue;
      try { const s = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ echoCancellation: true, noiseSuppression: true }, c) }); this.track = s.getAudioTracks()[0]; this.micName = this.track && this.track.label; err = null; break; }
      catch (e) { err = e; A.radio.logLine && A.radio.logLine('info', null, 'Voice: microphone ' + (c.deviceId ? 'chosen' : 'default') + ' – ' + e.name + ' ' + e.message); }
    }
    if (err) { this.micFail(err); return false; }
    this.listen(); return true;
  }
  fail(main, sub) { this.stopMeter(); this.on = false; this.state = 'error'; try { this.rec && this.rec.abort(); } catch { } this.rec = null; this.banner('⚠ ' + main, sub); this.button('Close', () => { document.getElementById('voiceBanner').style.display = 'none'; }); this.app.radio.logLine && this.app.radio.logLine('info', null, 'Voice: ' + main + ' – ' + sub.replace(/\n/g, ' ')); }
  micFail(e) {
    const why = { NotAllowedError: ['The microphone is not allowed for this page', 'Click the padlock left of the address → Microphone → Allow, then press VOICE again.\nAlso check Windows: Settings → Privacy → Microphone → "Let desktop apps use the microphone".'],
      NotReadableError: ['Windows would not open the microphone', 'Another program may hold it exclusively, or the driver failed.\nClose other programs using it, or untick "Allow applications to take exclusive control" in the Windows sound settings.'],
      NotFoundError: ['No microphone found', 'Plug in a microphone or headset, then press VOICE again.'],
      OverconstrainedError: ['The chosen microphone was not found', 'Choose the microphone again in SETTINGS → Audio.'] }[e.name] || ['The microphone could not be opened', ''];
    this.fail(why[0], why[1] + '\n(' + e.name + (e.message ? ': ' + e.message : '') + ')');
  }
  offerOnline(why) {
    this.state = 'error'; this.on = false;
    const b = this.banner('Offline speech is not available in this Chrome', 'Chrome 139 or newer can recognise English on this PC.\nUpdate Chrome (Menu → Help → About Google Chrome), or use Google\'s online recognition for now.');
    this.button('Use online recognition', () => { this.online = true; this.start(); });
    this.button('Close', () => { b.style.display = 'none'; });
    return false;
  }
  listen() {
    const rec = new this.SR(); this.rec = rec;
    rec.lang = LANG; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 3;
    if (!this.online) { try { rec.processLocally = true; } catch { } if ('mode' in rec) try { rec.mode = 'ondevice-only'; } catch { } }
    rec.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r.isFinal) { if (performance.now() > this.quietUntil && /radio/i.test(r[0].transcript)) this.banner('🎤 ' + r[0].transcript.trim() + ' …'); continue; }
        const alts = []; for (let k = 0; k < r.length; k++) alts.push(r[k].transcript);
        this.handleText(alts);
      }
    };
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed') {
        // first try again without handing Chrome our microphone track, then report what Chrome said
        if (this.track && !this.plain) { this.plain = true; this.app.radio.logLine && this.app.radio.logLine('info', null, 'Voice: recognition refused the microphone track – trying Chrome\'s own microphone'); return; }
        this.fail('Chrome refused speech recognition', 'The microphone itself works' + (this.micName ? ' (' + this.micName + ')' : '') + '.\nChrome said: not-allowed' + (e.message ? ' – ' + e.message : '') + '\nIn Chrome: Settings → Privacy and security → Site settings → Microphone: allow this page.');
      }
      else if (e.error === 'language-not-supported' || e.error === 'service-not-allowed') { this.offerOnline(e.error); }
      else if (e.error === 'network') { this.on = false; this.state = 'error'; this.banner('Voice control lost the internet', this.online ? 'Online recognition needs the internet.' : '', 9000); }
      else this.app.radio.logLine && this.app.radio.logLine('info', null, 'Voice: ' + e.error);
    };
    rec.onend = () => { if (this.on && this.rec === rec) setTimeout(() => { if (this.on && this.rec === rec) this.startRec(rec); }, 250); };
    this.startRec(rec);
    this.state = 'listening'; this.startMeter();
    this.idleBanner();
    this.say('Voice control on');
  }
  startRec(rec) { try { if (this.track && this.track.readyState === 'live' && !this.plain) rec.start(this.track); else rec.start(); } catch (e) { try { rec.start(); } catch { } } }
  stop(msg) {
    this.stopMeter(); this.plain = false; this.lastHeard = '';
    this.on = false; this.state = 'off'; const rec = this.rec; this.rec = null;
    try { rec && rec.abort(); } catch { } try { this.track && this.track.stop(); } catch { } this.track = null;
    if (msg) { this.banner(msg, '', 2500); this.say(msg); } else this.idleBanner();
    return true;
  }

  /* ---------------- what was heard ---------------- */
  /** text: a string or a list of alternatives (best first). Returns the command done, or null. */
  handleText(text) {
    const alts = Array.isArray(text) ? text : [text], A = this.app, now = performance.now();
    const transmitting = A.tx.phase !== 'rx' || !!(A.rade && A.rade.tx && A.rade.tx.on);
    if (now < this.quietUntil && !alts.some(t => /^\s*stop\b/i.test(t))) return null;   // our own spoken reply
    let found = null;
    for (const t of alts) { const f = findCommand(t, { armed: now < this.armedUntil, transmitting }); if (f && (f.callOnly || f.cmd)) { found = f; break; } if (f && !found) found = f; }
    this.lastHeard = alts[0].trim(); const hd = document.getElementById('voiceHeard'); if (hd) hd.textContent = 'Heard: "' + this.lastHeard + '"';
    if (!found) return null;
    if (found.callOnly) { this.armedUntil = now + 5000; this.banner('🎤 Yes?', 'Say the command'); this.say('Yes'); return { type: 'call' }; }
    this.armedUntil = 0;
    const cmd = found.cmd;
    if (!cmd) { this.banner('❓ "' + found.heard + '"', 'Not understood. Say "Radio, help" for the list.', 5000); this.say('Say again'); return null; }
    if (transmitting && !(cmd.type === 'stop' || (cmd.type === 'tx' && !cmd.on))) { this.banner('Transmitting', 'Only "Receive" or "Stop" while transmitting', 4000); return null; }
    let reply = '';
    try { reply = this.run(cmd); } catch (e) { reply = 'That did not work'; console.error(e); }
    { const hid = this.hidden; this.hidden = false; this.banner('🎤 ' + found.heard, reply || '', 5000); this.hidden = hid; } this.say(reply);
    A.radio.logLine && A.radio.logLine('info', null, `Voice: "${found.heard}" → ${cmd.type}${reply ? ' – ' + reply : ''}`);
    return cmd;
  }

  remember() { const r = this.app.radio; this.history.push({ f: r.freq, mode: r.state.mode }); if (this.history.length > 20) this.history.shift(); }
  isOn(id) { const A = this.app, st = A.radio.state, rt = A.ctlRoute ? A.ctlRoute(id) : 'radio'; if (id === 'lock') return !!(st.lock || A.local.lock); if (id === 'split' || id === 'rit' || id === 'xit') return !!st[id]; return rt === 'radio' ? !!st[id] : !!A.local[id]; }
  /** a knob set to value v through the same path as turning it */
  setKnob(id, v) { const A = this.app, d = A.knobDef(id); if (!d) return false; const cur = A.knobVals[id] ?? d.get(); A.knobDelta(id, (v - cur) / (d.max - d.min) * 300); return true; }

  /** does one command; returns the short spoken reply */
  run(c) {
    const A = this.app, r = A.radio, st = r.state;
    if (!A.powered && !['stop', 'voiceOff', 'help', 'time'].includes(c.type)) return 'The radio is switched off';
    const locked = () => st.lock || A.local.lock;
    switch (c.type) {
      case 'stop': if (A.tx.phase !== 'rx' || (A.rade && A.rade.tx && A.rade.tx.on)) { if (A.rade && A.rade.tx && A.rade.tx.on) A.rade.endOver(); A.press('stop'); return 'Receive'; } r.stopCW && r.stopCW(); return 'Stopped';
      case 'voiceOff': setTimeout(() => this.stop(), 50); return 'Voice control off';
      case 'help': setTimeout(() => this.showHelp(), 100); return 'Here is what you can say';
      case 'time': { const d = new Date(); return 'It is ' + d.getUTCHours() + ' ' + String(d.getUTCMinutes()).padStart(2, '0') + ' U T C'; }
      case 'report': return freqSay(r.freq) + ', ' + modeSay(A.rade && A.rade.active ? 'RADE' : st.mode) + (st.vfo === 'B' ? ', V F O B' : '');
      case 'band': if (locked()) return 'The dial is locked'; if (!r.bandOk(c.band)) return BAND_SAY[c.band] + ' is not on this radio'; this.remember(); A.bandPress(c.band); return BAND_SAY[c.band];
      case 'freq': if (locked()) return 'The dial is locked'; this.remember(); r.setFreq(c.hz); return freqSay(c.hz);
      case 'tune': { if (locked()) return 'The dial is locked'; this.remember(); const step = A.settings.get('step'), d = c.hz != null ? c.hz : c.steps * step; r.setFreq(Math.round((r.freq + d) / 10) * 10); return c.hz != null ? (d > 0 ? 'Up ' : 'Down ') + (Math.abs(d) >= 1000 ? Math.abs(d) / 1000 + ' k' : Math.abs(d)) : (d > 0 ? 'Up' : 'Down'); }
      case 'step': A.settings.set('step', c.hz); return 'Step ' + (c.hz >= 1000 ? c.hz / 1000 + ' k' : c.hz + ' hertz');
      case 'mode': {
        if (c.mode === 'RADE') { if (A.rade && A.rade.active) return 'RADE is on'; A.press('mode:RADE'); return 'Starting RADE'; }
        let m = c.mode; if (m === 'USB-D' && !r.modeOk(m)) m = r.modeOk('DATA') ? 'DATA' : 'USB'; if (m === 'RTTY' && !r.modeOk(m)) return 'R T T Y is not on this radio';
        if (!r.modeOk(m)) return modeSay(m) + ' is not on this radio';
        this.remember(); A.press('mode:' + m); return modeSay(m);
      }
      case 'volume': {
        if (c.delta != null || c.set != null) { if (A.local.mute) A.press('mute'); const d = A.knobDef('af'), cur = A.knobVals.af ?? d.get(), v = Math.max(0, Math.min(1, c.set != null ? c.set : cur + c.delta)); this.setKnob('af', v); return c.set != null ? 'Volume ' + Math.round(v * 100) : c.delta > 0 ? 'Louder' : 'Quieter'; }
        return '';
      }
      case 'mute': if (!!A.local.mute !== c.on) A.press('mute'); return c.on ? 'Muted' : 'Sound on';
      case 'switch': {
        const id = c.id; if (id === 'lock') { if (this.isOn('lock') !== c.on) A.press('lock'); return c.on ? 'Dial locked' : 'Dial unlocked'; }
        if (['split', 'rit', 'xit'].includes(id) && !r.supports(id)) return c.name + ' is not on this radio';
        if (A.ctlRoute && !['split', 'rit', 'xit', 'notch'].includes(id) && A.ctlRoute(id) === 'none') return c.name + ' is not available';
        const want = c.on == null ? !this.isOn(id) : c.on; if (this.isOn(id) !== want) A.press(id);
        return c.name.charAt(0).toUpperCase() + c.name.slice(1) + (want ? ' on' : ' off');
      }
      case 'agc': { if (c.speed === 'off') return 'A G C off is not offered'; const id = 'agc' + c.speed[0].toUpperCase(); A.press(id); return 'A G C ' + c.speed; }
      case 'filter': {
        const cw = (st.mode || '').startsWith('CW'), hz = c.hz != null ? c.hz : c.preset === 'narrow' ? (cw ? 400 : 1800) : c.preset === 'wide' ? (cw ? 1000 : 2800) : (cw ? 600 : 2400);
        this.setKnob('width', hz); return 'Filter ' + (c.preset || hz + ' hertz');
      }
      case 'vfo': if (st.vfo !== c.vfo) A.press('vfoAB'); return 'V F O ' + c.vfo;
      case 'press': if (!r.supports(c.id)) return 'Not on this radio'; A.press(c.id); return c.say;
      case 'memStore': A.press('mwr'); return 'Store memory';
      case 'memRecall': {
        if (locked()) return 'The dial is locked';
        A.mem.list().then(list => { const m = list.find(x => x.ch === c.ch); if (!m) { this.banner('Memory ' + c.ch + ' is empty', '', 3500); this.say('Memory ' + c.ch + ' is empty'); return; } this.remember(); r.setFreq(m.freq); if (m.mode && r.modeOk(m.mode)) r.setMode(m.mode); A.sfx.play('memory'); this.banner('Memory ' + c.ch, freqSay(m.freq) + ' ' + (m.call || m.name || ''), 4000); this.say('Memory ' + c.ch + ', ' + freqSay(m.freq)); });
        return '';
      }
      case 'undo': { const h = this.history.pop(); if (!h) return 'Nothing to undo'; r.setFreq(h.f); if (h.mode && h.mode !== st.mode && r.modeOk(h.mode)) r.setMode(h.mode); return 'Back to ' + freqSay(h.f); }
      case 'tx':
        if (!c.on) { if (A.rade && A.rade.tx && A.rade.tx.on) { A.rade.endOver(); return 'Receive'; } if (A.tx.phase !== 'rx') A.tx.ptt(false); return 'Receive'; }
        if (A.rade && A.rade.active) { if (!A.rade.tx.on) A.rade.startOver(); return 'Transmit'; }
        { const why = A.tx.blockReason && A.tx.blockReason(); if (why) { A.toast(why, 'warn'); return 'Transmit is not enabled'; } }
        return A.tx.ptt(true) ? 'Transmit' : 'Transmit refused';
    }
    return '';
  }
}
