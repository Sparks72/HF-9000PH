/* ==========================================================================
   TransmitProtection – every transmission passes through here.
   - The application always starts RECEIVE-ONLY. The operator must arm the
     transmitter deliberately (TX ENABLE, then confirm).
   - Connecting, reconnecting, recalling a memory or changing profile never transmits and disarms.
   - PTT states: RX (green) → PENDING (amber, command sent, not yet confirmed by the radio) → TX (red, confirmed).
   - Checks before keying: armed, real radio connected and answering,
     frequency inside an amateur band enabled for TX in the band plan, TX not inhibited.
   - While transmitting: timeout, CAT watchdog, high-SWR warning (only from real telemetry).
   - Where the radio has its own CAT transmit timeout (QMX / QDX: QB/QC), it is armed too, because
     a browser cannot be relied on to end a transmission after a USB or computer failure.
   ========================================================================== */
import { bandOf } from './common.js';

export class TransmitProtection extends EventTarget {
  constructor(radio, settings, notify) {
    super(); this.radio = radio; this.settings = settings; this.notify = notify;
    this.armed = false; this.phase = 'rx'; this.inhibit = false; this.txSince = 0; this.timer = 0; this.pendingSince = 0;
    radio.addEventListener('connected', () => this.disarm('connected'));
    radio.addEventListener('profile', () => this.disarm('profile change'));
    radio.addEventListener('disconnected', () => { this.disarm('port released'); this.phase = 'rx'; this.emitPhase(); });
    radio.addEventListener('lost', e => { if (e.detail.wasTx || this.phase !== 'rx') this.notify('CONNECTION LOST WHILE TRANSMITTING. The radio may still be transmitting – check it now. Its own TX timeout ends transmission if set.', 'danger'); this.disarm('connection lost'); this.phase = 'rx'; this.emitPhase(); });
    radio.addEventListener('state', () => this.watch());
    setInterval(() => this.watch(), 250);
  }
  get cfg() { return { timeout: this.settings.get('txTimeout') ?? 180, swrLimit: this.settings.get('swrLimit') ?? 3, swrCut: this.settings.get('swrCut') ?? true, txBands: this.settings.get('txBands') || null, useRadioTimeout: this.settings.get('useRadioTimeout') ?? true }; }
  emitPhase() { this.dispatchEvent(new CustomEvent('phase', { detail: this.phase })); }

