// Duel physics: 2D rigid bodies seen from above, plus height, vertical speed and pitch for flips (2.5D).
// SI units everywhere. Deterministic: only + - * / Math.sqrt and the helpers in math.js (see there).
// Shared by the match (src/modes/duel.js) and the lab's test bench (src/duel/bench.js).
import { G, BATTERY, FIXED } from './parts.js';
import { clamp, len } from './math.js';

export const SUBSTEPS = 10; // physics steps per bot tick
export const DT = 1 / 200; // s per physics step (bots run at 20 Hz)
const TAU = 2 * Math.PI;
const RESTITUTION = 0.25; // metal on metal, bolted plates
const CONTACT_MU = 0.4; // friction between robots
const SKID_MU = 0.3; // skids, chassis on the floor
const ELECTRONICS_A = 1;

export function spawn(spec, p, x, y, hx, hy) {
  return {
    spec, p, x, y, hx, hy, vx: 0, vy: 0, w: 0,
    z: 0, vz: 0, pitch: 0, pitchRate: 0, inverted: false,
    used: 0, volts: spec.battery.volts, current: 0,
    weaponSpeed: 0, weaponAngle: 0, gas: spec.weapon.flips ?? 0, flipCd: 0, flipAge: 99, biteCd: 0,
    faces: Object.fromEntries(Object.entries(spec.faces).map(([k, f]) => [k, f.capacity])),
    internals: spec.internals, lifted: 0, carry: 0, carryT: 0, still: 0,
    dead: false, out: false, countedOut: false, shown: false,
    cmd: { left: 0, right: 0, weapon: 0, fire: false },
  };
}

// ---- electrics ----

function batteryVolts(r) {
  const b = r.spec.battery, soc = 1 - r.used / b.capacity;
  if (soc <= 0) return 0;
  return Math.max(0, b.cells * (BATTERY.cellEmpty + (BATTERY.cellFull - BATTERY.cellEmpty) * soc) - r.current * b.rPack);
}

/**
 * DC motor: current = (applied volts - back EMF) / resistance, capped by the controller.
 * u: -1..1 of the battery voltage. omega: shaft speed in rad/s. Returns amps and newton-metres.
 * Controllers limit current, not voltage: when the battery can't keep up, every motor gets k of its amps.
 */
export function motor(m, kvRad, u, volts, omega, k = 1) {
  const i = k * clamp((u * volts - omega / kvRad) / m.r, -m.imax, m.imax); // k: share of current the battery allows
  const friction = omega > 0 ? m.i0 : omega < 0 ? -m.i0 : 0;
  return { i, torque: (i - friction) / kvRad };
}

// ---- one robot, one step: drive, weapon spin, battery, flight ----

