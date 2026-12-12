// Shared by the Duel views (three.js in web/duel3d.js, ASCII here, the lab's preview). Purely visual: reads
// designs and replay frames, never touches the simulation, so Math.sin and friends are fine.
// Robot space, in metres: x forward, y up (0 = floor), z to the right. Sim (x, y) maps to view (x, z).
const DEG = Math.PI / 180;

/** The design of player p in a replay (it is stored once, in frame 1). */
export const designOf = (frames, p) => frames[Math.min(1, frames.length - 1)]?.robots[p].design ?? null;

// cheap deterministic noise, so sparks and shake look the same every time you scrub to a tick
export const noise = (a, b, c) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

export const MATERIAL_COLORS = {
  steel: '#9ca3af', aluminium: '#d4d4d8', titanium: '#a8a29e', uhmw: '#f5f5f4', polycarbonate: '#bae6fd',
};

/**
 * The robot as simple solids, from its design. Parts:
 *   { k: 'box', b: [x0, x1, y0, y1, z0, z1], c }
 *   { k: 'cyl', axis: 'y' | 'z', at: [x, y, z], r, h (half length), c, spin?: 'bar' | 'disc' | 'drum' }
 *   { k: 'wedge', x0, x1, y0, y1, w (half width), c }       a ramp rising from x1 (tip, on the floor) to x0
 *   { k: 'plate', hinge, x1, y, t, w, c }                     the flipper: a plate hinged at x = hinge
 * c is 'body' (team color), 'dark', 'weapon' or a material name. yc is the height to pitch and flip around.
 */
export function shape(d) {
  const { length: L, width: W, height: H } = d.chassis;
  const r = d.drive.wheelDiameter / 2, yc = Math.max(r, H / 2 + 0.005);
  const y0 = yc - H / 2, y1 = yc + H / 2;
  const parts = [{ k: 'box', b: [-L / 2, L / 2, y0, y1, -W / 2, W / 2], c: 'body' }];
  const mm = f => Math.max(0.002, d.armor[f].thickness / 1000); // even 0 mm shows the bare wall
  const A = f => d.armor[f].material;
  parts.push(
    { k: 'box', b: [L / 2, L / 2 + mm('front'), y0, y1, -W / 2, W / 2], c: A('front'), face: 'front' },
    { k: 'box', b: [-L / 2 - mm('rear'), -L / 2, y0, y1, -W / 2, W / 2], c: A('rear'), face: 'rear' },
    { k: 'box', b: [-L / 2, L / 2, y0, y1, -W / 2 - mm('left'), -W / 2], c: A('left'), face: 'left' },
    { k: 'box', b: [-L / 2, L / 2, y0, y1, W / 2, W / 2 + mm('right')], c: A('right'), face: 'right' },
    { k: 'box', b: [-L / 2 + 0.02, L / 2 - 0.02, y1, y1 + mm('top'), -W / 2 + 0.02, W / 2 - 0.02], c: A('top'), face: 'top' },
  );
  // wheels: half in a well, half out, so you can see them
  const axles = d.drive.layout === '4wd' ? [L / 2 - r - 0.01, -(L / 2 - r - 0.01)] : [d.drive.wheelX];
  for (const x of axles) for (const s of [-1, 1]) parts.push({ k: 'cyl', axis: 'z', at: [x, r, s * W / 2], r, h: 0.018, c: 'dark' });
  if (d.drive.layout === '2wd') { // the skid at the other end
    const sx = d.drive.wheelX >= 0 ? -L / 2 + 0.03 : L / 2 - 0.03;
    parts.push({ k: 'box', b: [sx - 0.02, sx + 0.02, 0, y0 + 0.01, -0.03, 0.03], c: 'dark' });
  }
  if (d.wedge) parts.push({ k: 'wedge', x0: L / 2, x1: L / 2 + 0.08, y0: 0.003, y1: Math.min(y1, y0 + 0.06), w: W / 2, c: 'steel' });
  const wp = d.weapon;
  if (wp.type === 'spinner') {
    parts.push({ k: 'cyl', axis: 'y', at: [L / 2, y1 + 0.02, 0], r: wp.radius, h: 0.01, c: 'weapon', spin: wp.shape === 'bar' ? 'bar' : 'disc' });
    parts.push({ k: 'cyl', axis: 'y', at: [L / 2, y1 + 0.005, 0], r: 0.025, h: 0.012, c: 'dark' }); // the hub
  } else if (wp.type === 'drum') {
    parts.push({ k: 'cyl', axis: 'z', at: [L / 2 + wp.radius * 0.5, wp.radius + 0.008, 0], r: wp.radius, h: W * 0.4, c: 'weapon', spin: 'drum' });
  } else if (wp.type === 'flipper') {
    parts.push({ k: 'plate', hinge: L / 2 - 0.35 * L, x1: L / 2 + 0.03, y: y1 + 0.004, t: 0.006, w: W / 2 - 0.02, c: 'steel' });
  }
  return { parts, yc, L, W, H, top: y1 };
}

