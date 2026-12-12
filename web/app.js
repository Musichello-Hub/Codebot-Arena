import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import { swarm, agentSeed } from '../src/swarm.js';
import * as harvest from '../src/modes/harvest.js';
import * as radio from '../src/modes/radio.js';
import * as duel from '../src/modes/duel.js';
import { toHtml } from '../src/ascii.js';
import { pack, unpack, MAX_CODE } from './challenge.js';

// To add a mode to the arena: import it and list its starter bot and opponents here.
// view3d (optional) loads a module exporting createView(canvas) -> { render(frames, i) }.
const MODES = {
  harvest: { mode: harvest, starter: 'greedy', opponents: ['raider', 'greedy', 'random'] },
  radio: { mode: radio, starter: 'radio-loner', opponents: ['radio-chatter', 'radio-loner'] },
  duel: { mode: duel, starter: 'duel-brawler', opponents: ['duel-spinner', 'duel-flipper', 'duel-brawler'], view3d: () => import('./duel3d.js') },
};

const $ = id => document.getElementById(id);
const code = $('code'), ctx = $('view').getContext('2d');
const params = new URLSearchParams(location.search);
const watchPath = params.get('bot'); // ?bot=mybots/x.js → watch mode
let mode, KEY;
let view3d = null, view = '3d'; // 3D view of the current mode (if it has one), and the view shown: 3d | ascii | 2d
let replay = null, names = [], frame = 0, timer = 0, charW = 0;
let challenge = null; // { mode, name, code, seed } from a challenge link
let trace = []; // per tick, what your bot saw and answered: [{ obs, out }]

const fetchBot = name => fetch(`../bots/${name}.js`).then(r => r.text());

async function setMode(name) {
  const m = MODES[name] ?? MODES.harvest;
  stop(); // first: a playing replay must not be drawn by the new mode while we await below
  replay = null;
  mode = m.mode;
  KEY = `fucina.code.${mode.name}`; // old project name kept on purpose: renaming would lose saved code
  $('mode').value = mode.name;
  $('labLink').hidden = mode.name !== 'duel';
  const opps = [...m.opponents, 'self'].map(o => new Option(o === 'self' ? 'your own code' : o, o));
  if (challenge?.mode === mode.name) opps.unshift(new Option(`⚔ ${challenge.name}`, 'challenge', true, true));
  $('opponent').replaceChildren(...opps);
  const legacy = mode === harvest ? localStorage.getItem('fucina.code') : null; // saved by v0.1/v0.2
  if (!watchPath) code.value = localStorage.getItem(KEY) ?? legacy ?? (await fetchBot(m.starter));
  params.set('mode', mode.name);
  history.replaceState(null, '', `?${params}${location.hash}`); // the hash may hold a challenge
  $('slider').disabled = $('play').disabled = $('export').disabled = true;
  $('speed').value = String(mode.speed ?? 30);
  view3d = null;
  if (m.view3d) {
    try { view3d = (await m.view3d()).createView($('view3d')); }
    catch (e) { status(`3D view unavailable (${e.message}): showing 2D`, true); }
  }
  setView('3d');
  preview();
}

// picks the wanted view if this mode has it, else the first one it has
function setView(want) {
  const views = [view3d && '3d', mode.ascii && 'ascii', '2d'].filter(Boolean);
  view = views.includes(want) ? want : views[0];
  $('view3d').hidden = view !== '3d';
  $('viewAscii').hidden = view !== 'ascii';
  $('view').hidden = view !== '2d';
  const sel = $('viewSel');
  sel.hidden = views.length < 2;
  sel.replaceChildren(...views.map(v => new Option({ '3d': '3D view', ascii: 'ASCII 3D', '2d': '2D debug view' }[v], v)));
  sel.value = view;
}

