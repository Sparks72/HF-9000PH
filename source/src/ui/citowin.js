/* The CITO window. It is made once and then only hidden: what has arrived stays there, and it goes on listening. */
import { CITO_VERSION } from '../cito/version.js';
import { Windows } from './windows.js';
const KEY = 'hf9000ph-cito-window'; let frame = null, win = null;
const keep = () => { if (!win || win.hidden) return; try { localStorage.setItem(KEY, JSON.stringify({ x: win.offsetLeft, y: win.offsetTop, w: win.offsetWidth, h: win.offsetHeight })); } catch (e) { } };
function place() {
  /* the first time: beside TX ENABLE, PTT and STOP and below the upper half of the scope, so that these stay free for the mouse */
  const W = innerWidth, H = innerHeight, st = document.getElementById('stop'), sc = document.getElementById('scope'), sr = st && st.getBoundingClientRect(), cr = sc && sc.getBoundingClientRect(), x0 = Math.max(4, Math.min(W - 860, sr ? sr.right + 12 : (W - 1200) / 2)), y0 = Math.max(4, Math.min(H - 490, cr ? cr.top + cr.height * .52 : H * .4));
  const b = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } })(), w = Math.min(W - 8, Math.max(560, b ? b.w : Math.min(1500, W - x0 - 6))), h = Math.min(H - 8, Math.max(420, b ? b.h : H - y0 - 6));
  Object.assign(win.style, { width: w + 'px', height: h + 'px', left: Math.max(0, Math.min(W - w, b ? b.x : x0)) + 'px', top: Math.max(0, Math.min(H - 60, b ? b.y : y0)) + 'px' });   // at the bottom: the scope above it stays free for the mouse
}
function build(A) {
  const src = (globalThis.__hfText || {})['cito-src']; if (!src) return false;
  const css = document.createElement('style'); css.textContent = `#windows .win.citowin { transform: none; min-width: 540px; min-height: 400px; max-width: none; max-height: none; resize: both; overflow: hidden; } #windows .win.citowin[hidden] { display: none; } #windows .citowin .wh { padding: 3px 6px 3px 14px; } #windows .citowin .wh button.x { min-height: 0; min-width: 0; height: 34px; padding: 0 14px; font-size: 17px; line-height: 1; } #windows .citowin .wb { flex: 1; min-height: 0; padding: 0 6px 12px; overflow: hidden; } .citowin iframe { display: block; width: 100%; height: 100%; border: 0; border-radius: 6px; background: #111820; }`; document.head.append(css);
  win = A.win.frame('cito', `CITO ${CITO_VERSION}   ·   messages, pictures and files in short bursts`, '', 'citowin'); win.remove = () => { keep(); win.hidden = true; A.win.stack = A.win.stack.filter(x => x !== win); };   // closing only hides it
  A.win.stack = A.win.stack.filter(x => x !== win); win.hidden = true; globalThis.__hfCitoHost = A.cito;
  frame = document.createElement('iframe'); frame.title = 'Cito'; frame.allow = 'clipboard-write'; frame.onload = () => { A.cito.page = A.cito.page || null; A.cito.begin(); }; frame.srcdoc = src.replaceAll('<@@/', '</'); win.querySelector('.wb').append(frame);
  win.addEventListener('pointerdown', () => { frame.style.pointerEvents = 'none'; }); addEventListener('pointerup', () => { if (frame.style.pointerEvents) { frame.style.pointerEvents = ''; keep(); } });   // moving and resizing go on over the page inside
  A.cito.addEventListener('news', e => { if (win.hidden && A.cito.active) A.toast('CITO: ' + e.detail + '. Press CITO to see it.', 'info', 9000); });
  return true;
}
export function openCito(A) {
  if (!win && !build(A)) return A.toast('Cito is missing from this copy of the program', 'warn');
  if (win.hidden) { win.hidden = false; place(); } A.win.stack = A.win.stack.filter(x => x !== win); A.win.stack.push(win); win.style.zIndex = ++Windows.z; return win;
}
