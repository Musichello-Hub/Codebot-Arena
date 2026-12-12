// Duel: 1v1 robot combat with engineered robots. You design the robot (a JSON design, checked against a
// 15 kg limit) and write its brain, then you only watch. Win by KO, ring-out or count-out; at time-up the
// most structure left wins. Physics in SI units: src/duel/ (parts, design, physics). Lab: web/lab.html.
// Determinism: see src/duel/math.js.
import { atan2, wrap, clamp, len, cos, sin } from '../duel/math.js';
import { parseDesign, build } from '../duel/design.js';
import { MATERIALS, MOTORS, TIRES, BATTERY, LIMITS, FACES } from '../duel/parts.js';
import { spawn, stepRobot, interact, fireFlipper, SUBSTEPS } from '../duel/physics.js';
import { renderAscii, designOf } from '../duel-view.js';

export { sin, cos, atan2, wrap } from '../duel/math.js';
export const name = 'duel';
export const colors = ['#38bdf8', '#f472b6'];
export const speed = 20; // ticks per second of game time: replays play in real time at this speed
export const defaults = { maxTicks: 3600, outroTicks: 40, arenaRadius: 7, massLimit: LIMITS.mass, countOut: 10 };
const TICK = 1 / speed;

export function setup({ players, random, ...overrides }) {
  if (players !== 2) throw new Error('duel is a 2-player mode');
  const cfg = { ...defaults, ...overrides };
  const axis = Math.floor(random() * 360); // the seed only rotates the (symmetric) start
  // until the build phase there are only start positions, no robots
  const robots = [0, 1].map(p => {
    const a = axis + 180 * p, hx = cos(a), hy = sin(a), n = len(hx, hy);
    const d = cfg.arenaRadius * 0.6; // 60% out: room to spin up, room behind to be pushed
    return { p, x: (-hx / n) * d, y: (-hy / n) * d, hx: hx / n, hy: hy / n, spec: null };
  });
  return { cfg, tick: 0, endTick: null, robots, events: [] };
}

const heading = r => atan2(r.hy, r.hx);
const pct = (v, max) => (max > 0 ? Math.max(0, Math.round((v * 100) / max)) : 0);

export function observe(world, me) {
  const { cfg, tick, robots } = world;
  const r = robots[me], e = robots[1 - me];
  const common = { me, tick, maxTicks: cfg.maxTicks, config: cfg };
  if (tick === 0) {
    return structuredClone({
      ...common, phase: 'build', start: { x: r.x, y: r.y, heading: heading(r) },
      catalog: { materials: MATERIALS, motors: MOTORS, tires: TIRES, battery: BATTERY, limits: LIMITS },
    });
  }
  const dx = e.x - r.x, dy = e.y - r.y, s = r.spec, w = s.weapon;
  return structuredClone({
    ...common, phase: 'fight',
    self: {
      x: r.x, y: r.y, heading: heading(r), vx: r.vx, vy: r.vy, speed: len(r.vx, r.vy), turnRate: (r.w * 180) / Math.PI,
      z: r.z, airborne: r.z > 0, inverted: r.inverted, canDrive: !r.inverted || s.invertible,
      hpPct: pct(r.internals, s.internals),
      armor: Object.fromEntries(FACES.map(f => [f, pct(r.faces[f], s.faces[f].capacity)])),
      battery: { volts: r.volts, amps: r.current, charge: Math.max(0, 1 - r.used / s.battery.capacity) },
      weapon: {
        type: w.type, rpm: (r.weaponSpeed * 60) / (2 * Math.PI), energy: w.inertia ? 0.5 * w.inertia * r.weaponSpeed * r.weaponSpeed : 0,
        gas: r.gas, ready: w.type === 'flipper' ? r.flipCd === 0 && r.gas > 0 : r.weaponSpeed > 30,
      },
      mass: s.mass, design: s.design,
    },
    // the enemy design is hidden: you see where it is and how it moves; its weapon once used or seen up close
    enemy: {
      x: e.x, y: e.y, heading: heading(e), vx: e.vx, vy: e.vy, distance: len(dx, dy),
      bearing: wrap(atan2(dy, dx) - heading(r)), hpPct: pct(e.internals, e.spec.internals),
      inverted: e.inverted, airborne: e.z > 0,
      weapon: e.shown ? e.spec.weapon.type : null, weaponRpm: e.shown ? (e.weaponSpeed * 60) / (2 * Math.PI) : null,
    },
    center: { distance: len(r.x, r.y), bearing: wrap(atan2(-r.y, -r.x) - heading(r)) },
  });
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);

