// The switch of every website of every company (Q45.1203): the one row of `platform.site_switch`
// (migration 4501). It is no setting of the registry: it is one value for all, read by an app that has
// no plan to ask. The site app reads it through `platform_api.site_switch()` and keeps it 10 s
// (packages/server/src/sites/serve.ts).
import type { SiteSwitch } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import type { StaffAuditScope } from '../audit.ts';

/** The audit target of every change of the switch. */
const TARGET = 'sites:switch';

type Row = { on: boolean; changed_at: Date; changed_by: string | null };
const COLUMNS = '"on", changed_at, changed_by::text as changed_by';

const answer = (row: Row): SiteSwitch => ({
  on: row.on,
  changedAt: row.changed_at.toISOString(),
  changedBy: row.changed_by,
});

/** The stored switch; off without a row, as `platform_api.site_switch()` has it. */
export async function storedSiteSwitch(conn: SqlRunner = authDb('admin')): Promise<SiteSwitch> {
  const [row] = await conn.query<Row>(`select ${COLUMNS} from platform.site_switch where id = 1`);
  return row ? answer(row) : { on: false, changedAt: null, changedBy: null };
}

/** Another state is stored than the one the person saw. */
export class SiteSwitchChangedError extends Error {
  constructor() {
    super('sites: the switch is not as it was seen');
    this.name = 'SiteSwitchChangedError';
  }
}

/**
 * Stores the switch inside the caller's transaction and writes the audit row there. After a
 * `SiteSwitchChangedError` the transaction must not be committed.
 */
export async function storeSiteSwitch(
  tx: SqlRunner,
  change: { on: boolean; expected: boolean; reason: string; staffId: string },
  audit: Pick<StaffAuditScope, 'record'>,
): Promise<SiteSwitch> {
  // A missing row counts as off and is written again as that, so that there is always one to lock.
  await tx.query(
    `insert into platform.site_switch (id, "on") values (1, false) on conflict (id) do nothing`,
  );
  const [before] = await tx.query<{ on: boolean }>(
    'select "on" from platform.site_switch where id = 1 for update',
  );
  if (!before || before.on !== change.expected) throw new SiteSwitchChangedError();
  const [stored] = await tx.query<Row>(
    `update platform.site_switch set "on" = $1, changed_at = now(), changed_by = $2::uuid
      where id = 1 returning ${COLUMNS}`,
    [change.on, change.staffId],
  );
  if (!stored) throw new Error('sites: the switch was not written');
  // The summary of the input cuts a long text; the reason is kept whole here.
  await audit.record(tx, {
    target: TARGET,
    detail: { on: change.on, previous: before.on, reason: change.reason },
  });
  return answer(stored);
}
