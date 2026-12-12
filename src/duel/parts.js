// Duel parts catalog. Plain data in SI units, so engineers can check every number.
// Generic parts, no brands. Values are in the range of real hobby combat-robot hardware.

export const G = 9.81; // m/s²

/**
 * Plate materials.
 * density: kg/m³.
 * threshold: J per mm of thickness. Hits below threshold × thickness bounce off without damage.
 * toughness: J per mm of thickness. Energy the plate absorbs before it breaks.
 */
export const MATERIALS = {
  aluminium: { density: 2700, threshold: 4, toughness: 55, label: 'aluminium 6061' },
  steel: { density: 7850, threshold: 14, toughness: 120, label: 'hardened steel' },
  titanium: { density: 4430, threshold: 11, toughness: 150, label: 'titanium grade 5' },
  uhmw: { density: 940, threshold: 1.5, toughness: 45, label: 'UHMW polyethylene' },
  polycarbonate: { density: 1200, threshold: 1.5, toughness: 35, label: 'polycarbonate' },
};

/**
 * Brushless motors with their controller.
 * kv: rpm per volt.
 * r: winding resistance in Ω.
 * i0: no-load current in A, which models friction.
 * imax: controller current limit in A.
 * mass: kg.
 */
export const MOTORS = {
  'drive-S': { kv: 1000, r: 0.1, i0: 1, imax: 30, mass: 0.18, use: 'drive' },
  'drive-M': { kv: 650, r: 0.055, i0: 1.5, imax: 50, mass: 0.32, use: 'drive' },
  'drive-L': { kv: 420, r: 0.032, i0: 2, imax: 75, mass: 0.55, use: 'drive' },
  'weapon-S': { kv: 500, r: 0.04, i0: 2, imax: 80, mass: 0.3, use: 'weapon' },
  'weapon-L': { kv: 270, r: 0.02, i0: 3, imax: 150, mass: 0.7, use: 'weapon' },
};

/** Tires. mu: grip on the arena floor. mass: factor on a solid rubber wheel. */
export const TIRES = {
  rubber: { mu: 1.0, mass: 1.0 },
  foam: { mu: 0.75, mass: 0.45 },
  polyurethane: { mu: 0.9, mass: 1.2 },
};

export const BATTERY = {
  cellFull: 4.2, cellEmpty: 3.3, // V per LiPo cell, linear in between (good enough over a 3-minute fight)
  massPerCellAh: 0.026, // kg; a 6S 4 Ah pack is about 0.63 kg
  rPerCell: 0.01, // Ω·Ah: internal resistance of one cell is this / capacity (4 mΩ for a 2.5 Ah cell)
  cRating: 60, // max current = cRating × capacity
};

export const FIXED = {
  frame: 0.4, // kg: rails, standoffs, fasteners
  electronics: 0.3, // kg: receiver, controllers, wiring, switch; draws 1 A
  gearbox: 0.12, // kg per drive motor
  gearboxEfficiency: 0.85,
  basePlate: 0.003, // m: bottom plate thickness, in the chassis material
  wallMin: 0.002, // m: every face has at least this, in the chassis material
};

/** Rules and ranges. Every number in a design is checked against these. */
export const LIMITS = {
  mass: 15, // kg
  length: [0.3, 0.8], width: [0.25, 0.7], height: [0.06, 0.2], // m
  armor: [0, 25], // mm per face
  cells: [2, 8], capacity: [1, 8], // S, Ah
  gear: [3, 40], wheelDiameter: [0.05, 0.16], // ratio, m
  spinnerMass: [0.5, 5], spinnerRadius: [0.08, 0.35], drumRadius: [0.04, 0.12], teeth: [1, 4], belt: [1, 4],
  bore: [20, 63], stroke: [0.05, 0.15], pressure: [4, 10], tank: [0.1, 1], // mm, m, bar, L
};

export const WEAPONS = ['none', 'spinner', 'drum', 'flipper'];
export const FACES = ['front', 'rear', 'left', 'right', 'top'];
