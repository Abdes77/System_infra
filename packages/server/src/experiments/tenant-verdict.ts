// What the server's own figures say of a tenant's test (design part 43, 7.4). Whoever decides by a
// verdict reads it here, in the change of his move; no caller hands over his own.
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { verdictSource } from './apply-fns.ts';
import { keepTenantVerdict, tenantReportToDecide } from './tenant-report.ts';
import type { Commit } from './tenant-store.ts';

const source = verdictSource<TenantDb>(tenantReportToDecide);

/** The whole verdict of an open test as of `now`, worked out over `db`; null: there is none. */
export const tenantVerdictOfTest = source.of;

/**
 * The same for the watch: what may move the test is kept as its events first, in a change of its own when
 * something of it is new: never call it inside one.
 */
export const keptTenantVerdictOf = (
  { db, actor, commit }: { db: TenantDb; actor: Actor; commit?: Commit | undefined },
  testId: string,
  now: Date,
) =>
  source.kept(db, testId, now, () =>
    keepTenantVerdict(
      db,
      (db, change) => (commit ? commit(change) : commitChange(db, change)),
      actor,
      testId,
      now,
    ),
  );

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export const setTenantVerdictsForTests = source.replace;
