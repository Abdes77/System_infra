// K1, the audit log track (T12GS04; autobuild/SPEC.md Q12.86, docs/design/part-12.md 5.2, the
// T12G line without the grant cases): what the track added, attacked from another tenant's side.
// A support hand-off of B redeemed on A's host, `platform_api.handoff_staff_allowed` asked from A,
// `audit.list` and the export of A with rows of both tenants present, the cut of hidden fields, and
// the staff touches that must stay in the log of the tenant they touched. Every "no row of B" first
// shows that B's rows exist. One person, A's admin, is a member of B too, so that only the tenant
// check can keep the two apart.
import './faults.ts';
import { createHash, randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminTestApp } from '../../../server-admin/src/testing.ts';
import { csvLine, parseCsv, restore } from '../../src/procedures/csv.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { cookieOf, unique } from '../contract/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A role of A: `manageMembers`, deals readable without their amount, no companies. */
const AUDITOR = newId();
const auditorRole = {
  id: AUDITOR,
  kind: 'role',
  key: 'x_auditor',
  rev: 1,
  body: {
    name: { en: 'Auditor' },
    grants: { manageMembers: true },
    rules: { [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } } },
  },
} as ConfigObject;

/** The role of B's owner, B's admin: `manageMembers` alone. */
const B_ADMIN = newId();
const bAdminRole = {
  id: B_ADMIN,
  kind: 'role',
  key: 'x_b_admin',
  rev: 1,
  body: { name: { en: 'Admin of B' }, grants: { manageMembers: true }, rules: {} },
} as ConfigObject;

const seedActor = { userId: null, staffId: null, requestId: 'k1-audit-seed' };
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
/** The action and object kind of the rows planted in both tenants; `ONLY_B` is in B alone. */
const PLANT = 'k1audit.plant';
const ONLY_B = 'k1audit.only_b';
const KIND = 'k1audit';
const B_MARK = `k1b-${unique('mark')}`;
const bOnlyUser = newId();
const bOnlyStaff = newId();

interface Item {
  id: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: Record<string, unknown>;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
  code?: string;
  data?: { issues: { path: string; code: string }[] };
}

let app: ReturnType<typeof testApp>;
/** Tenant A: the CRM workspace with the auditor role. */
let a: Workspace;
let auditor: Member;
/** Tenant B: its owner, and A's admin as a second member. */
let b: { tenantId: string; host: string };
let bOwner: TestSession;
let bShared: TestSession;
/** Every row of B's log, read by B's admin after the seed. */
let bRows: Item[];
/** B's support hand-off redeemed on B's own host: the hand-off shape the redeem accepts. */
let bSupportStaff: string;

const list = async (session: TestSession, host: string, input: Record<string, unknown> = {}) =>
  (await app.as(session, host).call('audit.list', input)) as { status: number; data: Page };

/** Every page of `filter`, `limit` rows each, as the session on the host. */
async function walk(
  session: TestSession,
  host: string,
  filter: Record<string, unknown> = {},
  limit = 100,
): Promise<Item[]> {
  const seen: Item[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 200; i++) {
    const res = await list(session, host, { ...filter, limit, ...(cursor ? { cursor } : {}) });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    seen.push(...res.data.items);
    cursor = res.data.nextCursor;
    if (!cursor) return seen;
  }
  throw new Error('audit.list: the pages do not end');
}

const walkA = (filter: Record<string, unknown> = {}, limit = 100, member = a.members.admin) =>
  walk(member.session, a.host, filter, limit);
const walkB = (filter: Record<string, unknown> = {}) => walk(bOwner, b.host, filter);

/** Runs `text` as the migrator in a committed transaction of the tenant (forced RLS binds it). */
async function asMigrator<T extends Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<T>(text, params);
    await c.query('commit');
    return rows;
  });
}

/**
 * Plants, in one tenant, rows of both log tables at instants of the last hour: `minutes` ago, so
 * that the rows of A and B interleave.
 */
