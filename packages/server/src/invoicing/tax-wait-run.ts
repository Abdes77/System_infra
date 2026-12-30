// One run over the due waits of a tenant (docs/design/part-15.md R5, Q15.134): the order, the
// limits and what is passed over. It knows nothing of posting: `attempt` is given one wait and
// says what became of it.
// - One wait at a time, the oldest due first, each read afresh. "Due" is judged by the time the run
//   began, so a wait postponed or renewed meanwhile is not due in this run.
// - Every wait is tried at most once in a run, whatever the attempt answers; that alone ends it.
// - The run writes nothing, logs nothing and holds no transaction and no lock while an attempt
//   runs. Two runs at once may try the same wait: `lockWait` in the attempt decides whose it is.
//
// What the attempt owes, because the run cannot know it:
// - It moves a wait out of the front itself. A wait it only answers `left` for, or throws for, is
//   the oldest due one again in the next run; a hundred of those would keep every later wait from
//   its turn. `left` is for what passes by itself; a wait whose attempts keep throwing must be
//   postponed by the attempt.
// - `settled` and `unavailable` say that the wait was written. A stopped run asks to run again a
//   second later on the strength of them, so a false one repeats without end.
import { TenantBusyError, type TenantDb, TenantNotFoundError } from '@erp/db';
import type { JobResult } from '@erp/jobs';
import { nextDueWait, type TaxWait } from './tax-waits.ts';

/** The most attempts of one run. */
const RUN_LIMIT = 100;
/** No attempt starts this long after the run began. */
const RUN_BUDGET_MS = 15_000;
/** The pause before a run that left due waits behind is started again. */
const AGAIN_SECONDS = 1;

/** What an attempt did with its wait. */
export type WaitOutcome =
  /** It ended the wait, or postponed it for a reason of its own. */
  | { kind: 'settled' }
  /**
   * It postponed the wait because the provider does not answer: no other wait of its legal
   * entity, or of `legalEntityIds` (those with the same account), is tried in this run.
   */
  | { kind: 'unavailable'; legalEntityIds: readonly string[] }
  /** It wrote nothing: the wait stays due for a later run. */
  | { kind: 'left' };

export interface DueWaitsRun {
  attempt(wait: TaxWait): Promise<WaitOutcome>;
  clock(): Date;
  signal: AbortSignal;
  limit?: number;
  budgetMs?: number;
}

/**
 * Tries the due waits of the tenant of `db`, until none is left, `signal` aborts, `limit` attempts
 * were made or `budgetMs` passed; a started attempt is never cut off. Asks to run again only when
 * the limit or the budget stopped it before a due wait and some attempt moved one out of the way.
 *
 * An attempt that throws does not stop the others: the first error is thrown when the run ends.
 * Thrown at once: a busy or deleted tenant, any error after `signal` aborted, and an error of
 * reading the next wait.
 */
export async function runDueWaits(
  db: TenantDb,
  { attempt, clock, signal, limit = RUN_LIMIT, budgetMs = RUN_BUDGET_MS }: DueWaitsRun,
): Promise<JobResult> {
  const began = clock();
  const tried = new Set<string>();
  const skip = new Set<string>();
  let moved = false;
  let again = false;
  let failure: { error: unknown } | null = null;

  while (!signal.aborted) {
    const wait = await nextDueWait(db, { now: began, skip, skipWaits: tried });
    if (!wait || signal.aborted) break;
    if (tried.size >= limit || clock().getTime() - began.getTime() >= budgetMs) {
      again = moved;
      break;
    }
    tried.add(wait.id);
    try {
      const outcome = await attempt(wait);
      if (outcome.kind === 'left') continue;
      moved = true;
      if (outcome.kind === 'unavailable') {
        for (const id of [wait.legalEntityId, ...outcome.legalEntityIds]) skip.add(id);
      }
    } catch (error) {
      if (
        signal.aborted ||
        error instanceof TenantBusyError ||
        error instanceof TenantNotFoundError
      ) {
        throw error;
      }
      failure ??= { error };
    }
  }

  if (failure) throw failure.error;
  return again ? { again: { afterSeconds: AGAIN_SECONDS } } : undefined;
}
