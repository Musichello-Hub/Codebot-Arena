// Duel example: a horizontal bar spinner. Spins up on the far side of the arena, then charges; a big hit
// slows the bar down, so it retreats and spins up again before the next one.
const design = {
  name: 'Spinner',
  chassis: { length: 0.5, width: 0.42, height: 0.08, material: 'aluminium' },
  armor: {
    front: { material: 'steel', thickness: 3 }, rear: { material: 'aluminium', thickness: 3 },
    left: { material: 'aluminium', thickness: 3 }, right: { material: 'aluminium', thickness: 3 },
    top: { material: 'uhmw', thickness: 4 },
  },
  drive: { layout: '2wd', motor: 'drive-M', gear: 12, wheelDiameter: 0.1, tire: 'rubber', wheelX: 0.05 },
  battery: { cells: 6, capacity: 4, x: -0.1 }, // 240 A: enough for the bar and the wheels at once
  weapon: { type: 'spinner', shape: 'bar', mass: 2.5, radius: 0.22, teeth: 2, motor: 'weapon-L', belt: 1.3 },
  wedge: true,
};
const FULL_RPM = 2800; // the lab's spin-up test: about 2 s to get here, ~1.8 kJ in the bar

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { design };
  const { self, enemy, center, config } = o;
  const cmd = { weapon: 1 };
  // upside down the bar is behind us (heading is always the way the wheels drive): flip every bearing
  const steer = (bearing, throttle) => {
    if (!self.inverted) return drive(bearing, throttle, self.turnRate);
    const c = drive(wrap(bearing + 180), throttle, self.turnRate);
    return { left: -c.right, right: -c.left };
  };
  const R = config.arenaRadius;

  // the edge: where we will be in 0.6 s, not where we are. A charge carries us 2-3 m past the hit
  const outward = (self.x * self.vx + self.y * self.vy) / Math.max(0.01, center.distance);
  if (center.distance + 0.6 * outward > R - 0.6) { // brake towards the center (heading frame, either way up)
    return Math.abs(center.bearing) > 90 ? { left: -1, right: -1, ...cmd } : { ...drive(center.bearing, 1, self.turnRate), ...cmd };
  }
  if (center.distance > R - 1.2 && Math.abs(center.bearing) > 60) return { ...steer(center.bearing, 0.6), ...cmd };
  if (self.weapon.rpm > FULL_RPM) { // charged: go and hit; creep up on one at the edge, or we follow it off
    const atEdge = Math.hypot(enemy.x, enemy.y) > R - 1.5;
    return { ...steer(enemy.bearing, atEdge ? 0.35 : 1), ...cmd };
  }
  // not yet, and they are coming: face them, the bar is in the way whatever its speed
  if (enemy.distance < 2.5) return { ...steer(enemy.bearing, 0), ...cmd };
  // spinning up: hold the middle (the edge is where we lose), facing the enemy
  if (center.distance > 0.8) return { ...steer(center.bearing, 0.5), ...cmd };
  return { ...steer(enemy.bearing, 0), ...cmd };
}

const wrap = d => ((((d + 180) % 360) + 360) % 360) - 180;

// a 2wd spinner turns fast (up to ~3 turns/s): aim where the heading will be in 0.15 s, or it overshoots and spins
function drive(bearing, throttle, turnRate) {
  const turn = Math.max(-1, Math.min(1, (bearing - 0.15 * turnRate) / 30));
  const t = throttle * Math.max(0, 1 - Math.abs(bearing) / 90);
  return { left: Math.max(-1, Math.min(1, t + turn)), right: Math.max(-1, Math.min(1, t - turn)) };
}
