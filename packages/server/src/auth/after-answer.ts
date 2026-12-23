// Work that must not hold an answer (finding T05S14a F3): the code that sets a password is mailed
// only to a known address, so awaiting the mail would let the answer's time tell whether an
// account exists. The work is started, never awaited by the route; a failure is logged through
// `scrubError` (no address, no code). On Vercel the function is kept alive until the work ends
// through the platform's request context (`keepAlive` of `@erp/db`); a long-lived process (the
// local server, the worker, the tests) needs nothing.
import { keepAlive } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';

/** Runs `work` without holding the answer; `what` names it in the log line of a failure. */
export function afterAnswer(what: string, work: () => Promise<void>): void {
  let started: Promise<void>;
  try {
    started = work();
  } catch (error) {
    started = Promise.reject(error);
  }
  const settled = started.catch((error: unknown) => {
    console.error(`[auth] ${what} not sent: ${scrubError(error)}`);
  });
  keepAlive(settled);
}
