// The Cloudflare Workers entry (design part 19, 2.6 and 4.1): reads the JSON run request, calls
// `runText` of `core.mjs` and answers the result as JSON. Imports nothing else and reads no
// environment.
import { closeGlobals, failureText, own, runText, textOfRequest } from './core.mjs';

// Taken at module load, before any script runs: a script that patches `JSON`, `Response`, the
// clock or the timers in the isolate cannot rewrite the answer of its run or of a later one (its
// logs, calls, status), nor stop a later run from getting its turn.
const parse = JSON.parse;
const NativeResponse = Response;
const NativePromise = Promise;
const defineProperty = Object.defineProperty;
const race = Promise.race.bind(Promise);
const clock = Date.now;
const startTimer = setTimeout;
const stopTimer = clearTimeout;

// From here on only the listed globals are left, for this module too.
closeGlobals();

/** The wall-clock ceiling of a run (LIMIT_CEILINGS.wallMs of `@erp/script-sandbox`). */
const WALL_CEILING_MS = 15_000;
/** How long past its own wall clock a run may keep the next one waiting. */
const GRACE_MS = 1_000;

// One run at a time per isolate: concurrent runs would share `globalThis` (the replaced `fetch`
// and `console`), so each request waits for the run before it to finish. A run that never
// settles (its request cancelled by the dispatch Worker at the wall clock while it waited on
// something) holds its turn only until its wall clock and the grace have passed; the request
// waiting behind it then goes on with its own timer, so one stuck run cannot block the isolate.
let current = null;

/** The run's wall clock from its limits, at most the ceiling (the ceiling when missing). */
function wallOf(body) {
  const limits = body !== null && typeof body === 'object' ? body.limits : undefined;
  const wallMs = limits !== null && typeof limits === 'object' ? limits.wallMs : undefined;
  return typeof wallMs === 'number' && wallMs > 0 && wallMs <= WALL_CEILING_MS
    ? wallMs
    : WALL_CEILING_MS;
}

/** Waits until no run holds the isolate (or the one that does is past its time), then holds it. */
async function turn(wallMs) {
  for (;;) {
    const now = clock();
    const held = current;
    if (held === null || held.until <= now) {
      // Checked and taken in the same step: no other request can slip in between.
      let release;
      const done = new NativePromise((resolve) => {
        release = resolve;
      });
      const until = now + wallMs + GRACE_MS;
      const slot = { __proto__: null, until, done, release, end: undefined };
      current = slot;
      // A run that is past its time and never settled ends here: what it left behind meets its own
      // closed state, never this run's.
      if (held !== null && held.end !== undefined) held.end();
      return slot;
    }
    let timer;
    const due = new NativePromise((resolve) => {
      timer = startTimer(resolve, held.until - now);
    });
    await own(race([own(held.done), due]));
    stopTimer(timer);
  }
}

/**
 * The response of a finished answer. Nothing here is looked up on a prototype a script could have
 * changed: the options have none, and the response says itself that it has no `then`, which the
 * promise of `fetch` would otherwise ask `Object.prototype` for.
 */
function respond(text, status) {
  const headers = { __proto__: null, 'content-type': 'application/json' };
  const response = new NativeResponse(text, { __proto__: null, status, headers });
  return defineProperty(response, 'then', { __proto__: null, value: undefined });
}

export default {
  async fetch(request) {
    let body;
    try {
      body = parse(await textOfRequest(request));
    } catch {
      return respond('{"status":"error","errorCode":"bad_request"}', 400);
    }
    const slot = await own(turn(wallOf(body)));
    let answer = failureText('crashed', 'the run ended without an answer');
    try {
      const deliver = (text) => {
        answer = text;
      };
      const started = (end) => {
        slot.end = end;
      };
      await own(runText(body, deliver, { __proto__: null, started }));
    } finally {
      if (current === slot) current = null;
      slot.release();
    }
    return respond(answer, 200);
  },
};