export function stepRobot(r, env) {
  const s = r.spec, d = s.drive, wp = s.weapon, m = s.mass, dt = DT;
  const volts = (r.volts = r.dead || r.out ? 0 : batteryVolts(r));
  const powered = volts > 0 && !r.dead;
  const grounded = !r.out && r.z <= 0 && r.vz <= 0; // off the ring means falling, forever
  const fx = r.hx, fy = r.hy, rx = -fy, ry = fx; // forward, right
  const weight = m * G + r.carry; // a robot riding on our wedge presses us down
  const onWheels = !r.inverted || s.invertible;
  const drivable = grounded && powered && onWheels;
  const nDriven = onWheels ? (m * G * d.driven + r.carry) * (r.lifted > 0 ? 0.3 : 1) : 0;
  // upside down (a half turn about the axles), the wheels still push the same way: heading stays the way we
  // drive, which is now our physical rear. Bots that want their weapon in front must drive backwards.
  const left = r.cmd.left, right = r.cmd.right;
  const u = r.vx * fx + r.vy * fy, half = d.track / 2;

  // every motor at once, each getting k of the current it asks for; returns forces, weapon torque, battery amps
  const motors = k => {
    let draw = powered ? ELECTRONICS_A : 0, fL = 0, fR = 0, tw = 0;
    if (drivable) {
      const perSide = d.wheels / 2, cap = (d.mu * nDriven) / 2;
      const side = (cmd, v) => {
        const { i, torque } = motor(d.motor, d.kvRad, cmd, volts, (v / d.r) * d.gear, k);
        if (cmd * i > 0) draw += perSide * cmd * i; // battery amps = duty × motor amps
        return clamp((perSide * torque * d.gear * FIXED.gearboxEfficiency) / d.r, -cap, cap); // tires slip past the cap
      };
      fL = side(left, u + r.w * half);
      fR = side(right, u - r.w * half);
    }
    if (wp.maxSpeed) {
      const uw = powered ? clamp(r.cmd.weapon, 0, 1) : 0;
      const { i, torque } = motor(wp.motorSpec, wp.kvRad, uw, volts, r.weaponSpeed * wp.belt, k);
      if (uw * i > 0) draw += uw * i;
      tw = torque * wp.belt * 0.95;
    }
    return { fL, fR, tw, draw };
  };
  // the battery's current limit: ask too much and every motor gets less
  let out = motors(1);
  if (out.draw > s.battery.imax) out = motors(s.battery.imax / out.draw);
  const { fL, fR, tw } = out;
  r.current = Math.min(out.draw, s.battery.imax);
  r.used += (r.current * dt) / 3600;

  if (grounded) {
    r.vx += ((fL + fR) * fx * dt) / m;
    r.vy += ((fL + fR) * fy * dt) / m;
    r.w += ((fL - fR) * half * dt) / s.inertia;

    // friction: each only brakes, never reverses the motion it resists
    const brake = (v, cap) => clamp(v, (-cap * dt) / m, (cap * dt) / m);
    const rolling = onWheels ? 0.03 * weight : SKID_MU * weight;
    const along = brake(r.vx * fx + r.vy * fy, drivable ? rolling : Math.max(rolling, onWheels ? d.mu * nDriven * 0.5 : 0));
    r.vx -= along * fx; r.vy -= along * fy;
    const lateralCap = onWheels ? d.mu * 0.8 * nDriven + SKID_MU * (weight - nDriven) : SKID_MU * weight;
    const slide = brake(r.vx * rx + r.vy * ry, lateralCap);
    r.vx -= slide * rx; r.vy -= slide * ry;
    // turning drags tires sideways: 4wd scrubs a lot, 2wd only its skid
    const scrub = d.layout === '4wd' && onWheels ? d.mu * 0.5 * nDriven * (d.wheelbase / 2) : SKID_MU * (weight - nDriven) * Math.abs(d.skid - d.axles[0]) * 0.5;
    r.w -= clamp(r.w, (-scrub * dt) / s.inertia, (scrub * dt) / s.inertia);
  }

  if (wp.maxSpeed) { // weapon spin, through the belt
    r.weaponSpeed = Math.max(0, r.weaponSpeed + (tw * dt) / (wp.inertia + 0.0003));
    if (wp.type === 'spinner') r.w -= (tw * dt) / s.inertia; // spinning up twists the robot the other way
    r.weaponAngle = (r.weaponAngle + r.weaponSpeed * dt) % TAU;
  }

  // flight
  if (!grounded) {
    r.vz -= G * dt;
    r.z = Math.max(-3, r.z + r.vz * dt); // off the ring it falls out of sight
    r.pitch += r.pitchRate * dt;
    if (r.z <= 0 && !r.out) land(r, env);
  }
  r.x += r.vx * dt;
  r.y += r.vy * dt;
  const a = r.w * dt; // rotate the heading vector, then renormalise: no trig needed
  const hx = r.hx - r.hy * a, hy = r.hy + r.hx * a, n = len(hx, hy);
  r.hx = hx / n; r.hy = hy / n;

  for (const k of ['biteCd', 'flipCd', 'lifted', 'carryT']) if (r[k] > 0) r[k] = Math.max(0, r[k] - dt);
  if (r.carryT === 0) r.carry = 0;
  r.flipAge += dt;
}

function land(r, env) {
  const halfTurns = Math.floor(Math.abs(r.pitch) / 180 + 0.5); // past 90° it falls the other way
  const impact = 0.5 * r.spec.mass * r.vz * r.vz;
  if (halfTurns % 2 === 1) {
    r.inverted = !r.inverted;
    env.events.push({ t: 'flipped', who: r.p, inverted: r.inverted });
  }
  r.z = 0; r.vz = 0; r.pitch = 0; r.pitchRate = 0;
  if (r.inverted) damage(r, 'top', impact * 0.5, env, 'land');
  else if (impact * 0.4 > 40) hurt(r, impact * 0.4 - 40, env); // the frame and mounts take the landing
}

