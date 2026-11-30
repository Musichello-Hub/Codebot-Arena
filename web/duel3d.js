// 3D view of Duel matches. Purely visual: it reads replay frames and never touches the simulation,
// so it can use Math.sin and friends freely. Sim (x, y) maps to three.js (x, z); y is up.
import * as THREE from './vendor/three/three.module.js';
import { colors } from '../src/modes/duel.js';
import { camera as director, sparks as sparksAt } from '../src/duel-view.js';

const DEG = Math.PI / 180;

export function createView(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b0f14');
  scene.fog = new THREE.Fog('#0b0f14', 28, 60);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200);

  scene.add(new THREE.HemisphereLight('#c7d2fe', '#140d1c', 1.1));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(8, 20, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
  scene.add(sun);

  // ---- arena ----
  let arena = null, arenaR = 0;
  function buildArena(R) {
    if (arena) scene.remove(arena);
    arena = new THREE.Group();
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R * 0.97, 0.8, 96),
      new THREE.MeshStandardMaterial({ color: '#28313d', roughness: 0.85, metalness: 0.35 }),
    );
    floor.position.y = -0.4;
    floor.receiveShadow = true;
    const ring = (r, thick, color) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, thick, 8, 128), new THREE.MeshBasicMaterial({ color }));
      m.rotation.x = Math.PI / 2;
      m.position.y = 0.01;
      return m;
    };
    arena.add(floor, ring(R, 0.07, '#f59e0b'), ring(R / 3, 0.02, '#3b4656'), ring((2 * R) / 3, 0.02, '#3b4656'));
    scene.add(arena);
    arenaR = R;
  }

  // ---- robots, rebuilt only when their design changes ----
  const bots = [null, null];
  function buildRobot(lo, color) {
    const g = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.5 });
    const steel = new THREE.MeshStandardMaterial({ color: '#4b5563', roughness: 0.35, metalness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7, metalness: 0.6 });
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    const armor = lo?.armor ?? 2;
    const h = 0.3 + 0.05 * armor;
    add(new THREE.BoxGeometry(1.0, h, 0.9), paint, 0, h / 2 + 0.1, 0);
    if (armor) add(new THREE.BoxGeometry(0.75, 0.05 * armor, 0.7), dark, -0.05, h + 0.1 + 0.025 * armor, 0);
    for (const [x, z] of [[0.3, 0.5], [-0.3, 0.5], [0.3, -0.5], [-0.3, -0.5]]) {
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 18), dark, x, 0.2, z).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < (lo?.engine ?? 0); i++) { // one exhaust per engine point
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), steel, -0.6, 0.25 + 0.1 * i, 0.25 - 0.12 * i).rotation.z = Math.PI / 2;
    }
    const parts = { paint };
    if (lo?.weapon === 'saw') {
      parts.saw = add(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 12), steel, 0.7, h * 0.6 + 0.1, 0);
      parts.sawMat = parts.saw.material = steel.clone();
    } else if (lo?.weapon === 'cannon') {
      add(new THREE.BoxGeometry(0.35, 0.2, 0.35), dark, 0.05, h + 0.2, 0);
      add(new THREE.CylinderGeometry(0.08, 0.1, 0.75, 12), steel, 0.45, h + 0.22, 0).rotation.z = Math.PI / 2;
    } else if (lo?.weapon === 'flipper') {
      parts.flip = new THREE.Group();
      parts.flip.position.set(0.45, 0.12, 0);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.85), steel);
      plate.position.x = 0.27;
      plate.castShadow = true;
      parts.flip.add(plate);
      g.add(parts.flip);
    }
    parts.shield = new THREE.Mesh(
      new THREE.SphereGeometry(0.95, 24, 16),
      new THREE.MeshBasicMaterial({ color: '#a5f3fc', transparent: true, opacity: 0.25, depthWrite: false }),
    );
    parts.shield.position.y = 0.3;
    g.add(parts.shield);
    // health bar: sprites always face the camera; center.x = 0 anchors the fill on its left edge
    parts.barBg = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#111827', depthTest: false }));
    parts.bar = new THREE.Sprite(new THREE.SpriteMaterial({ color, depthTest: false }));
    parts.barBg.scale.set(1.3, 0.14, 1);
    parts.bar.center.set(0, 0.5);
    parts.hud = new THREE.Group(); // follows the robot but does not spin with it
    parts.hud.add(parts.barBg, parts.bar);
    g.userData = parts;
    return g;
  }

  // ---- shells and sparks ----
  const shellGeo = new THREE.SphereGeometry(0.13, 12, 8);
  const shellMat = new THREE.MeshBasicMaterial({ color: '#fde047' });
  const shells = [];
  const MAX_SPARKS = 400;
  const sparkPos = new Float32Array(MAX_SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: '#fbbf24', size: 0.16 }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  function render(frames, i) {
    const f = frames[i];
    if (arenaR !== f.arenaRadius) buildArena(f.arenaRadius);
    const fx = sparksAt(frames, i, MAX_SPARKS);
    const cam = director(frames, i, fx.shake);
    const yaw = cam.yaw; // camera orbit angle; screen-left on the ground is (-sin, cos)

    f.robots.forEach((r, p) => {
      const key = JSON.stringify(r.loadout);
      if (!bots[p] || bots[p].userData.key !== key) {
        if (bots[p]) scene.remove(bots[p], bots[p].userData.hud);
        bots[p] = buildRobot(r.loadout, colors[p]);
        bots[p].userData.key = key;
        scene.add(bots[p], bots[p].userData.hud);
      }
      const g = bots[p], u = g.userData;
      g.position.set(r.x, r.z, r.y);
      g.rotation.set(r.out ? r.z * 0.3 : 0, -r.heading * DEG, r.dead ? 0.25 : 0);
      u.paint.color.set(r.dead ? '#374151' : colors[p]);
      if (u.saw) {
        u.saw.rotation.y = r.firing ? f.tick * 1.3 : f.tick * 0.1;
        u.sawMat.emissive.set(r.firing ? '#7f1d1d' : '#000000');
      }
      if (u.flip) u.flip.rotation.z = r.flipAge < 8 ? Math.sin((r.flipAge / 8) * Math.PI) * 0.9 : 0;
      u.shield.visible = r.shield > 0;
      const pct = r.hpMax ? Math.max(0, r.hp / r.hpMax) : 1;
      u.hud.position.set(r.x, r.z + 1.6, r.y);
      u.bar.position.set(-Math.sin(yaw) * 0.65, 0, Math.cos(yaw) * 0.65);
      u.bar.scale.set(1.3 * pct, 0.1, 1);
      u.hud.visible = !r.out;
    });

    while (shells.length < f.projectiles.length) {
      const m = new THREE.Mesh(shellGeo, shellMat);
      shells.push(m);
      scene.add(m);
    }
    shells.forEach((m, k) => {
      const q = f.projectiles[k];
      m.visible = !!q;
      if (q) m.position.set(q.x, 0.55, q.y);
    });

    fx.points.forEach((p, n) => sparkPos.set(p, n * 3));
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
