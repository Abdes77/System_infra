// T11FS06: `lifecycle.retention` and `lifecycle.setRetention` (docs/design/part-11.md 2.12, 2.17,
// 4.6) through the staff API with a fake staff session of a seeded role (the real permission
// table): the defaults, the pending deletion, the refusals, the cancel of a waiting automatic
// deletion (`extended`) and the move of one, `expires_at` of the retained files moved, the staff
// audit row, and support reading but not writing. T11FS10 adds the rest of the group's cases.
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { clearStaffRoleCache, tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp } from '../../src/testing.ts';

const DAY = 86_400_000;
const tenants: string[] = [];
const OWNER_ID = newId();
const SUPPORT_ID = newId();

const appOf = (roleKey: string, staffId: string) =>
  adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    rolePermissions: tableRolePermissions(),
  });
const owner = appOf('owner', OWNER_ID);
const support = appOf('support', SUPPORT_ID);

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

beforeEach(() => {
  clearStaffRoleCache();
});

afterAll(async () => {
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
  await sql('delete from platform.retained_archives where tenant_id = any($1::uuid[])', [tenants]);
});

/** A tenant of this file, closed `daysAgo` days ago unless null (then active). */
async function tenant(daysAgo: number | null): Promise<{ id: string; closedAt: Date | null }> {
  const made = await createTestTenant({ status: daysAgo === null ? 'active' : 'closed' });
  tenants.push(made.tenantId);
  if (daysAgo === null) return { id: made.tenantId, closedAt: null };
  // Whole milliseconds, as the answers carry them.
  const closedAt = new Date(Math.floor(Date.now() / 1000) * 1000 - daysAgo * DAY);
  await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
    made.tenantId,
    closedAt.toISOString(),
  ]);
  return { id: made.tenantId, closedAt };
}

/** The automatic deletion of a tenant closed 23 or more days ago, made by the hourly part. */
async function automaticDeletion(tenantId: string): Promise<string> {
  await createAutoDeletions()({
    now: new Date(),
    left: () => 60_000,
    cursorPrefix: 't11fs06p',
    tenantIds: [tenantId],
  });
  const [op] = await sql<{ id: string }>(
    `select id::text as id from platform.tenant_operations
      where tenant_id = $1::uuid and kind = 'delete' and state = 'queued'`,
    [tenantId],
  );
  if (!op) throw new Error('no automatic deletion');
  return op.id;
}

type Retention = {
  closedKeepDays: number;
  auditKeepYears: number;
  deleteAt: string | null;
  pending: { id: string; state: string; notBefore: string } | null;
};

const opRow = async (id: string) =>
  (
    await sql<{ state: string; error_code: string | null; not_before: string }>(
      `select state, error_code,
              to_char(not_before at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as not_before
         from platform.tenant_operations where id = $1::uuid`,
      [id],
    )
  )[0];

const plus = (t: Date, days: number): string => new Date(t.getTime() + days * DAY).toISOString();

describe('lifecycle.retention', () => {
  it('answers the defaults of an active tenant, without a day or a pending deletion', async () => {
    const t = await tenant(null);
    const res = await owner.call('lifecycle.retention', { tenantId: t.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      closedKeepDays: 30,
      auditKeepYears: 7,
      deleteAt: null,
      pending: null,
    });
  });

  it('answers the day of a closed tenant and its waiting deletion; 404 and 422 otherwise', async () => {
    const t = await tenant(25);
    const opId = await automaticDeletion(t.id);
    const res = await owner.call('lifecycle.retention', { tenantId: t.id });
    const answer = res.data as Retention;
    expect(answer.deleteAt).toBe(plus(t.closedAt as Date, 30));
    expect(answer.pending).toMatchObject({ id: opId, state: 'queued' });
    expect((await owner.call('lifecycle.retention', { tenantId: newId() })).status).toBe(404);
    expect((await owner.call('lifecycle.retention', { tenantId: 'x' })).status).toBe(422);
  });
});

