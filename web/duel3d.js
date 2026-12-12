// 3D view of Duel matches and of the lab's robot. Purely visual: it reads designs and replay frames and
// never touches the simulation, so it can use Math.sin and friends freely. Sim (x, y) maps to three.js (x, z).
import * as THREE from './vendor/three/three.module.js';
import { colors } from '../src/modes/duel.js';
import { camera as director, sparks as sparksAt, designOf, shape, plateAngle, MATERIAL_COLORS } from '../src/duel-view.js';

const DEG = Math.PI / 180;
const BROKEN = new THREE.Color('#450a0a');

/** A robot as a three.js group, built from its design. update(r, tick) poses it from a replay frame. */
export function buildRobot(design, color) {
  const s = shape(design);
  const outer = new THREE.Group(), body = new THREE.Group(); // outer: position and heading; body: pitch and flips
  outer.add(body);
  const mats = {
    body: new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.4 }),
    dark: new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.8, metalness: 0.3 }),
    weapon: new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.25, metalness: 0.95 }),
  };
  const mat = (c, own) => {
    if (mats[c] && !own) return mats[c];
    const poly = c === 'polycarbonate';
    return new THREE.MeshStandardMaterial({
      color: MATERIAL_COLORS[c] ?? '#9ca3af', roughness: c === 'uhmw' ? 0.7 : 0.35, metalness: c === 'uhmw' || poly ? 0.05 : 0.85,
      transparent: poly, opacity: poly ? 0.55 : 1,
    });
  };
  const mesh = (geo, m, x, y, z, parent = body) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y - s.yc, z);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const faces = {}, anim = {};
  for (const q of s.parts) {
    if (q.k === 'box') {
      const [x0, x1, y0, y1, z0, z1] = q.b;
      const o = mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat(q.c, !!q.face), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      if (q.face) faces[q.face] = { mat: o.material, base: o.material.color.clone() };
    } else if (q.k === 'cyl') {
      const geo = new THREE.CylinderGeometry(q.r, q.r, 2 * q.h, q.spin ? 40 : 20);
      if (q.spin === 'bar') { // the bar itself, and a disc of blur that shows up with speed
        const hub = new THREE.Group();
        hub.position.set(q.at[0], q.at[1] - s.yc, q.at[2]);
        body.add(hub);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * q.r, 2 * q.h, 0.05), mats.weapon);
        bar.castShadow = true;
        hub.add(bar);
        const blur = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#e5e7eb', transparent: true, opacity: 0, depthWrite: false }));
        hub.add(blur);
        anim.spin = { o: hub, axis: 'y', blur };
      } else {
        const o = mesh(geo, mat(q.c), ...q.at);
        if (q.axis === 'z') o.rotation.x = Math.PI / 2;
        if (q.spin) {
          const hub = new THREE.Group();
          hub.position.copy(o.position);
          body.add(hub);
          o.position.set(0, 0, 0);
          hub.add(o);
          if (q.spin === 'drum') for (const a of [0, Math.PI]) { // two teeth
            const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 2 * q.h), mats.weapon);
            tooth.position.set(Math.cos(a) * q.r, Math.sin(a) * q.r, 0);
            hub.add(tooth);
          }
          anim.spin = { o: hub, axis: q.axis };
        }
      }
    } else if (q.k === 'wedge') {
      const dx = q.x1 - q.x0, dy = q.y1 - q.y0, len = Math.hypot(dx, dy);
      const o = mesh(new THREE.BoxGeometry(len, 0.004, 2 * q.w), mat(q.c), (q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 0);
      o.rotation.z = Math.atan2(-dy, dx);
    } else if (q.k === 'plate') {
      const hinge = new THREE.Group();
      hinge.position.set(q.hinge, q.y - s.yc, 0);
      body.add(hinge);
      const o = new THREE.Mesh(new THREE.BoxGeometry(q.x1 - q.hinge, q.t, 2 * q.w), mat(q.c));
      o.position.x = (q.x1 - q.hinge) / 2;
      o.castShadow = true;
      hinge.add(o);
      anim.plate = hinge;
    }
  }

  outer.userData = {
    shape: s, mats, faces,
    update(r) {
      outer.position.set(r.x, r.z + s.yc, r.y);
      outer.rotation.set(0, -Math.atan2(r.hy, r.hx), 0);
      body.rotation.z = ((r.pitch ?? 0) + (r.inverted ? 180 : 0)) * DEG;
      mats.body.color.set(r.dead || r.countedOut ? '#374151' : color);
      for (const [f, v] of Object.entries(faces)) v.mat.color.copy(v.base).lerp(BROKEN, 1 - (r.armor?.[f] ?? 100) / 100);
      if (anim.spin) {
        anim.spin.o.rotation[anim.spin.axis] = -(r.weaponAngle ?? 0);
        if (anim.spin.blur) anim.spin.blur.material.opacity = Math.min(0.35, (r.weaponRpm ?? 0) / 8000);
      }
      if (anim.plate) anim.plate.rotation.z = plateAngle(r.flipAge ?? 99) * DEG;
    },
  };
  return outer;
}

