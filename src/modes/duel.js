// Duel: 1v1 robot combat. You design the robot (loadout) and write its brain, then you only watch.
// Win by KO or by pushing the enemy off the ring; at time-up the higher hp % wins.
//
// Determinism: physics uses floats, but only + - * / and Math.sqrt, which IEEE 754 makes identical
// in every JS engine. Math.sin/cos/atan2 are NOT guaranteed identical across engines, so the mode uses
// its own versions below, built from those exact operations only.
import { renderAscii } from '../duel-view.js';

export const name = 'duel';
export const colors = ['#38bdf8', '#f472b6'];
export const speed = 20; // ticks per second of game time: replays play in real time at this speed
export const WEAPONS = ['saw', 'cannon', 'flipper'];
export const ABILITIES = ['dash', 'shield'];
export const defaults = { maxTicks: 1200, outroTicks: 30, arenaRadius: 10, robotRadius: 0.6, budget: 8 };
const DEFAULT_LOADOUT = { weapon: 'saw', ability: 'dash', armor: 3, engine: 3, power: 2 };

// sin in degrees: Bhaskara I approximation (max error 0.0016)
export function sin(deg) {
  let d = deg % 360;
  if (d < 0) d += 360;
  const sign = d < 180 ? 1 : -1;
  if (d >= 180) d -= 180;
  return (sign * 4 * d * (180 - d)) / (40500 - d * (180 - d));
}
export const cos = deg => sin(deg + 90);
// atan2 in degrees, -180..180 (max error ~0.3°)
export function atan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  const z = Math.min(ax, ay) / Math.max(ax, ay);
  let a = 45 * z + 15.64 * z * (1 - z);
  if (ay > ax) a = 90 - a;
  if (x < 0) a = 180 - a;
  return y < 0 ? -a : a;
}
export function wrap(deg) {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

// returns [loadout, error]; bad input means the default robot, never a crash
export function parseLoadout(l, budget) {
  if (!l || typeof l !== 'object') return [DEFAULT_LOADOUT, 'no loadout returned in the build phase'];
  if (!WEAPONS.includes(l.weapon)) return [DEFAULT_LOADOUT, `weapon must be one of ${WEAPONS.join(', ')}`];
  if (!ABILITIES.includes(l.ability)) return [DEFAULT_LOADOUT, `ability must be one of ${ABILITIES.join(', ')}`];
  const pts = ['armor', 'engine', 'power'].map(k => l[k]);
  if (!pts.every(n => Number.isInteger(n) && n >= 0 && n <= 5)) return [DEFAULT_LOADOUT, 'armor, engine and power must be integers 0..5'];
  const sum = pts[0] + pts[1] + pts[2];
  if (sum > budget) return [DEFAULT_LOADOUT, `armor + engine + power = ${sum}, budget is ${budget}`];
  return [{ weapon: l.weapon, ability: l.ability, armor: pts[0], engine: pts[1], power: pts[2] }, null];
}

export function setup({ players, random, ...overrides }) {
  if (players !== 2) throw new Error('duel is a 2-player mode');
  const cfg = { ...defaults, ...overrides };
  const axis = Math.floor(random() * 360); // the seed only rotates the (symmetric) start
  const robots = [0, 1].map(p => {
    const a = axis + 180 * p;
    return {
      x: -cos(a) * 6, y: -sin(a) * 6, heading: wrap(a), vx: 0, vy: 0, z: 0,
      loadout: null, hp: 0, hpMax: 0, mass: 10,
      weaponCd: 0, abilityCd: 0, shield: 0, firing: false, flipAt: -99,
      shownWeapon: false, shownAbility: false, dead: false, out: false,
    };
  });
  return { cfg, tick: 0, endTick: null, robots, projectiles: [], events: [] };
}

export function observe(world, me) {
  const { cfg, tick, robots } = world;
  const r = robots[me], e = robots[1 - me];
  const dx = e.x - r.x, dy = e.y - r.y;
  return structuredClone({
    phase: tick === 0 ? 'build' : 'fight', me, tick, maxTicks: cfg.maxTicks, config: cfg,
    self: {
      x: r.x, y: r.y, heading: r.heading, vx: r.vx, vy: r.vy, hp: r.hp, hpMax: r.hpMax, loadout: r.loadout,
      weaponCooldown: r.weaponCd, abilityCooldown: r.abilityCd, shield: r.shield,
    },
    // the enemy design is hidden: its weapon shows when used or seen up close, its ability when used
    enemy: {
      x: e.x, y: e.y, heading: e.heading, vx: e.vx, vy: e.vy,
      hpPct: e.hpMax ? Math.round((e.hp * 100) / e.hpMax) : 100,
      distance: Math.sqrt(dx * dx + dy * dy), bearing: wrap(atan2(dy, dx) - r.heading),
      weapon: e.shownWeapon ? e.loadout.weapon : null, ability: e.shownAbility ? e.loadout.ability : null,
      shield: e.shield > 0,
    },
    center: { distance: Math.sqrt(r.x * r.x + r.y * r.y), bearing: wrap(atan2(-r.y, -r.x) - r.heading) },
    projectiles: world.projectiles.map(q => ({ x: q.x, y: q.y, vx: q.vx, vy: q.vy, mine: q.owner === me })),
  });
}

export function step(world, actions) {
  const { cfg, robots } = world;
  const ev = e => world.events.push(e);
  world.events = [];

  if (world.tick === 0) { // build phase: each bot answers with its loadout
    robots.forEach((r, p) => {
      const a = actions[p];
      const [lo, error] = parseLoadout(a && typeof a === 'object' ? a.loadout : null, cfg.budget);
      if (error) ev({ t: 'loadout', p, error });
      Object.assign(r, { loadout: lo, hpMax: 100 + 25 * lo.armor, hp: 100 + 25 * lo.armor, mass: 10 + 3 * lo.armor });
    });
    world.tick++;
    return;
  }

  const num = v => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
  const cmd = actions.map(a => {
    const c = world.endTick === null && a && typeof a === 'object' ? a : {}; // after the decision robots coast
    return { throttle: num(c.throttle), turn: num(c.turn), fire: c.fire === true, ability: c.ability === true };
  });
  const damage = (p, dmg, by, kind) => {
    if (world.endTick !== null) return; // decided: nothing after the KO / ring-out changes the result
    const t = robots[p];
    const d = t.shield > 0 ? dmg * 0.25 : dmg;
    t.hp -= d;
    ev({ t: 'hit', by, target: p, kind, dmg: d, x: t.x, y: t.y });
  };
  const show = (r, p) => {
    if (!r.shownWeapon) { r.shownWeapon = true; ev({ t: 'reveal', who: p, weapon: r.loadout.weapon }); }
  };
  const R = cfg.robotRadius;

  // 1. abilities and weapons act on positions at the start of the tick
  robots.forEach((r, p) => {
    const e = robots[1 - p], c = cmd[p], lo = r.loadout, power = 1 + 0.1 * lo.power;
    r.firing = false;
    if (c.ability && r.abilityCd === 0) {
      r.shownAbility = true;
      ev({ t: 'ability', by: p, kind: lo.ability });
      if (lo.ability === 'dash') { r.vx += cos(r.heading) * 0.8; r.vy += sin(r.heading) * 0.8; r.abilityCd = 60; }
      else { r.shield = 30; r.abilityCd = 120; }
    }
    if (!c.fire) return;
    const dx = e.x - r.x, dy = e.y - r.y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const off = Math.abs(wrap(atan2(dy, dx) - r.heading));
    if (lo.weapon === 'saw') { // continuous: hurts every tick while touching the front
      r.firing = true;
      show(r, p);
      if (dist <= 2 * R + 0.4 && off <= 45) damage(1 - p, 2 * power, p, 'saw');
    } else if (r.weaponCd === 0) {
      show(r, p);
      ev({ t: 'fire', by: p, kind: lo.weapon });
      if (lo.weapon === 'cannon') {
        world.projectiles.push({
          owner: p, x: r.x + cos(r.heading) * (R + 0.2), y: r.y + sin(r.heading) * (R + 0.2),
          vx: cos(r.heading) * 0.6 + r.vx, vy: sin(r.heading) * 0.6 + r.vy,
        });
        r.weaponCd = 12;
      } else { // flipper: little damage, big shove away from us
        r.flipAt = world.tick;
        r.weaponCd = 25;
        if (dist <= 2 * R + 0.5 && off <= 50) {
          damage(1 - p, 5 * power, p, 'flipper');
          const k = (0.9 * power * 10) / e.mass;
          e.vx += (dx / dist) * k;
          e.vy += (dy / dist) * k;
        }
      }
    }
  });

  // 2. drive: turn, accelerate along the heading, friction
  robots.forEach((r, p) => {
    const c = cmd[p], lo = r.loadout;
    r.heading = wrap(r.heading + c.turn * (5 + lo.engine));
    const a = (c.throttle * (0.03 + 0.01 * lo.engine) * 20) / (r.mass + 10); // armor is heavy: it slows you
    r.vx = (r.vx + cos(r.heading) * a) * 0.88;
    r.vy = (r.vy + sin(r.heading) * a) * 0.88;
    r.x += r.vx;
    r.y += r.vy;
    if (r.out) r.z -= 0.05 * (world.tick - r.outAt); // falling off the ring
  });

  // 3. robots bump: separate, bounce by mass, hard hits hurt (the lighter robot more)
  const [a, b] = robots;
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy);
  if (d > 0 && d < 2 * R && !a.out && !b.out) {
    const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
    a.x -= nx * push; a.y -= ny * push;
    b.x += nx * push; b.y += ny * push;
    const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rel < 0) {
      const j = (-1.5 * rel) / (1 / a.mass + 1 / b.mass);
      a.vx -= (j * nx) / a.mass; a.vy -= (j * ny) / a.mass;
      b.vx += (j * nx) / b.mass; b.vy += (j * ny) / b.mass;
      const ram = (-rel - 0.25) * 20;
      if (ram > 0) {
        damage(0, (ram * 2 * b.mass) / (a.mass + b.mass), 1, 'ram');
        damage(1, (ram * 2 * a.mass) / (a.mass + b.mass), 0, 'ram');
      }
    }
  }

  // 4. cannon shells: two half-steps so fast shells cannot skip through a robot
  world.projectiles = world.projectiles.filter(q => {
    const t = robots[1 - q.owner];
    for (let i = 0; i < 2; i++) {
      q.x += q.vx / 2;
      q.y += q.vy / 2;
      const hx = t.x - q.x, hy = t.y - q.y;
      if (!t.out && hx * hx + hy * hy <= R * R) {
        damage(1 - q.owner, 13 * (1 + 0.1 * robots[q.owner].loadout.power), q.owner, 'cannon');
        t.vx += (q.vx * 2.5) / t.mass; // shells knock chargers back, heavy robots less
        t.vy += (q.vy * 2.5) / t.mass;
        return false;
      }
    }
    return q.x * q.x + q.y * q.y < (cfg.arenaRadius + 3) * (cfg.arenaRadius + 3);
  });

  // 5. up close you can see what the enemy is carrying
  const gx = b.x - a.x, gy = b.y - a.y;
  if (gx * gx + gy * gy < 9) { show(a, 0); show(b, 1); }

  // 6. cooldowns, KO, ring-out (only until the match is decided: the outro is just for show)
  const deciding = world.endTick === null;
  robots.forEach((r, p) => {
    if (r.weaponCd > 0) r.weaponCd--;
    if (r.abilityCd > 0) r.abilityCd--;
    if (r.shield > 0) r.shield--;
    if (!deciding) return;
    if (r.hp <= 0 && !r.dead) { r.hp = 0; r.dead = true; ev({ t: 'ko', who: p }); }
    if (!r.out && r.x * r.x + r.y * r.y > cfg.arenaRadius * cfg.arenaRadius) { r.out = true; r.outAt = world.tick; ev({ t: 'ringout', who: p }); }
  });
  if (world.endTick === null && robots.some(r => r.dead || r.out)) world.endTick = world.tick;
  world.tick++;
}

