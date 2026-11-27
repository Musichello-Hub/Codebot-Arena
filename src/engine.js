import { rng } from './rng.js';

// Runs one match. Knows nothing about the rules: those live in the mode (see src/modes/).
// A bot is (obs) => { actions, log?, error? } (sync or async); sandboxes build these.
export async function runMatch(mode, bots, { seed = 1, ...config } = {}) {
  const world = mode.setup({ players: bots.length, random: rng(seed), ...config });
  const frames = [{ ...mode.snapshot(world), log: bots.map(() => []) }];
  while (!mode.isOver(world)) {
    const outs = await Promise.all(bots.map((bot, p) => bot(mode.observe(world, p))));
    mode.step(world, outs.map(o => o?.actions ?? {}));
    frames.push({
      ...mode.snapshot(world),
      log: outs.map(o => [...(o?.log ?? []), ...(o?.error ? [`ERROR: ${o.error}`] : [])]),
    });
  }
  const scores = mode.score(world);
  const best = Math.max(...scores);
  const winner = scores.filter(s => s === best).length > 1 ? -1 : scores.indexOf(best);
  return { mode: mode.name, seed, scores, winner, frames };
}