export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0f14');
  scene.fog = new THREE.Fog('#0b0f14', 16, 40);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.05, 100);

  scene.add(new THREE.HemisphereLight('#c7d2fe', '#140d1c', 1.1));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(8, 20, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  scene.add(sun);

  // ---- arena: a steel floor with no walls ----
  let arena = null, arenaR = 0;
  function buildArena(R) {
    if (arena) scene.remove(arena);
    arena = new THREE.Group();
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R * 0.97, 0.5, 96),
      new THREE.MeshStandardMaterial({ color: '#28313d', roughness: 0.8, metalness: 0.4 }),
    );
    floor.position.y = -0.25;
    floor.receiveShadow = true;
    const ring = (r, thick, color) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, thick, 8, 128), new THREE.MeshBasicMaterial({ color }));
      m.rotation.x = Math.PI / 2;
      m.position.y = 0.002;
      return m;
    };
    arena.add(floor, ring(R, 0.04, '#f59e0b'), ring(R / 3, 0.012, '#3b4656'), ring((2 * R) / 3, 0.012, '#3b4656'));
    scene.add(arena);
    arenaR = R;
  }

  // ---- robots, rebuilt only when their design changes ----
  const bots = [null, null], keys = [null, null];
  function hudFor(color) { // health bar: sprites always face the camera; center.x = 0 anchors the fill on its left
    const g = new THREE.Group();
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#111827', depthTest: false }));
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false }));
    bg.scale.set(0.5, 0.06, 1);
    bar.center.set(0, 0.5);
    g.add(bg, bar);
    g.userData.bar = bar;
    return g;
  }
  const huds = colors.map(hudFor);
  scene.add(...huds);

  const MAX_SPARKS = 400;
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: '#fbbf24', size: 0.05 }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  function render(frames, i) {
    const f = frames[i];
    if (arenaR !== f.arenaRadius) buildArena(f.arenaRadius);
    const fx = sparksAt(frames, i, MAX_SPARKS);
    const cam = director(frames, i, fx.shake);
    const yaw = cam.yaw; // camera orbit angle; screen-left on the ground is (-sin, cos)

    f.robots.forEach((r, p) => {
      const d = designOf(frames, p);
      if (keys[p] !== d) {
        if (bots[p]) scene.remove(bots[p]);
        bots[p] = d ? buildRobot(d, colors[p]) : null;
        keys[p] = d;
        if (bots[p]) scene.add(bots[p]);
      }
      const hud = huds[p];
      hud.visible = !!bots[p] && !r.out;
      if (!bots[p]) return;
      bots[p].userData.update(r);
      const pct = r.hpMax ? Math.max(0, r.hp / r.hpMax) : 1;
      hud.position.set(r.x, r.z + bots[p].userData.shape.top + 0.35, r.y);
      hud.userData.bar.position.set(-Math.sin(yaw) * 0.25, 0, Math.cos(yaw) * 0.25);
      hud.userData.bar.scale.set(0.5 * pct, 0.04, 1);
    });

    fx.points.forEach((pt, n) => sparkPos.set(pt, n * 3));
    sparkGeo.setDrawRange(0, fx.points.length);
    sparkGeo.attributes.position.needsUpdate = true;

    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h && (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || camera.aspect !== w / h)) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    camera.position.set(...cam.pos);
    camera.lookAt(...cam.target);
    renderer.render(scene, camera);
  }

  return { render };
}
