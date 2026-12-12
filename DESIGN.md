# Codebot Arena — design doc

> Formerly "Fucina" (Italian for *forge*), its working name during the first prototypes.

## Pitch

An open-source online game where **the only controller is your code**. You write (or train) a bot,
watch it fight in replays, fix it, and push it to a public ladder. Every part of the game — engine,
rules, maps, renderer, server — is open, hackable and moddable. AI is a first-class tool: the docs are
written so any LLM can read them and help you write bots or entire new game modes.

## Pillars

1. **Your editor, your language, your tools.** Play in the browser editor *or* in your own IDE.
   JavaScript runs everywhere; any other language plugs in through a one-line JSON protocol.
2. **Deterministic everything.** Same seed + same bots = same match, bit for bit, in the browser, in
   the CLI and on the server. Replays are proofs; bugs are reproducible; training is reliable.
3. **Fast feedback loop.** Edit → run → watch → scrub to the bad tick → read your `console.log` →
   fix. Seconds, not minutes. Headless CLI for thousands of matches.
4. **Rules are mods.** A game mode is one file with seven functions. The default mode is just the
   first mod. The ladder can run seasons on community modes.
5. **AI-native, not AI-dependent.** `AGENTS.md` is the single source of truth for the API, written for
   humans *and* models. Paste it into any AI to get help; nothing requires a paid service.
6. **Fully open source.** No secret server logic. Anyone can self-host a ladder.

## Core loop

```
write/train bot ──► local matches (browser or CLI) ──► read replay + logs ──► improve
       ▲                                                                       │
       └──────────── climb the online ladder ◄── submit (upload or git tag) ◄──┘
```

## Default mode: Harvest (v0.1)

2 players, 24×24 point-symmetric map, 300 ticks. Energy tiles regrow slowly. Units harvest by
standing still, bank energy by walking onto their base, and can punch adjacent enemies (killed units
drop their cargo). Spawning a unit costs banked energy, and **only banked energy scores** — so every
spawn is a bet that the unit earns back more than it costs. Draft rules and API: [PLAN.md](PLAN.md).
More mode ideas: [IDEAS.md](IDEAS.md).

Why this shape: one function controls a whole swarm, so it rewards *programming* (pathing, task
assignment, economy) and also has a clean observation/action space for *training* (RL, evolution,
parameter search).

## Architecture

```
src/engine.js        runMatch(mode, bots, opts) → replay. Knows nothing about the rules.
src/modes/*.js       game modes (= mods): setup/observe/step/isOver/score/snapshot/draw
src/rng.js           seeded PRNG shared by engine, modes and bot sandboxes
src/sandbox-node.js  jsBot (node:vm + timeout) and processBot (any language over stdin/stdout)
web/                 browser arena: editor, Worker sandbox per bot, canvas replay
cli.mjs              headless matches and round-robin tournaments
bots/                example bots (also the opponents in the arena)
```

A bot is `obs → actions`. The engine only awaits that function, so the same bot code runs in a Web
Worker, in `node:vm`, or as an external process, and the same mode runs in browser, CLI and server.

## Hard problems (know them early)

| Problem | Plan |
|---|---|
| Running strangers' code on the server | Never `node:vm` (not a security boundary). Use QuickJS/WASM or `isolated-vm` for JS; containers with no network + CPU/RAM limits for other languages. This is the biggest piece of phase 2. |
| Compute cost of the ladder | Matches are cheap (~100 ms). Run them in a queue of workers; optionally let volunteers run matches and verify by replaying (determinism makes cheating detectable). |
| Fairness | Symmetric maps, every pairing played on both sides, rating with OpenSkill/TrueSkill, fixed per-tick time budget. |
| Cheesy dominant strategies | Seasons: rotate modes and tune constants; keep a public balance log. |

## Roadmap

**Phase 0 — local core (done, v0.1)** — spec in [PLAN.md](PLAN.md)
Engine, Harvest mode, Node + browser sandboxes, any-language protocol, CLI tournaments, browser arena
with replay + per-tick logs, three example bots, tests.

**Phase 1 — developer paradise (local)** — v0.2 shipped watch mode, types, tick debugger, replay
save/load, Python env and GitHub Pages; v0.3 Radio Silence; v0.4 Duel (1v1 robots, 3D view); v0.5 the Duel lab (robots
engineered from real parts, SI physics, test bench); the
rest is listed in PLAN.md
- Real editor (CodeMirror/Monaco) with autocomplete from a `.d.ts` of the observation
- Replay export/import, share-by-URL (seed + bot hash)
- Tick debugger: pause, inspect the exact `obs` your bot saw, re-run one tick with edited code
- Watch mode: arena hot-reloads a bot file you edit in your own IDE
- Python package with a Gym-style env over the process protocol, for RL training
- Fog of war option, more maps, map editor

**Phase 2 — online**
- Ladder server: GitHub login, upload bot or **submit by pushing a git tag**, versioned bots
- Secure sandbox (see above), match queue, ratings, public replays
- Self-hostable with one `docker compose up`

**Phase 3 — mods & AI**
- Mode registry (mods are git repos), community seasons
- In-arena AI assistant with your own API key (bring-your-own-key, nothing stored server-side)
- AI-generated modes validated by the test suite before they can go live

**Phase 4 — community**
Tournaments, seasons, leaderboards per language, "bot of the week" replay showcases.

## Open decisions

- Final name (check GitHub/npm/domain availability)
- License: MIT (max adoption, chosen for now) vs AGPL (forces hosted forks to stay open)
- Keep Harvest as the flagship mode, or prototype 2–3 modes and let playtests decide
