/* ==========================================================================
   CATCommandQueue – one command on the wire at a time.
   - Commands with a reply wait for it (or time out); commands without one wait a short gap.
   - A newer command with the same key replaces an older unsent one (tuning never floods the radio).
   - User commands go before polls; the emergency RX goes to the very front and clears the queue.
   - Fragmented replies and several replies in one chunk are split by the driver's framer.
   - Frames nobody asked for (Kenwood AI, Icom transceive) are still parsed.
   ========================================================================== */
export class CATCommandQueue {
  constructor(serial, getDriver, onFrame, log) {
    this.serial = serial; this.getDriver = getDriver; this.onFrame = onFrame; this.log = log;
    this.items = []; this.pending = null; this.busy = false; this.misses = 0; this.lastRx = 0; this.sent = 0;
    serial.onData = bytes => this.receive(bytes);
  }
  get idle() { return !this.busy && this.items.length === 0; }
  hasPolls() { return this.items.some(c => c.poll) || (this.pending && this.pending.poll); }
  push(cmds, { front = false } = {}) {
    for (const c of cmds) {
      if (c.key) { const i = this.items.findIndex(x => x.key === c.key); if (i >= 0) { this.items[i] = c; continue; } }
      if (front) this.items.unshift(c);
      else if (!c.poll) { const i = this.items.findIndex(x => x.poll); i < 0 ? this.items.push(c) : this.items.splice(i, 0, c); }
      else this.items.push(c);
    }
    this.pump();
  }
  clear() { this.items = []; }
  dropPolls() { this.items = this.items.filter(c => !c.poll); }
  async pump() {
    if (this.busy) return; this.busy = true;
    try {
      while (this.items.length && this.serial.isOpen) {
        const c = this.items.shift(); this.pending = c.expect || c.replyLen ? c : null;
        try { await this.serial.write(c.out); this.sent++; this.log('tx', c.out, c.label); }
        catch (e) { this.log('err', null, 'Write failed: ' + e.message); this.pending = null; break; }
        if (this.pending) {
          const ok = await new Promise(res => { c._res = res; c._timer = setTimeout(() => res(false), c.timeout); });
          if (!ok) { this.misses++; this.log('warn', null, 'No reply to ' + c.label + ' within ' + c.timeout + ' ms'); if (this.getDriver().buf) this.getDriver().buf = new Uint8Array(0); }
          else this.misses = 0;
          this.pending = null;
          if (c.gapAfter) await sleep(c.gapAfter);
        } else await sleep(c.gap || 20);
      }
    } finally { this.busy = false; this.pending = null; }
  }
  receive(bytes) {
    this.lastRx = performance.now();
    this.log('rxraw', bytes);
    const drv = this.getDriver(); if (!drv) return;
    for (const f of drv.feed(bytes, this.pending)) {
      this.log('rx', f.bytes, drv.describe(f));
      this.onFrame(f);
      const p = this.pending;
      if (p && p.expect && p.expect(f)) { clearTimeout(p._timer); p._res && p._res(true); }
    }
  }
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