  /** Why transmission is not allowed right now (null = allowed). */
  blockReason() {
    const r = this.radio, st = r.state;
    if (!r.connected) return 'No radio connected';
    if (!r.profile.caps.tx || !r.supports('tx')) return 'This radio profile has no CAT transmit control';
    if (!this.armed) return 'Transmitter not enabled – press TX ENABLE first';
    if (this.inhibit) return 'TX INHIBIT is on';
    if (performance.now() - r.queue.lastRx > 3000) return 'The radio is not answering CAT';
    const f = st.split ? (st.vfo === 'B' ? st.freqA : st.freqB) : r.freq, band = bandOf(f);
    if (!band || f < band.lo || f > band.hi) return 'Transmit frequency is outside the amateur bands in the band plan';
    const tb = this.cfg.txBands; if (tb && !tb.includes(band.id)) return band.label + ' is not enabled for transmit in the band plan';
    if (!r.bandOk(band.id)) return 'This radio is not set up for ' + band.label;
    return null;
  }
  arm() {
    const r = this.radio; if (!r.connected) { this.notify('Connect a radio first.', 'warn'); return false; }
    this.armed = true;
    if (this.cfg.useRadioTimeout && r.driver.armTimeout) { r.send(r.driver.armTimeout(this.cfg.timeout)); r.logLine('info', null, 'Armed the radio\'s own CAT transmit timeout (' + this.cfg.timeout + ' s)'); }
    const max = this.settings.get('maxPower'); if (max && r.supports('pwr') && r.state.pwr && r.state.pwr > max) r.setControl('pwr', max);
    this.dispatchEvent(new CustomEvent('armed', { detail: true })); return true;
  }
  disarm(why) {
    if (this.phase !== 'rx') this.ptt(false); else this.endTune();
    if (this.armed) this.radio.logLine('info', null, 'Transmitter disabled (' + why + ')');
    this.armed = false; this.dispatchEvent(new CustomEvent('armed', { detail: false }));
  }
  /** TUNE: a steady carrier in CW for at most `secs` seconds, for adjusting an antenna. Goes through every check that PTT goes through. */
  async tune(secs = 10) {
    const r = this.radio; if (this.tuning) { this.ptt(false); return false; } if (this.phase !== 'rx') return false;
    const why = this.blockReason(); if (why) { this.notify(why, 'warn'); return false; }
    const T = this.tuning = { secs, back: /^CW/.test(r.state.mode) ? null : r.state.mode, start: performance.now(), keyed: false }, wait = ms => new Promise(ok => setTimeout(ok, ms)), gone = () => this.tuning !== T || !r.connected;
    r.state.hasKD = false; r.send(r.driver.askKey()); for (let i = 0; i < 24 && !r.state.hasKD && !gone(); i++) await wait(50);   // older firmware does not know KD
    if (gone()) return false;
    if (!r.state.hasKD) { this.tuning = null; this.notify('This QMX firmware has no key-down command (KD). Update the firmware – or in CW turn KEY SPEED down to 0 and hold the key.', 'warn'); return false; }
    if (T.back) { r.setMode('CW'); await wait(350); if (gone()) return false; }
    const now = this.blockReason(); if (now) { this.notify(now, 'warn'); this.endTune(); return false; }
    r.send(r.driver.armTimeout(12));   // the radio's own limit, should this page or the USB link die
    T.keyed = true; this.phase = 'pending'; this.pendingSince = performance.now(); r.txPending = true; this.emitPhase(); r.send(r.driver.setKey(true)); r.logLine('info', null, 'TUNE: carrier for up to ' + secs + ' s');
    return true;
  }
  /** seconds left, for the button */
  get tuneLeft() { const T = this.tuning; return !T ? 0 : this.phase === 'tx' ? Math.max(0, Math.ceil(T.secs - (performance.now() - this.txSince) / 1000)) : T.secs; }
  endTune() {
    const T = this.tuning, r = this.radio; if (!T) return; this.tuning = null; if (!r.connected) return;
    if (T.keyed) r.send(this.cfg.useRadioTimeout && this.armed ? r.driver.armTimeout(this.cfg.timeout) : r.driver.disarmTimeout());
    if (T.back) setTimeout(() => { if (r.connected && !this.tuning && r.state.mode === 'CW') r.setMode(T.back); }, 350);
  }
  ptt(on) {
    const r = this.radio;
    if (on) {
      if (this.tuning) return false;
      const why = this.blockReason(); if (why) { this.notify(why, 'warn'); return false; }
      this.phase = 'pending'; this.pendingSince = performance.now(); r.txPending = true; this.emitPhase();
      r.send(r.driver.setTx(true));
      return true;
    }
    r.txPending = false;
    if (r.connected) { r.queue.dropPolls(); r.queue.push(r.driver.setTx(false), { front: true }); }
    this.phase = r.state.tx ? 'pending-rx' : 'rx'; r.state.keyDown = false; this.emitPhase(); this.endTune();
    return true;
  }
  /** Emergency return to receive: clear everything and send RX at once, twice. */
  emergency() {
    const r = this.radio; r.txPending = false; r.state.keyDown = false;
    if (r.connected) { r.queue.clear(); r.queue.push([...r.driver.stopCW(), ...r.driver.emergencyRx(), ...r.driver.emergencyRx()], { front: true }); }
    this.phase = 'rx'; this.emitPhase(); this.endTune(); this.notify('Emergency: receive command sent', 'warn');
  }
  watch() {
    const r = this.radio, st = r.state, now = performance.now();
    if (this.phase === 'pending' && st.tx) { this.phase = 'tx'; this.txSince = now; r.txPending = false; this.emitPhase(); }
    if (this.phase === 'pending' && now - this.pendingSince > 2500) { this.notify('The radio did not confirm transmit – returning to receive', 'warn'); this.ptt(false); }
    if (this.phase === 'pending-rx' && !st.tx) { this.phase = 'rx'; this.emitPhase(); }
    if (this.phase === 'rx' && st.tx && r.connected) { this.phase = 'tx-ext'; this.txSince = now; this.emitPhase(); }   // keyed from the radio itself
    if (this.phase === 'tx-ext' && !st.tx) { this.phase = 'rx'; this.emitPhase(); }
    if (this.tuning && this.tuning.keyed && this.phase === 'rx') this.ptt(false);   // the radio ended it itself (its own SWR protection, for example)
    if (this.phase === 'tx') {
      if (this.tuning && now - this.txSince > this.tuning.secs * 1000) { this.ptt(false); return; }
      if (!st.tx && now - this.txSince > 1500) { this.phase = 'rx'; this.emitPhase(); }
      if ((now - this.txSince) / 1000 > this.cfg.timeout) { this.notify('Transmit timeout reached – returning to receive', 'warn'); this.ptt(false); }
      if (now - r.queue.lastRx > 2000) { this.notify('CAT watchdog: no answer from the radio while transmitting – sending receive', 'danger'); this.emergency(); }
      if (st.swr != null && st.swr > this.cfg.swrLimit && (st.po == null || st.po > 0.5) && !this.tuning) { this.notify('High SWR ' + st.swr.toFixed(1) + ':1', 'warn'); if (this.cfg.swrCut && !this.tuning) this.ptt(false); }
    }
  }
}
