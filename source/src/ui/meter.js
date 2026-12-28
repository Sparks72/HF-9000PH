/* ==========================================================================
   MeterManager – analogue moving-coil meter (cream face, black scales, red
   overload marks, damped needle with shadow) or a digital bar graph.
   Only genuine telemetry is shown when a radio is connected; anything the
   radio does not report is displayed as N/A. Nothing is ever simulated.
   ========================================================================== */
import { FONT_UI } from './textures.js';
import { clamp } from '../radio/common.js';

export const METER_FNS = [
  { id: 'S', label: 'S-METER', cap: 'meterS' }, { id: 'PO', label: 'RF POWER', cap: 'meterPo' }, { id: 'SWR', label: 'SWR', cap: 'meterSwr' }, { id: 'ALC', label: 'ALC', cap: 'meterAlc' },
  { id: 'COMP', label: 'COMPRESSION', cap: 'meterComp' }, { id: 'ID', label: 'DRAIN CURRENT', cap: 'meterId' }, { id: 'VD', label: 'SUPPLY VOLTAGE', cap: 'meterVd' }, { id: 'TEMP', label: 'TEMPERATURE', cap: 'meterTemp' },
];
const A0 = -48, A1 = 48;   // needle sweep in degrees

export class MeterManager {
  constructor(canvas, ctx) { this.c = canvas; this.q = canvas.getContext('2d'); this.ctx = ctx; this.pos = 0; this.vel = 0; this.peak = 0; this.face = null; this.faceKey = ''; }
  powerScale() { const p = this.ctx.radio.profile.caps.maxPower || 100, m = this.ctx.settings.get('maxPower') || p; return [5, 10, 15, 25, 50, 100, 150, 200].find(v => v >= Math.max(p, m)) || 200; }
  /** 4.23: what the meter shows now. The S-meter turns into the power meter while the radio transmits, and for a moment after (Morse: the needle stays between dots).
      Another reading that the operator has chosen stays as it is. */
  fnNow() {
    const s = this.ctx.settings, fn = s.get('meterFn'), r = this.ctx.radio, st = r.state, now = performance.now(); if (fn !== 'S' || !r.connected || !r.supports('meterPo')) { this.poT = 0; return fn; }
    if (st.tx) { if (!this.poT) this.poMax = null; this.poT = now; const p = st.po ?? null; if (p != null && (this.poMax == null || p >= this.poMax || now - this.poAt > 700)) { this.poMax = p; this.poAt = now; } } else if (this.poT && now - this.poT > 900) this.poT = 0;
    return this.poT ? 'PO' : 'S';
  }
  /** Current value of a function as { v: 0..1 needle position, text, na }. */
  reading(fn) {
    const r = this.ctx.radio, st = r.state;
    if (!r.connected) return { v: 0, text: 'NO RADIO', na: true };
    const cap = METER_FNS.find(f => f.id === fn).cap; if (!r.supports(cap)) return { v: 0, text: 'N/A', na: true };
    switch (fn) {
      case 'S': return st.sDb == null ? { v: 0, text: 'N/A', na: true } : { v: sPos(st.sDb), text: sText(st.sDb) + (r.profileId === 'ft710' || r.profileId.startsWith('qm') ? ' (approx.)' : '') };
      case 'PO': { const p = this.poT ? this.poMax : st.po; if (p != null) return { v: p / this.powerScale(), text: p.toFixed(p < 10 ? 1 : 0) + ' W' }; } if (st.poRaw != null) return { v: st.poRaw / 255, text: 'PO ' + st.poRaw + '/255 (uncal.)' }; break;
      case 'SWR': if (st.swr != null) return { v: swrPos(st.swr), text: 'SWR ' + st.swr.toFixed(2) }; if (st.swrRaw != null) return { v: st.swrRaw / 255, text: 'SWR ' + st.swrRaw + '/255 (uncal.)' }; break;
      case 'ALC': if (st.alc != null) return { v: clamp(st.alc, 0, 1), text: 'ALC ' + Math.round(st.alc * 100) + ' %' }; break;
      case 'COMP': if (st.comp != null) return { v: st.comp / 30, text: st.comp.toFixed(0) + ' dB' }; break;
      case 'ID': if (st.id != null) return { v: st.id / 25, text: st.id.toFixed(1) + ' A' }; break;
      case 'VD': if (st.vd != null) return { v: st.vd / 16, text: st.vd.toFixed(1) + ' V' }; break;
      case 'TEMP': if (st.temp != null) return { v: st.temp / 100, text: st.temp.toFixed(0) + ' °C' }; break;
    }
    return { v: 0, text: st.tx ? 'N/A' : 'N/A (RX)', na: true };
  }
  update(dt) {
    const s = this.ctx.settings, fn = this.fnNow(), rd = this.reading(fn), target = clamp(rd.v, 0, 1.08);
    const atk = s.get('meterAttack'), dec = s.get('meterDecay');
    const k = target > this.pos ? 900 * (1.2 - atk) ** -1.5 / 6 : 260 * (1.2 - dec) ** -1.2 / 6;   // spring constant
    const c = 2 * Math.sqrt(k) * .78;                                                                // slightly under-damped like a real movement
    for (let i = 0; i < 4; i++) { const h = dt / 4; this.vel += (k * (target - this.pos) - c * this.vel) * h; this.pos += this.vel * h; }
    this.pos = clamp(this.pos, -.02, 1.1); this.peak = Math.max(this.pos, this.peak - dt * .25);
    // 3.26: draw only when something on the meter changed (needle, peak, reading, power, settings) – a still meter costs nothing
    const key = [Math.round(this.pos * 2000), Math.round(this.peak * 500), fn, rd.label, rd.text, this.ctx.powered(), s.get('meterStyle'), s.get('theme'), JSON.stringify(s.get('bright'))].join('|');
    if (key !== this.drawKey) { this.drawKey = key; this.draw(fn, rd); }
  }
  draw(fn, rd) {
    const q = this.q, W = this.c.width, H = this.c.height, s = this.ctx.settings, br = s.get('bright').meter, powered = this.ctx.powered();
    if (!powered) { q.fillStyle = '#0d0c0a'; q.fillRect(0, 0, W, H); return; }
    if (s.get('meterStyle') === 'digital') return this.drawDigital(fn, rd, br);
    const key = fn + this.powerScale() + br + s.get('theme');
    if (this.faceKey !== key) { this.face = this.paintFace(fn, br); this.faceKey = key; }
    q.drawImage(this.face, 0, 0);
    // needle shadow then needle, pivot below the window
    const px = W / 2, py = H + 250, L = H + 178, a = (A0 + (A1 - A0) * this.pos) * Math.PI / 180;
    const tipX = px + Math.sin(a) * L, tipY = py - Math.cos(a) * L;
    q.save(); q.strokeStyle = 'rgba(40,25,10,.22)'; q.lineWidth = 5; q.filter = 'blur(2.5px)'; q.beginPath(); q.moveTo(px + 14, py); q.lineTo(tipX + 14, tipY + 9); q.stroke(); q.restore();
    q.save(); q.lineCap = 'round';
    q.strokeStyle = '#151515'; q.lineWidth = 3.2; q.beginPath(); q.moveTo(px, py); q.lineTo(px + Math.sin(a) * (L - 70), py - Math.cos(a) * (L - 70)); q.stroke();
    q.strokeStyle = '#b3120e'; q.lineWidth = 2.4; q.beginPath(); q.moveTo(px + Math.sin(a) * (L - 72), py - Math.cos(a) * (L - 72)); q.lineTo(tipX, tipY); q.stroke(); q.restore();
    // readout and labels
    q.font = `600 30px ${FONT_UI}`; q.fillStyle = rd.na ? '#8a7f6a' : '#2a2318'; q.textAlign = 'left'; q.fillText(rd.text, 26, H - 24);
    q.textAlign = 'right'; q.fillStyle = '#5a4c34'; q.font = `700 26px ${FONT_UI}`; q.fillText(METER_FNS.find(f => f.id === fn).label + '', W - 26, H - 24);
    // lamp falloff and glass
    const g = q.createRadialGradient(W / 2, -60, 40, W / 2, 80, W * .75); g.addColorStop(0, 'rgba(255,230,170,0)'); g.addColorStop(1, `rgba(20,12,4,${.55 - .25 * br})`); q.fillStyle = g; q.fillRect(0, 0, W, H);
  }
  paintFace(fn, br) {
    const c = document.createElement('canvas'); c.width = this.c.width; c.height = this.c.height; const q = c.getContext('2d'), W = c.width, H = c.height;
    const g = q.createRadialGradient(W / 2, H * .35, 50, W / 2, H * .5, W * .7); g.addColorStop(0, `rgb(${248 * br | 0},${236 * br | 0},${204 * br | 0})`); g.addColorStop(1, `rgb(${214 * br | 0},${196 * br | 0},${156 * br | 0})`);
    q.fillStyle = g; q.fillRect(0, 0, W, H);
    for (let i = 0; i < 3000; i++) { q.fillStyle = `rgba(90,70,40,${Math.random() * .035})`; q.fillRect(Math.random() * W, Math.random() * H, 2, 2); }
    const px = W / 2, py = H + 250;
    const arc = (r, f0, f1, col, w) => { q.beginPath(); q.arc(px, py, r, (-90 + A0 + (A1 - A0) * f0) * Math.PI / 180, (-90 + A0 + (A1 - A0) * f1) * Math.PI / 180); q.strokeStyle = col; q.lineWidth = w; q.stroke(); };
    const tick = (r, f, len, col, w, label, size = 24, out = true) => {
      const a = (A0 + (A1 - A0) * f) * Math.PI / 180, sx = px + Math.sin(a) * r, sy = py - Math.cos(a) * r;
      q.beginPath(); q.moveTo(sx, sy); q.lineTo(px + Math.sin(a) * (r + len), py - Math.cos(a) * (r + len)); q.strokeStyle = col; q.lineWidth = w; q.stroke();
      if (label != null) { q.save(); q.translate(px + Math.sin(a) * (r + (out ? len + 20 : -22)), py - Math.cos(a) * (r + (out ? len + 20 : -22))); q.rotate(a); q.font = `600 ${size}px ${FONT_UI}`; q.fillStyle = col; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(label, 0, 0); q.restore(); }
    };
    // S scale (top)
    const rS = H + 140; arc(rS, 0, sPos(0), '#1a1a1a', 3); arc(rS, sPos(0), 1, '#c0201a', 5);
    for (const [u, lab] of [[1, '1'], [3, '3'], [5, '5'], [7, '7'], [9, '9']]) tick(rS, sPos(-54 + u * 6), 16, '#1a1a1a', 2.4, lab, 30);
    for (const u of [2, 4, 6, 8]) tick(rS, sPos(-54 + u * 6), 9, '#1a1a1a', 1.6);
    for (const [db, lab] of [[10, '+10'], [20, '+20'], [30, '+30'], [40, '+40'], [50, '+50'], [60, '+60dB']]) tick(rS, sPos(db), 16, '#c0201a', 2.4, lab, db === 60 ? 22 : 24);
    q.font = `800 30px ${FONT_UI}`; q.fillStyle = '#1a1a1a'; q.textAlign = 'left'; q.fillText('S', 36, 60);
    // PO scale
    const rP = H + 82, ps = this.powerScale(); arc(rP, 0, 1, '#1a1a1a', 2);
    const pst = ps <= 15 ? 1 : ps <= 50 ? 5 : 25;
    for (let v = 0; v <= ps; v += pst) tick(rP, v / ps, -10, '#1a1a1a', 1.8, v % (pst * (ps <= 15 ? 1 : 2)) === 0 ? String(v) : null, 20, false);
    q.font = `800 22px ${FONT_UI}`; q.fillText('PO', 36, 118); q.font = `600 18px ${FONT_UI}`; q.fillText('W', W - 64, 118);
    // SWR scale
    const rW = H + 32; arc(rW, 0, swrPos(3), '#1a1a1a', 2); arc(rW, swrPos(3), 1, '#c0201a', 3.5);
    for (const v of [1, 1.5, 2, 3]) tick(rW, swrPos(v), -10, v >= 3 ? '#c0201a' : '#1a1a1a', 1.8, String(v), 20, false);
    tick(rW, 1, -10, '#c0201a', 1.8, '∞', 22, false);
    q.font = `800 22px ${FONT_UI}`; q.fillStyle = '#1a1a1a'; q.fillText('SWR', 30, 172);
    // fourth scale: the chosen auxiliary function
    const aux = { ALC: ['ALC', [[0, ''], [1, '']], 'zone'], COMP: ['COMP', [[0, '0'], [10 / 30, '10'], [20 / 30, '20'], [1, '30 dB']]], ID: ['ID', [[0, '0'], [.2, '5'], [.4, '10'], [.6, '15'], [.8, '20'], [1, '25 A']]], VD: ['VD', [[0, '0'], [5 / 16, '5'], [10 / 16, '10'], [13.8 / 16, '13.8'], [1, '16 V']]], TEMP: ['TEMP', [[0, '0'], [.25, '25'], [.5, '50'], [.75, '75'], [1, '100 °C']]] }[['ALC', 'COMP', 'ID', 'VD', 'TEMP'].includes(fn) ? fn : 'ALC'];
    const rA = H - 18; arc(rA, 0, 1, '#1a1a1a', 2);
    if (aux[2] === 'zone') { arc(rA - 6, 0, .5, 'rgba(20,20,20,.75)', 10); q.font = `700 18px ${FONT_UI}`; }
    else for (const [f, l] of aux[1]) tick(rA, f, -9, '#1a1a1a', 1.6, l, 18, false);
    q.font = `800 22px ${FONT_UI}`; q.fillStyle = '#1a1a1a'; q.fillText(aux[0], 30, 228);
    q.font = `italic 700 20px ${FONT_UI}`; q.fillStyle = 'rgba(60,45,25,.6)'; q.textAlign = 'center'; q.fillText('HF-9000PH', W / 2, H - 70);
    return c;
  }
  drawDigital(fn, rd, br) {
    const q = this.q, W = this.c.width, H = this.c.height;
    q.fillStyle = '#07090a'; q.fillRect(0, 0, W, H);
    const n = 40, x0 = 40, w = W - 80, segW = w / n;
    for (let i = 0; i < n; i++) {
      const f = (i + .5) / n, on = f <= this.pos, peak = Math.abs(f - this.peak) < 1 / n;
      const red = fn === 'S' ? f > sPos(0) : f > .8;
      q.fillStyle = on || peak ? (red ? `rgba(255,70,50,${br})` : `rgba(120,230,255,${br})`) : 'rgba(255,255,255,.05)';
      q.fillRect(x0 + i * segW + 2, 150, segW - 5, 120);
    }
    q.font = `700 30px ${FONT_UI}`; q.fillStyle = `rgba(200,240,255,${.6 + .4 * br})`; q.textAlign = 'left';
    q.fillText(METER_FNS.find(f => f.id === fn).label + '', x0, 100);
    q.font = `300 92px ${FONT_UI}`; q.textAlign = 'right'; q.fillText(rd.text, W - 40, 420);
    q.font = `600 22px ${FONT_UI}`; q.fillStyle = 'rgba(200,240,255,.5)'; q.textAlign = 'left';
    const labels = fn === 'S' ? [['1', sPos(-48)], ['5', sPos(-24)], ['9', sPos(0)], ['+20', sPos(20)], ['+40', sPos(40)], ['+60', sPos(60)]] : [['0', 0], ['¼', .25], ['½', .5], ['¾', .75], ['MAX', 1]];
    for (const [l, f] of labels) q.fillText(l, x0 + f * w - 8, 300);
  }
}
/** S-meter: S0 (−54 dB) at the left, S9 at 60 % of the sweep, S9+60 dB at full scale. */
export const sPos = db => db <= 0 ? clamp((db + 54) / 54, 0, 1) * .6 : .6 + clamp(db / 60, 0, 1.1) * .4;
export const sText = db => db <= 0 ? 'S' + Math.max(0, Math.round((db + 54) / 6)) : 'S9+' + Math.round(db) + ' dB';
export const swrPos = v => v <= 1 ? 0 : v >= 10 ? 1 : v <= 3 ? (v - 1) / 2 * .78 : .78 + (v - 3) / 7 * .22;
