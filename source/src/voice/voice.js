/* ==========================================================================
   VOICE CONTROL – "Radio, forty metres".
   Chrome's own speech recognition, run on this PC (Chrome 139 or newer fetches its English pack once).
   Everything the voice does goes through the same paths as the panel buttons and knobs,
   so the transmit protection, the lock and the radio's own limits all still apply.
   ========================================================================== */
import { findCommand, modeSay, freqSay, HELP_LINES, parseCommand, aiMay } from './commands.js';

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
    b.querySelector('#voiceMain').style.cssText = ''; b.querySelector('#voiceMain').textContent = main; b.querySelector('#voiceSub').textContent = sub; b.querySelector('#voiceBtns').innerHTML = '';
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
    if (this.speechToRadio) return '⚠ Windows sends the spoken answers to the radio, so you cannot hear them.\nWindows: Settings → System → Sound → Output: choose your loudspeakers.';
    if (A.micIn) return '⚠ You hear the microphone "' + au.deviceLabel + '", not the radio.\nSay "radio sound" to hear the radio.';
    if (this.noSpeech) return '⚠ Windows does not speak. Check the loudspeakers in Windows: Settings → System → Sound.';
    if (au && au.source === 'audio' && au.deviceLabel && A.radioAudioPattern && !A.radioAudioPattern().test(au.deviceLabel)) return '⚠ Receive audio is coming from "' + au.deviceLabel + '", not the radio – that is the echo you hear.\nSETTINGS → Audio: choose the QMX as the receive input.';
    if (A.txAudio && A.txAudio.monitorOn) return 'MON is on: you hear your microphone while you transmit.';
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
  /** always: read aloud even when the spoken confirmations are off (the answer of ASK AI, which has its own QUIET key) */
  say(text, plain, always) {
    if (!text) return; const ss = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null; this.lastSaid = text;
    if (!ss || (!always && this.app.settings.get('voiceSpeak') === false) || this.speechToRadio) return;
    try {
      ss.cancel(); const u = new SpeechSynthesisUtterance(text);
      const vs = ss.getVoices(), v = plain ? null : vs.find(x => /^en.GB/.test(x.lang) && x.localService) || vs.find(x => /^en/.test(x.lang) && x.localService) || vs.find(x => /^en.GB/.test(x.lang)) || vs.find(x => /^en/.test(x.lang));   // a voice of this PC first: the ones from the internet are sometimes silent
      if (v) u.voice = v; u.lang = v ? v.lang : 'en-GB'; u.rate = 1.05;
      this.quietUntil = performance.now() + 600 + text.length * 80; this.utt = u;    // the radio must not hear itself speak
      u.onend = () => { if (this.utt === u) this.quietUntil = performance.now() + 400; };
      u.onstart = () => { this.spoke = true; this.noSpeech = false; clearTimeout(this._sp); }; clearTimeout(this._sp);
      this._sp = setTimeout(() => { if (this.utt !== u) return; if (!plain) return this.say(text, true, always); this.noSpeech = true; this.quietUntil = 0; this.app.radio.logLine && this.app.radio.logLine('info', null, 'Voice: Windows did not speak the answer (' + vs.length + ' voices)'); }, 2500);   // once more with the standard voice
      ss.speak(u);
    } catch { /* no speech output: the banner still shows it */ }
  }

  /* ---------------- 4.19: the radio is quiet while the operator speaks ---------------- */
  /** quiet until the command is done and answered: as long as one of these holds – waiting for words, words arriving, the AI is thinking, the program is speaking */
  duck() {
    const A = this.app, set = on => { A.audio.setDuck(on);
      // no radio sound in this PC: the operator listens to the radio's own loudspeaker, so that one is turned down and up again
      if (on && this.duckAf == null && A.audio.source === 'none' && A.radio.state.af > 0 && A.ctlRoute('af') === 'radio') { this.duckAf = A.knobVals.af ?? A.radio.state.af; A.radio.setControl('af', 0); }
      if (!on && this.duckAf != null) { const v = this.duckAf; this.duckAf = null; A.knobVals.af = v; A.radio.setControl('af', v); } if (A.rade && A.rade.setVolume) try { A.rade.setVolume(); } catch { } };
    set(true); this.duckEnd = performance.now() + 45000; if (this._dk) return;   // never longer than 45 s
    this._dk = setInterval(() => {
      const now = performance.now(), busy = this.on && (this.talkWait || now < this.armedUntil || now < (this.wordsUntil || 0) || this.aiBusy || now < this.quietUntil);
      if (this.talking && (!this.on || (!this.talkWait && now >= this.armedUntil))) { const none = this.on && !this.talkHeard; this.talking = false; if (none) { this.banner('Nothing heard', 'Press TALK and speak.', 3000); this.cue(false); this.say('Nothing heard'); return; } }
      if (busy && now < this.duckEnd) return; clearInterval(this._dk); this._dk = null; set(false);
    }, 120);
  }
  /** TALK: the radio goes quiet, then one sentence without the word "Radio". A second press ends it. */
  async talk() {
    const A = this.app; if (A.tx.phase !== 'rx' || (A.rade && A.rade.tx && A.rade.tx.on)) return A.toast('TALK works on receive only', 'info');
    if (this.talking) { this.talking = this.talkWait = false; this.armedUntil = this.wordsUntil = 0; this.idleBanner(); this.cue(false); return this.say('Cancelled'); }
    this.talking = this.talkWait = true; this.talkHeard = this.aiBusy = false; this.aiRun = (this.aiRun || 0) + 1; this.checkSpeech(); this.utt = null; this.quietUntil = 0; try { speechSynthesis.cancel(); } catch { }
    if (!this.on) { if (!await this.start()) { this.talking = this.talkWait = false; return; } if (!this.talking) return; } this.duck();
    const run = this.talkRun = (this.talkRun || 0) + 1, go = () => { if (run !== this.talkRun || !this.talkWait) return; this.talkWait = false; this.armedUntil = performance.now() + 9000; this.cue(true); this.shout('🎤 Speak now', this.echoWarning() || 'Just say what you want. The radio is quiet.'); };
    // begin afresh, so that what the loudspeaker said before does not end up in the sentence
    const rec = this.rec; this.onStarted = go; this.shout('🎤 One moment …', ''); if (rec) try { rec.abort(); } catch { } setTimeout(go, 1500);
  }
  /** 4.21: the answer in writing, large, with what was heard small below it. "C W" is for the voice; on the screen it is CW. */
  result(reply, heard, more = '') {
    const t = String(reply).replace(/\bV F O /g, 'VFO\u00a7').replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1').replace(/\u00a7/g, ' '), bad = /\bnot\b|\bnothing\b|cannot|refused|is locked|is off$|is empty|there is no|hear a microphone/i.test(t);
    this.shout((bad ? '✖ ' : '✔ ') + t.charAt(0).toUpperCase() + t.slice(1), 'You said: "' + heard + '"' + (more ? '\n' + more : ''), 9000);
    const m = document.getElementById('voiceMain'); if (m) { m.style.fontSize = t.length > 70 ? '24px' : '34px'; m.style.color = bad ? '#ffb070' : '#ffffff'; }
  }
  shout(a, b, ms) { const hid = this.hidden; this.hidden = false; this.banner(a, b, ms); this.hidden = hid; }

  /** Spoken answers always go to the standard loudspeakers of Windows. If that is the radio's sound card, nobody hears them – and they must not go there. */
  async checkSpeech() { const A = this.app; try { const d = (await A.audio.devices()).outputs.find(x => x.deviceId === 'default'); this.speechToRadio = !!d && A.radioAudioPattern().test(d.label); } catch { } return !this.speechToRadio; }
  where() { const A = this.app, r = A.radio; return freqSay(r.freq) + ', ' + modeSay(A.rade && A.rade.active ? 'RADE' : r.state.mode) + (r.connected ? '' : '. But the radio is not connected'); }
  /** 4.22: SPEAK key. Off: the answers come in writing only; the two notes of TALK stay. */
  speakOn(on = this.app.settings.get('voiceSpeak') === false) { const t = 'Spoken answers ' + (on ? 'on' : 'off'); this.app.settings.set('voiceSpeak', on); if (!on) { this.utt = null; clearTimeout(this._sp); this.quietUntil = 0; try { speechSynthesis.cancel(); } catch { } } else this.say(t); return t; }
  cue(up) { if (!this.app.audio.cue(up)) this.app.sfx.play(up ? 'connect' : 'disconnect'); }
  /** "I cannot hear the radio": its sound card as the source, safe loudspeakers, MUTE off, and the volume up if it is down */
  async rxSound() {
    const A = this.app; let ok = false; try { ok = await A.quickSound(); } catch { }
    if (!ok) { const t = 'I cannot find the sound card of the radio. Is the U S B cable in?'; this.result(t, 'radio sound'); return this.say(t); }
    if (A.local.mute) A.press('mute'); const v = this.duckAf ?? A.knobVals.af ?? A.knobDef('af').get(); if (v < .15) this.setKnob('af', .4);
    const t = 'Radio sound on, volume ' + Math.round((this.duckAf ?? A.knobVals.af ?? A.knobDef('af').get()) * 100); this.result(t, 'radio sound', A.audio.deviceLabel); this.say(t);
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
    await this.checkSpeech(); this.listen(); return true;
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
      if (this.talkWait) return;   // still the old sentence
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i], now = performance.now();
        if (!r.isFinal) {
          if (this.talking) { this.talkHeard = true; this.armedUntil = Math.max(this.armedUntil, now + 4000); this.shout('🎤 ' + r[0].transcript.trim() + ' …', ''); }
          else if (now > this.quietUntil) {
            if (/radio/i.test(r[0].transcript)) this.banner('🎤 ' + r[0].transcript.trim() + ' …');
            if (/^\W*((hey|ok|okay) )?radio\b/i.test(r[0].transcript) && this.app.tx.phase === 'rx') { this.wordsUntil = now + 2500; this.duck(); }   // called by its name: be quiet and listen
          }
          continue;
        }
        this.wordsUntil = 0; if (this.talking) this.talkHeard = true;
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
    rec.onstart = () => { if (this.rec === rec && this.onStarted) { const f = this.onStarted; this.onStarted = null; f(); } };
    rec.onend = () => { if (this.on && this.rec === rec) setTimeout(() => { if (this.on && this.rec === rec) this.startRec(rec); }, 250); };
    this.startRec(rec);
    this.state = 'listening'; this.startMeter();
    if (this.talking) return; this.idleBanner();
    this.say('Voice control on');
  }
  startRec(rec) { try { if (this.track && this.track.readyState === 'live' && !this.plain) rec.start(this.track); else rec.start(); } catch (e) { try { rec.start(); } catch { } } }
  stop(msg) {
    this.stopMeter(); this.plain = false; this.lastHeard = ''; this.talking = this.talkWait = this.aiBusy = false; this.armedUntil = 0;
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
    if (found.callOnly) { this.armedUntil = now + 5000; if (!transmitting) this.duck(); this.banner('🎤 Yes?', 'Say the command'); this.say('Yes'); return { type: 'call' }; }
    this.armedUntil = 0; this.talking = false;
    const cmd = found.cmd; this.aiRun = (this.aiRun || 0) + 1;   // a new command makes an answer that is still on its way worthless
    if (!cmd && found.forUs && !transmitting && A.panel.ask && A.panel.ask.box) { this.aiBusy = true; const n = this.aiRun; this.duck(); this.askAI(found.heard, alts).finally(() => { if (n === this.aiRun) this.aiBusy = false; }); return { type: 'ai' }; } this.aiBusy = false;
    if (!cmd) { this.banner('❓ "' + found.heard + '"', 'Not understood. Say "Radio, help" for the list.', 5000); this.say('Say again'); return null; }
    if (transmitting && !(cmd.type === 'stop' || (cmd.type === 'tx' && !cmd.on))) { this.banner('Transmitting', 'Only "Receive" or "Stop" while transmitting', 4000); return null; }
    let reply = '';
    try { reply = this.run(cmd); if (reply && ['band', 'vfo', 'undo'].includes(cmd.type) && !/not |Nothing|locked/.test(reply)) reply = reply.replace(/^Back to .*/, 'Back') + ', ' + this.where(); } catch (e) { reply = 'That did not work'; console.error(e); }
    if (reply) this.result(reply, found.heard); else if (!['memRecall', 'rxsound'].includes(cmd.type)) this.shout('🎤 ' + found.heard, '', 5000); this.say(reply);
    A.radio.logLine && A.radio.logLine('info', null, `Voice: "${found.heard}" → ${cmd.type}${reply ? ' – ' + reply : ''}`);
    return cmd;
  }

  /** 4.18: a sentence that is not on the list goes to the AI together with the list and the state of the radio. It answers with phrases from the list, and
      only these are carried out, by the same code as spoken ones. It cannot transmit. */
  async askAI(heard, alts) {
    const A = this.app, run = this.aiRun, t0 = performance.now(), show = (a, b, ms) => { const hid = this.hidden; this.hidden = false; this.banner(a, b, ms); this.hidden = hid; }; show('🎤 "' + heard + '"', 'Asking the AI …', 15000);
    const a = await A.panel.ask.command([...new Set([heard, ...alts.map(t => (findCommand(t) || {}).heard).filter(Boolean)])]); if (run !== this.aiRun) return;
    if (A.tx.phase !== 'rx' || (A.rade && A.rade.tx && A.rade.tx.on) || performance.now() - t0 > 12000) return show('🎤 "' + heard + '"', 'The answer came too late. Please say it again.', 4000);
    if (a.error) { show('❓ "' + heard + '"', a.error, 6000); return this.say('Say again'); }
    const list = (Array.isArray(a.do) ? a.do : []).slice(0, 5).filter(p => typeof p === 'string' && /[a-z]/i.test(p)).map(p => ({ p, c: parseCommand(p) })).filter(q => aiMay(q.c)), said = typeof a.say === 'string' ? a.say.trim().slice(0, 300) : '', out = [];
    if (!list.length && !said) { show('❓ "' + heard + '"', 'Not understood. Say "Radio, help" for the list.', 5000); return this.say('Say again'); }
    for (const q of list) { if (run !== this.aiRun || A.tx.phase !== 'rx') return; try { const r = this.run(q.c); if (r) out.push(r); } catch (e) { out.push('That did not work'); console.error(e); } await new Promise(r => setTimeout(r, 250)); }
    if (list.filter(q => ['band', 'freq', 'mode', 'tune', 'vfo', 'undo'].includes(q.c.type)).length && this.app.radio.freq) out.push('Now ' + this.where());
    if (out.length || said) this.result([said, ...out].filter(Boolean).join('. '), heard, list.length ? 'The AI chose: ' + list.map(q => q.p).join(', ') : ''); if (!list.some(q => q.c.type === 'ask')) this.say([said, ...out].filter(Boolean).join('. '));
    A.radio.logLine && A.radio.logLine('info', null, `Voice: "${heard}" → AI: ${list.map(q => q.p).join(', ') || said}`);
  }

  remember() { const r = this.app.radio; this.history.push({ f: r.freq, mode: r.state.mode }); if (this.history.length > 20) this.history.shift(); }
  isOn(id) { const A = this.app, st = A.radio.state, rt = A.ctlRoute ? A.ctlRoute(id) : 'radio'; if (id === 'lock') return !!(st.lock || A.local.lock); if (id === 'split' || id === 'rit' || id === 'xit') return !!st[id]; return rt === 'radio' ? !!st[id] : !!A.local[id]; }
  /** a knob set to value v through the same path as turning it */
  setKnob(id, v) { if (id === 'af' && this.duckAf != null) { this.duckAf = v; return true; } const A = this.app, d = A.knobDef(id); if (!d) return false; const cur = A.knobVals[id] ?? d.get(); A.knobDelta(id, (v - cur) / (d.max - d.min) * 300); return true; }

  /** does one command; returns the short spoken reply */
  run(c) {
    const A = this.app, r = A.radio, st = r.state;
    if (!A.powered && !['stop', 'voiceOff', 'help', 'time', 'speak'].includes(c.type)) return 'The radio is switched off';
    const locked = () => st.lock || A.local.lock;
    switch (c.type) {
      case 'stop': if (A.tx.phase !== 'rx' || (A.rade && A.rade.tx && A.rade.tx.on)) { if (A.rade && A.rade.tx && A.rade.tx.on) A.rade.endOver(); A.press('stop'); return 'Receive'; } r.stopCW && r.stopCW(); return 'Stopped';
      case 'voiceOff': setTimeout(() => this.stop(), 50); return 'Voice control off';
      case 'speak': return this.speakOn(c.on);
      case 'help': setTimeout(() => this.showHelp(), 100); return 'Here is what you can say';
      case 'time': { const d = new Date(); return 'It is ' + d.getUTCHours() + ' ' + String(d.getUTCMinutes()).padStart(2, '0') + ' U T C'; }
      case 'report': return freqSay(r.freq) + ', ' + modeSay(A.rade && A.rade.active ? 'RADE' : st.mode) + (st.vfo === 'B' ? ', V F O B' : '');
      case 'band': if (locked()) return 'The dial is locked'; if (!r.bandOk(c.band)) return BAND_SAY[c.band] + ' is not on this radio'; this.remember(); A.bandPress(c.band); return BAND_SAY[c.band];
      case 'freq': if (locked()) return 'The dial is locked'; this.remember(); r.setFreq(c.hz); return freqSay(c.hz);
      case 'tune': { if (locked()) return 'The dial is locked'; this.remember(); const step = A.settings.get('step'), d = c.hz != null ? c.hz : c.steps * step; r.setFreq(Math.round((r.freq + d) / 10) * 10); return c.hz != null ? (d > 0 ? 'Up ' : 'Down ') + (Math.abs(d) >= 1000 ? Math.abs(d) / 1000 + ' k' : Math.abs(d)) : (d > 0 ? 'Up' : 'Down'); }
      case 'step': A.settings.set('step', c.hz); return 'Step ' + (c.hz >= 1000 ? c.hz / 1000 + ' k' : c.hz + ' hertz');
      case 'mode': {
        if (c.mode === 'RADE') { if (A.rade && A.rade.active) return 'Free D V is on'; A.press('mode:RADE'); return 'Starting Free D V'; }
        let m = c.mode; if (m === 'USB-D' && !r.modeOk(m)) m = r.modeOk('DATA') ? 'DATA' : 'USB'; if (m === 'RTTY') { A.press('mode:RTTY'); return 'R T T Y'; }
        if (!r.modeOk(m)) return modeSay(m) + ' is not on this radio';
        this.remember(); A.press('mode:' + m); return modeSay(m);
      }
      case 'volume': {
        if (c.delta != null || c.set != null) { if (A.micIn) return 'You hear a microphone, not the radio. Say: radio sound'; if (A.local.mute) A.press('mute'); const d = A.knobDef('af'), cur = this.duckAf ?? A.knobVals.af ?? d.get(), v = Math.max(0, Math.min(1, c.set != null ? c.set : cur + c.delta)); this.setKnob('af', v); return c.set != null ? 'Volume ' + Math.round(v * 100) : c.delta > 0 ? 'Louder' : 'Quieter'; }
        return '';
      }
      case 'mute': if (A.micIn && !c.on) return 'You hear a microphone, not the radio. Say: radio sound'; if (!!A.local.mute !== c.on) A.press('mute'); return c.on ? 'Muted' : 'Sound on';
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
      case 'subVolume': {   // the second receiver of DUAL RX has its own loudness
        const sub = A.subInfo && A.subInfo(), a = A.settings.get('audio'); if (!sub || !sub.dual) return 'Dual receive is off';
        const v = Math.round(Math.max(0, Math.min(1, c.set != null ? c.set : (a.dualVol ?? .9) + c.delta)) * 100) / 100; A.settings.patch('audio', { dualVol: v }); return 'V F O ' + sub.vfo + (c.set != null ? ' volume ' + Math.round(v * 100) : c.delta > 0 ? ' louder' : ' quieter');
      }
      case 'knob': {
        const d = A.knobDef(c.id), NAME = { sql: 'Squelch', rf: 'R F gain', cwSpeed: 'Key speed', cwPitch: 'Pitch' }[c.id]; if (!d || A.ctlRoute(c.id) === 'none') return NAME + ' is not available';
        const cur = A.knobVals[c.id] ?? d.get(), v = Math.max(d.min, Math.min(d.max, c.set != null ? c.set : cur + c.delta * { sql: .1, rf: .1, cwSpeed: 2, cwPitch: 50 }[c.id])); this.setKnob(c.id, v); return NAME + ' ' + Math.round(d.max <= 1 ? v * 100 : v);
      }
      case 'open': A.press(c.id); return ({ log: 'Log', cw: 'C W window', digi: 'Digital window', menu: 'Settings', mrcl: 'Memories', keypad: 'Frequency pad', audio: 'Sound settings', scope: 'Scope settings', pactor: 'Winlink' }[c.id] || c.name) + ' open';
      case 'rxsound': this.rxSound(); return '';
      case 'close': if (A.win.stack.length) A.win.closeTop(); else if (A.panel.ask && A.panel.ask.box && !A.panel.ask.box.hidden) A.press('askclose'); else return 'Nothing is open'; return 'Closed';
      case 'zoom': { const z = A.settings.get('spectrum').zoom || 1, n = Math.max(1, Math.min(32, c.dir > 0 ? z * 2 : z / 2)); A.settings.patch('spectrum', { zoom: n }); return 'Zoom ' + n; }
      case 'dual': { if (!r.profile.caps.iq) return 'Not on this radio'; const want = c.on == null ? !A.dual : c.on; if (!!A.dual !== want) A.press('dual'); return 'Dual receive ' + (want ? 'on' : 'off'); }
      case 'ask': if (!A.panel.ask || !A.panel.ask.box) return 'Ask A I is not set up'; if (A.audio.source === 'none') return 'There is no sound from the radio yet. Say: radio sound'; A.press('askai'); return 'Listening to the signal';
      case 'vfo': { const to = c.vfo === 'other' ? (st.vfo === 'B' ? 'A' : 'B') : c.vfo; if (st.vfo !== to) A.press('vfoAB'); return 'V F O ' + to; }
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
        if (A.iqNeeded && !A.tx.blockReason()) { A.pttAudio(); return 'Transmit'; }
        return A.tx.ptt(true) ? 'Transmit' : 'Transmit refused';
    }
    return '';
  }
}
