// KAS6: how long the product itself works on one `send` (docs/design/part-46.md Q46.37). 300 turns, one
// after the other, five to a conversation, each with three reads and an answer. A request goes in as a
// browser sends it, through sign-in, rate limit and features; the provider answers at `fetch`
// (`provider.ts`). OUR SHARE is the whole time of the request less the time between each request to the
// provider and its answer. What the AI SDK does before and after that is ours.
import { DATABASE } from './database.mjs';
import { childOn, inOwnRun, makeTurnsBase, p95, quantile, up } from './turns.mjs';

export const CALLS = 300;
export const READS = 3;
export const MAX_MS = 400;
export const TARGET = `our own share of a send at most ${MAX_MS} ms at p95: ${CALLS} calls, ${READS} reads each`;
/** Turns before the first that counts: a process that has just started loads and compiles. */
const WARM = 5;

export function readingOf({ sends, seconds = 0 }, calls = CALLS) {
  const none = (why) => ({ value: null, pass: false, detail: `no reading: ${why}` });
  if (sends.length < calls) return none(`${sends.length} sends, fewer than ${calls}`);
  // A step for each read and one for the answer: a turn that read less is another turn.
  const odd = sends.filter(({ steps }) => steps !== READS + 1).length;
  if (odd > 0) return none(`${odd} sends without their ${READS} reads`);
  const own = sends.map(({ ms, model }) => ms - model);
  if (own.some((ms) => !(ms > 0))) return none('a send without a time');
  const value = up(p95(own));
  const model = quantile(
    sends.map((each) => each.model),
    0.5,
  );
  return {
    value,
    pass: value <= MAX_MS,
    detail:
      `our share p95 ${value} ms, median ${up(quantile(own, 0.5))} ms over ${sends.length} sends ` +
      `with ${READS} reads (stand-in median ${up(model)} ms, left out) in ${seconds} s`,
  };
}

/** `n` sends of the user whose switch is on, after a few that do not count. */
export async function sendsIn(child, { who = 'on', n, reads = READS, warm = WARM }) {
  if (warm > 0) await child.ask({ do: 'sends', who, n: warm, reads });
  return (await child.ask({ do: 'sends', who, n, reads })).sends;
}
/** What `work` gets of a process of its own on the database `name`. */
export async function inChild(name, base, work) {
  const child = childOn(name, base);
  try {
    return await work(child);
  } finally {
    await child.stop();
  }
}
export const sendsOf = (name, base, what) => inChild(name, base, (child) => sendsIn(child, what));

/** `pnpm kpi:assistant --only KAS6`. */
export const measureKas6 = ({ turns = CALLS } = {}) =>
  inOwnRun('KAS6', [DATABASE], async ({ folder, log, seconds }) => {
    const base = await makeTurnsBase(DATABASE, folder);
    log(`the workspace is ready; ${turns} sends`);
    const sends = await sendsOf(DATABASE, base, { n: turns });
    return readingOf({ sends, seconds: seconds() }, turns);
  });
