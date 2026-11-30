// Duel example: a fast flipper that circles to the centre side of the enemy, then shoves it outwards.
const loadout = { weapon: 'flipper', ability: 'dash', armor: 2, engine: 4, power: 2 };

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { loadout };
  const { self, enemy, center, config } = o;

  if (center.distance > config.arenaRadius - 2.5 && Math.abs(center.bearing) > 60) return steer(center.bearing, 0.6);

  // stand between the enemy and the centre: a flip from there pushes it towards the edge
  const ed = Math.hypot(enemy.x, enemy.y) || 1;
  const spotX = enemy.x - (enemy.x / ed) * 1.8, spotY = enemy.y - (enemy.y / ed) * 1.8;
  const toSpot = Math.hypot(spotX - self.x, spotY - self.y);

  const lined = toSpot < 1.2 || enemy.distance < 1.8; // good enough: face it and strike
  const cmd = lined ? steer(enemy.bearing, 0.8) : steer(bearingTo(self, spotX, spotY), 1);
  cmd.fire = enemy.distance < 1.8 && Math.abs(enemy.bearing) < 30;
  cmd.ability = lined && enemy.distance < 4 && Math.abs(enemy.bearing) < 10 && ed > config.arenaRadius * 0.5;
  return cmd;
}

function bearingTo(self, x, y) {
  let d = (Math.atan2(y - self.y, x - self.x) * 180) / Math.PI - self.heading;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

function steer(bearing, throttle) {
  return { turn: Math.max(-1, Math.min(1, bearing / 20)), throttle: Math.abs(bearing) > 90 ? 0.2 : throttle };
}
