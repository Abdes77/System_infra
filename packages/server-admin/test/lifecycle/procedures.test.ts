// The `lifecycle.*` staff procedures (docs/design/part-11.md 2.12, 2.17, 4.6). T11FS06: `retention`
// and `setRetention` through the staff API with a fake staff session of a seeded role (the real permission
// table): the defaults, the pending deletion, the refusals, the cancel of a waiting automatic
// deletion (`extended`) and the move of one, `expires_at` of the retained files moved, the staff
// audit row, and support reading but not writing. T11FS10: the lists with their paging and cursor
// errors, the cancel rules, the certificate, the link of a retained file, the audit rows, and support
// refused every write and link. The export's link is in export.test.ts.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { localOpsStore, OPS_LOCAL_PATH } from '../../src/lifecycle/ops-store.ts';
import { clearStaffRoleCache, tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp, useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  giveBillingUser,
  setAutoDelete,
  stubStores,
  unique,
  useFakeInbox,
} from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
useOwnDatabase();
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

useFakeInbox();

const DAY = 86_400_000;
const tenants: string[] = [];
/** Deleted tenants a certificate was planted for. */
const certified: string[] = [];
/** The start of the database ids of this file's archive runs. */
const RUNS = unique('t11fs10');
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
  await sql('delete from platform.deletion_certificates where tenant_id = any($1::uuid[])', [
    certified,
  ]);
  await sql('delete from platform.archive_runs where database_id like $1', [`${RUNS}%`]);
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

/**
 * The automatic deletion of a tenant closed 83 or more days ago, made by the hourly part: the tenant
 * has the key and a person who can be told.
 */
