/* ==========================================================================
   MiniDial – a small copy of the HF-9000PH main tuning dial for other pages.
   The same knob as the panel's VFO (knurled rubber grip, graduated metal skirt,
   spun-metal cap with a finger dimple), the same image-based lighting, on a
   round dark bezel with sixty ticks. It draws only when it is turned, so it
   costs nothing while it stands still.

   new MiniDial(element)   puts a canvas into the element (it fills it)
   dial.setAngle(degrees)  turns the knob (clockwise = positive, as a pointer drags)
   dial.setEnabled(bool)   dims it when the radio is not connected
   ========================================================================== */
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { normalFrom, knurl, spun, skirt } from './ui/textures.js';

const canvasTex = (c, srgb = true) => { const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };

/** The bezel: dark anodised disc, recess around the knob and sixty ticks (every fifth longer), as on the panel. */
function bezel(n = 1024) {
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), m = n / 2;
  const g = x.createRadialGradient(m, m * .8, 0, m, m, m); g.addColorStop(0, '#2c2e33'); g.addColorStop(1, '#17181b');
  x.fillStyle = g; x.beginPath(); x.arc(m, m, m, 0, 7); x.fill();
  // recess the knob sits in
  const rg = x.createLinearGradient(0, m * .2, 0, m * 1.8); rg.addColorStop(0, '#060607'); rg.addColorStop(1, '#16171a');
  x.fillStyle = rg; x.beginPath(); x.arc(m, m, m * .8, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = n * .004; x.stroke();
  x.strokeStyle = '#d9dce1';
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2, r0 = m * .84, r1 = m * (i % 5 ? .9 : .96);
    x.lineWidth = n * (i % 5 ? .005 : .008); x.beginPath(); x.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0); x.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); x.stroke();
  }
  x.strokeStyle = 'rgba(255,255,255,.12)'; x.lineWidth = n * .006; x.beginPath(); x.arc(m, m, m * .995, 0, 7); x.stroke();
  return c;
}

export class MiniDial {
  constructor(el) {
    this.el = el; this.angle = 0; this.enabled = true;
    const r = this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.setClearColor(0x000000, 0);
    Object.assign(r.domElement.style, { width: '100%', height: '100%', display: 'block', pointerEvents: 'none' });
    el.appendChild(r.domElement);
    const s = this.scene = new T.Scene();
    const pm = new T.PMREMGenerator(r); s.environment = pm.fromScene(new RoomEnvironment(r), .04).texture; s.environmentIntensity = .9; pm.dispose();
    // the panel's lights, scaled to the small scene (1 unit = 10 mm)
    s.add(new T.HemisphereLight(0xdfe6ff, 0x1a1410, .25));
    const key = new T.DirectionalLight(0xfff4e8, 2.4); key.position.set(-6, 9, 13); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 40 }); key.shadow.bias = -.0003; key.shadow.normalBias = .02; key.shadow.radius = 5;
    s.add(key);
    const rim = new T.DirectionalLight(0xc8d6ff, .55); rim.position.set(9, 3, 6); s.add(rim);
    // bezel disc
    const R = 2.84;   // knob radius as on the panel: 33 mm × 0.86
    const plate = new T.Mesh(new T.CircleGeometry(R * 1.5, 128), new T.MeshPhysicalMaterial({ map: canvasTex(bezel()), metalness: .55, roughness: .42, clearcoat: .25, clearcoatRoughness: .5 }));
    plate.receiveShadow = true; s.add(plate);
    // the knob: the panel's VFO, part for part
    const rot = this.rot = new T.Group(); s.add(rot);
    const Hh = 1.5;
    const kt = canvasTex(normalFrom(knurl(), 3), false); kt.wrapS = kt.wrapT = T.RepeatWrapping; kt.repeat.set(7, 1);
    const rubber = new T.MeshPhysicalMaterial({ color: 0x141416, roughness: .78, metalness: 0, normalMap: kt, normalScale: new T.Vector2(1.2, 1.2), sheen: .3 });
    const sp = spun(512, [.72, .3, .1]);   // the coarser machining marks: at this size the finer ones shimmer
    const capMat = new T.MeshPhysicalMaterial({ map: canvasTex(sp.col), normalMap: canvasTex(normalFrom(sp.hgt, 2.2), false), metalness: 1, roughness: .26, color: 0xc9ccd0, clearcoat: .2 });
    const side = new T.Mesh(new T.CylinderGeometry(R, R * 1.015, Hh, 128, 1, true), rubber); side.rotation.x = Math.PI / 2; side.position.z = Hh / 2; side.castShadow = true; rot.add(side);
    const top = new T.Mesh(new T.CircleGeometry(R * .985, 128), capMat); top.position.z = Hh + .002; rot.add(top);
    const lip = new T.Mesh(new T.TorusGeometry(R * .99, .016, 8, 128), new T.MeshPhysicalMaterial({ color: 0x8d9096, metalness: 1, roughness: .32 })); lip.position.z = Hh; rot.add(lip);
    const sk = new T.Mesh(new T.CylinderGeometry(R * 1.13, R * 1.13 * 1.02, .24, 128), [new T.MeshPhysicalMaterial({ color: 0x9a9da2, metalness: 1, roughness: .25 }), new T.MeshStandardMaterial({ map: canvasTex(skirt()), metalness: .7, roughness: .35 }), new T.MeshPhysicalMaterial({ color: 0xbfc2c6, metalness: 1, roughness: .2 })]);
    sk.rotation.x = Math.PI / 2; sk.position.z = .12; sk.castShadow = true; rot.add(sk);
    // seen from the front and a little below eye level, as on the panel
    this.camera = new T.PerspectiveCamera(22, 1, 1, 200);
    this.camera.position.set(0, -6, 21); this.camera.lookAt(0, -.25, .55);
    this.fit(); new ResizeObserver(() => this.fit()).observe(el);
  }
  fit() {
    const w = Math.max(32, this.el.clientWidth), h = Math.max(32, this.el.clientHeight);
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.draw();
  }
  /** degrees, clockwise as seen from the front (pointer-drag convention) */
  setAngle(deg) { if (deg === this.angle) return; this.angle = deg; this.draw(); }
  setEnabled(on) { on = !!on; if (on === this.enabled) return; this.enabled = on; this.renderer.toneMappingExposure = on ? 1 : .55; this.draw(); }
  draw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.rot.rotation.z = -this.angle * Math.PI / 180; this.renderer.render(this.scene, this.camera); });
  }
}
window.MiniDial = MiniDial;
