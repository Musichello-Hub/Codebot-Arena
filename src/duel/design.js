// A Duel robot is a design: plain JSON with parts from the catalog (parts.js).
// parseDesign() checks it (bot output is untrusted); build() turns it into the numbers the physics and
// the lab need. Missing fields take the default robot's values, so a design can be as short as you like.
import { MATERIALS, MOTORS, TIRES, BATTERY, FIXED, LIMITS, WEAPONS, FACES, G } from './parts.js';

const PI = Math.PI;
const plate = (material, thickness) => ({ material, thickness });

export const DEFAULT_WEAPONS = {
  none: { type: 'none' },
  spinner: { type: 'spinner', shape: 'bar', mass: 2, radius: 0.2, teeth: 2, motor: 'weapon-S', belt: 1.5 },
  drum: { type: 'drum', mass: 2.5, radius: 0.07, teeth: 2, motor: 'weapon-S', belt: 1 },
  flipper: { type: 'flipper', bore: 40, stroke: 0.1, pressure: 8, tank: 0.4 },
};

export const DEFAULT_DESIGN = {
  name: 'Default',
  chassis: { length: 0.5, width: 0.4, height: 0.1, material: 'aluminium' },
  armor: {
    front: plate('steel', 4), rear: plate('aluminium', 3), left: plate('aluminium', 3),
    right: plate('aluminium', 3), top: plate('aluminium', 2),
  },
  drive: { layout: '2wd', motor: 'drive-M', gear: 12, wheelDiameter: 0.1, tire: 'rubber', wheelX: -0.08 },
  battery: { cells: 4, capacity: 2.2, x: 0 },
  weapon: { type: 'none' },
  wedge: true,
};

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);

// returns [design, error]; on any error the default robot is used instead, never a crash
export function parseDesign(input, massLimit = LIMITS.mass) {
  try {
    const d = normalize(input);
    const spec = build(d);
    if (spec.mass > massLimit + 1e-9) throw new Error(`mass ${spec.mass.toFixed(2)} kg is over the ${massLimit} kg limit`);
    return [d, null];
  } catch (e) {
    return [DEFAULT_DESIGN, e.message];
  }
}

