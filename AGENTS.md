# Codebot Arena — API reference (for humans and AI)

This file is the single source of truth for writing Codebot Arena bots and mods. It is written so you can
paste it into any AI model as context. The arena's "Copy AI prompt" button does exactly that.

## Writing a bot

A bot is a JavaScript script that defines `function tick(obs)`. It is called once per game tick
and returns commands. Top-level variables persist between ticks, so you can keep memory there.

```js
let memory = {};             // survives between ticks

function tick(obs) {
  return {
    spawn: true,             // try to create a unit on your base this tick
    units: {
      3: { move: 'N' },      // 'N' | 'S' | 'E' | 'W'   (N = y-1, E = x+1)
      5: { attack: 'E' },    // hit the unit on the adjacent tile in that direction
    },                       // a unit with no command stays still and harvests
  };
}
```

Rules for bot code:
- Up to **100 ms per tick**. On timeout the tick is skipped (CLI) or the bot is stopped for the rest
  of the match (browser). Errors are caught and show in the log as `ERROR: ...`.
- `Math.random()` is seeded per match, so replays are exactly reproducible. No `Date`-based logic.
- `console.log(...)` lines are recorded per tick and shown in the arena's log panel.
- No network, no files: only `obs` in, commands out. In the browser this is enforced: the bot's
  worker has no `fetch`/`WebSocket`/timers, no `eval`/`Function`, and code containing the word
  `import` is refused.

## Observation (`obs`)

Plain JSON, identical for every language.

| field | type | meaning |
|---|---|---|
| `me` | `0 \| 1` | your player index |
| `tick` | number | current tick, starting at 0 |
| `width`, `height` | number | map size (24×24 by default) |
| `config` | object | all rule constants, see below |
| `energy` | number[] | energy per tile, flat: index `y * width + x` |
| `energyMax` | number[] | regrow cap per tile, same layout |
| `bases` | `{x, y}[]` | `bases[p]` is player p's base |
| `bank` | number[] | `bank[p]` = banked energy = player p's score |
| `units` | `{id, player, x, y, hp, carry}[]` | every unit on the map, yours and the enemy's |

`config` defaults: `width 24, height 24, maxTicks 300, startBank 100, unitCost 50, hp 3, carryMax 40,
harvestRate 5, regrowEvery 4, density 0.12`.

## Rules of Harvest

Two players, point-symmetric map (tile `(x, y)` mirrors `(w-1-x, h-1-y)`), bases at `(2, 2)` and
`(w-3, h-3)`. Each player starts with 1 unit and 100 energy. After `maxTicks`, the higher bank wins.
**Only banked energy scores**: spawning costs bank, so a unit must earn back more than its cost.

Each tick resolves in this order:
1. **Validation.** Commands for units you do not own, unknown directions and malformed values are
   ignored.
2. **Attacks**, simultaneous: each attack deals 1 damage to an enemy on the target tile. Units at
   0 hp die and drop their `carry` onto their tile. A unit that attacks does not move.
3. **Moves**, simultaneous. A move is cancelled if it leaves the map or if two or more units would
   end on the same tile (all of them stay). Repeats until stable. Following a unit that moves away
   is allowed, and so is swapping places with an adjacent unit.
4. **Bank and harvest.** A unit on its own base banks all its carry. A unit with *no command* that
   is not on its base harvests `min(harvestRate, tile energy, carryMax - carry)`.
5. **Spawn.** If you asked, `bank >= unitCost` and your base tile is free: new unit on the base.
6. **Regrow.** Every `regrowEvery` ticks each tile below its `energyMax` gains 1.

Tips: a unit sitting on your base blocks your spawns. A unit that walks into a unit that is not
moving stays stuck until one of them changes plan (the example bots step aside in `toward()`).

## Radio Silence (mode `radio`)

Same map, economy and combat as Harvest, but **every agent runs its own isolated copy of your code**:
each unit, plus one agent for the base. Copies share nothing, not even top-level variables. Each
agent sees only what is near it, and the team coordinates **only by radio**, which the enemy hears too.

`tick(view)` gets one agent's view and returns that agent's command:

| field | meaning |
|---|---|
| `role` | `'unit'` or `'base'` |
| `self` | (units) your own unit `{id, player, x, y, hp, carry}` |
| `bank` | (base only) your banked energy |
| `base` | your base position (every agent knows it) |
| `tiles` | `{x, y, energy}[]` within `config.vision` (4, Manhattan distance) |
| `units` | units of both teams within vision |
| `inbox` | `{x, y, data}[]`: messages sent last tick within `config.radioRange` (8) of you |
| `me, tick, width, height, config` | as in Harvest |

