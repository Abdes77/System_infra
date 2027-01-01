// Stand-in things in use as rows, for whoever puts versions into use in a software test (track TAB3):
// one table of the tests' own beside those of the platform, and in each database of tenants one beside
// theirs (`target`), the functions with which a stand-in kind
// changes it (`ApplyFns`), and a transaction whose process dies after a write. The table lies in a
// schema of its own, names no tenant and is never dropped: its rows belong to kinds that no other file
// has, and each file takes its own away.
import type { Row, SqlRunner, TestTenant } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type { Json } from '@erp/experiments';
import { type ApplyFns, ExperimentError } from '@erp/server/experiments';

const TABLE = 'things_of_tests.in_use';
/** A database: the platform's, or the one a tenant lies in. */
type Target = TestTenant['target'];

const asOwner = <R extends Row>(target: Target, text: string, params: unknown[] = []) =>
  withConn('migrator', target, (c) => c.query<R>(text, params));

const made = new Map<Target, Promise<void>>();
/** Makes the table where it is missing; files run beside each other, so one after the other. */
export function thingsTable(target: Target = 'platform'): Promise<void> {
  const known = made.get(target);
  if (known) return known;
  const making = withConn('migrator', target, async (c) => {
    await c.query(`select pg_advisory_lock(hashtextextended('${TABLE}', 0))`);
    // The grants too: a database of an earlier run may hold the table without the second one.
    const [there] = await c.query(
      `select 1 from pg_class where oid = to_regclass('${TABLE}')
          and has_schema_privilege('erp_ops', relnamespace, 'usage')`,
    );
    if (there) return;
    await c.query('begin');
    await c.query('create schema if not exists things_of_tests');
    // Either role of the staff side: a staff task reaches the database as the second one.
    await c.query('grant usage on schema things_of_tests to erp_admin, erp_ops');
    await c.query(
      `create table if not exists ${TABLE} (kind text, subject text, ref text not null, primary key (kind, subject))`,
    );
    await c.query(`grant select, insert, update on ${TABLE} to erp_admin, erp_ops`);
    await c.query('commit');
  });
  made.set(target, making);
  return making;
}

/** Somebody changes what is in use outside a test. */
export async function putThing(
  kind: string,
  subject: string,
  ref: string,
  target: Target = 'platform',
): Promise<void> {
  await thingsTable(target);
  await asOwner(
    target,
    `insert into ${TABLE} (kind, subject, ref) values ($1, $2, $3)
     on conflict (kind, subject) do update set ref = excluded.ref`,
    [kind, subject, ref],
  );
}

/** What is committed as in use, by subject; read on a connection of its own, never of the pool. */
export async function thingsOf(
  kind: string,
  target: Target = 'platform',
): Promise<ReadonlyMap<string, string>> {
  await thingsTable(target);
  const rows = await asOwner<{ subject: string; ref: string }>(
    target,
    `select subject, ref from ${TABLE} where kind = $1 order by subject`,
    [kind],
  );
  return new Map(rows.map(({ subject, ref }) => [subject, ref]));
}

export async function forgetThings(
  kinds: readonly string[],
  target: Target = 'platform',
): Promise<void> {
  await thingsTable(target);
  await asOwner(target, `delete from ${TABLE} where kind = any($1::text[])`, [kinds]);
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
    async apply(tx, { subject, version, replaces }) {
      const [now] = await tx.query<{ ref: string }>(
        `select ref from ${TABLE} where kind = $1 and subject = $2 for update`,
        [kind, subject],
      );
      if (!now) throw new Error(`nothing is in use for ${subject}`);
      if (replaces && replaces.ref !== now.ref) throw new ExperimentError('changed_since');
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
export function dyingAfter<T extends SqlRunner>(tx: T, most: number): { tx: T; writes(): number } {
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
