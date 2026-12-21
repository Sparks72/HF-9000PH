/* ==========================================================================
   Procedural textures, painted at start-up (no image files needed):
   brushed charcoal aluminium front panel with engraved labels, its normal and
   roughness/metalness maps, knurled rubber, spun-aluminium knob caps,
   graduated skirts, speaker grille, screw heads and button legends.
   ========================================================================== */
import { PANEL, PAIRS, KNOB_R, SLIDER_LEN, KNOB_DY, SLIDER_DY, SINGLE_KNOBS, VFO, BUTTONS, POWER, PTT, TFT, METER, LEDS, SPEAKER, SOCKETS } from './layout.js';

export const FONT_UI = '"Roboto", "Segoe UI", Arial, sans-serif';
export const FONT_DIGITS = '"Inter Display", "Inter", "Segoe UI", Arial, sans-serif';
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Height map → tangent-space normal map. */
export function normalFrom(hc, strength = 2) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = mk(w, h), oc = out.getContext('2d'), img = oc.createImageData(w, h), d = img.data;
  const H = (x, y) => src[((y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255;
  }
  oc.putImageData(img, 0, 0); return out;
}

/** The front panel: colour, height (for normals) and ORM (G = roughness, B = metalness) at 10 px/mm. */
export function paintPanel(theme) {
  const K = 10, W = PANEL.w * K, H = PANEL.h * K;
  const col = mk(W, H), cx = col.getContext('2d');
  const hgt = mk(W / 2, H / 2), hx = hgt.getContext('2d');
  const orm = mk(W / 2, H / 2), ox = orm.getContext('2d');
  // brushed charcoal aluminium: per-row variation plus fine streaks
  const img = cx.createImageData(W, H), d = img.data;
  const rows = new Float32Array(H); for (let y = 0; y < H; y++) rows[y] = (rnd() - .5) * 3.2 + Math.sin(y / 37) * .6;
  for (let y = 0; y < H; y++) {
    let streak = 0, sl = 0;
    for (let x = 0; x < W; x++) {
      if (sl-- <= 0) { streak = (rnd() - .5) * 4; sl = 40 + rnd() * 600; }
      const v = 46 + rows[y] + streak * .5 + (rnd() - .5) * 2.2 - (y / H) * 5;
      const i = (y * W + x) * 4; d[i] = v * .93; d[i + 1] = v * .96; d[i + 2] = v * 1.02 + 2; d[i + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  // height: brushed grain
  const himg = hx.createImageData(W / 2, H / 2), hd = himg.data;
  for (let y = 0; y < H / 2; y++) { let s = 0, l = 0; for (let x = 0; x < W / 2; x++) { if (l-- <= 0) { s = rnd() * 12; l = 20 + rnd() * 300; } const v = 128 + s - 6; const i = (y * W / 2 + x) * 4; hd[i] = hd[i + 1] = hd[i + 2] = v; hd[i + 3] = 255; } }
  hx.putImageData(himg, 0, 0);
  ox.fillStyle = 'rgb(0,105,255)'; ox.fillRect(0, 0, W / 2, H / 2);   // roughness .41, metal 1

  const P = v => v * K;
  const engrave = (txt, x, y, size, { align = 'center', weight = 500, color = '#e9e9e6', stretch = 'condensed', spacing = .06, base = 'middle' } = {}) => {
    for (const [c, s, fill] of [[cx, 1, color], [hx, .5, '#3a3a3a'], [ox, .5, 'rgb(0,150,0)']]) {
      c.save(); c.font = `${weight} ${P(size) * s}px ${FONT_UI}`; try { c.fontStretch = stretch; c.letterSpacing = (P(size) * s * spacing) + 'px'; } catch (e) { }
      c.textAlign = align; c.textBaseline = base; c.fillStyle = fill; c.fillText(txt, P(x) * s, P(y) * s); c.restore();
    }
  };
  const recess = (shape, x, y, a, b, depth = 1) => {   // dark gap around a control + bevel light at the lower edge
    for (const [c, s] of [[cx, 1], [hx, .5]]) {
      c.save(); c.beginPath();
      if (shape === 'circle') c.arc(P(x) * s, P(y) * s, P(a) * s, 0, 7); else roundRect(c, P(x - a / 2) * s, P(y - b / 2) * s, P(a) * s, P(b) * s, P(1.2) * s);
      if (c === cx) {
        const g = c.createLinearGradient(0, P(y - (b || a)) * s, 0, P(y + (b || a)) * s); g.addColorStop(0, '#060607'); g.addColorStop(1, '#16171a');
        c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = P(.35); c.stroke();
      } else { c.fillStyle = `rgb(${128 - 70 * depth},${128 - 70 * depth},${128 - 70 * depth})`; c.fill(); }
      c.restore();
    }
  };
  const frame = (x, y, w, h, title) => {
    cx.save(); cx.strokeStyle = 'rgba(200,205,212,.28)'; cx.lineWidth = P(.3); roundRect(cx, P(x), P(y), P(w), P(h), P(2)); cx.stroke(); cx.restore();
    if (title) { const tw = title.length * 1.6 + 3; cx.save(); cx.fillStyle = '#2b2c30'; cx.fillRect(P(x + w / 2 - tw / 2), P(y - 1), P(tw), P(2)); cx.restore(); engrave(title, x + w / 2, y, 2.1, { color: '#b9bcc2', weight: 500 }); }
  };
  // group frames and titles
  frame(90.5, 102.5, 213, 12.5, 'BAND'); frame(90.5, 116, 213, 13, 'MODE'); frame(90.5, 129.5, 213, 40.5, 'FUNCTION');
  frame(4, 44, 84, 113);
  // logo
  for (const [c, s] of [[cx, 1]]) {
    c.save(); c.font = `italic 900 ${P(6.8)}px "Inter", ${FONT_UI}`; c.fillStyle = '#f1f1ee'; c.textBaseline = 'alphabetic'; c.fillText('HF-9000PH', P(28.5), P(14.5));
    c.font = `600 ${P(3)}px ${FONT_UI}`; try { c.letterSpacing = P(.5) + 'px'; } catch (e) { } c.fillStyle = '#c9a65a'; c.fillText('G4ADF', P(7), P(14.3)); c.restore();
  }
  engrave('UNIVERSAL HF TRANSCEIVER CONSOLE', 7, 18.6, 1.75, { align: 'left', color: '#aeb2b8', spacing: .18 });
  engrave('DESIGNED BY DJ0CU', 197, 172, 1.7, { color: '#9da1a8', spacing: .2 });
  // power
  recess('circle', POWER.x, POWER.y, POWER.r + 1.3); engrave('POWER', POWER.x, POWER.y + POWER.r + 4, 2.8, { weight: 800, color: '#ffffff' });
  // speaker grille recess
  recess('rect', SPEAKER.x + SPEAKER.w / 2, SPEAKER.y + SPEAKER.h / 2, SPEAKER.w + 1.6, SPEAKER.h + 1.6, .5);
  // knobs: recesses, labels, scale dots
  const dots = (x, y, r) => { for (let i = 0; i <= 10; i++) { const a = (-150 + i * 30 - 90) * Math.PI / 180; cx.beginPath(); cx.arc(P(x + Math.cos(a) * r), P(y + Math.sin(a) * r), P(i % 5 ? .28 : .45), 0, 7); cx.fillStyle = '#d9dad8'; cx.fill(); } };
  for (const k of PAIRS) {
    const ky = k.t + KNOB_DY, sy = k.t + SLIDER_DY, L = SLIDER_LEN;
    // knob: recess, scale dots and its name in white above
    recess('circle', k.x, ky, KNOB_R * 1.2 + 1.3, null, .7); dots(k.x, ky, KNOB_R * 1.2 + 2.4);
    engrave(k.knob.label, k.x, k.t + 1, 3.4, { weight: 800, color: '#ffffff', spacing: .03 });
    // slider: a deep slot, tick marks underneath (long ones at the ends and the middle) and its name in amber
    recess('rect', k.x, sy, L + 4.2, 2.2, 1);
    for (let i = 0; i <= 10; i++) { const tx = k.x - L / 2 + i * L / 10, long = i % 5 === 0; cx.fillStyle = long ? '#d9dce1' : '#8f949b'; cx.fillRect(P(tx - .17), P(sy + 3.3), P(.34), P(long ? 1.4 : .8)); }
    engrave('–', k.x - L / 2 - 3.6, sy + .9, 3, { weight: 800, color: '#9a9da3' }); engrave('+', k.x + L / 2 + 3.6, sy + .9, 3, { weight: 800, color: '#9a9da3' });
    engrave(k.slider.label, k.x, sy - 5, 2.7, { weight: 800, color: '#ffc24a', spacing: .06 });
  }
  for (const k of SINGLE_KNOBS) { recess('circle', k.x, k.y, k.r + 1.4, null, .7); dots(k.x, k.y, k.r + 3); engrave(k.label, k.x, k.y - k.r - 5.6, 3.1, { weight: 800, color: '#ffffff' }); }
  recess('circle', VFO.x, VFO.y, VFO.r + 2.2, null, 1);
  for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2; cx.beginPath(); cx.moveTo(P(VFO.x + Math.cos(a) * (VFO.r + 3.4)), P(VFO.y + Math.sin(a) * (VFO.r + 3.4))); cx.lineTo(P(VFO.x + Math.cos(a) * (VFO.r + (i % 5 ? 4.4 : 5.4))), P(VFO.y + Math.sin(a) * (VFO.r + (i % 5 ? 4.4 : 5.4)))); cx.strokeStyle = 'rgba(220,222,220,.75)'; cx.lineWidth = P(.22); cx.stroke(); }
  engrave('MAIN DIAL', VFO.x - 23, VFO.y - VFO.r - 5, 2.8, { weight: 800, color: '#e8eaee', spacing: .12 });
  // buttons
  for (const b of BUTTONS) recess('rect', b.x, b.y, b.w + 1.4, b.h + 1.4, .8);
  recess('circle', PTT.x, PTT.y, PTT.r + 1.6, null, 1); engrave('PTT', PTT.x, PTT.y - PTT.r - 3.6, 3.1, { weight: 800, color: '#ffc24a' });
  engrave('TRANSMIT', 332.5, 156.5, 2.4, { weight: 800, color: '#ffc24a', spacing: .18 });
  // LEDs
  for (const l of LEDS) { recess('circle', l.x, l.y, 1.5, null, .5); engrave(l.label, l.x, l.y + 4.6, 2.5, { weight: 800, color: '#e8eaee' }); }
  // display and meter apertures (the 3D bezels sit on top)
  for (const r of [TFT, METER]) recess('rect', r.x + r.w / 2, r.y + r.h / 2, r.w + 7, r.h + 7, 1);
  // sockets
  for (const s of SOCKETS) { recess('circle', s.x, s.y, s.r + 1.6, null, .8); engrave(s.label, s.x, s.y - s.r - 3.6, 2.6, { weight: 800, color: '#ffffff' }); }
  // fine engraved separation line under the logo
  cx.fillStyle = 'rgba(210,214,220,.22)'; cx.fillRect(P(7), P(20.6), P(78), P(.25));
  return { col, hgt, orm };
}
export function roundRect(c, x, y, w, h, r) { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

/** Diamond-knurled rubber: height map tiles around the knob grip. */
export function knurl(n = 512, count = 48) {
  const c = mk(n, n / 4), x = c.getContext('2d'), img = x.createImageData(n, n / 4), d = img.data;
  for (let j = 0; j < n / 4; j++) for (let i = 0; i < n; i++) {
    const u = i / n * count, v = j / (n / 4) * count / 4;
    const a = Math.abs(((u + v) % 1) - .5), b = Math.abs(((u - v + 100) % 1) - .5);
    const h = Math.min(a, b) * 2; const val = 60 + 160 * Math.min(1, h * 1.6) + (rnd() - .5) * 18; const k = (j * n + i) * 4; d[k] = d[k + 1] = d[k + 2] = val; d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
/** Spun (concentric) machining marks for knob caps; colour + height. */
export function spun(n = 512, dimple = null) {
  const c = mk(n, n), x = c.getContext('2d'), h = mk(n, n), hx = h.getContext('2d');
  const img = x.createImageData(n, n), d = img.data, himg = hx.createImageData(n, n), hd = himg.data;
  const ring = new Float32Array(n); for (let i = 0; i < n; i++) ring[i] = (rnd() - .5);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = i - n / 2, dy = j - n / 2, r = Math.hypot(dx, dy) / (n / 2), ri = Math.min(n - 1, Math.floor(r * n));
    let v = 150 + ring[ri] * 26 + Math.sin(r * 900) * 5, hv = 128 + ring[ri] * 40 + Math.sin(r * 900) * 18;
    if (r > .93) { v = 205 - (r - .93) * 900; hv = 128 - (r - .93) * 1400; }   // polished chamfer
    if (dimple) { const ddx = i / n - dimple[0], ddy = j / n - dimple[1], dr = Math.hypot(ddx, ddy) / dimple[2]; if (dr < 1) { hv -= (1 - dr * dr) * 110; v -= (1 - dr) * 26; } }
    const k = (j * n + i) * 4; d[k] = v * .97; d[k + 1] = v * .98; d[k + 2] = v; d[k + 3] = 255; hd[k] = hd[k + 1] = hd[k + 2] = Math.max(0, Math.min(255, hv)); hd[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); hx.putImageData(himg, 0, 0); return { col: c, hgt: h };
}
/** Graduated skirt (cylinder cap UVs: centre at 0.5, 0.5). */
export function skirt(n = 1024, ticks = 100) {
  const c = mk(n, n), x = c.getContext('2d'); const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); g.addColorStop(0, '#2a2b2e'); g.addColorStop(1, '#1c1d20'); x.fillStyle = g; x.fillRect(0, 0, n, n);
  x.strokeStyle = 'rgba(230,230,226,.85)';
  for (let i = 0; i < ticks; i++) { const a = i / ticks * Math.PI * 2, l = i % 10 === 0 ? .1 : i % 5 === 0 ? .07 : .045; x.lineWidth = i % 10 === 0 ? 3 : 1.6; x.beginPath(); x.moveTo(n / 2 + Math.cos(a) * n * .49, n / 2 + Math.sin(a) * n * .49); x.lineTo(n / 2 + Math.cos(a) * n * (.49 - l), n / 2 + Math.sin(a) * n * (.49 - l)); x.stroke(); }
  return c;
}
export function grille(w, h) {
  const K = 10, c = mk(w * K, h * K), x = c.getContext('2d'), hc = mk(w * K, h * K), hx = hc.getContext('2d');
  x.fillStyle = '#1d1e21'; x.fillRect(0, 0, c.width, c.height); hx.fillStyle = '#808080'; hx.fillRect(0, 0, c.width, c.height);
  for (let j = 0; j * 1.6 < h - 1; j++) for (let i = 0; i * 1.6 < w - 1; i++) {
    const px = (1.3 + i * 1.6 + (j % 2) * .8) * K, py = (1.2 + j * 1.6) * K; if (px > c.width - K) continue;
    x.beginPath(); x.arc(px, py, .55 * K, 0, 7); x.fillStyle = '#030303'; x.fill();
    hx.beginPath(); hx.arc(px, py, .55 * K, 0, 7); hx.fillStyle = '#101010'; hx.fill();
  }
  return { col: c, hgt: hc };
}
/** Button legend: white engraved text on a transparent background (used for both colour and backlight). */
export function legend(text, w, h, dim = false) {
  const K = 16, c = mk(Math.round(w * K), Math.round(h * K)), x = c.getContext('2d');
  let size = h * K * .5; x.font = `700 ${size}px ${FONT_UI}`;   // larger and bolder: easier to read on big monitors try { x.fontStretch = 'condensed'; } catch (e) { }
  while (x.measureText(text).width > c.width * .88 && size > 6) { size -= 1; x.font = `700 ${size}px ${FONT_UI}`; }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = dim ? 'rgba(255,255,255,.32)' : '#ffffff'; x.fillText(text, c.width / 2, c.height * .56);
  return c;
}
export function screwHead(n = 128) {
  const c = mk(n, n), x = c.getContext('2d'); const g = x.createRadialGradient(n * .4, n * .4, 2, n / 2, n / 2, n / 2); g.addColorStop(0, '#c8cacd'); g.addColorStop(1, '#55585d'); x.fillStyle = g; x.fillRect(0, 0, n, n);
  x.strokeStyle = '#0a0a0a'; x.lineWidth = n * .1; x.beginPath(); x.moveTo(n * .22, n / 2); x.lineTo(n * .78, n / 2); x.moveTo(n / 2, n * .22); x.lineTo(n / 2, n * .78); x.stroke(); return c;
}
export function woodDesk(n = 1024) {   // dark oiled walnut: long grain with fine pores
  const c = mk(n, n), x = c.getContext('2d'), img = x.createImageData(n, n), d = img.data;
  const rowN = new Float32Array(n); for (let j = 0; j < n; j++) rowN[j] = rnd();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const w = Math.sin(j / 9 + Math.sin(i / 160) * 2.2 + Math.sin(i / 47) * .5) * .5 + .5, g = .55 * w + .45 * rowN[(j + ((i / 90) | 0)) % n];
    const v = 22 + g * 22 + (rnd() - .5) * 5, k = (j * n + i) * 4; d[k] = v * 1.32; d[k + 1] = v * .92; d[k + 2] = v * .66; d[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); return c;
}
export function vents(w, h) {   // cabinet top: rows of ventilation slots
  const K = 4, c = mk(w * K, h * K), x = c.getContext('2d'); x.fillStyle = '#17181a'; x.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < 6; r++) for (let i = 0; i < 26; i++) { const sx = (w * .18 + i * (w * .64 / 26)) * K, sy = (h * .25 + r * h * .08) * K; x.fillStyle = '#030303'; roundRect(x, sx, sy, (w * .64 / 26 - 2.2) * K, 3 * K, 1.5 * K); x.fill(); }
  return c;
}