// draws one frame; `frames` gives the 3D views the recent past (sparks, shake)
function paint(frames, i) {
  if (view === '3d') view3d.render(frames, i);
  else if (view === 'ascii') {
    const pre = $('viewAscii');
    if (!charW) { // measure the font once: as many columns and rows as fit the square
      pre.innerHTML = `<span>${'M'.repeat(100)}</span>`;
      charW = pre.firstChild.getBoundingClientRect().width / 100 || 6;
    }
    const lineH = parseFloat(getComputedStyle(pre).lineHeight) || 12;
    pre.innerHTML = toHtml(mode.ascii(frames, i, Math.floor(pre.clientWidth / charW), Math.floor(pre.clientHeight / lineH), lineH / charW));
  }
  else mode.draw(ctx, frames[i], frames);
}

function status(msg, error = false) {
  $('status').textContent = msg;
  $('status').className = error ? 'error' : '';
}

// One Worker per bot: a hung bot gets terminated instead of freezing the page.
function workerBot(src, seed, timeoutMs = 100) {
  const w = new Worker('./worker.js', { type: 'module' });
  let dead = false;
  const call = (msg, ms) => new Promise(resolve => {
    if (dead) return resolve({ actions: {} });
    const t = setTimeout(() => {
      dead = true;
      w.terminate();
      resolve({ actions: {}, error: `no answer in ${ms}ms (infinite loop?), bot stopped for the rest of the match` });
    }, ms);
    w.onmessage = e => { clearTimeout(t); resolve(e.data); };
    w.onerror = e => { clearTimeout(t); e.preventDefault(); resolve({ actions: {}, error: e.message || 'worker failed to load' }); };
    w.postMessage(msg);
  });
  const bot = obs => call({ obs }, timeoutMs);
  bot.init = () => call({ code: src, seed }, 2000);
  bot.close = () => w.terminate();
  return bot;
}

// A player's bot for the current mode: one Worker, or one Worker per agent (unit) in agent modes.
// Call init() first: it compiles once so syntax errors surface before the match.
function playerBot(src, seed) {
  if (!mode.agents) return workerBot(src, seed);
  const p = swarm(async id => {
    const b = workerBot(src, agentSeed(seed, id));
    const r = await b.init();
    return r.error ? Object.assign(() => ({ actions: {}, error: r.error }), { close: b.close }) : b;
  });
  p.init = async () => { const b = workerBot(src, seed); try { return await b.init(); } finally { b.close(); } };
  return p;
}

async function run() {
  if (!watchPath) localStorage.setItem(KEY, code.value);
  stop();
  $('run').disabled = true;
  const seed = Math.max(1, Math.floor(+$('seed').value) || 1);
  const opp = $('opponent').value;
  const theirs = opp === 'challenge' ? challenge.code : opp === 'self' ? code.value : await fetchBot(opp);
  const bots = [code.value, theirs].map((src, p) => playerBot(src, seed * 2 + p));
  try {
    status('compiling…');
    const [mine, theirs] = (await Promise.all(bots.map(b => b.init()))).map(r => r.error);
    if (mine || theirs) return status(mine ? `your bot: ${mine}` : `opponent: ${theirs}`, true);
    status('running match…');
    const t0 = performance.now();
    const t = [];
    const recorded = async obs => { const out = await bots[0](obs); t.push({ obs, out }); return out; };
    const r = await runMatch(mode, [recorded, bots[1]], { seed });
    const [a, b] = r.scores;
    const bad = r.frames.filter(f => f.log[0].some(l => l.startsWith('ERROR'))).length;
    const verdict = r.winner === 0 ? 'You win' : r.winner === 1 ? 'You lose' : 'Draw';
    status(`${verdict} ${a}–${b} · ${Math.round(performance.now() - t0)} ms` + (bad ? ` · your bot errored on ${bad} ticks, scrub the log` : ''), bad > 0);
    load({ ...r, names: ['you', opp === 'challenge' ? challenge.name : opp === 'self' ? 'you (mirror)' : opp] }, t);
  } finally {
    bots.forEach(b => b.close());
    $('run').disabled = false;
  }
}

