/* Simulated radios behind a fake navigator.serial – injected into the page for testing only.
   Each simulator answers in its own documented protocol, fragments its replies at random,
   sometimes sends several replies in one chunk, and can turn its own dial (window.SIM.dial). */
(() => {
  const sims = {};
  const pad = (n, w) => String(Math.round(n)).padStart(w, '0');
  const bcd = (n, bytes) => { const o = []; for (let i = 0; i < bytes; i++) { const v = n % 100; o.push(((v / 10 | 0) << 4) | (v % 10)); n = Math.floor(n / 100); } return o; };
  const unbcd = b => { let n = 0; for (let i = b.length - 1; i >= 0; i--) n = n * 100 + (b[i] >> 4) * 10 + (b[i] & 15); return n; };
  class Sim {
    constructor(kind) { this.kind = kind; this.freq = 7074000; this.freqB = 7076000; this.mode = 'USB-D'; this.tx = false; this.signals = null; this.silent = false; this.log = []; this.echo = true; this.civ = 0x94; }
    reply(bytes) {
      if (this.silent) return; const b = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes);
      // random fragmentation
      let i = 0, t = Math.max(performance.now(), this.nextT || 0); while (i < b.length) { const n = Math.max(1, Math.min(b.length - i, (Math.random() * 7 | 0) + 1)); const part = b.slice(i, i + n); t += 1 + Math.random() * 4; setTimeout(() => this.push(part), t - performance.now()); i += n; } this.nextT = t;   // fragments stay in order, as on a real link
    }
    handle(bytes) {
      this.log.push(Array.from(bytes));
      if (this.kind === 'civ') return this.civHandle(bytes);
      const s = new TextDecoder().decode(bytes); this.acc = (this.acc || '') + s;
      let k; while ((k = this.acc.indexOf(';')) >= 0) { const c = this.acc.slice(0, k + 1); this.acc = this.acc.slice(k + 1); this.kind === 'kw' ? this.kw(c) : this.kind === 'k3' ? this.k3(c) : this.yaesu(c); }
    }
    kw(c) {
      const M = { LSB: '1', USB: '2', CW: '3', AM: '5', 'USB-D': '6', 'CW-R': '7', 'LSB-D': '9' }, MI = Object.fromEntries(Object.entries(M).map(([a, b]) => [b, a]));
      if (c === 'FA;') this.reply('FA' + pad(this.freq, 11) + ';');
      else if (c === 'FB;') this.reply('FB' + pad(this.freqB, 11) + ';');
      else if (c.startsWith('FA')) this.freq = +c.slice(2, -1);
      else if (c.startsWith('FB')) this.freqB = +c.slice(2, -1);
      else if (c === 'IF;') this.reply('IF' + pad(this.rxB ? this.freqB : this.freq, 11) + '     ' + '+0000' + (this.rit ? '1' : '0') + '0' + '0' + '00' + (this.tx ? '1' : '0') + (M[this.mode] || '2') + (this.rxB ? '1' : '0') + '0' + (!!this.txB !== !!this.rxB ? '1' : '0') + '0' + '00' + ' ;');
      else if (c === 'MD;') this.reply('MD' + (M[this.mode] || '2') + ';');
      else if (c.startsWith('MD')) this.mode = MI[c[2]] || this.mode;
      else if (c === 'TX;') this.tx = true; else if (c === 'RX;') this.tx = false;
      else if (c === 'KD1;' && !this.oldFw) { if (this.mode === 'CW') { this.tx = true; this.key = true; } } else if (c === 'KD0;' && !this.oldFw) this.key = false; else if (c === 'KD;' && !this.oldFw) this.reply('KD' + (this.key ? 1 : 0) + ';');
      else if (c === 'TQ;') this.reply('TQ' + (this.tx ? 1 : 0) + ';');
      else if (c === 'SM;') this.reply('SM' + pad(60 + Math.random() * 20, 3) + ';');
      else if (c === 'PC;') this.reply(this.tx ? 'PC48;' : 'PC0;');
      else if (c === 'SW;') this.reply(this.tx ? (this.badSwr ? 'SW700;' : 'SW135;') : 'SW;');
      else if (c === 'SS;' && !this.noSsb) this.reply('SS' + (this.ss ?? 2) + ';'); else if (/^SS\d;$/.test(c)) this.ss = +c[2];
      else if (/^Q9[01];$/.test(c)) this.iq = c[2] === '1';
      else if (c === 'ID;') this.reply('ID020;'); else if (c === 'VN;') this.reply('VN1_04_014QMX;');
      else if (c === 'AG;') this.reply('AG0400;'); else if (c === 'RG;') this.reply('RG63;'); else if (c === 'KS;') this.reply('KS' + (this.ks ?? '20') + ';'); else if (/^KS\d+;$/.test(c)) this.ks = c.slice(2, -1);
      else if (/^SP[01];$/.test(c)) { this.rxB = false; this.txB = c[2] === '1'; }   // QMX split: receive A, transmit B
      else if (/^F[RT][01];$/.test(c)) { if (c[1] === 'R') this.rxB = this.txB = c[2] === '1'; else this.txB = c[2] === '1'; }
      else if (/^RT[01];$/.test(c)) this.rit = c[2] === '1';
      else if (/^(QB|QC|AG0|RG|KS|RT|RC|RU|RD|FR|FT|KY)/.test(c)) { }
      else this.reply('?;');
    }
    k3(c) {
      const M = { LSB: '1', USB: '2', CW: '3', FM: '4', AM: '5', 'USB-D': '6', 'CW-R': '7', 'LSB-D': '9' }, MI = Object.fromEntries(Object.entries(M).map(([a, b]) => [b, a]));
      if (c === 'FA;') this.reply('FA' + pad(this.freq, 11) + ';'); else if (c === 'FB;') this.reply('FB' + pad(this.freqB, 11) + ';');
      else if (/^FA\d{11};$/.test(c)) this.freq = +c.slice(2, -1); else if (/^FB\d{11};$/.test(c)) this.freqB = +c.slice(2, -1);
      else if (c === 'IF;') this.reply('IF' + pad(this.freq, 11) + '     ' + (this.ro || '+0000') + (this.rit ? '1' : '0') + '0' + ' ' + '00' + (this.tx ? '1' : '0') + M[this.mode] + '0' + '0' + (this.split ? '1' : '0') + '0' + '0' + '1' + ' ;');
      else if (/^MD\d;$/.test(c)) { this.mode = MI[c[2]] || this.mode; if (c[2] === '6' || c[2] === '9') this.dt = this.dtLast ?? 1; } else if (/^DT\d;$/.test(c)) { if (/-D$/.test(this.mode)) this.dt = this.dtLast = +c[2]; }
      else if (c === 'FT1;') this.split = true; else if (/^FR\d;$/.test(c)) this.split = false;
      else if (c === 'TX;') this.tx = true; else if (c === 'RX;') this.tx = false; else if (c === 'SM;') this.reply('SM0006;'); else if (c === 'ID;') this.reply('ID017;');
      else if (c === 'AG;') this.reply('AG128;'); else if (c === 'RG;') this.reply('RG250;'); else if (c === 'PC;') this.reply('PC050;'); else if (c === 'KS;') this.reply('KS020;');
      else if (/^RT[01];$/.test(c)) this.rit = c[2] === '1'; else if (/^RO[+-]\d{4};$/.test(c)) this.ro = c.slice(2, 7);
      else if (/^(AG|RG|PC|KS|NB|PA|RA|LK|XT|KY)/.test(c)) { this.setLog = (this.setLog || '') + c; } else { this.bad = (this.bad || '') + c; this.reply('?;'); }
    }
    yaesu(c) {
      const M = { LSB: '1', USB: '2', CW: '3', FM: '4', AM: '5', RTTY: '6', 'CW-R': '7', 'LSB-D': '8', 'USB-D': 'C' }, MI = Object.fromEntries(Object.entries(M).map(([a, b]) => [b, a]));
      if (c === 'FA;') this.reply('FA' + pad(this.freq, 9) + ';');
      else if (c === 'FB;') this.reply('FB' + pad(this.freqB, 9) + ';');
      else if (/^FA\d/.test(c)) this.freq = +c.slice(2, -1); else if (/^FB\d/.test(c)) this.freqB = +c.slice(2, -1);
      else if (c === 'IF;') this.reply('IF001' + pad(this.freq, 9) + '+0000' + '00' + (M[this.mode] || '2') + '0' + '0' + '00' + '0;');
      else if (c.startsWith('MD0') && c.length === 5) this.mode = MI[c[3]] || this.mode;
      else if (c === 'TX;') this.reply('TX' + (this.tx ? 1 : 0) + ';');
      else if (c === 'TX1;') this.tx = true; else if (c === 'TX0;') this.tx = false;
      else if (c === 'SM0;') this.reply('SM0' + pad(90 + Math.random() * 40, 3) + ';');
      else if (/^RM\d;$/.test(c)) this.reply('RM' + c[2] + pad(this.tx ? 120 : 0, 3) + '000;');
      else if (c === 'ID;') this.reply('ID0800;');
      else if (c === 'AG0;') this.reply('AG0128;'); else if (c === 'PC;') this.reply('PC050;');
      else if (/^(RG0|SQ0|KS|GT0|RA0|PA0|NB0|NR0);$/.test(c)) this.reply(c.slice(0, -1) + (c.length === 4 ? '000' : '0') + ';');
      else if (/^(AG|RG|SQ|PC|MG|KS|KP|GT|RA|PA|NB|NR|BC|VS|SV|AB|BA|ST|LK|IS|BP|KM|KY|AC|ML|BI|VX|KR)/.test(c)) { }
      else this.reply('?;');
    }
    civHandle(bytes) {
      this.cacc = (this.cacc || []).concat(Array.from(bytes));
      for (;;) {
        const s = this.cacc.indexOf(0xFE), e = this.cacc.indexOf(0xFD, s); if (s < 0 || e < 0) break;
        const fr = this.cacc.slice(s, e + 1); this.cacc = this.cacc.slice(e + 1);
        if (this.echo) this.reply(fr);                                  // USB echo back
        const to = fr[2], from = fr[3], cmd = fr[4], d = fr.slice(5, -1); if (to !== this.civ) continue;
        const R = data => this.reply([0xFE, 0xFE, from, this.civ, ...data, 0xFD]), OK = () => R([0xFB]);
        const MO = { LSB: 0, USB: 1, AM: 2, CW: 3, RTTY: 4, FM: 5, 'CW-R': 7 };
        const base = this.mode.replace('-D', ''), data = this.mode.endsWith('-D');
        if (cmd === 0x03) R([0x03, ...bcd(this.freq, 5)]);
        else if (cmd === 0x04) R([0x04, MO[base] ?? 1, 1]);
        else if (cmd === 0x05) { this.freq = unbcd(d.slice(0, 5)); OK(); }
        else if (cmd === 0x06) { const m = Object.keys(MO).find(k => MO[k] === d[0]); this.mode = m + (data && (m === 'USB' || m === 'LSB') ? '-D' : ''); OK(); }
        else if (cmd === 0x1A && d[0] === 0x06) { if (d.length > 1) { if (d[1] && !this.mode.endsWith('-D')) this.mode += '-D'; if (!d[1]) this.mode = this.mode.replace('-D', ''); OK(); } else R([0x1A, 0x06, data ? 1 : 0, data ? 1 : 0]); }
        else if (cmd === 0x1C && d[0] === 0x00) { if (d.length > 1) { this.tx = d[1] === 1; OK(); } else R([0x1C, 0x00, this.tx ? 1 : 0]); }
        else if (cmd === 0x15) { const v = { 0x02: 120, 0x11: this.tx ? 143 : 0, 0x12: this.tx ? 48 : 0, 0x13: 20, 0x14: 0, 0x15: 0x0241 && 200, 0x16: this.tx ? 97 : 10 }[d[0]] ?? 0; R([0x15, d[0], ...bcd(v, 2).reverse()]); }
        else if (cmd === 0x14) { if (d.length > 1) OK(); else R([0x14, d[0], 0x01, 0x28]); }
        else if (cmd === 0x16) { if (d.length > 1) OK(); else R([0x16, d[0], 0x00]); }
        else if (cmd === 0x19) R([0x19, 0x00, this.civ]);
        else if ([0x07, 0x0F, 0x11, 0x21, 0x17].includes(cmd)) { if (cmd === 0x11 && !d.length) R([0x11, 0x00]); else if (cmd === 0x0F && !d.length) R([0x0F, 0x00]); else if (cmd === 0x21 && d.length === 1) R([0x21, d[0], 0x00, 0x00, 0x00]); else OK(); }
        else R([0xFA]);
      }
    }
    /** Turn the radio's own dial: Icom sends a transceive frame, the others are found by polling. */
    dial(hz) { this.freq = hz; if (this.kind === 'civ') this.reply([0xFE, 0xFE, 0x00, this.civ, 0x00, ...bcd(hz, 5), 0xFD]); }
  }
  let current = null;
  const makePort = kind => {
    const sim = new Sim(kind); let ctrl;
    const port = {
      sim, opened: null, signals: [], getInfo: () => ({ usbVendorId: 0x1234, usbProductId: 0x5678 }),
      readable: null, writable: null,
      async open(o) { this.opened = o; this.readable = new ReadableStream({ start(c) { ctrl = c; } }); sim.push = b => { try { ctrl.enqueue(b); } catch (e) { } };
        this.writable = new WritableStream({ write(chunk) { sim.handle(chunk); } }); },
      async setSignals(s) { this.signals.push(s); },
      async close() { try { ctrl.close(); } catch (e) { } this.readable = null; this.writable = null; },
    };
    return port;
  };
  window.SIM = { newSim: k => new Sim(k), kind: 'kw', port: null, use(kind) { this.kind = kind; this.port = null; } };
  const listeners = {};
  const fake = {
    async requestPort() { window.__req = (window.__req || 0) + 1; const p = makePort(window.SIM.kind); window.SIM.port = p; window.SIM.sim = p.sim; return p; },
    async getPorts() { return window.SIM.port ? [window.SIM.port] : []; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    _fire(t, port) { for (const f of listeners[t] || []) f({ target: port, port }); },
  };
  Object.defineProperty(navigator, 'serial', { value: fake, configurable: true });
})();
