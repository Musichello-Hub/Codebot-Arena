import { runMatch } from '../src/engine.js';
import { rng } from '../src/rng.js';
import * as mode from '../src/modes/harvest.js';

const $ = id => document.getElementById(id);
const code = $('code'), ctx = $('view').getContext('2d');
const KEY = 'fucina.code';
let replay = null, names = [], frame = 0, timer = 0;

const fetchBot = name => fetch(`../bots/${name}.js`).then(r => r.text());
code.value = localStorage.getItem(KEY) ?? (await fetchBot('greedy'));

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

async function run() {
  localStorage.setItem(KEY, code.value);
  stop();
  $('run').disabled = true;
  const seed = Math.max(1, Math.floor(+$('seed').value) || 1);
  const opp = $('opponent').value;
  const bots = [code.value, opp === 'self' ? code.value : await fetchBot(opp)].map((src, p) => workerBot(src, seed * 2 + p));
  try {
    status('compiling…');
    const [mine, theirs] = (await Promise.all(bots.map(b => b.init()))).map(r => r.error);
    if (mine || theirs) return status(mine ? `your bot: ${mine}` : `opponent: ${theirs}`, true);
    status('running match…');
    const t0 = performance.now();
    replay = await runMatch(mode, bots, { seed });
    names = ['you', opp === 'self' ? 'you (mirror)' : opp];
    const [a, b] = replay.scores;
    const bad = replay.frames.filter(f => f.log[0].some(l => l.startsWith('ERROR'))).length;
    const verdict = replay.winner === 0 ? 'You win' : replay.winner === 1 ? 'You lose' : 'Draw';
    status(`${verdict} ${a}–${b} · ${Math.round(performance.now() - t0)} ms` + (bad ? ` · your bot errored on ${bad} ticks, scrub the log` : ''), bad > 0);
    $('slider').max = replay.frames.length - 1;
    $('slider').disabled = $('play').disabled = false;
    show(0);
    play();
  } finally {
    bots.forEach(b => b.close());
    $('run').disabled = false;
  }
}

function show(i) {
  frame = Math.max(0, Math.min(i, replay.frames.length - 1));
  const f = replay.frames[frame];
  $('slider').value = frame;
  mode.draw(ctx, f);
  $('tick').textContent = `tick ${f.tick}/${replay.frames.length - 1}`;
  $('score').replaceChildren(...names.map((n, p) => {
    const el = document.createElement('span');
    el.style.color = mode.colors[p];
    el.textContent = `● ${n}: ${f.bank[p]} banked · ${f.units.filter(u => u.player === p).length} units`;
    return el;
  }));
  const lines = f.log.flatMap((l, p) => l.map(x => `[${names[p]}] ${x}`));
  $('log').textContent = lines.join('\n') || '(nothing logged this tick: console.log() inside tick() shows up here)';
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
  mode.draw(ctx, mode.snapshot(mode.setup({ players: 2, random: rng(seed) })));
}

$('run').onclick = run;
$('play').onclick = () => (timer ? stop() : play());
$('slider').oninput = e => { stop(); show(+e.target.value); };
$('speed').onchange = () => timer && play();
$('seed').oninput = () => { replay = null; $('slider').disabled = $('play').disabled = true; preview(); };
$('reset').onclick = async () => {
  if (!confirm('Replace your code with the starter bot?')) return;
  code.value = await fetchBot('greedy');
  localStorage.removeItem(KEY);
};
$('ai').onclick = async () => {
  const docs = await fetch('../AGENTS.md').then(r => r.text());
  const prompt = `${docs}\n\n---\nThis is my current Fucina bot. Improve it so it wins more matches against the example bots. Reply with the complete code.\n\n\`\`\`js\n${code.value}\n\`\`\``;
  try {
    await navigator.clipboard.writeText(prompt);
    status('AI prompt copied: paste it into Claude, ChatGPT or a local model.');
  } catch {
    status('Clipboard blocked by the browser. Open AGENTS.md and copy it by hand.', true);
  }
};
code.addEventListener('input', () => localStorage.setItem(KEY, code.value));
code.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
  else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); }
  else if (e.key === 'Escape') code.blur();
});
document.addEventListener('keydown', e => {
  if (!replay || e.target.closest('textarea, input, select, button')) return;
  if (e.key === ' ') { e.preventDefault(); timer ? stop() : play(); }
  else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); stop(); show(frame + (e.key === 'ArrowRight' ? 1 : -1)); }
});

preview();
