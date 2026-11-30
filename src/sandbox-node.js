import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { rng } from './rng.js';

const fmt = args => args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');

// shortcut: node:vm is NOT a security boundary. Fine for your own bots locally;
// the online ladder needs QuickJS-wasm or isolated-vm (see DESIGN.md).
export function jsBot(code, { seed = 1, timeoutMs = 100 } = {}) {
  const log = [];
  const ctx = vm.createContext({ console: { log: (...a) => log.push(fmt(a)) } });
  vm.runInContext('Math', ctx).random = rng(seed); // seeded, so replays are reproducible
  vm.runInContext(code, ctx, { timeout: 2000 });
  if (vm.runInContext('typeof tick', ctx) !== 'function') throw new Error('bot must define function tick(obs)');
  return obs => {
    log.length = 0;
    ctx.__obs = obs;
    try {
      // serialize inside the sandbox, under the timeout: the engine only ever sees plain data,
      // never live objects whose getters could run bot code outside the time limit
      const json = vm.runInContext('JSON.stringify(tick(__obs)) ?? "{}"', ctx, { timeout: timeoutMs });
      return { actions: JSON.parse(json), log: [...log] };
    } catch (e) {
      return { actions: {}, log: [...log], error: String(e?.message ?? e) };
    }
  };
}

// Any language: one JSON observation per line on stdin, one JSON command per line on stdout.
// stderr lines become log lines.
export function processBot(cmd, { timeoutMs = 1000 } = {}) {
  const child = spawn(cmd, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const waiting = [];
  const stderr = [];
  createInterface({ input: child.stdout }).on('line', line => waiting.shift()?.(line));
  createInterface({ input: child.stderr }).on('line', line => stderr.push(line));
  child.stdin.on('error', () => {}); // bot died: its pending ticks just time out
  const bot = obs => new Promise(resolve => {
    // a late answer still consumes its own slot (resolve is then a no-op), so ticks never misalign
    const t = setTimeout(() => resolve({ actions: {}, log: stderr.splice(0), error: `timed out after ${timeoutMs}ms` }), timeoutMs);
    waiting.push(line => {
      clearTimeout(t);
      try { resolve({ actions: JSON.parse(line), log: stderr.splice(0) }); }
      catch { resolve({ actions: {}, log: stderr.splice(0), error: `not JSON: ${line.slice(0, 80)}` }); }
    });
    child.stdin.write(JSON.stringify(obs) + '\n');
  });
  bot.close = () => child.kill();
  return bot;
}
