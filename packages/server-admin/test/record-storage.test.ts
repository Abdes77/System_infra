// `recordStorage.tenant` of the staff API (T02BS17, docs/design/part-02.md section 4, T02B "Staff"):
// the layout of one tenant's records, the live count of each record type with its type key, and the
// indexed fields still being filled. Only the named tenant's rows appear, no record value is read,
// a role without `tenants.read` is refused, an unknown tenant is `NOT_FOUND`, and a read leaves no
// audit row.
import { applyDraftOps, commitVersion, publish } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { useOwnDatabase } from './staff-tasks/beside.ts';

useOwnDatabase();

const staff = staffApp();
const actor = { userId: null, staffId: null, requestId: 'record-storage-test' };

interface Out {
  records: string;
  types: { typeId: string; key: string | null; count: number; countedAt: string }[];
  filling: { typeId: string; fieldId: string; createdAt: string }[];
}

const tenants: string[] = [];
let owner: StaffTestSession;

/** Plain SQL as the migrator with the tenant set, committed. */
function asMigrator(tenantId: string, text: string, params: unknown[] = []): Promise<unknown[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(text, params);
      await c.query('commit');
      return rows as unknown[];
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });
}

const setLayout = (tenantId: string, layout: string) =>
  asMigrator(
    tenantId,
    `insert into tenant.storage_state (tenant_id, key, value, updated_at)
     values ($1::uuid, 'records', $2, now())
     on conflict (tenant_id, key) do update set value = excluded.value`,
    [tenantId, layout],
  );
const setCount = (tenantId: string, typeId: string, n: number, at: string) =>
  asMigrator(
    tenantId,
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values ($1::uuid, $2::uuid, $3, $4::timestamptz)`,
    [tenantId, typeId, n, at],
  );
const setField = (tenantId: string, typeId: string, fieldId: string, ready: boolean, at: string) =>
  asMigrator(
    tenantId,
    `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready, created_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::timestamptz)`,
    [tenantId, typeId, fieldId, ready, at],
  );

const call = (tenantId: unknown, cookie = owner.cookie) =>
  staff.call('recordStorage.tenant', { tenantId }, cookie);

// Two record types in the tenant's published configuration, a third id that is not in it.
const COMPANY = newId();
const ACCOUNT = newId();
const GONE = newId();
const FIELD_A = newId();
const FIELD_B = newId();
const FIELD_DONE = newId();
const type = (id: string, key: string) => ({
  op: 'add',
  object: {
    id,
    kind: 'record_type',
    key,
    body: { name: { en: key }, pluralName: { en: key }, storage: 'json' },
  },
});
let tenantId: string;
let otherId: string;

beforeAll(async () => {
  owner = await signInStaff('owner');
  // COMPANY comes from a pinned template, ACCOUNT from the tenant's own document (keys of the
  // tenant's own objects start with `x_`).
  const templateKey = `rs_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const made = await staff.call(
    'templates.create',
    { key: templateKey, name: `Template ${templateKey}` },
    owner.cookie,
  );
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const templateId = (made.data as { id: string }).id;
  const drafted = await staff.call(
    'templates.draftApply',
    { templateId, draftRev: 0, ops: [type(COMPANY, 'company')] },
    owner.cookie,
  );
  expect(drafted.status, JSON.stringify(drafted.data)).toBe(200);
  const published = await staff.call('templates.publish', { templateId }, owner.cookie);
  expect(published.status, JSON.stringify(published.data)).toBe(200);

  tenantId = (await createTestTenant()).tenantId;
  otherId = (await createTestTenant()).tenantId;
  tenants.push(tenantId, otherId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
  const draft = await applyDraftOps(
    db,
    { ...actor, userId: newId() },
    { expectedRev: 0, ops: [type(ACCOUNT, 'x_account')] as never },
  );
  await publish(db, { ...actor, userId: newId() }, { baseVersion: 1, expectedRev: draft.rev });

  await setLayout(tenantId, 'legacy');
  await setCount(tenantId, COMPANY, 7, '2026-12-01T10:00:00Z');
  await setCount(tenantId, ACCOUNT, 12_000_000_000, '2026-12-01T11:00:00Z');
  await setCount(tenantId, GONE, 3, '2026-12-01T12:00:00Z');
  await setField(tenantId, COMPANY, FIELD_B, false, '2026-12-02T10:00:00Z');
  await setField(tenantId, ACCOUNT, FIELD_A, false, '2026-12-01T09:00:00Z');
  await setField(tenantId, COMPANY, FIELD_DONE, true, '2026-11-30T09:00:00Z');

  // Another tenant with rows of its own that must never show.
  const ids = { type: newId(), field: newId() };
  await setCount(otherId, ids.type, 987_654, '2026-12-03T10:00:00Z');
  await setField(otherId, ids.type, ids.field, false, '2026-12-03T10:00:00Z');
});

afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('recordStorage.tenant', () => {
  it('gives the layout, the counts ordered by key and the open fields oldest first', async () => {
    const res = await call(tenantId);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const out = res.data as Out;
    expect(out.records).toBe('legacy');
    expect(out.types).toEqual([
      { typeId: COMPANY, key: 'company', count: 7, countedAt: '2026-12-01T10:00:00.000Z' },
      {
        typeId: ACCOUNT,
        key: 'x_account',
        count: 12_000_000_000,
        countedAt: '2026-12-01T11:00:00.000Z',
      },
      { typeId: GONE, key: null, count: 3, countedAt: '2026-12-01T12:00:00.000Z' },
    ]);
    // The field that is ready is not listed.
    expect(out.filling).toEqual([
      { typeId: ACCOUNT, fieldId: FIELD_A, createdAt: '2026-12-01T09:00:00.000Z' },
      { typeId: COMPANY, fieldId: FIELD_B, createdAt: '2026-12-02T10:00:00.000Z' },
    ]);
  });

  it('shows the layout of the tenant it is asked about', async () => {
    await setLayout(tenantId, 'copying');
    expect(((await call(tenantId)).data as Out).records).toBe('copying');
    expect(((await call(otherId)).data as Out).records).toBe('split');
  });

  it('never shows the rows of another tenant, and lists a tenant without rows as empty', async () => {
    const mine = (await call(tenantId)).data as Out;
    expect(JSON.stringify(mine)).not.toContain('987654');
    const empty = await createTestTenant();
    tenants.push(empty.tenantId);
    expect((await call(empty.tenantId)).data).toEqual({
      records: 'split',
      types: [],
      filling: [],
    });
    const other = (await call(otherId)).data as Out;
    expect(other.types).toHaveLength(1);
    expect(other.types[0]).toMatchObject({ key: null, count: 987_654 });
    expect(other.filling).toHaveLength(1);
  });

  it('answers NOT_FOUND for an unknown tenant and refuses an id that is not a UUID', async () => {
    expect((await call(newId())).status).toBe(404);
    expect((await call('x')).status).toBe(422);
  });

  it('lets support read and refuses a role without tenants.read', async () => {
    const support = await signInStaff('support');
    expect((await call(tenantId, support.cookie)).status).toBe(200);
    const without = adminTestApp({
      session: { staffId: 'staff-1', roleKey: 'nobody', secondFactor: true },
      rolePermissions: () => ['usage.read'],
    });
    expect((await without.call('recordStorage.tenant', { tenantId })).status).toBe(403);
  });

  it("writes nothing but the tenant's staff access row (T12GS02): no staff audit row", async () => {
    const auditBefore = (await asMigrator(tenantId, 'select id from tenant.audit_log')) as {
      id: string;
    }[];
    await call(tenantId);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.staff_audit where staff_id = $1 and action = $2', [
        owner.staffId,
        'recordStorage.tenant',
      ]),
    );
    expect(rows).toHaveLength(0);
    const auditAfter = (await asMigrator(tenantId, 'select id, action from tenant.audit_log')) as {
      id: string;
      action: string;
    }[];
    // One row more, the log of this staff read; nothing else changed.
    expect(auditAfter).toHaveLength(auditBefore.length + 1);
    const known = new Set(auditBefore.map((r) => r.id));
    expect(auditAfter.filter((r) => !known.has(r.id)).map((r) => r.action)).toEqual([
      'staff_access.storage_read',
    ]);
  });
});