// a few extra ticks after a KO or ring-out so the replay shows the fall
export const isOver = w => w.tick > w.cfg.maxTicks || (w.endTick !== null && w.tick > w.endTick + w.cfg.outroTicks);
export const score = w => w.robots.map(r => (r.dead || r.out || !r.hpMax ? -1 : Math.floor((r.hp * 100) / r.hpMax)));

export function snapshot(world) {
  const { tick, cfg, robots, projectiles, events } = world;
  return {
    tick, arenaRadius: cfg.arenaRadius, robotRadius: cfg.robotRadius,
    robots: robots.map(r => ({
      x: r.x, y: r.y, z: r.z, heading: r.heading, hp: r.hp, hpMax: r.hpMax, loadout: r.loadout,
      shield: r.shield, firing: r.firing, flipAge: tick - r.flipAt, dead: r.dead, out: r.out,
    })),
    projectiles: projectiles.map(q => ({ x: q.x, y: q.y, owner: q.owner })),
    events,
  };
}

export function hud(f, p) {
  const r = f.robots[p];
  if (!r.loadout) return 'building…';
  const state = r.out ? ' · OUT' : r.dead ? ' · KO' : '';
  return `${Math.ceil(r.hp)}/${r.hpMax} hp · ${r.loadout.weapon} + ${r.loadout.ability}${state}`;
}