Commands: a unit returns `{ move?, attack?, say? }`, the base returns `{ spawn?, say? }`. `say` is
up to `config.radioBytes` (8) integers, sent as bytes (`n & 255`), heard next tick by **every** agent
in range, enemies included. A message carries the sender's position but not its team: telling
friend from foe, and resisting forged messages, is up to your protocol. A unit that only talks still
harvests. Example bots: `bots/radio-loner.js` (never talks) and `bots/radio-chatter.js` (announces
energy, the base relays).

Things that bite: copies of the same code make the same choice, so two teammates will keep bumping
into the same tile unless you break ties (the examples move randomly after a cancelled move). An
agent hears its own message next tick.

```
node cli.mjs bots/radio-chatter.js bots/radio-loner.js --mode radio --games 10
```
In the arena pick "Radio Silence" in the mode menu; in watch mode add `&mode=radio` to the URL.

## Duel (mode `duel`)

1v1 robot fight on a round ring, radius `arenaRadius` (10 m). Nothing is controlled live: you
design the robot and write its brain, then watch. 20 ticks/s, `maxTicks` 1200 (60 s).
**Win** by KO (enemy hp 0) or ring-out (enemy center leaves the ring). At time-up the higher hp %
wins. Score: hp % left, or -1 if knocked out or off the ring.

**Build phase (tick 0).** `obs.phase === 'build'`: return `{ loadout }`. Invalid or missing
loadout means the default robot (`saw, dash, 3/3/2`) and an error in the log.

| part | choices | effect |
|---|---|---|
| `weapon` | `'saw'` | continuous, `2·P` dmg/tick while touching your front (≤ 45°) |
| | `'cannon'` | shell at 0.6 m/tick, `13·P` dmg + knockback, cooldown 12 |
| | `'flipper'` | `5·P` dmg and a big shove away from you (≤ 50°, touching), cooldown 25 |
| `ability` | `'dash'` | impulse forward, cooldown 60 |
| | `'shield'` | 30 ticks of ×0.25 damage, cooldown 120 |
| `armor` | 0..5 | hp = 100 + 25·armor; heavier: slower to accelerate, harder to push |
| `engine` | 0..5 | acceleration and turn rate (5 + engine °/tick) |
| `power` | 0..5 | weapon multiplier `P = 1 + 0.1·power` |

`armor + engine + power <= budget` (8). Ramming hurts both (the lighter robot more).

**Fight.** Return `{ throttle, turn, fire, ability }`: throttle and turn in -1..1 (clamped), fire
and ability must be `true` to count. Angles are degrees; `bearing` is relative to your heading
(0 = dead ahead, positive = turn with `turn > 0`).

| field | meaning |
|---|---|
| `phase` | `'build'` at tick 0, then `'fight'` |
| `self` | `{x, y, heading, vx, vy, hp, hpMax, loadout, weaponCooldown, abilityCooldown, shield}` |
| `enemy` | `{x, y, heading, vx, vy, hpPct, distance, bearing, weapon, ability, shield}` |
| `center` | `{distance, bearing}` of the ring center: watch it, the edge is the easiest way to lose |
| `projectiles` | `{x, y, vx, vy, mine}[]` cannon shells in flight |
| `me, tick, maxTicks, config` | as usual |

**The enemy design is hidden.** `enemy.weapon` is `null` until they use it or come within 3 m;
`enemy.ability` is `null` until they use it. Speed and size give the rest away.

The simulation is deterministic: it uses its own `sin`/`atan2` (exported by `src/modes/duel.js`)
and no `Math.sin`, so replays match across browsers. The views only render replay frames: 3D
(three.js, vendored in `web/vendor/`), ASCII 3D (`src/duel-view.js`, plain text, also in the terminal)
and "2D debug view" (the raw simulation from above).

```
node cli.mjs bots/duel-brawler.js bots/duel-gunner.js bots/duel-flipper.js --mode duel --games 10 -q
node cli.mjs bots/duel-brawler.js bots/duel-flipper.js --mode duel --watch    # ASCII 3D in the terminal
```
Example bots: `duel-brawler` (saw, charges), `duel-gunner` (cannon, kites), `duel-flipper`
(gets between you and the center, then flips you out). Types: `DuelObs`, `DuelCommand`.

## Developer tools

- **Your own editor (watch mode).** Put your bot anywhere in the project, e.g. `mybots/me.js`, run
  `npm start` and open `http://localhost:8080/web/?bot=mybots/me.js`. Every save re-runs the match.
- **Autocomplete.** `types/codebot.d.ts` describes `obs` and the commands. Annotate your tick with
  `/** @param {Obs} obs @returns {Commands} */` (VS Code picks it up via `jsconfig.json`); add
  `// @ts-check` on the first line for full type checking.
- **Debugger.** In the arena, open "Debugger" under the replay: for any tick it shows the exact `obs`
  your bot received, what it answered, and what the code now in the editor would answer.
