// The advisory locks of the tests, each held until the transaction ends. Every transaction takes them
// in one order: the subject, then the test's row, then the starts of the AI, then the rows of the list.
import type { SqlRunner } from '@erp/db';
import { ExperimentError } from './errors.ts';

/** What a test is about. */
interface Subject {
  kind: string;
  subject: string;
}

/**
 * Whoever changes what is in use for a subject holds this first, before the row of the test: a start,
 * a stop, an apply, an undo. `tenantId`: for a subject of that tenant, in its own database.
 */
export async function lockSubject(
  tx: SqlRunner,
  { kind, subject }: Subject,
  tenantId?: string,
): Promise<void> {
  if (tenantId === undefined) {
    await tx.query(
      `select pg_advisory_xact_lock(
         hashtextextended('platform.experiments:' || $1::text || ':' || $2::text, 0))`,
      [kind, subject],
    );
    return;
  }
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'tenant.experiments:' || ($1::uuid)::text || ':' || $2::text || ':' || $3::text, 0))`,
    [tenantId, kind, subject],
  );
}

/**
 * Lets the starts of the AI for one tenant and kind through one after the other: the list they are
 * counted against is a row of the platform, which a tenant's transaction cannot lock.
 */
export async function lockStartsOfAi(tx: SqlRunner, tenantId: string, kind: string): Promise<void> {
  await tx.query(
    `select pg_advisory_xact_lock(hashtextextended(
       'tenant.experiments.ai:' || ($1::uuid)::text || ':' || $2::text, 0))`,
    [tenantId, kind],
  );
}

/**
 * Kind and subject are read before the first lock. Refuses with `changed_since` when the locked row
 * has others: a draft was replaced in between, and the lock is that of another subject.
 */
export function mustBeAbout(row: Subject, seen: Subject): void {
  if (row.kind !== seen.kind || row.subject !== seen.subject) {
    throw new ExperimentError('changed_since');
  }
}
