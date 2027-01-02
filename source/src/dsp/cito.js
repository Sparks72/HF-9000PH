/* ==========================================================================
   CITO – burst messages, pictures and files. The Cito page itself runs in a window (src/cito/cito_window.html, made by cito/build_embed.py);
   this is its radio: sound from our receiver, sound to the radio's USB sound card, and every over through the transmit protection.
   ========================================================================== */
const sleep = ms => new Promise(r => setTimeout(r, ms));
export class CitoLink extends EventTarget {
  constructor(app) {
    super(); this.app = app; this.active = false; this.page = null; this.keyed = false; this.seq = 0; this.iqOff = false; this.ssBack = null; this.sink = null; this.out = this.gate = null;
    app.tx.addEventListener('armed', e => this.page && this.page.armed(e.detail && this.active));
    app.tx.addEventListener('phase', e => { if (this.keyed && /rx$/.test(e.detail)) { this.keyed = false; this.shut(); this.page && this.page.halt('Stopped: the radio went back to receive'); this.iqBack(); } });   // STOP, SWR, timeout, no confirmation
    app.radio.addEventListener('connected', () => { if (this.active) this.setup(); });
    app.radio.addEventListener('disconnected', () => { this.ssBack = null; this.iqOff = false; }); app.radio.addEventListener('lost', () => { this.iqOff = false; this.sink = null; });
  }
  get sending() { return this.keyed || !!(this.page && this.page.sending); }
  get qmx() { return /^qmx/.test(this.app.radio.profileId); }
  /* ---------- on / off ---------- */
  async enter() {
    if (this.active) return; const A = this.app; this.active = A.spectrum.cito = true; this.setup(); A.audio.applyFilters(); A.updateIq(); this.begin();
  }
  /** the radio: upper sideband; a QMX must also take its speech from USB and not from its microphone */
  async setup() {
    const A = this.app, r = A.radio, m = /^q/.test(r.profileId) ? 'USB' : ['USB-D', 'DATA', 'USB'].find(x => r.modeOk(x)), want = m === 'USB' && !r.modeOk('USB') ? 'USB-D' : m; if (want && r.state.mode !== want) r.setMode(want);
    return this.lend();
  }
  /** a QMX takes the sound of SSB from the PC (SS0) as long as CITO or FREEDV is on */
  async lend() {
    const r = this.app.radio, on = () => this.active || this.app.rade.active;
    if (!this.qmx || !r.connected || !r.driver.askSource) return; r.state.ssbSource = null; await sleep(350);   // after the change of mode
    for (let i = 0; i < 3 && r.state.ssbSource == null && r.connected && on(); i++) { r.send(r.driver.askSource()); await sleep(400); }
    const s = r.state.ssbSource; if (s == null || !on()) return; if (s !== 0) { if (this.ssBack == null) this.ssBack = s; r.leaveWith = 'SS' + this.ssBack + ';'; r.send(r.driver.setSource(0)); r.state.ssbSource = 0; r.logLine('info', null, 'The SSB sound now comes from the PC (it was SS' + s + ')'); }
  }
  /** the page is loaded, or CITO was chosen again */
  async begin() { const A = this.app; if (!this.page || !this.active) return; this.page.myCall((A.settings.get('operator') || {}).call); await this.page.start(); this.page.armed(A.tx.armed); this.page.show(); }
  async exit() {
    if (!this.active) return; if (this.page) this.page.rest(); this.active = this.app.spectrum.cito = false; if (this.page) this.page.armed(false);
    if (this.hum) { try { this.hum.stop(); } catch (e) { } this.hum = null; } if (this.out && this.out.state === 'running') this.out.suspend().catch(() => { });
    this.giveBack(); this.app.audio.applyFilters(); this.app.updateIq();
  }
  giveBack() { const r = this.app.radio; if (this.ssBack != null && r.connected) { r.send(r.driver.setSource(this.ssBack)); r.logLine('info', null, 'SSB sound source back to SS' + this.ssBack); } this.ssBack = r.leaveWith = null; }
  /** STOP button: also ends a Cito that is waiting for an answer */
  stop() { return !!(this.page && this.page.halt('Stopped')); }