// ---- damage, in joules ----

function hurt(r, e, env) {
  if (env.frozen || e <= 0) return 0;
  r.internals -= e;
  return e;
}

/** Energy on one face: bounces below the threshold, the plate absorbs until it breaks, the rest goes inside. */
export function damage(r, face, energy, env, kind, by = 1 - r.p) {
  if (env.frozen) return 0;
  const f = r.spec.faces[face];
  let e = energy, done = 0;
  if (f && r.faces[face] > 0) {
    if (e <= f.threshold) return 0;
    e -= f.threshold;
    const a = Math.min(r.faces[face], e);
    r.faces[face] -= a;
    e -= a;
    done = a;
    if (r.faces[face] <= 0) env.events.push({ t: 'breach', who: r.p, face });
  }
  done += hurt(r, e, env);
  if (done > 0) env.events.push({ t: 'hit', by, target: r.p, kind, face, dmg: done, x: r.x, y: r.y });
  return done;
}

// ---- geometry: a robot is a box (longer at the front if it has a wedge) ----

export function box(r) {
  const s = r.spec, front = s.L / 2 + (s.wedge ? 0.08 : 0), rear = s.L / 2, off = ((front - rear) / 2) * (r.inverted ? -1 : 1);
  return { cx: r.x + r.hx * off, cy: r.y + r.hy * off, hx: r.hx, hy: r.hy, a: (front + rear) / 2, b: s.W / 2 };
}

function closest(B, px, py) {
  const dx = px - B.cx, dy = py - B.cy;
  const u = clamp(dx * B.hx + dy * B.hy, -B.a, B.a), v = clamp(-dx * B.hy + dy * B.hx, -B.b, B.b);
  return [B.cx + u * B.hx - v * B.hy, B.cy + u * B.hy + v * B.hx];
}

const inside = (B, px, py) => {
  const dx = px - B.cx, dy = py - B.cy;
  return Math.abs(dx * B.hx + dy * B.hy) <= B.a && Math.abs(-dx * B.hy + dy * B.hx) <= B.b;
};
const corners = B => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [
  B.cx + i * B.a * B.hx - j * B.b * B.hy, B.cy + i * B.a * B.hy + j * B.b * B.hx,
]);

/** Separating-axis test. Returns the overlap depth and the normal pointing from A to B, or null. */
export function overlap(A, B) {
  const radius = (X, ax, ay) => X.a * Math.abs(ax * X.hx + ay * X.hy) + X.b * Math.abs(-ax * X.hy + ay * X.hx);
  let best = Infinity, nx = 0, ny = 0;
  for (const [ax, ay] of [[A.hx, A.hy], [-A.hy, A.hx], [B.hx, B.hy], [-B.hy, B.hx]]) {
    const d = (B.cx - A.cx) * ax + (B.cy - A.cy) * ay;
    const o = radius(A, ax, ay) + radius(B, ax, ay) - Math.abs(d);
    if (o <= 0) return null;
    if (o < best) { best = o; nx = d < 0 ? -ax : ax; ny = d < 0 ? -ay : ay; }
  }
  return { depth: best, nx, ny };
}

/** Which face of robot r a world point is on. */
export function faceAt(r, px, py) {
  const dx = px - r.x, dy = py - r.y;
  const u = (dx * r.hx + dy * r.hy) / (r.spec.L / 2), v = (-dx * r.hy + dy * r.hx) / (r.spec.W / 2);
  if (Math.abs(u) >= Math.abs(v)) return u > 0 ? (r.inverted ? 'rear' : 'front') : r.inverted ? 'front' : 'rear';
  return v > 0 ? 'right' : 'left';
}

// impulse j along (nx, ny) at world point (px, py), on a robot
function push(r, jx, jy, px, py) {
  r.vx += jx / r.spec.mass;
  r.vy += jy / r.spec.mass;
  r.w += ((px - r.x) * jy - (py - r.y) * jx) / r.spec.inertia;
}

