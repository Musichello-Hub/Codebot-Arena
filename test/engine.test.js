import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import * as harvest from '../src/modes/harvest.js';
import { jsBot, processBot } from '../src/sandbox-node.js';

const src = name => readFileSync(new URL(`../bots/${name}.js`, import.meta.url), 'utf8');
const play = (a, b, seed, opts = {}) =>
  runMatch(harvest, [jsBot(src(a), { seed: seed * 2 }), jsBot(src(b), { seed: seed * 2 + 1 })], { seed, ...opts });

test('same seed gives the same replay, even with Math.random bots', async () => {
  assert.deepEqual(await play('random', 'raider', 7), await play('random', 'raider', 7));
});

test('maps are point-symmetric and differ by seed', () => {
  const a = harvest.setup({ players: 2, random: rng(3) });
  const n = a.energy.length;
  for (let i = 0; i < n; i++) assert.equal(a.energy[i], a.energy[n - 1 - i]);
  assert.notDeepEqual(a.energy, harvest.setup({ players: 2, random: rng(4) }).energy);
});

test('greedy beats random', async () => {
  for (const seed of [1, 2, 3]) assert.equal((await play('greedy', 'random', seed)).winner, 0);
});

test('a hung bot is cut off and the match still finishes', async () => {
  const hang = jsBot('function tick() { for (;;); }', { timeoutMs: 20 });
  const r = await runMatch(harvest, [hang, jsBot(src('greedy'))], { seed: 1, maxTicks: 5 });
  assert.equal(r.frames.length, 6);
  assert.match(r.frames[1].log[0][0], /timed out/);
});

test('bots cannot command enemy units; colliding moves are cancelled', () => {
  const w = harvest.setup({ players: 2, random: rng(1) });
  const [a, b] = w.units; // a belongs to player 0, b to player 1
  Object.assign(a, { x: 5, y: 5 });
  Object.assign(b, { x: 7, y: 5 });
  harvest.step(w, [{ units: { [a.id]: { move: 'E' }, [b.id]: { move: 'N' } } }, { units: { [b.id]: { move: 'W' } } }]);
  assert.deepEqual([a.x, b.x, b.y], [5, 7, 5]); // both wanted (6,5): both stay; player 0's order for b ignored
  harvest.step(w, [{ units: { [b.id]: { move: 'N' } } }, {}]);
  assert.equal(b.y, 5);
});

test('units can swap tiles', () => {
  const w = harvest.setup({ players: 2, random: rng(1) });
  const [a, b] = w.units;
  Object.assign(a, { x: 5, y: 5 });
  Object.assign(b, { x: 6, y: 5 });
  harvest.step(w, [{ units: { [a.id]: { move: 'E' } } }, { units: { [b.id]: { move: 'W' } } }]);
  assert.deepEqual([a.x, b.x], [6, 5]);
});

test('garbage actions are ignored, not crashes', () => {
  const w = harvest.setup({ players: 2, random: rng(1) });
  for (const junk of [null, 5, 'x', [], { units: null }, { units: { 1: { move: 'constructor' }, 2: 7 } }, { spawn: 'yes' }]) {
    harvest.step(w, [junk, junk]);
  }
  assert.equal(w.units.length, 2);
  assert.equal(w.tick, 7);
});

test('training env: an outside driver plays a whole episode', async () => {
  const env = spawn(process.execPath, [fileURLToPath(new URL('../env.mjs', import.meta.url)), '--ticks', '3']);
  const msgs = [];
  for await (const line of createInterface({ input: env.stdout })) {
    const msg = JSON.parse(line);
    msgs.push(msg);
    if (!msg.done) env.stdin.write(JSON.stringify({ spawn: true }) + '\n');
  }
  assert.deepEqual(msgs.map(m => m.done), [false, false, false, true]);
  assert.equal(msgs[0].obs.me, 0);
  assert.equal(msgs[3].scores.length, 2);
});

test('any-language bots work over stdin/stdout', async () => {
  const script = fileURLToPath(new URL('../bots/external-example.mjs', import.meta.url));
  const ext = processBot(`"${process.execPath}" "${script}"`);
  try {
    const r = await runMatch(harvest, [ext, jsBot(src('random'))], { seed: 1, maxTicks: 10 });
    assert.equal(r.frames.length, 11);
    assert.ok(r.frames.every(f => !f.log[0].some(l => l.startsWith('ERROR'))), JSON.stringify(r.frames.map(f => f.log[0])));
    assert.equal(r.frames[1].units.filter(u => u.player === 0).length, 2); // spawned at tick 0
    assert.match(r.frames[1].log[0][0], /tick 0/); // stderr became a log line
  } finally {
    ext.close();
  }
});
