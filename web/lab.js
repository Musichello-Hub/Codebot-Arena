// The lab: design a Duel robot from real parts, see what it weighs and what it can do, test it on the bench,
// then send it to your bot. Everything here runs the same code as the match (src/duel/), nothing is faked.
import * as THREE from './vendor/three/three.module.js';
import { parseDesign, build, replaceDesign, DEFAULT_DESIGN, DEFAULT_WEAPONS } from '../src/duel/design.js';
import { MATERIALS, MOTORS, TIRES, LIMITS, FACES, WEAPONS, G } from '../src/duel/parts.js';
import { bench, TESTS } from '../src/duel/bench.js';
import * as duel from '../src/modes/duel.js';
import { rng } from '../src/rng.js';
import { buildRobot } from './duel3d.js';
import { shape } from '../src/duel-view.js';

const $ = id => document.getElementById(id);
const KEY = 'codebot.lab.design', BOT_KEY = 'fucina.code.duel'; // the arena's key for the Duel bot
const clone = o => JSON.parse(JSON.stringify(o));
const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '–');
let design = load(), spec = null;

function load() {
  try { const [d, err] = parseDesign(JSON.parse(localStorage.getItem(KEY)), Infinity); if (!err) return d; } catch { /* first visit */ }
  return clone(DEFAULT_DESIGN);
}

// ---- the form, built from one table of fields ----
const keys = o => Object.keys(o);
const motors = use => keys(MOTORS).filter(m => MOTORS[m].use === use);
// [path, label, unit or options, range, step, shown?]
const FIELDS = [
  ['Chassis'],
  ['name', 'name', 'text'],
  ['chassis.length', 'length', 'm', LIMITS.length, 0.01],
  ['chassis.width', 'width', 'm', LIMITS.width, 0.01],
  ['chassis.height', 'height', 'm', LIMITS.height, 0.005],
  ['chassis.material', 'frame', keys(MATERIALS)],
  ['wedge', 'wedge at the front', 'check'],
  ['Armor'],
  ...FACES.flatMap(f => [[`armor.${f}.material`, f, keys(MATERIALS)], [`armor.${f}.thickness`, '', 'mm', LIMITS.armor, 1]]),
  ['Drive'],
  ['drive.layout', 'layout', ['2wd', '4wd']],
  ['drive.motor', 'motors', motors('drive')],
  ['drive.gear', 'gear ratio', ':1', LIMITS.gear, 0.5],
  ['drive.wheelDiameter', 'wheel Ø', 'm', LIMITS.wheelDiameter, 0.005],
  ['drive.tire', 'tires', keys(TIRES)],
  ['drive.wheelX', 'axle position', 'm', () => { const r = design.chassis.length / 2 - design.drive.wheelDiameter / 2; return [-r, r]; }, 0.01, () => design.drive.layout === '2wd'],
  ['Battery (LiPo)'],
  ['battery.cells', 'cells', 'S', LIMITS.cells, 1],
  ['battery.capacity', 'capacity', 'Ah', LIMITS.capacity, 0.1],
  ['battery.x', 'position', 'm', () => [-design.chassis.length / 2, design.chassis.length / 2], 0.01],
  ['Weapon'],
  ['weapon.type', 'type', WEAPONS],
  ['weapon.shape', 'shape', ['bar', 'disc'], null, null, () => design.weapon.type === 'spinner'],
  ['weapon.mass', 'mass', 'kg', LIMITS.spinnerMass, 0.1, () => spinning()],
  ['weapon.radius', 'radius', 'm', () => (design.weapon.type === 'drum' ? LIMITS.drumRadius : LIMITS.spinnerRadius), 0.005, () => spinning()],
  ['weapon.teeth', 'teeth', '', LIMITS.teeth, 1, () => spinning()],
  ['weapon.motor', 'motor', motors('weapon'), null, null, () => spinning()],
  ['weapon.belt', 'belt reduction', ':1', LIMITS.belt, 0.1, () => spinning()],
  ['weapon.bore', 'cylinder bore', 'mm', LIMITS.bore, 1, () => design.weapon.type === 'flipper'],
  ['weapon.stroke', 'stroke', 'm', LIMITS.stroke, 0.005, () => design.weapon.type === 'flipper'],
  ['weapon.pressure', 'pressure', 'bar', LIMITS.pressure, 0.5, () => design.weapon.type === 'flipper'],
  ['weapon.tank', 'gas tank', 'L', LIMITS.tank, 0.05, () => design.weapon.type === 'flipper'],
];
const spinning = () => design.weapon.type === 'spinner' || design.weapon.type === 'drum';
const get = path => path.split('.').reduce((o, k) => o?.[k], design);
const set = (path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], design)[last] = v; };

