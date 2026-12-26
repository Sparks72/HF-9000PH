/* ==========================================================================
   TFT display renderer – status bar, large frequency readout, VFO B, RIT/XIT,
   split, RX/TX, and the spectrum analyser with waterfall underneath.
   Draws into the canvas that the 3D display glass shows.
   ========================================================================== */
import { FONT_UI, FONT_DIGITS } from './textures.js';
import { bandOf, MODE_SIDE } from '../radio/common.js';

export const THEMES = {
  amber: { name: 'Classic amber', bg0: '#0b0702', bg1: '#140c03', digit: '#ffb347', glow: 'rgba(255,150,40,.55)', text: '#f2c58a', dim: '#7a5a30', accent: '#ffd28a', grid: 'rgba(255,190,110,.14)', trace: '#ffc56a' },
  icy: { name: 'Icy blue', bg0: '#02060c', bg1: '#06101c', digit: '#bfe3ff', glow: 'rgba(110,190,255,.5)', text: '#a9cdf0', dim: '#3f5a78', accent: '#e4f4ff', grid: 'rgba(140,190,255,.14)', trace: '#9fd4ff' },
  emerald: { name: 'Emerald green', bg0: '#010a05', bg1: '#03140a', digit: '#7dffb0', glow: 'rgba(60,240,130,.45)', text: '#9ae8b8', dim: '#2f6b47', accent: '#c8ffe0', grid: 'rgba(120,255,170,.13)', trace: '#7dffb0' },
  white: { name: 'White and cyan', bg0: '#05080a', bg1: '#0b1216', digit: '#f4fbff', glow: 'rgba(140,230,255,.4)', text: '#bfeaf5', dim: '#4d6870', accent: '#6fe6ff', grid: 'rgba(150,230,255,.14)', trace: '#7fe8ff' },
  analogue: { name: 'Traditional analogue radio', bg0: '#120c05', bg1: '#1f1408', digit: '#ffdca0', glow: 'rgba(255,200,120,.4)', text: '#e8c99a', dim: '#7d6447', accent: '#fff0cf', grid: 'rgba(255,210,150,.12)', trace: '#ffd690' },
  night: { name: 'Night operation red', bg0: '#070101', bg1: '#110202', digit: '#ff4a3a', glow: 'rgba(255,40,30,.4)', text: '#d8584a', dim: '#5a1d18', accent: '#ff7a6a', grid: 'rgba(255,70,60,.12)', trace: '#ff6050' },
};
export const PALETTES = {
  classic: [[0, 0, 0, 20], [.25, 10, 40, 160], [.45, 20, 120, 255], [.6, 40, 220, 210], [.72, 250, 240, 40], [.86, 255, 120, 0], [1, 255, 20, 10]],
  rainbow: [[0, 0, 0, 0], [.15, 60, 0, 120], [.3, 0, 0, 255], [.45, 0, 220, 255], [.6, 0, 255, 60], [.75, 255, 255, 0], [.88, 255, 120, 0], [1, 255, 0, 0]],
  ice: [[0, 0, 2, 10], [.4, 10, 50, 110], [.7, 80, 170, 240], [.88, 190, 235, 255], [1, 255, 255, 255]],
  phosphor: [[0, 0, 6, 0], [.5, 0, 90, 20], [.8, 60, 230, 90], [1, 200, 255, 200]],
  mono: [[0, 0, 0, 0], [1, 255, 255, 255]],
  contrast: [[0, 0, 0, 0], [.55, 0, 0, 0], [.6, 255, 255, 0], [.8, 255, 0, 0], [1, 255, 255, 255]],
};
export function lut(p) {
  const out = new Uint8Array(256 * 3), stops = PALETTES[p] || PALETTES.classic;
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let k = 1; while (k < stops.length - 1 && stops[k][0] < t) k++;
    const a = stops[k - 1], b = stops[k], f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * Math.min(1, Math.max(0, f));
  }
  return out;
}
/* LCD-style digits drawn in code: a seven-segment display or a 5 × 7 dot matrix, with the unlit
   segments or dots showing faintly behind, as on a real display. (x, top, w, h) is the digit's box. */
