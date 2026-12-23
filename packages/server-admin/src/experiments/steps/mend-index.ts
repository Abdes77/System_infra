// The step `mend-index` (design part 43, 7.6), one pass a day: the rows of the index on the platform
// side are compared with the tenant's own tests and put right. A program of a tenant's process may
// write any row (`experiment_index_put` trusts it with ids, 4303), and the function keeps the higher
// `rev`: a row that is ahead of its test, or that names a test the tenant does not have, is never put
// right by sending the true one again. It visits every tenant with an index row, those with the
// feature too: their hourly job writes through the same function. How many rows a tenant has is
// not limited either, so the budget of the tick is asked before every page and every write.
import { authDb, getTenantDb, TenantNotFoundError } from '@erp/db';
import { FLEET_STOP_MARGIN_MS } from '../../fleet/budget.ts';
import { forgetTenant } from '../close.ts';
import type { PlatformTickStep } from '../tick.ts';
import { answerOf, walkTenants } from '../walk.ts';

const PAGE = 500;

type IndexRow = {
  id: string;
  kind: string;
  state: string;
  outcome: string | null;
  rev: number;
};
/** A row that is wrong: the `rev` it has, and the test as the tenant holds it (null: it has none). */
type WrongRow = { id: string; seen: number; kind: string | null } & Pick<
  IndexRow,
  'state' | 'outcome' | 'rev'
>;

/**
 * Those of `rows` that differ from the tenant's tests. The rows were read before, and one is written
 * only after its move was committed, so a true row is never ahead of what is read here.
 */
function wrongRows(tenantId: string, rows: readonly IndexRow[]): Promise<WrongRow[]> {
  return getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<WrongRow>(
      `select i.id::text as id, i.rev as seen, e.kind, e.state, e.outcome, e.rev
         from jsonb_to_recordset($2::text::jsonb)
              as i(id uuid, kind text, state text, outcome text, rev int)
         left join tenant.experiments e on e.tenant_id = $1::uuid and e.id = i.id
        where (i.kind, i.state, i.outcome, i.rev)
              is distinct from (e.kind, e.state, e.outcome, e.rev)`,
      [tenantId, JSON.stringify(rows)],
    ),
  );
}

/** Writes what the tenant says, or deletes the row of no test; not when it moved on since. */
async function putRight(tenantId: string, row: WrongRow): Promise<number> {
  const { id, seen, kind, state, outcome, rev } = row;
  const at = 'where tenant_id = $1::uuid and test_id = $2::uuid and rev = $3::int returning 1';
  const done =
    kind === null
      ? await authDb('admin').query(`delete from platform.experiment_index ${at}`, [
          tenantId,
          id,
          seen,
        ])
      : await authDb('admin').query(
          `update platform.experiment_index
              set kind = $4, state = $5, outcome = $6, rev = $7::int, updated_at = now() ${at}`,
          [tenantId, id, seen, kind, state, outcome, rev],
        );
  return done.length;
}

/**
 * Puts the index rows of one tenant right. `units`: the rows that were wrong and are right now.
 * `left`: `enough` said no before all rows were looked at; called again it begins with the first
 * row, and what was put right is right then.
 */
export async function mendIndexRows(
  tenantId: string,
  enough: () => boolean = () => true,
): Promise<{ units: number; left: boolean }> {
  let units = 0;
  let after: string | null = null;
  for (;;) {
    if (!enough()) return { units, left: true };
    const rows: IndexRow[] = await authDb('admin').query<IndexRow>(
      `select test_id::text as id, kind, state, outcome, rev from platform.experiment_index
        where tenant_id = $1::uuid and ($2::uuid is null or test_id > $2::uuid)
        order by test_id limit $3::int`,
      [tenantId, after, PAGE],
    );
    if (rows.length === 0) return { units, left: false };
    try {
      for (const row of await answerOf(wrongRows(tenantId, rows))) {
        if (!enough()) return { units, left: true };
        units += await putRight(tenantId, row);
      }
    } catch (error) {
      if (!(error instanceof TenantNotFoundError)) throw error;
      await forgetTenant(tenantId);
      return { units, left: false };
    }
    if (rows.length < PAGE) return { units, left: false };
    after = rows.at(-1)?.id ?? null;
  }
}

/** Units: the rows that were put right. */
export const mendIndexStep: PlatformTickStep = {
  name: 'mend-index',
  run: (ctx) =>
    walkTenants(ctx, {
      name: 'mend-index',
      everySeconds: 86_400,
      openOnly: false,
      withFeature: true,
      visit: (tenantId) => mendIndexRows(tenantId, () => ctx.left() >= FLEET_STOP_MARGIN_MS),
    }),
};