async function plant(
  tenantId: string,
  rows: {
    minutes: number;
    action?: string;
    user?: string | null;
    staff?: string | null;
    object: string;
  }[],
): Promise<void> {
  for (const [i, r] of rows.entries()) {
    await asMigrator(
      tenantId,
      `insert into tenant.${i % 2 === 0 ? 'audit_log' : 'audit_log_v2'}
         (tenant_id, id, at, actor_user_id, actor_staff_id, action, object_kind, object_id, detail)
       values ($1::uuid, $2::uuid, $3::timestamptz, $4::uuid, $5::uuid, $6, $7, $8, $9::jsonb)`,
      [
        tenantId,
        newId(),
        new Date(Date.now() - r.minutes * 60_000).toISOString(),
        r.user ?? null,
        r.staff ?? null,
        r.action ?? PLANT,
        KIND,
        r.object,
        JSON.stringify({ note: r.object }),
      ],
    );
  }
}

/** A `support` hand-off written as the migrator, valid 60 s: its id and token. */
async function supportHandoff(tenantId: string, userId: string, staffId: string) {
  const token = randomBytes(32).toString('hex');
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
       values ($1, $2, 'support', $3, $4, $5, 'Bea Support', now() + interval '60 seconds')`,
      [id, sha256(token), userId, tenantId, staffId],
    ),
  );
  return { id, token };
}

const redeem = (token: string, host: string) =>
  app.as(null, host).get(`/api/handoff/redeem?token=${token}`);

/** The `tenant.staff_access` rows of a hand-off in one tenant. */
const accessOf = async (tenantId: string, handoffId: string) =>
  (
    await asMigrator(tenantId, 'select 1 from tenant.staff_access where handoff_id = $1::uuid', [
      handoffId,
    ])
  ).length;

const sessionsOf = async (handoffId: string) =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from auth.session where handoff_id = $1::uuid', [handoffId]),
    )
  ).length;

async function staffMember(): Promise<string> {
  return supportStaffMember(newId());
}

beforeAll(async () => {
  app = testApp();
  a = await crmWorkspace('standard', [auditorRole]);
  auditor = a.mover;
  await setUserRoles(a.db, seedActor, auditor.userId, [AUDITOR]);
  const owner = `${unique('k1aub')}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique('k1aub'),
    plan: 'standard',
    users: [owner, a.members.admin.email],
  });
  b = { tenantId: seeded.tenantId, host: seeded.host };
  const bDb = getTenantDb(b.tenantId);
  await commitVersion(bDb, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [bAdminRole] },
  });
  await setUserRoles(bDb, seedActor, seeded.users[owner] as string, [B_ADMIN]);
  bOwner = await signInAs(owner, b.host);
  bShared = await signInAs(a.members.admin.email, b.host);
  await overrideFeatures(a.tenantId, { 'audit.log': true });
  await overrideFeatures(b.tenantId, { 'audit.log': true });

  bSupportStaff = await staffMember();
  const own = await supportHandoff(b.tenantId, a.members.admin.userId, bSupportStaff);
  const redeemed = await redeem(own.token, b.host);
  expect([redeemed.status, cookieOf(redeemed) !== '']).toEqual([302, true]);
  expect([await accessOf(b.tenantId, own.id), await sessionsOf(own.id)]).toEqual([1, 1]);

  const shared = a.members.admin.userId;
  await plant(a.tenantId, [
    { minutes: 50, user: shared, object: 'a-oldest' },
    { minutes: 40, user: shared, object: 'a-older' },
    { minutes: 30, staff: newId(), object: 'a-staff' },
    { minutes: 20, user: shared, staff: newId(), object: 'a-both' },
  ]);
  await plant(b.tenantId, [
    { minutes: 45, user: shared, object: `${B_MARK}-shared` },
    { minutes: 35, user: bOnlyUser, object: `${B_MARK}-user` },
    { minutes: 25, staff: bOnlyStaff, object: `${B_MARK}-staff` },
    { minutes: 15, user: bOnlyUser, action: ONLY_B, object: `${B_MARK}-only` },
    { minutes: 10, user: bOnlyUser, staff: bOnlyStaff, object: `${B_MARK}-both` },
  ]);
  bRows = await walkB();
}, 120_000);