function normalize(input) {
  if (!isObj(input)) throw new Error('no design returned in the build phase');
  const num = (v, fallback, [lo, hi], what) => {
    const n = v === undefined ? fallback : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be a number from ${lo} to ${hi}`);
    return n;
  };
  const pick = (v, fallback, options, what) => {
    const s = v === undefined ? fallback : v;
    if (typeof s !== 'string' || !Object.hasOwn(options, s)) throw new Error(`${what} must be one of ${Object.keys(options).join(', ')}`);
    return s;
  };
  const D = DEFAULT_DESIGN;
  const c = own(input, 'chassis'), a = own(input, 'armor'), dr = own(input, 'drive'), b = own(input, 'battery'), w = own(input, 'weapon');
  const chassis = {
    length: num(own(c, 'length'), D.chassis.length, LIMITS.length, 'chassis.length'),
    width: num(own(c, 'width'), D.chassis.width, LIMITS.width, 'chassis.width'),
    height: num(own(c, 'height'), D.chassis.height, LIMITS.height, 'chassis.height'),
    material: pick(own(c, 'material'), D.chassis.material, MATERIALS, 'chassis.material'),
  };
  const armor = {};
  for (const f of FACES) {
    const p = own(a, f);
    armor[f] = {
      material: pick(own(p, 'material'), D.armor[f].material, MATERIALS, `armor.${f}.material`),
      thickness: num(own(p, 'thickness'), D.armor[f].thickness, LIMITS.armor, `armor.${f}.thickness (mm)`),
    };
  }
  const layout = own(dr, 'layout') ?? D.drive.layout;
  if (layout !== '2wd' && layout !== '4wd') throw new Error("drive.layout must be '2wd' or '4wd'");
  const motor = pick(own(dr, 'motor'), D.drive.motor, MOTORS, 'drive.motor');
  if (MOTORS[motor].use !== 'drive') throw new Error(`drive.motor ${motor} is a weapon motor`);
  const wheelDiameter = num(own(dr, 'wheelDiameter'), D.drive.wheelDiameter, LIMITS.wheelDiameter, 'drive.wheelDiameter (m)');
  const reach = chassis.length / 2 - wheelDiameter / 2;
  const drive = {
    layout, motor, wheelDiameter,
    gear: num(own(dr, 'gear'), D.drive.gear, LIMITS.gear, 'drive.gear'),
    tire: pick(own(dr, 'tire'), D.drive.tire, TIRES, 'drive.tire'),
    wheelX: num(own(dr, 'wheelX'), Math.max(-reach, Math.min(reach, D.drive.wheelX)), [-reach, reach], 'drive.wheelX (m, wheels must fit the chassis)'),
  };
  const half = chassis.length / 2;
  const battery = {
    cells: num(own(b, 'cells'), D.battery.cells, LIMITS.cells, 'battery.cells'),
    capacity: num(own(b, 'capacity'), D.battery.capacity, LIMITS.capacity, 'battery.capacity (Ah)'),
    x: num(own(b, 'x'), D.battery.x, [-half, half], 'battery.x (m, inside the chassis)'),
  };
  if (!Number.isInteger(battery.cells)) throw new Error('battery.cells must be a whole number');
  const type = own(w, 'type') ?? 'none';
  if (!WEAPONS.includes(type)) throw new Error(`weapon.type must be one of ${WEAPONS.join(', ')}`);
  const W0 = DEFAULT_WEAPONS[type];
  let weapon = { type };
  if (type === 'spinner' || type === 'drum') {
    const shape = type === 'drum' ? 'drum' : own(w, 'shape') ?? W0.shape;
    if (type === 'spinner' && shape !== 'bar' && shape !== 'disc') throw new Error("weapon.shape must be 'bar' or 'disc'");
    const wm = pick(own(w, 'motor'), W0.motor, MOTORS, 'weapon.motor');
    if (MOTORS[wm].use !== 'weapon') throw new Error(`weapon.motor ${wm} is a drive motor`);
    weapon = {
      type, shape, motor: wm,
      mass: num(own(w, 'mass'), W0.mass, LIMITS.spinnerMass, 'weapon.mass (kg)'),
      radius: num(own(w, 'radius'), W0.radius, type === 'drum' ? LIMITS.drumRadius : LIMITS.spinnerRadius, 'weapon.radius (m)'),
      teeth: num(own(w, 'teeth'), W0.teeth, LIMITS.teeth, 'weapon.teeth'),
      belt: num(own(w, 'belt'), W0.belt, LIMITS.belt, 'weapon.belt (reduction)'),
    };
    if (!Number.isInteger(weapon.teeth)) throw new Error('weapon.teeth must be a whole number');
  } else if (type === 'flipper') {
    weapon = {
      type,
      bore: num(own(w, 'bore'), W0.bore, LIMITS.bore, 'weapon.bore (mm)'),
      stroke: num(own(w, 'stroke'), W0.stroke, LIMITS.stroke, 'weapon.stroke (m)'),
      pressure: num(own(w, 'pressure'), W0.pressure, LIMITS.pressure, 'weapon.pressure (bar)'),
      tank: num(own(w, 'tank'), W0.tank, LIMITS.tank, 'weapon.tank (L)'),
    };
  }
  const wedge = own(input, 'wedge') ?? D.wedge;
  if (typeof wedge !== 'boolean') throw new Error('wedge must be true or false');
  const name = typeof own(input, 'name') === 'string' ? input.name.slice(0, 40) : 'Unnamed';
  return { name, chassis, armor, drive, battery, weapon, wedge };
}

/** Everything the physics and the lab need, derived from a (valid) design. Pure arithmetic. */
export function build(d) {
  const { length: L, width: W, height: H, material } = d.chassis;
  const M = MATERIALS[material];
  const parts = [];
  const add = (name, mass, x = 0) => parts.push({ name, mass, x });

  add('base plate', M.density * L * W * FIXED.basePlate);
  add('frame', FIXED.frame);
  add('electronics', FIXED.electronics, -L / 6);

  // faces: a chassis wall (2 mm, chassis material) plus the armor plate on top of it
  const area = { front: W * H, rear: W * H, left: L * H, right: L * H, top: L * W };
  const faceX = { front: L / 2, rear: -L / 2, left: 0, right: 0, top: 0 };
  const faces = {};
  for (const f of Object.keys(area)) {
    const a = d.armor[f], am = MATERIALS[a.material], wallMm = f === 'top' ? 0 : FIXED.wallMin * 1000;
    add(`${f} wall`, M.density * area[f] * (wallMm / 1000), faceX[f]);
    add(`${f} armor`, am.density * area[f] * (a.thickness / 1000), faceX[f]);
    faces[f] = {
      threshold: M.threshold * wallMm + am.threshold * a.thickness, // J: hits below this bounce off
      capacity: M.toughness * wallMm + am.toughness * a.thickness, // J absorbed before the face breaks
    };
  }

  // drive
  const dr = d.drive, mot = MOTORS[dr.motor], tire = TIRES[dr.tire];
  const r = dr.wheelDiameter / 2;
  const wheels = dr.layout === '4wd' ? 4 : 2;
  const axles = dr.layout === '4wd' ? [L / 2 - r - 0.01, -(L / 2 - r - 0.01)] : [dr.wheelX];
  const wheelMass = 0.08 * (dr.wheelDiameter / 0.1) * (dr.wheelDiameter / 0.1) * tire.mass;
  for (const x of axles) {
    const n = wheels / axles.length;
    add('drive motors', n * mot.mass, x);
    add('gearboxes', n * FIXED.gearbox, x);
    add('wheels', n * wheelMass, x);
  }

  // battery
  const bt = d.battery;
  add('battery', BATTERY.massPerCellAh * bt.cells * bt.capacity + 0.02, bt.x);

  // weapon
  const wp = d.weapon;
  let weapon = { type: wp.type };
  if (wp.type === 'spinner' || wp.type === 'drum') {
    const wm = MOTORS[wp.motor];
    const inertia = wp.shape === 'bar' ? (wp.mass * wp.radius * wp.radius) / 3 : (wp.mass * wp.radius * wp.radius) / 2;
    const cx = wp.type === 'drum' ? L / 2 + wp.radius * 0.5 : L / 2; // weapon axis, ahead of the robot center
    add('weapon', wp.mass, cx);
    add('weapon motor', wm.mass + 0.15, L / 2 - 0.08); // + pulleys, belt, bearings
    weapon = { ...wp, inertia, cx, width: wp.type === 'drum' ? W * 0.8 : 2 * wp.radius, motorSpec: wm };
  } else if (wp.type === 'flipper') {
    const areaPiston = PI * (wp.bore / 2000) * (wp.bore / 2000);
    const force = wp.pressure * 1e5 * areaPiston;
    const cylinder = areaPiston * wp.stroke; // m³ per flip at working pressure
    add('flipper cylinder', 0.25 + 0.012 * wp.bore, 0);
    add('gas tank', 0.3 + wp.tank, -L / 4);
    add('valve', 0.15, -L / 8);
    add('flipper plate', MATERIALS.steel.density * W * 0.35 * L * 0.003, L / 2 - 0.175 * L);
    weapon = {
      ...wp, force, energy: force * wp.stroke * 0.6,
      flips: Math.floor(((wp.tank / 1000) * 100) / (cylinder * wp.pressure)), // gas stored at 100 bar
      reach: 0.35 * L,
    };
  }
  if (d.wedge) add('wedge', MATERIALS.steel.density * W * 0.12 * 0.003, L / 2 + 0.04);

  const mass = parts.reduce((s, p) => s + p.mass, 0);
  const cog = parts.reduce((s, p) => s + p.mass * p.x, 0) / mass;

  // weight on the driven wheels: 2wd rests on the wheels and a skid at the far end
  let driven = 1;
  const skid = dr.wheelX >= 0 ? -L / 2 : L / 2;
  if (dr.layout === '2wd') driven = Math.max(0, Math.min(1, (cog - skid) / (dr.wheelX - skid)));

  // electrics at full charge
  const volts = bt.cells * BATTERY.cellFull;
  const rPack = (bt.cells * BATTERY.rPerCell) / bt.capacity;
  const kvRad = (mot.kv * 2 * PI) / 60; // rad/s per volt
  const stallI = Math.min(volts / (mot.r + rPack * wheels), mot.imax);
  const motorForce = ((stallI - mot.i0) / kvRad) * dr.gear * FIXED.gearboxEfficiency / r;
  const traction = tire.mu * mass * G * driven;
  const topSpeed = ((volts * kvRad) / dr.gear) * r;
  if (weapon.type === 'spinner' || weapon.type === 'drum') {
    const wkv = (weapon.motorSpec.kv * 2 * PI) / 60;
    weapon.kvRad = wkv;
    weapon.maxSpeed = (volts * wkv) / weapon.belt; // rad/s, no load
    weapon.maxEnergy = 0.5 * weapon.inertia * weapon.maxSpeed * weapon.maxSpeed;
    weapon.tipSpeed = weapon.maxSpeed * weapon.radius;
  }

  return {
    design: d, parts, mass, cog, L, W, H,
    inertia: (mass * (L * L + W * W)) / 12, // yaw, solid box
    internals: 1000, // J of structure: 0 = KO
    faces,
    invertible: dr.wheelDiameter > H + 0.01, // wheels stick out on both sides
    drive: {
      layout: dr.layout, wheels, r, axles, skid, driven, mu: tire.mu, gear: dr.gear, motor: mot,
      kvRad, track: W, wheelbase: dr.layout === '4wd' ? axles[0] - axles[1] : 0,
      topSpeed, pushForce: Math.min(motorForce * wheels, traction), motorForce: motorForce * wheels, traction,
    },
    battery: {
      cells: bt.cells, capacity: bt.capacity, volts, rPack,
      imax: BATTERY.cRating * bt.capacity, energyWh: bt.cells * 3.75 * bt.capacity,
    },
    weapon,
    wedge: d.wedge,
  };
}

// The lab writes designs into bots: finds `const design = { ... }` in bot code and swaps the object;: the object's end is its matching brace (strings and comments skipped)
export function replaceDesign(code, json) {
  const commented = i => code.slice(code.lastIndexOf('\n', i) + 1, i).includes('//') || code.lastIndexOf('/*', i) > code.lastIndexOf('*/', i);
  const m = [...code.matchAll(/\b(?:const|let|var)\s+design\s*=\s*\{/g)].find(x => !commented(x.index)); // an old design left in a comment is not the one
  if (!m) return null;
  let i = m.index + m[0].length, depth = 1;
  while (i < code.length && depth) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++; }
    else if (c === '/' && code[i + 1] === '/') i = code.indexOf('\n', i) === -1 ? code.length : code.indexOf('\n', i);
    else if (c === '/' && code[i + 1] === '*') i = code.indexOf('*/', i) === -1 ? code.length : code.indexOf('*/', i) + 1;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    i++;
  }
  return depth ? null : code.slice(0, m.index + m[0].length - 1) + json + code.slice(i);
}
