// Wanders at random. The baseline every bot should beat.
const DIRS = ['N', 'S', 'E', 'W'];

/** @param {Obs} obs @returns {Commands} */
function tick(obs) {
  const units = {};
  for (const u of obs.units) {
    if (u.player === obs.me && Math.random() < 0.5) units[u.id] = { move: DIRS[Math.floor(Math.random() * 4)] };
  }
  return { units, spawn: Math.random() < 0.1 };
}