// pose of a robot in a frame: where its robot-space points go in view space (x, y up, z)
export function pose(r, yc) {
  const P = (r.pitch ?? 0) + (r.inverted ? 180 : 0); // upside down = half a turn about the axles
  const pc = Math.cos(P * DEG), ps = Math.sin(P * DEG), hx = r.hx, hy = r.hy;
  const rot = ([x, y, z]) => [x * pc - y * ps, x * ps + y * pc, z]; // nose up for positive pitch
  return {
    point: ([x, y, z]) => { const [a, b, c] = rot([x, y - yc, z]); return [r.x + a * hx - c * hy, r.z + b + yc, r.y + a * hy + c * hx]; },
    dir: v => { const [a, b, c] = rot(v); return [a * hx - c * hy, b, a * hy + c * hx]; },
    // view space -> robot space
    toLocalPoint: ([X, Y, Z]) => { const dx = X - r.x, dz = Z - r.y, a = dx * hx + dz * hy, c = -dx * hy + dz * hx, b = Y - r.z - yc; return [a * pc + b * ps, -a * ps + b * pc + yc, c]; },
    toLocalDir: ([X, Y, Z]) => { const a = X * hx + Z * hy, c = -X * hy + Z * hx; return [a * pc + Y * ps, -a * ps + Y * pc, c]; },
    angle: P,
  };
}

// flipper plate angle (degrees) a moment after firing
export const plateAngle = flipAge => (flipAge < 0.4 ? Math.sin((flipAge / 0.4) * Math.PI) * 55 : 0);

// sparks from hits in the last few ticks, flying out and falling with age; shake grows with big hits
export function sparks(frames, i, max = 400) {
  const f = frames[i], points = [];
  let shake = 0;
  for (let back = 0; back < 8 && i - back >= 0; back++) {
    const g = frames[i - back];
    for (const [k, e] of g.events.entries()) {
      const big = e.t === 'ko' || e.t === 'ringout';
      if ((e.t !== 'hit' || e.kind === 'land') && !big) continue;
      const dmg = e.kind === 'flip' ? 150 : e.dmg ?? 0;
      if (back < 3) shake += big ? 1 : Math.min(1, dmg / 400);
      const at = e.t === 'hit' ? e : f.robots[e.who];
      const count = big ? 60 : Math.min(25, 3 + Math.round(dmg / 25));
      for (let j = 0; j < count && points.length < max; j++) {
        const ang = noise(g.tick, k, j) * Math.PI * 2;
        const speed = 0.02 + noise(j, k, g.tick) * (big ? 0.08 : 0.05);
        const t = back + 1;
        points.push([at.x + Math.cos(ang) * speed * t, 0.12 + 0.05 * t - 0.008 * t * t, at.y + Math.sin(ang) * speed * t]);
      }
    }
  }
  return { points, shake };
}

// director camera: slow orbit, frames both robots, closer when they fight, averaged over recent ticks
export function camera(frames, i, shake = 0, zoom = 1) {
  const yaw = 0.6 + frames[i].tick * 0.0008;
  let tx = 0, tz = 0, dist = 0, k = 0;
  for (let back = 0; back < 12 && i - back >= 0; back++, k++) {
    const [a, b] = frames[i - back].robots;
    tx += (a.x + b.x) / 2;
    tz += (a.y + b.y) / 2;
    dist += Math.min(13, Math.max(2.6, Math.hypot(a.x - b.x, a.y - b.y) * 1.2 + 1.8));
  }
  tx /= k; tz /= k; dist = (dist / k) * zoom;
  const t = frames[i].tick, s = 0.08 * Math.min(shake, 1.5);
  return {
    yaw, fov: 46, target: [tx, 0, tz],
    pos: [tx + Math.cos(yaw) * dist * 0.75 + (noise(t, 1, 2) - 0.5) * s, dist * 0.6 + (noise(t, 3, 4) - 0.5) * s, tz + Math.sin(yaw) * dist * 0.75],
  };
}