const SEG = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g' };
const DOT = { '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'] };
export function lcdDigit(q, style, ch, x, top, w, h, col, ghost) {
  if (style === 'dot') {
    const p = Math.min(w / 5.4, h / 7.2), r = p * .4, ox = x + (w - p * 5) / 2 + p / 2, oy = top + (h - p * 7) / 2 + p / 2, rows = DOT[ch];
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) {
      const on = rows && rows[j][i] === '1'; if (!on && !ghost) continue;
      q.globalAlpha = on ? 1 : ghost; q.fillStyle = col; q.beginPath(); q.arc(ox + i * p, oy + j * p, r, 0, 7); q.fill();
    }
    q.globalAlpha = 1; return;
  }
  // seven segments, slightly slanted like an LCD; each bar has pointed ends
  const t = w * .15, g = t * .18, sk = .09, L = x + t * .2, R = x + w - t * .2, T = top, B = top + h, M = (T + B) / 2;
  const P = (px, py) => [px + (B - py) * sk, py];
  const hBar = (y, x1, x2) => [P(x1 + g, y), P(x1 + t / 2 + g, y - t / 2), P(x2 - t / 2 - g, y - t / 2), P(x2 - g, y), P(x2 - t / 2 - g, y + t / 2), P(x1 + t / 2 + g, y + t / 2)];
  const vBar = (xx, y1, y2) => [P(xx, y1 + g), P(xx + t / 2, y1 + t / 2 + g), P(xx + t / 2, y2 - t / 2 - g), P(xx, y2 - g), P(xx - t / 2, y2 - t / 2 - g), P(xx - t / 2, y1 + t / 2 + g)];
  const S = { a: hBar(T + t / 2, L, R), g: hBar(M, L, R), d: hBar(B - t / 2, L, R), f: vBar(L + t / 2, T + t / 2, M), b: vBar(R - t / 2, T + t / 2, M), e: vBar(L + t / 2, M, B - t / 2), c: vBar(R - t / 2, M, B - t / 2) };
  const lit = SEG[ch] || '';
  for (const k of 'abcdefg') {
    const on = lit.includes(k); if (!on && !ghost) continue;
    q.globalAlpha = on ? 1 : ghost; q.fillStyle = col; q.beginPath(); S[k].forEach(([px, py], i) => i ? q.lineTo(px, py) : q.moveTo(px, py)); q.closePath(); q.fill();
  }
  q.globalAlpha = 1;
}
const fmtF = hz => { const s = String(Math.round(hz)).padStart(8, ' '); return (s.slice(0, -6) + '.' + s.slice(-6, -3) + '.' + s.slice(-3)).replace(/^ +/, m => ' '.repeat(m.length)); };

