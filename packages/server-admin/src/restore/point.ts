// What a restore point means (order 334; docs/DECISIONS.md KR3-9, KR3-10): the state of the
// snapshot, every change that had COMMITTED by then. A row's time is when its transaction began,
// so a change that began before the point and committed after it carries an earlier time although
// all of it is undone. Whether a row belongs to the point is therefore asked of the snapshot,
// never read from a time alone. The swap, the preview (count.ts) and the sign-in plan
// (`../auth/tenant-restore.ts`) use the same rule.
import { OUTBOX_TABLES, type Row, type TenantDb } from '@erp/db';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

/**
 * SQL on `alias`, a row of an outbox table: made after the restore point. `$at` is the parameter
 * number of the point, `$known` that of the ids `eventsAtPoint` answered.
 */
export const afterPoint = (alias: string, at: number, known: number): string =>
  `(${alias}.created_at > $${at}::timestamptz or ${alias}.id <> all($${known}::uuid[]))`;

const present = async (q: Query, table: string): Promise<boolean> => {
  const [row] = await q('select to_regclass($1) is not null as present', [table]);
  return row?.present === true;
};

/**
 * The ids of the tenant's pending live events that the snapshot holds. An event whose time is not
 * after the point and that is not among them was committed after it. One that becomes pending
 * after this read is not among them either: it was committed just now.
 */
export async function eventsAtPoint(
  live: TenantDb,
  snapshot: TenantDb,
  tenantId: string,
  at: Date,
): Promise<string[]> {
  const pending = await live.read(async (tx) => {
    const ids: string[] = [];
    for (const table of OUTBOX_TABLES) {
      if (!(await present((t, p) => tx.query(t, p ?? []), table))) continue;
      const rows = await tx.query(
        `select o.id::text as id from ${table} o
          where o.tenant_id = $1::uuid and o.processed_at is null
            and o.created_at <= $2::timestamptz`,
        [tenantId, at.toISOString()],
      );
      for (const row of rows) ids.push(String(row.id));
    }
    return ids;
  });
  if (pending.length === 0) return [];
  return snapshot.read(async (tx) => {
    const known: string[] = [];
    for (const table of OUTBOX_TABLES) {
      if (!(await present((t, p) => tx.query(t, p ?? []), table))) continue;
      const rows = await tx.query(
        `select o.id::text as id from ${table} o
          where o.tenant_id = $1::uuid and o.id = any($2::uuid[])`,
        [tenantId, pending],
      );
      for (const row of rows) known.push(String(row.id));
    }
    return known;
  });
}
