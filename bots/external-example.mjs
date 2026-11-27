// "Any language" bot example: one JSON observation per line in, one JSON command per line out.
// Run it: node cli.mjs "cmd:node bots/external-example.mjs" bots/random.js
// The same loop in Python:
//   for line in sys.stdin:
//       obs = json.loads(line)
//       print(json.dumps({"units": {}, "spawn": False}), flush=True)
import { createInterface } from 'node:readline';

for await (const line of createInterface({ input: process.stdin })) {
  const obs = JSON.parse(line);
  const units = {};
  for (const u of obs.units) if (u.player === obs.me) units[u.id] = { move: 'NSEW'[(u.id + obs.tick) % 4] };
  console.error(`tick ${obs.tick}: ${Object.keys(units).length} units`); // stderr = log
  console.log(JSON.stringify({ units, spawn: obs.tick === 0 }));
}