function load(r, t = []) {
  replay = r;
  trace = t;
  names = r.names ?? ['player 0', 'player 1'];
  $('slider').max = r.frames.length - 1;
  $('slider').disabled = $('play').disabled = $('export').disabled = false;
  show(0);
  play();
}

const pretty = v => JSON.stringify(v, (k, x) => (Array.isArray(x) && typeof x[0] === 'number' ? `[${x}]` : x), 1);

function show(i) {
  frame = Math.max(0, Math.min(i, replay.frames.length - 1));
  const f = replay.frames[frame];
  $('slider').value = frame;
  paint(replay.frames, frame);
  $('tick').textContent = `tick ${f.tick}/${replay.frames.length - 1}`;
  $('score').replaceChildren(...names.map((n, p) => {
    const el = document.createElement('span');
    el.style.color = mode.colors[p];
    el.textContent = `● ${n}: ${mode.hud(f, p)}`;
    return el;
  }));
  const lines = [
    ...(mode.commentary?.(f, names) ?? []).map(x => `▸ ${x}`),
    ...f.log.flatMap((l, p) => l.map(x => `[${names[p]}] ${x}`)),
  ];
  $('log').textContent = lines.join('\n') || '(nothing logged this tick: console.log() inside tick() shows up here)';
  if ($('inspect').open) inspect();
}

function inspect() {
  const t = trace[frame];
  $('rerun').disabled = !t;
  $('now').textContent = '';
  if (!t) {
    $('obs').textContent = $('was').textContent = trace.length
      ? '(last frame: the match is over, the bot is not asked anymore)'
      : '(only for matches run in this tab, not for loaded replays)';
    return;
  }
  $('obs').textContent = pretty(t.obs);
  $('was').textContent = pretty(t.out);
}

async function rerun() {
  const t = trace[frame];
  if (!t) return;
  const bot = playerBot(code.value, replay.seed * 2);
  $('now').textContent = 'running…';
  try {
    const init = await bot.init();
    $('now').textContent = pretty(init.error ? init : await bot(t.obs));
  } finally {
    bot.close();
  }
}

function play() {
  stop();
  if (frame >= replay.frames.length - 1) frame = 0;
  $('play').textContent = '⏸';
  timer = setInterval(() => (frame < replay.frames.length - 1 ? show(frame + 1) : stop()), 1000 / +$('speed').value);
}

function stop() {
  clearInterval(timer);
  timer = 0;
  $('play').textContent = '⏵';
}

function preview() {
  if (timer) return;
  const seed = Math.max(1, Math.floor(+$('seed').value) || 1);
  paint([mode.snapshot(mode.setup({ players: 2, random: rng(seed) }))], 0);
}

