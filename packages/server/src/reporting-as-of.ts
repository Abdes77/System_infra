// What an export that reads on the tenant's reporting copy (design part 32, 2.13 and 2.14) keeps
// beside its rows, shared by the CSV export (`procedures/csv.ts`) and the report export
// (`reports/export.ts`): how old the data is, and which refusals of a copy are not the last word.
// The report export also gives up a handle whose reads outlast their time (`giveUp`).
import type { TenantDb, TenantReadTx } from '@erp/db';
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
  /**
   * Gives the handle up: from now on it takes no read. A read that waits for its transaction (a
   * place, a connection, the rerun on the database itself) still begins it, and ends before its first
   * statement of its own; a running one ends at its next `tx.query`. The statement that runs now is
   * not cancelled, and what is read through another handle goes on. The promise resolves, and never
   * rejects, once every read still under way has ended; null when there is none.
   */
  giveUp: () => Promise<void> | null;
}

/** A read of a handle that was given up (`giveUp`). Its result is used by nobody. */
class ReadGivenUpError extends Error {
  constructor() {
    super('the read was given up');
    this.name = 'ReadGivenUpError';
  }
}

const earlier = (a: Date | null, b: Date | undefined): Date | null =>
  b && (a === null || b.getTime() < a.getTime()) ? new Date(b.getTime()) : a;

/**
 * `db` (a reporting handle) as a handle that reads as `db` does and remembers when and where. With
 * `own`, the same tenant's handle of the database itself, a handle whose first transactions began
 * there and not on the copy (`databaseOnly`) reads there to its end: a copy that comes back
 * meanwhile is not asked any more. Throws when `own` is a handle of another tenant.
 */
export function trackingAsOf(db: TenantDb, own?: TenantDb): TrackedDb {
  if (own && own.tenantId !== db.tenantId) {
    throw new Error('trackingAsOf: the handle of the database itself is of another tenant');
  }
  let earliest: Date | null = null;
  let began = false;
  let beganOnCopy = false;
  let answered: Date | null = null;
  let answeredOnCopy = false;
  let gaveUp = false;
  const running = new Set<Promise<unknown>>();
  const databaseOnly = () => began && !beganOnCopy;
  const stillWanted = (): void => {
    if (gaveUp) throw new ReadGivenUpError();
  };
  const tracked: TenantDb = {
    ...db,
    read: async (fn) => {
      stillWanted();
      // Of the last run: `db.read` may run `fn` once more, and the last one gives the result.
      let onCopy = false;
      let asOf: Date | undefined;
      const run = (tx: TenantReadTx) => {
        stillWanted();
        onCopy = tx.source === 'reporting';
        asOf = tx.asOf;
        began = true;
        beganOnCopy ||= onCopy;
        earliest = earlier(earliest, asOf);
        return fn({
          ...tx,
          query: async (text, params) => {
            stillWanted();
            return tx.query(text, params);
          },
        });
      };
      const reading =
        own && databaseOnly()
          ? own.read((tx) => run({ ...tx, source: 'main', asOf: new Date() }))
          : db.read(run);
      running.add(reading);
      const result = await reading.finally(() => running.delete(reading));
      answered = earlier(answered, asOf);
      answeredOnCopy ||= onCopy;
      return result;
    },
  };
  return {
    db: tracked,
    earliest: () => earliest,
    dataAsOf: () => (answeredOnCopy ? answered : null),
    databaseOnly,
    giveUp: () => {
      gaveUp = true;
      return running.size === 0 ? null : Promise.allSettled(running).then(() => {});
    },
  };
}

/**
 * A refusal because something of the query is still being prepared: a stored computed field or the
 * index of a field. The copy may say so for a while after the database itself is ready.
 */
export const stillPreparing = (e: unknown): boolean =>
  e instanceof FieldNotReadyError ||
  (e instanceof QueryLimitError && e.code === 'FILTER_INDEX_FILLING');
