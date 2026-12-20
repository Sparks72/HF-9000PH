/* ==========================================================================
   SerialManager – Web Serial port handling (Chrome / Edge, secure context or file://).
   - opens the port with the operator's settings
   - sets DTR and RTS immediately after opening to the configured levels (default: both OFF),
     so nothing is keyed by accident
   - runs a non-blocking read loop and reports every byte to the queue
   - notices USB disconnection and can reconnect automatically
   ========================================================================== */
export class SerialManager extends EventTarget {
  constructor() {
    super(); this.port = null; this.reader = null; this.open_ = false; this.opts = null; this.onData = null; this.log = null;
    if ('serial' in navigator) {
      navigator.serial.addEventListener('disconnect', e => { if (e.target === this.port || e.port === this.port) { this.open_ = false; this.dispatchEvent(new CustomEvent('lost')); } });
      navigator.serial.addEventListener('connect', e => { const p = e.target || e.port; if (this.opts && this.opts.autoReconnect && !this.open_ && this.sameDevice(p)) this.dispatchEvent(new CustomEvent('reappeared', { detail: p })); });
    }
  }
  static available() { return 'serial' in navigator; }
  sameDevice(p) { if (!p || !this.info) return false; const i = p.getInfo(); return i.usbVendorId === this.info.usbVendorId && i.usbProductId === this.info.usbProductId; }
  async choose() { this.port = await navigator.serial.requestPort(); this.info = this.port.getInfo(); return this.port; }
  async knownPorts() { return 'serial' in navigator ? navigator.serial.getPorts() : []; }
  get isOpen() { return this.open_; }
  async open(opts, port = this.port) {
    if (!port) throw new Error('No serial port chosen');
    this.port = port; this.info = port.getInfo(); this.opts = opts;
    await port.open({ baudRate: opts.baudRate, dataBits: opts.dataBits, stopBits: opts.stopBits, parity: opts.parity, flowControl: opts.flowControl, bufferSize: 16384 });
    try { await port.setSignals({ dataTerminalReady: !!opts.dtr, requestToSend: !!opts.rts }); } catch (e) { this.log && this.log('warn', 'Could not set DTR/RTS: ' + e.message); }
    this.open_ = true; this.readLoop();
  }
  async readLoop() {
    while (this.open_ && this.port && this.port.readable) {
      try {
        this.reader = this.port.readable.getReader();
        for (;;) { const { value, done } = await this.reader.read(); if (done) break; if (value && value.length && this.onData) this.onData(value); }
      } catch (e) { if (this.open_) this.dispatchEvent(new CustomEvent('error', { detail: e })); break; }
      finally { try { this.reader && this.reader.releaseLock(); } catch (e) { } this.reader = null; }
    }
  }
  async write(bytes) {
    if (!this.open_ || !this.port || !this.port.writable) throw new Error('Port not open');
    const w = this.port.writable.getWriter(); try { await w.write(bytes); } finally { w.releaseLock(); }
  }
  /** Close the port so other software (WSJT-X, JTDX, fldigi …) can use it. */
  async close() {
    this.open_ = false;
    try { if (this.reader) await this.reader.cancel(); } catch (e) { }
    try { await this.port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (e) { }
    try { await this.port.close(); } catch (e) { }
  }
}
