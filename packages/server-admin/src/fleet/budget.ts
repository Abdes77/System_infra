// What a part of the fleet tick, and whatever works inside one, stops by and reports with. A file of
// its own that imports nothing: `tick.ts` imports every part, so a part that has constants of its own
// to set up at import takes these from here. `tick.ts` exports them too.

/** No unit of work begins with less of the budget left. */
export const FLEET_STOP_MARGIN_MS = 2_000;
/** The report of a part that left due work for want of time. */
export const STOPPED_FOR_BUDGET = 'budget';

const CODE = /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/;

/** A code for an error: its `code` or its `name` when they look like one, else `error`. */
export function fleetErrorCode(error: unknown): string {
  try {
    const e = error as { code?: unknown; name?: unknown } | null | undefined;
    if (typeof e?.code === 'string' && CODE.test(e.code)) return e.code;
    if (typeof e?.name === 'string' && CODE.test(e.name)) return e.name;
  } catch {
    // An error whose fields throw gets the plain code.
  }
  return 'error';
}

/** A tenant's database that gave no answer after this long does not answer. */
const ANSWER_MS = 5_000;

/** The code of what `answerOf` waited for in vain. */
export const NO_ANSWER = 'no_answer';
/** Something, most of all the database of a tenant, did not answer in time. */
export class NoAnswer extends Error {
  readonly code = NO_ANSWER;
}

/** What `read` answers, or `NoAnswer`: a database that hangs must not hold up the whole tick. */
export async function answerOf<T>(read: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer('no answer')), ANSWER_MS);
  });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}
