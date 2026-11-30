// Shared by the Duel views (three.js in web/duel3d.js, ASCII here). Purely visual: reads replay frames,
// never touches the simulation, so Math.sin and friends are fine. Sim (x, y) maps to view (x, z); y is up.
const DEG = Math.PI / 180;

// cheap deterministic noise, so sparks and shake look the same every time you scrub to a tick
export const noise = (a, b, c) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

// sparks from hits in the last few ticks, flying out and falling with age; shake grows with big hits
export function sparks(frames, i, max = 400) {
  const f = frames[i], points = [];
  let shake = 0;
  for (let back = 0; back < 8 && i - back >= 0; back++) {
    const g = frames[i - back];
    for (const [k, e] of g.events.entries()) {
      const big = e.t === 'ko' || e.t === 'ringout';
      if (e.t !== 'hit' && !big) continue;
      if (back < 3) shake += big ? 1 : Math.min(1, e.dmg / 12);
      const at = e.t === 'hit' ? e : f.robots[e.who];
      const count = big ? 60 : Math.min(25, 4 + Math.round(e.dmg * 2));
      for (let j = 0; j < count && points.length < max; j++) {
        const ang = noise(g.tick, k, j) * Math.PI * 2;
        const speed = 0.05 + noise(j, k, g.tick) * (big ? 0.2 : 0.1);
        const t = back + 1;
        points.push([at.x + Math.cos(ang) * speed * t, 0.5 + 0.15 * t - 0.03 * t * t, at.y + Math.sin(ang) * speed * t]);
      }
    }
  }
  return { points, shake };
}

// director camera: slow orbit, frames both robots, closer when they fight, averaged over recent ticks
export function camera(frames, i, shake = 0, zoom = 1) {
  const yaw = 0.6 + frames[i].tick * 0.0015;
  let tx = 0, tz = 0, dist = 0, k = 0;
  for (let back = 0; back < 12 && i - back >= 0; back++, k++) {
    const [a, b] = frames[i - back].robots;
    tx += (a.x + b.x) / 2;
    tz += (a.y + b.y) / 2;
    dist += Math.min(24, Math.max(9, Math.hypot(a.x - b.x, a.y - b.y) * 1.3 + 7));
  }
  tx /= k; tz /= k; dist = (dist / k) * zoom;
  const t = frames[i].tick, s = 0.35 * Math.min(shake, 1.5);
  return {
    yaw, fov: 46, target: [tx, 0, tz],
    pos: [tx + Math.cos(yaw) * dist * 0.7 + (noise(t, 1, 2) - 0.5) * s, dist * 0.75 + (noise(t, 3, 4) - 0.5) * s, tz + Math.sin(yaw) * dist * 0.7],
  };
}

// ---- ASCII 3D: one ray per character cell ----
const RAMP = ' .:-=+*#%@';
const SUN = (() => { const l = Math.hypot(8, 20, 6); return [8 / l, 20 / l, 6 / l]; })();
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
// palette slots: 0, 1 players · 2 sparks and shells · 3 ring edge · 4 shield · 5 dark parts · 6 weapons
const PAL = ['#fbbf24', '#f59e0b', '#a5f3fc', '#6b7280', '#cbd5e1'];