// ---- ASCII 3D: one ray per character cell ----
const RAMP = ' .:-=+*#%@';
const SUN = (() => { const l = Math.hypot(8, 20, 6); return [8 / l, 20 / l, 6 / l]; })();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
// palette slots after the two team colors: 2 sparks · 3 ring edge · 4 metal · 5 dark parts · 6 weapons
const PAL = ['#fbbf24', '#f59e0b', '#cbd5e1', '#6b7280', '#f87171'];
const SLOT = { dark: 5, weapon: 6 };

// the shape as axis-aligned boxes and cylinders, posed for this frame (plate raised, wedge as steps)
function solids(d, r, p) {
  const s = shape(d), out = [];
  for (const q of s.parts) {
    const c = q.c === 'body' ? (r.dead ? 5 : p) : SLOT[q.c] ?? 4;
    if (q.k === 'box' || q.k === 'cyl') out.push({ ...q, c });
    else if (q.k === 'wedge') {
      for (let n = 1; n <= 3; n++) { // three steps
        out.push({ k: 'box', b: [q.x0, q.x1 - ((q.x1 - q.x0) * n) / 3, q.y0, q.y0 + ((q.y1 - q.y0) * n) / 3, -q.w, q.w], c });
      }
    } else if (q.k === 'plate') {
      const lift = Math.tan(plateAngle(r.flipAge ?? 99) * DEG) * (q.x1 - q.hinge) * 0.5;
      out.push({ k: 'box', b: [q.hinge, q.x1, q.y + lift, q.y + lift + q.t + lift * 0.3, -q.w, q.w], c });
    }
  }
  return { list: out, yc: s.yc, R: Math.hypot(s.L / 2 + 0.3, s.W / 2 + 0.3, 0.3) };
}

