#!/usr/bin/env node
// Headless matches and round-robin tournaments. `node cli.mjs --help`
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runMatch } from './src/engine.js';
import { jsBot, processBot } from './src/sandbox-node.js';
import { swarm, agentSeed } from './src/swarm.js';

const { values: o, positionals: specs } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string', default: '1' },
    games: { type: 'string', default: '1' },
    ticks: { type: 'string' },
    mode: { type: 'string' },
    replay: { type: 'string' },
    quiet: { type: 'boolean', short: 'q' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (o.help || specs.length < 2) {
  console.log(`usage: node cli.mjs <bot> <bot> [more bots...] [options]

  <bot>            path/to/bot.js, or "cmd:<command>" for any language (stdin/stdout JSON)
  --games N        games per pairing, sides alternate each game (default 1)
  --seed N         first seed; game g uses seed+g (default 1)
  --ticks N        override match length
  --mode M         built-in mode (harvest, radio) or path to a mod file
  --replay f.json  save the last match's replay
  -q, --quiet      only print the final table

examples:
  node cli.mjs bots/greedy.js bots/raider.js --games 10
  node cli.mjs mybot.js "cmd:python mybot.py" --replay out.json
  node cli.mjs bots/radio-chatter.js bots/radio-loner.js --mode radio --games 10`);
  process.exit(specs.length < 2 && !o.help ? 1 : 0);
}

const builtin = !o.mode || /^\w+$/.test(o.mode);
const mode = await import(builtin ? `./src/modes/${o.mode ?? 'harvest'}.js` : pathToFileURL(resolve(o.mode)).href);
const names = specs.map(s => (s.startsWith('cmd:') ? s.slice(4) : basename(s)));
const one = (spec, seed) => (spec.startsWith('cmd:') ? processBot(spec.slice(4)) : jsBot(readFileSync(spec, 'utf8'), { seed }));
const load = (spec, seed) => (mode.agents ? swarm(id => one(spec, agentSeed(seed, id))) : one(spec, seed));
const stats = specs.map(() => ({ wins: 0, draws: 0, losses: 0, errors: 0, score: 0 }));
const config = o.ticks ? { maxTicks: +o.ticks } : {};

let last, lastNames;
for (let i = 0; i < specs.length; i++) for (let j = i + 1; j < specs.length; j++) {
  for (let g = 0; g < +o.games; g++) {
    const seed = +o.seed + g;
    const side = g % 2 ? [j, i] : [i, j];
    const bots = side.map((b, p) => load(specs[b], seed * 2 + p));
    try { last = await runMatch(mode, bots, { seed, ...config }); }
    finally { bots.forEach(b => b.close?.()); }
    lastNames = side.map(b => names[b]);
    side.forEach((b, p) => {
      const s = stats[b];
      s.score += last.scores[p];
      s.errors += last.frames.filter(f => f.log[p].some(l => l.startsWith('ERROR'))).length;
      if (last.winner === -1) s.draws++; else if (last.winner === p) s.wins++; else s.losses++;
    });
    if (!o.quiet) {
      const won = last.winner === -1 ? 'draw' : names[side[last.winner]];
      console.log(`seed ${seed}: ${names[side[0]]} ${last.scores[0]} vs ${last.scores[1]} ${names[side[1]]} -> ${won}`);
    }
  }
}

if (o.replay) writeFileSync(o.replay, JSON.stringify({ ...last, names: lastNames }));
console.table(Object.fromEntries(stats.map((s, b) => [names[b], s]).sort((a, b) => b[1].wins - a[1].wins)));
const firstError = last && last.frames.flatMap(f => f.log.flat()).find(l => l.startsWith('ERROR'));
if (firstError) console.log(`(last match had errors, e.g. ${firstError})`);
