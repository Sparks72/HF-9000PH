/* ==========================================================================
   AudioEngine – low-latency Web Audio receive chain.
   source (the radio's USB audio)
     → tap to the DSP worker (spectrum, CW decoder, levels, replay)
     → high-pass → low-pass → optional band-pass / narrow CW filter → notch → 5-band equaliser
     → output gain → mute → loudspeakers or headphones (setSinkId)
   Browser echo cancellation, noise suppression and automatic gain control are switched OFF.
   Received audio is never routed to the radio's USB output, and interface sounds
   use their own path, so nothing can be retransmitted by accident.
   ========================================================================== */
import { IQCLEAN_WORKLET, COMB_WORKER } from './iqclean.js';
import { TAP_WORKLET, RXDSP_WORKLET, IQRX_WORKLET, DSP_WORKER } from './worklets.js';

const blobURL = (src, type = 'application/javascript') => URL.createObjectURL(new Blob([src], { type }));
// Worklets opened from file:// cannot use blob: addresses (opaque origin), so they are passed as data: URLs.
export const dataURL = src => 'data:application/javascript;base64,' + btoa(unescape(encodeURIComponent(src)));

/** AF knob 0…1 → gain: 0 … unity at half way … +30 dB at the end */
export function afGain(v) { return v <= .5 ? 4 * v * v : Math.pow(10, (v - .5) / .5 * 30 / 20); }
export function afDb(v) { return v <= 0 ? -99 : 20 * Math.log10(afGain(v)); }

