import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import * as duel from '../src/modes/duel.js';
import { jsBot } from '../src/sandbox-node.js';
import { parseDesign, build, replaceDesign, DEFAULT_DESIGN } from '../src/duel/design.js';
import { bench } from '../src/duel/bench.js';

const src = name => readFileSync(new URL(`../bots/${name}.js`, import.meta.url), 'utf8');
const designOf = name => new Function(`${src(name)}; return design;`)();
const idle = () => jsBot('function tick() { return {}; }');
const play = (a, b, seed = 1) => runMatch(duel, [a, b], { seed });
const BOTS = ['duel-brawler', 'duel-spinner', 'duel-flipper'];

test('duel trig stays close to the real thing', () => {
  for (let d = -720; d <= 720; d += 0.5) {
    assert.ok(Math.abs(duel.sin(d) - Math.sin((d * Math.PI) / 180)) < 0.002, `sin ${d}`);
    const y = Math.sin((d * Math.PI) / 180), x = Math.cos((d * Math.PI) / 180);
    const err = Math.abs(duel.wrap(duel.atan2(y, x) - (Math.atan2(y, x) * 180) / Math.PI));
    assert.ok(err < 0.5, `atan2 ${d}`);
  }
});

test('the simulation never calls math that differs between JS engines', () => {
  const dir = new URL('../src/duel/', import.meta.url);
  const files = [...readdirSync(dir).map(f => new URL(f, dir)), new URL('../src/modes/duel.js', import.meta.url)];
  for (const f of files) {
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(code, /Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|exp|expm1|log|log1p|log2|log10|pow|hypot|cbrt)\b|\*\*/, f.pathname);
  }
});

test('same seed gives the same duel replay', async () => {
  const run = () => play(jsBot(src('duel-brawler')), jsBot(src('duel-spinner')), 3);
  assert.deepEqual(await run(), await run());
});

test('every example design is legal and under the weight limit', () => {
  for (const name of BOTS) {
    const [d, error] = parseDesign(designOf(name));
    assert.equal(error, null, name);
    assert.ok(build(d).mass <= duel.defaults.massLimit, name);
  }
});

test('a bad design falls back to the default robot and says why', async () => {
  const heavy = { battery: { cells: 8, capacity: 8 }, armor: Object.fromEntries(['front', 'rear', 'left', 'right', 'top'].map(f => [f, { material: 'steel', thickness: 25 }])) };
  const bot = jsBot(`function tick(o) { return o.phase === 'build' ? { design: ${JSON.stringify(heavy)} } : {}; }`);
  const r = await runMatch(duel, [bot, idle()], { seed: 1, maxTicks: 3 });
  assert.ok(r.frames[1].events.some(e => e.t === 'design' && e.p === 0 && /15 kg limit/.test(e.error)));
  assert.deepEqual(r.frames[1].robots[0].design, DEFAULT_DESIGN);
  assert.match(parseDesign({ drive: { motor: 'weapon-L' } })[1], /weapon motor/);
  assert.match(parseDesign({ weapon: { type: 'saw' } })[1], /weapon\.type/);
  assert.match(parseDesign({ chassis: { length: '0.5' } })[1], /chassis\.length/);
});

test('the enemy weapon stays hidden until it is used or seen up close', () => {
  const w = duel.setup({ players: 2, random: rng(1) });
  const flipper = { design: designOf('duel-flipper') };
  duel.step(w, [flipper, flipper]);
  duel.step(w, [{}, {}]);
  assert.ok(duel.observe(w, 0).enemy.distance > 3);
  assert.equal(duel.observe(w, 0).enemy.weapon, null);
  duel.step(w, [{}, { fire: true }]); // fired at nothing, from far away: still seen
  assert.equal(duel.observe(w, 0).enemy.weapon, 'flipper');
  assert.equal(duel.observe(w, 1).enemy.weapon, null);
  w.robots[1].x = w.robots[0].x + 2;
  w.robots[1].y = w.robots[0].y;
  duel.step(w, [{}, {}]);
  assert.equal(duel.observe(w, 1).enemy.weapon, 'flipper');
});

test('backing off the ring loses early', async () => {
  const reverse = jsBot('function tick() { return { throttle: -1 }; }');
  const r = await play(reverse, idle());
  assert.equal(r.winner, 1);
  assert.ok(r.frames.at(-1).tick < 300);
  assert.ok(r.frames.some(f => f.events.some(e => e.t === 'ringout' && e.who === 0)));
});

test('every example duel bot beats a robot that does nothing, with its own design', async () => {
  for (const name of BOTS) {
    for (const seed of [1, 2]) {
      const r = await play(jsBot(src(name)), idle(), seed);
      assert.equal(r.winner, 0, `${name} seed ${seed}`);
      assert.ok(!r.frames[1].events.some(e => e.t === 'design' && e.p === 0), `${name} design rejected`);
    }
  }
});

test('the test bench agrees with the spec sheet', () => {
  const d = designOf('duel-spinner'), spec = build(d);
  const drive = bench(d, 'drive').summary;
  assert.ok(drive.topSpeed <= spec.drive.topSpeed && drive.topSpeed > 0.8 * spec.drive.topSpeed);
  assert.ok(bench(d, 'push').summary.force <= spec.drive.traction + 1e-9);
  const spin = bench(d, 'weapon').summary;
  assert.ok(spin.energy <= spec.weapon.maxEnergy && spin.energy > 0.8 * spec.weapon.maxEnergy);
  assert.ok(bench(d, 'endurance').summary.flat);
});

test('the lab swaps the design object in bot code, braces in strings and comments included', () => {
  const code = "// const design = { old }\nconst design = { a: '}', /* } */ b: { c: 1 } // }\n};\nfunction tick() {}";
  assert.equal(replaceDesign(code, '{"x":1}'), "// const design = { old }\nconst design = {\"x\":1};\nfunction tick() {}");
  assert.equal(replaceDesign('function tick() {}', '{}'), null);
});

test('the ASCII view draws both robots and converts to ANSI and HTML', async () => {
  const { toAnsi, toHtml } = await import('../src/ascii.js');
  const r = await play(jsBot(src('duel-brawler')), jsBot(src('duel-spinner')));
  const img = duel.ascii(r.frames, 30, 80, 30);
  assert.equal(img.ch.length, 80 * 30);
  assert.ok(img.col.includes(0) && img.col.includes(1), 'both robots visible');
  assert.deepEqual(duel.ascii(r.frames, 30, 80, 30), img);
  assert.equal(toAnsi(img).split('\n').length, 30);
  assert.equal(toHtml({ cols: 2, rows: 1, ch: ['<', '&'], col: [0, -1], palette: ['#ffffff'] }), '<span style="color:#ffffff">&lt;</span>&amp;');
});
