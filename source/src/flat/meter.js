/* The cream-faced meter of V2.4: its scales and needle, driven by the HF-9000PH's own readings. */
import { MeterManager, METER_FNS, sPos, swrPos } from '../ui/meter.js';

const SWEEP = 1.48;   // radians, left to right
export class FlatMeter extends MeterManager {
  draw(fn, rd) {
    const g = this.q, s = this.ctx.settings, br = s.get('bright').meter;
    if (!this.ctx.powered()) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0d0c0a'; g.fillRect(0, 0, this.c.width, this.c.height); return; }
    if (s.get('meterStyle') === 'digital') { g.setTransform(1, 0, 0, 1, 0, 0); return this.drawDigital(fn, rd, br); }
    const key = fn + this.powerScale(); if (this.faceKey !== key) { this.face = this.paintFace(fn); this.faceKey = key; }
    g.setTransform(4, 0, 0, 4, 0, 0); g.drawImage(this.face, 0, 0, 304, 157);
    g.save(); g.translate(152, 206); g.rotate(((rd.na ? -.04 : this.pos) - .5) * SWEEP);
    g.shadowColor = '#39251dad'; g.shadowBlur = 6; g.shadowOffsetX = 8; g.shadowOffsetY = 6;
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
    const c = document.createElement('canvas'); c.width = 1216; c.height = 628; const g = c.getContext('2d'), ink = '#2e2920', red = '#aa2822';
    g.setTransform(4, 0, 0, 4, 0, 0);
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