  /* ---------- what the page asks for ---------- */
  async receiver() { const a = this.app.audio; await a.start(); return { ctx: a.ctx, pre: a.pre, Node: AudioWorkletNode }; }
  now() { return { pre: this.app.audio.pre }; }
  sender() { if (!this.out) { this.out = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 }); this.gate = this.out.createGain(); this.gate.gain.value = 0; this.gate.connect(this.out.destination); } this.out.resume().catch(() => { }); return this.out; }
  show() { const st = this.app.radio.state, r = this.app.radio; return { freq: r.connected ? (r.freq / 1000).toFixed(2) + ' kHz, ' + st.mode : 'no radio connected', power: [st.po != null ? st.po.toFixed(1) + ' W' : '', st.swr ? 'SWR ' + st.swr.toFixed(1) : ''].filter(Boolean).join(', ') || 'on the air' }; }
  limit() { return this.app.tx.cfg.timeout; }
  lead() { return this.iqWanted() ? .8 : .5; }
  txEnable() { this.app.press('txen'); }
  escape() { const A = this.app; if (A.tx.phase !== 'rx') A.tx.emergency(); }
  news(t) { this.dispatchEvent(new CustomEvent('news', { detail: t })); }
  /** everything that can be checked before a message is made; '' = go ahead */
  async prepare() {
    const A = this.app, r = A.radio; let why = A.tx.blockReason(); if (why) return why;
    if (r.profile.caps.singleTone) return 'The ' + r.profile.name + ' sends only single tones. It can receive Cito, but not send it.';
    if (A.tx.tuning) return 'TUNE is on. Please stop it first.';
    if (/^(CW|LSB|AM|FM)/.test(r.state.mode)) return 'The radio is in ' + r.state.mode + '. Press CITO on the console once more.';
    if (this.qmx && r.state.ssbSource !== 0) { await this.setup(); if (r.state.ssbSource !== 0) return 'This QMX does not say where its SSB sound comes from. Cito needs firmware 1_02 or later.'; }
    try { await this.openOut(); } catch (e) { return e.message; } return '';
  }
  async openOut() {
    let id = await this.app.rigOut(); if (!id && !(await this.app.audio.devices()).outputs.some(d => d.label) && await this.app.allowAudioNames()) id = await this.app.rigOut(); if (!id) throw new Error('The sound card of the radio was not found. Choose it in the console: SETTINGS, Audio (advanced), Transceiver USB audio output.');
    const c = this.sender(); if (this.sink !== id) { this.sink = null; if (c.setSinkId) try { await c.setSinkId(id); } catch (e) { throw new Error('The sound card of the radio (' + this.app.rigOutName + ') did not open. Unplug the USB cable, plug it in again, connect the radio and press SEND once more.'); } this.sink = id; } if (c.state !== 'running') await c.resume();
    if (!this.hum) { this.hum = c.createConstantSource(); this.hum.offset.value = 1e-5; this.hum.connect(c.destination); this.hum.start(); }   // 100 dB down: otherwise Chrome lets the sound card sleep, and the first burst is over before it wakes up
  }
  iqWanted() { const r = this.app.radio; return !!(r.iqWanted && r.profile.caps.iq && r.driver.setIq); }
  async iqBack() { if (!this.iqOff) return; const me = this.seq; await sleep(80); if (me !== this.seq || this.keyed || !this.iqOff) return; this.iqOff = false; const r = this.app.radio; if (r.connected && this.iqWanted()) r.send(r.driver.setIq(true)); }
  shut() { if (this.gate) this.gate.gain.value = 0; }
  /** transmit on or off. on: '' = the radio has the command; otherwise the reason why not */
  async key(on) {
    const tx = this.app.tx, r = this.app.radio, me = ++this.seq;
    if (!on) { const was = this.keyed; this.keyed = false; this.shut(); if (was && tx.phase !== 'rx') tx.ptt(false); this.iqBack(); return ''; }
    if (!this.active) return 'CITO is off'; const why = await this.prepare(); if (me !== this.seq) return ''; if (why) return why;
    if (this.iqWanted() && !this.iqOff) { this.iqOff = true; r.send(r.driver.setIq(false)); await sleep(150); if (me !== this.seq) { this.iqBack(); return ''; } }   // the QMX transmits only in normal audio mode
    if (!this.active || !tx.ptt(true)) { this.iqBack(); return tx.blockReason() || 'The console did not allow it'; }
    this.keyed = true; this.gate.gain.value = 1; return '';
  }
}
