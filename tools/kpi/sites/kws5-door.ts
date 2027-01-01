// The website server of KWS5's trial with the door (./kws5.mjs): `apps/site` as it is started, on
// `PORT`, and strangers whom the door counts in the same process, as an endpoint does that takes a
// form. `node --import tsx tools/kpi/sites/kws5-door.ts`. What it is asked:
//
//   { keys: true }      counts one stranger for each of the platform's connections, and answers the
//                       keys under which the table has them, so that somebody can hold these rows
//   { hold: <ms> }      counts the same ones again and again for so long, one after the other for
//                       each connection; answers how each ended and after how many ms
import { start } from '../../../apps/site/server/index.ts';
import { countDoor } from '../../../packages/server/src/sites/door/index.ts';
import { counterKey, mac } from '../../../packages/server/src/sites/door/keys.ts';
import { answering } from './load-processes.mjs';

/** As many as the platform has connections (`setDbLimits` of apps/site/server/index.ts). */
const STRANGERS = ['kws5-door-1', 'kws5-door-2'];
const RULE = { window: 3600, max: 1_000_000 };

async function countOne(key: string): Promise<{ how: string; ms: number }> {
  const from = performance.now();
  const how = await countDoor(key, RULE).then(
    () => 'counted',
    (error: Error) => error.name,
  );
  return { how, ms: Math.round(performance.now() - from) };
}

await start(Number(process.env.PORT));

answering(async ({ keys, hold }: { keys?: true; hold?: number }) => {
  if (keys) {
    for (const key of STRANGERS) {
      const { how } = await countOne(key);
      if (how !== 'counted') throw new Error(`the door did not count: ${how}`);
    }
    return STRANGERS.map((key) => mac(counterKey(process.env), [key]).toString('hex'));
  }
  const until = performance.now() + (hold ?? 0);
  const ends = await Promise.all(
    STRANGERS.map(async (key) => {
      const own = [];
      while (performance.now() < until) own.push(await countOne(key));
      return own;
    }),
  );
  return ends.flat();
});