function renderForm() {
  const form = $('form');
  form.replaceChildren();
  let box = form;
  for (const [path, label, unit, range, step, shown] of FIELDS) {
    if (!label && label !== '') { box = form.appendChild(document.createElement('fieldset')); box.appendChild(document.createElement('legend')).textContent = path; continue; }
    if (shown && !shown()) continue;
    const row = box.appendChild(document.createElement('label'));
    row.className = label ? 'row' : 'row sub';
    row.appendChild(document.createElement('span')).textContent = label;
    let input;
    if (Array.isArray(unit)) {
      input = document.createElement('select');
      input.append(...unit.map(o => new Option(MOTORS[o] ? `${o} (${MOTORS[o].kv} kV, ${MOTORS[o].mass} kg)` : o, o)));
    } else {
      input = document.createElement('input');
      if (unit === 'check') input.type = 'checkbox';
      else if (unit === 'text') { input.type = 'text'; input.maxLength = 40; }
      else {
        const [lo, hi] = typeof range === 'function' ? range() : range;
        Object.assign(input, { type: 'number', min: +lo.toFixed(4), max: +hi.toFixed(4), step });
      }
    }
    const v = get(path);
    if (input.type === 'checkbox') input.checked = v; else input.value = v;
    input.dataset.path = path;
    row.appendChild(input);
    if (typeof unit === 'string' && !['check', 'text'].includes(unit)) row.appendChild(document.createElement('small')).textContent = unit;
  }
}

$('form').addEventListener('input', e => {
  const t = e.target, path = t.dataset.path;
  if (!path) return;
  if (path === 'weapon.type') design.weapon = clone(DEFAULT_WEAPONS[t.value]);
  else set(path, t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? NaN : +t.value) : t.value);
  update(path === 'weapon.type' || path === 'drive.layout'); // only selects re-build the form: typing keeps focus
});

// ---- spec sheet ----
function update(relayout = false) {
  const [d, err] = parseDesign(design, Infinity);
  $('error').hidden = !err;
  $('error').textContent = err ? `Not buildable: ${err}` : '';
  if (relayout) renderForm();
  for (const [path, , , range] of FIELDS) { // ranges that depend on other fields
    const input = typeof range === 'function' && $('form').querySelector(`[data-path="${path}"]`);
    if (input) { const [lo, hi] = range(); input.min = +lo.toFixed(4); input.max = +hi.toFixed(4); }
  }
  if (err) return;
  localStorage.setItem(KEY, JSON.stringify(design));
  spec = build(d);
  renderSpec(spec);
  drawBlueprint(spec);
  setPreview(d);
  $('json').textContent = `const design = ${JSON.stringify(d, null, 2)};`;
  runBench();
}

