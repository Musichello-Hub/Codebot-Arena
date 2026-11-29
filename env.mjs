#!/usr/bin/env node
// Training environment: an outside program (e.g. a Python RL loop) drives player 0 tick by tick.
// It is processBot turned inside out: here the driver owns the loop. One JSON message per line:
//   stdout: {"obs": {...}, "done": false}          stdin: {...commands for this tick...}
//   stdout: {"obs": null, "done": true, "scores": [a, b], "winner": n}   then exit
// usage: node env.mjs [opponent.js] [--seed N] [--ticks N]      (python/codebot_env.py wraps this)
// shortcut: one episode per process (~50 ms startup); add a reset message if that becomes the bottleneck.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { runMatch } from './src/engine.js';
import { jsBot } from './src/sandbox-node.js';
import * as mode from './src/modes/harvest.js';

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { seed: { type: 'string', default: '1' }, ticks: { type: 'string' } },
});
const seed = +o.seed;
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const send = msg => process.stdout.write(JSON.stringify(msg) + '\n');

const driver = async obs => {
  send({ obs, done: false });
  const { value, done } = await lines.next();
  if (done) process.exit(0); // driver went away mid-episode
  try { return { actions: JSON.parse(value) }; }
  catch { return { actions: {}, error: `not JSON: ${value.slice(0, 80)}` }; }
};
const opponent = jsBot(readFileSync(positionals[0] ?? new URL('./bots/greedy.js', import.meta.url), 'utf8'), { seed: seed * 2 + 1 });

const r = await runMatch(mode, [driver, opponent], { seed, ...(o.ticks && { maxTicks: +o.ticks }) });
process.stdout.write(JSON.stringify({ obs: null, done: true, scores: r.scores, winner: r.winner }) + '\n', () => process.exit(0));