// slab test; returns entry distance and the entered face, or null (also when starting inside)
function hitBox(o, d, b) {
  let tmin = -Infinity, tmax = Infinity, axis = 0, sign = 0;
  for (let k = 0; k < 3; k++) {
    const lo = b[2 * k], hi = b[2 * k + 1];
    if (Math.abs(d[k]) < 1e-12) { if (o[k] < lo || o[k] > hi) return null; continue; }
    let t1 = (lo - o[k]) / d[k], t2 = (hi - o[k]) / d[k], s = -1;
    if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = k; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  if (!(tmin <= tmax && tmin > 0)) return null;
  const n = [0, 0, 0];
  n[axis] = sign;
  return { t: tmin, n };
}

// ray against a cylinder along y or z: the round side or a cap, whichever comes first
function hitCyl(o, d, q) {
  const ax = q.axis === 'y' ? 1 : 2, u = 0, v = ax === 1 ? 2 : 1; // the circle lives in (u, v)
  const ou = o[u] - q.at[u], ov = o[v] - q.at[v], oa = o[ax] - q.at[ax];
  let best = null;
  const A = d[u] * d[u] + d[v] * d[v];
  if (A > 1e-12) {
    const B = ou * d[u] + ov * d[v], C = ou * ou + ov * ov - q.r * q.r, disc = B * B - A * C;
    if (disc >= 0) {
      const t = (-B - Math.sqrt(disc)) / A;
      if (t > 0 && Math.abs(oa + t * d[ax]) <= q.h) {
        const n = [0, 0, 0];
        n[u] = (ou + t * d[u]) / q.r; n[v] = (ov + t * d[v]) / q.r;
        best = { t, n };
      }
    }
  }
  if (Math.abs(d[ax]) > 1e-12) for (const s of [-1, 1]) {
    const t = (s * q.h - oa) / d[ax], pu = ou + t * d[u], pv = ov + t * d[v];
    if (t > 0 && pu * pu + pv * pv <= q.r * q.r && (!best || t < best.t)) { const n = [0, 0, 0]; n[ax] = s; best = { t, n }; }
  }
  return best;
}

/** Renders frame i as text. cellAspect = character height / width (about 2 in terminals). */
export function renderAscii(frames, i, cols, rows, colors, cellAspect = 2) {
  const f = frames[i], R = f.arenaRadius;
  const fx = sparks(frames, i);
  const cam = camera(frames, i, fx.shake, 0.8);
  const o = cam.pos, fw = norm(cam.target.map((t, k) => t - o[k]));
  const rt = norm([-fw[2], 0, fw[0]]);
  const up = [rt[1] * fw[2] - rt[2] * fw[1], rt[2] * fw[0] - rt[0] * fw[2], rt[0] * fw[1] - rt[1] * fw[0]];
  const th = Math.tan((cam.fov / 2) * DEG), aspect = cols / (rows * cellAspect);
  const img = { cols, rows, ch: new Array(cols * rows).fill(' '), col: new Array(cols * rows).fill(-1), palette: [...colors, ...PAL] };

  const bots = f.robots.flatMap((r, p) => {
    const d = designOf(frames, p);
    if (!d) return [];
    const s = solids(d, r, p);
    return [{ r, ...s, pose: pose(r, s.yc), mid: [r.x, r.z + s.yc, r.y] }];
  });
  const hitRobots = (ro, rd, firstOnly) => {
    let best = null;
    for (const b of bots) {
      const v = b.mid.map((q, k) => q - ro[k]), tc = dot(v, rd);
      if (dot(v, v) - tc * tc > b.R * b.R) continue; // the ray misses the robot's bounding sphere
      const lo = b.pose.toLocalPoint(ro), ld = b.pose.toLocalDir(rd);
      for (const q of b.list) {
        const h = q.k === 'box' ? hitBox(lo, ld, q.b) : hitCyl(lo, ld, q);
        if (h && (!best || h.t < best.t)) {
          best = { t: h.t, color: q.c, n: b.pose.dir(h.n) };
          if (firstOnly) return best;
        }
      }
    }
    return best;
  };

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const sx = ((2 * (x + 0.5)) / cols - 1) * th * aspect, sy = (1 - (2 * (y + 0.5)) / rows) * th;
      const d = norm([0, 1, 2].map(k => fw[k] + rt[k] * sx + up[k] * sy));
      let t = Infinity, ch = ' ', col = -1;
      const bot = hitRobots(o, d, false);
      if (bot) {
        t = bot.t;
        const light = 0.25 + 0.75 * Math.max(0, dot(bot.n, SUN));
        ch = RAMP[Math.max(2, Math.min(9, Math.round(light * 9)))];
        col = bot.color;
      }
      if (d[1] < 0) { // the ring floor, with its edge, guide circles and robot shadows
        const tf = -o[1] / d[1], px = o[0] + d[0] * tf, pz = o[2] + d[2] * tf, rr = Math.hypot(px, pz);
        if (tf < t && rr <= R) {
          t = tf;
          const shadow = hitRobots([px, 0.001, pz], SUN, true);
          if (rr > R - 0.15) { ch = shadow ? '=' : '#'; col = 3; }
          else if (Math.abs(rr - R / 3) < 0.05 || Math.abs(rr - (2 * R) / 3) < 0.05) ch = shadow ? ':' : '-';
          else if (shadow) ch = ':';
          else { // 2 m grid; lines as wide as half a cell, so they stay continuous far away
            const w = Math.max(0.03, (tf * th) / rows);
            ch = Math.abs(px - Math.round(px / 2) * 2) < w || Math.abs(pz - Math.round(pz / 2) * 2) < w ? '.' : ' ';
          }
        }
      }
      img.ch[y * cols + x] = ch;
      img.col[y * cols + x] = col;
    }
  }

  for (const p of fx.points) { // sparks: projected points, drawn on top
    const v = p.map((q, k) => q - o[k]), z = dot(v, fw);
    if (z <= 0) continue;
    const x = Math.floor(((dot(v, rt) / (z * th * aspect) + 1) / 2) * cols), y = Math.floor(((1 - dot(v, up) / (z * th)) / 2) * rows);
    if (x >= 0 && y >= 0 && x < cols && y < rows) { img.ch[y * cols + x] = '*'; img.col[y * cols + x] = 2; }
  }
  return img;
}
