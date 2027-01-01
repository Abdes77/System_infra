// The shared audit log reader of logs.ts (T12GS03b, docs/design/part-12.md 2.28): one page of a
// tenant's audit log over both tables, newest first by (at, id), with the filters of both
// `audit.list` procedures (staffOnly and actorUserId included), the same rows for the client and
// the admin role, never another tenant's; the staff names of a page from the tenant's own rows;
// the id window computed in TypeScript (no `tenant_fn` in the statement). Runs in both flag states.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  type AuditPageFilter,
  auditDateOf,
  auditListQuery,
  auditRowStaffNames,
  auditStaffNames,
  decodeAuditCursor,
  getTenantDb,
  readAuditPage,
  uuid7Floor,
} from '../../src/index.ts';
import { createTestTenant, purgeTenant, withConn } from '../../src/testing.ts';
import type { AuditName } from './support.ts';

const AT = '2026-06-15T10:00:00.123456Z';
const DAY = 86_400_000;

interface Seed {
  table: AuditName;
  id?: string;
  at?: string;
  action?: string;
  kind?: string;
  user?: string | null;
  staff?: string | null;
  detail?: unknown;
}

/** A UUID version 7 made at `at`, as `newId()` makes them then (the id window relies on it). */
const idAt = (at: string): string => {
  const tail = newId();
  return `${uuid7Floor(Date.parse(at)).slice(0, 14)}${tail.slice(14)}`;
};

/** Inserts audit rows of `t` as the migrator; returns their ids. */
async function seed(t: TestTenant, rows: Seed[]): Promise<string[]> {
  return withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const ids: string[] = [];
    for (const r of rows) {
      const id = r.id ?? (r.at ? idAt(r.at) : newId());
      await c.query(
        `insert into ${r.table} (tenant_id, id, at, actor_user_id, actor_staff_id, action,
           object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, $3::timestamptz, $4::uuid, $5::uuid, $6, $7, $2, $8::jsonb, 'r')`,
        [
          t.tenantId,
          id,
          r.at ?? AT,
          r.user ?? null,
          r.staff ?? null,
          r.action ?? 'reader.test',
          r.kind ?? 'thing',
          JSON.stringify(r.detail ?? {}),
        ],
      );
      ids.push(id);
    }
    await c.query('commit');
    return ids;
  });
}

async function staffAccessRow(t: TestTenant, staffId: string, name: string, startedAt: string) {
  await withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(
      `insert into tenant.staff_access
         (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7::timestamptz, $7::timestamptz + interval '1 hour')`,
      [t.tenantId, newId(), newId(), staffId, name, newId(), startedAt],
    );
    await c.query('commit');
  });
}

/** Every page of the reader as `role`, `limit` rows each. */
async function walk(
  t: TestTenant,
  role: 'client' | 'admin',
  filter: AuditPageFilter,
  limit: number,
): Promise<string[]> {
  const db = getTenantDb(t.tenantId, role);
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 50; i++) {
    const position = cursor === null ? null : decodeAuditCursor(cursor);
    const page = await db.read((tx) => readAuditPage(tx, filter, position, limit));
    expect(page.rows.length).toBeLessThanOrEqual(limit);
    seen.push(...page.rows.map((r) => r.id));
    cursor = page.nextCursor;
    if (cursor === null) break;
  }
  return seen;
}

