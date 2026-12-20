/* ==========================================================================
   Interface sound effects – subtle mechanical sounds, synthesised once at start-up.
   They play on their own AudioContext path to the computer speakers only:
   they can never reach the transmitter audio.
   ========================================================================== */
export class SoundEffects {
  constructor(settings) { this.settings = settings; this.ctx = null; this.buf = {}; this.last = {}; }
  /** Interface sounds go to the same loudspeakers as the receiver – never to the radio's sound card. */
  setSink(id) { this.sinkId = id; if (this.ctx && this.ctx.setSinkId) this.ctx.setSinkId(id || '').catch(() => { }); }
  init() {
    if (this.ctx) return; this.ctx = new AudioContext({ latencyHint: 'interactive' }); if (this.sinkId != null) this.setSink(this.sinkId); const c = this.ctx, sr = c.sampleRate;
    const make = (dur, fn) => { const n = Math.floor(dur * sr), b = c.createBuffer(1, n, sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = fn(i / sr, i); return b; };
    const noise = () => Math.random() * 2 - 1;
    let lp = 0;
    this.buf.detent = make(.018, t => { lp = lp * .6 + noise() * .4; return (lp * .6 + Math.sin(2 * Math.PI * 3200 * t) * .4) * Math.exp(-t / .0025); });
    this.buf.button = make(.06, t => (noise() * .5 * Math.exp(-t / .004) + Math.sin(2 * Math.PI * 1800 * t) * .25 * Math.exp(-t / .01) + Math.sin(2 * Math.PI * 140 * t) * .4 * Math.exp(-t / .02)));
    this.buf.release = make(.04, t => (noise() * .3 * Math.exp(-t / .003) + Math.sin(2 * Math.PI * 2400 * t) * .15 * Math.exp(-t / .008)));
    this.buf.relay = make(.12, t => (noise() * .7 * Math.exp(-t / .006) + Math.sin(2 * Math.PI * 95 * t) * .5 * Math.exp(-t / .03) + (t > .012 ? noise() * .35 * Math.exp(-(t - .012) / .004) : 0)));
    this.buf.power = make(.35, t => (Math.sin(2 * Math.PI * 70 * t) * .6 * Math.exp(-t / .06) + noise() * .5 * Math.exp(-t / .01) + (t > .09 ? noise() * .4 * Math.exp(-(t - .09) / .006) : 0)));
    this.buf.warn = make(.5, t => Math.sin(2 * Math.PI * (t < .25 ? 880 : 660) * t) * .35 * Math.min(1, t / .005) * Math.min(1, (.5 - t) / .02));
    this.buf.connect = make(.35, t => Math.sin(2 * Math.PI * (t < .12 ? 660 : 990) * t) * .25 * Math.min(1, t / .005) * Math.exp(-((t % .12) / .2)));
    this.buf.disconnect = make(.35, t => Math.sin(2 * Math.PI * (t < .12 ? 990 : 660) * t) * .25 * Math.min(1, t / .005) * Math.exp(-((t % .12) / .2)));
    this.buf.memory = make(.09, t => Math.sin(2 * Math.PI * 1320 * t) * .2 * Math.exp(-t / .03));
  }
  play(name, vol = 1, rate = 1) {
    const s = this.settings.get('sfx'); if (!s.on || !this.ctx || !this.buf[name]) return;
    const now = this.ctx.currentTime; if (this.last[name] && now - this.last[name] < .012) return; this.last[name] = now;
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain(); src.buffer = this.buf[name]; src.playbackRate.value = rate; g.gain.value = s.vol * vol; src.connect(g); g.connect(this.ctx.destination); src.start();
  }
}