async function automaticDeletion(tenantId: string): Promise<string> {
  await setAutoDelete(tenantId);
  await giveBillingUser(tenantId);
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
      closedKeepDays: 90,
      auditKeepYears: 7,
      deleteAt: null,
      pending: null,
    });
  });

  it('answers the day of a closed tenant and its waiting deletion; 404 and 422 otherwise', async () => {
    const t = await tenant(85);
    const opId = await automaticDeletion(t.id);
    const res = await owner.call('lifecycle.retention', { tenantId: t.id });
    const answer = res.data as Retention;
    expect(answer.deleteAt).toBe(plus(t.closedAt as Date, 90));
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
    const t = await tenant(85);
    const opId = await automaticDeletion(t.id);
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 120,
      reason: 'the tenant asked for more time',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      closedKeepDays: 120,
      auditKeepYears: 7,
      deleteAt: plus(t.closedAt as Date, 120),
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
      previous: { closedKeepDays: 90, auditKeepYears: 7 },
      extendedOperationId: opId,
    });
  });

  it('moves a waiting deletion whose new day is within 7 days, never sooner than 7 days after its notice', async () => {
    const t = await tenant(85);
    const opId = await automaticDeletion(t.id);
    // Told 3 days ago (planted).
    await sql(
      "update platform.tenant_operations set notice_sent_at = now() - interval '3 days' where id = $1::uuid",
      [opId],
    );
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      closedKeepDays: 91,
      reason: 'one more day',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const answer = res.data as Retention;
    expect(answer.deleteAt).toBe(plus(t.closedAt as Date, 91));
    expect(answer.pending?.id).toBe(opId);
    // The new day (6 days from now) is later than 7 days after the notice (4 days from now).
    expect((await opRow(opId))?.not_before).toBe(plus(t.closedAt as Date, 91));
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

  /** Everything a refused call may not have touched. */
  const standing = async (tenantId: string) => ({
    row: await sql('select * from platform.tenant_retention where tenant_id = $1::uuid', [
      tenantId,
    ]),
    operations: await sql(
      'select * from platform.tenant_operations where tenant_id = $1::uuid order by id',
      [tenantId],
    ),
    audit: await sql('select id::text as id from platform.staff_audit where target = $1', [
      `tenant:${tenantId}`,
    ]),
  });
  const setDays = (tenantId: string, closedKeepDays: number) =>
    owner.call('lifecycle.setRetention', { tenantId, closedKeepDays, reason: 'asked' });
  const storedDays = async (tenantId: string) =>
    (
      await sql<{ closed_keep_days: number }>(
        'select closed_keep_days from platform.tenant_retention where tenant_id = $1::uuid',
        [tenantId],
      )
    )[0]?.closed_keep_days;

  it('refuses a former customer less than 90 days and changes nothing by it; 90 and 400 are taken', async () => {
    const t = await tenant(85);
    const opId = await automaticDeletion(t.id);
    for (const first of [true, false]) {
      const before = await standing(t.id);
      expect(before.row).toHaveLength(first ? 0 : 1);
      for (const days of [60, 89]) {
        const res = await setDays(t.id, days);
        expect(res.status, JSON.stringify(res.data)).toBe(422);
        expect((res.data as { data: unknown }).data).toEqual({
          issues: [{ path: 'closedKeepDays', code: 'too_small' }],
        });
      }
      expect(await standing(t.id)).toEqual(before);
      // The day it has: the deletion that waits stays, no sooner than 7 days after its notice.
      expect((await setDays(t.id, 90)).data).toMatchObject({
        closedKeepDays: 90,
        deleteAt: plus(t.closedAt as Date, 90),
        pending: { id: opId, state: 'queued' },
      });
    }
    expect((await setDays(t.id, 400)).data).toMatchObject({
      closedKeepDays: 400,
      deleteAt: plus(t.closedAt as Date, 400),
      pending: null,
    });
    expect(await opRow(opId)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
  });

  it('takes 30 days for a trial that never paid', async () => {
    const t = await tenant(3);
    await sql(
      `insert into platform.tenant_billing (tenant_id, trial_ends_at)
       values ($1::uuid, now() - interval '40 days')`,
      [t.id],
    );
    expect((await setDays(t.id, 29)).status).toBe(422);
    const res = await setDays(t.id, 30);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ closedKeepDays: 30, deleteAt: plus(t.closedAt as Date, 30) });
    expect((await setDays(t.id, 45)).data).toMatchObject({ closedKeepDays: 45 });
  });

  it('leaves the days alone when only the years change', async () => {
    const [chosen, none] = [await tenant(3), await tenant(3)];
    expect((await setDays(chosen.id, 400)).status).toBe(200);
    for (const [t, days] of [
      [chosen, 400],
      [none, 90],
    ] as const) {
      const res = await owner.call('lifecycle.setRetention', {
        tenantId: t.id,
        auditKeepYears: 9,
        reason: 'years only',
      });
      expect(res.data).toMatchObject({
        closedKeepDays: days,
        auditKeepYears: 9,
        deleteAt: plus(t.closedAt as Date, days),
      });
    }
    expect(await storedDays(chosen.id)).toBe(400);
    // And the years when only the days do.
    expect((await setDays(chosen.id, 120)).data).toMatchObject({
      closedKeepDays: 120,
      auditKeepYears: 9,
    });
  });

  it('moves or ends the waiting deletion of a workspace that is shut because its subscription ended', async () => {
    const t = await tenant(null);
    const end = new Date(Math.floor(Date.now() / 1000) * 1000 - 88 * DAY);
    await sql(
      `insert into auth.organization (id, name, slug, created_at) values ($1::uuid, 'E', $1::text, now())`,
      [t.id],
    );
    await sql(
      `insert into auth.subscription (id, plan, reference_id, status, period_end, ended_at)
       values ($1::uuid, 'standard', $2::uuid, 'canceled', $3, $3)`,
      [newId(), t.id, end.toISOString()],
    );
    await giveBillingUser(t.id);
    const opId = await operation(t.id, 'delete', 'queued');
    await sql(
      `update platform.tenant_operations set reason = 'automatic', notice_sent_at = now() - interval '6 days'
        where id = $1::uuid`,
      [opId],
    );
    const moved = await setDays(t.id, 92);
    expect(moved.data).toMatchObject({ closedKeepDays: 92, deleteAt: plus(end, 92) });
    expect(await opRow(opId)).toMatchObject({ state: 'queued', not_before: plus(end, 92) });
    expect((await setDays(t.id, 120)).data).toMatchObject({ pending: null });
    expect(await opRow(opId)).toMatchObject({ state: 'cancelled', error_code: 'extended' });
  });

  it('moves expires_at of the retained files not yet removed when the years change', async () => {
    const t = await tenant(null);
    const kept = newId();
    const removed = newId();
    // Posted documents: their years count from a day of their own.
    const counted = newId();
    for (const [id, gone, from] of [
      [kept, false, null],
      [removed, true, null],
      [counted, false, '2027-01-01T00:00:00Z'],
    ] as const) {
      await sql(
        `insert into platform.retained_archives
           (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
            expires_at, removed_at, counted_from)
         values ($1::uuid, $2::uuid, $6, 'deletion', $3, '2025-03-01T00:00:00Z',
                 '2025-04-01T00:00:00Z', 1, 1, 'x', '2032-04-01T00:00:00Z',
                 case when $4 then now() end, $5::timestamptz)`,
        [
          id,
          t.id,
          `retained/${t.id}/audit/2025-03-${id}.jsonl.gz`,
          gone,
          from,
          from ? 'documents' : 'audit',
        ],
      );
    }
    const res = await owner.call('lifecycle.setRetention', {
      tenantId: t.id,
      auditKeepYears: 10,
      reason: 'kept longer on request',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ closedKeepDays: 90, auditKeepYears: 10 });
    const rows = await sql<{ id: string; expires_at: string }>(
      `select id::text as id,
              to_char(expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as expires_at
         from platform.retained_archives where tenant_id = $1::uuid order by expires_at`,
      [t.id],
    );
    expect(Object.fromEntries(rows.map((r) => [r.id, r.expires_at]))).toEqual({
      [kept]: '2035-04-01T00:00:00Z',
      [removed]: '2032-04-01T00:00:00Z',
      [counted]: '2037-01-01T00:00:00Z',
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

// ---- T11FS10: the operations, their cancel, the certificate, the retained files, the runs ----

type Page<T> = { items: T[]; nextCursor: string | null };
type Item = Record<string, unknown> & { id: string };

/** An operation of `tenantId` as the database would hold it. */
async function operation(
  tenantId: string,
  kind: 'delete' | 'export',
  state: string,
  createdAt = new Date().toISOString(),
): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_operations (id, tenant_id, kind, state, reason, created_at)
     values ($1::uuid, $2::uuid, $3, $4, 'planted', $5::timestamptz)`,
    [id, tenantId, kind, state, createdAt],
  );
  return id;
}

/** A retained file's row; month 1 to 12 of 2025. */
async function retainedRow(tenantId: string, month: number, removed = false, kind = 'audit') {
  const id = newId();
  const mm = String(month).padStart(2, '0');
  const end = kind === 'documentfiles' ? 'tar.gz' : 'jsonl.gz';
  const key = `retained/${tenantId}/${kind}/2025-${mm}-${id}.${end}`;
  await sql(
    `insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
        expires_at, removed_at)
     values ($1::uuid, $2::uuid, $6, 'archive', $3, $4::timestamptz,
             $4::timestamptz + interval '1 month', 12, 345, 'x', '2033-01-01T00:00:00Z',
             case when $5 then now() end)`,
    [id, tenantId, key, `2025-${mm}-01T00:00:00Z`, removed, kind],
  );
  return { id, key };
}

const auditOf = (staffId: string, tenantId: string) =>
  sql<{ action: string; detail: Record<string, unknown> }>(
    `select action, detail from platform.staff_audit
      where staff_id = $1::uuid and target = $2 order by at, id`,
    [staffId, `tenant:${tenantId}`],
  );

const encoded = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

/** Cursors no list wrote: not base64url, no position, times and ids PostgreSQL would refuse. */
const BAD_CURSORS = [
  '',
  'not a cursor!',
  encoded('nothing'),
  encoded('2026-01-01T00:00:00.000000Z|x'),
  encoded(`2026-02-30T00:00:00.000000Z|${newId()}`),
  encoded(`0000-01-01T00:00:00.000000Z|${newId()}`),
  encoded(`2026-01-01T00:00:00.000000Z|${newId()}|more`),
  encoded('2026-01-01T00:00:00.000000Z|main/part\u0000'),
];

async function expectBadCursors(path: string, input: Record<string, unknown>) {
  for (const cursor of BAD_CURSORS) {
    const res = await owner.call(path, { ...input, cursor });
    expect(res.status, `${path} ${cursor}: ${JSON.stringify(res.data)}`).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
    });
  }
  // The contract's own bounds: refused before the handler, as every malformed input.
  for (const limit of [0, 101]) {
    expect((await owner.call(path, { ...input, limit })).status, `${path} ${limit}`).toBe(400);
  }
}

describe('lifecycle.operations', () => {
  it('lists newest first in pages, also within one instant, with its filters', async () => {
    const t = await tenant(null);
    const other = await tenant(null);
    // Four at the same microsecond, so only the id orders them, and one before.
    const at = '2026-03-01T10:00:00.123456Z';
    const same: string[] = [];
    for (const state of ['done', 'failed', 'cancelled', 'queued']) {
      same.push(await operation(t.id, 'export', state, at));
    }
    const older = await operation(t.id, 'delete', 'done', '2026-03-01T10:00:00.123455Z');
    const foreign = await operation(other.id, 'export', 'done', '2026-02-01T00:00:00Z');
    const expected = [...same.sort().reverse(), older];

    const got: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await owner.call('lifecycle.operations', {
        tenantId: t.id,
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as Page<Item>;
      got.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(got).toEqual(expected);
    expect(pages).toBe(3);

    const ids = async (input: Record<string, unknown>) =>
      ((await owner.call('lifecycle.operations', input)).data as Page<Item>).items.map((i) => i.id);
    expect(await ids({ tenantId: t.id, kind: 'delete' })).toEqual([older]);
    expect(await ids({ tenantId: t.id, state: 'queued', kind: 'export' })).toHaveLength(1);
    expect(await ids({ tenantId: newId() })).toEqual([]);
    // Without a tenant: every tenant's.
    const all = await ids({
      limit: 100,
      cursor: encoded(`2026-03-01T10:00:01.000000Z|${newId()}`),
    });
    expect(all).toEqual(expect.arrayContaining([...expected, foreign]));

    // The cursor of one tenant's list, given for another tenant, reaches only that tenant's rows.
    const first = await owner.call('lifecycle.operations', { tenantId: t.id, limit: 1 });
    const crossed = await ids({
      tenantId: other.id,
      cursor: (first.data as Page<Item>).nextCursor as string,
    });
    expect(crossed).toEqual([foreign]);
  });

  it('answers an Operation without its cursor or lease; refuses bad ids, cursors and limits', async () => {
    const t = await tenant(null);
    const id = await operation(t.id, 'export', 'queued');
    await sql(
      `update platform.tenant_operations set cursor = '{"after":"secret-key"}' where id = $1`,
      [id],
    );
    const res = await owner.call('lifecycle.operations', { tenantId: t.id });
    const [item] = (res.data as Page<Item>).items;
    expect(Object.keys(item as Item).sort()).toEqual(
      [
        'id',
        'tenantId',
        'kind',
        'state',
        'requestedBy',
        'reason',
        'notBefore',
        'progress',
        'result',
        'errorCode',
        'createdAt',
        'startedAt',
        'finishedAt',
      ].sort(),
    );
    expect(JSON.stringify(res.data)).not.toContain('secret-key');
    expect((await owner.call('lifecycle.operations', { tenantId: 'x' })).status).toBe(422);
    await expectBadCursors('lifecycle.operations', {});
  });
});

describe('lifecycle.cancel', () => {
  it('cancels a queued deletion or export and a running export, each with its audit row', async () => {
    const t = await tenant(null);
    const reason = `asked by phone ${'r'.repeat(300)}`;
    const cancelled: string[] = [];
    for (const [kind, state] of [
      ['delete', 'queued'],
      ['export', 'queued'],
      ['export', 'running'],
    ] as const) {
      const id = await operation(t.id, kind, state);
      const res = await owner.call('lifecycle.cancel', { operationId: id, reason });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toMatchObject({
        id,
        tenantId: t.id,
        kind,
        state: 'cancelled',
        errorCode: 'staff',
      });
      cancelled.push(id);
    }
    const audit = await auditOf(OWNER_ID, t.id);
    expect(audit.map((a) => a.action)).toEqual(Array(3).fill('lifecycle.cancel'));
    expect(audit.map((a) => a.detail.operationId).sort()).toEqual(cancelled.sort());
    expect(audit.every((a) => a.detail.reason === reason)).toBe(true);
    // The running export still owes its cleanup: its lease is kept for the tick.
    const [owed] = await sql<{ n: number }>(
      `select count(*)::int as n from platform.tenant_operations
        where tenant_id = $1::uuid and lease_until is not null`,
      [t.id],
    );
    expect(owed?.n).toBe(1);
  });

  it('refuses a running deletion, ended operations, unknown ids and a missing reason, unaudited', async () => {
    const t = await tenant(3);
    for (const [kind, state] of [
      ['delete', 'running'],
      ['delete', 'done'],
      ['export', 'done'],
      ['export', 'failed'],
      ['export', 'cancelled'],
    ] as const) {
      const id = await operation(t.id, kind, state);
      const res = await owner.call('lifecycle.cancel', { operationId: id, reason: 'stop' });
      expect(res.status, `${kind} ${state}`).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'not_cancellable' } });
      expect((await opRow(id))?.state).toBe(state);
    }
    const queued = await operation(t.id, 'export', 'queued');
    for (const [input, issue] of [
      [
        { operationId: queued, reason: ' ' },
        { path: 'reason', code: 'required' },
      ],
      [
        { operationId: queued, reason: 'r'.repeat(501) },
        { path: 'reason', code: 'too_long' },
      ],
      [
        { operationId: 'x', reason: 'stop' },
        { path: 'operationId', code: 'invalid_id' },
      ],
    ] as const) {
      const res = await owner.call('lifecycle.cancel', input);
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({ data: { issues: [issue] } });
    }
    const unknown = await owner.call('lifecycle.cancel', { operationId: newId(), reason: 'stop' });
    expect(unknown.status).toBe(404);
    expect((await opRow(queued))?.state).toBe('queued');
    expect(await auditOf(OWNER_ID, t.id)).toEqual([]);
  });
});

describe('lifecycle.certificate', () => {
  it('answers the row in camelCase, NOT_FOUND without one', async () => {
    // The tenant itself is gone: no row of platform.tenants.
    const tenantId = newId();
    const operationId = newId();
    certified.push(tenantId);
    const retained = [{ key: `retained/${tenantId}/audit/a`, rows: 3, bytes: 40, sha256: 'ab' }];
    await sql(
      `insert into platform.deletion_certificates
         (tenant_id, operation_id, name, subdomain, closed_at, deleted_at, rows, files_removed,
          retained, stripe)
       values ($1::uuid, $2::uuid, 'Gone Ltd', 'gone', '2026-01-01T00:00:00Z',
               '2026-02-01T00:00:00Z', '{"records": 7}', 4, $3::text::jsonb,
               '{"customerId": null, "subscriptionIds": ["sub_1"]}')`,
      [tenantId, operationId, JSON.stringify(retained)],
    );
    const res = await owner.call('lifecycle.certificate', { tenantId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      tenantId,
      operationId,
      name: 'Gone Ltd',
      subdomain: 'gone',
      closedAt: '2026-01-01T00:00:00.000Z',
      deletedAt: '2026-02-01T00:00:00.000Z',
      rows: { records: 7 },
      filesRemoved: 4,
      retained,
      stripe: { customerId: null, subscriptionIds: ['sub_1'] },
    });
    expect((await owner.call('lifecycle.certificate', { tenantId: newId() })).status).toBe(404);
    expect((await owner.call('lifecycle.certificate', { tenantId: 'x' })).status).toBe(422);
  });
});

describe('lifecycle.archives and lifecycle.archiveLink', () => {
  it('lists a tenant’s files not removed, newest first in pages, never another tenant’s', async () => {
    const t = await tenant(null);
    const other = await tenant(null);
    const jan = await retainedRow(t.id, 1);
    const mar = await retainedRow(t.id, 3);
    const marToo = await retainedRow(t.id, 3);
    await retainedRow(t.id, 2, true);
    const foreign = await retainedRow(other.id, 1);
    const page = async (input: Record<string, unknown>) => {
      const res = await owner.call('lifecycle.archives', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Page<Item>;
    };
    const first = await page({ tenantId: t.id, limit: 1 });
    const rest = await page({ tenantId: t.id, cursor: first.nextCursor });
    expect([...first.items, ...rest.items].map((i) => i.id)).toEqual([
      ...[mar.id, marToo.id].sort().reverse(),
      jan.id,
    ]);
    expect(rest.nextCursor).toBeNull();
    expect(rest.items.at(-1)).toEqual({
      id: jan.id,
      kind: 'audit',
      source: 'archive',
      periodFrom: '2025-01-01T00:00:00.000Z',
      periodTo: '2025-02-01T00:00:00.000Z',
      rows: 12,
      bytes: 345,
      expiresAt: '2033-01-01T00:00:00.000Z',
    });
    const crossed = await page({ tenantId: other.id, cursor: first.nextCursor });
    expect(crossed.items.map((i) => i.id)).toEqual([foreign.id]);
    expect((await owner.call('lifecycle.archives', { tenantId: 'x' })).status).toBe(422);
    await expectBadCursors('lifecycle.archives', { tenantId: t.id });
  });

  it('links a file for 15 minutes, audited; NOT_FOUND once it is removed or missing', async () => {
    const stores = stubStores();
    try {
      const t = await tenant(null);
      const file = await retainedRow(t.id, 4);
      const link = () => owner.call('lifecycle.archiveLink', { archiveId: file.id });
      // The row without its file.
      expect((await link()).status).toBe(404);
      expect(await auditOf(OWNER_ID, t.id)).toEqual([]);

      const store = localOpsStore();
      const bytes = gzipSync('{"a":1}\n');
      const path = join(stores.opsDir, file.key);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
      const before = Date.now();
      const res = await link();
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const answer = res.data as { url: string; expiresAt: string };
      expect(Object.keys(answer).sort()).toEqual(['expiresAt', 'url']);
      const lasts = Date.parse(answer.expiresAt) - before;
      expect(lasts).toBeGreaterThan(14 * 60_000);
      expect(lasts).toBeLessThanOrEqual(15 * 60_000 + 1_000);
      expect(store?.openLink(answer.url.slice(OPS_LOCAL_PATH.length))).toEqual({
        key: file.key,
        fileName: `audit-2025-04-${file.id}.jsonl.gz`,
      });
      const audit = await auditOf(OWNER_ID, t.id);
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'lifecycle.archiveLink',
        detail: { archiveId: file.id },
      });
      expect(JSON.stringify(audit)).not.toContain(answer.url);

      await sql('update platform.retained_archives set removed_at = now() where id = $1', [
        file.id,
      ]);
      expect((await link()).status).toBe(404);
      expect((await owner.call('lifecycle.archiveLink', { archiveId: newId() })).status).toBe(404);
      expect((await owner.call('lifecycle.archiveLink', { archiveId: 'x' })).status).toBe(422);
      expect(await auditOf(OWNER_ID, t.id)).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
      rmSync(stores.opsDir, { recursive: true, force: true });
      rmSync(stores.objectsDir, { recursive: true, force: true });
    }
  });
});

describe('the kept documents of a tenant and their files', () => {
  it('are listed and linked as the audit log is, with an audit row each, and only with the permission', async () => {
    const stores = stubStores();
    // `support` reads the list and gets no link; a role without `audit.read` gets neither.
    const without = adminTestApp({
      session: { staffId: SUPPORT_ID, roleKey: 'support', secondFactor: true },
      rolePermissions: async () => ['tenants.read', 'billing.override'],
    });
    try {
      const t = await tenant(3);
      for (const kind of ['documents', 'documentfiles']) {
        const file = await retainedRow(t.id, 6, false, kind);
        const bytes = gzipSync(`the ${kind}`);
        const path = join(stores.opsDir, file.key);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, bytes);

        const list = await owner.call('lifecycle.archives', { tenantId: t.id });
        expect((list.data as Page<Item>).items).toContainEqual(
          expect.objectContaining({ id: file.id, kind, rows: 12 }),
        );
        for (const app of [support, without]) {
          const refused = await app.call('lifecycle.archiveLink', { archiveId: file.id });
          expect(refused.status).toBe(403);
          expect(JSON.stringify(refused.data)).not.toContain(OPS_LOCAL_PATH);
        }
        expect((await without.call('lifecycle.archives', { tenantId: t.id })).status).toBe(403);
        const link = await owner.call('lifecycle.archiveLink', { archiveId: file.id });
        expect(link.status, JSON.stringify(link.data)).toBe(200);
        const got = await owner.get((link.data as { url: string }).url);
        expect(got.status).toBe(200);
        expect(got.headers.get('content-disposition')).toContain(
          `${kind}-${file.key.split('/').at(-1)}`,
        );
        expect(Buffer.from(await got.arrayBuffer())).toEqual(bytes);
        expect((await auditOf(OWNER_ID, t.id)).at(-1)).toMatchObject({
          action: 'lifecycle.archiveLink',
          detail: { archiveId: file.id },
        });
      }
      expect(await auditOf(OWNER_ID, t.id)).toHaveLength(2);
    } finally {
      vi.unstubAllEnvs();
      rmSync(stores.opsDir, { recursive: true, force: true });
      rmSync(stores.objectsDir, { recursive: true, force: true });
    }
  });
});

describe('lifecycle.archiveRuns', () => {
  it('lists the runs newest month first in pages, a copied one among them', async () => {
    // Months further ahead than any other file plants (alert-rules.test.ts goes up to 3697), so
    // this file's rows come first.
    const rows = [
      ['a', '4990-02-01', 'failed', 'unexpected_rows'],
      ['b', '4990-02-01', 'copied', null],
      ['a', '4990-01-01', 'done', null],
    ] as const;
    for (const [db, from, state, code] of rows) {
      await sql(
        `insert into platform.archive_runs
           (database_id, part, period_from, period_to, state, error_code, finished_at)
         values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 month', $4, $5,
                 case when $4 <> 'copied' then '4990-05-01T00:00:00Z'::timestamptz end)`,
        [`${RUNS}_${db}`, `tenant_time.p_${from.slice(0, 7)}`, `${from}T00:00:00Z`, state, code],
      );
    }
    const page = async (input: Record<string, unknown>) => {
      const res = await owner.call('lifecycle.archiveRuns', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Page<Record<string, unknown>>;
    };
    const first = await page({ limit: 1 });
    expect(first.items).toEqual([
      {
        databaseId: `${RUNS}_b`,
        part: 'tenant_time.p_4990-02',
        periodFrom: '4990-02-01T00:00:00.000Z',
        periodTo: '4990-03-01T00:00:00.000Z',
        state: 'copied',
        errorCode: null,
        finishedAt: null,
      },
    ]);
    const next = await page({ limit: 2, cursor: first.nextCursor });
    expect(next.items.map((r) => [r.databaseId, r.state, r.errorCode, r.finishedAt])).toEqual([
      [`${RUNS}_a`, 'failed', 'unexpected_rows', '4990-05-01T00:00:00.000Z'],
      [`${RUNS}_a`, 'done', null, '4990-05-01T00:00:00.000Z'],
    ]);
    await expectBadCursors('lifecycle.archiveRuns', {});
  });
});

describe('a lifecycle change whose audit row cannot be written', () => {
  it('does not cancel the operation and hands out no link', async () => {
    const unaudited = adminTestApp({
      session: { staffId: OWNER_ID, roleKey: 'owner', secondFactor: true },
      rolePermissions: tableRolePermissions(),
      audit: async () => {
        throw new Error('no audit row');
      },
    });
    const stores = stubStores();
    try {
      const t = await tenant(null);
      const running = await operation(t.id, 'export', 'running');
      const cancel = await unaudited.call('lifecycle.cancel', {
        operationId: running,
        reason: 'stop',
      });
      expect(cancel.status).toBe(500);
      expect((await opRow(running))?.state).toBe('running');

      const file = await retainedRow(t.id, 6);
      const path = join(stores.opsDir, file.key);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, gzipSync('{"a":1}\n'));
      const link = await unaudited.call('lifecycle.archiveLink', { archiveId: file.id });
      expect(link.status).toBe(500);
      expect(JSON.stringify(link.data)).not.toContain(OPS_LOCAL_PATH);
      // The same calls with the real writer succeed: only the audit row stopped them.
      expect((await owner.call('lifecycle.archiveLink', { archiveId: file.id })).status).toBe(200);
      expect(
        (await owner.call('lifecycle.cancel', { operationId: running, reason: 'stop' })).status,
      ).toBe(200);
      expect(await auditOf(OWNER_ID, t.id)).toHaveLength(2);
    } finally {
      vi.unstubAllEnvs();
      rmSync(stores.opsDir, { recursive: true, force: true });
      rmSync(stores.objectsDir, { recursive: true, force: true });
    }
  });
});

describe('the lifecycle procedures for support', () => {
  it('reads everything, leaves no audit row, and is refused every write and link', async () => {
    const t = await tenant(3);
    const queued = await operation(t.id, 'delete', 'queued');
    const exported = await operation(t.id, 'export', 'done');
    const file = await retainedRow(t.id, 5);
    for (const [path, input, status] of [
      ['lifecycle.operations', { tenantId: t.id }, 200],
      ['lifecycle.retention', { tenantId: t.id }, 200],
      ['lifecycle.certificate', { tenantId: t.id }, 404],
      ['lifecycle.archives', { tenantId: t.id }, 200],
      ['lifecycle.archiveRuns', {}, 200],
      ['lifecycle.cancel', { operationId: queued, reason: 'stop' }, 403],
      ['lifecycle.setRetention', { tenantId: t.id, reason: 'asked' }, 403],
      ['lifecycle.exportLink', { operationId: exported }, 403],
      ['lifecycle.archiveLink', { archiveId: file.id }, 403],
      ['tenants.export', { tenantId: t.id }, 403],
      ['tenants.delete', { tenantId: t.id, confirmSubdomain: 'x' }, 403],
    ] as const) {
      const res = await support.call(path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(status);
    }
    expect((await opRow(queued))?.state).toBe('queued');
    expect(
      await sql('select action from platform.staff_audit where staff_id = $1::uuid', [SUPPORT_ID]),
    ).toEqual([]);
  });
});
