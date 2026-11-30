// Runs one bot. The page can terminate() this worker any time, so a hung bot never freezes the arena.
import { rng } from '../src/rng.js';

let tick, log = [];
console.log = (...a) => log.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

// Bots get no network and no way to turn strings into code. A challenge link runs a stranger's bot, so
// before its first line runs this worker drops every API that reaches the outside. Best effort, not a
// security sandbox (that is QuickJS-wasm on the online ladder): run links from people you trust a bit.
const BLOCKED = [
  'fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'WebTransport', 'importScripts',
  'Worker', 'SharedWorker', 'BroadcastChannel', 'indexedDB', 'caches', 'eval', 'Function', 'setTimeout', 'setInterval',
];
function lockdown() {
  const drop = (obj, k) => { for (let o = obj; o; o = Object.getPrototypeOf(o)) if (Object.hasOwn(o, k)) delete o[k]; };
  for (const k of BLOCKED) drop(self, k);
  drop(navigator, 'serviceWorker');
  for (const f of [function () {}, async function () {}, function* () {}, async function* () {}]) {
    Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: undefined }); // (() => {}).constructor('code')
  }
}

onmessage = ({ data }) => {
  log = [];
  try {
    if ('code' in data) {
      // import() is syntax, not an API we can delete: refuse the word (bots have no use for it)
      if (/\bimport\b/.test(data.code)) throw new Error('bots cannot use import: no network, no files');
      Math.random = rng(data.seed); // seeded, so replays are reproducible
      const load = new Function(`${data.code}\n;return typeof tick === 'function' ? tick : undefined;`);
      lockdown(); // compiled but not run yet: the bot's top level already sees the locked worker
      tick = load();
      if (!tick) throw new Error('define a function called tick(obs)');
      postMessage({ log });
    } else {
      postMessage({ actions: tick(data.obs), log });
    }
  } catch (e) {
    postMessage({ actions: {}, log, error: String(e?.message ?? e) });
  }
};
