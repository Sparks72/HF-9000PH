/* A simulated SCS PTC in WA8DED host mode, with a simulated Winlink gateway (and a plain station)
   on the Pactor channel 31 – for the test kit only. window.makeFakePtc(opts) returns a Web Serial port. */
window.makeFakePtc = function (opts = {}) {
  const log = [], enc = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255);
  let tm = opts.term || 0, ptch = opts.ptch || 4, pr = null, term = '', trx = null;   // as delivered: Pactor on channel 4; every other channel is packet radio
  let push = null, host = !!opts.hostAtStart, inb = [], q = { 0: [], 31: [] }, link = null, gw = null;
  const out = bytes => push && push(Uint8Array.from(bytes));
  const ans = (ch, code, text) => out(code === 0 ? [ch, 0] : [ch, code, ...enc(text), 0]);
  const queue = (ch, item) => { (q[ch] = q[ch] || []).push(item); };
  const sendData = s => { for (let i = 0; i < s.length; i += 200) queue(31, { code: 7, data: s.slice(i, i + 200) }); };
  function startGateway(call) {
    const { WL, B2F } = window.HFPTC;
    if (opts.plain) { sendData('Hello from ' + call + ', this is a plain Pactor station.\r'); return; }
    const body = 'Test message from the simulated gateway.\nSecond line.';
    const raw = WL.buildMessage({ mid: 'SIMGW00000A1', from: call, to: [opts.mycall || 'DJ0CU'], cc: [], subject: 'Hello over Pactor', body, date: new Date(), files: [{ name: 'note.txt', data: enc('attachment contents') }] });
    gw = new B2F({ master: true, mycall: call, target: opts.mycall || 'DJ0CU', locator: 'JO53', password: '', name: 'SIMGW', version: '1.0',
      outbound: async () => window.__gwDelivered ? [] : [{ mid: 'SIMGW00000A1', subject: 'Hello over Pactor', data: raw }],
      hasMid: async () => false,
      received: async (bytes, mid) => { window.__gwGot = (window.__gwGot || []).concat([WL.parseMessage(bytes)]); },
      sent: async () => { window.__gwDelivered = true; }, write: s => sendData(s), log: t => log.push('GW: ' + t), progress: () => { } });
    window.__gwRun = gw.run().then(st => { window.__gwStats = st; setTimeout(() => { queue(31, { code: 3, data: '(31) DISCONNECTED fm ' + call }); link = null; gw = null; }, 400); }, e => { window.__gwErr = e.message; });
  }
  function frame(ch, code, data) {
    const t = String.fromCharCode(...data);
    log.push(ch + '/' + code + ' ' + (code === 1 ? t : '[' + data.length + ' bytes]'));
    if (ch === 253 && code === 0) { log.push('CAT ' + t); ans(253, 0); if (trx) trx.handle(Uint8Array.from(data)); return; }
    if (code === 0) { if (opts.refuse && /B2FHM/.test(t)) { window.__sid = (/\[.*?\]/.exec(t) || [])[0]; sendData('*** Unknown client types are not allowed on production servers -- use cms-z.winlink.org - Disconnecting (62.218.42.130)\r'); } else if (ch === 31 && gw) gw.feed(t); ans(ch, 0); return; }
    if (ch === 255 && t === 'G') { const list = Object.keys(q).filter(k => q[k].length).map(k => String.fromCharCode(+k + 1)).join(''); ans(255, 1, list); return; }
    if (t === 'G') { const it = (q[ch] || []).shift(); if (!it) return ans(ch, 0); if (it.code === 7) out([ch, 7, it.data.length - 1, ...enc(it.data)]); else ans(ch, it.code, it.data); return; }
    if (t === 'JHOST0') { ans(ch, 0); host = false; return; }
    if (ch === 253) { return; }
    { const m = /^#PTC(?: (\d+))?$/.exec(t); if (m) { if (m[1]) ptch = +m[1]; ans(ch, 1, 'PTChn: ' + ptch); return; } }
    if (ch === 31 && ptch !== 31) {   // not the Pactor channel: AX.25 packet, whatever the user meant
      if (/^C [%!]/.test(t)) { ans(31, 2, 'INVALID CALLSIGN: ' + t.slice(2)); return; }
      if (/^C /.test(t)) { window.__packetCalls = (window.__packetCalls || 0) + 1; pr = t.slice(2); ans(31, 0); setTimeout(() => queue(31, { code: 3, data: '(31) CONNECTED to ' + pr }), 900); return; }
      if (t === 'L') { ans(31, 1, '0 0 0 0 0 ' + (pr ? 1 : 0)); return; }
      if (/^DD?$/.test(t)) { pr = null; ans(31, 0); return; }
    }
    if (/^I( |$)/.test(t)) { if (t.length > 2) ans(ch, 0); else ans(ch, 1, 'DJ0CU'); return; }
    if (ch === 31 && t === 'C') { ans(31, 1, link ? 'CONNECTED to ' + link : 'CHANNEL NOT CONNECTED'); return; }
    if (ch === 31 && /^C /.test(t)) { const call = t.slice(2).replace(/^[%!]/, ''); window.__lastConnect = t; ans(31, 0);
      setTimeout(() => { link = call; queue(31, { code: 3, data: '(31) CONNECTED to ' + call }); setTimeout(() => startGateway(call), 300); }, 900); return; }
    if (ch === 31 && /^DD?$/.test(t)) { ans(31, 0); const was = link; setTimeout(() => { if (gw) gw.close(); gw = null; link = null; queue(31, { code: 3, data: '(31) DISCONNECTED fm ' + (was || '?') }); }, 500); return; }
    if (ch === 31 && t === 'L') { ans(31, 1, '0 0 0 0 0 ' + (link ? 4 : 0)); return; }
    if (t === 'VERSION') { ans(ch, 1, 'PTC-IIIusb  Version 4.1'); return; }
    ans(ch, 0);
  }
  function rx(bytes) {
    if (!host) {
      const s = String.fromCharCode(...bytes); log.push('term: ' + JSON.stringify(s));
      if (s.includes('\x1bJHOST1')) { host = true; inb = []; return; }
      term += s; let k; while ((k = term.indexOf('\r')) >= 0) {
        const c = term.slice(0, k).replace(/[\x00-\x1f]/g, '').trim(); term = term.slice(k + 1); let a = '', m;
        if (/^PTCH?$/i.test(c)) a = 'PTChn: ' + ptch + '\r\n'; else if ((m = /^PTCH? (\d+)$/i.exec(c))) { if (!opts.deaf) ptch = +m[1]; a = 'PTChn: ' + ptch + '\r\n'; }
        else if (/^Quit$/i.test(c)) a = 'ERROR: Unknown command: ' + c + '\r\n'; else if (/^TERM$/i.test(c)) a = 'TERMinal: ' + tm + '\r\n'; else if ((m = /^TERM (\d)$/i.exec(c))) { tm = +m[1]; a = 'TERMinal: ' + tm + '\r\n'; }
        else if ((m = /^TRX TY (.*)$/i.exec(c))) { window.__trxTy = m[1]; a = '-----\r\nType: KENWOOD\r\nBaudrate: 38400 BD\r\n'; }
        push && push(enc(tm >= 4 ? '\x1e\x81' + c + '\r\n' + a + '\x04cmd: ' + (tm === 5 ? '5' : '') + '\x1e\x47\x1e\x87' : c + '\r\n' + a + 'cmd: '));
      }
      return;
    }
    for (const b of bytes) inb.push(b);
    while (inb.length >= 3) { const n = inb[2] + 1; if (inb.length < 3 + n) break; const f = inb.splice(0, 3 + n); frame(f[0], f[1], f.slice(3)); }
  }
  if (opts.radio) { trx = opts.radio; trx.push = b => { const t = String.fromCharCode(...b); queue(253, { code: 7, data: t }); }; }
  const port = {
    get ptch() { return ptch; }, get term() { return tm; }, getInfo: () => ({ usbVendorId: 0x0403 }), async open() { this.readable = new ReadableStream({ start(c) { push = b => { try { c.enqueue(b); } catch (e) { } }; } }); }, async close() { window.__ptcClosed = true; },
    readable: new ReadableStream({ start(c) { push = b => c.enqueue(b); } }),
    writable: new WritableStream({ write(chunk) { rx(chunk); } }),
    log, get host() { return host; }
  };
  return port;
};
