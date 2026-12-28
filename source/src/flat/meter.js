/* The cream-faced meter of V2.4: its scales and needle, driven by the HF-9000PH's own readings. */
import { MeterManager, METER_FNS, sPos, swrPos } from '../ui/meter.js';

const SWEEP = 1.48;   // radians, left to right
export class FlatMeter extends MeterManager {
  /* ---------- HI-RES display ----------
     In I/Q mode the strength is measured here, from the radio's raw band signal in the passband that is heard, many times a second and in tenths of a
     dB. How many dB that is on the S scale is learnt from the radio's own S-meter while listening. Without I/Q it is the radio's own reading. */
  measured() {
    const A = this.app, S = A.spectrum, p = A.audio.iqParams, st = A.radio.state; if (S.source !== 'iq' || !S.iq || !S.raw || !p || S.frozen) return null;
    const now = performance.now(), key = A.radio.freq + st.mode; if (key !== this.mKey) { this.mKey = key; this.mSince = now; }
    if (S.raw !== this.mRaw) { this.mRaw = S.raw; const L = S.raw.length, hz = S.fs / L, a = Math.max(0, Math.round(L / 2 + (p.offset + p.shift + p.lo) / hz)), z = Math.min(L - 1, Math.round(L / 2 + (p.offset + p.shift + p.hi) / hz)); if (z - a < 3) return null; let s = 0; for (let i = a; i <= z; i++) s += 10 ** (S.raw[i] / 10); this.mDb = 10 * Math.log10(s + 1e-30); }
    const id = A.radio.profileId, cal = this.cal || (this.cal = { d: [], v: (A.settings.get('sCal') || {})[id], t: 0, saved: now });
    if (st.sDb != null && now - this.mSince > 2000 && now - cal.t > 250) { cal.t = now; cal.d.push(st.sDb - this.mDb); if (cal.d.length > 80) cal.d.shift(); if (cal.d.length >= 8) { const q = cal.d.slice().sort((a, b) => a - b)[cal.d.length >> 1]; cal.v = cal.v == null ? q : cal.v + (q - cal.v) * .05; if (now - cal.saved > 30000) { cal.saved = now; A.settings.set('sCal', { ...(A.settings.get('sCal') || {}), [id]: Math.round(cal.v * 10) / 10 }); } } }
    return cal.v == null ? null : this.mDb + cal.v;
  }
  update(dt) {
    const s = this.ctx.settings, A = this.app; if (s.get('meterStyle') !== 'digital' || this.fnNow() !== 'S' || !this.ctx.powered() || !A) return super.update(dt);
    const r = this.ctx.radio, st = r.state, tx = A.tx.phase !== 'rx', m = r.connected && !tx ? this.measured() : null, v = tx || !r.connected ? null : m ?? st.sDb, now = performance.now();
    if (v == null) this.hi = null; else { if (this.hi == null) this.hi = this.hiPeak = v; this.hi += (v - this.hi) * (1 - Math.exp(-dt / (v > this.hi ? .04 : .18))); if (this.hi >= this.hiPeak) { this.hiPeak = this.hi; this.hiT = now; } else if (now - this.hiT > 1500) this.hiPeak = Math.max(this.hi, this.hiPeak - dt * 12); }
    if (now - (this.drawT || 0) < 50) return; this.drawT = now;
    const H = this.hist || (this.hist = []); H.push(this.hi); if (H.length > 400) H.shift();
    const key = [this.hi == null ? 'n' : '', tx, r.connected, m != null, JSON.stringify(s.get('bright')), s.get('theme')].join('|'); if (this.hi == null && key === this.drawKey) return; this.drawKey = key;   // nothing to show: nothing to draw
    this.drawS(m != null, tx ? 'TX' : r.connected ? 'N/A' : 'NO RADIO', s.get('bright').meter);
  }
  base() { const g = this.q; g.setTransform(this.c.width / 304, 0, 0, this.c.height / 157, 0, 0); g.fillStyle = '#05090c'; g.fillRect(0, 0, 304, 157); g.textBaseline = 'alphabetic'; return g; }
  drawS(fine, none, br) {
    const g = this.base(), v = this.hi, X = d => 12 + Math.max(0, Math.min(114, d + 54)) / 114 * 280, ice = '#7de8ff', red = '#ff6a50', dim = '#7f98a5'; g.globalAlpha = .45 + .55 * br;
    g.font = 'bold 10px Arial'; g.fillStyle = dim; g.textAlign = 'left'; g.fillText('S-METER', 12, 15); g.textAlign = 'right'; g.fillText(v == null ? '' : fine ? 'MEASURED IN I/Q' : 'READING OF THE RADIO', 292, 15);
    g.textAlign = 'left'; g.font = 'bold 34px Arial'; g.fillStyle = v == null ? dim : v > .5 ? red : ice; g.fillText(v == null ? none : v < .5 ? 'S' + Math.max(0, Math.min(9, Math.round((v + 54) / 6))) : 'S9 +' + Math.round(v), 11, 47);
    if (v != null) {
      const ref = this.app.radio.freq >= 30e6 ? -93 : -73, n = x => (x < 0 ? '−' : '') + Math.abs(x).toFixed(fine ? 1 : 0); g.textAlign = 'right'; g.fillStyle = '#eef6f9'; g.font = 'bold 24px Arial'; g.fillText(n(ref + v) + ' dBm', 292, 40); g.font = '11px Arial'; g.fillStyle = dim; g.fillText('peak ' + n(ref + this.hiPeak) + ' dBm', 292, 54);
    }
    for (let d = -54; d < 60; d++) { const a = X(d), w = 280 / 114; g.fillStyle = v != null && d < v ? (d >= 0 ? red : ice) : d >= 0 ? '#2b1613' : '#11222b'; g.fillRect(a, 60, w - .55, 18); if (v != null && d < v && d + 1 > v) { g.fillStyle = d >= 0 ? '#2b1613' : '#11222b'; g.fillRect(a + (w - .55) * (v - d), 60, (w - .55) * (1 - v + d), 18); } }
    if (v != null) { g.fillStyle = '#ffd27a'; g.fillRect(X(this.hiPeak) - 1, 57, 2, 24); }
    g.font = 'bold 10px Arial'; g.textAlign = 'center'; for (let u = 0; u <= 9; u++) { const x = X(-54 + 6 * u); g.fillStyle = dim; g.fillRect(x - .4, 80, .8, u % 2 ? 5 : 3); if (u % 2) g.fillText(u, x, 95); } for (let u = 10; u <= 60; u += 10) { const x = X(u); g.fillStyle = red; g.fillRect(x - .4, 80, .8, u % 20 ? 3 : 5); if (!(u % 20)) g.fillText('+' + u, x - (u === 60 ? 6 : 0), 95); }
    const q = (this.hist || []).filter(d => d != null); if (q.length > 2) {   // the last 20 seconds: fading at a glance
      let lo = Math.min(...q), hi = Math.max(...q); const mid = (lo + hi) / 2, sp = Math.max(12, (hi - lo) * 1.15); lo = mid - sp / 2; hi = mid + sp / 2; const Y = d => 152 - (d - lo) / (hi - lo) * 48; g.fillStyle = '#0b151b'; g.fillRect(12, 102, 280, 52); g.strokeStyle = '#1d333f'; g.lineWidth = .6; g.beginPath(); for (let d = Math.ceil(lo / 6) * 6; d < hi; d += 6) { g.moveTo(12, Y(d)); g.lineTo(292, Y(d)); } g.stroke();
      g.strokeStyle = ice; g.lineWidth = 1.2; g.beginPath(); let up = false; this.hist.forEach((d, i) => { if (d == null) { up = false; return; } const x = 292 - (this.hist.length - 1 - i) * .7; if (up) g.lineTo(x, Y(d)); else g.moveTo(x, Y(d)); up = true; }); g.stroke(); g.font = '9px Arial'; g.fillStyle = dim; g.textAlign = 'left'; g.fillText('20 s   1 line = 1 S', 15, 112);
    } g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** power, SWR and the other functions in the same style */
  drawHi(fn, rd, br) {
    const g = this.base(), p = rd.na ? 0 : Math.max(0, Math.min(1, this.pos)), dim = '#7f98a5'; g.globalAlpha = .45 + .55 * br; g.font = 'bold 10px Arial'; g.fillStyle = dim; g.textAlign = 'left'; g.fillText(METER_FNS.find(f => f.id === fn).label, 12, 15);
    g.font = 'bold 30px Arial'; g.fillStyle = rd.na ? dim : '#eef6f9'; g.fillText(rd.text, 11, 52, 282); for (let i = 0; i < 100; i++) { const on = i / 100 < p, hot = fn === 'SWR' ? i / 100 >= swrPos(3) : i >= 80; g.fillStyle = on ? hot ? '#ff6a50' : '#7de8ff' : hot ? '#2b1613' : '#11222b'; g.fillRect(12 + i * 2.8, 72, 2.2, 26); }
    if (!rd.na) { g.fillStyle = '#ffd27a'; g.fillRect(11 + Math.min(1, this.peak) * 280, 69, 2, 32); }
    const L = fn === 'PO' ? [0, .25, .5, .75, 1].map(f => [+(f * this.powerScale()).toFixed(1), f]) : fn === 'SWR' ? [1, 1.5, 2, 3, 5].map(v => [v, swrPos(v)]) : [0, .5, 1].map(f => [f * 100 + ' %', f]); g.font = 'bold 11px Arial'; g.fillStyle = dim; g.textAlign = 'center'; for (const [t, f] of L) g.fillText(t, 14 + f * 274, 116); g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0);
  }
  draw(fn, rd) {
    const g = this.q, s = this.ctx.settings, br = s.get('bright').meter;
    if (!this.ctx.powered()) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0d0c0a'; g.fillRect(0, 0, this.c.width, this.c.height); return; }
    if (s.get('meterStyle') === 'digital') return this.drawHi(fn, rd, br);
    const key = fn + this.powerScale(); if (this.faceKey !== key) { const F = this.faces || (this.faces = {}); this.face = F[key] || (F[key] = this.paintFace(fn)); this.faceKey = key; }
    const kx = this.c.width / 304, ky = this.c.height / 157; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this.face, 0, 0); g.setTransform(kx, 0, 0, ky, 0, 0);
    g.save(); g.translate(152, 206); g.rotate(((rd.na ? -.04 : this.pos) - .5) * SWEEP);
    g.shadowColor = '#39251dad'; g.shadowBlur = 1.5 * kx; g.shadowOffsetX = 2 * kx; g.shadowOffsetY = 1.5 * ky;
    g.fillStyle = '#26170e'; g.beginPath(); g.moveTo(-1.5, 0); g.lineTo(-.39, -191); g.lineTo(.39, -191); g.lineTo(1.5, 0); g.fill();
    g.shadowColor = 'transparent'; g.fillStyle = '#b42217'; g.fillRect(-.65, -191, 1.3, 36); g.restore();
    const gl = g.createLinearGradient(32, 0, 116, 158); gl.addColorStop(0, '#ffffff3b'); gl.addColorStop(.45, '#ffffff06'); gl.addColorStop(.46, '#ffffff00');
    g.fillStyle = gl; g.fillRect(0, 0, 304, 157); g.fillStyle = '#322a20'; g.textBaseline = 'alphabetic';
    g.font = 'bold 12px Arial'; g.textAlign = 'right'; g.fillText(METER_FNS.find(f => f.id === fn).label, 296, 150);
    g.textAlign = 'left'; g.font = 'bold 14px Arial'; g.fillText(rd.text, 8, 150);
    if (br < 1) { g.fillStyle = `rgba(0,0,0,${(1 - br) * .8})`; g.fillRect(0, 0, 304, 157); }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  paintFace(fn) {
    const c = document.createElement('canvas'); c.width = this.c.width; c.height = this.c.height; const g = c.getContext('2d'), ink = '#2e2920', red = '#aa2822';
    g.setTransform(c.width / 304, 0, 0, c.height / 157, 0, 0);
    const bg = g.createRadialGradient(150, 47, 24, 150, 75, 180); for (const [f, t] of [[0, '#fff6d8'], [.58, '#f4e3b9'], [.91, '#d7c499'], [1, '#b4a078']]) bg.addColorStop(f, t);
    g.fillStyle = bg; g.fillRect(0, 0, 304, 157); g.textAlign = 'center'; g.textBaseline = 'middle';
    const angle = p => (p - .5) * SWEEP, w = id => fn === id ? 1.7 : .7;
    const arc = (r, a, b, col, lw) => { g.beginPath(); g.strokeStyle = col; g.lineWidth = lw; g.arc(152, 206, r, angle(a) - Math.PI / 2, angle(b) - Math.PI / 2); g.stroke(); };
    const tick = (r, p, t, len, color, size = 9) => { g.save(); g.translate(152, 206); g.rotate(angle(p)); g.fillStyle = color; const lw = t !== '' ? 1 : .56; g.fillRect(-lw / 2, -r - len, lw, len); if (t !== '') { g.font = 'bold ' + size + 'px Arial'; g.fillText(t, 0, -r - len - size * .62 - 1); } g.restore(); };
    // S units: black to S9, red above
    arc(181, 0, sPos(0), ink, w('S')); arc(181, sPos(0), 1, red, w('S') + .5);
    for (let i = 0; i <= 9; i++) tick(181, sPos(-54 + i * 6), i % 2 ? i : '', i % 2 ? 6 : 3, ink, 11);
    for (let i = 1; i <= 6; i++) tick(181, sPos(i * 10), '+' + i * 10, 5, red, 8);
    // power
    const ps = this.powerScale(); arc(159, 0, 1, ink, w('PO')); for (let i = 0; i <= 20; i++) tick(159, i / 20, i % 4 ? '' : +(i / 20 * ps).toFixed(1), i % 4 ? 2 : 4, ink, 9);
    // SWR
    arc(139, 0, swrPos(3), ink, w('SWR')); arc(139, swrPos(3), 1, red, w('SWR') + .4);
    for (const v of [1, 1.5, 2, 3, 5]) tick(139, swrPos(v), v, 4, v >= 3 ? red : ink); tick(139, 1, '∞', 4, red);
    // fourth scale: ALC, or the chosen extra function
    const aux = { COMP: ['COMP', [0, 10, 20, 30], 30], ID: ['A', [0, 5, 10, 15, 20, 25], 25], VD: ['V', [0, 4, 8, 12, 16], 16], TEMP: ['°C', [0, 25, 50, 75, 100], 100] }[fn];
    if (aux) { arc(119, 0, 1, ink, 1.7); for (const v of aux[1]) tick(119, v / aux[2], v, 4, ink); }
    else { arc(121, 0, .55, ink, fn === 'ALC' ? 4 : 2.6); arc(121, .55, 1, '#ab6858', .8); for (let p = 0; p <= 10; p++) tick(121, p / 10, '', p % 5 ? 2 : 4, ink); }
    g.font = 'bold 8px Arial'; g.textAlign = 'left';
    [['S', 'S'], ['PO · W', 'PO'], ['SWR', 'SWR'], [aux ? aux[0] : 'ALC', aux ? fn : 'ALC']].forEach(([l, id], i) => { g.fillStyle = fn === id ? red : ink; g.fillText(l, 8, 11 + 12 * i); });
    g.textAlign = 'right'; g.fillStyle = red; g.fillText('dB', 294, 12);
    g.textAlign = 'center'; g.fillStyle = ink; g.font = 'bold italic 9px Arial'; g.fillText('HF-9000PH', 152, 106);
    const sh = g.createLinearGradient(0, 0, 0, 157); for (const [f, t] of [[0, '#24180360'], [.09, '#24180300'], [.8, '#24180300'], [1, '#4e37152b']]) sh.addColorStop(f, t);
    g.fillStyle = sh; g.fillRect(0, 0, 304, 157); return c;
  }
}
export { FlatMeter as MeterManager, METER_FNS };