- **Replays.** "Save replay" / "Load replay" in the arena; `--replay file.json` in the CLI. Same format.
- **Challenge links.** "Share challenge" copies a link with your bot, mode and seed compressed after
  `#c=` (`web/challenge.js`). Opening it adds the bot as the "⚔ name" opponent. No server involved.

## Training (Python or any language)

`env.mjs` lets an outside program drive player 0 tick by tick (the driver owns the loop, as RL
libraries expect). `python/codebot_env.py` wraps it as a Gymnasium-style env with no dependencies:

```python
from codebot_env import CodebotEnv
env = CodebotEnv(opponent="bots/raider.js")
obs, info = env.reset(seed=1)
obs, reward, done, truncated, info = env.step({"units": {}, "spawn": True})  # reward = bank change
```

Protocol, one JSON per line: env writes `{"obs": ..., "done": false}`, the driver answers with
commands; the last message is `{"obs": null, "done": true, "scores": [...], "winner": n}`.

## Bots in any language

Locally (CLI) a bot can be any program: it reads one JSON `obs` per line on **stdin** and writes one
JSON command object per line on **stdout**. Lines on **stderr** become log lines. 1 s per tick.

```python
import json, sys
for line in sys.stdin:
    obs = json.loads(line)
    mine = [u for u in obs["units"] if u["player"] == obs["me"]]
    print(json.dumps({"units": {str(u["id"]): {"move": "E"} for u in mine}, "spawn": False}), flush=True)
```

```
node cli.mjs "cmd:python mybot.py" bots/greedy.js
```

## Running matches

```
npm start                                            # browser arena, http://localhost:8080
node cli.mjs bots/greedy.js bots/raider.js --games 10
node cli.mjs a.js b.js c.js --games 20 -q            # round-robin table
node cli.mjs mine.js bots/raider.js --replay out.json
node cli.mjs a.js b.js --mode duel --watch           # play the last match in the terminal
npm test
```

`--games N` alternates sides every game, so use an even number for fair comparisons. Game `g`
uses seed `seed + g`. Replays are JSON: `{ mode, seed, scores, winner, frames[] }`, each frame being
the mode's snapshot plus `log[player][]`.

## Writing a mod (a game mode)

A mode is one ES module. `src/modes/harvest.js` is the reference; `src/modes/radio.js` shows how to
build a mode on top of another one. Load yours with `--mode file.js`.

If the mode exports `agents = true`, `observe` returns `{ [agentId]: view }` and `step` receives
`{ [agentId]: command }` per player; the runners then give each agent its own sandbox
(`src/swarm.js`). To show a mode in the arena, add it to `MODES` in `web/app.js`.

```js
export const name = 'my-mode';
export function setup({ players, random, ...config }) {}  // -> world (any shape you like)
export function observe(world, player) {}                  // -> JSON obs for that player (a copy!)
export function step(world, actionsPerPlayer) {}           // mutate world by one tick
export function isOver(world) {}                           // -> boolean
export function score(world) {}                            // -> number[] per player, higher wins
export function snapshot(world) {}                         // -> JSON frame for replays
export function draw(ctx, frame) {}                        // browser only: render a frame on a canvas
```

Optional exports: `colors` (one per player), `defaults` (config), `speed` (replay ticks/s),
`hud(frame, p)` (scoreboard line), `commentary(frame, names)` (lines for the log), and
`ascii(frames, i, cols, rows, cellAspect)` returning a text image
`{ cols, rows, ch[], col[], palette[] }` (see `src/ascii.js`): with it the mode gets the arena's
ASCII view and `cli.mjs --watch`.

Mode rules:
- **Deterministic.** Use only the `random` given to `setup` (keep it in the world). Never
  `Math.random`, `Date`, or iteration order of anything unordered.
- **Treat actions as hostile input.** Check ownership, types and use `Object.hasOwn` for lookups.
- `observe` and `snapshot` must return copies, never live references to mutable world state.
- Write tests like `test/engine.test.js`: same seed gives the same replay, the map is fair.

## Project layout and conventions

```
src/engine.js        runMatch(mode, bots, { seed, ...config }) -> replay
src/modes/           game modes
src/sandbox-node.js  jsBot (node:vm), processBot (stdin/stdout)
src/swarm.js         one sandbox per agent, for agent modes
src/ascii.js         text images to ANSI (terminal) and HTML
src/duel-view.js     Duel camera, sparks and ASCII 3D renderer
src/rng.js           seeded PRNG
web/                 browser arena (Worker per bot)
bots/                example bots
types/codebot.d.ts    bot API types for editors
cli.mjs, serve.mjs   CLI and local static server
env.mjs, python/     training environment
test/                node:test
```

Plain JavaScript ES modules, **no dependencies, no build step**, Node >= 20.11. Run `npm test`
before proposing changes. `node:vm` is not a security sandbox: never run untrusted bots with it.