/** The SSB filter: linear phase, 1025 taps, steep on both sides (about 130 Hz from full level to nothing each way). */
export function ssbTaps(lo, hi, fs) {
  const L = 1025, h = new Float32Array(L), m = (L - 1) / 2, s = (f, n) => n === 0 ? 2 * f / fs : Math.sin(2 * Math.PI * f * n / fs) / (Math.PI * n);
  for (let i = 0; i < L; i++) h[i] = (s(hi, i - m) - s(lo, i - m)) * (.42 - .5 * Math.cos(2 * Math.PI * i / (L - 1)) + .08 * Math.cos(4 * Math.PI * i / (L - 1)));
  return h;
}
export class AudioEngine extends EventTarget {
  static RXDSP_SOURCE = RXDSP_WORKLET;   // used by the self-tests
  static IQRX_SOURCE = IQRX_WORKLET;
  constructor(settings) {
    super(); this.settings = settings; this.ctx = null; this.started = false; this.source = 'none'; this.stream = null;
    this.levels = { inPeak: 0, inRms: 0, outPeak: 0, clip: false, outClip: false };
    this.worker = new Worker(blobURL(DSP_WORKER));
    this.worker.onmessage = e => this.onWorker(e.data);
    this.recording = false;
    this.dsp = { nb: false, nbLevel: .5, anf: false, nr: false, nrLevel: .5, agc: 'off', sql: 0 }; this.ifShift = 0;
    this.iqParams = { offset: 12000, lo: 300, hi: 2700, shift: 0, am: false }; this.iqKey = '';
  }
  /** Receive DSP in the computer (used when the radio cannot do it over CAT). */
  setDsp(patch) { Object.assign(this.dsp, patch); if (this.rxdsp) this.rxdsp.port.postMessage(patch); }
  setIfShift(hz) { this.ifShift = hz; this.applyFilters(); }
  /** RADE mode: the band audio is muted while RADE speech is playing. */
  setRadeMute(on) { if (this.radeMute === on) return; this.radeMute = on; if (this.started) this.applyFilters(); }
  /** Tell the I/Q receiver where the dial is in the I/Q band and which passband to use. */
  setIqParams(p) { const k = JSON.stringify(p); if (k === this.iqKey) return; this.iqKey = k; this.iqParams = p; if (this.iqrx) this.iqrx.port.postMessage(p); }
  /** DUAL RX: a second PC receiver on the other VFO (null = off). where: 'split' = main left, second right; 'mix' = both in both ears; 'b' = only the second. */
  setDual(p, where = 'split', vol = .9) {
    if (!this.started) return; const key = p ? JSON.stringify(p) : '', way = p ? where : 'off';
    if (p && !this.sub) {
      const c = this.ctx; this.sub = new AudioWorkletNode(c, 'hf-iqrx', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', processorOptions: Object.assign({}, p) });
      this.subGain = c.createGain(); this.merge = c.createChannelMerger(2); this.sub.connect(this.subGain);
    }
    if (p && key !== this.subKey) this.sub.port.postMessage(p); this.subKey = key;
    if (way !== (this.subWay || 'off')) {   // connect the two receivers to the ears
      this.subWay = way; const off = (a, b) => { try { a.disconnect(b); } catch (e) { } };
      off(this.outGain, this.limiter); off(this.outGain, this.merge); off(this.subGain, this.limiter); off(this.subGain, this.merge); off(this.merge, this.limiter); off(this.inGain, this.sub); off(this.clean, this.sub);
      if (way !== 'off') this.iqIn().connect(this.sub);
      if (way === 'split') { this.outGain.connect(this.merge, 0, 0); this.subGain.connect(this.merge, 0, 1); this.merge.connect(this.limiter); }
      else { if (way !== 'b') this.outGain.connect(this.limiter); if (way !== 'off') this.subGain.connect(this.limiter); }
    }
    if (p && vol !== this.subVol) { this.subVol = vol; this.applyFilters(); }
  }
  /** 4.25: the SSB filter in the computer. v: null = not in LSB / USB; otherwise { on, lo, hi }. With I/Q the PC receiver itself takes this width (setIqParams). */
  setVoice(v) {
    const k = JSON.stringify(v) + this.source; if (k === this.voiceKey || !this.started) return; this.voiceKey = k; const was = this.voice; this.voice = v; if (!was !== !v) this.applyFilters();
    const use = !!v && v.on && this.source !== 'iq';
    if (use) { const h = ssbTaps(v.lo, v.hi, this.ctx.sampleRate), b = this.ctx.createBuffer(1, h.length, this.ctx.sampleRate); b.copyToChannel(h, 0); this.vf.buffer = b; }
    if (use !== !!this.vfIn) { this.vfIn = use; if (use) { this.pre.connect(this.vf); this.vf.connect(this.rxdsp); this.pre.disconnect(this.rxdsp); } else { this.pre.connect(this.rxdsp); this.pre.disconnect(this.vf); this.vf.disconnect(this.rxdsp); } }
  }
  /** 4.25, I/Q only: lines of LED lamps and supplies (led), pulses (nb: 0 = off, else the threshold, 9 careful … 4.5 strong). */
  setClean(led, nb) {
    const c = this.clean; if (!c) return; if (this.source !== 'iq') { led = false; nb = 0; } const k = led + '|' + nb; if (k !== this.cleanKey) { this.cleanKey = k; c.port.postMessage({ led, nb }); if (!led && !nb) this.cleanStat = null; }
    const use = led || !!nb; if (use === !!this.cleanIn) return; this.cleanIn = use; const sub = !!this.sub && !!this.subWay && this.subWay !== 'off', off = (a, b) => { try { a.disconnect(b); } catch (e) { } };
    if (this.source === 'iq') { off(this.inGain, this.iqrx); off(c, this.iqrx); this.iqIn().connect(this.iqrx); } if (sub) { off(this.inGain, this.sub); off(c, this.sub); this.iqIn().connect(this.sub); }
    if (use) this.inGain.connect(c); else off(this.inGain, c);
  }
  iqIn() { return this.cleanIn ? this.clean : this.inGain; }
  /** I/Q input goes through the PC receiver; ordinary audio goes straight to the receive chain. */
  routeIq(iq) {
    if (!this.inGain) return;
    try { this.inGain.disconnect(this.pre); } catch (e) { } try { this.inGain.disconnect(this.iqrx); } catch (e) { } try { this.clean.disconnect(this.iqrx); } catch (e) { }
    if (iq) this.iqIn().connect(this.iqrx); else this.inGain.connect(this.pre);
  }
  /** Create the audio graph once (concurrent callers share the same promise), resume it on later calls. */
  start() {
    if (!this._starting) this._starting = this._start();
    return this._starting.then(() => { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { }); });   // not awaited: without a click Chrome holds resume() until one comes
  }
  async _start() {
    this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    await this.ctx.audioWorklet.addModule(dataURL(TAP_WORKLET));
    await this.ctx.audioWorklet.addModule(dataURL(RXDSP_WORKLET));
    await this.ctx.audioWorklet.addModule(dataURL(IQRX_WORKLET));
    await this.ctx.audioWorklet.addModule(dataURL(IQCLEAN_WORKLET));
    const c = this.ctx, a = this.settings.get('audio');
    this.inGain = c.createGain(); this.inGain.gain.value = a.gain;
    this.tap = new AudioWorkletNode(c, 'hf-tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 2, channelCountMode: 'explicit' });
    const ch = new MessageChannel(); this.tap.port.postMessage({ port: ch.port1 }, [ch.port1]); this.worker.postMessage({ port: ch.port2 }, [ch.port2]);
    this.hp = c.createBiquadFilter(); this.hp.type = 'highpass';
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass';
    this.bp = c.createBiquadFilter(); this.bp.type = 'bandpass';
    this.notch = c.createBiquadFilter(); this.notch.type = 'notch'; this.notch.Q.value = 12;
    this.eq = [120, 400, 1000, 2200, 3500].map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === 4 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1; return b; });
    this.outGain = c.createGain(); this.mute = c.createGain();
    this.outAnalyser = c.createAnalyser(); this.outAnalyser.fftSize = 1024; this.outBuf = new Float32Array(1024);
    this.inGain.connect(this.tap);
    this.rxdsp = new AudioWorkletNode(c, 'hf-rxdsp', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit', processorOptions: Object.assign({}, this.dsp) });
    // I/Q mode: the PC receiver demodulates the station on the dial before the normal receive chain
    this.iqrx = new AudioWorkletNode(c, 'hf-iqrx', { numberOfInputs: 1, numberOfOutputs: 2, outputChannelCount: [1, 1], channelCount: 2, channelCountMode: 'explicit', processorOptions: Object.assign(this.sideNow(), this.iqParams) });
    this.iqrx.port.onmessage = e => { this.brk = !!e.data.own; this.applyFilters(); };   // break-in at work: the receiver mutes the own dots itself
    // 'pre': the receive audio before any of our own processing (RADE listens here)
    this.pre = c.createGain(); this.pre.channelCount = 1; this.pre.channelCountMode = 'explicit';
    this.iqrx.connect(this.pre); this.pre.connect(this.rxdsp);
    this.vf = new ConvolverNode(c, { disableNormalization: true });   // the SSB filter, put in only while it is used
    this.clean = new AudioWorkletNode(c, 'hf-iqclean', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
    this.comb = new Worker(blobURL(COMB_WORKER)); const cc = new MessageChannel(); this.comb.postMessage({ port: cc.port1 }, [cc.port1]); this.clean.port.postMessage({ port: cc.port2 }, [cc.port2]); this.clean.port.onmessage = e => { this.cleanStat = this.cleanIn ? e.data : null; };
    // the received sound itself, for the CW reader, replay and recording in I/Q mode (the first tap carries the raw band there)
    this.tapS = new AudioWorkletNode(c, 'hf-tap', { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
    const cs = new MessageChannel(); this.tapS.port.postMessage({ port: cs.port1 }, [cs.port1]); this.worker.postMessage({ aud: cs.port2 }, [cs.port2]); this.pre.connect(this.tapS);
    this.inGain.connect(this.pre); this.rxdsp.connect(this.hp); this.hp.connect(this.lp); this.lp.connect(this.bp); this.bp.connect(this.notch);
    let n = this.notch; for (const e of this.eq) { n.connect(e); n = e; }
    // a limiter after the volume: with the volume turned well up for weak signals, a strong one cannot blast the loudspeakers
    this.limiter = c.createDynamicsCompressor(); this.limiter.threshold.value = -6; this.limiter.knee.value = 3; this.limiter.ratio.value = 20; this.limiter.attack.value = .002; this.limiter.release.value = .15;
    n.connect(this.outGain); this.outGain.connect(this.limiter); this.limiter.connect(this.mute); this.iqrx.connect(this.mute, 1); /* 4.24: the sidetone: past the volume and all filters, straight to the PC loudspeaker */ this.mute.connect(c.destination); this.mute.connect(this.outAnalyser);
    this.started = true; this.applyFilters();
    if (a.outId) this.setOutput(a.outId).catch(() => { });
    this.levelTimer = setInterval(() => this.outLevel(), 60);
  }
  /** Receive filters and equaliser from the settings (all local processing in the computer). */
  applyFilters() {
    if (!this.started) return;   // the first click both starts the sound engine and does its own work: nothing to set until the filters exist
    const a = this.settings.get('audio'), cw = this.settings.get('cw'), t = this.ctx.currentTime;
    this.inGain.gain.setTargetAtTime(a.gain, t, .02);
    const sh = this.ifShift || 0;   // local IF shift moves the whole audio passband
    const v = this.voice && this.voice.on ? this.voice : null;   // with the SSB filter on, these two only keep out of its way
    this.hp.frequency.setTargetAtTime(v ? 40 : Math.max(20, a.hp + sh), t, .02); this.lp.frequency.setTargetAtTime(v ? 6000 : Math.max(300, a.lp + sh), t, .02);
    if (this.voice) this.bp.type = 'allpass';   // LSB / USB: the steep SSB filter does it; this one is for a single tone
    else if (a.cwFilter) { this.bp.type = 'bandpass'; this.bp.frequency.value = cw.pitch; this.bp.Q.value = cw.pitch / Math.max(60, cw.bw); }
    else if (a.bp) { this.bp.type = 'bandpass'; this.bp.frequency.value = Math.max(100, a.bpCenter + sh); this.bp.Q.value = a.bpCenter / Math.max(50, a.bpWidth); }
    else { this.bp.type = 'allpass'; }
    this.notch.type = a.notchOn ? 'notch' : 'allpass'; this.notch.frequency.value = a.notchHz;
    this.eq.forEach((e, i) => e.gain.setTargetAtTime(a.eq[i] || 0, t, .05));
    this.outGain.gain.setTargetAtTime(this.afLocal ?? 1, t, .03); if (this.subGain) this.subGain.gain.setTargetAtTime((this.afLocal ?? 1) * (this.subVol ?? .9), t, .03);
    this.mute.gain.setTargetAtTime(this.muted || this.iqMute || this.radeMute || (this.txMute && !(this.brk && this.source === 'iq')) || this.duck ? 0 : 1, t, this.txMute ? .003 : .02);
  }
  /** 4.19: quiet while the operator speaks a command. Leaves MUTE and the volume alone. */
  setDuck(on) { if (!!this.duck === !!on) return; this.duck = !!on; if (this.started) this.applyFilters(); }
  setMuted(m) { this.muted = m; this.applyFilters(); }
  /** While the radio transmits, its USB "receive" audio is only noise from the transmitter (a user heard a harsh buzz
      when keying a QMX into a dummy load). Muted at once on transmit; back 300 ms after receive, when the receiver has settled.
      The scope and decoders still get the audio – only the PC loudspeaker is muted. */
  /** 4.24: sidetone of the PC in CW with I/Q */
  sideNow() { const c = this.settings.get('cw'); return { side: c.side ? .5 * ((c.sideVol ?? 40) / 100) ** 2 : 0, pitch: c.pitch }; }
  setSide() { if (this.iqrx) this.iqrx.port.postMessage(this.sideNow()); }
  /** 4.23: in CW with I/Q, tell our receiver at every report of the radio that it transmits: it then keeps its gain and mutes only the own dots and dashes */
  keying() { if (this.source !== 'iq' || !this.iqrx) return; this.iqrx.port.postMessage({ own: true }); if (this.sub && this.subWay && this.subWay !== 'off') this.sub.port.postMessage({ own: true }); }
  setTxMute(on, back = 300) {
    clearTimeout(this._txm);
    if (on) { if (!this.txMute) { this.txMute = true; this.applyFilters(); } }
    else if (this.txMute) this._txm = setTimeout(() => { this.txMute = false; this.applyFilters(); }, back);
  }
  /** PC loudspeaker volume: 0…1 knob. Half way = unity gain; from there up to +30 dB, because the QMX's USB audio is quiet
      and weak signals need it (a limiter keeps strong ones in check). */
  setLocalAf(v) { this.afLocal = afGain(v); if (this.started) this.applyFilters(); }
  /** No receive audio source. */
  useNone() {
    this.disconnectSource(); this.source = 'none'; this.deviceLabel = ''; this.iqMute = false; if (this.started) this.applyFilters();
    this.dispatchEvent(new CustomEvent('source'));
  }
  /** The transceiver's USB audio (or any input), with browser processing switched off. */
  async useDevice(deviceId, iq = false) {
    await this.start();
    const st = await navigator.mediaDevices.getUserMedia({ audio: {
      deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: iq ? 2 : 1, sampleRate: 48000, latency: 0 } });
    this.disconnectSource(); this.stream = st;
    this.mic = this.ctx.createMediaStreamSource(st);
    this.mic.connect(this.inGain);
    this.source = iq ? 'iq' : 'audio'; this.tap.port.postMessage({ stereo: iq }); this.deviceLabel = st.getAudioTracks()[0].label || 'audio input';
    this.iqMute = false; this.routeIq(iq); this.mute.gain.value = this.muted || this.duck ? 0 : 1;   // in I/Q mode the PC receiver makes the audio
    this.dispatchEvent(new CustomEvent('source'));
    return st.getAudioTracks()[0].getSettings();
  }
  disconnectSource() {
    try { this.mic && this.mic.disconnect(); } catch (e) { }
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
  }
  async setOutput(id) { this.outId = id || ''; if (this.onOutput) this.onOutput(this.outId); if (this.ctx && this.ctx.setSinkId) await this.ctx.setSinkId(id || ''); }
  /** 4.20: two short notes on the loudspeakers, also while the receiver is quiet: rising = speak now, falling = no longer listening */
  cue(up) {
    if (!this.started) return false; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + .01;
    o.frequency.setValueAtTime(up ? 660 : 880, t); o.frequency.setValueAtTime(up ? 990 : 550, t + .09); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16, t + .01); g.gain.setValueAtTime(.16, t + .17); g.gain.linearRampToValueAtTime(0, t + .2);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .22); this.cues = (this.cues || 0) + 1; return true;
  }
  /** Short test tone on the chosen loudspeakers (never on the radio: the output is checked first). */
  testTone() {
    if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.frequency.value = 800; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.25, t + .02); g.gain.setValueAtTime(.25, t + .5); g.gain.linearRampToValueAtTime(0, t + .55);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .6);
  }
  async devices() {
    try { const d = await navigator.mediaDevices.enumerateDevices(); return { inputs: d.filter(x => x.kind === 'audioinput'), outputs: d.filter(x => x.kind === 'audiooutput') }; }
    catch (e) { return { inputs: [], outputs: [] }; }
  }
  outLevel() {
    if (!this.outAnalyser) return; this.outAnalyser.getFloatTimeDomainData(this.outBuf);
    let p = 0; for (const v of this.outBuf) { const a = Math.abs(v); if (a > p) p = a; }
    this.levels.outPeak = Math.max(p, this.levels.outPeak * .85); this.levels.outClip = p >= .99;
  }
  onWorker(m) {
    if (m.t === 'spec') this.dispatchEvent(new CustomEvent('spectrum', { detail: m }));
    else if (m.t === 'lvl') { this.levels.inPeak = Math.max(m.peak, this.levels.inPeak * .8); this.levels.inRms = m.rms; this.levels.clip = m.clip || (this.levels.clip && performance.now() - (this.clipT || 0) < 1500); if (m.clip) this.clipT = performance.now(); this.dispatchEvent(new CustomEvent('cw', { detail: m.cw })); }
    else if (m.t === 'replay') this.playBuffer(m.d, m.fs);
    else if (m.t === 'clip') { if (this.clipDone) this.clipDone(m); this.clipDone = null; }
    else if (m.t === 'rec') this.saveWav(m.d, m.fs);
  }
  config(cfg) { this.worker.postMessage(Object.assign({ t: 'cfg' }, cfg)); }
  cwConfig(cfg) { if (cfg.pitch) this.cwNote = cfg.pitch; this.worker.postMessage({ t: 'cw', cfg }); }
  /** the last seconds of the received sound, for ASK AI */
  clip(secs) { return new Promise((ok, bad) => { this.clipDone = ok; setTimeout(() => bad(new Error('no sound')), 3000); this.worker.postMessage({ t: 'clip', secs }); }); }
  replay() { this.worker.postMessage({ t: 'replay' }); }
  playBuffer(d, fs) {
    const b = this.ctx.createBuffer(1, d.length, fs); b.copyToChannel(d, 0);
    if (this.replaySrc) try { this.replaySrc.stop(); } catch (e) { }
    const s = this.replaySrc = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start();
  }
  record(on) { this.recording = on; this.worker.postMessage({ t: on ? 'recStart' : 'recStop' }); }
  saveWav(pcm, fs) {
    const h = new DataView(new ArrayBuffer(44)), w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); h.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
    h.setUint32(24, fs, true); h.setUint32(28, fs * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); w(36, 'data'); h.setUint32(40, pcm.length * 2, true);
    const blob = new Blob([h.buffer, pcm.buffer], { type: 'audio/wav' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'HF9000PH_' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + 'Z.wav'; a.click();
  }
  /** Local Morse practice / sidetone: played only on the computer, never sent to the radio. */
  playMorse(text, wpm, pitch, onDone) {
    if (!this.ctx) return; const c = this.ctx, dit = 1.2 / wpm, o = c.createOscillator(), g = c.createGain(); o.frequency.value = pitch; g.gain.value = 0; o.connect(g); g.connect(c.destination);
    const T = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '/': '-..-.', '?': '..--..', '=': '-...-', '.': '.-.-.-', ',': '--..--' };
    let t = c.currentTime + .05;
    for (const ch of text.toUpperCase()) { if (ch === ' ') { t += dit * 4; continue; } const m = T[ch]; if (!m) continue; for (const e of m) { const d = e === '.' ? dit : 3 * dit; g.gain.setTargetAtTime(.25, t, .004); g.gain.setTargetAtTime(0, t + d, .004); t += d + dit; } t += 2 * dit; }
    o.start(); o.stop(t + .1); this.practice = o; o.onended = () => onDone && onDone();
  }
  stopMorse() { try { this.practice && this.practice.stop(); } catch (e) { } }
}

