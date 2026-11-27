// Harvests like greedy, punches any adjacent enemy, and sends every third unit hunting.
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/** @param {Obs} obs @returns {Commands} */
function tick(obs) {
  const { me, width, height, energy, units, bases, bank, config } = obs;
  const blocked = new Set(units.map(u => u.y * width + u.x));
  const mine = units.filter(u => u.player === me);
  const enemies = units.filter(u => u.player !== me);
  const food = [];
  for (let i = 0; i < energy.length; i++) if (energy[i] >= 5) food.push({ x: i % width, y: Math.floor(i / width) });
  const commands = {};

  for (const u of mine) {
    const hit = Object.keys(DIRS).find(d => enemies.some(e => e.x === u.x + DIRS[d][0] && e.y === u.y + DIRS[d][1]));
    if (hit) { commands[u.id] = { attack: hit }; continue; }
    let target;
    if (u.id % 3 === 0 && enemies.length) target = nearest(u, enemies);
    else if (u.carry >= config.carryMax) target = bases[me];
    else target = nearest(u, food) ?? bases[me];
    const dir = toward(u, target, blocked, width, height);
    if (dir) commands[u.id] = { move: dir };
  }

  return { units: commands, spawn: mine.length < 8 && bank[me] >= config.unitCost };
}

function nearest(u, list) {
  let best, bd = Infinity;
  for (const t of list) {
    const d = Math.abs(t.x - u.x) + Math.abs(t.y - u.y);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

function toward(u, to, blocked, w, h) {
  const dx = to.x - u.x, dy = to.y - u.y;
  if (!dx && !dy) return null;
  const hx = dx > 0 ? 'E' : 'W', hy = dy > 0 ? 'S' : 'N';
  const best = Math.abs(dx) >= Math.abs(dy) ? [dx && hx, dy && hy] : [dy && hy, dx && hx];
  for (const d of [...best.filter(Boolean), 'N', 'E', 'S', 'W']) {
    const x = u.x + DIRS[d][0], y = u.y + DIRS[d][1];
    if (x >= 0 && y >= 0 && x < w && y < h && !blocked.has(y * w + x)) {
      blocked.add(y * w + x);
      return d;
    }
  }
  return null;
}
