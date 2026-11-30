// Duel starter: a heavy saw robot that charges straight in and dashes for the kill.
// Phase 'build' (tick 0): return your loadout. Then, every tick: steer, throttle, fire, ability.
// Rules and full obs: AGENTS.md, "Duel".
const loadout = { weapon: 'saw', ability: 'dash', armor: 4, engine: 3, power: 1 }; // armor+engine+power <= 8

/** @param {DuelObs} o @returns {DuelCommand} */
function tick(o) {
  if (o.phase === 'build') return { loadout };
  const { enemy, center, config } = o;

  // never fall off: near the edge and not facing inwards? turn back first
  if (center.distance > config.arenaRadius - 2.5 && Math.abs(center.bearing) > 60) return steer(center.bearing, 0.5);

  const cmd = steer(enemy.bearing, 1);
  cmd.fire = enemy.distance < 2.2;                                   // spin the saw when close
  cmd.ability = enemy.distance < 5 && Math.abs(enemy.bearing) < 8;   // dash only when lined up
  return cmd;
}

// turn towards a bearing (degrees, + = clockwise); slow down while turning hard
function steer(bearing, throttle) {
  return { turn: Math.max(-1, Math.min(1, bearing / 20)), throttle: Math.abs(bearing) > 90 ? 0.2 : throttle };
}