function exportReplay() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(replay)], { type: 'application/json' }));
  a.download = `codebot-${replay.mode}-seed${replay.seed}.replay.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function importReplay(file) {
  try {
    const r = JSON.parse(await file.text());
    const ok = Array.isArray(r?.frames) && r.frames.length > 0 && r.frames.every(f => f && typeof f === 'object' && Array.isArray(f.log));
    if (!ok) throw new Error('not a Codebot Arena replay');
    if (!Object.hasOwn(MODES, r.mode)) throw new Error(`unknown mode "${r.mode}"`);
    if (r.mode !== mode.name) await setMode(r.mode);
    load(r);
    status(`Loaded ${file.name}: ${r.scores?.join('–') ?? ''}`);
  } catch (e) {
    status(`Could not load ${file.name}: ${e.message}`, true);
  }
}

// Watch mode: edit the bot in your own IDE, the arena re-runs on every save.
async function watch(last = null) {
  if (!$('run').disabled) { // mid-match changes are picked up on the next poll
    const src = await fetch(new URL(`../${watchPath}`, location.href), { cache: 'no-store' })
      .then(r => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .catch(e => { status(`watch: cannot read ${watchPath} (${e.message}). Path is relative to the project root.`, true); return last; });
    if (src !== last) {
      last = src;
      code.value = src;
      run();
    }
  }
  setTimeout(() => watch(last), 1000);
}

$('run').onclick = run;
$('mode').onchange = e => setMode(e.target.value);
$('viewSel').onchange = e => { setView(e.target.value); replay ? show(frame) : preview(); };
$('play').onclick = () => (timer ? stop() : play());
$('slider').oninput = e => { stop(); show(+e.target.value); };
$('speed').onchange = () => timer && play();
$('seed').oninput = () => { replay = null; $('slider').disabled = $('play').disabled = $('export').disabled = true; preview(); };
$('export').onclick = exportReplay;
$('load').onclick = () => $('import').click();
$('import').onchange = e => { if (e.target.files[0]) importReplay(e.target.files[0]); e.target.value = ''; };
$('inspect').ontoggle = () => replay && $('inspect').open && inspect();
$('rerun').onclick = rerun;
$('reset').onclick = async () => {
  if (!confirm('Replace your code with the starter bot?')) return;
  code.value = await fetchBot(MODES[mode.name].starter);
  localStorage.removeItem(KEY);
};
$('share').onclick = async () => {
  if (code.value.length > MAX_CODE) return status(`Bot too long for a link (over ${MAX_CODE} characters).`, true);
  const name = prompt('Your name, shown to whoever opens the link:', localStorage.getItem('codebot.name') ?? '');
  if (name === null) return;
  localStorage.setItem('codebot.name', name);
  const seed = Math.max(1, Math.floor(+$('seed').value) || 1);
  const url = `${location.origin}${location.pathname}?mode=${mode.name}#c=${await pack({ mode: mode.name, name, code: code.value, seed })}`;
  try {
    await navigator.clipboard.writeText(url);
    status(`Challenge link copied (${url.length} characters). Whoever opens it fights this bot. Your code travels in the link: they can read it.`);
  } catch {
    prompt('Copy this challenge link:', url);
  }
};
$('ai').onclick = async () => {
  const docs = await fetch('../AGENTS.md').then(r => r.text());
  const prompt = `${docs}\n\n---\nThis is my current Codebot Arena bot. Improve it so it wins more matches against the example bots. Reply with the complete code.\n\n\`\`\`js\n${code.value}\n\`\`\``;
  try {
    await navigator.clipboard.writeText(prompt);
    status('AI prompt copied: paste it into Claude, ChatGPT or a local model.');
  } catch {
    status('Clipboard blocked by the browser. Open AGENTS.md and copy it by hand.', true);
  }
};
code.addEventListener('input', () => !watchPath && localStorage.setItem(KEY, code.value));
code.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
  else if (e.key === 'Tab' && !e.shiftKey && !code.readOnly) { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); }
  else if (e.key === 'Escape') code.blur();
});
document.addEventListener('keydown', e => {
  if (!replay || e.target.closest('textarea, input, select, button')) return;
  if (e.key === ' ') { e.preventDefault(); timer ? stop() : play(); }
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); stop(); show(frame + (e.key === 'ArrowRight' ? 1 : -1)); }
});

if (location.hash.startsWith('#c=')) {
  try {
    challenge = await unpack(location.hash.slice(3), Object.keys(MODES));
    params.set('mode', challenge.mode);
    $('seed').value = challenge.seed;
  } catch (e) {
    status(`This challenge link is broken (${e.message}).`, true);
  }
}
await setMode(params.get('mode'));
if (challenge) status(`⚔ ${challenge.name} challenges you. Write your bot and press Run. Their code runs in a worker with no network access.`);
if (watchPath) {
  code.readOnly = true;
  $('reset').disabled = true;
  status(`Watching ${watchPath}: save the file in your editor and the match re-runs.`);
  watch();
}