function command(a) {
  const c = a && typeof a === 'object' ? a : {};
  const tank = typeof c.left === 'number' || typeof c.right === 'number';
  const t = num(c.throttle, -1, 1), turn = num(c.turn, -1, 1);
  return {
    left: tank ? num(c.left, -1, 1) : clamp(t + turn, -1, 1),
    right: tank ? num(c.right, -1, 1) : clamp(t - turn, -1, 1),
    weapon: num(c.weapon, 0, 1),
    fire: c.fire === true,
  };
}

export function step(world, actions) {
  const { cfg, robots } = world;
  world.events = [];
  const env = { events: world.events, frozen: world.endTick !== null };

  if (world.tick === 0) { // build phase: each bot answers with its design
    world.robots = robots.map((r, p) => {
      const a = actions[p];
      const [design, error] = parseDesign(a && typeof a === 'object' ? a.design : null, cfg.massLimit);
      if (error) world.events.push({ t: 'design', p, error });
      return spawn(build(design), p, r.x, r.y, r.hx, r.hy);
    });
    world.tick++;
    return;
  }

  const [a, b] = robots;
  robots.forEach((r, p) => { r.cmd = env.frozen ? command(null) : command(actions[p]); }); // decided: robots coast
  if (a.cmd.fire) fireFlipper(a, b, env);
  if (b.cmd.fire) fireFlipper(b, a, env);
  for (let k = 0; k < SUBSTEPS; k++) {
    stepRobot(a, env);
    stepRobot(b, env);
    interact(a, b, env);
  }
  if (len(a.x - b.x, a.y - b.y) < 3) a.shown = b.shown = true; // up close you see what they carry
  for (const r of robots) if (r.shown && !r.announced) { r.announced = true; world.events.push({ t: 'reveal', who: r.p, weapon: r.spec.weapon.type }); }

  if (world.endTick === null) {
    robots.forEach((r, p) => {
      if (r.volts <= 0 && !r.flat && !r.out) { r.flat = true; world.events.push({ t: 'flat', who: p }); }
      if (!r.dead && r.internals <= 0) { r.dead = true; world.events.push({ t: 'ko', who: p }); }
      if (!r.out && len(r.x, r.y) > cfg.arenaRadius) { r.out = true; r.vz = -0.5; world.events.push({ t: 'ringout', who: p }); }
      const stuck = !r.dead && !r.out && ((r.inverted && !r.spec.invertible) || r.volts <= 0);
      r.still = stuck ? r.still + TICK : 0;
      if (r.still >= cfg.countOut && !r.countedOut) { r.countedOut = true; world.events.push({ t: 'countout', who: p }); }
    });
    if (robots.some(r => r.dead || r.out || r.countedOut)) world.endTick = world.tick;
  }
  world.tick++;
}

// a few extra ticks after the decision so the replay shows the fall
export const isOver = w => w.tick > w.cfg.maxTicks || (w.endTick !== null && w.tick > w.endTick + w.cfg.outroTicks);
export const score = w => w.robots.map(r => (!r.spec || r.dead || r.out || r.countedOut ? -1 : pct(r.internals, r.spec.internals)));

export function snapshot(world) {
  const { tick, cfg, robots, events } = world;
  return {
    tick, arenaRadius: cfg.arenaRadius,
    robots: robots.map(r => (!r.spec
      ? { x: r.x, y: r.y, z: 0, hx: r.hx, hy: r.hy, pitch: 0, design: null }
      : {
        x: r.x, y: r.y, z: r.z, hx: r.hx, hy: r.hy, pitch: r.pitch, inverted: r.inverted,
        hp: Math.max(0, r.internals), hpMax: r.spec.internals,
        armor: Object.fromEntries(FACES.map(f => [f, pct(r.faces[f], r.spec.faces[f].capacity)])),
        weaponAngle: r.weaponAngle, weaponRpm: (r.weaponSpeed * 60) / (2 * Math.PI), flipAge: r.flipAge,
        charge: Math.max(0, 1 - r.used / r.spec.battery.capacity), lifted: r.lifted > 0,
        dead: r.dead, out: r.out, countedOut: r.countedOut,
        design: tick <= 1 ? r.spec.design : undefined, // once is enough: views read it from frame 1
      })),
    events: events.map(e => ({ ...e })),
  };
}

export { designOf };

export function hud(f, p) {
  const r = f.robots[p];
  if (!r.hpMax) return 'building…';
  const state = r.out ? ' · OUT' : r.dead ? ' · KO' : r.countedOut ? ' · COUNTED OUT' : r.inverted ? ' · upside down' : '';
  return `${pct(r.hp, r.hpMax)}% · ${Math.round(r.charge * 100)}% battery${state}`;
}