function renderSpec(s) {
  const over = s.mass > LIMITS.mass;
  const groups = {};
  for (const p of s.parts) groups[p.name.replace(/^(front|rear|left|right|top) /, '')] = (groups[p.name.replace(/^(front|rear|left|right|top) /, '')] ?? 0) + p.mass;
  const rows = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  const open = $('mass').querySelector('details')?.open ? ' open' : '';
  $('mass').innerHTML = `<div class="bar${over ? ' over' : ''}"><i style="width:${Math.min(100, (s.mass / LIMITS.mass) * 100)}%"></i></div>
    <b>${fmt(s.mass)} kg</b> of ${LIMITS.mass} kg ${over ? '<span class="error">· over the limit: it will not pass inspection</span>' : `· ${fmt(LIMITS.mass - s.mass)} kg to spare`}
    <details${open}><summary>mass by part</summary><table>${rows.map(([n, m]) => `<tr><td>${n}</td><td>${fmt(m, 3)} kg</td><td><i class="mini" style="width:${(m / s.mass) * 100}%"></i></td></tr>`).join('')}</table></details>`;

  const d = s.drive, b = s.battery, w = s.weapon;
  const card = (title, items) => `<div class="card"><h3>${title}</h3><dl>${items.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl></div>`;
  const cards = [
    card('Drive', [
      ['top speed', `${fmt(d.topSpeed)} m/s (${fmt(d.topSpeed * 3.6, 1)} km/h)`],
      ['pushing force', `${fmt(d.pushForce, 0)} N · limited by ${d.motorForce < d.traction ? 'motors' : 'grip'}`],
      ['motors could push', `${fmt(d.motorForce, 0)} N`], ['grip allows', `${fmt(d.traction, 0)} N`],
      ['weight on driven wheels', `${fmt(d.driven * 100, 0)} %`],
      ['center of mass', `${fmt(s.cog * 1000, 0)} mm ${s.cog >= 0 ? 'ahead of' : 'behind'} the middle`],
      ['drives upside down', s.invertible ? 'yes: wheels stick out on both sides' : 'no: flipped means stuck'],
    ]),
    card('Battery', [
      ['pack', `${b.cells}S ${b.capacity} Ah · ${fmt(b.energyWh, 0)} Wh`],
      ['voltage, full', `${fmt(b.volts, 1)} V`],
      ['max current', `${fmt(b.imax, 0)} A (${fmt(b.imax / b.capacity, 0)} C)`],
      ['internal resistance', `${fmt(b.rPack * 1000, 0)} mΩ: it sags under load`],
    ]),
    w.type === 'spinner' || w.type === 'drum' ? card(w.type === 'drum' ? 'Drum' : `Spinner (${w.shape})`, [
      ['top speed, no load', `${fmt((w.maxSpeed * 60) / (2 * Math.PI), 0)} rpm`],
      ['stored energy at top speed', `${fmt(w.maxEnergy / 1000)} kJ`],
      ['tip speed', `${fmt(w.tipSpeed, 0)} m/s`],
      ['moment of inertia', `${fmt(w.inertia * 1000, 1)} g·m²`],
    ]) : w.type === 'flipper' ? card('Flipper', [
      ['force', `${fmt(w.force, 0)} N`], ['energy per flip', `${fmt(w.energy, 0)} J`],
      ['flips per tank', `${w.flips}`],
      ['throws a 12 kg robot', `${fmt((w.energy * 0.7) / (12 * G), 2)} m up`],
    ]) : card('Weapon', [['none', 'a pusher: speed, grip and a wedge']]),
    card('Armor (wall + plate)', FACES.map(f => [f, `${s.design.armor[f].thickness} mm ${s.design.armor[f].material} · stops ${fmt(s.faces[f].threshold, 0)} J · breaks after ${fmt(s.faces[f].capacity, 0)} J`])),
  ];
  $('spec').innerHTML = cards.join('');
}

