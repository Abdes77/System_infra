// A tenant database that gives no answer, in a process whose databases share a few connections
// (db-limits.ts, the only user). One that refuses costs nothing; one that says nothing keeps every
// connection that asks it for the whole limit, and the other databases wait for that connection.

/** How long nobody asks a database again that gave no answer; then one asks for all. */
export const SILENCE_REST_MS = 1000;

/** What is known of a database that did not answer the last time it was asked. */
export interface Silence {
  /** How the last question ended. */
  error: Error;
  /** From when on it may be asked again (`performance.now()`). */
  until: number;
}

/** The driver's codes for a server that said nothing, and not for one that refused or hung up. */
const NO_ANSWER_CODES: ReadonlySet<unknown> = new Set(['CONNECT_TIMEOUT', 'CANCEL_UNANSWERED']);

/** Whether the driver gave up on a server that said nothing. */
export function isNoAnswer(error: unknown): boolean {
  const { code, cause } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown } };
  return NO_ANSWER_CODES.has(code) || NO_ANSWER_CODES.has(cause?.code);
}

/** Whether the error is an answer of the server: only those have a severity. */
export const isAnswer = (error: unknown): boolean =>
  typeof (error as { severity?: unknown } | null)?.severity === 'string';

/**
 * The error of the last question once more, for one that is not sent. Each caller gets its own: what
 * is noted about an error (`markInTransaction`) belongs to the transaction it ended.
 */
export function sameAgain({ error }: Silence): Error {
  const { name, message, code } = error as Error & { code?: string };
  return Object.assign(new Error(message), { name, code });
}
