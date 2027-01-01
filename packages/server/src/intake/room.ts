// Whether the workspace still has room for the new rows of a batch (`records.count`; autobuild/SPEC.md
// Q40.139, TIMPSS12a). `load.start` asks the quota once and cannot know of the loads that start
// beside it. So each batch asks again, by what the workspace holds now and what imports that are still
// at work will add.
//
//   const room = await roomFor(ctx, rows);               before the commit; reads, and measures anew
//   if (!(await isAsSeen(tx, room.imports))) retry;      in the commit that hands the batch over
//
// Only a quota that is enforced is asked; one that is observed was counted by `load.start`.
import { platformApi, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { limitsMode } from '../limits/mode.ts';
import { quotaLimit, RECORDS_COUNT } from '../limits/quota.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import { measureTenantUsage } from '../usage-sweep.ts';

/** The imports of the workspace as they were: how many, and the newest. */
export interface ImportsSeen {
  count: number;
  newest: string | null;
}
export interface Room {
  isEnough: boolean;
  /** What `isEnough` was worked out with; null when nothing limits the workspace. */
  imports: ImportsSeen | null;
}

const importsSeen = async (tx: TenantReadTx | TenantWriteTx): Promise<ImportsSeen> => {
  const [seen] = await tx.query<{ count: number; newest: string | null }>(
    `select count(*)::int as count,
            (select n.id::text from tenant.imports n where n.tenant_id = $1::uuid
              order by n.id desc limit 1) as newest
       from tenant.imports i where i.tenant_id = $1::uuid`,
    [tx.tenantId],
  );
  return { count: seen?.count ?? 0, newest: seen?.newest ?? null };
};

/**
 * The rows imports of new records still have to write, those of `records.importStart` too: behind the
 * place the import has saved, and not in the command log, which has a row in the commit that writes it.
 */
const rowsToCome = async (tx: TenantReadTx): Promise<number> => {
  const [due] = await tx.query<{ n: number }>(
    `select count(*)::int as n
       from tenant.imports i
       join tenant.import_chunks c on c.tenant_id = i.tenant_id and c.import_id = i.id
      cross join lateral jsonb_array_elements(c.lines) with ordinality as l(line, n)
      where i.tenant_id = $1::uuid and i.mode = 'create' and i.status in ('queued', 'running')
        and c.first_row + l.n - 1 >= i.next_row
        and not exists (select 1 from tenant.command_log g
                         where g.tenant_id = i.tenant_id
                           and g.command_id = (l.line->>'commandId')::uuid)`,
    [tx.tenantId],
  );
  return due?.n ?? 0;
};

/**
 * Whether `rows` more records fit under the limit of now. What is to come is read before the records
 * are counted: a row written in between counts twice and never not at all.
 */
export async function roomFor(
  { db, tenantId }: Pick<JobContext, 'db' | 'tenantId'>,
  rows: number,
): Promise<Room> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  const limits = runtime ? (await tenantAllowance(tenantId, runtime)).limits : {};
  const limit = limitsMode(limits) === 'enforce' ? quotaLimit(limits, RECORDS_COUNT.key) : null;
  if (limit === null) return { isEnough: true, imports: null };
  const [imports, toCome] = await db.read(async (tx) => [
    await importsSeen(tx),
    await rowsToCome(tx),
  ]);
  const { records } = await measureTenantUsage(tenantId);
  return { isEnough: records + toCome + rows <= limit, imports };
}

/**
 * Whether no import came since `roomFor` looked, so that its answer still holds; until the transaction
 * ends no other load hands a batch over.
 */
export async function isAsSeen(tx: TenantWriteTx, seen: ImportsSeen | null): Promise<boolean> {
  if (seen === null) return true;
  await tx.query(`select pg_advisory_xact_lock(hashtextextended('tenant.imports:' || $1, 0))`, [
    tx.tenantId,
  ]);
  // A statement of its own: it sees what the holder of the lock before committed.
  const now = await importsSeen(tx);
  return now.count === seen.count && now.newest === seen.newest;
}
