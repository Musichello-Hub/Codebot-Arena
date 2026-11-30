import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import * as duel from '../src/modes/duel.js';
import { jsBot } from '../src/sandbox-node.js';

const src = name => readFileSync(new URL(`../bots/${name}.js`, import.meta.url), 'utf8');
const idle = () => jsBot('function tick() { return {}; }');
const play = (a, b, seed = 1) => runMatch(duel, [a, b], { seed });

test('duel trig stays close to the real thing', () => {
  for (let d = -720; d <= 720; d += 0.5) {
    assert.ok(Math.abs(duel.sin(d) - Math.sin((d * Math.PI) / 180)) < 0.002, `sin ${d}`);
    const y = Math.sin((d * Math.PI) / 180), x = Math.cos((d * Math.PI) / 180);
    const err = Math.abs(duel.wrap(duel.atan2(y, x) - (Math.atan2(y, x) * 180) / Math.PI));
    assert.ok(err < 0.5, `atan2 ${d}`);
  }
});

test('same seed gives the same duel replay', async () => {
  const run = () => play(jsBot(src('duel-brawler')), jsBot(src('duel-gunner')), 3);
  assert.deepEqual(await run(), await run());
});

test('a bad loadout falls back to the default robot and says why', async () => {
  const bad = jsBot("function tick() { return { loadout: { weapon: 'saw', ability: 'dash', armor: 5, engine: 5, power: 5 } }; }");
  const r = await runMatch(duel, [bad, idle()], { seed: 1, maxTicks: 3 });
  assert.ok(r.frames[1].events.some(e => e.t === 'loadout' && e.p === 0 && /budget/.test(e.error)));
  assert.deepEqual(r.frames[1].robots[0].loadout, { weapon: 'saw', ability: 'dash', armor: 3, engine: 3, power: 2 });
});

test('the enemy design stays hidden until it is used or seen up close', () => {
  const w = duel.setup({ players: 2, random: rng(1) });
  const lo = { weapon: 'cannon', ability: 'shield', armor: 2, engine: 3, power: 3 };
  duel.step(w, [{ loadout: lo }, { loadout: lo }]);
  duel.step(w, [{}, {}]);
  assert.equal(duel.observe(w, 0).enemy.weapon, null);
  assert.equal(duel.observe(w, 0).enemy.ability, null);
  duel.step(w, [{}, { fire: true, ability: true }]);
  assert.equal(duel.observe(w, 0).enemy.weapon, 'cannon');
  assert.equal(duel.observe(w, 0).enemy.ability, 'shield');
});

test('backing off the ring loses early', async () => {
  const reverse = jsBot('function tick() { return { throttle: -1 }; }');
  const r = await play(reverse, idle());
  assert.equal(r.winner, 1);
  assert.ok(r.frames.at(-1).tick < 300);
  assert.ok(r.frames.some(f => f.events.some(e => e.t === 'ringout' && e.who === 0)));
});

test('every example duel bot beats a robot that does nothing', async () => {
  for (const name of ['duel-brawler', 'duel-gunner', 'duel-flipper']) {
    for (const seed of [1, 2]) assert.equal((await play(jsBot(src(name)), idle(), seed)).winner, 0, name);
  }
});

test('the ASCII view draws both robots and converts to ANSI and HTML', async () => {
  const { toAnsi, toHtml } = await import('../src/ascii.js');
  const r = await play(jsBot(src('duel-brawler')), jsBot(src('duel-gunner')));
  const img = duel.ascii(r.frames, 30, 80, 30);
  assert.equal(img.ch.length, 80 * 30);
  assert.ok(img.col.includes(0) && img.col.includes(1), 'both robots visible');
  assert.deepEqual(duel.ascii(r.frames, 30, 80, 30), img);
  assert.equal(toAnsi(img).split('\n').length, 30);
  assert.equal(toHtml({ cols: 2, rows: 1, ch: ['<', '&'], col: [0, -1], palette: ['#ffffff'] }), '<span style="color:#ffffff">&lt;</span>&amp;');
});
