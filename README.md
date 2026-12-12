# Codebot Arena

> An open-source game where the only controller is your code. Write a bot, train it, watch it
> fight, make it better than everyone else's.

**Status: v0.5, local prototype.** Browser arena and CLI work; the online ladder is on the
[roadmap](DESIGN.md#roadmap).

## Quick start

Needs Node.js 20.11 or newer. No dependencies, no build step.

```
git clone https://github.com/Musichello-Hub/Codebot-Arena.git && cd Codebot-Arena
npm start          # arena at http://localhost:8080
npm test
npm run match      # quick tournament between the example bots
```

## The game: Harvest

Two swarms on a symmetric 24×24 map. Units harvest energy by standing still, bank it by walking
onto their base, and can punch adjacent enemies (who drop their cargo). Spawning a unit costs
banked energy, and **only banked energy scores**, so every spawn is a bet. 300 ticks, highest
bank wins. Full rules: [AGENTS.md](AGENTS.md#rules-of-harvest).

## Second mode: Radio Silence (prototype)

Same game, but every unit runs its **own isolated copy** of your code and sees only 4 tiles around
it. Teammates share no memory: they coordinate only by radio, 8 bytes per message, and the enemy
hears everything. Designing (and securing) the protocol is the game.
[Rules](AGENTS.md#radio-silence-mode-radio).

## Third mode: Duel (1v1 robots, in 3D)

Engineer a robot from real parts (chassis, armor plates, motors, gearing, LiPo battery, spinner,
drum or flipper) under a 15 kg limit, program its brain, then watch it fight in a 3D ring: no live
control, only prediction. The physics is in SI units, so an engineer and a programmer both have
something serious to optimise. The **lab** (`web/lab.html`) shows the spec sheet of your design and
runs it on a test bench. Win by KO, ring-out or count-out.
The enemy design is hidden until you see it in action. [Rules](AGENTS.md#duel-mode-duel).
No browser? Watch it as ASCII 3D in your terminal:
`node cli.mjs bots/duel-brawler.js bots/duel-flipper.js --mode duel --watch`.

## Your first bot

```js
function tick(obs) {
  const home = obs.bases[obs.me];
  const commands = {};
  for (const u of obs.units) {
    if (u.player !== obs.me || u.carry < obs.config.carryMax) continue; // not full: stay, harvest
    if (u.x !== home.x) commands[u.id] = { move: u.x < home.x ? 'E' : 'W' };
    else if (u.y !== home.y) commands[u.id] = { move: u.y < home.y ? 'S' : 'N' };
  }
  return { units: commands, spawn: obs.bank[obs.me] >= obs.config.unitCost };
}
```

Open the arena, edit the code on the left, press **Ctrl+Enter**, scrub the replay, read your
`console.log` output tick by tick. Start from [bots/greedy.js](bots/greedy.js), try to beat
[bots/raider.js](bots/raider.js).

## For developers

- **Your editor**: open `/web/?bot=mybots/me.js` and the arena re-runs every time you save. Types in
  [types/codebot.d.ts](types/codebot.d.ts) give autocomplete in VS Code.
- **Debugger**: for any tick, see the exact observation your bot got, what it answered, and what
  your edited code would answer instead.
- **Same code everywhere**: a bot runs unchanged in the browser (Web Worker) and the CLI (`node:vm`).
- **Deterministic**: same seed and same bots give the same match, bit for bit. `Math.random` is
  seeded inside bots too.
- **Any language**: locally, a bot can be any program speaking JSON lines on stdin/stdout. See
  [bots/external-example.mjs](bots/external-example.mjs) and the Python snippet in AGENTS.md.
- **Training**: run thousands of headless matches, export replays as JSON, or train with RL through
  the dependency-free Gymnasium-style env in [python/codebot_env.py](python/codebot_env.py).
  ```
  node cli.mjs mybot.js bots/raider.js --games 100 -q
  node cli.mjs "cmd:python mybot.py" bots/greedy.js --replay out.json
  ```
- **Mods**: a game mode is one file with seven functions. Harvest is just the first mod. Load your
  own with `--mode my-mode.js`. Guide: [AGENTS.md](AGENTS.md#writing-a-mod-a-game-mode).
- **AI-friendly**: [AGENTS.md](AGENTS.md) is written for humans and models. The arena's
  **Copy AI prompt** button puts the docs plus your code on the clipboard for any AI chat.

## Play online without installing

**https://musichello-hub.github.io/Codebot-Arena/**: the arena is static files served by GitHub
Pages, and everything runs in your browser. (Watch mode needs the local server.)

**Challenge a friend**: press **Share challenge ⚔** and send the link. Whoever opens it gets your
bot as an opponent and fights it with their own code, in their browser: no server, no account. Your
bot travels inside the link (after the `#`, which browsers never send to the server), so the other
player can read it. A ranked ladder with hidden code needs a server: that is the next phase.

## Docs

- [AGENTS.md](AGENTS.md): API, rules, mod interface
- [DESIGN.md](DESIGN.md): vision, architecture, roadmap
- [PLAN.md](PLAN.md), [IDEAS.md](IDEAS.md): working notes and idea bank (Italian)

## Security note

`node:vm` is not a sandbox for untrusted code. Only run bots you trust locally. In the browser,
bots (and challenge links) run in a Web Worker stripped of network APIs, `eval`, `Function` and
`import`: a best-effort lock, not a proven sandbox, so open challenges from people you trust a bit. The online ladder
will use a real sandbox (QuickJS/WASM); see DESIGN.md.

## License

[MIT](LICENSE)
