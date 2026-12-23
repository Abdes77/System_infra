// What an export that reads on the tenant's reporting copy (design part 32, 2.13 and 2.14) keeps
// beside its rows, shared by the CSV export (`procedures/csv.ts`) and the report export
// (`reports/export.ts`): how old the data is, and which refusals of a copy are not the last word.
import type { TenantDb } from '@erp/db';
import { FieldNotReadyError, QueryLimitError } from '@erp/records';

export interface TrackedDb {
  /** Reads exactly as the handle it was made from, its `copy` included. */
  db: TenantDb;
  /** The earliest `tx.asOf` of every transaction that began, one that was run again included. */
  earliest: () => Date | null;
  /**
   * How old the data is, when at least one read got its result on the reporting copy: the earliest
   * `tx.asOf` of the runs that gave a result. Null when none did: a run cancelled on the copy and
   * repeated on the database itself is a read of the database.
   */
  dataAsOf: () => Date | null;
  /** Transactions began, and none of them on the reporting copy. */
  databaseOnly: () => boolean;
}

const earlier = (a: Date | null, b: Date | undefined): Date | null =>
  b && (a === null || b.getTime() < a.getTime()) ? new Date(b.getTime()) : a;

/** `db` (a reporting handle) as a handle that reads as `db` does and remembers when and where. */
export function trackingAsOf(db: TenantDb): TrackedDb {
  let earliest: Date | null = null;
  let began = false;
  let beganOnCopy = false;
  let answered: Date | null = null;
  let answeredOnCopy = false;
  const tracked: TenantDb = {
    ...db,
    read: async (fn) => {
      // Of the last run: `db.read` may run `fn` once more, and the last one gives the result.
      let onCopy = false;
      let asOf: Date | undefined;
      const result = await db.read((tx) => {
        onCopy = tx.source === 'reporting';
        asOf = tx.asOf;
        began = true;
        beganOnCopy ||= onCopy;
        earliest = earlier(earliest, asOf);
        return fn(tx);
      });
      answered = earlier(answered, asOf);
      answeredOnCopy ||= onCopy;
      return result;
    },
  };
  return {
    db: tracked,
    earliest: () => earliest,
    dataAsOf: () => (answeredOnCopy ? answered : null),
    databaseOnly: () => began && !beganOnCopy,
  };
}

/**
 * A refusal because something of the query is still being prepared: a stored computed field or the
 * index of a field. The copy may say so for a while after the database itself is ready.
 */
export const stillPreparing = (e: unknown): boolean =>
  e instanceof FieldNotReadyError ||
  (e instanceof QueryLimitError && e.code === 'FILTER_INDEX_FILLING');
