// Duel example: a cannon robot that keeps its distance and shoots where the enemy WILL be.
const loadout = { weapon: 'cannon', ability: 'shield', armor: 2, engine: 3, power: 3 };
const SHELL_SPEED = 0.6; // m/tick, from the rules

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { loadout };
  const { self, enemy, center, config } = o;

  if (center.distance > config.arenaRadius - 3 && Math.abs(center.bearing) > 45) return steer(center.bearing, 0.6);

  // lead the target: where will it be when the shell arrives?
  const t = enemy.distance / SHELL_SPEED;
  const aim = bearingTo(self, enemy.x + enemy.vx * t, enemy.y + enemy.vy * t);

  // too close: run sideways round the arena (forwards is faster than reverse), never straight back
  if (enemy.distance < 4.5 && enemy.weapon !== 'cannon') {
    const side = enemy.bearing > 0 ? -1 : 1; // turn away from the side it's coming from
    const flee = steer(enemy.bearing + 110 * side, 1);
    flee.fire = Math.abs(aim) < 6;
    flee.ability = enemy.distance < 2;
    return flee;
  }

  const cmd = steer(aim, enemy.distance > 8 ? 0.6 : 0);
  cmd.throttle = enemy.distance > 8 ? 0.6 : 0; // keep the range, stand still to aim
  cmd.fire = Math.abs(aim) < 4;

  // shield when something is about to hit us
  const incoming = o.projectiles.some(p => !p.mine && Math.hypot(p.x - self.x, p.y - self.y) < 2);
  cmd.ability = incoming || (enemy.distance < 2 && enemy.weapon === 'saw');
  return cmd;
}

function bearingTo(self, x, y) {
  let d = (Math.atan2(y - self.y, x - self.x) * 180) / Math.PI - self.heading;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

function steer(bearing, throttle) {
  return { turn: Math.max(-1, Math.min(1, bearing / 15)), throttle: Math.abs(bearing) > 90 ? 0.2 : throttle };
}
