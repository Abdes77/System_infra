// Writing once when an answer may be lost (TUI17), for the inbox and the meetings. The server
// answers a known `commandId` with the first attempt whatever the new input says, so an id belongs
// to one unchanged input: it is kept only to repeat that input after no answer, and any answered
// refusal and any change of the input makes a new one.
import type { BlockDataError } from '@erp/blocks';
import { newId } from '@erp/db/id';
import { hashKey } from '@tanstack/react-query';
import { errorCodeOf, type RuntimeDataError, toDataError } from '../errors.ts';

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
    /** The first issue's code, else the reason, else the error's code. */
    refusal: string;
    noAnswer: boolean;
  };

export function toRefusal(error: unknown): Refusal {
  const failure = toDataError(error);
  return Object.assign(failure, {
    refusal: failure.issues?.[0]?.code ?? failure.reason ?? failure.code,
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
