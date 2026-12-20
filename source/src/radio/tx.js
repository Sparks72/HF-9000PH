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
    if (this.phase !== 'rx') this.ptt(false);
    if (this.armed) this.radio.logLine('info', null, 'Transmitter disabled (' + why + ')');
    this.armed = false; this.dispatchEvent(new CustomEvent('armed', { detail: false }));
  }
  ptt(on) {
    const r = this.radio;
    if (on) {
      const why = this.blockReason(); if (why) { this.notify(why, 'warn'); return false; }
      this.phase = 'pending'; this.pendingSince = performance.now(); r.txPending = true; this.emitPhase();
      r.send(r.driver.setTx(true));
      return true;
    }
    r.txPending = false;
    if (r.connected) { r.queue.dropPolls(); r.queue.push(r.driver.setTx(false), { front: true }); }
    this.phase = r.state.tx ? 'pending-rx' : 'rx'; this.emitPhase();
    return true;
  }
  /** Emergency return to receive: clear everything and send RX at once, twice. */
  emergency() {
    const r = this.radio; r.txPending = false;
    if (r.connected) { r.queue.clear(); r.queue.push([...r.driver.stopCW(), ...r.driver.emergencyRx(), ...r.driver.emergencyRx()], { front: true }); }
    this.phase = 'rx'; this.emitPhase(); this.notify('Emergency: receive command sent', 'warn');
  }
  watch() {
    const r = this.radio, st = r.state, now = performance.now();
    if (this.phase === 'pending' && st.tx) { this.phase = 'tx'; this.txSince = now; r.txPending = false; this.emitPhase(); }
    if (this.phase === 'pending' && now - this.pendingSince > 2500) { this.notify('The radio did not confirm transmit – returning to receive', 'warn'); this.ptt(false); }
    if (this.phase === 'pending-rx' && !st.tx) { this.phase = 'rx'; this.emitPhase(); }
    if (this.phase === 'rx' && st.tx && r.connected) { this.phase = 'tx-ext'; this.txSince = now; this.emitPhase(); }   // keyed from the radio itself
    if (this.phase === 'tx-ext' && !st.tx) { this.phase = 'rx'; this.emitPhase(); }
    if (this.phase === 'tx') {
      if (!st.tx && now - this.txSince > 1500) { this.phase = 'rx'; this.emitPhase(); }
      if ((now - this.txSince) / 1000 > this.cfg.timeout) { this.notify('Transmit timeout reached – returning to receive', 'warn'); this.ptt(false); }
      if (now - r.queue.lastRx > 2000) { this.notify('CAT watchdog: no answer from the radio while transmitting – sending receive', 'danger'); this.emergency(); }
      if (st.swr != null && st.swr > this.cfg.swrLimit && (st.po == null || st.po > 0.5)) { this.notify('High SWR ' + st.swr.toFixed(1) + ':1', 'warn'); if (this.cfg.swrCut) this.ptt(false); }
    }
  }
}
