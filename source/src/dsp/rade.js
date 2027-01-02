/* =====================================================================
   FreeDV (RADE V2 and V1) inside the HF-9000PH
   ---------------------------------------------------------------------
   The engine is FreeDV's own rade_c v2.0.0 with Opus/FARGAN and FreeDV's callsign
   channel (rade_text), compiled to WebAssembly with the network weights built in
   (source/fdv_engine). One module sends and receives both versions. It is kept in
   the page as text and started only the first time FREEDV is chosen.
   Compatible with FreeDV, not made by the FreeDV project.

   V2 is the signal of FreeDV 3.0 (December 2026): upper sideband on every band.
   V1 is the signal of FreeDV 2.x: lower sideband below 10 MHz. They cannot hear each other.

   Receive: the radio's receive audio (after the I/Q receiver in I/Q mode) is taken
   before any of the HF-9000PH's own DSP, brought down to 8 kHz and fed to the decoder;
   the decoded speech (16 kHz) plays on the PC loudspeakers with a drift-free buffer.
   Band audio is heard only while nothing is decoded (optional).

   Transmit: microphone at 16 kHz -> encoder -> 8 kHz modem audio -> the radio's USB
   sound card. Keying always goes through the HF-9000PH's transmit protection
   (TX ENABLE, band plan, watchdog); the end of an over sends the end-of-over signal
   and waits for it to finish before unkeying.
   ===================================================================== */
export const SPEECH_RATE = 16000, MODEM_RATE = 8000;
const PREBUFFER_FRAMES = 2, SPK_PRE = 4000, SPK_TARGET = 2000;

/* FreeDV's usual frequencies: V2 as in FreeDV 3.0 (upper sideband everywhere), V1 as in FreeDV 2.x; 60 m for IARU Region 1 */
const V1_BANDS = { 160: 1870000, 80: 3625000, 60: 5363000, 40: 7177000, 20: 14236000, 17: 18118000, 15: 21313000, 12: 24933000, 10: 28330000 };
const isLow = hz => hz < 10e6 && !(hz >= 5250000 && hz <= 5450000);   // where V1 uses the lower sideband
export const freedvBands = v => v === 1 ? V1_BANDS : Object.fromEntries(Object.entries(V1_BANDS).map(([b, f]) => [b, isLow(f) ? f - 3000 : f]));
export const radeSideband = (hz, v = 2) => v === 1 && isLow(hz) ? 'LSB' : 'USB';