describe('lifecycle.setRetention', () => {
  it('refuses values under 30 days or 7 years, an empty or long reason, and a missing one', async () => {
    const t = await tenant(null);
    const issues = async (input: Record<string, unknown>) => {
      const res = await owner.call('lifecycle.setRetention', { tenantId: t.id, ...input });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      return (res.data as { data: { issues: { path: string; code: string }[] } }).data.issues;
    };
    expect(await issues({ closedKeepDays: 29, reason: 'asked' })).toEqual([
      { path: 'closedKeepDays', code: 'too_small' },
    ]);
    expect(await issues({ auditKeepYears: 6, reason: 'asked' })).toEqual([
      { path: 'auditKeepYears', code: 'too_small' },
    ]);
    expect(await issues({ closedKeepDays: 40, reason: '  ' })).toEqual([
      { path: 'reason', code: 'required' },
    ]);
    expect(await issues({ closedKeepDays: 40, reason: 'r'.repeat(501) })).toEqual([
      { path: 'reason', code: 'too_long' },
    ]);
    const missing = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 40,
    });
    expect(missing.status).toBeGreaterThanOrEqual(400);
    expect(missing.status).toBeLessThan(500);
    expect(
      await sql('select 1 from platform.tenant_retention where tenant_id = $1::uuid', [t.id]),
    ).toEqual([]);
  });

  it('cancels a waiting automatic deletion with extended when its new day is more than 7 days away, audited', async () => {
    const t = await tenant(25);
    const opId = await automaticDeletion(t.id);
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 60,
      reason: 'the tenant asked for more time',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      closedKeepDays: 60,
      auditKeepYears: 7,
      deleteAt: plus(t.closedAt as Date, 60),
      pending: null,
    });
    expect(await opRow(opId)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
    const [row] = await sql<{ reason: string; updated_by: string }>(
      'select reason, updated_by::text as updated_by from platform.tenant_retention where tenant_id = $1::uuid',
      [t.id],
    );
    expect(row).toEqual({ reason: 'the tenant asked for more time', updated_by: OWNER_ID });
    const audit = await sql<{ action: string; detail: Record<string, unknown> }>(
      'select action, detail from platform.staff_audit where staff_id = $1::uuid and target = $2',
      [OWNER_ID, `tenant:${t.id}`],
    );
    expect(audit.map((a) => a.action)).toEqual(['lifecycle.setRetention']);
    expect(audit[0]?.detail).toMatchObject({
      previous: { closedKeepDays: 30, auditKeepYears: 7 },
      extendedOperationId: opId,
    });
  });

  it('moves a waiting deletion whose new day is within 7 days, never sooner than 7 days after its notice', async () => {
    const t = await tenant(25);
    const opId = await automaticDeletion(t.id);
    // A tenant of createTestTenant has no billing user; a notice of 3 days ago is planted.
    await sql(
      "update platform.tenant_operations set notice_sent_at = now() - interval '3 days' where id = $1::uuid",
      [opId],
    );
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 31,
      reason: 'one more day',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const answer = res.data as Retention;
    expect(answer.deleteAt).toBe(plus(t.closedAt as Date, 31));
    expect(answer.pending?.id).toBe(opId);
    // The new day (6 days from now) is later than 7 days after the notice (4 days from now).
    expect((await opRow(opId))?.not_before).toBe(plus(t.closedAt as Date, 31));
    expect((await opRow(opId))?.state).toBe('queued');

    // A notice sent just now: 7 days after it wins over the day.
    await sql('update platform.tenant_operations set notice_sent_at = $2 where id = $1::uuid', [
      opId,
      new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
    ]);
    const [notice] = await sql<{ at: string }>(
      `select to_char(notice_sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at
         from platform.tenant_operations where id = $1::uuid`,
      [opId],
    );
    await owner.call('lifecycle.setRetention', { tenantId: t.id, reason: 'same days, again' });
    expect((await opRow(opId))?.not_before).toBe(plus(new Date(notice?.at as string), 7));
  });

  it('moves expires_at of the retained files not yet removed when the years change', async () => {
    const t = await tenant(null);
    const kept = newId();
    const removed = newId();
    for (const [id, gone] of [
      [kept, false],
      [removed, true],
    ] as const) {
      await sql(
        `insert into platform.retained_archives
           (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
            expires_at, removed_at)
         values ($1::uuid, $2::uuid, 'audit', 'deletion', $3, '2025-03-01T00:00:00Z',
                 '2025-04-01T00:00:00Z', 1, 1, 'x', '2032-04-01T00:00:00Z',
                 case when $4 then now() end)`,
        [id, t.id, `retained/${t.id}/audit/2025-03-${id}.jsonl.gz`, gone],
      );
    }
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      auditKeepYears: 10,
      reason: 'kept longer on request',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ closedKeepDays: 30, auditKeepYears: 10 });
    const rows = await sql<{ id: string; expires_at: string }>(
      `select id::text as id,
              to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as expires_at
         from platform.retained_archives where tenant_id = $1::uuid order by expires_at`,
      [t.id],
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.expires_at]))).toEqual({
      [kept]: '2035-04-01T00:00:00Z',
      [removed]: '2032-04-01T00:00:00Z',
    });
  });

  it('lets support read and not write', async () => {
    const t = await tenant(null);
    expect((await support.call('lifecycle.retention', { tenantId: t.id })).status).toBe(200);
    const res = await support.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 45,
      reason: 'asked',
    });
    expect(res.status).toBe(403);
    expect(
      await sql('select 1 from platform.tenant_retention where tenant_id = $1::uuid', [t.id]),
    ).toEqual([]);
  });
});
