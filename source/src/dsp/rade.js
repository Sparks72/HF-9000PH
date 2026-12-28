/* =====================================================================
   RADE V1 inside the HF-9000PH
   ---------------------------------------------------------------------
   The engines are Paul's rade-tx (FreeDV's rade_c with Opus/FARGAN, compiled to
   WebAssembly with the network weights built in), byte for byte the modules
   published in rade-tx and in Radio Room. They are kept in the page as text and
   started only the first time RADE is chosen.

   Receive: the radio's receive audio (after the I/Q receiver in I/Q mode) is taken
   before any of the HF-9000PH's own DSP, brought down to 8 kHz and fed to the decoder,
   exactly as rade-tx feeds it; the decoded speech (16 kHz) plays on the PC
   loudspeakers with rade-tx's drift-free speaker buffer. Band audio is heard only
   while no RADE signal is decoded (optional).

   Transmit: microphone at 16 kHz -> encoder -> 8 kHz modem audio -> the radio's USB
   sound card, with rade-tx's player. Keying always goes through the HF-9000PH's
   transmit protection (TX ENABLE, band plan, watchdog); the end of an over sends
   RADE's end-of-over signal and waits for it to finish before unkeying.
   ===================================================================== */
export const SPEECH_RATE = 16000, MODEM_RATE = 8000;
const PREBUFFER_FRAMES = 2, SPK_PRE = 4000, SPK_TARGET = 2000;

/* FreeDV's usual frequencies (as rade-tx); 60 m as rade-tx gives it for IARU Region 1 */
export const RADE_BANDS = { 160: 1870000, 80: 3625000, 60: 5363000, 40: 7177000, 20: 14236000, 17: 18118000, 15: 21313000, 12: 24933000, 10: 28330000 };
/* FreeDV's standard sideband: LSB below 10 MHz (except 60 m), USB from 10 MHz up */
export const radeSideband = hz => (hz < 10e6 && !(hz >= 5250000 && hz <= 5450000)) ? 'LSB' : 'USB';

/* the worklets: rade-tx's capture, player and speaker, plus a 48 kHz -> 8 kHz tap for the HF-9000PH's audio graph */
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

export class RadeV1 extends EventTarget {
  constructor(app) {
    super();
    this.app = app; this.active = false; this.loaded = false; this.loading = null; this.error = '';
    this.rx = { fifo: new Float32Array(8192), fl: 0, sync: 0, snr: 0, foff: 0, eooT: -1e9, paused: false, syncT: 0 };
    this.tx = { on: false, ending: false, filled: 0, frames: 0 };
    this.D = null; this.M = null; this.E = null;
    this.spkCtx = this.spkNode = this.tap = null;
    this.capCtx = this.capNode = this.micStream = null;
    this.outCtx = this.outNode = null; this.drainResolve = null;
  }
  get cfg() { return Object.assign({ hearBand: true, bpf: true, drive: -6, boost: 0 }, this.app.settings.get('rade') || {}); }