// ---- two robots: weapons, then bodies ----

export function interact(a, b, env) {
  if (a.out || b.out) return;
  spinHit(a, b, env);
  spinHit(b, a, env);
  if (a.z > 0.15 || b.z > 0.15) return; // one is flying over the other
  const A = box(a), B = box(b), o = overlap(A, B);
  if (!o) return;
  const { depth, nx, ny } = o, ma = a.spec.mass, mb = b.spec.mass;

  // contact point: corners inside the other box, else halfway between the centers
  const pts = [...corners(B).filter(([x, y]) => inside(A, x, y)), ...corners(A).filter(([x, y]) => inside(B, x, y))];
  const px = pts.length ? pts.reduce((s, q) => s + q[0], 0) / pts.length : (A.cx + B.cx) / 2;
  const py = pts.length ? pts.reduce((s, q) => s + q[1], 0) / pts.length : (A.cy + B.cy) / 2;

  a.x -= (nx * depth * mb) / (ma + mb); a.y -= (ny * depth * mb) / (ma + mb);
  b.x += (nx * depth * ma) / (ma + mb); b.y += (ny * depth * ma) / (ma + mb);

  const rax = px - a.x, ray = py - a.y, rbx = px - b.x, rby = py - b.y;
  const vrx = b.vx - b.w * rby - (a.vx - a.w * ray), vry = b.vy + b.w * rbx - (a.vy + a.w * rax);
  const vn = vrx * nx + vry * ny;
  const faceA = faceAt(a, px, py), faceB = faceAt(b, px, py);

  // wedges: the front of a wedge gets under anything that is not a wedge front too
  const wedgeA = (a.spec.wedge || a.spec.weapon.type === 'flipper') && faceA === 'front' && !a.inverted;
  const wedgeB = (b.spec.wedge || b.spec.weapon.type === 'flipper') && faceB === 'front' && !b.inverted;
  if (wedgeA && !wedgeB) { b.lifted = 0.25; a.carry = 0.35 * mb * G; a.carryT = 0.25; }
  if (wedgeB && !wedgeA) { a.lifted = 0.25; b.carry = 0.35 * ma * G; b.carryT = 0.25; }

  if (vn >= 0) return; // already separating
  const cn = (x, y) => x * ny - y * nx;
  const k = 1 / ma + 1 / mb + (cn(rax, ray) * cn(rax, ray)) / a.spec.inertia + (cn(rbx, rby) * cn(rbx, rby)) / b.spec.inertia;
  const j = (-(1 + RESTITUTION) * vn) / k;
  push(a, -j * nx, -j * ny, px, py);
  push(b, j * nx, j * ny, px, py);
  const tx = -ny, ty = nx, vt = vrx * tx + vry * ty;
  const ct = (x, y) => x * ty - y * tx;
  const kt = 1 / ma + 1 / mb + (ct(rax, ray) * ct(rax, ray)) / a.spec.inertia + (ct(rbx, rby) * ct(rbx, rby)) / b.spec.inertia;
  const jt = clamp(-vt / kt, -CONTACT_MU * j, CONTACT_MU * j);
  push(a, -jt * tx, -jt * ty, px, py);
  push(b, jt * tx, jt * ty, px, py);

  // the energy the bounce did not give back goes into both robots, on the faces that touched
  const lost = (0.5 * vn * vn * (1 - RESTITUTION * RESTITUTION)) / k;
  damage(a, faceA, lost / 2, env, 'ram', b.p);
  damage(b, faceB, lost / 2, env, 'ram', a.p);
}