// ---- top view, to scale, with dimensions ----
function drawBlueprint(s) {
  const c = $('blueprint'), dpr = Math.min(devicePixelRatio, 2), W = (c.width = c.clientWidth * dpr), H = (c.height = c.clientHeight * dpr);
  const ctx = c.getContext('2d'), sh = shape(s.design);
  const reach = Math.max(sh.L / 2 + 0.1, ...sh.parts.filter(q => q.spin).map(q => q.at[0] + q.r));
  const k = Math.min(W / (2 * reach + 0.25), H / (sh.W + 0.3)), X = x => W / 2 + x * k, Y = z => H / 2 + z * k;
  ctx.fillStyle = '#0d1b2a'; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#1b3350'; ctx.lineWidth = 1;
  for (let g = -1; g <= 1; g += 0.05) { ctx.beginPath(); ctx.moveTo(X(g), 0); ctx.lineTo(X(g), H); ctx.moveTo(0, Y(g)); ctx.lineTo(W, Y(g)); ctx.stroke(); } // 5 cm grid
  ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = '#93c5fd';
  ctx.font = `${11 * dpr}px ui-monospace, monospace`; ctx.fillStyle = '#93c5fd';
  for (const q of sh.parts) {
    if (q.k === 'box' && q.c === 'body') ctx.strokeRect(X(q.b[0]), Y(q.b[4]), (q.b[1] - q.b[0]) * k, (q.b[5] - q.b[4]) * k);
    if (q.k === 'cyl' && q.axis === 'z') { ctx.strokeRect(X(q.at[0] - q.r), Y(q.at[2] - q.h), 2 * q.r * k, 2 * q.h * k); }
    if (q.k === 'cyl' && q.axis === 'y' && q.r > 0.05) { ctx.setLineDash([4 * dpr, 4 * dpr]); ctx.beginPath(); ctx.arc(X(q.at[0]), Y(0), q.r * k, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    if (q.k === 'wedge') { ctx.beginPath(); ctx.moveTo(X(q.x0), Y(-q.w)); ctx.lineTo(X(q.x1), Y(-q.w)); ctx.lineTo(X(q.x1), Y(q.w)); ctx.lineTo(X(q.x0), Y(q.w)); ctx.stroke(); }
    if (q.k === 'plate') ctx.strokeRect(X(q.hinge), Y(-q.w), (q.x1 - q.hinge) * k, 2 * q.w * k);
  }
  // dimensions
  const dim = (x1, y1, x2, y2, text) => {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.fillText(text, (x1 + x2) / 2 - ctx.measureText(text).width / 2, (y1 + y2) / 2 - 4 * dpr);
  };
  ctx.lineWidth = dpr; ctx.strokeStyle = ctx.fillStyle = '#e2e8f0';
  dim(X(-sh.L / 2), Y(-sh.W / 2) - 14 * dpr, X(sh.L / 2), Y(-sh.W / 2) - 14 * dpr, `${Math.round(sh.L * 1000)} mm`);
  ctx.save(); ctx.translate(X(-sh.L / 2) - 14 * dpr, H / 2); ctx.rotate(-Math.PI / 2);
  dim(-sh.W / 2 * k, 0, sh.W / 2 * k, 0, `${Math.round(sh.W * 1000)} mm`); ctx.restore();
  // center of mass and battery
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath(); ctx.arc(X(s.cog), Y(0), 5 * dpr, 0, 7); ctx.fill();
  ctx.fillText('CoM', X(s.cog) + 8 * dpr, Y(0) + 4 * dpr);
  ctx.fillStyle = '#a3e635';
  ctx.fillRect(X(s.design.battery.x) - 3 * dpr, Y(0.06) - 3 * dpr, 6 * dpr, 6 * dpr);
  ctx.fillText('battery', X(s.design.battery.x) + 6 * dpr, Y(0.06) + 4 * dpr);
  ctx.fillStyle = '#64748b';
  ctx.fillText('front →', W - ctx.measureText('front →').width - 8 * dpr, H - 8 * dpr);
}

// ---- 3D preview: drag to turn ----
const renderer = new THREE.WebGLRenderer({ canvas: $('preview'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b0f14');
scene.add(new THREE.HemisphereLight('#c7d2fe', '#140d1c', 1.2));
const sun = new THREE.DirectionalLight('#ffffff', 2.4);
sun.position.set(2, 5, 1.5);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1, bottom: -1 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 64), new THREE.MeshStandardMaterial({ color: '#28313d', roughness: 0.8, metalness: 0.4 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
let robot = null, yaw = 0.8, dragging = null;
function setPreview(d) {
  if (robot) scene.remove(robot);
  robot = buildRobot(d, '#38bdf8');
  scene.add(robot);
}
$('preview').addEventListener('pointerdown', e => { dragging = e.clientX; $('preview').setPointerCapture(e.pointerId); });
$('preview').addEventListener('pointermove', e => { if (dragging !== null) { yaw += (e.clientX - dragging) * 0.01; dragging = e.clientX; } });
$('preview').addEventListener('pointerup', () => { dragging = null; });
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function frame(t) {
  requestAnimationFrame(frame);
  if (!robot) return;
  if (dragging === null && !reduceMotion) yaw += 0.003;
  robot.userData.update({ x: 0, y: 0, z: 0, hx: 1, hy: 0, weaponAngle: reduceMotion ? 0.5 : t / 300, weaponRpm: 0, flipAge: ((t / 1000) % 3) - 0.5 });
  const c = $('preview'), w = c.clientWidth, h = c.clientHeight;
  if (w && h && (cam.aspect !== w / h || c.width !== Math.floor(w * renderer.getPixelRatio()))) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  const r = Math.max(0.9, spec ? spec.L * 1.9 : 1);
  cam.position.set(Math.cos(yaw) * r, r * 0.55, Math.sin(yaw) * r);
  cam.lookAt(0, 0.05, 0);
  renderer.render(scene, cam);
}
requestAnimationFrame(frame);

// ---- test bench: one small chart per measurement (no dual axes) ----
const SERIES = {
  drive: [['speed', 'speed', 'm/s', 1], ['amps', 'battery current', 'A', 1]],
  push: [['force', 'force on the wall', 'N', 1], ['amps', 'battery current', 'A', 1]],
  weapon: [['rpm', 'weapon speed', 'rpm', 1], ['energy', 'stored energy', 'J', 1]],
  endurance: [['charge', 'battery charge', '%', 100], ['volts', 'battery voltage', 'V', 1]],
};
$('test').append(...Object.entries(TESTS).map(([k, v]) => new Option(`${k}: ${v}`, k)));
$('test').onchange = runBench;
let benchTimer = 0;
function runBench() {
  clearTimeout(benchTimer);
  benchTimer = setTimeout(() => { // debounced: endurance runs minutes of simulated time
    if (!spec) return;
    const test = $('test').value, res = bench(spec.design, test);
    $('charts').replaceChildren(...SERIES[test].map(([k, title, unit, mul]) => chart(res.series.t, res.series[k].map(v => v * mul), title, unit)));
    const s = res.summary, txt = {
      drive: `Top speed ${fmt(s.topSpeed)} m/s, 90 % of it after ${fmt(s.to90)} s. Peak current ${fmt(s.peakAmps, 0)} A.`,
      push: `Pushes with ${fmt(s.force, 0)} N, drawing ${fmt(s.amps, 0)} A at ${fmt(s.volts, 1)} V.`,
      weapon: `${fmt(s.rpm, 0)} rpm and ${fmt(s.energy / 1000)} kJ after 10 s; 90 % speed after ${fmt(s.to90)} s. Peak current ${fmt(s.peakAmps, 0)} A.`,
      endurance: `${s.flat ? 'Flat' : 'Still going'} after ${fmt(s.minutes, 1)} min of full throttle in circles with the weapon on. A match is 3 min.`,
    }[test];
    $('benchSummary').textContent = txt;
    $('testInfo').textContent = '';
  }, 120);
  $('testInfo').textContent = 'running…';
}

function chart(t, ys, title, unit) {
  const fig = document.createElement('figure');
  fig.innerHTML = `<figcaption>${title} <small>(${unit})</small></figcaption>`;
  const c = fig.appendChild(document.createElement('canvas')), tip = fig.appendChild(document.createElement('output'));
  const dpr = Math.min(devicePixelRatio, 2), W = 300, H = 150, P = { l: 44, r: 8, t: 8, b: 22 };
  c.width = W * dpr; c.height = H * dpr;
  c.setAttribute('aria-label', `${title}: from ${fmt(ys[0], 1)} to ${fmt(ys.at(-1), 1)} ${unit} over ${fmt(t.at(-1), 1)} s`);
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const tMax = t.at(-1) || 1, yMax = Math.max(...ys) * 1.05 || 1, yMin = Math.min(0, ...ys);
  const X = v => P.l + (v / tMax) * (W - P.l - P.r), Y = v => H - P.b - ((v - yMin) / (yMax - yMin)) * (H - P.t - P.b);
  const draw = hover => {
    ctx.clearRect(0, 0, W, H);
    ctx.font = '10px ui-monospace, monospace'; ctx.fillStyle = '#7d8794'; ctx.strokeStyle = '#232b36'; ctx.lineWidth = 1;
    for (let k = 0; k <= 3; k++) { // recessive grid, 4 labels
      const v = yMin + ((yMax - yMin) * k) / 3, y = Math.round(Y(v)) + 0.5;
      ctx.beginPath(); ctx.moveTo(P.l, y); ctx.lineTo(W - P.r, y); ctx.stroke();
      ctx.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1), 2, y + 3);
    }
    ctx.fillText('0 s', P.l, H - 6);
    const end = `${tMax >= 60 ? fmt(tMax / 60, 1) + ' min' : fmt(tMax, 1) + ' s'}`;
    ctx.fillText(end, W - P.r - ctx.measureText(end).width, H - 6);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath();
    ys.forEach((v, i) => (i ? ctx.lineTo(X(t[i]), Y(v)) : ctx.moveTo(X(t[i]), Y(v))));
    ctx.stroke();
    if (hover !== null) {
      const x = X(t[hover]);
      ctx.strokeStyle = '#7d8794'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, P.t); ctx.lineTo(x, H - P.b); ctx.stroke();
      ctx.fillStyle = '#0b0f14'; ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, Y(ys[hover]), 4, 0, 7); ctx.fill(); ctx.stroke();
    }
  };
  draw(null);
  c.addEventListener('pointermove', e => {
    const r = c.getBoundingClientRect(), tt = ((e.clientX - r.left) / r.width * W - P.l) / (W - P.l - P.r) * tMax;
    let i = t.findIndex(v => v >= tt);
    if (i < 0) i = t.length - 1;
    draw(i);
    tip.textContent = `${fmt(t[i], 2)} s · ${fmt(ys[i], ys[i] >= 100 ? 0 : 2)} ${unit}`;
  });
  c.addEventListener('pointerleave', () => { draw(null); tip.textContent = ''; });
  return fig;
}

// ---- in and out: presets, your bot, the clipboard ----
// A bot's design comes from running its build phase, in the arena's locked-down worker: bots are code.
function designFromBot(code) {
  return new Promise((ok, fail) => {
    const w = new Worker('worker.js', { type: 'module' });
    const done = (f, v) => { clearTimeout(timer); w.terminate(); f(v); };
    const timer = setTimeout(() => done(fail, new Error('the bot took too long')), 3000);
    let loaded = false;
    w.onmessage = ({ data }) => {
      if (data.error) return done(fail, new Error(data.error));
      if (!loaded) { loaded = true; return w.postMessage({ obs: duel.observe(duel.setup({ players: 2, random: rng(1) }), 0) }); }
      data.actions?.design ? done(ok, data.actions.design) : done(fail, new Error('its build phase returned no design'));
    };
    w.postMessage({ code, seed: 1 });
  });
}

$('preset').onchange = async () => {
  const v = $('preset').value;
  $('preset').value = '';
  try {
    const raw = v === 'default' ? clone(DEFAULT_DESIGN)
      : await designFromBot(v === 'mine' ? localStorage.getItem(BOT_KEY) ?? '' : await fetch(`../bots/${v}.js`).then(r => r.text()));
    const [d, err] = parseDesign(raw, Infinity);
    if (err) throw new Error(err);
    design = clone(d);
    update(true);
  } catch (e) {
    $('error').hidden = false;
    $('error').textContent = `Could not load that design: ${e.message}`;
  }
};

$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('json').textContent); flash($('copy'), 'Copied'); }
  catch { flash($('copy'), 'Clipboard blocked'); }
};

$('toBot').onclick = async () => {
  const json = JSON.stringify(spec.design, null, 2);
  let code = localStorage.getItem(BOT_KEY) ?? (await fetch('../bots/duel-brawler.js').then(r => r.text()));
  const next = replaceDesign(code, json);
  if (next === null) return flash($('toBot'), 'No "const design = {…}" in your bot');
  if (!confirm('Replace the design in the Duel bot saved in this browser? Its code stays as it is.')) return;
  localStorage.setItem(BOT_KEY, next);
  flash($('toBot'), 'Done: open the arena');
};

function flash(btn, text) {
  const old = btn.dataset.label ?? (btn.dataset.label = btn.textContent);
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1800);
}

renderForm();
update();
addEventListener('resize', () => spec && drawBlueprint(spec));