/* the worklets: capture, player and speaker, plus a 48 kHz -> 8 kHz tap for the HF-9000PH's audio graph */
const WORKLETS = `
class Capture extends AudioWorkletProcessor {
  constructor(){ super(); this.b = new Int16Array(160); this.n = 0; }
  process(inputs){
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++){
      let v = ch[i]; v = v > 1 ? 1 : (v < -1 ? -1 : v);
      this.b[this.n++] = Math.round(v * 32767);
      if (this.n === 160){ this.port.postMessage(this.b, [this.b.buffer]); this.b = new Int16Array(160); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('rade-capture', Capture);
class Player extends AudioWorkletProcessor {
  constructor(){
    super();
    this.q = []; this.qi = 0; this.avail = 0; this.pre = 1920;
    this.started = false; this.ending = false; this.under = 0; this.tick = 0;
    this.port.onmessage = e => {
      const m = e.data;
      if (m.cmd === 'push'){ this.q.push(m.buf); this.avail += m.buf.length; }
      else if (m.cmd === 'end') this.ending = true;
      else if (m.cmd === 'pre') this.pre = m.n;
      else if (m.cmd === 'reset'){ this.q = []; this.qi = 0; this.avail = 0; this.started = false; this.ending = false; this.under = 0; }
    };
  }
  process(_, outputs){
    const out = outputs[0], o = out[0];
    if (!this.started && (this.avail >= this.pre || (this.ending && this.avail > 0))) this.started = true;
    let i = 0;
    if (this.started){
      while (i < o.length && this.q.length){
        const b = this.q[0], k = Math.min(o.length - i, b.length - this.qi);
        o.set(b.subarray(this.qi, this.qi + k), i); i += k; this.qi += k; this.avail -= k;
        if (this.qi >= b.length){ this.q.shift(); this.qi = 0; }
      }
      if (i < o.length && !this.ending) this.under++;
    }
    o.fill(0, i);
    for (let c = 1; c < out.length; c++) out[c].set(o);
    if ((this.tick++ & 7) === 0) this.port.postMessage({ avail: this.avail, under: this.under });
    if (this.ending && this.avail === 0){ this.ending = false; this.started = false; this.port.postMessage({ drained: true }); }
    return true;
  }
}
registerProcessor('rade-player', Player);
class Speaker extends AudioWorkletProcessor {
  constructor(){
    super();
    this.N = 1 << 17; this.b = new Float32Array(this.N);
    this.w = 0; this.r = 0; this.pre = 4000; this.target = 2000;
    this.playing = false; this.gain = 1; this.rate = 1; this.trough = Infinity; this.q = 0; this.tick = 0;
    this.port.onmessage = e => {
      const m = e.data;
      if (m.cmd === 'push'){
        const s = m.buf;
        if (this.w - this.r + s.length > this.N - 256) this.r = this.w - this.pre;
        for (let i = 0; i < s.length; i++) this.b[(this.w + i) % this.N] = s[i];
        this.w += s.length;
      }
      else if (m.cmd === 'reset'){ this.w = this.r = 0; this.playing = false; this.rate = 1; }
      else if (m.cmd === 'gain') this.gain = m.g;
      else if (m.cmd === 'cfg'){ this.pre = m.pre; this.target = m.target; }
    };
  }
  process(_, outputs){
    const out = outputs[0], o = out[0], N = this.N;
    let i = 0;
    if (!this.playing && this.w - this.r >= this.pre){ this.playing = true; this.rate = 1; this.trough = Infinity; this.q = 0; }
    if (this.playing){
      for (; i < o.length; i++){
        if (this.r + 1 >= this.w){ this.playing = false; break; }
        const k = Math.floor(this.r), f = this.r - k;
        o[i] = this.gain * (this.b[k % N] * (1 - f) + this.b[(k + 1) % N] * f);
        this.r += this.rate;
      }
      const a = this.w - this.r; if (a < this.trough) this.trough = a;
      if (++this.q === 125){
        this.rate = 1 + Math.max(-0.003, Math.min(0.003, (this.trough - this.target) * 2e-6));
        this.trough = Infinity; this.q = 0;
      }
    }
    if (!this.playing && this.r >= this.w - 1 && this.w > 1e7){ this.w = this.r = 0; }
    o.fill(0, i);
    for (let c = 1; c < out.length; c++) out[c].set(o);
    if ((this.tick++ & 15) === 0) this.port.postMessage({ avail: Math.max(0, this.w - this.r), rate: this.rate, playing: this.playing });
    return true;
  }
}
registerProcessor('rade-speaker', Speaker);
/* receive audio from the HF-9000PH's 48 kHz graph to RADE's 8 kHz: anti-alias low-pass (3.4 kHz, 127 taps) and keep every 6th sample */
class Down8k extends AudioWorkletProcessor {
  constructor(){
    super();
    this.R = Math.max(1, Math.round(sampleRate / 8000)); const L = 127, fc = 3400 / sampleRate; this.L = L;
    this.h = new Float32Array(L); let s = 0;
    for (let n = 0; n < L; n++){ const m = n - (L - 1) / 2, w = .42 - .5 * Math.cos(2 * Math.PI * n / (L - 1)) + .08 * Math.cos(4 * Math.PI * n / (L - 1));
      this.h[n] = (m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m)) * w; s += this.h[n]; }
    for (let n = 0; n < L; n++) this.h[n] /= s;
    this.x = new Float32Array(L * 2); this.xi = 0; this.ph = 0; this.b = new Float32Array(256); this.n = 0; this.on = true;
    this.port.onmessage = e => { if ('on' in e.data) this.on = e.data.on; };
  }
  process(inputs){
    const ch = inputs[0] && inputs[0][0]; if (!ch || !this.on) return true;
    const L = this.L, x = this.x, h = this.h;
    for (let i = 0; i < ch.length; i++){
      x[this.xi] = x[this.xi + L] = ch[i]; this.xi = (this.xi + 1) % L;
      if (++this.ph < this.R) continue; this.ph = 0;
      let acc = 0; const base = this.xi; for (let k = 0; k < L; k++) acc += h[k] * x[base + k];
      this.b[this.n++] = acc;
      if (this.n === 256){ this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(256); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('rade-down8k', Down8k);
`;
const workletURL = () => 'data:application/javascript;charset=utf-8,' + encodeURIComponent(WORKLETS);