export class TFTRenderer {
  constructor(canvas, ctx) {
    this.c = canvas; this.q = canvas.getContext('2d'); this.ctx = ctx;   // ctx: { radio, settings, spectrum, tx }
    this.W = canvas.width; this.H = canvas.height;
    this.wf = document.createElement('canvas'); this.wfq = this.wf.getContext('2d', { willReadFrequently: false });
    this.digitRects = []; this.specRect = null; this.cursor = null; this.lutName = ''; this.lut = null; this.peak = null;
  }
  get th() { return THEMES[this.ctx.settings.get('theme')] || THEMES.amber; }
  draw(now) {
    const q = this.q, W = this.W, H = this.H, th = this.th, st = this.ctx.radio.state, s = this.ctx.settings, br = s.get('bright');
    const powered = this.ctx.powered();
    q.globalAlpha = 1;
    if (!powered) { q.fillStyle = '#020202'; q.fillRect(0, 0, W, H); return; }
    const g = q.createLinearGradient(0, 0, 0, H); g.addColorStop(0, th.bg1); g.addColorStop(1, th.bg0); q.fillStyle = g; q.fillRect(0, 0, W, H);
    q.save(); q.globalAlpha = br.tft;
    this.statusBar(now, th); this.freqArea(th, st, br);
    q.restore();
    this.spectrum(th, st, br);
  }
  statusBar(now, th) {
    const q = this.q, W = this.W, r = this.ctx.radio, st = r.state, op = this.ctx.settings.get('operator');
    q.fillStyle = 'rgba(255,255,255,.04)'; q.fillRect(0, 0, W, 46); q.fillStyle = th.grid; q.fillRect(0, 46, W, 1.5);
    q.font = `600 22px ${FONT_UI}`; q.textBaseline = 'middle'; q.textAlign = 'left'; q.fillStyle = th.text;
    q.fillText(r.profile.name.toUpperCase(), 18, 24);
    const badge = (txt, x, col, fill) => { q.font = `700 18px ${FONT_UI}`; const w = q.measureText(txt).width + 18; q.fillStyle = fill; roundRect(q, x, 11, w, 26, 5); q.fill(); q.fillStyle = col; q.fillText(txt, x + 9, 25); return x + w + 8; };
    let x = 18 + q.measureText(r.profile.name.toUpperCase()).width + 34;
    const conn = r.connected ? [r.status === 'CONNECTED' ? 'CAT OK' : r.status, '#041a08', r.status === 'CONNECTED' ? '#4fe07a' : '#ffcf4a'] : [r.status, '#1a0404', '#ff6a5a'];
    { const x0 = x; x = badge(conn[0], x, conn[1], conn[2]); this.connRect = { x: x0, y: 8, w: x - x0 - 8, h: 32 }; }
    x = badge(this.ctx.spectrum.sourceLabel, x, th.bg0, th.dim);
    const d = new Date(), utc = d.toISOString().slice(11, 19), loc = d.toTimeString().slice(0, 8);
    q.textAlign = 'right'; q.font = `600 22px ${FONT_UI}`; q.fillStyle = th.text;
    q.fillText(`${op.call}   UTC ${utc}   LOC ${loc}`, W - 18, 24);
    const extra = [st.vd != null ? st.vd.toFixed(1) + ' V' : null, st.temp != null ? Math.round(st.temp) + ' °C' : null].filter(Boolean).join('   ');
    if (extra) { q.fillStyle = th.dim; q.fillText(extra, W - 18 - q.measureText(`${op.call}   UTC ${utc}   LOC ${loc}`).width - 26, 24); }
  }
  freqArea(th, st, br) {
    const q = this.q, W = this.W, r = this.ctx.radio, s = this.ctx.settings;
    const active = st.vfo, f = active === 'B' ? st.freqB : st.freqA, other = active === 'B' ? st.freqA : st.freqB;
    q.textBaseline = 'alphabetic'; q.textAlign = 'left';
    q.font = `700 26px ${FONT_UI}`; q.fillStyle = th.accent; q.fillText('VFO ' + active, 34, 86);
    if (r.state.lock) { q.fillStyle = '#ff7a50'; q.fillText('LOCK', 130, 86); }
    // large digits: fixed advance per character so every digit has its own wheel area
    const txt = fmtF(f), size = 172, adv = size * .6, dotAdv = size * .26, x0 = 34, base = 262;
    q.font = `300 ${size}px ${FONT_DIGITS}`; q.textAlign = 'center';
    const ds = s.get('digitStyle') || 'font', lcd = ds === 'seg' || ds === 'dot';
    this.digitRects = []; let x = x0, pow = 0;
    const powers = []; for (let i = txt.length - 1, p = 0; i >= 0; i--) { if (txt[i] === '.' ) powers[i] = -1; else powers[i] = p++; }
    q.save(); q.shadowColor = th.glow; q.shadowBlur = 22 * br.digits; q.globalAlpha = Math.max(.25, br.digits);
    const lowMode = s.get('lowDigits') || 'normal', a0 = q.globalAlpha;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i], w = ch === '.' ? dotAdv : adv, low = powers[i] === 0 || powers[i] === 1;
      // the 10 Hz and 1 Hz digits can be dimmed or hidden (SETTINGS → Display); hidden ones still tune with the wheel and keys
      if (low && lowMode === 'hide') { this.digitRects.push({ x, y: base - size * .78, w, h: size * .86, pow: powers[i] }); x += w; continue; }
      q.globalAlpha = low && lowMode === 'dim' ? a0 * .3 : a0;
      if (ch === '.') { q.fillStyle = th.digit; q.beginPath(); if (ds === 'dot') q.arc(x + w / 2, base - 9, 9, 0, 7); else q.arc(x + w / 2, base - 6, 7.5, 0, 7); q.fill(); }
      else if (lcd) {   // LCD digits: the same boxes, so tuning by digit works as before; a blank place shows only the unlit segments
        const small = powers[i] < 3, hh = size * (small ? .56 : .72), ww = w * (small ? .74 : .8);
        const sb = q.shadowBlur; if (ch === ' ') q.shadowBlur = 0;
        lcdDigit(q, ds, ch, x + (w - ww) / 2, base - hh, ww, hh, small ? th.text : th.digit, .07);
        q.shadowBlur = sb;
        this.digitRects.push({ x, y: base - size * .78, w, h: size * .86, pow: powers[i] });
      }
      else if (ch !== ' ') {
        const small = powers[i] < 3; q.font = `${small ? 300 : 300} ${small ? size * .78 : size}px ${FONT_DIGITS}`;
        q.fillStyle = small ? th.text : th.digit; q.fillText(ch, x + w / 2, base);
        this.digitRects.push({ x, y: base - size * .78, w, h: size * .86, pow: powers[i] });
      } else this.digitRects.push({ x, y: base - size * .78, w, h: size * .86, pow: powers[i] });
      if (this.hoverDigit != null && powers[i] === this.hoverDigit) { q.save(); q.shadowBlur = 0; q.fillStyle = th.accent; q.fillRect(x + 8, base + 12, w - 16, 4); q.restore(); }
      x += w;
    }
    q.restore();
    q.font = `500 24px ${FONT_UI}`; q.textAlign = 'left'; q.fillStyle = th.text;
    q.fillText('MHz', x + 6, base - 4);
    const band = bandOf(f), step = s.get('step');
    q.font = `700 32px ${FONT_UI}`; q.fillStyle = th.accent;
    const rade = this.ctx.rade && this.ctx.rade.active, rtty = this.ctx.rtty && this.ctx.rtty.active;
    const line = [rade ? 'RADE ' + st.mode : rtty ? 'RTTY ' + st.mode : st.mode, st.filter || 'FIL1', band ? band.label : 'GEN', 'STEP ' + (step >= 1000 ? step / 1000 + ' kHz' : step + ' Hz')];
    let lx = 38; for (const [i, t] of line.entries()) { q.font = `${i === 0 ? 800 : 600} ${i === 0 ? 34 : 26}px ${FONT_UI}`; q.fillStyle = i === 0 ? th.accent : th.text; q.fillText(t, lx, 318 - 14); lx += q.measureText(t).width + 30; }
    // the frequency pad: its own button, so a click on a digit never opens it by accident
    { q.font = `700 24px ${FONT_UI}`; const t = '⌨ KEYPAD', w = q.measureText(t).width + 28, kx = lx + 10, ky = 318 - 44;
      this.keypadRect = { x: kx, y: ky, w, h: 40 }; const hov = this.cursor && this.inKeypad(this.cursor.x, this.cursor.y);
      q.fillStyle = hov ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.06)'; roundRect(q, kx, ky, w, 40, 7); q.fill();
      q.strokeStyle = hov ? th.accent : th.dim; q.lineWidth = 2; roundRect(q, kx, ky, w, 40, 7); q.stroke();
      q.fillStyle = hov ? th.accent : th.text; q.fillText(t, kx + 14, ky + 29);
      // MODE LIST (3.24): every mode this radio has, then the modes the PC adds – the current one lit; a click changes mode
      this.modeRects = []; const caps = (r.profile && r.profile.caps && r.profile.caps.modes) || [], ok = m => r.modeOk ? r.modeOk(m) : caps.includes(m);
      const pc = ['RTTY', 'RADE'].filter(() => ok('USB') || ok('USB-D') || ok('DATA')), cur = rade ? 'RADE' : rtty ? 'RTTY' : st.mode;
      let mx = kx + w + 34; const maxX = 1170, rows = [['', caps.filter(m => m !== 'RTTY' || !pc.includes('RTTY'))], ['PC', pc]];
      // one line for the radio's modes: the letters shrink (down to 15 px) rather than wrap into the scope
      const avail = maxX - (kx + w + 34), rowW = fs => { q.font = `700 ${fs}px ${FONT_UI}`; return rows[0][1].reduce((t, m) => t + q.measureText(m).width + 14, 0); };
      let fsz = 21; while (fsz > 15 && rowW(fsz) > avail) fsz--;
      let my = 279; q.font = `700 ${fsz}px ${FONT_UI}`;
      for (const [label, list] of rows) {
        if (!list.length) continue;
        if (label) { q.fillStyle = th.dim; q.fillText(label + ' MODES:', mx, my); mx += q.measureText(label + ' MODES:').width + 10; }
        for (const m of list) {
          const mw = q.measureText(m).width + 12; if (mx + mw > maxX) { mx = kx + w + 34; my += fsz + 5; }
          const on = m === cur; if (on) { q.fillStyle = 'rgba(255,255,255,.14)'; roundRect(q, mx - 4, my - fsz, mw, fsz + 5, 5); q.fill(); }
          q.fillStyle = on ? th.accent : th.text; q.fillText(m, mx + 2, my); this.modeRects.push({ x: mx - 4, y: my - fsz - 1, w: mw, h: fsz + 6, m }); mx += mw + 2;
        }
        mx = kx + w + 34; my += fsz + 6;   // the PC modes on a line of their own
      } }
    // right column
    const rx = 1210; q.textAlign = 'left';
    q.font = `700 22px ${FONT_UI}`; q.fillStyle = th.dim; q.fillText('VFO ' + (active === 'A' ? 'B' : 'A'), rx, 92);
    this.otherVfoRect = { x: rx - 12, y: 64, w: 420, h: 100 };   // a click here makes the other VFO the main one
    if (lcd) { let bx = rx; for (const ch of fmtF(other).trim()) { if (ch === '.') { q.fillStyle = th.text; q.beginPath(); q.arc(bx + 6, 145, 3.2, 0, 7); q.fill(); bx += 12; } else { lcdDigit(q, ds, ch, bx + 2, 106, 24, 40, th.text, .06); bx += 30; } } }
    else { q.font = `400 56px ${FONT_DIGITS}`; q.fillStyle = th.text; q.fillText(fmtF(other).trim(), rx, 148); }
    const flag = (t, on, x, y, col) => { q.font = `700 22px ${FONT_UI}`; const w = q.measureText(t).width + 18; q.fillStyle = on ? col : 'rgba(255,255,255,.05)'; roundRect(q, x, y - 20, w, 28, 5); q.fill(); q.fillStyle = on ? '#0a0a0a' : th.dim; q.fillText(t, x + 9, y + 2); return x + w + 10; };
    let fx = rx; fx = flag('SPLIT', st.split, fx, 196, th.accent);
    fx = flag('RIT ' + (st.rit ? (st.ritOffset >= 0 ? '+' : '') + st.ritOffset + ' Hz' : ''), st.rit, fx, 196, th.accent);
    flag('XIT', st.xit, fx, 196, th.accent);
    const ph = this.ctx.tx.phase, txOn = ph === 'tx' || ph === 'tx-ext', pend = ph === 'pending' || ph === 'pending-rx';
    q.font = `800 40px ${FONT_UI}`; const col = txOn ? '#ff3b30' : pend ? '#ffb020' : '#36d46a';
    q.fillStyle = col; roundRect(q, rx, 222, 110, 56, 8); q.fill(); q.fillStyle = '#080808'; q.fillText(txOn ? 'TX' : pend ? '…' : 'RX', rx + 26, 264);
    q.font = `600 20px ${FONT_UI}`; q.fillStyle = this.ctx.tx.armed ? '#ffb020' : th.dim; q.fillText(this.ctx.tx.armed ? 'TX ENABLED' : 'RECEIVE ONLY', rx + 128, 246);
    if (this.ctx.rade && this.ctx.rade.active) {   // RADE: sync, SNR, end of over
      const R = this.ctx.rade, t = R.statusText; q.font = `800 21px ${FONT_UI}`;
      q.fillStyle = R.tx.on ? '#ff6a5a' : /SYNC/.test(t) ? '#5bff8a' : /END/.test(t) ? '#ffb020' : th.dim; q.fillText(t, rx + 128, 274);
    } else { q.fillStyle = th.dim; q.fillText(this.ctx.radio.state.identity || '', rx + 128, 272); }
  }
  /* ---------------- spectrum and waterfall ---------------- */
  spectrum(th, st, br) {
    const q = this.q, W = this.W, H = this.H, s = this.ctx.settings.get('spectrum'), sp = this.ctx.spectrum;
    const F = n => Math.round(n * (this.fontScale || 1)), pad = this.scopePad ?? 14, foot = this.scopeFoot ?? 10;
    const top = this.scopeTop ?? 330, x0 = pad, x1 = W - pad, w = x1 - x0, hSpec = Math.round((H - top - foot) * s.specHeight), hWf = H - top - foot - hSpec;
    this.specRect = { x: x0, y: top, w, h: hSpec + hWf, hSpec };
    q.fillStyle = 'rgba(0,0,0,.35)'; q.fillRect(x0, top, w, hSpec + hWf);
    const view = sp.view(this.ctx.radio, s);   // { fLo, fHi } in RF Hz across the display
    this.view = view;
    // grid and scale
    q.save(); q.beginPath(); q.rect(x0, top, w, hSpec); q.clip();
    q.strokeStyle = th.grid; q.lineWidth = 1; q.font = `500 ${F(17)}px ${FONT_UI}`; q.fillStyle = th.dim; q.textAlign = 'left';
    // scope scale: automatic – the noise floor (the waterfall's estimate) is kept at the chosen height above the bottom edge,
    // whatever level arrives from the radio – or fixed by the reference level
    let ref = s.ref;
    if (s.autoScope !== false && this.floor != null) {
      const want = this.floor + (1 - Math.min(.6, Math.max(0, s.floorPos ?? .2))) * s.range;
      this.sRef = this.sRef == null || Math.abs(want - this.sRef) > 15 ? want : this.sRef + (want - this.sRef) * .08;
      ref = this.sRef;
    }
    this.scopeRef = ref;
    for (let i = 1; i < 5; i++) { const y = top + hSpec * i / 5; q.beginPath(); q.moveTo(x0, y); q.lineTo(x1, y); q.stroke(); q.fillText((ref - s.range * i / 5).toFixed(0) + ' dB', x0 + 6, y - 4); }
    const span = view.fHi - view.fLo, stepK = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find(v => span / v <= 10) || 50000;
    q.textAlign = 'center';
    for (let f = Math.ceil(view.fLo / stepK) * stepK; f <= view.fHi; f += stepK) { const x = x0 + (f - view.fLo) / span * w; q.beginPath(); q.moveTo(x, top); q.lineTo(x, top + hSpec); q.stroke(); q.fillText((f / 1000).toFixed(stepK < 1000 ? 2 : 1), x, top + hSpec - 6); }
    // filter passband shading and dial marker
    const pb = sp.passband(this.ctx.radio);
    if (pb) { const a = x0 + (pb[0] - view.fLo) / span * w, b = x0 + (pb[1] - view.fLo) / span * w; q.fillStyle = 'rgba(255,255,255,.06)'; q.fillRect(Math.min(a, b), top, Math.abs(b - a), hSpec); }
    const dial = this.ctx.radio.freq, dx = x0 + (dial - view.fLo) / span * w; q.strokeStyle = 'rgba(255,210,74,.9)'; q.lineWidth = 2; q.beginPath(); q.moveTo(dx, top); q.lineTo(dx, top + hSpec); q.stroke(); q.lineWidth = 1;
    // the other VFO, while the second receiver or split uses it
    const sub = sp.app && sp.app.subInfo ? sp.app.subInfo() : null, sx = sub ? x0 + (sub.f - view.fLo) / span * w : null;
    if (sub) {
      if (sub.dual) { const p = sp.passband(this.ctx.radio, sub.f); q.fillStyle = 'rgba(224,140,255,.16)'; q.fillRect(x0 + (p[0] - view.fLo) / span * w, top, (p[1] - p[0]) / span * w, hSpec); }
      q.strokeStyle = 'rgba(224,140,255,.95)'; q.lineWidth = 2; q.setLineDash([7, 5]); q.beginPath(); q.moveTo(sx, top); q.lineTo(sx, top + hSpec); q.stroke(); q.setLineDash([]); q.lineWidth = 1;
    }
    // trace
    const data = sp.display;   // Float32Array of dB, already mapped to view pixels
    if (data && data.length) {
      const n = data.length, yOf = db => top + (ref - db) / s.range * hSpec;
      const grad = q.createLinearGradient(0, top, 0, top + hSpec); grad.addColorStop(0, th.trace + 'aa'); grad.addColorStop(1, th.trace + '08');
      q.beginPath(); q.moveTo(x0, top + hSpec); for (let i = 0; i < n; i++) q.lineTo(x0 + i / (n - 1) * w, Math.min(top + hSpec, yOf(data[i]))); q.lineTo(x1, top + hSpec); q.closePath(); q.fillStyle = grad; q.globalAlpha = .55 * br.waterfall; q.fill(); q.globalAlpha = 1;
      q.beginPath(); for (let i = 0; i < n; i++) { const y = Math.min(top + hSpec, yOf(data[i])); i ? q.lineTo(x0 + i / (n - 1) * w, y) : q.moveTo(x0, y); } q.strokeStyle = th.trace; q.lineWidth = 1.6; q.stroke();
      if (s.peakHold && sp.peakDisplay) { q.beginPath(); const p = sp.peakDisplay; for (let i = 0; i < n; i++) { const y = Math.min(top + hSpec, yOf(p[i])); i ? q.lineTo(x0 + i / (n - 1) * w, y) : q.moveTo(x0, y); } q.strokeStyle = 'rgba(255,255,255,.35)'; q.lineWidth = 1; q.stroke(); }
      // peak labels: large text on a dark box, kept inside the scope, never on top of each other (strongest first)
      q.font = `700 ${F(19)}px ${FONT_UI}`; q.textAlign = 'center'; q.textBaseline = 'alphabetic'; const boxes = [];
      for (const pk of (sp.peaks || []).slice().sort((a, b) => b.db - a.db)) {
        const x = x0 + (pk.f - view.fLo) / span * w; if (x < x0 || x > x1) continue;
        const y = Math.max(top + F(46), Math.min(top + hSpec, yOf(pk.db)));
        const txt = (pk.f / 1000).toFixed(1), tw = q.measureText(txt).width + 14, bh = F(26);
        const bx = Math.max(x0 + 2, Math.min(x1 - tw - 2, x - tw / 2)), by = y - 18 - bh;
        if (boxes.some(b => bx < b.x + b.w + 6 && bx + tw + 6 > b.x && by < b.y + b.h + 4 && by + bh + 4 > b.y)) continue;
        boxes.push({ x: bx, y: by, w: tw, h: bh });
        q.fillStyle = th.accent; q.beginPath(); q.moveTo(x, y - 5); q.lineTo(x - 6, y - 16); q.lineTo(x + 6, y - 16); q.fill();
        q.fillStyle = 'rgba(8,9,12,.88)'; q.fillRect(bx, by, tw, bh); q.strokeStyle = th.accent; q.lineWidth = 1.2; q.strokeRect(bx + .5, by + .5, tw - 1, bh - 1);
        q.fillStyle = '#fff6dd'; q.fillText(txt, bx + tw / 2, by + F(19));
      }
    }
    if (sp.frozen) { q.font = `800 ${F(22)}px ${FONT_UI}`; q.fillStyle = '#7fd0ff'; q.textAlign = 'right'; q.fillText('FROZEN', x1 - 10, top + F(26)); }
    q.restore();
    if (!(data && data.length)) {   // no receive audio: a clear instruction instead of an empty scope
      const m = Array.isArray(sp.message) ? sp.message : [sp.message || 'NO SPECTRUM SOURCE', ''];
      q.fillStyle = 'rgba(0,0,0,.55)'; q.fillRect(x0, top, w, hSpec + hWf); q.textAlign = 'center'; q.textBaseline = 'middle';
      q.font = `800 ${F(40)}px ${FONT_UI}`; q.fillStyle = th.accent; q.fillText(m[0], x0 + w / 2, top + (hSpec + hWf) / 2 - F(26));
      q.font = `600 ${F(26)}px ${FONT_UI}`; q.fillStyle = th.text; q.fillText(m[1], x0 + w / 2, top + (hSpec + hWf) / 2 + F(26)); q.textBaseline = 'alphabetic';
      return;
    }
    // waterfall
    if (this.wf.width !== w || this.wf.height !== hWf) { this.wf.width = w; this.wf.height = Math.max(1, hWf); }
    if (this.lutName !== s.palette) { this.lutName = s.palette; this.lut = lut(s.palette); }
    // the band stands still: when the picture turns a page, the waterfall goes with it
    if (sp.source === 'iq' && !s.centreDial) {
      if (this.wfAt && this.wfAt.span === span && this.wfAt.lo !== view.fLo) {
        const d = Math.round((this.wfAt.lo - view.fLo) / span * w), H_ = this.wf.height; if (d) { if (Math.abs(d) < w) this.wfq.drawImage(this.wf, d, 0); this.wfq.fillStyle = `rgb(${this.lut[0]},${this.lut[1]},${this.lut[2]})`; if (Math.abs(d) >= w) this.wfq.fillRect(0, 0, w, H_); else this.wfq.fillRect(d > 0 ? 0 : w + d, 0, Math.abs(d), H_); }
      }
      this.wfAt = { lo: view.fLo, span };
    } else this.wfAt = null;
    if (sp.newLines && data) {
      // waterfall scaling: an automatic noise floor keeps the background dark, as on an SDR receiver
      let lo = s.ref - s.range, span = s.range;
      {
        // The radio's own filter leaves part of the display empty (e.g. above 3 kHz audio). Take the noise floor only from the
        // part where the receiver actually passes signals, so the band noise is dark blue and only real signals turn yellow/red.
        const srt = Array.from(sp.wfLine || data).sort((a, b) => a - b), n = srt.length, P = q => srt[Math.min(n - 1, Math.floor(q * n))];
        const p10 = P(.1), p95 = P(.95); let est;
        if (p95 - p10 > 20) { const cut = p10 + (p95 - p10) * .55; const live = srt.filter(v => v > cut); est = live.length > 8 ? live[Math.floor(live.length * .5)] : P(.5); }
        else est = P(.5);
        const d = this.floor == null ? 99 : Math.abs(est - this.floor), al = d > 12 ? .5 : d > 5 ? .2 : .06;   // jump quickly to a new level (band change, audio start), then settle gently
        this.floor = this.floor == null ? est : this.floor * (1 - al) + est * al;    // also sets the scope's automatic level
        if (s.autoFloor !== false) { lo = this.floor - 4; span = Math.max(30, s.range * .6); }
      }
      const rowImg = this.wfq.createImageData(w, 1), rd = rowImg.data, L = this.lut;
      // 3.26: lines that arrived while the page was not drawn (another window in front, a stall) are added in one step –
      // never one full copy of the waterfall per missed line, which made the page slower the longer it ran
      const nl = Math.min(sp.newLines, 4);
      if (nl > 1) this.wfq.drawImage(this.wf, 0, nl - 1);
      for (let k = 0; k < Math.min(nl, 1); k++) {
        this.wfq.drawImage(this.wf, 0, 1);
        const src = sp.wfLine || data;
        for (let i = 0; i < w; i++) { const v = src[Math.floor(i / w * src.length)]; let t = (v - lo) / span; t = t < 0 ? 0 : t > 1 ? 1 : t; const li = Math.round(t * 255) * 3; rd[i * 4] = L[li]; rd[i * 4 + 1] = L[li + 1]; rd[i * 4 + 2] = L[li + 2]; rd[i * 4 + 3] = 255; }
        this.wfq.putImageData(rowImg, 0, 0);
        for (let r = 1; r < nl; r++) this.wfq.putImageData(rowImg, 0, r);   // the same newest line fills the gap
      }
      sp.newLines = 0;
    }
    q.globalAlpha = br.waterfall; q.drawImage(this.wf, x0, top + hSpec); q.globalAlpha = 1;
    // triangles at the top of the waterfall: yellow = the dial, magenta = the other VFO; outside the picture an arrow at that edge
    const mark = (x, col, name) => {
      const r = F(11), y = top + hSpec, c = Math.max(x0 + r + 1, Math.min(x1 - r - 1, x)), out = x < x0 - 1 ? -1 : x > x1 + 1 ? 1 : 0; q.fillStyle = col; q.strokeStyle = '#000b'; q.lineWidth = 2; q.beginPath();
      if (out) { q.moveTo(c + out * r, y); q.lineTo(c - out * r, y - r); q.lineTo(c - out * r, y + r); } else { q.moveTo(c - r, y - r * .8); q.lineTo(c + r, y - r * .8); q.lineTo(c, y + r * .8); }
      q.closePath(); q.stroke(); q.fill(); q.lineWidth = 1;
      if (name) { q.font = `700 ${F(17)}px ${FONT_UI}`; q.textBaseline = 'alphabetic'; const tw = q.measureText(name).width + 12, right = c + r + 6 + tw < x1, bx = right ? c + r + 6 : c - r - 6 - tw; q.fillStyle = 'rgba(8,9,12,.85)'; q.fillRect(bx, y - F(24), tw, F(22)); q.fillStyle = col; q.textAlign = 'left'; q.fillText(name, bx + 6, y - F(7)); }
    };
    if (sub) mark(sx, '#e08cff', sub.vfo + ' ' + (sub.f / 1000).toFixed(2) + (sub.split ? ' TX' : ''));
    mark(dx, '#ffd24a');
    q.strokeStyle = th.grid; q.strokeRect(x0 + .5, top + .5, w - 1, hSpec + hWf - 1);
    if (this.cursor) {
      const { x, y } = this.cursor; if (x >= x0 && x <= x1 && y >= top && y <= top + hSpec + hWf) {
        const f = view.fLo + (x - x0) / w * span; q.strokeStyle = 'rgba(255,255,255,.55)'; q.beginPath(); q.moveTo(x, top); q.lineTo(x, top + hSpec + hWf); q.stroke();
        q.font = `700 ${F(20)}px ${FONT_UI}`; q.fillStyle = '#fff'; q.textAlign = x > W - F(220) ? 'right' : 'left'; q.fillText((f / 1e6).toFixed(5) + ' MHz', x + (x > W - F(220) ? -10 : 10), top + F(24));
      }
    }
  }
  /** Canvas position → spectrum frequency (or null). */
  freqAt(x, y) { const r = this.specRect, v = this.view; if (!r || !v || x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return null; return v.fLo + (x - r.x) / r.w * (v.fHi - v.fLo); }
  /** The whole frequency-readout window (everything between the top status bar and the spectrum). */
  readoutAt(x, y) { const r = this.specRect; return y > 36 && (!r || y < r.y - 4); }
  inRect(k, x, y) { return !!k && x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h; }
  modeAt(x, y) { const k = (this.modeRects || []).find(k => this.inRect(k, x, y)); return k ? k.m : null; }
  inKeypad(x, y) { const k = this.keypadRect; return !!k && x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h; }
  digitAt(x, y) { for (const d of this.digitRects) if (x >= d.x && x < d.x + d.w && y >= d.y - 20 && y <= d.y + d.h + 20 && d.pow >= 0) return d.pow; return null; }
}
export function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
