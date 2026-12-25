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
const clock = Date.now;
const startTimer = setTimeout;

// From here on only the listed globals are left, for this module too.
closeGlobals();

/** The wall-clock ceiling of a run (LIMIT_CEILINGS.wallMs of `@erp/script-sandbox`). */
const WALL_CEILING_MS = 15_000;
/** How long past its own wall clock a run may keep the next one waiting. */
const GRACE_MS = 1_000;
/** How often a waiting request looks whether the isolate is free. */
const LOOK_AGAIN_MS = 10;
/** A waiting request that has not looked for this long was cancelled: its timers fire no more. */
const SILENT_MS = 200;

// One run at a time per isolate: concurrent runs would share `globalThis` (the replaced `fetch`
// and `console`), so each request waits for the run before it to finish. A run that never
// settles (its request cancelled by the dispatch Worker at the wall clock while it waited on
// something) holds its turn only until its wall clock and the grace have passed; the request
// waiting behind it then goes on with its own timer, so one stuck run cannot block the isolate.
let current = null;

// The requests that wait, in the order they came: a list linked by `next`, of objects without a
// prototype, so nothing a script replaced is asked.
let front = null;
let tickets = 0;

/** Puts `me` in the line behind every request that came before it. */
function join(me) {
  let before = null;
  let after = front;
  while (after !== null && after.ticket < me.ticket) {
    before = after;
    after = after.next;
  }
  me.next = after;
  me.waits = true;
  if (before === null) front = me;
  else before.next = me;
}

/**
 * Whether nobody who came before `me` still waits; `since` is when `me` looked the time before.
 * Whoever was silent for `SILENT_MS` by then is taken out of the line. Judged from that look and
 * not from now, and never on the first look: after one run that kept the isolate busy every request
 * looks silent, until each has had the time to look again. Not exact: between two such runs one
 * request may have looked and one before it not, which then loses its turn to it, not its place.
 */
function isFirst(me, since) {
  while (front !== me && front.lookedAt + SILENT_MS < since) {
    front.waits = false;
    front = front.next;
  }
  return front === me;
}

/** The run's wall clock from its limits, at most the ceiling (the ceiling when missing). */
function wallOf(body) {
  const limits = body !== null && typeof body === 'object' ? body.limits : undefined;
  const wallMs = limits !== null && typeof limits === 'object' ? limits.wallMs : undefined;
  return typeof wallMs === 'number' && wallMs > 0 && wallMs <= WALL_CEILING_MS
    ? wallMs
    : WALL_CEILING_MS;
}

/**
 * Waits until every request that came before had its turn and no run holds the isolate (or the one
 * that does is past its time), then holds it.
 */
async function turn(wallMs) {
  tickets += 1;
  const me = { __proto__: null, ticket: tickets, lookedAt: 0, waits: false, next: null };
  for (;;) {
    const now = clock();
    const since = me.lookedAt;
    me.lookedAt = now;
    // The first time, or taken for cancelled and here after all: back to its own place.
    if (!me.waits) join(me);
    const first = isFirst(me, since);
    const held = current;
    if (first && (held === null || held.until <= now)) {
      front = me.next;
      // Checked and taken in the same step: no other request can slip in between.
      const until = now + wallMs + GRACE_MS;
      const slot = { __proto__: null, until, end: undefined };
      current = slot;
      // A run that is past its time and never settled ends here: what it left behind meets its own
      // closed state, never this run's.
      if (held !== null && held.end !== undefined) held.end();
      return slot;
    }
    // Looks again with a timer of its own request. A promise of the run before it would tie this
    // request to that one: when the runtime ends a hung request, whoever waits on it fails too.
    await own(new NativePromise((resolve) => startTimer(resolve, LOOK_AGAIN_MS)));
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
    }
    return respond(answer, 200);
  },
};