export class Rade extends EventTarget {
  constructor(app) {
    super();
    this.app = app; this.active = false; this.loaded = false; this.loading = null; this.error = '';
    this.rx = { fifo: new Float32Array(8192), fl: 0, sync: 0, snr: 0, foff: 0, eooT: -1e9, paused: false, syncT: 0, call: '', callT: -1e9, off: 0 };
    this.tx = { on: false, ending: false, frames: 0 };
    this.M = null;   // the engine
    this.spkCtx = this.spkNode = this.tap = null;
    this.capCtx = this.capNode = this.micStream = null;
    this.outCtx = this.outNode = null; this.drainResolve = null;
  }
  get cfg() { return Object.assign({ hearBand: true, bpf: true, drive: -6, boost: 0, v: 2, call: true }, this.app.settings.get('rade') || {}); }

  get v() { return this.cfg.v === 1 ? 1 : 2; }
  get name() { return 'FREEDV' + (this.v === 1 ? ' V1' : ''); }
  /** V2 or V1. The dial moves by 3 kHz where the sideband changes, so the signal stays at the same place on the band (as FreeDV does it). */
  async setVersion(v) {
    if (v === this.v || this.tx.on) return false; const A = this.app, r = A.radio; A.settings.set('rade', Object.assign({}, this.cfg, { v })); this.lastGain = null;
    if (this.active) { if (isLow(r.freq)) r.setFreq(r.freq + (v === 1 ? 3000 : -3000)); this.openRx(); this.applySideband(true); this.scope(); this.dispatchEvent(new CustomEvent('change')); } return true;
  }
  /** what the band scope shows and where a click lands: the middle of the signal is heard at 1500 Hz */
  scope() { this.app.spectrum.rade = !this.active ? null : this.v === 1 ? { lo: 750, hi: 2250 } : { lo: 1070, hi: 1930 }; }

