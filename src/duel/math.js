// Deterministic math for the Duel simulation.
// Physics uses floats, but only + - * / and Math.sqrt, which IEEE 754 makes identical in every JS engine.
// Math.sin/cos/atan2/exp/pow are NOT guaranteed identical across engines, so we bring our own, built from
// those exact operations only. test/duel.test.js checks that the simulation files never call the others.

// sin in degrees: Bhaskara I approximation (max error 0.0016)
export function sin(deg) {
  let d = deg % 360;
  if (d < 0) d += 360;
  const sign = d < 180 ? 1 : -1;
  if (d >= 180) d -= 180;
  return (sign * 4 * d * (180 - d)) / (40500 - d * (180 - d));
}
export const cos = deg => sin(deg + 90);

// atan2 in degrees, -180..180 (max error ~0.3°)
export function atan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  const z = Math.min(ax, ay) / Math.max(ax, ay);
  let a = 45 * z + 15.64 * z * (1 - z);
  if (ay > ax) a = 90 - a;
  if (x < 0) a = 180 - a;
  return y < 0 ? -a : a;
}

export function wrap(deg) {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const len = (x, y) => Math.sqrt(x * x + y * y);
