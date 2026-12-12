// Test bench for the lab: the match physics on one robot, alone, with instruments attached.
// Every test returns time series (for charts) and a summary (for the spec sheet).
import { build } from './design.js';
import { spawn, stepRobot, DT } from './physics.js';

export const TESTS = {
  drive: 'Full throttle straight ahead from rest',
  push: 'Full throttle against an immovable wall',
  weapon: 'Weapon spin-up from rest, robot held on the stand',
  endurance: 'Full throttle in circles, weapon on, until the battery is flat',
};

const SAMPLE = 0.05; // s between samples

export function bench(design, test) {
  const spec = build(design);
  const r = spawn(spec, 0, 0, 0, 1, 0);
  const env = { events: [], frozen: true };
  const series = { t: [], speed: [], amps: [], volts: [], rpm: [], energy: [], force: [], charge: [] };
  const record = (t, force = 0) => {
    series.t.push(t);
    series.speed.push(Math.sqrt(r.vx * r.vx + r.vy * r.vy));
    series.amps.push(r.current);
    series.volts.push(r.volts);
    series.rpm.push((r.weaponSpeed * 60) / (2 * Math.PI));
    series.energy.push(spec.weapon.inertia ? 0.5 * spec.weapon.inertia * r.weaponSpeed * r.weaponSpeed : 0);
    series.force.push(force);
    series.charge.push(Math.max(0, 1 - r.used / spec.battery.capacity));
  };
  const seconds = { drive: 3, push: 3, weapon: 10, endurance: 600 }[test];
  if (!seconds) throw new Error(`unknown test ${test}`);
  r.cmd = {
    left: test === 'weapon' ? 0 : 1, right: test === 'endurance' ? 0.6 : test === 'weapon' ? 0 : 1,
    weapon: test === 'drive' || test === 'push' ? 0 : 1, fire: false,
  };
  let t = 0, next = 0, force = 0;
  record(0);
  while (t < seconds - 1e-9) {
    const vx = r.vx;
    stepRobot(r, env);
    if (test === 'push') { // the wall: whatever the wheels push, it pushes back
      force = ((r.vx - vx) * spec.mass) / DT;
      r.vx = r.vy = r.w = 0; r.x = r.y = 0;
    }
    if (test === 'weapon') { r.vx = r.vy = r.w = 0; r.x = r.y = 0; }
    t += DT;
    if (t >= next + SAMPLE - 1e-9) { next = t; record(t, force); }
    if (test === 'endurance' && r.volts <= 0) break;
  }

  const last = k => series[k][series[k].length - 1];
  const reach = (k, frac) => { // time to reach frac of the final value
    const goal = frac * Math.max(...series[k]);
    return series.t[series[k].findIndex(v => v >= goal)] ?? null;
  };
  const summary = {
    drive: () => ({ topSpeed: Math.max(...series.speed), to90: reach('speed', 0.9), peakAmps: Math.max(...series.amps) }),
    push: () => ({ force: Math.max(...series.force.slice(5)), amps: last('amps'), volts: last('volts') }),
    weapon: () => ({ rpm: last('rpm'), energy: last('energy'), to90: reach('rpm', 0.9), peakAmps: Math.max(...series.amps) }),
    endurance: () => ({ minutes: last('t') / 60, flat: r.volts <= 0 }),
  }[test]();
  return { test, series, summary };
}