// spinner or drum of a touching b
function spinHit(a, b, env) {
  const wp = a.spec.weapon;
  if (!wp.maxSpeed || a.weaponSpeed < 30 || a.biteCd > 0 || a.dead || b.z > 0.3) return;
  const B = box(b), rx = -a.hy, ry = a.hx, fwd = a.inverted ? -1 : 1; // the weapon is on the physical front
  const offsets = wp.type === 'drum' ? [0, -1, 1].map(k => k * Math.max(0, wp.width / 2 - wp.radius / 2)) : [0];
  let hit = null;
  for (const o of offsets) {
    const cx = a.x + fwd * a.hx * wp.cx + rx * o, cy = a.y + fwd * a.hy * wp.cx + ry * o;
    const [px, py] = closest(B, cx, cy), d = len(px - cx, py - cy);
    if (d <= wp.radius) { hit = { cx, cy, px, py, d }; break; }
  }
  if (!hit) return;
  const { cx, cy, px, py, d } = hit;
  const nx = d > 1e-9 ? (px - cx) / d : fwd * a.hx, ny = d > 1e-9 ? (py - cy) / d : fwd * a.hy;
  // bite: how deep a tooth gets before the next one comes round
  const closing = Math.max(0, -((b.vx - a.vx) * nx + (b.vy - a.vy) * ny));
  const toothTime = TAU / (a.weaponSpeed * wp.teeth);
  const frac = Math.min(0.5, (closing * toothTime + 0.003) / 0.02);
  const stored = 0.5 * wp.inertia * a.weaponSpeed * a.weaponSpeed, given = frac * stored;
  a.weaponSpeed = Math.sqrt((2 * (stored - given)) / wp.inertia);
  a.biteCd = Math.max(0.06, 2 * toothTime);
  a.shown = true;

  const ma = a.spec.mass, mb = b.spec.mass;
  const j = Math.sqrt(2 * ((ma * mb) / (ma + mb)) * 0.12 * given); // about a tenth becomes motion; the rest bends metal and spins the robots
  if (wp.type === 'spinner') {
    let dx = 0.8 * nx - 0.6 * ny, dy = 0.8 * ny + 0.6 * nx; // outwards and along the spin
    const n = len(dx, dy);
    dx /= n; dy /= n;
    push(b, j * dx, j * dy, px, py);
    push(a, -j * dx, -j * dy, cx, cy);
    damage(b, faceAt(b, px, py), 0.4 * given, env, 'spinner', a.p);
  } else {
    push(b, 0.35 * j * nx, 0.35 * j * ny, px, py);
    push(a, -0.35 * j * nx, -0.35 * j * ny, cx, cy);
    if (b.z <= 0) launch(b, (0.9 * j) / mb);
    damage(b, faceAt(b, px, py), 0.35 * given, env, 'drum', a.p);
  }
}

function launch(r, vz) {
  r.vz += Math.min(6, vz);
  r.z = Math.max(r.z, 0.001);
  r.pitchRate = 300 + 150 * r.vz; // the side that was hit goes up first: a backflip
}

/** Pneumatic flipper, once per command. Upside down it rights its own robot instead. */
export function fireFlipper(a, b, env) {
  const wp = a.spec.weapon;
  if (wp.type !== 'flipper' || a.flipCd > 0 || a.gas <= 0 || a.dead || a.out || a.z > 0 || a.volts <= 0) return;
  a.gas--;
  a.flipCd = 0.6;
  a.flipAge = 0;
  a.shown = true;
  env.events.push({ t: 'fire', by: a.p, kind: 'flipper' });
  if (a.inverted) {
    if (wp.energy * 0.7 < a.spec.mass * G * 0.2) return; // not strong enough to lift itself
    a.vz = 2.2;
    a.z = 0.001;
    a.pitchRate = 180 / ((2 * a.vz) / G); // half a turn in the air
    env.events.push({ t: 'selfright', who: a.p });
    return;
  }
  const L = a.spec.L, reach = wp.reach + 0.12, off = L / 2 - wp.reach + reach / 2;
  const zone = { cx: a.x + a.hx * off, cy: a.y + a.hy * off, hx: a.hx, hy: a.hy, a: reach / 2, b: a.spec.W / 2 };
  if (b.z > 0.05 || b.out || !overlap(zone, box(b))) return;
  // a wedge (or another flipper plate) facing us: our plate slides up it instead of getting under
  if ((b.spec.wedge || b.spec.weapon.type === 'flipper') && !b.inverted && faceAt(b, a.x, a.y) === 'front') return;
  const vz = Math.sqrt((2 * wp.energy * 0.7) / b.spec.mass);
  b.vx += a.hx * 0.3 * vz;
  b.vy += a.hy * 0.3 * vz;
  launch(b, vz);
  env.events.push({ t: 'hit', by: a.p, target: b.p, kind: 'flip', face: 'front', dmg: 0, x: b.x, y: b.y });
}
