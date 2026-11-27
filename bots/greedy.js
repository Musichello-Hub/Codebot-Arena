// Starter bot: every unit walks to the nearest energy tile, harvests until full, walks home.
// Full API: AGENTS.md. console.log() output shows in the arena log panel, tick by tick.

const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };

/** @param {Obs} obs @returns {Commands} */
function tick(obs) {
  const { me, width, height, energy, units, bases, bank, config } = obs;
  const base = bases[me];
  const mine = units.filter(u => u.player === me);
  const taken = new Set(); // energy tiles a teammate already went for
  const blocked = new Set(units.map(u => u.y * width + u.x)); // tiles with a unit, plus planned moves
  const commands = {};

  for (const u of mine) {
    let target = base;
    if (u.carry < config.carryMax) {
      let best = Infinity;
      for (let i = 0; i < energy.length; i++) {
        if (energy[i] < 5 || taken.has(i)) continue;
        const x = i % width, y = Math.floor(i / width);
        const d = Math.abs(x - u.x) + Math.abs(y - u.y);
        if (d < best) { best = d; target = { x, y, i }; }
      }
      if (target.i !== undefined) taken.add(target.i);
    }
    const dir = toward(u, target, blocked, width, height);
    if (dir) commands[u.id] = { move: dir }; // no command = stay and harvest
  }

  return { units: commands, spawn: mine.length < 6 && bank[me] >= config.unitCost };
}

// Direction that gets closer to `to`; if that tile is blocked, any free side step (breaks deadlocks).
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
