import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import * as harvest from '../src/modes/harvest.js';
import * as radio from '../src/modes/radio.js';
import { jsBot, processBot } from '../src/sandbox-node.js';
import { swarm, agentSeed } from '../src/swarm.js';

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

test('a getter trap in the answer cannot hang the engine', async () => {
  const trap = jsBot('function tick() { return { get units() { for (;;); } }; }', { timeoutMs: 20 });
  const r = await runMatch(harvest, [trap, jsBot(src('random'))], { seed: 1, maxTicks: 2 });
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

const team = (code, seed) => swarm(id => jsBot(code, { seed: agentSeed(seed, id) }));

test('radio: same seed gives the same replay', async () => {
  const play = () => runMatch(radio, [team(src('radio-chatter'), 2), team(src('radio-loner'), 3)], { seed: 4, maxTicks: 60 });
  assert.deepEqual(await play(), await play());
});

test('radio: each unit runs isolated, sees only nearby, hears radio in range', async () => {
  // every agent counts its own calls: with shared memory the counters would run together
  const bot = `let n = 0; function tick(v) {
    console.log(++n, v.units.filter(u => u.player !== v.me).length, v.inbox.length);
    return v.role === 'base' ? { spawn: true, say: [1, 2, 300] } : { move: 'E' }; }`;
  const r = await runMatch(radio, [team(bot, 1), team(bot, 2)], { seed: 1, maxTicks: 3 });
  // decisions at tick 2 of player 0: base and unit 1 since tick 0, unit 3 born at tick 0, unit 5 at tick 1
  const seen = Object.fromEntries(r.frames[3].log[0].map(l => { const [id, ...nums] = l.slice(1).split(' '); return [id, nums.map(Number)]; }));
  assert.deepEqual(seen, {
    base: [3, 0, 1], 1: [3, 0, 1], 3: [2, 0, 1], 5: [1, 0, 1], // calls, enemies in view, messages heard
  });
  assert.deepEqual(r.frames[1].radio[0].data, [1, 2, 300 & 255]);
});

test('radio: commands for enemy agents and junk are ignored', () => {
  const w = radio.setup({ players: 2, random: rng(1) });
  const enemy = w.units.find(u => u.player === 1);
  const before = { x: enemy.x, y: enemy.y };
  for (const junk of [null, 5, { [enemy.id]: { move: 'N' } }, { base: { say: 'x', spawn: 'yes' } }, { base: { say: [{}] } }]) radio.step(w, [junk, {}]);
  assert.deepEqual({ x: enemy.x, y: enemy.y }, before);
  assert.equal(w.units.length, 2);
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

test('challenge links round-trip and reject junk, other modes and inflation bombs', async () => {
  const { pack, unpack } = await import('../web/challenge.js');
  const code = src('greedy');
  const link = await pack({ mode: 'harvest', name: 'Ann\u0007 ', code, seed: 3 });
  assert.match(link, /^[\w-]+$/);
  assert.deepEqual(await unpack(link, ['harvest']), { mode: 'harvest', name: 'Ann', code, seed: 3 });
  await assert.rejects(unpack(link, ['duel']), /unknown mode/);
  await assert.rejects(unpack('abc', ['harvest']), /broken link/);
  await assert.rejects(unpack('a+b', ['harvest']), /broken link/);
  const bomb = await pack({ mode: 'harvest', name: 'x', code: 'a'.repeat(5_000_000), seed: 1 });
  await assert.rejects(unpack(bomb, ['harvest']), /too big/);
});