  /* ---------- engines: injected from the page text the first time ---------- */
  load() {
    if (this.loaded) return Promise.resolve(true);
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const t0 = performance.now();
      for (const [id, fn] of [['rade-tx-src', 'createRadeTx'], ['rade-rx-src', 'createRadeRx']]) {
        if (typeof window[fn] === 'function') continue;
        const src = (globalThis.__hfText || {})[id];
        if (!src) throw new Error('the RADE engines are missing from this copy of the HF-9000PH');
        const s = document.createElement('script'); s.textContent = src + `\n;window.${fn} = ${fn};`; document.head.appendChild(s); s.remove();   // it has run: keep its 7 MB of text out of the page
      }
      // decoder (needs WebAssembly SIMD, as in rade-tx)
      const R = await window.createRadeRx();
      if (R._rr_init() !== 0) throw new Error('the RADE decoder did not initialise');
      const NINMAX = R._rr_nin_max(), PCMMAX = R._rr_pcm_max();
      this.D = { R, NINMAX, PCMMAX, pIn: R._malloc(NINMAX * 4), pPcm: R._malloc(PCMMAX * 4) };
      // encoder
      const M = this.M = await window.createRadeTx();
      if (M._rw_init(this.cfg.bpf ? 1 : 0) !== 0) throw new Error('the RADE encoder did not initialise');
      const E = this.E = { FR: M._rw_frame_pcm(), NF: M._rw_nb_features(), NIN: M._rw_n_features_in(), NOUT: M._rw_n_samples_out(), NEOO: M._rw_n_eoo_out() };
      E.per = E.NIN / E.NF; E.pPcm = M._malloc(E.FR * 2); E.pFeat = M._malloc(E.NF * 4); E.pIn = M._malloc(E.NIN * 4); E.pIq = M._malloc(Math.max(E.NOUT, E.NEOO) * 8);
      this.loaded = true; this.loadMs = Math.round(performance.now() - t0);
      return true;
    })().catch(e => { this.error = e.message; this.loading = null; throw e; });
    return this.loading;
  }

  /* ---------- RADE mode on / off ---------- */
  async enter() {
    const A = this.app;
    try { await this.load(); }
    catch (e) { A.toast('RADE could not start: ' + e.message, 'danger', 9000); return false; }
    this.active = true; this.rx.sync = 0; this.decoderReset();
    await this.startReceive();
    this.applySideband(true);
    this.dispatchEvent(new CustomEvent('change'));
    return true;
  }
  async exit() {
    if (this.tx.on) await this.endOver(true);
    this.active = false; this.rx.sync = 0;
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
    this.D = this.M = this.E = null; this.loaded = false; this.loading = null;
    for (const s of this.scripts || []) s.remove(); this.scripts = [];
    window.createRadeTx = window.createRadeRx = undefined;   // declared with var by the engine code, so they can be emptied but not deleted
    this.rx.fifo = new Float32Array(8192); this.rx.fl = 0;
  }
  /** FreeDV's sideband for the frequency the radio is on (not while transmitting). */
  applySideband(force) {
    const r = this.app.radio; if (!this.active || this.tx.on) return;
    const want = radeSideband(r.freq);
    if (r.state.mode !== want && (force || performance.now() - (this.sbT || 0) > 1500)) { this.sbT = performance.now(); r.setMode(want); this.app.audio.applyFilters(); }
  }

  /* ---------- receive ---------- */
  decoderReset() { if (!this.D) return; this.D.R._rr_init(); this.rx.fl = 0; this.rx.sync = 0; }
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
    const rx = this.rx, D = this.D;
    if (!this.active || !D || rx.paused || this.tx.on) return;
    if (rx.fl + blk.length > rx.fifo.length) { const f = new Float32Array(2 * (rx.fl + blk.length)); f.set(rx.fifo.subarray(0, rx.fl)); rx.fifo = f; }
    rx.fifo.set(blk, rx.fl); rx.fl += blk.length;
    let nin;
    while (rx.fl >= (nin = D.R._rr_nin())) {
      D.R.HEAPF32.set(rx.fifo.subarray(0, nin), D.pIn >> 2);
      const n = D.R._rr_process(D.pIn, D.pPcm);
      rx.fifo.copyWithin(0, nin, rx.fl); rx.fl -= nin;
      const sync = D.R._rr_sync();
      if (D.R._rr_eoo()) rx.eooT = performance.now();
      if (sync && !rx.sync) rx.syncT = performance.now();
      rx.sync = sync;
      if (sync) { rx.snr = D.R._rr_snr(); rx.foff = D.R._rr_foff(); }
      if (n) { const pcm = D.R.HEAPF32.slice(D.pPcm >> 2, (D.pPcm >> 2) + n); this.spkNode && this.spkNode.port.postMessage({ cmd: 'push', buf: pcm }, [pcm.buffer]); this.pcmOut = (this.pcmOut || 0) + n; }
    }
    // the band audio is heard only while nothing is decoded (if wanted)
    this.app.audio.setRadeMute(!!rx.sync || !this.cfg.hearBand || !!this.spkPlaying);
  }
  get statusText() {
    if (!this.active) return '';
    if (this.tx.on) return this.tx.ending ? 'RADE  END OF OVER…' : 'RADE  TRANSMITTING';
    if (performance.now() - this.rx.eooT < 2500) return 'RADE  END OF OVER';
    return this.rx.sync ? `RADE  SYNC  ${Math.round(this.rx.snr)} dB` : 'RADE  searching…';
  }

  /* ---------- transmit ---------- */
  /** The microphone: the chosen one, or the first input that is not a radio (Windows often makes the QMX the default input). */
  async micDevice() {
    const a = this.app.settings.get('audio'), pat = this.app.radioAudioPattern();
    const ins = (await this.app.audio.devices()).inputs.filter(d => !/^(default|communications)$/.test(d.deviceId));
    if (a.micId) return a.micId;
    const m = ins.find(d => d.label && !pat.test(d.label)); return m ? m.deviceId : null;
  }
  /** The radio's USB sound-card output: the chosen one, or the output named like the radio. */
  async rigOutDevice() {
    const a = this.app.settings.get('audio'), pid = this.app.radio.profileId;
    if (a.txOutId) return a.txOutId;
    const pat = /^q/.test(pid) ? /QMX|QDX|QRP|Digital Audio Interface/i : /USB Audio CODEC/i;
    const outs = (await this.app.audio.devices()).outputs.filter(d => !/^(default|communications)$/.test(d.deviceId));
    const o = outs.find(d => pat.test(d.label)); return o ? o.deviceId : null;
  }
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
      this.outNode.port.postMessage({ cmd: 'pre', n: PREBUFFER_FRAMES * this.E.NOUT });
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
  /** PTT pressed in RADE mode: open the audio, key through the transmit protection, start the over. */
  async startOver() {
    const A = this.app;
    if (this.tx.on || !this.active) return false;
    try { await this.ensureTxAudio(); }
    catch (e) { A.toast('RADE transmit: ' + e.message, 'warn', 9000); return false; }
    this.applySideband(true);
    if (!A.tx.ptt(true)) return false;                       // not armed, outside the band plan, no CAT… – the protection explains
    this.M._rw_init(this.cfg.bpf ? 1 : 0); this.tx.filled = 0; this.tx.frames = 0;
    this.outNode.port.postMessage({ cmd: 'reset' });
    this.tx.on = true; this.tx.ending = false; this.rx.paused = true; this.rx.sync = 0;
    if (this.spkNode) this.spkNode.port.postMessage({ cmd: 'reset' });
    this.dispatchEvent(new CustomEvent('change'));
    return true;
  }
  onSpeech(pcm) {
    let pk = 0; for (let k = 0; k < pcm.length; k++) { const a = Math.abs(pcm[k]); if (a > pk) pk = a; }
    this.micPeak = pk / 32768;
    if (!this.tx.on || this.tx.ending || !this.M) return;
    const M = this.M, E = this.E;
    M.HEAP16.set(pcm, E.pPcm >> 1);
    M._rw_features(E.pPcm, E.pFeat);
    const f = E.pFeat >> 2;
    M.HEAPF32.copyWithin((E.pIn >> 2) + this.tx.filled * E.NF, f, f + E.NF);
    if (++this.tx.filled < E.per) return;
    this.tx.filled = 0;
    this.push(this.realPart(M._rw_tx(E.pIn, E.pIq))); this.tx.frames++;
  }
  realPart(n) { const h = this.M.HEAPF32, b = this.E.pIq >> 2, re = new Float32Array(n); for (let k = 0; k < n; k++) re[k] = h[b + 2 * k]; return re; }
  push(re) {
    const g = Math.pow(10, (this.cfg.drive ?? -6) / 20), s = new Float32Array(re.length);
    let pk = 0; for (let k = 0; k < re.length; k++) { s[k] = re[k] * g; const a = Math.abs(s[k]); if (a > pk) pk = a; }
    this.txPeak = pk;
    this.outNode.port.postMessage({ cmd: 'push', buf: s }, [s.buffer]);
  }
  /** PTT released: send RADE's end-of-over, wait for the audio to finish, then unkey. quick = no end-of-over (mode change). */
  async endOver(quick) {
    if (!this.tx.on || this.tx.ending) return;
    this.tx.ending = true; this.dispatchEvent(new CustomEvent('change'));
    if (!quick && this.M) {
      this.push(this.realPart(this.M._rw_eoo(this.E.pIq)));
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
