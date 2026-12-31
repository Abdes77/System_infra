// Work that must not show in an answer (finding T05S14a F3): the code that sets a password is
// mailed only to a known address, so whatever is done for that mail before the answer has left
// would let the answer's time tell whether an account exists, also the part before its first
// `await` (rendering the mail; slow in a new process). So the work begins only after the answer
// has been sent; a failure is logged through `scrubError` (no address, no code).
//
// When the answer has been sent, by host:
//  - Node's HTTP server, long-lived or behind Vercel's launcher: `bindAnswer` ties the request to
//    its `ServerResponse`. The work starts after its `finish` (handed to the system whole), and
//    when Node ends the connection with that answer only once the connection is closed: a client
//    that waits for its end would otherwise time the first part of the work. It also starts when
//    the client went away; an answer queued behind another one (pipelining) then says neither
//    `finish` nor `close`, so the connection itself is watched.
//  - a response without a connection (a stand-in of a launcher), and the fault below: nothing is
//    sure to say that the answer has left, and a mail that never goes out is worse than a time
//    that tells something. The work starts at the latest `ANSWER_WAIT_MS` after the handler gave
//    its answer, and says so.
//  - work given away with no response known, although this process has answers to send: a fault
//    (the request was not bound, or the async context was lost). It never starts early: it waits
//    for every answer that has not begun, its own among them, and the fault is logged.
//  - no HTTP server (tests that call the app's `fetch`): the turn of the event loop after the
//    sign-in handler gave its answer.
// So that the work is not lost: on Vercel the function is kept alive until it ends through the
// platform's request context (`keepAlive` of `@erp/db`, which holds the lookup), handed over
// while the request is still open; a client API that stops waits for it (`afterAnswerDone`,
// given to `shutdown` of ../shutdown.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';
import type { ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { keepAlive } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';

/** What is read of the host's response (`req` is missing on a stand-in of a test). */
type Outgoing = Pick<ServerResponse, 'once' | 'writableFinished' | 'destroyed'> & {
  req?: { socket: Socket };
};

/** How long work waits for an answer whose end no connection tells, once the handler gave it. */
export const ANSWER_WAIT_MS = 5_000;

/** How the request being handled is answered. */
interface Answer {
  /** Resolves when the answer has been sent. */
  sent: Promise<void>;
  /** Whether `sent` follows the response of a Node server. */
  bound: boolean;
  /** Whether a connection is watched, whose end comes for certain. */
  watched: boolean;
  /** Resolves when the handler has given its answer, or failed. */
  given: Promise<void>;
}

const outgoings = new WeakMap<Request, Outgoing>();
const answers = new AsyncLocalStorage<Answer>();
/** Every answer of this process's Node servers that has not been sent, bound or not. */
const unsent = new Map<ServerResponse, Promise<void>>();
/** The work that waits for its answer or runs. */
const pending = new Set<Promise<void>>();

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Ties a request to the response of the Node server it came from (`env` as the app gets it). */
export function bindAnswer(request: Request, env: unknown): void {
  const outgoing = (env as { outgoing?: Outgoing } | undefined)?.outgoing;
  if (typeof outgoing?.once === 'function') outgoings.set(request, outgoing);
}

/** Per connection what to do once it is closed: one listener, however many answers wait on it. */
const closings = new WeakMap<Socket, Set<() => void>>();

/** Calls `then` when the connection closes; the returned function takes it back. */
function onClosed(socket: Socket, then: () => void): () => void {
  let waiting = closings.get(socket);
  if (!waiting) {
    waiting = new Set();
    closings.set(socket, waiting);
    socket.once('close', () => {
      for (const call of closings.get(socket) ?? []) call();
    });
  }
  const own = waiting;
  own.add(then);
  return () => own.delete(then);
}

/** Resolves in the turn after the answer has been sent, or can no longer be. */
function sentBy(outgoing: Outgoing): Promise<void> {
  // Read now: Node takes the connection from a response that has finished.
  const socket = outgoing.req?.socket;
  return new Promise<void>((resolve) => {
    let forget = () => {};
    const sent = () => {
      forget();
      resolve();
    };
    const over = () => {
      const ending = socket && !socket.closed && (socket.writableEnded || socket.destroyed);
      if (!ending) sent();
    };
    // Node's own `finish` listener, which begins to end the connection, is added after the
    // channel's message and so runs after this one: looked at once every listener has run.
    const later = () => process.nextTick(over);
    if (socket) forget = onClosed(socket, sent);
    outgoing.once('finish', later);
    outgoing.once('close', later);
    if (outgoing.writableFinished || outgoing.destroyed || socket?.closed) over();
  }).then(nextTurn);
}

// Node tells of every request its HTTP servers take, whoever handles it.
subscribe('http.server.request.start', (message) => {
  const { response } = message as { response: ServerResponse };
  const sent = sentBy(response);
  unsent.set(response, sent);
  void sent.then(() => unsent.delete(response));
});

/** Runs the handler of `request`; the work it gives `afterAnswer` waits until its answer is sent. */
export function answering(request: Request, handle: () => Promise<Response>): Promise<Response> {
  const outgoing = outgoings.get(request);
  let answered = () => {};
  const given = new Promise<void>((resolve) => {
    answered = resolve;
  });
  const answer: Answer = outgoing
    ? {
        sent: unsent.get(outgoing as ServerResponse) ?? sentBy(outgoing),
        bound: true,
        watched: Boolean(outgoing.req?.socket),
        given,
      }
    : { sent: given.then(nextTurn), bound: false, watched: false, given };
  return answers.run(answer, handle).finally(answered);
}

/** `begin`, or `ANSWER_WAIT_MS` after `given` when that comes first; it then says so. */
function atMost(begin: Promise<unknown>, given: Promise<void>, failure: string): Promise<void> {
  return new Promise<void>((resolve) => {
    let begun = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void begin.then(() => {
      begun = true;
      clearTimeout(timer);
      resolve();
    });
    void given.then(() => {
      if (begun) return;
      timer = setTimeout(() => {
        console.error(
          `[auth] work given away (its failure: "${failure}") begins although nothing said within ${ANSWER_WAIT_MS} ms that its answer was sent`,
        );
        resolve();
      }, ANSWER_WAIT_MS);
    });
  });
}

/** When work given away now may begin. */
function mayBegin(failure: string, answer: Answer | undefined): Promise<unknown> {
  if (answer?.bound) return answer.sent;
  const known = answer?.sent ?? nextTurn();
  // The answer of the request being handled has not begun, so it is one of these if it has a
  // response at all; an answer that has begun (a long stream) belongs to another request.
  const open = [...unsent].filter(([response]) => !response.headersSent).map(([, sent]) => sent);
  if (open.length === 0) return known;
  console.error(
    `[auth] work given away (its failure: "${failure}") is not tied to its answer; it waits for all ${open.length} open ones`,
  );
  return Promise.all([known, ...open]);
}

/** Runs `work` once the answer has been sent; `failure` is what its log line says. */
export function afterAnswer(failure: string, work: () => Promise<void>): void {
  const answer = answers.getStore();
  const begin = mayBegin(failure, answer);
  // The end of a watched connection comes for certain; anything else is waited for a while only.
  const done = (
    answer?.watched ? begin : atMost(begin, answer?.given ?? Promise.resolve(), failure)
  )
    .then(work)
    .catch((error: unknown) => {
      console.error(`[auth] ${failure}: ${scrubError(error)}`);
    });
  pending.add(done);
  void done.then(() => pending.delete(done));
  keepAlive(done);
}

/** Work that has begun and goes on after the answer: kept like the work of `afterAnswer`. Never fails. */
export function keptWork(work: Promise<void>): void {
  pending.add(work);
  void work.finally(() => pending.delete(work));
  keepAlive(work);
}

/** Resolves once no work given to `afterAnswer` or `keptWork` waits or runs any more. */
export async function afterAnswerDone(): Promise<void> {
  while (pending.size > 0) await Promise.all(pending);
}
