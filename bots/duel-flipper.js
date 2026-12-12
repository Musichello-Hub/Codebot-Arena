// Duel example: a pneumatic flipper. Comes at you from the side (a wedge facing it cannot be flipped), drives its plate under you and
// fires: you fly, maybe land upside down, maybe off the ring. Upside down itself? It fires to self-right.
const design = {
  name: 'Flipper',
  chassis: { length: 0.6, width: 0.45, height: 0.11, material: 'aluminium' },
  armor: {
    front: { material: 'steel', thickness: 4 }, rear: { material: 'aluminium', thickness: 3 },
    left: { material: 'aluminium', thickness: 3 }, right: { material: 'aluminium', thickness: 3 },
    top: { material: 'polycarbonate', thickness: 3 },
  },
  drive: { layout: '4wd', motor: 'drive-M', gear: 16, wheelDiameter: 0.12, tire: 'rubber' },
  battery: { cells: 6, capacity: 2.5, x: 0 },
  weapon: { type: 'flipper', bore: 50, stroke: 0.12, pressure: 10, tank: 0.35 },
  wedge: false, // the flipper plate works as a wedge
};

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { design };
  const { self, enemy, center, config } = o;
  if (self.inverted) return { fire: true }; // self-right
  const R = config.arenaRadius;
  if (center.distance > R - 1.2 && Math.abs(center.bearing) > 70) return steer(center.bearing, 0.6);

  // the plate reaches about 0.35 m past our half-length (0.3 m); the enemy's half-size is unknown, guess 0.25
  const inReach = enemy.distance < 0.3 + 0.25 + 0.25 && Math.abs(enemy.bearing) < 20 && !enemy.airborne;
  // a wedge facing us can't be flipped (the plate slides up it): if they face us, go round to their side
  const toUs = (Math.atan2(self.y - enemy.y, self.x - enemy.x) * 180) / Math.PI;
  const facing = Math.abs(wrap(toUs - enemy.heading)) < 50;
  if (facing && enemy.distance < 2) return steer(enemy.bearing + (wrap(toUs - enemy.heading) > 0 ? -100 : 100), 1);
  const cmd = steer(enemy.bearing, 1);
  cmd.fire = inReach && self.weapon.ready;
  return cmd;
}

const wrap = d => ((((d + 180) % 360) + 360) % 360) - 180;

function steer(bearing, throttle) {
  const turn = Math.max(-1, Math.min(1, bearing / 30));
  const t = throttle * Math.max(0, 1 - Math.abs(bearing) / 90);
  return { left: Math.max(-1, Math.min(1, t + turn)), right: Math.max(-1, Math.min(1, t - turn)) };
}
