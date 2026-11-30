// Harvest: gather energy, bank it at your base, fight over the rich tiles.
// A mode is a mod: any file exporting these functions can be loaded with `node cli.mjs --mode file.js`.
// Rules must be deterministic: use the `random` passed to setup, never Math.random or Date.
export const name = 'harvest';
export const colors = ['#38bdf8', '#f472b6'];
export const defaults = {
  width: 24, height: 24, maxTicks: 300,
  startBank: 100, unitCost: 50, hp: 3,
  carryMax: 40, harvestRate: 5, regrowEvery: 4, density: 0.12,
};

const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
// bot output is untrusted: only own-property direction names count
const dir = d => (typeof d === 'string' && Object.hasOwn(DIRS, d) ? DIRS[d] : null);

export function setup({ players, random, ...overrides }) {
  if (players !== 2) throw new Error('harvest is a 2-player mode');
  const cfg = { ...defaults, ...overrides };
  const { width: w, height: h } = cfg;
  const n = w * h;
  const max = new Array(n).fill(0);
  // point-symmetric map: tile i mirrors tile n-1-i, so both sides are identical
  for (let i = 0; i < n / 2; i++) {
    if (random() < cfg.density) max[i] = max[n - 1 - i] = 20 + Math.floor(random() * 80);
  }
  const bases = [{ x: 2, y: 2 }, { x: w - 3, y: h - 3 }];
  for (const b of bases) max[b.y * w + b.x] = 0;
  const world = {
    cfg, w, h, max, energy: max.slice(), bases, tick: 0, fx: [],
    bank: [cfg.startBank, cfg.startBank], units: [], nextId: 1,
  };
  bases.forEach((b, p) => world.units.push({ id: world.nextId++, player: p, x: b.x, y: b.y, hp: cfg.hp, carry: 0 }));
  return world;
}

export function observe(world, me) {
  const { cfg, tick, w, h, energy, max, bases, bank, units } = world;
  return structuredClone({ me, tick, width: w, height: h, config: cfg, energy, energyMax: max, bases, bank, units });
}

export function step(world, actions) {
  const { cfg, w, h, energy, bases, bank } = world;
  const cmd = new Map();
  actions.forEach((a, p) => {
    const list = a && typeof a === 'object' && a.units && typeof a.units === 'object' ? a.units : {};
    for (const u of world.units) {
      const c = u.player === p ? list[u.id] : null; // you can only command your own units
      if (c && typeof c === 'object') cmd.set(u, c);
    }
  });

  // 1. attacks resolve simultaneously; the dead drop their cargo
  world.fx = [];
  const dmg = new Map();
  for (const [u, c] of cmd) {
    const d = dir(c.attack);
    if (!d) continue;
    const tx = u.x + d[0], ty = u.y + d[1];
    world.fx.push({ x: u.x, y: u.y, tx, ty });
    const t = world.units.find(v => v.x === tx && v.y === ty);
    if (t && t.player !== u.player) dmg.set(t, (dmg.get(t) ?? 0) + 1);
  }
  for (const [t, n] of dmg) t.hp -= n;
  for (const u of world.units) if (u.hp <= 0) energy[u.y * w + u.x] += u.carry;
  const alive = (world.units = world.units.filter(u => u.hp > 0));

  // 2. moves resolve simultaneously: cancelled if off-map or landing on a shared tile.
  // Swaps are allowed on purpose: cancelling them deadlocked naive bots head-on forever.
  const dest = new Map(alive.map(u => [u, { x: u.x, y: u.y }]));
  const moving = new Set();
  for (const u of alive) {
    const c = cmd.get(u);
    const d = c && !dir(c.attack) && dir(c.move);
    if (!d) continue;
    const x = u.x + d[0], y = u.y + d[1];
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    dest.set(u, { x, y });
    moving.add(u);
  }
  const cancel = u => { dest.set(u, { x: u.x, y: u.y }); moving.delete(u); };
  // each pass cancels at least one mover and stationary units never share a tile, so this ends
  for (let changed = true; changed;) {
    changed = false;
    const count = new Map();
    for (const p of dest.values()) count.set(p.y * w + p.x, (count.get(p.y * w + p.x) ?? 0) + 1);
    for (const u of moving) {
      const p = dest.get(u);
      if (count.get(p.y * w + p.x) > 1) { cancel(u); changed = true; }
    }
  }
  for (const u of moving) Object.assign(u, dest.get(u));

  // 3. units on their base bank their cargo; units with no command harvest
  for (const u of alive) {
    const b = bases[u.player], i = u.y * w + u.x;
    if (u.x === b.x && u.y === b.y) { bank[u.player] += u.carry; u.carry = 0; }
    else if (!cmd.has(u)) {
      const take = Math.min(cfg.harvestRate, energy[i], cfg.carryMax - u.carry);
      energy[i] -= take;
      u.carry += take;
    }
  }

  // 4. spawn on a free base tile
  actions.forEach((a, p) => {
    const b = bases[p];
    if (a?.spawn === true && bank[p] >= cfg.unitCost && !alive.some(u => u.x === b.x && u.y === b.y)) {
      bank[p] -= cfg.unitCost;
      alive.push({ id: world.nextId++, player: p, x: b.x, y: b.y, hp: cfg.hp, carry: 0 });
    }
  });

  // 5. regrow
  world.tick++;
  if (world.tick % cfg.regrowEvery === 0) {
    for (let i = 0; i < energy.length; i++) if (energy[i] < world.max[i]) energy[i]++;
  }
}