// boxes [x0, x1, y0, y1, z0, z1, color] in robot space: x forward, y up, z sideways (same shapes as duel3d)
function parts(r, p) {
  const lo = r.loadout, armor = lo?.armor ?? 2, h = 0.3 + 0.05 * armor, me = r.dead ? 5 : p;
  const b = [[-0.5, 0.5, 0.1, h + 0.1, -0.45, 0.45, me]];
  for (const x of [0.3, -0.3]) for (const z of [0.5, -0.5]) b.push([x - 0.2, x + 0.2, 0, 0.4, z - 0.07, z + 0.07, 5]);
  if (armor) b.push([-0.425, 0.325, h + 0.1, h + 0.1 + 0.05 * armor, -0.35, 0.35, me]); // the top: painted, so you can tell robots apart
  if (lo?.weapon === 'saw') b.push([0.3, 1.1, h * 0.6 + 0.06, h * 0.6 + 0.14, -0.4, 0.4, 6]);
  if (lo?.weapon === 'cannon') b.push([-0.125, 0.225, h + 0.1, h + 0.3, -0.175, 0.175, 5], [0.075, 0.825, h + 0.12, h + 0.32, -0.1, 0.1, 6]);
  if (lo?.weapon === 'flipper') {
    const lift = r.flipAge < 8 ? Math.sin((r.flipAge / 8) * Math.PI) * 0.4 : 0;
    b.push([0.45, 1.0, 0.1, 0.16 + lift, -0.425, 0.425, 6]);
  }
  return b;
}

// slab test; returns entry distance and the entered face, or null (also when starting inside)
function hitBox(o, d, b) {
  let tmin = -Infinity, tmax = Infinity, axis = 0, sign = 0;
  for (let k = 0; k < 3; k++) {
    const lo = b[2 * k], hi = b[2 * k + 1];
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) return null; continue; }
    let t1 = (lo - o[k]) / d[k], t2 = (hi - o[k]) / d[k], s = -1;
    if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = k; sign = s; }
    if (t2 < tmax) tmax = t2;
  }
  return tmin <= tmax && tmin > 0 ? { t: tmin, axis, sign } : null;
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

  const bots = f.robots.map((r, p) => ({ r, c: Math.cos(r.heading * DEG), s: Math.sin(r.heading * DEG), boxes: parts(r, p) }));
  const toLocal = (b, v, point) => {
    const x = point ? v[0] - b.r.x : v[0], y = point ? v[1] - b.r.z : v[1], z = point ? v[2] - b.r.y : v[2];
    return [x * b.c + z * b.s, y, -x * b.s + z * b.c];
  };
  const hitRobots = (ro, rd, firstOnly) => {
    let best = null;
    for (const b of bots) {
      const v = [b.r.x - ro[0], b.r.z + 0.3 - ro[1], b.r.y - ro[2]], tc = dot(v, rd);
      if (dot(v, v) - tc * tc > 2.5) continue; // the ray misses the robot's bounding sphere
      const lo = toLocal(b, ro, true), ld = toLocal(b, rd, false);
      for (const box of b.boxes) {
        const h = hitBox(lo, ld, box);
        if (h && (!best || h.t < best.t)) {
          best = { t: h.t, color: box[6] };
          const n = [0, 0, 0];
          n[h.axis] = h.sign;
          best.n = [n[0] * b.c - n[2] * b.s, n[1], n[0] * b.s + n[2] * b.c]; // back to world space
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
          if (rr > R - 0.3) { ch = shadow ? '=' : '#'; col = 3; }
          else if (Math.abs(rr - R / 3) < 0.12 || Math.abs(rr - (2 * R) / 3) < 0.12) ch = shadow ? ':' : '-';
          else if (shadow) ch = ':';
          else { // 2 m grid; lines as wide as half a cell, so they stay continuous far away
            const w = Math.max(0.06, (tf * th) / rows);
            ch = Math.abs(px - Math.round(px / 2) * 2) < w || Math.abs(pz - Math.round(pz / 2) * 2) < w ? '.' : ' ';
          }
        }
      }
      // round things: shield rims and shells (distance from the ray to the center)
      const sphere = (c, rad, inner) => {
        const v = c.map((q, k) => q - o[k]), tc = dot(v, d), d2 = dot(v, v) - tc * tc;
        return tc > 0 && tc < t && d2 <= rad * rad && d2 >= inner * inner;
      };
      for (const q of f.projectiles) if (sphere([q.x, 0.55, q.y], 0.25, 0)) { ch = '@'; col = 2; }
      for (const r of f.robots) if (r.shield > 0 && sphere([r.x, r.z + 0.3, r.y], 1.0, 0.78)) { ch = 'o'; col = 4; }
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
