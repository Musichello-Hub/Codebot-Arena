// Radio Silence starter: each copy of this code runs ONE agent (a unit or the base) and never talks.
// Top-level variables are this agent's private memory. Rules: AGENTS.md, "Radio Silence".
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
let wander = null; // where this unit is exploring to
let prev = null;   // where we were when we last tried to move
let jammed = false;

/** @param {AgentView} v @returns {AgentCommand} */
function tick(v) {
  if (v.role === 'base') return { spawn: v.bank >= 2 * v.config.unitCost && v.tick < 220 };

  const u = v.self;
  // move cancelled? teammates with the same code picked the same tile: break the tie at random
  jammed = prev !== null && prev.x === u.x && prev.y === u.y;
  prev = null;
  if (u.carry >= v.config.carryMax) return go(v, v.base);
  const here = v.tiles.find(t => t.x === u.x && t.y === u.y);
  if (here.energy >= 5 && !(u.x === v.base.x && u.y === v.base.y)) return {}; // stay: harvest
  const food = v.tiles.filter(t => t.energy >= 5 && !v.units.some(o => o.x === t.x && o.y === t.y));
  if (food.length) return go(v, nearest(u, food));
  if (u.carry > 0 && dist(u, v.base) < 6) return go(v, v.base);
  if (!wander || (wander.x === u.x && wander.y === u.y)) {
    wander = { x: Math.floor(Math.random() * v.width), y: Math.floor(Math.random() * v.height) };
  }
  return go(v, wander);
}

const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function nearest(u, list) {
  return list.reduce((best, t) => (dist(u, t) < dist(u, best) ? t : best));
}

function go(v, to) {
  const u = v.self, dx = to.x - u.x, dy = to.y - u.y;
  if (!dx && !dy) return {};
  const hx = dx > 0 ? 'E' : 'W', hy = dy > 0 ? 'S' : 'N';
  const best = Math.abs(dx) >= Math.abs(dy) ? [dx && hx, dy && hy] : [dy && hy, dx && hx];
  const free = [...best.filter(Boolean), 'N', 'E', 'S', 'W'].filter(d => {
    const x = u.x + DIRS[d][0], y = u.y + DIRS[d][1];
    return x >= 0 && y >= 0 && x < v.width && y < v.height && !v.units.some(o => o.x === x && o.y === y);
  });
  if (!free.length) return {};
  prev = { x: u.x, y: u.y };
  return { move: jammed ? free[Math.floor(Math.random() * free.length)] : free[0] };
}