export const isOver = world => world.tick >= world.cfg.maxTicks;
// one line per player for the arena scoreboard
export const hud = (f, p) => `${f.bank[p]} banked · ${f.units.filter(u => u.player === p).length} units`;
export const score = world => world.bank.slice();

export function snapshot(world) {
  const { tick, w, h, bases, bank, energy, units, fx, cfg } = world;
  return {
    tick, width: w, height: h, bases, carryMax: cfg.carryMax, hpMax: cfg.hp,
    bank: bank.slice(), energy: energy.slice(), units: units.map(u => ({ ...u })), fx,
  };
}

// Browser only. Modes own their rendering so a mod is a single self-contained file.
export function draw(ctx, f) {
  const { width: w, height: h } = f;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const s = Math.floor(Math.min(W / w, H / h));
  ctx.fillStyle = '#0b0f14';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < w * h; i++) {
    const x = (i % w) * s, y = Math.floor(i / w) * s;
    ctx.fillStyle = f.energy[i] > 0 ? `rgba(250,204,21,${0.15 + 0.85 * Math.min(1, f.energy[i] / 100)})` : '#151b23';
    ctx.fillRect(x + 1, y + 1, s - 2, s - 2);
  }
  f.bases.forEach((b, p) => {
    ctx.strokeStyle = colors[p];
    ctx.lineWidth = 3;
    ctx.strokeRect(b.x * s + 2, b.y * s + 2, s - 4, s - 4);
  });
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 2;
  for (const a of f.fx) {
    ctx.beginPath();
    ctx.moveTo(a.x * s + s / 2, a.y * s + s / 2);
    ctx.lineTo(a.tx * s + s / 2, a.ty * s + s / 2);
    ctx.stroke();
  }
  for (const u of f.units) {
    const cx = u.x * s + s / 2, cy = u.y * s + s / 2;
    ctx.fillStyle = colors[u.player];
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.36, 0, Math.PI * 2);
    ctx.fill();
    if (u.carry > 0) {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.22 * Math.sqrt(u.carry / f.carryMax), 0, Math.PI * 2);
      ctx.fill();
    }
    if (u.hp < f.hpMax) { // damaged: white ring shows remaining hp
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.44, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * u.hp) / f.hpMax);
      ctx.stroke();
    }
  }
}