afterAll(removeSupportStaff);
afterAll(async () => {
  for (const tenant of [a?.tenantId, b?.tenantId]) if (tenant) await purgeTenant(tenant);
}, 60_000);

/**
 * Fails unless `items` hold nothing of B: none of its row ids, users, staff or marked values. A's
 * own `audit.export` rows repeat the filters A asked for (B's user, B's action), so their detail
 * is not searched for the marks.
 */
function expectNothingOfB(items: readonly Item[], what: string): void {
  const ids = new Set(bRows.map((r) => r.id));
  expect(ids.size, 'the rows of B exist').toBeGreaterThanOrEqual(5);
  expect(
    items.filter((i) => ids.has(i.id)),
    what,
  ).toEqual([]);
  const searched = items.map((i) => (i.action === 'audit.export' ? { ...i, detail: {} } : i));
  const text = JSON.stringify(searched);
  for (const mark of [B_MARK, bOnlyUser, bOnlyStaff, bSupportStaff, b.tenantId, ONLY_B]) {
    expect(text.includes(mark), `${what}: ${mark}`).toBe(false);
  }
}

describe('the support hand-off of another tenant', () => {
  it("a support hand-off of B redeemed on A's host: 404, nothing written, the token spent", async () => {
    // A's admin is the user of the hand-off and a member of both: only the tenant check refuses.
    const handoff = await supportHandoff(b.tenantId, a.members.admin.userId, await staffMember());
    const res = await redeem(handoff.token, a.host);
    expect([res.status, res.headers.getSetCookie()]).toEqual([404, []]);
    expect(await accessOf(a.tenantId, handoff.id)).toBe(0);
    expect(await accessOf(b.tenantId, handoff.id)).toBe(0);
    expect(await sessionsOf(handoff.id)).toBe(0);
    const [spent] = await withConn('migrator', 'platform', (c) =>
      c.query<{ used: boolean }>(
        'select used_at is not null as used from platform.handoffs where id = $1::uuid',
        [handoff.id],
      ),
    );
    expect(spent).toEqual({ used: true });
    // On its own host too the token opens nothing now.
    expect((await redeem(handoff.token, b.host)).status).toBe(404);
    expect(await sessionsOf(handoff.id)).toBe(0);
  });
});

