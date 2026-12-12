// Types for Codebot Arena bots (Harvest mode), so editors like VS Code can autocomplete `obs`.
// Use them with JSDoc in your bot:  /** @param {Obs} obs @returns {Commands} */ function tick(obs) {}
// Add `// @ts-check` at the top of your bot for full type checking. Reference: AGENTS.md.

type Dir = 'N' | 'S' | 'E' | 'W';

interface Unit {
  id: number;
  player: number;
  x: number;
  y: number;
  hp: number;
  /** energy carried, banked when the unit stands on its own base */
  carry: number;
}

interface Config {
  width: number;
  height: number;
  maxTicks: number;
  startBank: number;
  unitCost: number;
  hp: number;
  carryMax: number;
  harvestRate: number;
  regrowEvery: number;
  density: number;
}

interface Obs {
  /** your player index */
  me: number;
  tick: number;
  width: number;
  height: number;
  config: Config;
  /** energy per tile, index `y * width + x` */
  energy: number[];
  /** regrow cap per tile, same layout as `energy` */
  energyMax: number[];
  /** `bases[p]` is player p's base */
  bases: { x: number; y: number }[];
  /** banked energy per player: this is the score */
  bank: number[];
  /** every unit on the map, yours and the enemy's */
  units: Unit[];
}

/** A unit with no command stays still and harvests. */
type UnitCommand = { move: Dir } | { attack: Dir };

interface Commands {
  /** create a unit on your base if you can afford it and the base is free */
  spawn?: boolean;
  /** keyed by unit id */
  units?: Record<number, UnitCommand>;
}

// ---- Radio Silence: one copy of your code per agent (each unit, and the base) ----

interface RadioConfig extends Config {
  vision: number;
  radioRange: number;
  radioBytes: number;
}

interface Message {
  /** where the sender stood; the sender's team is NOT given */
  x: number;
  y: number;
  /** bytes, 0..255 */
  data: number[];
}

interface ViewCommon {
  me: number;
  tick: number;
  width: number;
  height: number;
  config: RadioConfig;
  /** your base position, known to every agent */
  base: { x: number; y: number };
  /** tiles within `vision` (Manhattan distance) */
  tiles: { x: number; y: number; energy: number }[];
  /** units within `vision`, both teams */
  units: Unit[];
  /** messages sent last tick within `radioRange` */
  inbox: Message[];
}

interface UnitView extends ViewCommon {
  role: 'unit';
  self: Unit;
}

interface BaseView extends ViewCommon {
  role: 'base';
  /** your banked energy (only the base knows it) */
  bank: number;
}

type AgentView = UnitView | BaseView;

/** Units: optional move or attack plus optional radio. Base: optional spawn plus optional radio. */
interface AgentCommand {
  move?: Dir;
  attack?: Dir;
  spawn?: boolean;
  /** up to `radioBytes` integers, each sent as a byte (value & 255) */
  say?: number[];
}

// ---- Duel (mode `duel`): /** @param {DuelObs} o @returns {DuelCommand} */ ----

type Material = 'aluminium' | 'steel' | 'titanium' | 'uhmw' | 'polycarbonate';
type Face = 'front' | 'rear' | 'left' | 'right' | 'top';
/** A plate: material and thickness in mm (0..25). */
interface Plate { material?: Material; thickness?: number }

/** Duel robot design. SI units (m, kg); every field is optional (default robot values). Max 15 kg in all. */
interface DuelDesign {
  name?: string;
  /** m: length 0.3..0.8, width 0.25..0.7, height 0.06..0.2 */
  chassis?: { length?: number; width?: number; height?: number; material?: Material };
  armor?: Partial<Record<Face, Plate>>;
  /** gear 3..40, wheelDiameter 0.05..0.16 m, wheelX: 2wd axle position, m from the center */
  drive?: { layout?: '2wd' | '4wd'; motor?: 'drive-S' | 'drive-M' | 'drive-L'; gear?: number; wheelDiameter?: number; tire?: 'rubber' | 'foam' | 'polyurethane'; wheelX?: number };
  /** cells 2..8 (S), capacity 1..8 Ah, x: position along the chassis in m */
  battery?: { cells?: number; capacity?: number; x?: number };
  weapon?:
    | { type: 'none' }
    | { type: 'spinner'; shape?: 'bar' | 'disc'; mass?: number; radius?: number; teeth?: number; motor?: 'weapon-S' | 'weapon-L'; belt?: number }
    | { type: 'drum'; mass?: number; radius?: number; teeth?: number; motor?: 'weapon-S' | 'weapon-L'; belt?: number }
    /** bore mm, stroke m, pressure bar, tank L */
    | { type: 'flipper'; bore?: number; stroke?: number; pressure?: number; tank?: number };
  wedge?: boolean;
}

/** Angles are degrees. Bearings are relative to your heading: 0 = dead ahead, positive = turn right (left > right). */
interface DuelObs {
  phase: 'build' | 'fight';
  me: 0 | 1;
  tick: number;
  maxTicks: number;
  config: { maxTicks: number; outroTicks: number; arenaRadius: number; massLimit: number; countOut: number };
  /** build phase only */
  start?: { x: number; y: number; heading: number };
  /** build phase only: the parts catalog and the limits of every number (src/duel/parts.js) */
  catalog?: { materials: object; motors: object; tires: object; battery: object; limits: object };
  /** fight phase only */
  self: {
    x: number; y: number; heading: number; vx: number; vy: number; speed: number;
    /** °/s, positive = turning right */
    turnRate: number;
    z: number; airborne: boolean; inverted: boolean; canDrive: boolean; hpPct: number; mass: number;
    armor: Record<Face, number>;
    battery: { volts: number; amps: number; charge: number };
    weapon: { type: 'none' | 'spinner' | 'drum' | 'flipper'; rpm: number; energy: number; gas: number; ready: boolean };
    design: DuelDesign;
  };
  /** fight phase only */
  enemy: {
    x: number; y: number; heading: number; vx: number; vy: number;
    distance: number; bearing: number; hpPct: number; inverted: boolean; airborne: boolean;
    /** null until the enemy uses its weapon or comes within 3 m */
    weapon: 'none' | 'spinner' | 'drum' | 'flipper' | null;
    weaponRpm: number | null;
  };
  /** fight phase only */
  center: { distance: number; bearing: number };
}

/** Build phase: `{ design }`. Fight: `left`/`right` (each side, -1..1) or `throttle`/`turn`; weapon 0..1 (0 brakes it). */
interface DuelCommand {
  design?: DuelDesign;
  left?: number;
  right?: number;
  throttle?: number;
  turn?: number;
  weapon?: number;
  /** flipper: fire; upside down it self-rights */
  fire?: boolean;
}

/** Bots have console.log only (no DOM, no Node APIs). */
declare const console: { log(...args: unknown[]): void };