  /* ---------- engines: injected from the page text the first time ---------- */
  load() {
    if (this.loaded) return Promise.resolve(true);
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const t0 = performance.now();
      if (typeof window.createRade2 !== 'function') {
        const src = (globalThis.__hfText || {})['rade2-src'];
        if (!src) throw new Error('the FreeDV engine is missing from this copy of the HF-9000PH');
        const s = document.createElement('script'); s.textContent = src + '\n;window.createRade2 = createRade2;'; document.head.appendChild(s); s.remove();   // it has run: keep its 13 MB of text out of the page
      }
      this.M = await window.createRade2({ printErr() { } }); this.openRx(); this.openTx();   // needs WebAssembly SIMD
      this.pPcm = this.M._malloc(320);
      this.loaded = true; this.loadMs = Math.round(performance.now() - t0);
      return true;
    })().catch(e => { this.error = e.message; this.loading = null; throw e; });
    return this.loading;
  }

  openRx() {
    const M = this.M; if (!M) return; if (M._rx_open(this.v) !== 0) throw new Error('the FreeDV decoder did not start');
    if (this.pIn) { M._free(this.pIn); M._free(this.pOut); } this.pIn = M._malloc(M._rx_nin_max() * 4); this.pOut = M._malloc(M._rx_pcm_max() * 4); this.texts = M._rx_text_n();
    const rx = this.rx; rx.fl = 0; rx.sync = 0; rx.off = 0; rx.call = '';
  }
  openTx() {
    const M = this.M; if (M._tx_open(this.v, this.cfg.bpf ? 1 : 0) !== 0) throw new Error('the FreeDV encoder did not start');
    const call = this.cfg.call ? String((this.app.settings.get('operator') || {}).call || '').toUpperCase().replace(/[^A-Z0-9/]/g, '').slice(0, 32) : '', p = M._malloc(40);
    for (let i = 0; i <= call.length; i++) M.HEAPU8[p + i] = call.charCodeAt(i) || 0; M._tx_call(p); M._free(p);
  }
  /* ---------- FREEDV mode on / off ---------- */
  async enter() {
    const A = this.app;
    try { await this.load(); }
    catch (e) { A.toast('FreeDV could not start: ' + e.message, 'danger', 9000); return false; }
    this.active = true; this.decoderReset(); this.scope();
    await this.startReceive();
    this.applySideband(true); A.cito.lend();   // a QMX must take its speech from USB
    this.dispatchEvent(new CustomEvent('change'));
    return true;
  }
  async exit() {
    if (this.tx.on) await this.endOver(true);
    this.active = false; this.rx.sync = 0; this.scope(); this.app.cito.giveBack();
    this.stopReceive();
    this.app.audio.setRadeMute(false);
    await this.unload();
    this.dispatchEvent(new CustomEvent('change'));
  }
  /** Leaving RADE: close every RADE audio stream (speech out, microphone, modem out), let go of the
      microphone and free both engines, so nothing of RADE runs or takes memory until RADE is chosen again. */
  async unload() {
    if (this.tap) { this.tap.port.onmessage = null; try { this.app.audio.pre.disconnect(this.tap); } catch (e) { } try { this.tap.disconnect(); } catch (e) { } this.tap = null; }
    await this.closeCapture();
    for (const k of ['outCtx', 'spkCtx']) if (this[k]) { try { await this[k].close(); } catch (e) { } this[k] = null; }
    this.outNode = this.outAn = this.outId = this.spkNode = null; this.lastGain = null; this.drainResolve = null;
    this.M = this.pIn = this.pOut = this.pPcm = null; this.loaded = false; this.loading = null;
    window.createRade2 = undefined;   // declared with var by the engine code, so they can be emptied but not deleted
    this.rx.fifo = new Float32Array(8192); this.rx.fl = 0;
  }
  /** FreeDV's sideband for the frequency the radio is on (not while transmitting). */
  applySideband(force) {
    const r = this.app.radio; if (!this.active || this.tx.on) return;
    const want = radeSideband(r.freq, this.v);
    if (r.state.mode !== want && (force || performance.now() - (this.sbT || 0) > 1500)) { this.sbT = performance.now(); r.setMode(want); this.app.audio.applyFilters(); }
  }

  /* ---------- receive ---------- */
  decoderReset() { this.openRx(); }
  async startReceive() {
    const a = this.app.audio; await a.start();
    if (!this.tap) {
      await a.ctx.audioWorklet.addModule(workletURL());
      this.tap = new AudioWorkletNode(a.ctx, 'rade-down8k', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
      this.tap.port.onmessage = e => this.onRigAudio(e.data);
    }
    try { a.pre.connect(this.tap); } catch (e) { }
    this.tap.port.postMessage({ on: true });
    await this.ensureSpeaker();
  }
  stopReceive() {
    const a = this.app.audio;
    if (this.tap) { this.tap.port.postMessage({ on: false }); try { a.pre.disconnect(this.tap); } catch (e) { } }
    if (this.spkNode) this.spkNode.port.postMessage({ cmd: 'reset' });
  }
  async ensureSpeaker() {
    if (this.spkCtx) { if (this.spkCtx.state !== 'running') this.spkCtx.resume().catch(() => { }); return; }
    this.spkCtx = new AudioContext({ sampleRate: SPEECH_RATE, latencyHint: 'interactive' });
    await this.spkCtx.audioWorklet.addModule(workletURL());
    this.spkNode = new AudioWorkletNode(this.spkCtx, 'rade-speaker', { numberOfInputs: 0, outputChannelCount: [2] });
    this.spkNode.connect(this.spkCtx.destination);
    this.spkNode.port.postMessage({ cmd: 'cfg', pre: SPK_PRE, target: SPK_TARGET });
    this.spkNode.port.onmessage = e => { this.spkAvail = e.data.avail; this.spkPlaying = e.data.playing; };
    await this.setSpeakerSink(this.app.audio.outId || '');
    this.setVolume();
  }
  /** decoded speech on the same loudspeakers as the receiver (which is never the radio's sound card) */
  async setSpeakerSink(id) { if (this.spkCtx && this.spkCtx.setSinkId) try { await this.spkCtx.setSinkId(id || ''); } catch (e) { } }
  setVolume() {
    const v = this.app.settings.get('pcVol') ?? .5, muted = this.app.audio.muted || this.app.audio.duck;
    const g = muted ? 0 : 4 * v * v * Math.pow(10, (this.cfg.boost || 0) / 20);
    if (this.spkNode && g !== this.lastGain) { this.lastGain = g; this.spkNode.port.postMessage({ cmd: 'gain', g }); }
  }
  onRigAudio(blk) {
    const rx = this.rx, M = this.M;
    if (!this.active || !M || rx.paused || this.tx.on) return;
    if (rx.fl + blk.length > rx.fifo.length) { const f = new Float32Array(2 * (rx.fl + blk.length)); f.set(rx.fifo.subarray(0, rx.fl)); rx.fifo = f; }
    rx.fifo.set(blk, rx.fl); rx.fl += blk.length;
    let nin;
    while (rx.fl >= (nin = M._rx_nin())) {
      M.HEAPF32.set(rx.fifo.subarray(0, nin), this.pIn >> 2);
      const n = M._rx_process(this.pIn, this.pOut);
      rx.fifo.copyWithin(0, nin, rx.fl); rx.fl -= nin;
      const sync = M._rx_sync();
      if (M._rx_eoo()) rx.eooT = performance.now();
      if (sync && !rx.sync) { rx.syncT = performance.now(); rx.call = ''; }
      rx.sync = sync; rx.off = sync ? 0 : M._rx_mistune();
      if (sync) { rx.snr = M._rx_snr(); rx.foff = M._rx_foff(); }
      if (M._rx_text_n() !== this.texts) { this.texts = M._rx_text_n(); let s = ''; for (let q = M._rx_text(); M.HEAPU8[q]; q++) s += String.fromCharCode(M.HEAPU8[q]); rx.callT = performance.now(); if (s !== rx.call) { rx.call = s; this.dispatchEvent(new CustomEvent('call', { detail: s })); } }
      if (n) { const pcm = M.HEAPF32.slice(this.pOut >> 2, (this.pOut >> 2) + n); this.spkNode && this.spkNode.port.postMessage({ cmd: 'push', buf: pcm }, [pcm.buffer]); this.pcmOut = (this.pcmOut || 0) + n; }
    }
    // the band audio is heard only while nothing is decoded (if wanted)
    this.app.audio.setRadeMute(!!rx.sync || !this.cfg.hearBand || !!this.spkPlaying);
  }
  get statusText() {
    if (!this.active) return '';
    const N = this.name, rx = this.rx, now = performance.now();
    if (this.tx.on) return this.tx.ending ? N + '  END OF OVER…' : N + '  TRANSMITTING';
    if (rx.sync) return `${N}  SYNC  ${Math.round(rx.snr)} dB${rx.call ? '  ' + rx.call : ''}`;
    if (now - rx.eooT < 2500) return N + '  END OF OVER' + (rx.call ? '  ' + rx.call : '');
    return rx.off ? `${N}  TUNE ${(rx.off > 0) === (this.app.radio.state.mode !== 'LSB') ? 'UP' : 'DOWN'} ABOUT 60 Hz` : N + '  searching…';
  }

  /* ---------- transmit ---------- */
  /** The microphone: the chosen one, or the first input that is not a radio (Windows often makes the QMX the default input). */
  async micDevice() {
    const a = this.app.settings.get('audio'), pat = this.app.radioAudioPattern();
    const ins = (await this.app.audio.devices()).inputs.filter(d => !/^(default|communications)$/.test(d.deviceId));
    if (a.micId && ins.some(d => d.deviceId === a.micId)) return a.micId;
    const m = ins.find(d => d.label && !pat.test(d.label)); return m ? m.deviceId : null;
  }
  /** The radio's USB sound-card output: the chosen one if it is still there, otherwise the output named like the radio (4.27: a remembered card that Windows no longer knows was used without a check). */
  async rigOutDevice() { return this.app.rigOut(); }
  async ensureTxAudio() {
    const mic = await this.micDevice(), out = await this.rigOutDevice();
    if (!mic) throw new Error('no microphone found – choose one under Settings → Audio (advanced) → Microphone');
    if (!out) throw new Error('the radio\'s USB sound card output was not found – choose it under Settings → Audio (advanced) → Transceiver USB audio output');
    if (!this.capCtx || this.capMic !== mic) {
      await this.closeCapture();
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: mic }, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      this.capCtx = new AudioContext({ sampleRate: SPEECH_RATE, latencyHint: 'interactive' });
      await this.capCtx.audioWorklet.addModule(workletURL());
      this.capNode = new AudioWorkletNode(this.capCtx, 'rade-capture', { numberOfOutputs: 0 });
      this.capCtx.createMediaStreamSource(this.micStream).connect(this.capNode);
      this.capNode.port.onmessage = e => this.onSpeech(e.data);
      this.capMic = mic;
    }
    if (!this.outCtx) {
      this.outCtx = new AudioContext({ sampleRate: MODEM_RATE, latencyHint: 'interactive' });
      await this.outCtx.audioWorklet.addModule(workletURL());
      this.outNode = new AudioWorkletNode(this.outCtx, 'rade-player', { numberOfInputs: 0, outputChannelCount: [2] });
      this.outAn = this.outCtx.createAnalyser(); this.outAn.fftSize = 512; this.outNode.connect(this.outAn);
      this.outNode.connect(this.outCtx.destination);
      this.outNode.port.onmessage = e => { const m = e.data; if (m.drained) { if (this.drainResolve) { const r = this.drainResolve; this.drainResolve = null; r(); } return; } this.txAvail = m.avail; this.txUnder = m.under; };
    }
    if (this.outId !== out) { if (this.outCtx.setSinkId) await this.outCtx.setSinkId(out); this.outId = out; }
    for (const c of [this.capCtx, this.outCtx]) if (c.state !== 'running') await c.resume();
  }
  async closeCapture() {
    if (this.micStream) this.micStream.getTracks().forEach(t => t.stop());
    if (this.capCtx) try { await this.capCtx.close(); } catch (e) { }
    this.micStream = this.capCtx = this.capNode = null; this.capMic = null;
  }
  /** PTT pressed in FREEDV mode: open the audio, key through the transmit protection, start the over. */
  async startOver() {
    const A = this.app;
    if (this.tx.on || !this.active) return false;
    try { await this.ensureTxAudio(); }
    catch (e) { A.toast('FreeDV transmit: ' + e.message, 'warn', 9000); return false; }
    this.applySideband(true);
    if (A.pttWait) { A.pttCancel(); return false; }
    if (!(A.iqNeeded ? await A.pttAudio() : A.tx.ptt(true))) return false;                       // not armed, outside the band plan, no CAT… – the protection explains
    this.openTx(); this.tx.frames = 0;
    this.outNode.port.postMessage({ cmd: 'pre', n: Math.max(1920, PREBUFFER_FRAMES * this.M._tx_n_out()) }); this.outNode.port.postMessage({ cmd: 'reset' });
    this.tx.on = true; this.tx.ending = false; this.rx.paused = true; this.rx.sync = 0;
    if (this.spkNode) this.spkNode.port.postMessage({ cmd: 'reset' });
    this.dispatchEvent(new CustomEvent('change'));
    return true;
  }
  onSpeech(pcm) {
    let pk = 0; for (let k = 0; k < pcm.length; k++) { const a = Math.abs(pcm[k]); if (a > pk) pk = a; }
    this.micPeak = pk / 32768;
    if (!this.tx.on || this.tx.ending || !this.M) return;
    const M = this.M, h = M.HEAP16, p = this.pPcm >> 1; for (let k = 0; k < pcm.length; k++) h[p + k] = pcm[k] < -32767 ? -32767 : pcm[k];
    const n = M._tx_speech(this.pPcm); if (n) { this.push(this.modem(n)); this.tx.frames++; }
  }
  modem(n) { const p = this.M._tx_out() >> 2; return this.M.HEAPF32.slice(p, p + n); }
  push(re) {
    const g = Math.pow(10, (this.cfg.drive ?? -6) / 20), s = new Float32Array(re.length);
    let pk = 0; for (let k = 0; k < re.length; k++) { s[k] = re[k] * g; const a = Math.abs(s[k]); if (a > pk) pk = a; }
    this.txPeak = pk;
    this.outNode.port.postMessage({ cmd: 'push', buf: s }, [s.buffer]);
  }
  /** PTT released: send the end-of-over, wait for the audio to finish, then unkey. quick = no end-of-over (mode change). */
  async endOver(quick) {
    if (!this.tx.on || this.tx.ending) return;
    this.tx.ending = true; this.dispatchEvent(new CustomEvent('change'));
    if (!quick && this.M) {
      this.push(this.modem(this.M._tx_eoo())); this.push(new Float32Array(1200));   // and 150 ms of silence, so that the sound card has played all of it before the radio goes back to receive
      await new Promise(res => { this.drainResolve = res; this.outNode.port.postMessage({ cmd: 'end' }); setTimeout(() => { if (this.drainResolve === res) { this.drainResolve = null; res(); } }, 3000); });
    } else if (this.outNode) this.outNode.port.postMessage({ cmd: 'reset' });
    this.tx.on = false; this.tx.ending = false;
    if (this.app.tx.phase !== 'rx') this.app.tx.ptt(false);
    this.decoderReset(); this.rx.paused = false;
    this.dispatchEvent(new CustomEvent('change'));
  }
  /** STOP, Esc, the watchdog or a lost connection: stop the modem audio at once. */
  abort() {
    if (this.outNode) this.outNode.port.postMessage({ cmd: 'reset' });
    if (this.drainResolve) { const r = this.drainResolve; this.drainResolve = null; r(); }
    if (this.tx.on) { this.tx.on = false; this.tx.ending = false; this.decoderReset(); this.rx.paused = false; this.dispatchEvent(new CustomEvent('change')); }
  }
}
