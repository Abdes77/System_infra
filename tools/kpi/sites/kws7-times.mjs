// The people of KWS7 (./kws7.mjs), a process of its own: `node tools/kpi/sites/kws7-times.mjs <json>`
// with `{ port, inbox }`. What it is asked:
//
//   { calls: { list, home } }     what it sends from now on: one request, and the parts of a page
//                                 (./kws7-home.mjs)
//   { turns, start }              both at an even rate through all turns, `start` the time of the
//                                 first in ms since 1970; answers `[{ turn, what, ms, ok }]`
//
// A call is sent when it is due and not when an earlier one was answered, and its time runs from the
// moment it was due. The page counts as one: until the last answer of its last part. What is due
// before a turn counts is sent all the same and not told.
import { setTimeout as wait } from 'node:timers/promises';
import { keepAliveAgent } from '../../rehearse/lib.mjs';
import { signIn } from './kws7-people.mjs';
import { PER_SECOND } from './load-plan.mjs';
import { answering } from './load-processes.mjs';

const { port, inbox } = JSON.parse(process.argv[2] ?? '{}');
const agent = keepAliveAgent(Number.POSITIVE_INFINITY, 30_000);
const send = await signIn({ port, inbox, agent });

let calls = null;
const good = async (request) => (await send(request)).status === 200;
const SENT = {
  list: () => good(calls.list),
  async home() {
    let ok = true;
    for (const part of calls.home) ok = (await Promise.all(part.map(good))).every(Boolean) && ok;
    return ok;
  },
};

/** What is due in the turns, by its time in seconds; the two never at the same moment. */
const dueIn = (turns) =>
  turns
    .flatMap(({ from, to, counts }, turn) =>
      Object.entries(PER_SECOND).flatMap(([what, rate], i) =>
        Array.from({ length: Math.floor((to - from) * rate) }, (_, n) => {
          const at = from + (n + (i + 1) / 3) / rate;
          return { turn, what, at, counts: at >= counts };
        }),
      ),
    )
    .sort((a, b) => a.at - b.at);

answering(async ({ calls: next, turns, start }) => {
  if (next) {
    calls = next;
    return null;
  }
  const samples = [];
  const open = [];
  // The clock that never jumps, set by the one all processes share.
  const zero = performance.now() + start - Date.now();
  for (const { turn, what, at, counts } of dueIn(turns)) {
    const due = zero + at * 1000;
    for (let left = due - performance.now(); left > 0; left = due - performance.now()) {
      await wait(left);
    }
    const sent = SENT[what]().catch(() => false);
    open.push(
      sent.then((ok) => {
        if (counts) samples.push({ turn, what, ms: performance.now() - due, ok });
      }),
    );
  }
  await Promise.all(open);
  return samples;
});
