// Duel starter: a 4WD wedge pusher. No weapon: it gets under you and shoves you off the ring.
// Build phase (tick 0): return your design. Then, every tick: drive the two sides, spin or fire the weapon.
// Rules, parts and obs: AGENTS.md, "Duel". Try changes in the lab first: web/lab.html.
const design = {
  name: 'Brawler',
  chassis: { length: 0.55, width: 0.45, height: 0.11, material: 'aluminium' },
  armor: {
    front: { material: 'steel', thickness: 6 }, rear: { material: 'aluminium', thickness: 4 },
    left: { material: 'aluminium', thickness: 4 }, right: { material: 'aluminium', thickness: 4 },
    top: { material: 'aluminium', thickness: 2 },
  },
  drive: { layout: '4wd', motor: 'drive-L', gear: 14, wheelDiameter: 0.13, tire: 'rubber' },
  battery: { cells: 6, capacity: 2.5, x: -0.05 },
  weapon: { type: 'none' },
  wedge: true, // 15 kg limit: the lab shows the mass of every part
};

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { design };
  const { self, enemy, center, config } = o;
  const R = config.arenaRadius;

  // never drive off: near the edge and not facing inwards? turn back first
  if (center.distance > R - 0.8 && Math.abs(center.bearing) > 70) return steer(center.bearing, 0.6);

  // push outwards: if the enemy is nearer the center than us, go round it first
  const enemyR = Math.hypot(enemy.x, enemy.y);
  if (enemyR + 0.3 < center.distance && enemy.distance > 0.8) {
    const side = enemy.bearing > 0 ? -40 : 40; // pass beside it, not into it
    return steer(enemy.bearing + side, 0.8);
  }
  return steer(enemy.bearing, 1);
}

// tank drive towards a bearing (degrees, + = right); slow down while turning hard
function steer(bearing, throttle) {
  const turn = Math.max(-1, Math.min(1, bearing / 30));
  const t = throttle * Math.max(0, 1 - Math.abs(bearing) / 90);
  return { left: Math.max(-1, Math.min(1, t + turn)), right: Math.max(-1, Math.min(1, t - turn)) };
}
