// Runs one bot. The page can terminate() this worker any time, so a hung bot never freezes the arena.
import { rng } from '../src/rng.js';

let tick, log = [];
console.log = (...a) => log.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));

onmessage = ({ data }) => {
  log = [];
  try {
    if ('code' in data) {
      Math.random = rng(data.seed); // seeded, so replays are reproducible
      tick = new Function(`${data.code}\n;return typeof tick === 'function' ? tick : undefined;`)();
      if (!tick) throw new Error('define a function called tick(obs)');
      postMessage({ log });
    } else {
      postMessage({ actions: tick(data.obs), log });
    }
  } catch (e) {
    postMessage({ actions: {}, log, error: String(e?.message ?? e) });
  }
};
