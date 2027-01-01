// Writing once when an answer may be lost (TUI17), for the inbox and the meetings. The server
// answers a known `commandId` with the first attempt whatever the new input says, so an id belongs
// to one unchanged input: it is kept only to repeat that input after no answer, and any answered
// refusal and any change of the input makes a new one.
import type { BlockDataError } from '@erp/blocks';
import { newId } from '@erp/db/id';
import { hashKey, type QueryClient } from '@tanstack/react-query';
import { tenureOf } from '../cache.ts';
import { errorCodeOf, type RuntimeDataError, toDataError } from '../errors.ts';
import { MAX_WRITE_RETRIES } from '../RuntimeDataProvider.tsx';

/** The refusals that name their cause: after one of these the server did nothing. */
const REFUSALS: ReadonlySet<string | undefined> = new Set([
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNAUTHENTICATED',
  'SIGNIN_REQUIRED',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'NETWORK_NOT_ALLOWED',
  'REFRESH_REQUIRED',
]);

/**
 * True when nobody knows whether the call took effect: every failure but a refusal that names its
 * cause, so also a 5xx, `TENANT_BUSY`, an unknown code, and no HTTP answer at all.
 */
export const noAnswer = (error: unknown): boolean => !REFUSALS.has(errorCodeOf(error));

/** `InboxRefusal` and `MeetingRefusal` of `@erp/blocks`. */
export type Refusal = RuntimeDataError &
  BlockDataError & {
    /** The code of the first issue of a `VALIDATION`, else the reason, else the error's code. */
    refusal: string;
    noAnswer: boolean;
  };

export function toRefusal(error: unknown): Refusal {
  const failure = toDataError(error);
  // The issue of a `QUERY_LIMIT` says which index is missing; its texts go by the error's code.
  const issue = failure.code === 'QUERY_LIMIT' ? undefined : failure.issues?.[0];
  return Object.assign(failure, {
    refusal: issue?.code ?? failure.reason ?? failure.code,
    noAnswer: noAnswer(failure),
  });
}

/** Makes one call whose failure is a `Refusal`. */
export async function asked<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw toRefusal(error);
  }
}

/** One input with the id it is sent under. */
export interface Attempt<I> {
  readonly commandId: string;
  readonly input: I;
}

/**
 * The attempt to send `input` with: `unanswered`, the one that got no answer, when its input is
 * the same (whatever the order of its members), else a new one. The caller forgets an attempt as
 * soon as it is answered.
 */
export function attemptFor<I>(unanswered: Attempt<I> | undefined, input: I): Attempt<I> {
  return unanswered && hashKey([unanswered.input]) === hashKey([input])
    ? unanswered
    : { commandId: newId(), input };
}

/**
 * Makes a call that may be made twice, and again after no answer, as often as the other writes of
 * the runtime. `onNoAnswer` is told each time; when it answers false no further call is made, as it
 * must once somebody else is signed in: the call would go out in their name.
 */
export async function repeated<T>(call: () => Promise<T>, onNoAnswer: () => boolean): Promise<T> {
  for (let failed = 0; ; failed += 1) {
    try {
      return await asked(call);
    } catch (error) {
      if (!(error as Refusal).noAnswer || !onNoAnswer() || failed >= MAX_WRITE_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** failed));
      if (!onNoAnswer()) throw error;
    }
  }
}

const running = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();

/**
 * Runs `run`, or gives the promise of the run under `name` that has not ended: a double press. The
 * press of the user the client had before is none of this one's.
 */
export function once<T>(client: QueryClient, press: string, run: () => Promise<T>): Promise<T> {
  const name = `${tenureOf(client)} ${press}`;
  const mine = running.get(client) ?? new Map<string, Promise<unknown>>();
  running.set(client, mine);
  const same = mine.get(name) as Promise<T> | undefined;
  if (same) return same;
  const started = run().finally(() => mine.delete(name));
  mine.set(name, started);
  return started;
}
