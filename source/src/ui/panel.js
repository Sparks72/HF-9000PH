/* ==========================================================================
   FrontPanelRenderer – the three-dimensional transceiver.
   Units: 1 world unit = 10 mm. The panel face lies in the z = 0 plane.
   Physically based materials, image-based lighting, soft shadows, MSAA and a
   very light bloom for LEDs. All controls are real geometry and are picked by ray casting.
   ========================================================================== */
import * as T from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { PANEL, PAIRS, KNOB_R, SLIDER_LEN, KNOB_DY, SLIDER_DY, SINGLE_KNOBS, VFO, BUTTONS, POWER, PTT, TFT, METER, LEDS, SPEAKER, SOCKETS, SCREWS } from './layout.js';
import { paintPanel, normalFrom, knurl, spun, skirt, grille, legend, screwHead, woodDesk, vents } from './textures.js';

const X = mm => (mm - PANEL.w / 2) / 10, Y = mm => (PANEL.h / 2 - mm) / 10, U = mm => mm / 10;
const canvasTex = (c, srgb = true, rep) => { const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t; };

export class FrontPanel {
  constructor(container, opts) {
    this.opts = opts; this.container = container;
    const r = this.renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.test });
    this.quality = 0; r.setPixelRatio(Math.max(1, Math.min(1.5, window.devicePixelRatio || 1))); r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; this._sf = 0; container.appendChild(r.domElement);
    this.scene = new T.Scene();
    { const c = document.createElement('canvas'); c.width = 16; c.height = 512; const q = c.getContext('2d'), g = q.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, '#050506'); g.addColorStop(.55, '#0d0b0a'); g.addColorStop(1, '#1a1410'); q.fillStyle = g; q.fillRect(0, 0, 16, 512); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; this.scene.background = t; }
    this.camera = new T.PerspectiveCamera(16, 1, 1, 400);
    const pm = new T.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(r), .04).texture; this.scene.environmentIntensity = .9; pm.dispose();
    this.pick = []; this.knobs = {}; this.buttons = {}; this.leds = {};
    this.buildLights(); this.buildCabinet(); this.buildPanel(); this.buildControls(); this.buildDisplays();
    const rt = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType, samples: Math.min(4, r.capabilities.maxSamples || 0) }); this.rt = rt;
    this.composer = new EffectComposer(r, rt); this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new T.Vector2(256, 256), .22, .35, .92); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.fit(); addEventListener('resize', () => this.fit());
  }
  /* ---------------- lighting and surroundings ---------------- */
  buildLights() {
    const s = this.scene;
    s.add(new T.HemisphereLight(0xdfe6ff, 0x1a1410, .25));
    const key = this.key = new T.DirectionalLight(0xfff4e8, 2.4); key.position.set(-14, 22, 30); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -30, right: 30, top: 16, bottom: -16, near: 5, far: 90 }); key.shadow.bias = -.0002; key.shadow.normalBias = .02; key.shadow.radius = 4;
    s.add(key);
    const rim = new T.DirectionalLight(0xc8d6ff, .55); rim.position.set(20, 6, 12); s.add(rim);
  }
  buildCabinet() {
    const s = this.scene, W = U(PANEL.w), H = U(PANEL.h);
    const anod = new T.MeshPhysicalMaterial({ color: 0x0d0e10, metalness: .55, roughness: .42, clearcoat: .25, clearcoatRoughness: .5 });
    const ventTex = canvasTex(vents(456, 330));
    const top = new T.MeshPhysicalMaterial({ map: ventTex, color: 0xffffff, metalness: .5, roughness: .5 });
    const cab = new T.Mesh(new RoundedBoxGeometry(W + 1.6, H + 1.6, 33, 4, .5), [anod, anod, top, anod, anod, anod]);
    cab.position.set(0, 0, -16.5 - .25); cab.castShadow = true; cab.receiveShadow = true; s.add(cab);   // front of the cabinet sits just behind the panel
    // front handles
    const hmat = new T.MeshPhysicalMaterial({ color: 0x1a1b1e, metalness: .8, roughness: .28, clearcoat: .6 });
    for (const sx of [-1, 1]) {
      const path = new T.CatmullRomCurve3([new T.Vector3(0, -6.2, -.2), new T.Vector3(0, -6.2, 1.9), new T.Vector3(0, -5.2, 2.4), new T.Vector3(0, 5.2, 2.4), new T.Vector3(0, 6.2, 1.9), new T.Vector3(0, 6.2, -.2)], false, 'catmullrom', .2);
      const hnd = new T.Mesh(new T.TubeGeometry(path, 80, .42, 20), hmat); hnd.position.set(sx * (W / 2 + .45), 0, 0); hnd.castShadow = true; s.add(hnd);
    }
    // desk
    const wood = canvasTex(woodDesk(), true, [3, 2]);
    const desk = new T.Mesh(new T.PlaneGeometry(220, 120), new T.MeshPhysicalMaterial({ map: wood, color: 0x8a7a6a, roughness: .6, clearcoat: .4, clearcoatRoughness: .35 }));
    desk.rotation.x = -Math.PI / 2; desk.position.set(0, -H / 2 - 1.3, -20); desk.receiveShadow = true; s.add(desk);
    for (const fx of [-1, 1]) for (const fz of [-1, 1]) { const f = new T.Mesh(new T.CylinderGeometry(.9, 1, .5, 24), new T.MeshStandardMaterial({ color: 0x111111, roughness: .8 })); f.position.set(fx * (W / 2 - 3), -H / 2 - 1.05, fz < 0 ? -30 : -2.5); f.castShadow = true; f.receiveShadow = true; s.add(f); }   // top of the foot meets the cabinet's underside
  }
  buildPanel() {
    const { col, hgt, orm } = paintPanel();
    const W = U(PANEL.w), H = U(PANEL.h);
    this.panelMat = new T.MeshPhysicalMaterial({
      map: canvasTex(col), normalMap: canvasTex(normalFrom(hgt, 1.6), false), normalScale: new T.Vector2(.9, .9),
      roughnessMap: canvasTex(orm, false), metalnessMap: canvasTex(orm, false), roughness: 1, metalness: .85,
      clearcoat: .12, clearcoatRoughness: .4,
    });
    const face = new T.Mesh(new T.PlaneGeometry(W, H), this.panelMat); face.receiveShadow = true; this.scene.add(face);
    const body = new T.Mesh(new RoundedBoxGeometry(W + .02, H + .02, .4, 3, .06), new T.MeshStandardMaterial({ color: 0x1c1d20, metalness: .8, roughness: .4 })); body.position.z = -.205; this.scene.add(body);
    // screws
    const sh = canvasTex(screwHead()); const smat = new T.MeshStandardMaterial({ map: sh, metalness: .9, roughness: .35 });
    for (const [x, y] of SCREWS) { const m = new T.Mesh(new T.CylinderGeometry(.16, .17, .06, 24), [new T.MeshStandardMaterial({ color: 0x666a70, metalness: .9, roughness: .4 }), smat, smat]); m.rotation.x = Math.PI / 2; m.position.set(X(x), Y(y), .02); this.scene.add(m); }
    // speaker grille
    const g = grille(SPEAKER.w, SPEAKER.h);
    const gm = new T.Mesh(new T.PlaneGeometry(U(SPEAKER.w), U(SPEAKER.h)), new T.MeshStandardMaterial({ map: canvasTex(g.col), normalMap: canvasTex(normalFrom(g.hgt, 3), false), metalness: .6, roughness: .5 }));
    gm.position.set(X(SPEAKER.x + SPEAKER.w / 2), Y(SPEAKER.y + SPEAKER.h / 2), .004); this.scene.add(gm);
    // sockets
    const chrome = this.chrome = new T.MeshPhysicalMaterial({ color: 0xe8e9eb, metalness: 1, roughness: .12 });
    const black = new T.MeshStandardMaterial({ color: 0x050505, roughness: .9 });
    for (const s of SOCKETS) {
      const grp = new T.Group(); grp.position.set(X(s.x), Y(s.y), 0); this.scene.add(grp);
      const ring = new T.Mesh(new T.CylinderGeometry(U(s.r), U(s.r) * 1.04, .35, 40, 1, true), chrome); ring.rotation.x = Math.PI / 2; ring.position.z = .17; grp.add(ring);
      const face = new T.Mesh(new T.RingGeometry(U(s.r) * .55, U(s.r), 40), chrome); face.position.z = .35; grp.add(face);
      const hole = new T.Mesh(new T.CircleGeometry(U(s.r) * .56, 32), black); hole.position.z = .2; grp.add(hole);
      if (s.id === 'mic') for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const pin = new T.Mesh(new T.CylinderGeometry(.035, .035, .25, 8), chrome); pin.rotation.x = Math.PI / 2; pin.position.set(Math.cos(a) * U(s.r) * .33, Math.sin(a) * U(s.r) * .33, .25); grp.add(pin); }
    }
  }
  /* ---------------- knobs ---------------- */
  knob(id, x, y, r, h, opts = {}) {
    const grp = new T.Group(); grp.position.set(X(x), Y(y), 0); this.scene.add(grp);
    const rot = new T.Group(); grp.add(rot);   // rotating part (z axis)
    const R = U(r), Hh = U(h);
    const kn = this._knurl || (this._knurl = canvasTex(normalFrom(knurl(), 3), false));
    const kt = kn.clone(); kt.wrapS = kt.wrapT = T.RepeatWrapping; kt.repeat.set(opts.knurlRepeat || 1, 1); kt.needsUpdate = true;
    const rubber = new T.MeshPhysicalMaterial({ color: opts.ring ? 0x2a2b2e : 0x141416, roughness: opts.ring ? .5 : .78, metalness: opts.ring ? .6 : 0, normalMap: kt, normalScale: new T.Vector2(1.2, 1.2), sheen: opts.ring ? 0 : .3 });
    const sp = opts.dimple ? spun(1024, opts.dimple) : (this._spun || (this._spun = spun(512)));
    const capMat = new T.MeshPhysicalMaterial({ map: canvasTex(sp.col), normalMap: canvasTex(normalFrom(sp.hgt, 2.2), false), metalness: 1, roughness: .26, color: opts.capColor || 0xd8dadd, clearcoat: .2 });
    const sideMat = new T.MeshPhysicalMaterial({ color: 0xbfc2c6, metalness: 1, roughness: .2 });
    let body;
    if (opts.ringInner) {   // outer ring of a concentric pair: a tube with a flat top
      const shape = new T.Shape(); shape.absarc(0, 0, R, 0, Math.PI * 2, false); const hole = new T.Path(); hole.absarc(0, 0, U(opts.ringInner), 0, Math.PI * 2, true); shape.holes.push(hole);
      const g = new T.ExtrudeGeometry(shape, { depth: Hh, bevelEnabled: true, bevelThickness: .04, bevelSize: .04, bevelSegments: 3, curveSegments: 64 });
      body = new T.Mesh(g, [new T.MeshPhysicalMaterial({ color: 0x55585e, metalness: 1, roughness: .3 }), rubber]);
      g.groups.forEach(gr => gr.materialIndex = gr.materialIndex === 0 ? 0 : 1);
      body.castShadow = true; rot.add(body);
      const tick = new T.Mesh(new T.BoxGeometry(.05, U(r - opts.ringInner) * .7, .01), new T.MeshBasicMaterial({ color: 0xf0e2b8 })); tick.position.set(0, (R + U(opts.ringInner)) / 2, Hh + .045); rot.add(tick);
    } else {
      const side = new T.Mesh(new T.CylinderGeometry(R, R * 1.015, Hh, 96, 1, true), rubber); side.rotation.x = Math.PI / 2; side.position.z = Hh / 2; side.castShadow = true; rot.add(side);
      const top = new T.Mesh(new T.CircleGeometry(R * .985, 96), capMat); top.position.z = Hh + .002; rot.add(top);
      const lip = new T.Mesh(new T.TorusGeometry(R * .99, U(.16), 8, 96), new T.MeshPhysicalMaterial({ color: 0x8d9096, metalness: 1, roughness: .32 })); lip.position.z = Hh; rot.add(lip);
      if (opts.skirt) {
        const sk = new T.Mesh(new T.CylinderGeometry(R * opts.skirt, R * opts.skirt * 1.02, U(2.4), 96), [new T.MeshPhysicalMaterial({ color: 0x9a9da2, metalness: 1, roughness: .25 }), new T.MeshStandardMaterial({ map: canvasTex(skirt()), metalness: .7, roughness: .35 }), sideMat]);
        sk.rotation.x = Math.PI / 2; sk.position.z = U(1.2); sk.castShadow = true; rot.add(sk);
      }
      if (opts.index) { const tick = new T.Mesh(new T.BoxGeometry(.05, R * .5, .01), new T.MeshBasicMaterial({ color: 0xffffff })); tick.position.set(0, R * .55, Hh + .01); rot.add(tick); }
      body = side;
    }
    const k = { id, grp, rot, angle: 0, target: 0, x, y, r, h, opts };
    for (const m of rot.children) { m.userData.ctl = { type: 'knob', id }; this.pick.push(m); }
    this.knobs[id] = k; return k;
  }
  /** A horizontal fader: a metal rail in a dark slot and a ridged cap that slides along it (left = low). */
  slider(id, x, y, len) {
    const grp = new T.Group(); grp.position.set(X(x), Y(y), 0); this.scene.add(grp);
    const L = U(len);
    const rail = new T.Mesh(new T.BoxGeometry(L + U(1.5), U(.55), U(.25)), new T.MeshPhysicalMaterial({ color: 0x8b8f96, metalness: 1, roughness: .35 })); rail.position.z = U(.12); grp.add(rail);
    for (const sx of [-1, 1]) { const end = new T.Mesh(new T.CylinderGeometry(U(.45), U(.45), U(.5), 16), this.chrome); end.rotation.x = Math.PI / 2; end.position.set(sx * (L / 2 + U(1.2)), 0, U(.25)); grp.add(end); }
    const cap = new T.Group(); grp.add(cap);
    const stem = new T.Mesh(new T.BoxGeometry(U(1.2), U(1.2), U(1.6)), new T.MeshStandardMaterial({ color: 0x0c0c0d, roughness: .6 })); stem.position.z = U(.8); cap.add(stem);
    const body = new T.Mesh(new RoundedBoxGeometry(U(5), U(5.6), U(3.4), 4, U(.7)), new T.MeshPhysicalMaterial({ color: 0x1e1f23, roughness: .45, metalness: .1, clearcoat: .6, clearcoatRoughness: .3 }));
    body.position.z = U(1.6 + 1.7); body.castShadow = true; cap.add(body);
    const sp = this._spun || (this._spun = spun(512));
    const plate = new T.Mesh(new RoundedBoxGeometry(U(4.2), U(4.8), U(.4), 3, U(.18)), new T.MeshPhysicalMaterial({ map: canvasTex(sp.col), metalness: 1, roughness: .28, color: 0xc9ccd0 }));
    plate.position.z = U(1.6 + 3.4 + .1); cap.add(plate);
    const ridgeMat = new T.MeshStandardMaterial({ color: 0x17181b, roughness: .55 });
    for (const rx of [-1.45, -.8, .8, 1.45]) { const r = new T.Mesh(new T.BoxGeometry(U(.32), U(4.2), U(.32)), ridgeMat); r.position.set(U(rx), 0, U(1.6 + 3.4 + .4)); cap.add(r); }
    const idx = new T.Mesh(new T.BoxGeometry(U(.42), U(4.6), U(.1)), new T.MeshBasicMaterial({ color: 0xffffff })); idx.position.z = U(1.6 + 3.4 + .35); cap.add(idx);
    // an invisible strip over the whole slot so a click beside the cap is caught too
    const strip = new T.Mesh(new T.PlaneGeometry(L + U(6), U(6.4)), new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })); strip.position.z = U(.3); grp.add(strip);
    const k = { id, grp, rot: cap, angle: 0, target: 0, x, y, r: len / 2, h: 5, opts: {}, slider: true, len,
      // the knob's angle convention (−150° … +150°) is kept, so every control is driven the same way
      apply: a => { const f = Math.min(1, Math.max(0, (150 - a * 180 / Math.PI) / 300)); cap.position.x = (f - .5) * L; } };
    for (const m of [...cap.children]) { m.userData.ctl = { type: 'knob', id, part: 'cap' }; this.pick.push(m); }
    strip.userData.ctl = { type: 'knob', id, part: 'slot' }; this.pick.push(strip);
    k.apply(0); this.knobs[id] = k; return k;
  }
  /* ---------------- buttons ---------------- */
  button(b) {
    const grp = new T.Group(); grp.position.set(X(b.x), Y(b.y), 0); this.scene.add(grp);
    const w = U(b.w), h = U(b.h);
    const base = b.kind === 'stop' ? 0x5a1414 : b.kind === 'tx' ? 0x3a2a12 : 0x2a2b2f;
    const mat = new T.MeshPhysicalMaterial({ color: base, roughness: .42, metalness: .15, clearcoat: .5, clearcoatRoughness: .3 });
    const cap = new T.Mesh(new RoundedBoxGeometry(w, h, .32, 3, .07), mat); cap.position.z = .16; cap.castShadow = true; grp.add(cap);
    const lg = legend(b.label, b.w, b.h), tex = canvasTex(lg);
    const lmat = new T.MeshStandardMaterial({ map: tex, transparent: true, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .0, roughness: .5, metalness: 0, color: 0xdcdcdc, depthWrite: false });
    const lbl = new T.Mesh(new T.PlaneGeometry(w * .96, h * .96), lmat); lbl.position.z = .325; grp.add(lbl);
    const ledMat = new T.MeshBasicMaterial({ color: 0x150c02 });
    const led = new T.Mesh(new T.PlaneGeometry(w * .42, U(.55)), ledMat); led.position.set(0, h * .34, .326); grp.add(led);
    const o = { b, grp, cap, mat, lmat, ledMat, led, press: 0, on: false, enabled: true, color: 0xffa630 };
    cap.userData.ctl = lbl.userData.ctl = { type: 'button', id: b.id }; this.pick.push(cap, lbl);
    this.buttons[b.id] = o; return o;
  }
  roundButton(id, x, y, r, label) {
    const grp = new T.Group(); grp.position.set(X(x), Y(y), 0); this.scene.add(grp);
    const mat = new T.MeshPhysicalMaterial({ color: 0x232427, roughness: .35, metalness: .3, clearcoat: .7 });
    const cap = new T.Mesh(new T.CylinderGeometry(U(r) * .82, U(r) * .86, .45, 64), mat); cap.rotation.x = Math.PI / 2; cap.position.z = .23; cap.castShadow = true; grp.add(cap);
    const ringMat = new T.MeshBasicMaterial({ color: 0x103010 });
    const ring = new T.Mesh(new T.RingGeometry(U(r) * .86, U(r) * 1.0, 64), ringMat); ring.position.z = .02; grp.add(ring);
    const lt = canvasTex(legend(label, r * 2, r * 1.2));
    const lbl = new T.Mesh(new T.PlaneGeometry(U(r) * 1.5, U(r) * .9), new T.MeshBasicMaterial({ map: lt, transparent: true, color: 0xd8d8d8 })); lbl.position.z = .456; grp.add(lbl);
    cap.userData.ctl = lbl.userData.ctl = { type: 'button', id }; this.pick.push(cap, lbl);
    const o = { b: { id }, grp, cap, mat, ringMat, press: 0, on: false, enabled: true, round: true };
    this.buttons[id] = o; return o;
  }
  buildControls() {
    for (const c of PAIRS) {
      this.knob(c.knob.id, c.x, c.t + KNOB_DY, KNOB_R, 8.5, { index: true, knurlRepeat: 2, skirt: 1.2 });
      this.slider(c.slider.id, c.x, c.t + SLIDER_DY, SLIDER_LEN);
    }
    for (const k of SINGLE_KNOBS) this.knob(k.id, k.x, k.y, k.r, 8, { index: true, knurlRepeat: 2, skirt: 1.18 });
    this.vfo = this.knob('vfo', VFO.x, VFO.y, VFO.r * .86, 15, { knurlRepeat: 7, skirt: 1.13, dimple: [.72, .3, .1], capColor: 0xc9ccd0 });
    for (const b of BUTTONS) this.button(b);
    this.roundButton('power', POWER.x, POWER.y, POWER.r, 'I/O');
    this.roundButton('ptt', PTT.x, PTT.y, PTT.r, 'PTT');
    for (const l of LEDS) {
      const m = new T.Mesh(new T.SphereGeometry(U(1.1), 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshBasicMaterial({ color: 0x0a0a0a })); m.rotation.x = Math.PI / 2; m.position.set(X(l.x), Y(l.y), 0); this.scene.add(m);
      this.leds[l.id] = m.material;
      // an invisible, larger target round the lamp and its name, so the pointer can find it for the tip
      const hitM = new T.Mesh(new T.PlaneGeometry(U(14), U(9)), new T.MeshBasicMaterial({ visible: false })); hitM.position.set(X(l.x), Y(l.y + 2.5), .02); hitM.userData.ctl = { type: 'led', id: l.id }; this.scene.add(hitM); this.pick.push(hitM);
    }
  }
  /* ---------------- display and meter ---------------- */
  bezel(r, depth, color = 0x0c0c0e) {
    const pad = 3.2, shape = new T.Shape(); const w = r.w + pad * 2, h = r.h + pad * 2;
    shape.moveTo(-U(w) / 2, -U(h) / 2); shape.lineTo(U(w) / 2, -U(h) / 2); shape.lineTo(U(w) / 2, U(h) / 2); shape.lineTo(-U(w) / 2, U(h) / 2); shape.closePath();
    const hole = new T.Path(); hole.moveTo(-U(r.w) / 2, -U(r.h) / 2); hole.lineTo(-U(r.w) / 2, U(r.h) / 2); hole.lineTo(U(r.w) / 2, U(r.h) / 2); hole.lineTo(U(r.w) / 2, -U(r.h) / 2); hole.closePath(); shape.holes.push(hole);
    const g = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .06, bevelSize: .08, bevelSegments: 4 });
    const m = new T.Mesh(g, new T.MeshPhysicalMaterial({ color, roughness: .3, metalness: .4, clearcoat: .8, clearcoatRoughness: .2 }));
    m.position.set(X(r.x + r.w / 2), Y(r.y + r.h / 2), 0); m.castShadow = true; m.receiveShadow = true; this.scene.add(m); return m;
  }
  glass(r, z, opacity = .06) {
    const g = new T.Mesh(new T.PlaneGeometry(U(r.w), U(r.h)), new T.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: .04, transparent: true, opacity, envMapIntensity: .7, depthWrite: false }));
    g.position.set(X(r.x + r.w / 2), Y(r.y + r.h / 2), z); this.scene.add(g); return g;
  }
  buildDisplays() {
    this.bezel(TFT, .35);
    this.tftCanvas = document.createElement('canvas'); this.tftCanvas.width = 1680; this.tftCanvas.height = Math.round(1680 * TFT.h / TFT.w);
    this.tftTex = canvasTex(this.tftCanvas); this.tftTex.minFilter = T.LinearFilter; this.tftTex.generateMipmaps = false;
    this.tftMat = new T.MeshBasicMaterial({ map: this.tftTex, toneMapped: false });
    const tft = new T.Mesh(new T.PlaneGeometry(U(TFT.w), U(TFT.h)), this.tftMat); tft.position.set(X(TFT.x + TFT.w / 2), Y(TFT.y + TFT.h / 2), .02);
    tft.userData.ctl = { type: 'tft' }; this.pick.push(tft); this.scene.add(tft); this.tftMesh = tft;
    this.glass(TFT, .3, .022);
    this.bezel(METER, .35, 0x101012);
    this.meterCanvas = document.createElement('canvas'); this.meterCanvas.width = 1220; this.meterCanvas.height = 520;
    this.meterTex = canvasTex(this.meterCanvas);
    this.meterMat = new T.MeshBasicMaterial({ map: this.meterTex, toneMapped: false });
    const mf = new T.Mesh(new T.PlaneGeometry(U(METER.w), U(METER.h)), this.meterMat); mf.position.set(X(METER.x + METER.w / 2), Y(METER.y + METER.h / 2), .02);
    mf.userData.ctl = { type: 'meter' }; this.pick.push(mf); this.scene.add(mf); this.meterMesh = mf;
    this.glass(METER, .3, .07);
    this.makeOverlays();
  }
  /* ---------------- live screens (3.26) ----------------
     The display and the S-meter are shown as flat 2D pictures laid exactly over their windows in the 3D panel
     (the camera never moves), so the waterfall and the needle never force the whole 3D panel to be drawn again.
     The pictures let the pointer through: clicks still reach the 3D panel underneath, exactly as before. */
  makeOverlays() {
    this.overlays = [];
    for (const [mesh, cv, sheen] of [[this.tftMesh, this.tftCanvas, .07], [this.meterMesh, this.meterCanvas, .1]]) {
      const d = document.createElement('div'); d.className = 'liveScreen';
      d.style.cssText = `position:absolute;left:0;top:0;width:${cv.width}px;height:${cv.height}px;transform-origin:0 0;pointer-events:none;z-index:1;display:none`;
      cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block';
      const g = document.createElement('div');   // a faint glass sheen, as the 3D glass had
      g.style.cssText = `position:absolute;inset:0;background:linear-gradient(160deg, rgba(255,255,255,${sheen}) 0%, rgba(255,255,255,${sheen * .35}) 22%, rgba(255,255,255,0) 45%);mix-blend-mode:screen`;
      d.append(cv, g); this.container.appendChild(d); this.overlays.push({ d, mesh, w: cv.width, h: cv.height });
    }
    if (getComputedStyle(this.container).position === 'static') this.container.style.position = 'relative';
  }
  /** keeps the live screens on their windows when the panel moves on the page (loading screen gone, window resized, scrolled) */
  trackOverlays() {
    const el = this.renderer.domElement, cb = this.container.getBoundingClientRect(), b = el.getBoundingClientRect();
    const key = [b.left - cb.left, b.top - cb.top, b.width, b.height].map(Math.round).join(',');
    if (key !== this.ovKey) { this.ovKey = key; this.placeOverlays(); }
  }
  placeOverlays() {
    if (!this.overlays) return;
    const el = this.renderer.domElement, cb = this.container.getBoundingClientRect(), b = el.getBoundingClientRect(), v = new T.Vector3();
    this.scene.updateMatrixWorld(true); this.camera.updateMatrixWorld(true);   // the camera is not in the scene: bring it up to date before projecting
    for (const o of this.overlays) {
      const g = o.mesh.geometry.parameters, pts = [[-g.width / 2, g.height / 2], [g.width / 2, g.height / 2], [-g.width / 2, -g.height / 2], [g.width / 2, -g.height / 2]].map(([x, y]) => {
        o.mesh.localToWorld(v.set(x, y, 0)); v.project(this.camera); return [(v.x + 1) / 2 * b.width + b.left - cb.left, (1 - v.y) / 2 * b.height + b.top - cb.top]; });
      o.d.style.transform = matrix3d(o.w, o.h, pts); o.d.style.display = 'block';
    }
  }
  /* ---------------- camera: transceiver fills ~95 % of the width ---------------- */
  fit() {
    const w = this.container.clientWidth || innerWidth, h = this.container.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    const targetW = U(PANEL.w + 18) / .95, vfov = this.camera.fov * Math.PI / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    let dist = (targetW / 2) / Math.tan(hfov / 2);
    const needH = U(PANEL.h + 10) / .9; dist = Math.max(dist, (needH / 2) / Math.tan(vfov / 2));
    const elev = .085;
    this.camera.position.set(0, Math.sin(elev) * dist - .4, Math.cos(elev) * dist); this.camera.lookAt(0, -.35, 0); this.camera.updateProjectionMatrix();
    this.placeOverlays(); this.dirty = true; this.shadowN = 3;
  }
  /** Shadows only need redrawing when something moves (a knob turns, a button is pressed). */
  /** a short fingerprint of everything that can change on the 3D panel: the panel is drawn again only when it changes */
  signature() {
    const a = [this.quality];
    for (const k of Object.values(this.knobs)) a.push(Math.round(k.angle * 2000));
    for (const o of Object.values(this.buttons)) {
      a.push(Math.round(o.grp.position.z * 1000));
      if (o.ledMat) a.push(o.ledMat.color.getHex(), Math.round(o.lmat.emissiveIntensity * 100), o.lmat.emissive.getHex(), o.lmat.opacity);
      if (o.ringMat) a.push(o.ringMat.color.getHex());
    }
    for (const m of Object.values(this.leds)) a.push(m.color.getHex());
    return a.join(',');
  }
  render(moving) {
    if (this.shadowN > 0) { this.shadowN--; this.renderer.shadowMap.needsUpdate = true; }   // 3.26: shadows drawn once (start, resize), not every quarter second
    if (this.quality >= 2) { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera); } else this.composer.render();
  }
  /** Graphics quality: 0 high, 1 medium (lower resolution), 2 low (no glow pass, lowest resolution). */
  setQuality(q) {
    this.quality = q; const dpr = window.devicePixelRatio || 1;
    // never below one rendered pixel per screen pixel: lower than that blurs the button text (user report, 25" monitor)
    this.renderer.setPixelRatio([Math.max(1, Math.min(1.5, dpr)), Math.max(1, Math.min(1.15, dpr)), 1][q]);
    const n = q >= 2 ? 0 : Math.min(4, this.renderer.capabilities.maxSamples || 0);
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== n) { t.samples = n; t.dispose(); }
    this.fit();
  }
}

/* CSS matrix3d that maps a w × h box onto four screen points (top-left, top-right, bottom-left, bottom-right) */
function matrix3d(w, h, p) {
  const adj = m => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
  const mul = (a, b) => { const c = Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j]; c[3 * i + j] = s; } return c; };
  const mv = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  const basis = (x1, y1, x2, y2, x3, y3, x4, y4) => { const m = [x1, x2, x3, y1, y2, y3, 1, 1, 1], v = mv(adj(m), [x4, y4, 1]); return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]); };
  const s = basis(0, 0, w, 0, 0, h, w, h), d = basis(p[0][0], p[0][1], p[1][0], p[1][1], p[2][0], p[2][1], p[3][0], p[3][1]);
  const t = mul(d, adj(s)).map((x, i, a) => x / a[8]);
  return `matrix3d(${t[0]},${t[3]},0,${t[6]},${t[1]},${t[4]},0,${t[7]},0,0,1,0,${t[2]},${t[5]},0,${t[8]})`;
}
