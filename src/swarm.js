// For modes where every unit is its own agent (mode.agents === true): runs one isolated copy of the
// bot per agent, so teammates share nothing except what the rules let them say.
// The mode's observe() returns { [agentId]: view } and step() receives { [agentId]: command }.

export const agentSeed = (seed, id) => seed * 1000 + (id === 'base' ? 0 : Number(id) % 1000);

// makeBot(id) -> bot (sync or async). Brains are created on first sight and closed when the agent is gone.
export function swarm(makeBot) {
  const brains = new Map();
  const player = async views => {
    for (const [id, b] of brains) if (!Object.hasOwn(views, id)) { b.close?.(); brains.delete(id); }
    const ids = Object.keys(views);
    const outs = await Promise.all(ids.map(async id => {
      if (!brains.has(id)) brains.set(id, await makeBot(id));
      return brains.get(id)(views[id]);
    }));
    return {
      actions: Object.fromEntries(ids.map((id, i) => [id, outs[i]?.actions ?? {}])),
      log: ids.flatMap((id, i) => [
        ...(outs[i]?.log ?? []).map(l => `#${id} ${l}`),
        ...(outs[i]?.error ? [`ERROR: #${id} ${outs[i].error}`] : []),
      ]),
    };
  };
  player.close = () => { for (const b of brains.values()) b.close?.(); brains.clear(); };
  return player;
}
