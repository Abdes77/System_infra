// CSV export needs `export` (step T12DS03b; design part 12, 2.14; docs/contracts/records.md §6.2):
// `records.exportCsv` lists with `action: 'export'`, so a role whose `export` is refused gets
// `FORBIDDEN`, a role whose export condition is narrower than its read gets only those rows, and a
// role without an `export` rule (every stored role) exports what it reads. Import is unchanged.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant } from '../print/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

/** Reads deals; exports none. */
const NO_EXPORT = newId();
/** Reads deals; exports the won ones. */
const WON_EXPORT = newId();
const role = (id: string, key: string, deal: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [DEAL]: { read: { allow: true }, ...deal } } },
  }) as ConfigObject;
const won = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
const roles = [
  role(NO_EXPORT, 'x_no_export', { actions: { export: { allow: false } } }),
  role(WON_EXPORT, 'x_won_export', { actions: { export: { allow: true, when: won } } }),
];

const seedActor = { userId: null, staffId: null, requestId: 'csv-export-action-seed' };
let ws: Workspace;
let app: ReturnType<typeof testApp>;
const as = (m: Member) => app.as(m.session, ws.host);
/** Deal ids by stage. */
const deals: { won: string[]; lead: string[] } = { won: [], lead: [] };

interface Failure {
  code: string;
}
const exportOf = (m: Member, extra: Record<string, unknown> = {}) =>
  answer<{ csv: string; rows: number; truncated: boolean } & Failure>(
    as(m).call('records.exportCsv', { typeId: DEAL, ...extra }),
  );
/** The row counts of the `records.exported` audit rows of `m`, oldest first. */
const auditedRows = async (m: Member) =>
  (
    await inTenant<{ n: number }>(
      ws.tenantId,
      `select (detail->>'rows')::int as n from tenant.audit_log
        where tenant_id = $1::uuid and action = 'records.exported' and actor_user_id = $2::uuid
        order by id`,
      [ws.tenantId, m.userId],
    )
  ).map((r) => r.n);
/** The record ids of an export, sorted. */
const idsOf = (csv: string): string[] =>
  parseCsv(csv)
    .slice(1)
    .map((row) => row[0] as string)
    .sort();
/** The ids of every deal `m` reads, through `records.list`, sorted. */
async function readIds(m: Member): Promise<string[]> {
  const out: string[] = [];
  let cursor: string | undefined;
  do {
    const res = await answer<{ rows: { id: string }[]; nextCursor: string | null }>(
      as(m).call('records.list', { typeId: DEAL, limit: 200, ...(cursor ? { cursor } : {}) }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    out.push(...res.data.rows.map((r) => r.id));
    cursor = res.data.nextCursor ?? undefined;
  } while (cursor);
  return out.sort();
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', roles);
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'records.csv',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"records.csv": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"records.csv": true}'::jsonb`,
      [ws.tenantId],
    );
  });
  // `sales` reads and never exports deals; `mover` exports the won ones; `viewer` keeps its
  // stored role, which has no `export` rule.
  await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [NO_EXPORT]);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [WON_EXPORT]);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  for (const [n, stage] of ['won', 'lead', 'won', 'lead', 'won'].entries()) {
    const res = await answer<{ id: string }>(
      as(ws.members.admin).call('records.create', {
        typeId: DEAL,
        values: { [NAME]: `Export deal ${n}`, [STAGE]: stage },
      }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    deals[stage as 'won' | 'lead'].push(res.data.id);
  }
}, 120_000);

describe('records.exportCsv needs export', () => {
  it('is FORBIDDEN for a role whose export is refused, which still reads every deal', async () => {
    const res = await exportOf(ws.members.sales);
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(res.data.code).toBe('FORBIDDEN');
    // A refused export is no export: nothing is recorded.
    expect(await auditedRows(ws.members.sales)).toEqual([]);
    expect(await readIds(ws.members.sales)).toEqual([...deals.won, ...deals.lead].sort());
  });

  it('gives only the rows of a narrower export condition', async () => {
    const res = await exportOf(ws.mover);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(idsOf(res.data.csv)).toEqual([...deals.won].sort());
    expect(res.data.rows).toBe(deals.won.length);
    // A filter narrows further, never widens: the lead deals stay out.
    const leads = await exportOf(ws.mover, {
      filter: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
    });
    expect(leads.status, JSON.stringify(leads.data)).toBe(200);
    expect(idsOf(leads.data.csv)).toEqual([]);
    // The audit rows (design part 10, 2.27) count what was exported, not what is read.
    expect(await auditedRows(ws.mover)).toEqual([deals.won.length, 0]);
  });

  it('exports what a role without an export rule reads', async () => {
    const res = await exportOf(ws.members.viewer);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const read = await readIds(ws.members.viewer);
    expect(read).toEqual([...deals.won, ...deals.lead].sort());
    expect(idsOf(res.data.csv)).toEqual(read);
  });
});