let a: TestTenant;
let b: TestTenant;
const user = newId();
const otherUser = newId();
const staff = newId();
const fallbackStaff = newId();
const namelessStaff = newId();
let equalAt: string[];
let all: { id: string; at: number }[];

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  // Five rows of one instant across both tables, so only the id orders them.
  equalAt = await seed(a, [
    { table: 'tenant.audit_log', user },
    { table: 'tenant.audit_log_v2', user },
    { table: 'tenant.audit_log', user: otherUser },
    { table: 'tenant.audit_log_v2', user },
    { table: 'tenant.audit_log_v2', staff, user },
  ]);
  await seed(a, [
    {
      table: 'tenant.audit_log_v2',
      at: '2026-06-10T00:00:00Z',
      action: 'staff_access.config_read',
      kind: 'tenant',
      staff,
      detail: { procedure: 'tenantConfig.draftGet', staffName: 'Kim Older' },
    },
    {
      table: 'tenant.audit_log',
      at: '2026-06-12T00:00:00Z',
      action: 'staff_access.config_write',
      kind: 'tenant',
      staff,
      detail: { procedure: 'tenantConfig.draftApply', staffName: 'Kim Newer' },
    },
    // Newer, but its detail has no name: not the source of the name.
    {
      table: 'tenant.audit_log_v2',
      at: '2026-06-14T00:00:00Z',
      action: 'staff_access.export',
      kind: 'tenant',
      staff,
      detail: { procedure: 'tenants.export' },
    },
    { table: 'tenant.audit_log_v2', at: '2026-06-13T00:00:00Z', action: 'config.x', staff },
    { table: 'tenant.audit_log_v2', at: '2026-06-13T00:00:00Z', staff: fallbackStaff },
    { table: 'tenant.audit_log_v2', at: '2026-06-13T00:00:00Z', staff: namelessStaff },
  ]);
  await staffAccessRow(a, fallbackStaff, 'Lee Support', '2026-06-01T00:00:00Z');
  await staffAccessRow(a, fallbackStaff, 'Lee Newest', '2026-06-02T00:00:00Z');
  // Tenant B: the same staff ids with newer names, and rows of the same instant.
  await seed(b, [
    {
      table: 'tenant.audit_log_v2',
      at: '2026-06-20T00:00:00Z',
      action: 'staff_access.audit_read',
      kind: 'tenant',
      staff,
      detail: { staffName: 'B name' },
    },
    { table: 'tenant.audit_log_v2', user, staff: namelessStaff },
  ]);
  await staffAccessRow(b, namelessStaff, 'B support', '2026-06-21T00:00:00Z');
  all = (
    await withConn('migrator', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const rows = await c.query<{ id: string; at: Date }>(
        `select id::text as id, at from tenant.audit_log_v2 where tenant_id = $1
         union all select id::text, at from tenant.audit_log where tenant_id = $1`,
        [a.tenantId],
      );
      await c.query('commit');
      return rows;
    })
  ).map((r) => ({ id: r.id, at: new Date(r.at).getTime() }));
}, 60_000);

afterAll(async () => {
  await purgeTenant(a.tenantId);
  await purgeTenant(b.tenantId);
});

const newestFirst = (rows: { id: string; at: number }[]) =>
  [...rows].sort((x, y) => y.at - x.at || (x.id < y.id ? 1 : -1)).map((r) => r.id);

