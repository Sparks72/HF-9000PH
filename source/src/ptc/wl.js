/* ==========================================================================
   Winlink engine, taken over unchanged from World Wide Packet (DJ0CU, MIT):
   compression (LZHUF as Winlink uses it), secure login, message building and
   reading, and the B2F forwarding session (after wl2k-go, MIT).
   ========================================================================== */
export const WL = (() => {
'use strict';
  const PCODE = Uint8Array.from([0,32,48,64,80,88,96,104,112,120,128,136,144,148,152,156,160,164,168,172,176,180,184,188,192,194,196,198,200,202,204,206,208,210,212,214,216,218,220,222,224,226,228,230,232,234,236,238,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255]);
  const PLEN = Uint8Array.from([3,4,4,4,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6,6,6,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8]);
  const DCODE = Uint8Array.from([0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,2,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,7,7,7,7,7,7,7,7,8,8,8,8,8,8,8,8,9,9,9,9,9,9,9,9,10,10,10,10,10,10,10,10,11,11,11,11,11,11,11,11,12,12,12,12,13,13,13,13,14,14,14,14,15,15,15,15,16,16,16,16,17,17,17,17,18,18,18,18,19,19,19,19,20,20,20,20,21,21,21,21,22,22,22,22,23,23,23,23,24,24,25,25,26,26,27,27,28,28,29,29,30,30,31,31,32,32,33,33,34,34,35,35,36,36,37,37,38,38,39,39,40,40,41,41,42,42,43,43,44,44,45,45,46,46,47,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63]);
  const DLEN = Uint8Array.from([3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,4,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,5,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,6,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,7,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8,8]);
  const CRCTAB = Uint16Array.from([0,4129,8258,12387,16516,20645,24774,28903,33032,37161,41290,45419,49548,53677,57806,61935,4657,528,12915,8786,21173,17044,29431,25302,37689,33560,45947,41818,54205,50076,62463,58334,9314,13379,1056,5121,25830,29895,17572,21637,42346,46411,34088,38153,58862,62927,50604,54669,13907,9842,5649,1584,30423,26358,22165,18100,46939,42874,38681,34616,63455,59390,55197,51132,18628,22757,26758,30887,2112,6241,10242,14371,51660,55789,59790,63919,35144,39273,43274,47403,23285,19156,31415,27286,6769,2640,14899,10770,56317,52188,64447,60318,39801,35672,47931,43802,27814,31879,19684,23749,11298,15363,3168,7233,60846,64911,52716,56781,44330,48395,36200,40265,32407,28342,24277,20212,15891,11826,7761,3696,65439,61374,57309,53244,48923,44858,40793,36728,37256,33193,45514,41451,53516,49453,61774,57711,4224,161,12482,8419,20484,16421,28742,24679,33721,37784,41979,46042,49981,54044,58239,62302,689,4752,8947,13010,16949,21012,25207,29270,46570,42443,38312,34185,62830,58703,54572,50445,13538,9411,5280,1153,29798,25671,21540,17413,42971,47098,34713,38840,59231,63358,50973,55100,9939,14066,1681,5808,26199,30326,17941,22068,55628,51565,63758,59695,39368,35305,47498,43435,22596,18533,30726,26663,6336,2273,14466,10403,52093,56156,60223,64286,35833,39896,43963,48026,19061,23124,27191,31254,2801,6864,10931,14994,64814,60687,56684,52557,48554,44427,40424,36297,31782,27655,23652,19525,15522,11395,7392,3265,61215,65342,53085,57212,44955,49082,36825,40952,28183,32310,20053,24180,11923,16050,3793,7920]);
  /* ---------- LZHUF (Okumura/Yoshizaki), ported from wl2k-go (MIT) ---------- */
  const N = 2048, F = 60, TH = 2, NIL = N, NC = 256 - TH + F, T = NC * 2 - 1, R = T - 1, MAXF = 0x8000;
  function Tree() {
    const z = { freq: new Uint32Array(T + 1), prnt: new Int32Array(T + NC), son: new Int32Array(T), dad: new Int32Array(N + 1),
      lson: new Int32Array(N + 1), rson: new Int32Array(N + 257), text: new Uint8Array(N + F - 1), ml: 0, mp: 0 };
    for (let i = 0; i < NC; i++) { z.freq[i] = 1; z.son[i] = i + T; z.prnt[i + T] = i; }
    for (let i = 0, j = NC; j <= R; i += 2, j++) { z.freq[j] = z.freq[i] + z.freq[i + 1]; z.son[j] = i; z.prnt[i] = j; z.prnt[i + 1] = j; }
    z.freq[T] = 0xffff; z.prnt[R] = 0;
    return z;
  }
  function initTree(z) { for (let i = N + 1; i <= N + 256; i++) z.rson[i] = NIL; for (let i = 0; i < N; i++) z.dad[i] = NIL; }
  function deleteNode(z, p) {
    const { dad, lson, rson } = z;
    if (dad[p] === NIL) return;
    let q;
    if (rson[p] === NIL) q = lson[p];
    else if (lson[p] === NIL) q = rson[p];
    else {
      q = lson[p];
      if (rson[q] !== NIL) {
        while (rson[q] !== NIL) q = rson[q];
        rson[dad[q]] = lson[q]; dad[lson[q]] = dad[q];
        lson[q] = lson[p]; dad[lson[p]] = q;
      }
      rson[q] = rson[p]; dad[rson[p]] = q;
    }
    dad[q] = dad[p];
    if (rson[dad[p]] === p) rson[dad[p]] = q; else lson[dad[p]] = q;
    dad[p] = NIL;
  }
  function insertNode(z, r) {
    const { dad, lson, rson, text } = z;
    let i, cmp = 1, p = N + 1 + text[r];
    rson[r] = lson[r] = NIL; z.ml = 0;
    for (;;) {
      if (cmp >= 0) { if (rson[p] !== NIL) p = rson[p]; else { rson[p] = r; dad[r] = p; return; } }
      else { if (lson[p] !== NIL) p = lson[p]; else { lson[p] = r; dad[r] = p; return; } }
      for (i = 1; i < F; i++) { cmp = text[r + i] - text[p + i]; if (cmp !== 0) break; }
      if (i > TH) {
        if (i > z.ml) { z.mp = ((r - p) & (N - 1)) - 1; z.ml = i; if (z.ml >= F) break; }
        if (i === z.ml) { const c = ((r - p) & (N - 1)) - 1; if (c < z.mp) z.mp = c; }
      }
    }
    dad[r] = dad[p]; lson[r] = lson[p]; rson[r] = rson[p];
    dad[lson[p]] = r; dad[rson[p]] = r;
    if (rson[dad[p]] === p) rson[dad[p]] = r; else lson[dad[p]] = r;
    dad[p] = NIL;
  }
  function reconst(z) {
    const { freq, son, prnt } = z;
    for (let i = 0, j = 0; i < T; i++) if (son[i] >= T) { freq[j] = (freq[i] + 1) >>> 1; son[j] = son[i]; j++; }
    for (let i = 0, j = NC; j < T; i += 2, j++) {
      freq[j] = freq[i] + freq[i + 1];
      const first = freq[j]; let k;
      for (k = j; first < freq[k - 1]; k--);
      const last = j - k;
      freq.copyWithin(k + 1, k, k + last); freq[k] = first;
      son.copyWithin(k + 1, k, k + last); son[k] = i;
    }
    for (let i = 0; i < T; i++) { const k = son[i]; if (k >= T) prnt[k] = i; else { prnt[k + 1] = i; prnt[k] = i; } }
  }
  function update(z, c) {
    const { freq, son, prnt } = z;
    if (freq[R] === MAXF) reconst(z);
    c = prnt[c + T];
    for (;;) {
      freq[c]++;
      if (freq[c] <= freq[c + 1] || freq.length <= c + 2) { if ((c = prnt[c]) === 0) break; continue; }
      let l = c + 1; const k = freq[c];
      while (k > freq[l + 1]) l++;
      freq[c] = freq[l]; freq[l] = k;
      const i = son[c]; prnt[i] = l; if (i < T) prnt[i + 1] = l;
      const j = son[l]; son[l] = i; prnt[j] = c; if (j < T) prnt[j + 1] = c;
      son[c] = j;
      if ((c = prnt[l]) === 0) break;
    }
  }
  function crcAug(bytes) {                 // CRC-16 as wl2k-go computes it (table, two zero bytes appended)
    let s = 0;
    const step = c => { s = (((s << 8) & 0xff00) ^ CRCTAB[(s >> 8) & 0xff] ^ c) & 0xffff; };
    for (let i = 0; i < bytes.length; i++) step(bytes[i]);
    step(0); step(0); return s;
  }
  function encode(data, b2 = true) {
    const z = Tree(); initTree(z);
    const out = []; let putbuf = 0, putlen = 0, len = 0, r = N - F, s = 0, lastML = 0, pre = false, size = 0;
    for (let i = 0; i < r; i++) z.text[i] = 32;
    const putCode = (l, c) => {
      putbuf = (putbuf | (c >>> putlen)) & 0xffff; putlen += l;
      if (putlen < 8) return;
      out.push((putbuf >>> 8) & 255); putlen -= 8;
      if (putlen >= 8) { out.push(putbuf & 255); putlen -= 8; putbuf = (c << (l - putlen)) & 0xffff; }
      else putbuf = (putbuf << 8) & 0xffff;
    };
    const encChar = c => {
      let i = 0, j = 0, k = z.prnt[c + T];
      for (;;) { i >>>= 1; j++; if (k & 1) i += 0x8000; if ((k = z.prnt[k]) === R) break; }
      putCode(j, i); update(z, c);
    };
    const encPos = c => { const i = c >>> 6; putCode(PLEN[i], PCODE[i] << 8); putCode(6, (c & 0x3f) << 10); };
    const enc = () => {
      if (len === 0) return;
      if (z.ml > len) z.ml = len;
      if (z.ml <= TH) { z.ml = 1; encChar(z.text[r]); }
      else { encChar(255 - TH + z.ml); encPos(z.mp); }
      lastML = z.ml;
    };
    const advance = c => {
      if (c !== null) { z.text[s] = c; if (s < F - 1) z.text[s + N] = c; len++; }
      insertNode(z, r); lastML--; if (lastML === 0) enc();
      deleteNode(z, s); s = (s + 1) & (N - 1); r = (r + 1) & (N - 1); len--;
    };
    let n = 0;
    while (!pre && n < data.length) { z.text[r + len] = data[n]; n++; size++; len++; insertNode(z, r - len); lastML = 1; pre = len === F; }
    while (n < data.length) { advance(data[n]); n++; size++; }
    while (len > 0) advance(null);
    enc();
    if (putlen) out.push((putbuf >>> 8) & 255);
    const hdr = [size & 255, (size >>> 8) & 255, (size >>> 16) & 255, (size >>> 24) & 255];
    const body = Uint8Array.from(hdr.concat(out));
    if (!b2) return body;
    const crc = crcAug(body), res = new Uint8Array(body.length + 2);
    res[0] = crc & 255; res[1] = crc >>> 8; res.set(body, 2); return res;
  }
  function decode(buf, b2 = true) {
    let p = 0;
    if (b2) { const crc = buf[0] | (buf[1] << 8); p = 2; if (crcAug(buf.subarray(2)) !== crc) throw new Error('compressed data damaged (CRC)'); }
    const size = (buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16) | (buf[p + 3] << 24)) >>> 0; p += 4;
    if (size > 50e6) throw new Error('compressed data damaged (size)');
    const z = Tree(); const out = new Uint8Array(size);
    for (let i = 0; i < N - F; i++) z.text[i] = 32;
    let r = N - F, pos = 0, bits = 0, nbits = 0;
    const getBits = k => { while (nbits < k) { bits = ((bits << 8) | (p < buf.length ? buf[p++] : 0)) & 0xffffff; nbits += 8; } nbits -= k; return (bits >>> nbits) & ((1 << k) - 1); };
    const decChar = () => { let c = z.son[R]; while (c < T) { c += getBits(1); c = z.son[c]; } c -= T; update(z, c); return c; };
    const decPos = () => { let i = getBits(8); const c = DCODE[i] << 6; let j = DLEN[i]; for (j -= 2; j > 0; j--) i = (i << 1) + getBits(1); return c | (i & 0x3f); };
    while (pos < size) {
      const c = decChar();
      if (c < 256) { out[pos++] = c; z.text[r] = c; r = (r + 1) & (N - 1); continue; }
      const i = (r - decPos() - 1) & (N - 1), j = c - 255 + TH;
      for (let k = 0; k < j && pos < size; k++) { const b = z.text[(i + k) & (N - 1)]; out[pos++] = b; z.text[r] = b; r = (r + 1) & (N - 1); }
    }
    return out;
  }

  /* ---------- MD5 (for the secure login and message ids) ---------- */
  function md5(bytes) {
    const K = new Int32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    const n = bytes.length, total = ((n + 8) >>> 6) + 1, M = new Int32Array(total * 16);
    for (let i = 0; i < n; i++) M[i >> 2] |= bytes[i] << ((i % 4) * 8);
    M[n >> 2] |= 0x80 << ((n % 4) * 8); M[total * 16 - 2] = n * 8; M[total * 16 - 1] = Math.floor(n / 536870912);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (let o = 0; o < M.length; o += 16) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let f, g; const r = i >> 4;
        if (r === 0) { f = (B & C) | (~B & D); g = i; } else if (r === 1) { f = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (r === 2) { f = B ^ C ^ D; g = (3 * i + 5) % 16; } else { f = C ^ (B | ~D); g = (7 * i) % 16; }
        const tmp = D; D = C; C = B;
        const x = (A + f + K[i] + M[o + g]) | 0, sh = S[r * 4 + (i % 4)];
        B = (B + ((x << sh) | (x >>> (32 - sh)))) | 0; A = tmp;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16);
    [a0, b0, c0, d0].forEach((v, k) => { for (let i = 0; i < 4; i++) out[k * 4 + i] = (v >>> (8 * i)) & 255; });
    return out;
  }
  const utf8 = s => new TextEncoder().encode(s);
  const SALT = [77, 197, 101, 206, 190, 249, 93, 200, 51, 243, 93, 237, 71, 94, 239, 138, 68, 108, 70, 185, 225, 137, 217, 16, 51, 122, 193, 48, 194, 195,
    198, 175, 172, 169, 70, 84, 61, 62, 104, 186, 114, 52, 61, 168, 66, 129, 192, 208, 187, 249, 232, 193, 41, 113, 41, 45, 240, 16, 29, 228, 208, 228, 61, 20];
  function secureResponse(challenge, password) {
    const a = utf8(challenge + password), buf = new Uint8Array(a.length + SALT.length); buf.set(a); buf.set(SALT, a.length);
    const s = md5(buf);
    const pr = ((s[3] & 0x3f) << 24) | (s[2] << 16) | (s[1] << 8) | s[0];
    const str = String(pr).padStart(8, '0'); return str.slice(-8);
  }
  function makeMid(call) {
    const r = new Uint8Array(16); globalThis.crypto.getRandomValues(r);
    const s = md5(Uint8Array.from([...utf8(call + '-' + Date.now() + '-'), ...r]));
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, v = 0, out = '';
    for (const b of s) { v = (v << 8) | b; bits += 8; while (bits >= 5 && out.length < 12) { out += A[(v >>> (bits - 5)) & 31]; bits -= 5; } }
    return out;
  }

  /* ---------- Winlink message format ---------- */
  const latin1 = s => Uint8Array.from(s, c => { const k = c.charCodeAt(0); return k < 256 ? k : 63; });
  const fromLatin1 = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
  function qEncode(s) {                    // RFC 2047 word for non-ASCII subjects and file names
    if (/^[\x20-\x7e]*$/.test(s)) return s;
    const l1 = /^[\x00-\xff]*$/.test(s);
    let o = l1 ? '=?ISO-8859-1?q?' : '=?utf-8?q?'; for (const b of (l1 ? latin1(s) : utf8(s))) { const ch = String.fromCharCode(b); o += /[A-Za-z0-9!*+\-\/]/.test(ch) ? ch : b === 32 ? '_' : '=' + b.toString(16).toUpperCase().padStart(2, '0'); }
    return o + '?=';
  }
  function qDecode(s) {
    return s.replace(/=\?([^?]+)\?([qQbB])\?([^?]*)\?=/g, (m, cs, enc, txt) => {
      let bytes;
      if (/q/i.test(enc)) { const a = []; txt = txt.replace(/_/g, ' '); for (let i = 0; i < txt.length; i++) { if (txt[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(txt.substr(i + 1, 2))) { a.push(parseInt(txt.substr(i + 1, 2), 16)); i += 2; } else a.push(txt.charCodeAt(i) & 255); } bytes = Uint8Array.from(a); }
      else { const b = atob(txt); bytes = Uint8Array.from(b, c => c.charCodeAt(0)); }
      try { return new TextDecoder(/utf-?8/i.test(cs) ? 'utf-8' : 'latin1').decode(bytes); } catch (e) { return m; }
    });
  }
  const addr = a => { a = a.trim(); if (/^[A-Z]+:/i.test(a)) return a; const p = a.split('@');
    if (p.length === 1) return a.toUpperCase(); if (/^winlink\.org$/i.test(p[1])) return p[0].toUpperCase(); return 'SMTP:' + a; };
  const wdate = d => d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + String(d.getUTCDate()).padStart(2, '0') + ' ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  // m: { mid, from, to:[...], cc:[...], subject, body, date:Date, files:[{name, data:Uint8Array}] }
  function buildMessage(m) {
    const body = latin1(m.body.replace(/\r?\n/g, '\r\n'));
    const h = [['Body', String(body.length)], ['Content-Transfer-Encoding', '8bit'], ['Content-Type', 'text/plain; charset=ISO-8859-1'], ['Date', wdate(m.date || new Date())]];
    for (const f of m.files || []) h.push(['File', f.data.length + ' ' + qEncode(f.name)]);
    h.push(['From', addr(m.from)], ['Mbo', m.mbo || m.from.toUpperCase()], ['Subject', qEncode(m.subject || 'No subject')]);
    for (const t of m.to) h.push(['To', addr(t)]);
    for (const t of m.cc || []) h.push(['Cc', addr(t)]);
    h.push(['Type', 'Private']);
    h.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);      // stable sort keeps the order of repeated keys
    let head = 'Mid: ' + m.mid + '\r\n'; for (const [k, v] of h) head += k + ': ' + v + '\r\n'; head += '\r\n';
    const parts = [latin1(head), body];
    if ((m.files || []).length) parts.push(latin1('\r\n'));
    for (const f of m.files || []) { parts.push(f.data); parts.push(latin1('\r\n')); }
    const total = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(total); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function parseMessage(b) {
    let i = 0; const head = {}, order = [];
    for (;;) {
      let e = i; while (e < b.length && b[e] !== 10) e++;
      let line = fromLatin1(b.subarray(i, e)).replace(/\r$/, ''); i = e + 1;
      if (line === '' || e >= b.length) break;
      const k = line.indexOf(':'); if (k < 0) continue;
      const key = line.slice(0, k).trim().toLowerCase(), v = line.slice(k + 1).trim();
      (head[key] = head[key] || []).push(v); order.push(key);
    }
    const g = k => (head[k] || [])[0] || '';
    const bodyLen = parseInt(g('body')) || 0;
    const bodyB = b.subarray(i, i + bodyLen); i += bodyLen;
    const cs = (/charset=([^;\s]+)/i.exec(g('content-type')) || [])[1] || 'ISO-8859-1';
    let body; try { body = new TextDecoder(/utf-?8/i.test(cs) ? 'utf-8' : 'latin1').decode(bodyB); } catch (e) { body = fromLatin1(bodyB); }
    const files = [];
    if ((head.file || []).length) { if (b[i] === 13 && b[i + 1] === 10) i += 2;
      for (const f of head.file) { const sp = f.indexOf(' '), n = parseInt(f.slice(0, sp)), name = qDecode(f.slice(sp + 1)); files.push({ name, data: b.slice(i, i + n) }); i += n; if (b[i] === 13 && b[i + 1] === 10) i += 2; } }
    const unaddr = a => a.replace(/^SMTP:/i, '');
    return { mid: g('mid'), from: unaddr(g('from')), to: (head.to || []).map(unaddr), cc: (head.cc || []).map(unaddr), subject: qDecode(g('subject')), date: g('date'),
      type: g('type'), mbo: g('mbo'), body: body.replace(/\r\n/g, '\n'), files };
  }
  return { encode, decode, md5, crcAug, secureResponse, makeMid, buildMessage, parseMessage, qEncode, qDecode, latin1, fromLatin1 };
})();
/* ---------- B2F session (Winlink forwarding protocol), after wl2k-go (MIT) ---------- */
export class B2F {
  // o: { master, mycall, target, locator, password, outbound(): [{mid, subject, data}], hasMid(mid), received(bytes, mid, title),
  //      sent(mid, rejected), write(str), log(text, cls), progress(text, frac), version }
  constructor(o) { this.o = o; this.buf = []; this.wake = null; this.closed = false; this.remoteNoMsgs = false; this.stats = { sent: 0, received: 0 }; }
  feed(s) { for (let i = 0; i < s.length; i++) this.buf.push(s.charCodeAt(i) & 255); if (this.wake) { const w = this.wake; this.wake = null; w(); } }
  close() { this.closed = true; if (this.wake) { const w = this.wake; this.wake = null; w(); } }
  async need(n, ms = 240000) {
    const end = Date.now() + ms;
    while (this.buf.length < n) {
      if (this.closed) throw new Error('link closed');
      if (Date.now() > end) throw new Error('no answer for ' + Math.round(ms / 60000) + ' minutes');
      await new Promise(r => { const t = setTimeout(r, Math.min(1000, end - Date.now())); this.wake = () => { clearTimeout(t); r(); }; });
    }
  }
  async byte() { await this.need(1); return this.buf.shift(); }
  async peek() { await this.need(1); return this.buf[0]; }
  async line() {
    for (;;) {
      const i = this.buf.findIndex(b => b === 13 || b === 10);
      if (i >= 0) {
        const bytes = this.buf.splice(0, i + 1); bytes.pop();
        if (bytes.length === 0 && i === 0) continue;               // empty line from CR LF pairs
        const l = String.fromCharCode(...bytes);
        if (/^\*\*\*/.test(l)) { this.o.log(l, 'err'); if (/fail|error|denied|not allowed|disconnect|invalid/i.test(l)) throw new Error(l.replace(/^\*+\s*/, '')); continue; }
        return l;
      }
      await this.need(this.buf.length + 1);
    }
  }
  send(s) { this.o.write(s); }
  sid() { return '[' + (this.o.name || 'WWP') + '-' + (this.o.version || '3.1') + '-B2FHM$]'; }
  async run() {
    const o = this.o;
    if (o.master) {
      this.send(';FW: ' + o.mycall + '\r' + this.sid() + '\r; ' + o.target + ' DE ' + o.mycall + ' (' + (o.locator || '') + ')>\r');
      await this.readHandshake(true);
    } else {
      const hs = await this.readHandshake(false);
      let t = ';FW: ' + o.mycall + '\r' + this.sid() + '\r';
      if (hs.challenge && o.password) { t += ';PR: ' + WL.secureResponse(hs.challenge, o.password) + '\r'; o.log('Secure login answered', 'sys'); }
      else if (hs.challenge) o.log('No Winlink password set – connecting without a secure login. That is right only for your very first connection.', 'err');
      t += '; ' + o.target + ' DE ' + o.mycall + ' (' + (o.locator || '') + ')\r';
      this.send(t);
    }
    let quitSent = false, quitRecv = false;
    for (let mine = !o.master; !quitSent && !quitRecv; mine = !mine) {
      if (mine) quitSent = await this.outbound(); else quitRecv = await this.inbound();
    }
    return this.stats;
  }
  async readHandshake(master) {
    const hs = { sid: '', challenge: '' };
    for (;;) {
      if (master && (await this.peek()) === 70) return hs;       // 'F': the client's first protocol line
      const l = await this.line();
      if (/^\[.*\]$/.test(l)) {
        hs.sid = (/\[.*-(.*)\]/.exec(l) || [])[1] || '';
        if (!/B2/i.test(hs.sid)) throw new Error('the other station does not offer B2F (' + l + ')');
        this.o.log('Remote: ' + l, 'sys');
      } else if (/^;PQ/i.test(l)) hs.challenge = l.slice(5).trim();
      else if (!master && /\>\s*$/.test(l)) { if (!hs.sid) throw new Error('no Winlink answer from ' + this.o.target); return hs; }
      else if (/^;/.test(l)) { }
      else if (l.trim()) this.o.log(l, 'rx');
    }
  }
  async outbound() {
    const o = this.o, list = (await o.outbound()).slice(0, 5);
    if (!list.length) { const q = this.remoteNoMsgs; this.send(q ? 'FQ\r' : 'FF\r'); o.log(q ? 'Nothing more to send – closing the session' : 'Nothing to send', 'sys'); return q; }
    let sum = 0;
    const props = list.map(m => {
      const z = WL.encode(m.data);
      const line = 'FC EM ' + m.mid + ' ' + m.data.length + ' ' + z.length + ' 0';
      for (const ch of line + '\r') sum += ch.charCodeAt(0);
      this.send(line + '\r');
      return { mid: m.mid, title: m.subject || 'No title', z, answer: '' };
    });
    this.send('F> ' + ((-sum) & 255).toString(16).toUpperCase().padStart(2, '0') + '\r');
    let ans;
    for (;;) { const l = await this.line(); if (/^FS /.test(l)) { ans = l.slice(3); break; } if (/^;/.test(l) || !l.trim()) continue; throw new Error('unexpected answer: ' + l); }
    let k = 0;
    for (const p of props) {
      const c = ans[k++];
      if (c === undefined) throw new Error('answer for fewer proposals than sent');
      if ('Yy+'.includes(c)) p.answer = '+';
      else if ('NnRr-'.includes(c)) p.answer = '-';
      else if ('LlHh='.includes(c)) p.answer = '=';
      else if ('Aa!'.includes(c)) { const m = /^\d+/.exec(ans.slice(k)); p.answer = '+'; p.offset = m ? +m[0] : 0; k += m ? m[0].length : 0; if (p.offset > 999999) p.offset = 0; }
      else throw new Error('bad proposal answer ' + ans);
    }
    for (const p of props) {
      if (p.answer === '-') { o.log('Already delivered: ' + p.title, 'sys'); o.sent(p.mid, true); continue; }
      if (p.answer === '=') { o.log('Deferred by the other side: ' + p.title, 'sys'); continue; }
      await this.writeCompressed(p); o.sent(p.mid, false); this.stats.sent++;
    }
    return false;
  }
  async writeCompressed(p) {
    const title = WL.qEncode(p.title).slice(0, 80), off = String(p.offset || 0);
    let s = '\x01' + String.fromCharCode(title.length + off.length + 2) + title + '\x00' + off + '\x00';
    const data = p.z.subarray(p.offset || 0); let sum = 0;
    for (let i = 0; i < data.length; i += 125) {
      const blk = data.subarray(i, i + 125);
      s += '\x02' + String.fromCharCode(blk.length);
      for (const b of blk) { s += String.fromCharCode(b); sum += b; }
    }
    s += '\x04' + String.fromCharCode((-sum) & 255);
    this.o.log('Sending ' + p.title + ' (' + p.z.length + ' bytes compressed' + (p.offset ? ', from byte ' + p.offset : '') + ')', 'sys');
    this.o.write(s, p.z.length, p.title);
  }
  async inbound() {
    const o = this.o; let sum = 0; const props = [];
    for (;;) {
      const l = await this.line();
      if (!l.trim() || l[0] === ';') continue;
      if (l[0] !== 'F' || l.length < 2) throw new Error('unexpected protocol line: ' + l);
      const c = l[1];
      if ('ABCD'.includes(c)) {
        for (const ch of l + '\r') sum += ch.charCodeAt(0);
        const f = l.slice(3).split(' ');
        props.push({ code: c, mid: f[1], size: +f[2], csize: +f[3], answer: '' });
      } else if (c === 'F') { this.remoteNoMsgs = true; return false; }
      else if (c === 'Q') { o.log('The other side closed the session', 'sys'); return true; }
      else if (c === '>') {
        const their = parseInt(l.slice(3), 16);
        if (their !== ((-sum) & 255)) throw new Error('proposal checksum error');
        if (!props.length) { this.remoteNoMsgs = true; return false; }
        this.remoteNoMsgs = false;
        const seen = new Set();
        for (const p of props) { p.answer = p.code !== 'C' || seen.has(p.mid) ? '=' : (await o.hasMid(p.mid)) ? '-' : '+'; seen.add(p.mid); }
        this.send('FS ' + props.map(p => p.answer).join('') + '\r');
        o.log(props.length + ' message(s) offered, ' + props.filter(p => p.answer === '+').length + ' accepted', 'sys');
        break;
      } else throw new Error('unknown protocol command ' + l);
    }
    for (const p of props) if (p.answer === '+') {
      const r = await this.readCompressed(p);
      const data = WL.decode(r.z);
      o.received(data, p.mid, r.title); this.stats.received++;
    }
    return false;
  }
  async readCompressed(p) {
    let c = await this.byte();
    if (c === 42) { const l = await this.line(); throw new Error('error from the other side: *' + l); }
    if (c !== 1) throw new Error('unexpected byte ' + c + ' at message start');
    const hlen = await this.byte();
    const strz = async () => { const a = []; for (;;) { const b = await this.byte(); if (b === 0) break; a.push(b); } return String.fromCharCode(...a); };
    const title = WL.qDecode(await strz()), off = await strz();
    if (title.length && hlen === 0) { }
    const chunks = []; let got = 0, sum = 0;
    this.o.log('Receiving ' + title + ' (' + p.csize + ' bytes compressed)', 'sys');
    for (;;) {
      c = await this.byte();
      if (c === 2) {
        let n = await this.byte(); if (n === 0) n = 256;
        await this.need(n);
        const blk = Uint8Array.from(this.buf.splice(0, n));
        for (const b of blk) sum += b; chunks.push(blk); got += n;
        this.o.progress('Receiving ' + title, p.csize ? got / p.csize : 1);
      } else if (c === 4) {
        sum += await this.byte();
        if ((sum & 255) !== 0) throw new Error('checksum error in ' + title);
        if (got !== p.csize) throw new Error('length error in ' + title);
        const z = new Uint8Array(got); let o = 0; for (const k of chunks) { z.set(k, o); o += k.length; }
        this.o.progress('', 1);
        return { title, z, offset: +off || 0 };
      } else throw new Error('unexpected byte ' + c + ' in message data');
    }
  }
}
