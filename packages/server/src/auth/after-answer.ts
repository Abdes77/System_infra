// Work that must not show in an answer (finding T05S14a F3): the code that sets a password is
// mailed only to a known address, so whatever is done for that mail before the answer has left
// would let the answer's time tell whether an account exists, also the part before its first
// `await` (rendering the mail; slow in a new process). So the work begins only after the answer
// has been sent; a failure is logged through `scrubError` (no address, no code).
//
// When the answer has been sent, by host:
//  - Node's HTTP server, long-lived or behind Vercel's launcher: `bindAnswer` ties the request to
//    its `ServerResponse`, whose `finish` (handed to the system whole) or `close` (the client went
//    away) starts the work.
//  - no HTTP server (tests that call the app's `fetch`): the turn of the event loop after the
//    sign-in handler gave its answer.
// So that the work is not lost: on Vercel the function is kept alive until it ends through the
// platform's request context (`waitUntil`, the same lookup `@vercel/functions` makes), handed over
// while the request is still open; a client API that stops waits for it (`afterAnswerDone`,
// given to `shutdown` of ../shutdown.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ServerResponse } from 'node:http';
import { scrubError } from '../adapters/scrub.ts';

type RequestContext = { get?: () => { waitUntil?: (promise: Promise<unknown>) => void } };

const VERCEL_CONTEXT = Symbol.for('@vercel/request-context');

/** What is read of the host's response. */
type Outgoing = Pick<ServerResponse, 'once' | 'writableFinished' | 'destroyed'>;

const outgoings = new WeakMap<Request, Outgoing>();
/** Resolves when the answer of the request being handled has been sent. */
const answerSent = new AsyncLocalStorage<Promise<void>>();
/** The work that waits for its answer or runs. */
const pending = new Set<Promise<void>>();

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Ties a request to the response of the Node server it came from (`env` as the app gets it). */
export function bindAnswer(request: Request, env: unknown): void {
  const outgoing = (env as { outgoing?: Outgoing } | undefined)?.outgoing;
  if (typeof outgoing?.once === 'function') outgoings.set(request, outgoing);
}

function sentBy(outgoing: Outgoing): Promise<void> {
  if (outgoing.writableFinished || outgoing.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    outgoing.once('finish', () => resolve());
    outgoing.once('close', () => resolve());
  });
}

/** Runs the handler of `request`; the work it gives `afterAnswer` waits until its answer is sent. */
export function answering(request: Request, handle: () => Promise<Response>): Promise<Response> {
  const outgoing = outgoings.get(request);
  if (outgoing) return answerSent.run(sentBy(outgoing), handle);
  let answered = () => {};
  const sent = new Promise<void>((resolve) => {
    answered = resolve;
  }).then(nextTurn);
  return answerSent.run(sent, handle).finally(answered);
}

/** Runs `work` once the answer has been sent; `what` names it in the log line of a failure. */
export function afterAnswer(what: string, work: () => Promise<void>): void {
  const done = (answerSent.getStore() ?? nextTurn()).then(work).catch((error: unknown) => {
    console.error(`[auth] ${what} not sent: ${scrubError(error)}`);
  });
  pending.add(done);
  void done.then(() => pending.delete(done));
  const context = (globalThis as Record<symbol, RequestContext | undefined>)[VERCEL_CONTEXT];
  context?.get?.()?.waitUntil?.(done);
}

/** Resolves once no work given to `afterAnswer` waits or runs any more. */
export async function afterAnswerDone(): Promise<void> {
  while (pending.size > 0) await Promise.all(pending);
}
