// Stand-in things in use as rows, for whoever puts versions into use in a software test (track TAB3):
// one table of the tests' own beside those of the platform, the functions with which a stand-in kind
// changes it (`ApplyFns`), and a transaction whose process dies after a write. The table lies in a
// schema of its own, names no tenant and is never dropped: its rows belong to kinds that no other file
// has, and each file takes its own away.
import type { Row, SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { Json } from '@erp/experiments';
import type { ApplyFns } from '@erp/server/experiments';

const TABLE = 'things_of_tests.in_use';

const asOwner = <R extends Row>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let made: Promise<void> | null = null;
/** Makes the table where it is missing; files run beside each other, so one after the other. */
export function thingsTable(): Promise<void> {
  made ??= withConn('migrator', 'platform', async (c) => {
    await c.query(`select pg_advisory_lock(hashtextextended('${TABLE}', 0))`);
    const [there] = await c.query(`select 1 where to_regclass('${TABLE}') is not null`);
    if (there) return;
    await c.query('begin');
    await c.query('create schema if not exists things_of_tests');
    await c.query('grant usage on schema things_of_tests to erp_admin');
    await c.query(
      `create table ${TABLE} (kind text, subject text, ref text not null, primary key (kind, subject))`,
    );
    await c.query(`grant select, insert, update on ${TABLE} to erp_admin`);
    await c.query('commit');
  });
  return made;
}

/** Somebody changes what is in use outside a test. */
export async function putThing(kind: string, subject: string, ref: string): Promise<void> {
  await thingsTable();
  await asOwner(
    `insert into ${TABLE} (kind, subject, ref) values ($1, $2, $3)
     on conflict (kind, subject) do update set ref = excluded.ref`,
    [kind, subject, ref],
  );
}

/** What is committed as in use, by subject; read on a connection of its own, never of the pool. */
export async function thingsOf(kind: string): Promise<ReadonlyMap<string, string>> {
  await thingsTable();
  const rows = await asOwner<{ subject: string; ref: string }>(
    `select subject, ref from ${TABLE} where kind = $1 order by subject`,
    [kind],
  );
  return new Map(rows.map(({ subject, ref }) => [subject, ref]));
}

export async function forgetThings(kinds: readonly string[]): Promise<void> {
  await thingsTable();
  await asOwner(`delete from ${TABLE} where kind = any($1::text[])`, [kinds]);
}

/** What a kind was asked, oldest first, also in a transaction that was rolled back. */
export interface Call {
  what: 'apply' | 'undo' | 'finish';
  subject: string;
  /** What is in use after it. */
  ref: string;
}

const refOf = (thing: Json): string => (thing as { ref: string }).ref;

/** The functions of a kind whose things are rows of the table; each statement goes through `tx`. */
export function swapFns(kind: string, calls: Call[]): Required<ApplyFns<SqlRunner>> {
  const note = (what: Call['what'], subject: string, ref: string) =>
    void calls.push({ what, subject, ref });
  return {
    async apply(tx, { subject, version }) {
      const [now] = await tx.query<{ ref: string }>(
        `select ref from ${TABLE} where kind = $1 and subject = $2 for update`,
        [kind, subject],
      );
      if (!now) throw new Error(`nothing is in use for ${subject}`);
      await tx.query(`update ${TABLE} set ref = $3 where kind = $1 and subject = $2`, [
        ...[kind, subject, version.ref],
      ]);
      note('apply', subject, version.ref);
      return { before: { ref: now.ref }, after: { ref: version.ref } };
    },
    async undo(tx, { subject, before, after }) {
      const [back] = await tx.query(
        `update ${TABLE} set ref = $3 where kind = $1 and subject = $2 and ref = $4 returning ref`,
        [kind, subject, refOf(before), refOf(after)],
      );
      if (!back) return 'changed_since';
      note('undo', subject, refOf(before));
      return 'done';
    },
    async finish(_tx, { subject, after }) {
      note('finish', subject, refOf(after));
    },
  };
}

const WRITE = /^\s*(insert|update|delete)\b/i;
/** A row of a kind that only a lock made, which reads like no row. */
const LOCK_ROW = /^\s*insert into platform\.experiment_kinds\b/i;

/**
 * `tx` of a process that dies after its write number `most`: every later statement fails.
 * `writes` counts, also when it does not die.
 */
export function dyingAfter(tx: SqlRunner, most: number): { tx: SqlRunner; writes(): number } {
  let writes = 0;
  return {
    writes: () => writes,
    tx: {
      ...tx,
      query: (text, params) => {
        if (writes >= most) throw new Error(`the process died after write ${writes}`);
        if (WRITE.test(text) && !LOCK_ROW.test(text)) writes += 1;
        return tx.query(text, params);
      },
    },
  };
}
