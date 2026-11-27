// Radio Silence example with a tiny protocol: units that see energy announce it, the base relays,
// idle units follow the announcements instead of wandering blind.
// Message: [KEY, x, y, check]. The enemy hears it too and can copy or forge it: improve on that!
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const KEY = 0xa7;
const check = (x, y) => (x * 31 + y * 17 + KEY) & 255;
let wander = null; // where this unit is exploring to
let lead = null;   // last energy tile a teammate announced
let prev = null;   // where we were when we last tried to move
let jammed = false;

/** @param {AgentView} v @returns {AgentCommand} */
function tick(v) {
  const at = v.self ?? v.base; // ignore our own echo, or the base would relay itself forever
  const heard = v.inbox.filter(m => m.x !== at.x || m.y !== at.y).map(m => m.data)
    .filter(d => d[0] === KEY && d[3] === check(d[1], d[2]));
  if (heard.length) lead = { x: heard[0][1], y: heard[0][2] };

  if (v.role === 'base') { // relay what we hear: the base sits where everyone passes by
    return { spawn: v.bank >= 2 * v.config.unitCost && v.tick < 220, say: heard[0] };
  }

  const u = v.self;
  // move cancelled? teammates with the same code picked the same tile: break the tie at random
  jammed = prev !== null && prev.x === u.x && prev.y === u.y;
  prev = null;
  const food = v.tiles.filter(t => t.energy >= 5 && !v.units.some(o => o.id !== u.id && o.x === t.x && o.y === t.y));
  const rich = food.reduce((a, t) => (!a || t.energy > a.energy ? t : a), null);
  const say = rich && rich.energy >= 30 ? [KEY, rich.x, rich.y, check(rich.x, rich.y)] : undefined;

  if (u.carry >= v.config.carryMax) return { ...go(v, v.base), say };
  const here = v.tiles.find(t => t.x === u.x && t.y === u.y);
  if (here.energy >= 5 && !(u.x === v.base.x && u.y === v.base.y)) return { say }; // harvest
  if (food.length) return { ...go(v, nearest(u, food)), say };
  if (u.carry > 0 && dist(u, v.base) < 6) return go(v, v.base);
  if (lead && dist(u, lead) > v.config.vision) return go(v, lead);
  lead = null; // got there and nothing left: forget it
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
