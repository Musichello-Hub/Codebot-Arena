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

/** armor + engine + power <= config.budget (8), each an integer 0..5 */
interface Loadout {
  weapon: 'saw' | 'cannon' | 'flipper';
  ability: 'dash' | 'shield';
  armor: number;
  engine: number;
  power: number;
}

/** Angles are degrees. Bearings are relative to your heading: 0 = dead ahead, positive = turn right (turn > 0). */
interface DuelObs {
  phase: 'build' | 'fight';
  me: 0 | 1;
  tick: number;
  maxTicks: number;
  config: { maxTicks: number; outroTicks: number; arenaRadius: number; robotRadius: number; budget: number };
  self: {
    x: number; y: number; heading: number; vx: number; vy: number; hp: number; hpMax: number;
    /** null during the build phase */
    loadout: Loadout | null;
    weaponCooldown: number; abilityCooldown: number; shield: number;
  };
  enemy: {
    x: number; y: number; heading: number; vx: number; vy: number;
    hpPct: number; distance: number; bearing: number;
    /** null until the enemy uses it or comes within 3 m */
    weapon: Loadout['weapon'] | null;
    /** null until the enemy uses it */
    ability: Loadout['ability'] | null;
    shield: boolean;
  };
  center: { distance: number; bearing: number };
  projectiles: { x: number; y: number; vx: number; vy: number; mine: boolean }[];
}

/** Build phase: `{ loadout }`. Fight: the rest; throttle and turn are clamped to -1..1. */
interface DuelCommand {
  loadout?: Loadout;
  throttle?: number;
  turn?: number;
  fire?: boolean;
  ability?: boolean;
}

/** Bots have console.log only (no DOM, no Node APIs). */
declare const console: { log(...args: unknown[]): void };