describe('readAuditPage', () => {
  it('pages over rows of one instant without repeating or skipping, the same for both roles', async () => {
    const expected = newestFirst(all);
    for (const role of ['client', 'admin'] as const) {
      for (const limit of [1, 2, 3]) {
        expect(await walk(a, role, {}, limit), `${role} ${limit}`).toEqual(expected);
      }
    }
    // The five rows of one instant are consecutive, by id descending.
    const at = expected.filter((id) => equalAt.includes(id));
    expect(at).toEqual([...equalAt].sort().reverse());
  });

  it('filters by actorUserId, staffOnly, action, objectKind and time', async () => {
    const ids = (filter: AuditPageFilter) => walk(a, 'client', filter, 100);
    expect((await ids({ actorUserId: user })).sort()).toEqual(
      [equalAt[0], equalAt[1], equalAt[3], equalAt[4]].sort(),
    );
    const staffRows = await ids({ staffOnly: true });
    expect(staffRows).toHaveLength(7);
    expect(staffRows).toContain(equalAt[4]);
    expect(staffRows).not.toContain(equalAt[0]);
    expect(await ids({ staffOnly: true, actorUserId: user })).toEqual([equalAt[4]]);
    expect(await ids({ action: 'staff_access.config_write' })).toHaveLength(1);
    expect(await ids({ objectKind: 'tenant' })).toHaveLength(3);
    // The rows of 2026-06-12 to 2026-06-14 (inclusive), their ids made at their times.
    const window = await ids({ from: '2026-06-12T00:00:00Z', to: '2026-06-14T00:00:00Z' });
    expect(window).toHaveLength(5);
    expect(await ids({ from: '2026-06-15T10:00:00.123456Z' })).toHaveLength(5);
    expect(await ids({ to: '2026-06-09T23:59:59Z' })).toEqual([]);
    // `to` takes in its whole millisecond: a row stored at .500700 is kept by `to` .500 (the time
    // a reader prints for it), not by .499.
    const [micro] = await seed(a, [
      { table: 'tenant.audit_log_v2', at: '2026-05-20T08:00:00.500700Z', action: 'reader.micro' },
    ]);
    const micros = (from: string, to: string) => ids({ action: 'reader.micro', from, to });
    expect(await micros('2026-05-20T08:00:00.500Z', '2026-05-20T08:00:00.500Z')).toEqual([micro]);
    expect(await micros('2026-05-20T08:00:00Z', '2026-05-20T08:00:00.499Z')).toEqual([]);
    expect(await micros('2026-05-20T08:00:00.501Z', '2026-05-20T09:00:00Z')).toEqual([]);
    // A row whose id is no version 7 (copied by the switch) is found by its time alone.
    const [copied] = await seed(a, [
      { table: 'tenant.audit_log', id: crypto.randomUUID(), at: '2026-05-01T00:00:00Z' },
    ]);
    expect(await ids({ from: '2026-04-30T00:00:00Z', to: '2026-05-02T00:00:00Z' })).toEqual([
      copied,
    ]);
    // B's rows of the same user are never A's.
    const ofB = await walk(b, 'client', { actorUserId: user }, 100);
    expect(ofB).toHaveLength(1);
    expect(all.map((r) => r.id)).not.toContain(ofB[0]);
  });

  it('builds its id window in TypeScript: no tenant_fn in the statement', () => {
    const q = auditListQuery(
      a.tenantId,
      { from: '2026-03-10T00:00:00Z', to: '2026-03-11T00:00:00Z', staffOnly: true },
      null,
      10,
    );
    expect(q.text).not.toMatch(/tenant_fn|uuid7_floor/);
    expect(q.text).toContain('a.actor_staff_id is not null');
    expect(q.params).toContain(uuid7Floor(Date.parse('2026-03-10T00:00:00Z') - DAY));
    expect(q.params).toContain(uuid7Floor(Date.parse('2026-03-11T00:00:00Z') + DAY));
    expect(() => auditListQuery(a.tenantId, { from: 'nope' }, null, 10)).toThrow(TypeError);
  });

  it('reads cursors and dates strictly', async () => {
    expect(decodeAuditCursor('nope')).toBeNull();
    expect(decodeAuditCursor(Buffer.from('["x","y"]').toString('base64url'))).toBeNull();
    const id = newId();
    const good = Buffer.from(JSON.stringify([AT, id])).toString('base64url');
    expect(decodeAuditCursor(good)).toEqual({ at: AT, id });
    const at = (text: string) =>
      decodeAuditCursor(Buffer.from(JSON.stringify([text, id])).toString('base64url'));
    // As the database prints it, in any session time zone; and the database reads each of them.
    const taken = [
      '2026-03-03 03:03:03.333333+00',
      '2024-02-29 23:59:59-03:30',
      '1890-01-01 00:00:00+14:59:59',
      '0001-01-01T00:00:00-14:59:59',
      '9999-12-31T23:59:59.999999Z',
    ];
    for (const text of taken) expect(at(text), text).toEqual({ at: text, id });
    const read = await withConn('migrator', a.target, (c) =>
      c.query('select t::timestamptz::text from unnest($1::text[]) t', [taken]),
    );
    expect(read).toHaveLength(taken.length);
    // Times PostgreSQL refuses, most of which `Date.parse` takes.
    for (const text of [
      '1 Jan 2026 (\0)',
      '2026-01-01 00:00:00+00 (x)',
      '2026-02-30 00:00:00+00',
      '2026-13-01 00:00:00+00',
      '0000-01-01 00:00:00+00',
      '+012026-01-01T00:00:00Z',
      // Zones without their colons: PostgreSQL reads `+053020` as 530 hours.
      '2026-01-01 00:00:00+053020',
      '2026-01-01 00:00:00+05:3020',
      '2026-01-01 00:00:00+0530:20',
    ]) {
      expect(at(text), text).toBeNull();
    }
    expect(auditDateOf('2026-01-01')).toBe(Date.parse('2026-01-01'));
    expect(auditDateOf('yesterday-ish')).toBeNull();
    expect(auditDateOf('+012000-01-01T00:00:00Z')).toBeNull();
  });
});

describe('auditStaffNames', () => {
  it('names each staff id from the tenant own rows: newest named staff_access row, then staff_access, else none', async () => {
    for (const role of ['client', 'admin'] as const) {
      const names = await getTenantDb(a.tenantId, role).read((tx) =>
        auditStaffNames(tx, [staff, fallbackStaff, namelessStaff, staff, 'not-an-id']),
      );
      expect(Object.fromEntries(names), role).toEqual({
        [staff]: 'Kim Newer',
        [fallbackStaff]: 'Lee Newest',
      });
    }
    const none = await getTenantDb(a.tenantId).read((tx) => auditStaffNames(tx, []));
    expect(none.size).toBe(0);
  });

  it('names the writer of each row by the id of the row, and of no row of another tenant', async () => {
    const ids = await seed(a, [
      { table: 'tenant.audit_log', staff },
      { table: 'tenant.audit_log_v2', staff: fallbackStaff },
      { table: 'tenant.audit_log_v2', staff: namelessStaff },
      { table: 'tenant.audit_log_v2', user },
    ]);
    const [ofB] = await seed(b, [{ table: 'tenant.audit_log_v2', staff }]);
    const names = await getTenantDb(a.tenantId).read((tx) =>
      auditRowStaffNames(tx, [...ids, ofB as string, newId()]),
    );
    expect(Object.fromEntries(names)).toEqual({
      [ids[0] as string]: 'Kim Newer',
      [ids[1] as string]: 'Lee Newest',
    });
    const none = await getTenantDb(a.tenantId).read((tx) => auditRowStaffNames(tx, []));
    expect(none.size).toBe(0);
  });
});