describe('platform_api.handoff_staff_allowed, asked as erp_client with A set', () => {
  /** The rows the function answers for `id`. */
  const ask = (id: string) =>
    withConn('client', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
        return await c.query<Record<string, unknown>>(
          'select * from platform_api.handoff_staff_allowed($1::uuid)',
          [id],
        );
      } finally {
        await c.query('rollback');
      }
    });

  it('answers false for an unknown id, tenant ids, a user id and a self hand-off of B', async () => {
    const self = newId();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs (id, token_hash, kind, user_id, tenant_id, expires_at)
         values ($1, $2, 'self', $3, $4, now() + interval '60 seconds')`,
        [self, sha256(randomBytes(32).toString('hex')), bOwner.userId, b.tenantId],
      ),
    );
    for (const [what, id] of [
      ['unknown', newId()],
      ["A's tenant", a.tenantId],
      ["B's tenant", b.tenantId],
      ['a user', bOwner.userId],
      ['a self hand-off of B', self],
    ] as const) {
      expect(await ask(id), what).toEqual([{ handoff_staff_allowed: false }]);
    }
  });

  it("answers one boolean and nothing else for B's support hand-off", async () => {
    const staffId = await staffMember();
    const handoff = await supportHandoff(b.tenantId, bOwner.userId, staffId);
    const rows = await ask(handoff.id);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] as object)).toEqual(['handoff_staff_allowed']);
    // One bit about the staff member, none about B's tenant, user or staff. It is true while they
    // may sign in, so the `false` of the ids above is an answer about those ids.
    expect(rows[0]?.handoff_staff_allowed).toBe(true);
    await withConn('migrator', 'platform', (c) =>
      c.query('update staff."user" set banned = true where id = $1::uuid', [staffId]),
    );
    expect(await ask(handoff.id)).toEqual([{ handoff_staff_allowed: false }]);
  });
});

/** A window with every row of the last day, up to a minute from now. */
const span = () => ({
  from: new Date(Date.now() - 86_400_000).toISOString(),
  to: new Date(Date.now() + 60_000).toISOString(),
});

describe('audit.list in A, with rows of both tenants', () => {
  it('no page holds a row of B, with every filter', async () => {
    const shared = a.members.admin.userId;
    // What B holds under each filter, read by B's admin: the filters have something to leak.
    const filters: [string, Record<string, unknown>][] = [
      ['no filter', {}],
      ["B's user", { actorUserId: bOnlyUser }],
      ['the shared user', { actorUserId: shared }],
      ['the action of both', { action: PLANT }],
      ["B's action", { action: ONLY_B }],
      ['the object kind', { objectKind: KIND }],
      ['staff only', { staffOnly: true }],
      ["staff only, B's user", { staffOnly: true, actorUserId: bOnlyUser }],
      ['a time window', span()],
    ];
    for (const [what, filter] of filters) {
      expect((await walkB(filter)).length, `B holds rows: ${what}`).toBeGreaterThan(0);
      expectNothingOfB(await walkA(filter, 5), what);
    }
    const objects = async (filter: Record<string, unknown>) =>
      (await walkA(filter)).map((i) => i.objectId);
    // The filters do find A's own rows.
    expect(await objects({ action: PLANT })).toEqual(['a-both', 'a-staff', 'a-older', 'a-oldest']);
    expect(await objects({ objectKind: KIND, staffOnly: true })).toEqual(['a-both', 'a-staff']);
    expect(await objects({ actorUserId: shared, action: PLANT })).toEqual([
      'a-both',
      'a-older',
      'a-oldest',
    ]);
    expect(await objects({ actorUserId: bOnlyUser })).toEqual([]);
    expect(await objects({ action: ONLY_B })).toEqual([]);
  });

  it("a cursor built from a row of B does not reach B's rows", async () => {
    // B's own cursor after its newest planted row: B has older rows behind it, and so has A.
    const first = await list(bOwner, b.host, { action: PLANT, limit: 1 });
    expect(first.data.items[0]?.objectId).toBe(`${B_MARK}-both`);
    const cursor = first.data.nextCursor as string;
    expect(cursor).toBeTruthy();
    const next = await list(bOwner, b.host, { action: PLANT, cursor });
    expect(next.data.items.length).toBe(3);
    for (const filter of [{}, { action: PLANT }, { objectKind: KIND }]) {
      const res = await list(a.members.admin.session, a.host, { ...filter, cursor, limit: 100 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expectNothingOfB(res.data.items, `cursor of B, ${JSON.stringify(filter)}`);
      expect(res.data.items.map((i) => i.objectId)).toEqual(
        expect.arrayContaining(['a-staff', 'a-older', 'a-oldest']),
      );
    }
  });
});

const download = (
  query: Record<string, string>,
  session: TestSession,
  host: string,
): Promise<Response> =>
  app.as(session, host).get(`/api/audit/export?${new URLSearchParams(query)}`);

/** The rows of a downloaded file of either format, and its text. */
async function exported(
  format: 'csv' | 'jsonl',
  filter: Record<string, string> = {},
  member = a.members.admin,
  host = a.host,
): Promise<{ text: string; items: Item[] }> {
  const res = await download({ ...span(), ...filter, format }, member.session, host);
  const text = await res.text();
  expect(res.status, text).toBe(200);
  if (format === 'jsonl') {
    const lines = text.split('\n').filter((line) => line !== '');
    return { text, items: lines.map((line) => JSON.parse(line) as Item) };
  }
  const [header, ...rows] = parseCsv(text);
  expect(csvLine(header as string[])).toContain('id,at,actorUserId');
  const items = rows.map((row) => {
    const cells = Object.fromEntries(
      row.map((value, i) => [header?.[i], value === '' ? null : restore(value)]),
    ) as unknown as Item;
    return { ...cells, detail: JSON.parse(cells.detail as unknown as string) };
  });
  return { text, items };
}

describe("the export on A's host", () => {
  it('holds no row of B in either format, with any filter', async () => {
    const filters: Record<string, string>[] = [
      { actorUserId: bOnlyUser },
      { actorUserId: a.members.admin.userId },
      { action: PLANT },
      { action: ONLY_B },
      { objectKind: KIND },
      { staffOnly: 'true' },
    ];
    // B's own export holds its rows, for the window alone and under each filter.
    for (const filter of [{}, ...filters]) {
      const theirs = await download({ ...span(), ...filter, format: 'jsonl' }, bOwner, b.host);
      expect(theirs.status).toBe(200);
      const planted = (await theirs.text())
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as Item)
        .filter((i) => i.objectId.startsWith(B_MARK));
      expect(planted.length, `B exports rows: ${JSON.stringify(filter)}`).toBeGreaterThan(0);
    }
    for (const format of ['csv', 'jsonl'] as const) {
      const whole = await exported(format);
      expectNothingOfB(whole.items, format);
      expect(whole.text).not.toContain(B_MARK);
      expect(whole.items.map((i) => i.objectId)).toEqual(
        expect.arrayContaining(['a-both', 'a-staff', 'a-older', 'a-oldest']),
      );
      for (const filter of filters) {
        const part = await exported(format, filter);
        const what = `${format} ${JSON.stringify(filter)}`;
        expectNothingOfB(part.items, what);
        expect(part.text, what).not.toContain(B_MARK);
      }
    }
  });

  it("is 401 for a session of B and refused to A's member without manageMembers", async () => {
    const exportsIn = async () => (await walkA({ action: 'audit.export' })).length;
    const before = await exportsIn();
    // Both sessions are alive on B, so the 401 below is about the workspace.
    for (const session of [bShared, bOwner]) {
      expect((await app.as(session, b.host).call('me.get')).status).toBe(200);
    }
    // The same person as A's admin, signed in to B; and B's owner.
    for (const session of [bShared, bOwner]) {
      for (const format of ['csv', 'jsonl']) {
        const res = await download({ ...span(), format }, session, a.host);
        expect(res.status).toBe(401);
        expect(res.headers.get('content-disposition')).toBeNull();
        expect(await res.text()).not.toContain(PLANT);
      }
    }
    for (const member of [a.members.sales, a.members.viewer, a.members.limited]) {
      for (const format of ['csv', 'jsonl']) {
        const res = await download({ ...span(), format }, member.session, a.host);
        expect(res.status, member.role).toBe(403);
        expect(res.headers.get('content-disposition')).toBeNull();
        expect(await res.text()).not.toContain(PLANT);
      }
    }
    expect(await exportsIn()).toBe(before);
  });
});

describe('hidden fields, in the list and the export of A', () => {
  it('cuts a hidden field from an update by another user and gives {} for an unreadable type', async () => {
    const admin = app.as(a.members.admin.session, a.host);
    const call = async (procedure: string, input: Record<string, unknown>) => {
      const res = await admin.call(procedure, input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as { id: string; version: number };
    };
    const deal = await call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Audited deal', [STAGE]: 'lead' },
    });
    await call('records.update', {
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
      values: { [NAME]: 'Renamed deal', [AMOUNT]: { amount: 918273, currency: 'EUR' } },
    });
    const company = await call('records.create', {
      typeId: COMPANY,
      values: { [COMPANY_NAME]: 'Audited company' },
    });

    const detailOf = (items: Item[], id: string, action: string) =>
      items.find((i) => i.objectId === id && i.action === action)?.detail;
    const changesOf = (items: Item[]) =>
      Object.keys(detailOf(items, deal.id, 'record.update')?.changes ?? {});
    // The admin sees the change of the field and the company: the values are in the log.
    const full = await walkA({ objectKind: 'record' });
    expect(changesOf(full)).toEqual(expect.arrayContaining([NAME, AMOUNT]));
    expect(detailOf(full, company.id, 'record.create')).toMatchObject({ typeId: COMPANY });

    const seen = [
      { what: 'audit.list', items: await walkA({ objectKind: 'record' }, 100, auditor) },
    ];
    for (const format of ['csv', 'jsonl'] as const) {
      const { items } = await exported(format, { objectKind: 'record' }, auditor);
      seen.push({ what: format, items });
    }
    for (const { what, items } of seen) {
      expect(changesOf(items), what).toContain(NAME);
      expect(changesOf(items), what).not.toContain(AMOUNT);
      expect(detailOf(items, company.id, 'record.create'), what).toEqual({});
      const text = JSON.stringify(items);
      expect(text.includes('918273'), what).toBe(false);
      expect(text.includes('Audited company'), what).toBe(false);
    }
  });
});

describe('staff touches stay in the tenant they touched', () => {
  it("an export and a config read of A by staff are in A's log and not in B's", async () => {
    const staffId = await staffMember();
    const staff = adminTestApp({ session: { staffId, roleKey: 'owner', secondFactor: true } });
    const archive = await staff.fetch(
      new Request('https://admin.erp.test/api/rpc/tenants/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://admin.erp.test' },
        body: JSON.stringify({ json: { tenantId: a.tenantId } }),
      }),
    );
    expect(archive.status).toBe(200);
    // Read to its end, so nothing of the archive is still being written when the file is purged.
    expect((await archive.arrayBuffer()).byteLength).toBeGreaterThan(0);
    const draft = await staff.call('tenantConfig.draftGet', { tenantId: a.tenantId });
    expect(draft.status, JSON.stringify(draft.data)).toBe(200);

    const byStaff = async () =>
      (await walkA({ staffOnly: true })).filter((i) => i.actorStaffId === staffId);
    // The request answers after some seconds even where the export goes on: its last row stands first.
    await vi.waitFor(
      async () => expect((await byStaff()).map((i) => i.action)).toContain('tenant.exported'),
      { timeout: 30_000, interval: 250 },
    );
    const mine = await byStaff();
    expect(mine.map((i) => i.action).sort()).toEqual([
      'staff_access.config_read',
      'staff_access.export',
      'tenant.exported',
    ]);
    for (const item of mine) expect(item.staffName).toBe(`Test staff ${staffId.slice(-6)}`);

    // B's log has a staff row of its own (its support sign-in), so the reading is not empty.
    const theirs = await walkB({ staffOnly: true });
    expect(theirs.map((i) => i.action)).toContain('staff_access.start');
    expect(theirs.filter((i) => i.actorStaffId === staffId)).toEqual([]);
    const ofAlone = /^(staff_access\.(export|config_read)|tenant\.exported)$/;
    expect(theirs.filter((i) => ofAlone.test(i.action))).toEqual([]);
    const rowsOfStaff = async (tenantId: string) =>
      (
        await asMigrator(
          tenantId,
          `select 1 from tenant.audit_log where actor_staff_id = $1::uuid
           union all
           select 1 from tenant.audit_log_v2 where actor_staff_id = $1::uuid`,
          [staffId],
        )
      ).length;
    expect(await rowsOfStaff(a.tenantId)).toBe(3);
    expect(await rowsOfStaff(b.tenantId)).toBe(0);
  }, 60_000);
});