export function commentary(f, names) {
  return f.events.map(e => {
    switch (e.t) {
      case 'loadout': return `${names[e.p]}: invalid loadout (${e.error}), using the default robot`;
      case 'reveal': return `${names[e.who]} shows its weapon: ${e.weapon}`;
      case 'ability': return `${names[e.by]} uses ${e.kind}`;
      case 'hit': return `${names[e.by]} ${e.kind} → ${names[e.target]} −${e.dmg.toFixed(1)}`;
      case 'ko': return `KO! ${names[e.who]} is destroyed`;
      case 'ringout': return `RING OUT! ${names[e.who]} falls off the arena`;
      default: return null;
    }
  }).filter(Boolean);
}

// text view, for the terminal (`cli.mjs --watch`) and the arena's ASCII view
export const ascii = (frames, i, cols, rows, cellAspect) => renderAscii(frames, i, cols, rows, colors, cellAspect);

// 2D top-down view: used for debugging and as a fallback when WebGL is missing
export function draw(ctx, f) {
  const W = ctx.canvas.width, H = ctx.canvas.height, s = Math.min(W, H) / (2 * f.arenaRadius + 3);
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
  ctx.fillStyle = '#facc15';
  for (const q of f.projectiles) ctx.fillRect(X(q.x) - 3, Y(q.y) - 3, 6, 6);
  f.robots.forEach((r, p) => {
    const rad = f.robotRadius * s * (r.out ? Math.max(0.2, 1 + r.z / 4) : 1);
    ctx.globalAlpha = r.dead ? 0.4 : 1;
    ctx.fillStyle = colors[p];
    ctx.beginPath();
    ctx.arc(X(r.x), Y(r.y), rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = r.firing ? '#ef4444' : '#e5e7eb';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(X(r.x), Y(r.y));
    ctx.lineTo(X(r.x + cos(r.heading) * f.robotRadius * 1.6), Y(r.y + sin(r.heading) * f.robotRadius * 1.6));
    ctx.stroke();
    if (r.shield > 0) {
      ctx.strokeStyle = '#a5f3fc';
      ctx.beginPath();
      ctx.arc(X(r.x), Y(r.y), rad + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  ctx.fillStyle = '#fde68a';
  for (const e of f.events) if (e.t === 'hit') ctx.fillRect(X(e.x) - 4, Y(e.y) - 4, 8, 8);
}