const FACE_NAME = { front: 'front', rear: 'rear', left: 'left side', right: 'right side', top: 'top' };
export function commentary(f, names) {
  return f.events.map(e => {
    switch (e.t) {
      case 'design': return `${names[e.p]}: invalid design (${e.error}), using the default robot`;
      case 'reveal': return `${names[e.who]} weapon: ${e.weapon}`;
      case 'hit': return e.kind === 'flip' ? `${names[e.by]} FLIPS ${names[e.target]}!` : `${names[e.by]} ${e.kind} → ${names[e.target]} ${FACE_NAME[e.face] ?? ''} ${Math.round(e.dmg)} J`;
      case 'breach': return `${names[e.who]}: ${FACE_NAME[e.face]} armor broken`;
      case 'flipped': return e.inverted ? `${names[e.who]} lands upside down` : `${names[e.who]} is back on its wheels`;
      case 'selfright': return `${names[e.who]} self-rights`;
      case 'flat': return `${names[e.who]}: battery empty`;
      case 'ko': return `KO! ${names[e.who]} is destroyed`;
      case 'ringout': return `RING OUT! ${names[e.who]} falls off the arena`;
      case 'countout': return `COUNT OUT! ${names[e.who]} could not move for 10 s`;
      default: return null;
    }
  }).filter(Boolean);
}

// text view, for the terminal (`cli.mjs --watch`) and the arena's ASCII view
export const ascii = (frames, i, cols, rows, cellAspect) => renderAscii(frames, i, cols, rows, colors, cellAspect);

// 2D top-down view of the raw simulation: boxes, weapon reach, armor left per face
export function draw(ctx, f, frames) {
  const W = ctx.canvas.width, H = ctx.canvas.height, s = Math.min(W, H) / (2 * f.arenaRadius + 1);
  const X = x => W / 2 + x * s, Y = y => H / 2 + y * s;
  ctx.fillStyle = '#0b0f14';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#1a212b';
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(X(0), Y(0), f.arenaRadius * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  f.robots.forEach((r, p) => {
    const d = (frames && designOf(frames, p)) ?? r.design;
    if (!d) return;
    const L = d.chassis.length, Wd = d.chassis.width, scale = r.out ? Math.max(0.2, 1 + r.z / 3) : 1;
    ctx.save();
    ctx.translate(X(r.x), Y(r.y));
    ctx.transform(r.hx, r.hy, -r.hy, r.hx, 0, 0); // local x = forward
    ctx.scale(s * scale, s * scale);
    ctx.globalAlpha = r.dead || r.countedOut ? 0.4 : 1;
    ctx.fillStyle = colors[p];
    ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
    // armor left per face: bright = intact, dark = broken
    ctx.lineWidth = 0.03;
    const edge = (face, x1, y1, x2, y2) => {
      ctx.strokeStyle = `hsl(${(r.armor?.[face] ?? 0) * 1.2}, 80%, 55%)`;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    };
    edge('front', L / 2, -Wd / 2, L / 2, Wd / 2);
    edge('rear', -L / 2, -Wd / 2, -L / 2, Wd / 2);
    edge('right', -L / 2, Wd / 2, L / 2, Wd / 2);
    edge('left', -L / 2, -Wd / 2, L / 2, -Wd / 2);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 0.02;
    const w = d.weapon;
    if (w.type === 'spinner') { ctx.beginPath(); ctx.arc(L / 2, 0, w.radius, 0, Math.PI * 2); ctx.stroke(); }
    if (w.type === 'drum') ctx.strokeRect(L / 2 - w.radius / 2, -Wd * 0.4, w.radius * 2, Wd * 0.8);
    if (w.type === 'flipper') ctx.strokeRect(L / 2 - 0.35 * L, -Wd / 2 + 0.02, 0.35 * L, Wd - 0.04);
    if (d.wedge) { ctx.beginPath(); ctx.moveTo(L / 2, -Wd / 2); ctx.lineTo(L / 2 + 0.08, 0); ctx.lineTo(L / 2, Wd / 2); ctx.stroke(); }
    if (r.inverted) { ctx.strokeStyle = '#f87171'; ctx.beginPath(); ctx.moveTo(-L / 3, -Wd / 3); ctx.lineTo(L / 3, Wd / 3); ctx.moveTo(-L / 3, Wd / 3); ctx.lineTo(L / 3, -Wd / 3); ctx.stroke(); }
    ctx.restore();
  });
  ctx.fillStyle = '#fde68a';
  for (const e of f.events) if (e.t === 'hit') ctx.fillRect(X(e.x) - 4, Y(e.y) - 4, 8, 8);
}