/** Transmit audio: microphone → the transceiver's USB audio output, on its own AudioContext.
 *  The gain stays at zero except while the transmitter is confirmed ON (not in CW),
 *  and received audio or interface sounds are never connected to it. */
export class TxAudio {
  constructor(settings) { this.settings = settings; this.ctx = null; this.gain = null; this.stream = null; this.active = false; this.micGain = 1; this.monitorOn = false; this.monitorLevel = .5; this.rx = null; }
  async configure() {
    const a = this.settings.get('audio'); this.close();
    if (!a.micId || !a.txOutId || !a.txRoute) return false;
    this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    if (this.ctx.setSinkId) await this.ctx.setSinkId(a.txOutId);
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: a.micId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const src = this.ctx.createMediaStreamSource(this.stream); this.gain = this.ctx.createGain(); this.gain.gain.value = 0;
    src.connect(this.gain); this.gain.connect(this.ctx.destination);
    this.meter = this.ctx.createAnalyser(); this.meter.fftSize = 2048; src.connect(this.meter); this.mbuf = new Float32Array(2048);   // the level bar: listens to the microphone, goes nowhere
    const tr = this.stream.getAudioTracks()[0]; this.label = tr.label; tr.onended = () => { if (this.stream && this.stream.getAudioTracks()[0] === tr) this.close(); };   // unplugged
    return true;
  }
  get ready() { return !!this.stream && !!this.gain; }
  /** loudest sample of the last 43 ms, with the gain of the MIC knob */
  level() { if (!this.ready) return 0; this.meter.getFloatTimeDomainData(this.mbuf); let p = 0; for (const v of this.mbuf) { const a = Math.abs(v); if (a > p) p = a; } return p * this.micGain; }
  setActive(on) { this.active = on; if (on && this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => { }); if (this.gain) this.gain.gain.setTargetAtTime(on ? this.micGain : 0, this.ctx.currentTime, .01); this.applyMonitor(); }
  setMicGain(g) { this.micGain = g; if (this.gain && this.active) this.gain.gain.setTargetAtTime(g, this.ctx.currentTime, .02); }
  /** Monitor: hear your own transmit audio on the computer's speakers while transmitting. */
  setMonitor(on, level = this.monitorLevel) { this.monitorOn = on; this.monitorLevel = level; this.applyMonitor(); }
  applyMonitor() {
    const rx = this.rx; if (!rx || !rx.ctx || !this.stream) return;
    if (!this.mon) { this.monSrc = rx.ctx.createMediaStreamSource(this.stream); this.mon = rx.ctx.createGain(); this.mon.gain.value = 0; this.monSrc.connect(this.mon); this.mon.connect(rx.ctx.destination); }
    this.mon.gain.setTargetAtTime(this.monitorOn && this.active ? this.monitorLevel * this.micGain : 0, rx.ctx.currentTime, .02);
  }
  close() { try { this.mon && this.mon.disconnect(); this.monSrc && this.monSrc.disconnect(); } catch (e) { } this.mon = null; this.monSrc = null; try { this.stream && this.stream.getTracks().forEach(t => t.stop()); } catch (e) { } try { this.ctx && this.ctx.close(); } catch (e) { } this.ctx = null; this.gain = null; this.stream = null; }
}
