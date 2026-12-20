/* ==========================================================================
   RadioDriver – the base class every CAT driver extends.
   A driver turns high-level requests ("set VFO A to 14.074 MHz") into the
   exact bytes its radio documents, splits the incoming byte stream into
   complete frames, and parses frames into radio-state updates.
   It never touches the serial port itself: CATCommandQueue does that.
   ========================================================================== */
import { enc, dec, hex } from './common.js';

/** One command for the queue.
 *  out:     bytes to send
 *  key:     coalescing key – a newer command with the same key replaces an unsent older one
 *  expect:  function(frame) → true when this frame is the reply (null = no reply expected)
 *  timeout: ms to wait for the reply
 *  gap:     ms to wait after sending a command that gets no reply
 *  replyLen: fixed reply length for binary protocols without frame markers */
export function cmd(out, opts = {}) {
  return Object.assign({ out: typeof out === 'string' ? enc(out) : out, key: null, expect: null, timeout: 800, gap: 25, label: typeof out === 'string' ? out : hex(out), poll: false }, opts);
}

export class RadioDriver {
  constructor(profile, cfg) {
    this.p = profile;               // static profile (see profiles.js)
    this.cfg = cfg;                 // operator settings for this radio (addresses, options)
    this.buf = new Uint8Array(0);   // unparsed bytes (fragmented frames wait here)
  }
  /** Capabilities from the profile: modes, bands, controls, meters. */
  get caps() { return this.p.caps; }
  supports(id) { return this.p.caps.controls.has(id); }
  /** Append received bytes and return every complete frame (handles fragments and several frames in one chunk). */
  feed(bytes, pending) {
    const b = new Uint8Array(this.buf.length + bytes.length); b.set(this.buf); b.set(bytes, this.buf.length); this.buf = b;
    const frames = []; let f;
    while ((f = this.nextFrame(pending))) frames.push(f);
    if (this.buf.length > 4096) this.buf = this.buf.slice(-512);   // garbage protection
    return frames;
  }
  /** ASCII protocols: frames end with ';'. Subclasses override for binary protocols. */
  nextFrame() {
    const i = this.buf.indexOf(0x3B); if (i < 0) return null;
    const raw = this.buf.slice(0, i + 1); this.buf = this.buf.slice(i + 1);
    const s = dec(raw).replace(/[\r\n\0]/g, '').trim();
    return s ? { text: s, bytes: raw } : this.nextFrame();
  }
  describe(frame) { return frame.text || hex(frame.bytes); }
  connectCommands() { return []; }
  disconnectCommands() { return []; }
  pollCommands() { return []; }
  parse() { return false; }
  // Every request returns a list of commands; an empty list means "not supported".
  setFreq() { return []; } setMode() { return []; } setTx() { return []; } setControl() { return []; } vfoOp() { return []; } sendCW() { return []; } stopCW() { return []; } setRit() { return []; }
  /** Commands that return the radio to receive, sent by the emergency STOP. */
  emergencyRx() { return this.setTx(false); }
}
