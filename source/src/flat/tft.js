/* The display of the flat panel: the frequency, badges and mode list are page text (see panel.js);
   only the band scope and waterfall are drawn here, by the same code as the 3D panel's display. */
import { TFTRenderer as Base, THEMES } from '../ui/tft.js';
export class TFTRenderer extends Base {
  constructor(canvas, ctx) { super(canvas, ctx); this.scopeTop = 0; this.scopePad = 0; this.scopeFoot = 0; this.fontScale = 1.32; this.modeRects = []; }
  resize(w, h) { this.c.width = this.W = w; this.c.height = this.H = h; }
  draw() {
    const q = this.q, br = this.ctx.settings.get('bright'); q.globalAlpha = 1; q.fillStyle = '#020711'; q.fillRect(0, 0, this.W, this.H);
    if (!this.ctx.powered()) return;
    q.save(); this.spectrum(this.th, this.ctx.radio.state, br); q.restore();
  }
}
export { THEMES };
