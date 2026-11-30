// Radio Silence: Harvest's map, economy and combat, but every unit (and the base) is its own isolated
// copy of your program with a small field of view. Teammates share nothing: they coordinate only by
// radio, and the enemy hears every message too. Designing the protocol is the game.
import * as harvest from './harvest.js';

export const name = 'radio';
export const agents = true; // observe/step speak per agent; run bots through src/swarm.js
export const colors = harvest.colors;
export const defaults = { ...harvest.defaults, vision: 4, radioRange: 8, radioBytes: 8 };
export const isOver = harvest.isOver;
export const score = harvest.score;
export const hud = harvest.hud;

const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

export function setup({ players, random, ...overrides }) {
  const world = harvest.setup({ players, random, ...defaults, ...overrides });
  world.radio = []; // messages sent last tick, heard this tick
  return world;
}

export function observe(world, me) {
  const { cfg, tick, w, h, units, bases, energy, bank, radio } = world;
  const look = at => {
    const tiles = [];
    for (let y = Math.max(0, at.y - cfg.vision); y <= Math.min(h - 1, at.y + cfg.vision); y++) {
      for (let x = Math.max(0, at.x - cfg.vision); x <= Math.min(w - 1, at.x + cfg.vision); x++) {
        if (dist(at, { x, y }) <= cfg.vision) tiles.push({ x, y, energy: energy[y * w + x] });
      }
    }
    return {
      tiles,
      units: units.filter(u => dist(at, u) <= cfg.vision),
      // sender team is not included on purpose: authenticating messages is part of the game
      inbox: radio.filter(m => dist(at, m) <= cfg.radioRange).map(m => ({ x: m.x, y: m.y, data: m.data })),
    };
  };
  const common = { me, tick, width: w, height: h, config: cfg, base: bases[me] };
  const views = { base: { role: 'base', ...common, bank: bank[me], ...look(bases[me]) } };
  for (const u of units) if (u.player === me) views[u.id] = { role: 'unit', ...common, self: u, ...look(u) };
  return structuredClone(views);
}

export function step(world, actions) {
  const { cfg } = world;
  const radio = [];
  const say = (p, at, data) => {
    if (Array.isArray(data) && data.length > 0) {
      // fresh array of bytes: nothing the bot made (or its realm's prototypes) ends up in the world
      const bytes = Array.from({ length: Math.min(data.length, cfg.radioBytes) }, (_, i) => (Number.isInteger(data[i]) ? data[i] & 255 : 0));
      radio.push({ x: at.x, y: at.y, player: p, data: bytes });
    }
  };
  const perPlayer = actions.map((a, p) => {
    const cmds = a && typeof a === 'object' ? a : {};
    const get = id => (Object.hasOwn(cmds, id) && cmds[id] && typeof cmds[id] === 'object' ? cmds[id] : null);
    const units = {};
    for (const u of world.units) {
      const c = u.player === p ? get(u.id) : null;
      if (!c) continue;
      say(p, u, c.say);
      // only real orders count, so a unit that just talks still harvests
      if (c.move !== undefined || c.attack !== undefined) units[u.id] = { move: c.move, attack: c.attack };
    }
    const b = get('base');
    say(p, world.bases[p], b?.say);
    return { units, spawn: b?.spawn === true };
  });
  harvest.step(world, perPlayer);
  world.radio = radio;
}

export function snapshot(world) {
  return { ...harvest.snapshot(world), radio: world.radio, vision: world.cfg.vision };
}

export function draw(ctx, f) {
  harvest.draw(ctx, f);
  const s = Math.floor(Math.min(ctx.canvas.width / f.width, ctx.canvas.height / f.height));
  ctx.lineWidth = 2;
  ctx.setLineDash([3, 3]);
  for (const m of f.radio) { // radio pulse where a message was sent
    ctx.strokeStyle = colors[m.player];
    ctx.beginPath();
    ctx.arc(m.x * s + s / 2, m.y * s + s / 2, s * 0.8, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
