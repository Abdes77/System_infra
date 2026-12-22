// `audit.list` of the tenant API (T12GS03b, docs/design/part-12.md 2.28 and 4.3, autobuild/SPEC.md
// Q12.84): the workspace's admins read their own audit log when the feature `audit.log` is on; the
// feature off is refused as any other feature, a member without `manageMembers` is `FORBIDDEN`.
// Pages over rows of one instant neither repeat nor skip; each filter holds; every staff touch
// carries the staff id and display name (also a staff config change whose own detail has none);
// a field hidden from the reader is cut from a record row's `changes`, and a type the reader
// cannot read gives `{}`. `uuid7Floor` (the id window of the shared reader) equals
// `tenant_fn.uuid7_floor` of migration 1120.
import { createHash, randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft } from '@erp/config/server';
import { type Actor, commitChange, uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  BOOKING,
  bookingField,
  memberOf,
  type ScheduleTenant,
  setRules,
  testRules,
} from '../schedule/support.ts';
import { supportStaffMember } from '../support/staff-member.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from './support.ts';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const BOOKING_START = bookingField(2);
/**
 * A role of the workspace: `manageMembers`, deals readable without their amount, bookings without
 * their start, no companies.
 */
const AUDITOR = newId();
const auditorRole = {
  id: AUDITOR,
  kind: 'role',
  key: 'x_auditor',
  rev: 1,
  body: {
    name: { en: 'Auditor' },
    grants: { manageMembers: true },
    rules: {
      [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden' } },
      [BOOKING]: { read: { allow: true }, fields: { [BOOKING_START]: 'hidden' } },
    },
  },
} as ConfigObject;

interface Item {
  id: string;
  at: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: Record<string, unknown>;
  requestId: string | null;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
  code?: string;
  data?: { issues: { path: string; code: string }[] };
}

/** `manageMembers`, only the deals of stage `won`, and no bookings. */
const NARROW = newId();
const narrowRole = {
  id: NARROW,
  kind: 'role',
  key: 'x_narrow',
  rev: 1,
  body: {
    name: { en: 'Narrow' },
    grants: { manageMembers: true },
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
        },
      },
    },
  },
} as ConfigObject;

const seedActor = { userId: null, staffId: null, requestId: 'audit-test-seed' };
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let auditor: Member;
const AT = '2026-03-03T03:03:03.333333Z';
let equal: string[];
const viewerRowUser = newId();
const staffA = newId();

/** Audit rows of the workspace written by the migrator (both tables, as the switch leaves them). */
async function seedRows(
  rows: {
    table: 'tenant.audit_log' | 'tenant.audit_log_v2';
    action: string;
    at?: string;
    user?: string | null;
    staff?: string | null;
    kind?: string;
    object?: string;
    detail?: unknown;
  }[],
): Promise<string[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const ids: string[] = [];
    for (const r of rows) {
      const id = newId();
      await c.query(
        `insert into ${r.table} (tenant_id, id, at, actor_user_id, actor_staff_id, action,
           object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, coalesce($3::timestamptz, now()), $4::uuid, $5::uuid, $6, $7,
           coalesce($8, $2::text), $9::jsonb, 'audit-test')`,
        [
          ws.tenantId,
          id,
          r.at ?? null,
          r.user ?? null,
          r.staff ?? null,
          r.action,
          r.kind ?? 'test',
          r.object ?? null,
          JSON.stringify(r.detail ?? {}),
        ],
      );
      ids.push(id);
    }
    await c.query('commit');
    return ids;
  });
}

const list = (input: Record<string, unknown> = {}, member: Member = ws.members.admin) =>
  answer<Page>(app.as(member.session, ws.host).call('audit.list', input));

/** Every page of `filter`, `limit` rows each. */
async function walk(filter: Record<string, unknown>, limit: number, member?: Member) {
  const seen: Item[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < 200; i++) {
    const res = await list({ ...filter, limit, ...(cursor ? { cursor } : {}) }, member);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    seen.push(...res.data.items);
    cursor = res.data.nextCursor;
    if (!cursor) break;
  }
  return seen;
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [auditorRole, narrowRole]);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR]);
  auditor = ws.mover;
  await overrideFeatures(ws.tenantId, {
    'audit.log': true,
    'money.entities': true,
    'money.currencies': true,
  });
  app = testApp();
  equal = await seedRows([
    { table: 'tenant.audit_log', action: 'audit.test.equal', at: AT },
    { table: 'tenant.audit_log_v2', action: 'audit.test.equal', at: AT },
    { table: 'tenant.audit_log_v2', action: 'audit.test.equal', at: AT },
    { table: 'tenant.audit_log', action: 'audit.test.equal', at: AT },
    { table: 'tenant.audit_log_v2', action: 'audit.test.equal', at: AT },
  ]);
  await seedRows([
    { table: 'tenant.audit_log_v2', action: 'audit.test.filter', user: viewerRowUser },
    { table: 'tenant.audit_log', action: 'audit.test.filter', staff: staffA, kind: 'gadget' },
    {
      table: 'tenant.audit_log_v2',
      action: 'audit.test.filter',
      user: viewerRowUser,
      staff: staffA,
      kind: 'gadget',
    },
  ]);
}, 120_000);

describe('audit.list: who may call it', () => {
  it('is refused while the feature is off, as any other feature', async () => {
    const email = `${unique('off')}@example.test`;
    const off = await seedTenant({ subdomain: unique('auoff'), plan: 'standard', users: [email] });
    const session = await signInAs(email, off.host);
    const offApp = testApp();
    const res = await answer<{ code: string }>(offApp.as(session, off.host).call('audit.list', {}));
    expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
    // The same answer as another feature the tenant does not hold.
    const other = await answer<{ code: string }>(
      offApp.as(session, off.host).call('org.unitsList', {}),
    );
    expect([other.status, other.data.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('is FORBIDDEN without manageMembers', async () => {
    for (const member of [ws.members.sales, ws.members.viewer, ws.members.limited]) {
      const res = await list({}, member);
      expect([res.status, res.data.code], member.role).toEqual([403, 'FORBIDDEN']);
    }
    expect((await app.as(null, ws.host).call('audit.list', {})).status).toBe(401);
    expect((await list({}, auditor)).status).toBe(200);
  });

  it('refuses a bad date, cursor or user id with VALIDATION issues', async () => {
    const res = await list({ from: 'yesterday-ish', to: '+012000-01-01T00:00:00Z' });
    expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
    expect(res.data.data?.issues).toEqual([
      { path: 'from', code: 'invalid_date' },
      { path: 'to', code: 'invalid_date' },
    ]);
    const cursor = await list({ cursor: 'not-a-cursor' });
    expect(cursor.data.data?.issues).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    const id = await list({ actorUserId: 'me' });
    expect(id.data.data?.issues).toEqual([{ path: 'actorUserId', code: 'invalid_id' }]);
    // A character PostgreSQL refuses in a text is an answer, not a failed statement.
    const nul = await list({ action: 'a\0b', objectKind: '\0' });
    expect([nul.status, nul.data.data?.issues]).toEqual([
      422,
      [
        { path: 'action', code: 'invalid_value' },
        { path: 'objectKind', code: 'invalid_value' },
      ],
    ]);
    for (const limit of [0, 101]) expect((await list({ limit })).status).toBeLessThan(500);
    expect((await list({ limit: 101 })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('audit.list: paging and filters', () => {
  it('pages over rows of one instant without repeating or skipping', async () => {
    const seen = await walk({ action: 'audit.test.equal' }, 2);
    expect(seen.map((i) => i.id)).toEqual([...equal].sort().reverse());
    expect(new Set(seen.map((i) => i.at))).toEqual(new Set(['2026-03-03T03:03:03.333Z']));
    // The whole log, in small pages, newest first, each row once.
    const whole = await walk({}, 100);
    const single = await walk({}, 7);
    expect(single.map((i) => i.id)).toEqual(whole.map((i) => i.id));
    expect(new Set(whole.map((i) => i.id)).size).toBe(whole.length);
  });

  it('filters by action, objectKind, actorUserId, staffOnly and time', async () => {
    const ids = async (filter: Record<string, unknown>) =>
      (await walk({ action: 'audit.test.filter', ...filter }, 100)).length;
    expect(await ids({})).toBe(3);
    expect(await ids({ objectKind: 'gadget' })).toBe(2);
    expect(await ids({ actorUserId: viewerRowUser })).toBe(2);
    expect(await ids({ staffOnly: true })).toBe(2);
    expect(await ids({ staffOnly: true, actorUserId: viewerRowUser })).toBe(1);
    expect(await ids({ staffOnly: false })).toBe(3);
    const hour = 3_600_000;
    expect(await ids({ from: new Date(Date.now() - hour).toISOString() })).toBe(3);
    expect(await ids({ from: new Date(Date.now() + hour).toISOString() })).toBe(0);
    expect(await ids({ to: new Date(Date.now() - hour).toISOString() })).toBe(0);
    // The dates are read to the millisecond and the log keeps microseconds: `from` and `to` of
    // the time the reader prints for a row (rows written now: ids made at their time) keep it.
    expect(
      await walk({ action: 'audit.test.equal', from: '2026-03-03T03:03:03.333Z' }, 100),
    ).toHaveLength(5);
    const rows = await walk({ action: 'audit.test.filter' }, 100);
    const printed = rows[0]?.at as string;
    const same = rows.filter((i) => i.at === printed).length;
    expect(same).toBeGreaterThan(0);
    expect(await ids({ from: printed, to: printed })).toBe(same);
    const before = new Date(Date.parse(printed) - 1).toISOString();
    expect(await ids({ from: before, to: before })).toBe(
      rows.filter((i) => i.at === before).length,
    );
  });
});

describe('audit.list: staff touches carry the staff id and name', () => {
  it('a support sign-in row and a staff_access row', async () => {
    const supportStaff = await supportStaffMember(newId());
    const token = randomBytes(32).toString('hex');
    await withConn('admin', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, 'Dana Support', now() + interval '60 seconds')`,
        [newId(), sha256(token), ws.members.viewer.userId, ws.tenantId, supportStaff],
      ),
    );
    const redeemed = await app.as(null, ws.host).get(`/api/handoff/redeem?token=${token}`);
    expect(redeemed.status).toBe(302);
    // A staff request's row, as `staffTenantDb` writes it (detail with the name).
    const staffB = newId();
    await commitChange(ws.db, {
      actor: { userId: null, staffId: staffB, requestId: newId() },
      action: 'staff_access.export',
      object: { kind: 'tenant', id: ws.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({ procedure: 'tenants.export', staffName: 'Kim Staff' }),
      events: () => [{ topic: 'staff_access.logged', payload: { access: 'export' } }],
    });
    const items = await walk(
      { staffOnly: true, from: new Date(Date.now() - 60_000).toISOString() },
      100,
    );
    const start = items.find((i) => i.action === 'staff_access.start');
    expect(start).toMatchObject({
      actorStaffId: supportStaff,
      actorUserId: ws.members.viewer.userId,
      staffName: 'Dana Support',
    });
    const exported = items.find((i) => i.action === 'staff_access.export');
    expect(exported).toMatchObject({ actorStaffId: staffB, staffName: 'Kim Staff' });
    expect(JSON.stringify(items)).not.toContain('@staff.test');
  });

  it('a staff config change whose own detail has no name', async () => {
    // As `tenantConfig.draftApply` of the staff app: `staffTenantDb` writes the named row, then
    // the tenant's builder writes the change with the staff actor (the staff app's own test is
    // packages/server-admin/test/audit-usage/tenant-audit.test.ts).
    const staffC = newId();
    const actor: Actor = { userId: null, staffId: staffC, requestId: newId() };
    await commitChange(ws.db, {
      actor,
      action: 'staff_access.config_write',
      object: { kind: 'tenant', id: ws.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({ procedure: 'tenantConfig.draftApply', staffName: 'Ola Staff' }),
      events: () => [{ topic: 'staff_access.logged', payload: { access: 'config_write' } }],
    });
    const draft = await getDraft(ws.db);
    await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: newId(),
            kind: 'role',
            key: 'x_staff_made',
            body: { name: { en: 'Staff made' }, grants: {}, rules: {} },
          },
        },
      ] as never,
    });
    const items = (await walk({ staffOnly: true }, 100)).filter((i) => i.actorStaffId === staffC);
    const change = items.find((i) => !i.action.startsWith('staff_access.'));
    expect(change, JSON.stringify(items)).toBeDefined();
    expect(JSON.stringify(change?.detail)).not.toContain('Ola Staff');
    expect(change).toMatchObject({ actorUserId: null, staffName: 'Ola Staff' });
    // A staff id this workspace never saw a name of has none.
    const [nameless] = await seedRows([
      { table: 'tenant.audit_log_v2', action: 'audit.test.nameless', staff: newId() },
    ]);
    const row = (await walk({ action: 'audit.test.nameless' }, 10))[0];
    expect(row).toMatchObject({ id: nameless, staffName: null });
  });
});

describe('audit.list: record values through the record store', () => {
  it('cuts a hidden field from changes and gives {} for an unreadable type or record', async () => {
    const create = (typeId: string, values: Record<string, unknown>) =>
      answer<{ id: string; version: number }>(
        app.as(ws.members.admin.session, ws.host).call('records.create', { typeId, values }),
      );
    const deal = await create(DEAL, {
      [NAME]: 'Audited deal',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 4200, currency: 'EUR' },
    });
    expect(deal.status, JSON.stringify(deal.data)).toBe(200);
    const company = await create(COMPANY, { [COMPANY_NAME]: 'Audited company' });
    expect(company.status, JSON.stringify(company.data)).toBe(200);
    const gone = await create(DEAL, { [NAME]: 'Gone deal', [STAGE]: 'lead' });
    const removed = await answer(
      app.as(ws.members.admin.session, ws.host).call('records.remove', {
        typeId: DEAL,
        id: gone.data.id,
        expectedVersion: gone.data.version,
      }),
    );
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);

    const rowsOf = async (member: Member) => {
      const items = await walk({ objectKind: 'record' }, 100, member);
      return (id: string, action = 'record.create') =>
        items.find((i) => i.objectId === id && i.action === action)?.detail;
    };
    const asAdmin = await rowsOf(ws.members.admin);
    expect(Object.keys(asAdmin(deal.data.id)?.changes as object)).toContain(AMOUNT);
    expect(asAdmin(company.data.id)).toMatchObject({ typeId: COMPANY });

    const asAuditor = await rowsOf(auditor);
    const dealDetail = asAuditor(deal.data.id);
    expect(dealDetail).toMatchObject({ typeId: DEAL, version: 1 });
    const changes = dealDetail?.changes as Record<string, unknown>;
    expect(Object.keys(changes)).toContain(NAME);
    expect(Object.keys(changes)).not.toContain(AMOUNT);
    expect(JSON.stringify(dealDetail)).not.toContain('4200');
    // A type the auditor cannot read, and a record nobody can read now (deleted): `{}`.
    expect(asAuditor(company.data.id)).toEqual({});
    expect(JSON.stringify(await walk({ objectKind: 'record' }, 100, auditor))).not.toContain(
      'Audited company',
    );
    expect(asAuditor(gone.data.id)).toEqual({});
    expect(asAuditor(gone.data.id, 'record.delete')).toEqual({});
  });
});

describe('audit.list: record values outside the plain record writes', () => {
  const START = '2031-03-03T14:00:00.000Z';
  let bookingId: string;
  let won: string;
  let lead: string;

  beforeAll(async () => {
    // A meeting booked by the schedule itself: its hold's row repeats values of the record.
    const schema = await publishedSchema(ws.tenantId);
    const bindings = await bindSchedule(ws.db, seedActor, schema);
    const t: ScheduleTenant = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
    const settings = await setRules(t, testRules({ maxDaysAhead: 14 }));
    const { store, actor } = memberOf(t);
    const now = new Date('2031-03-03T12:00:00Z');
    const slots = await scheduleSlots({ store, bindings, settings, now, from: now, days: 1 });
    const booked = await bookSlot({
      db: ws.db,
      store,
      bindings,
      settings,
      actor,
      now,
      slotId: slots[0]?.id as string,
      customer: { name: 'Ada Lovelace' },
      title: 'Audited call',
      commandId: newId(),
      source: 'manual',
    });
    bookingId = booked.id;
    const deal = async (stage: string) => {
      const made = await answer<{ id: string }>(
        app
          .as(ws.members.admin.session, ws.host)
          .call('records.create', { typeId: DEAL, values: { [NAME]: stage, [STAGE]: stage } }),
      );
      expect(made.status, JSON.stringify(made.data)).toBe(200);
      return made.data.id;
    };
    won = await deal('won');
    lead = await deal('lead');
  }, 60_000);

  const bookRow = async (member: Member) =>
    (await walk({ action: 'schedule.book' }, 100, member)).find((i) => i.objectId === bookingId);

  it('cuts the hidden fields a booking hold repeats', async () => {
    expect((await bookRow(ws.members.admin))?.detail).toMatchObject({
      typeId: BOOKING,
      startsAt: START,
      source: 'manual',
    });
    const detail = (await bookRow(auditor))?.detail;
    expect(Object.keys(detail ?? {}).sort()).toEqual(['endsAt', 'source', 'typeId']);
    expect(JSON.stringify(detail)).not.toContain(START);
  });

  it('cuts a pruned link to its visible fields, and its target with the last one', async () => {
    const pruned = (fields: string[], action: string) => ({
      table: 'tenant.audit_log_v2' as const,
      action,
      kind: 'record',
      object: won,
      detail: { typeId: DEAL, fields, targetTypeId: COMPANY, targetId: newId(), removed: 1 },
    });
    await seedRows([
      pruned([NAME, AMOUNT], 'audit.test.prune.some'),
      pruned([AMOUNT], 'audit.test.prune.none'),
    ]);
    const some = (await walk({ action: 'audit.test.prune.some' }, 10, auditor))[0]?.detail;
    expect(some).toMatchObject({ typeId: DEAL, fields: [NAME], targetTypeId: COMPANY });
    const none = (await walk({ action: 'audit.test.prune.none' }, 10, auditor))[0]?.detail;
    expect(none).toEqual({ typeId: DEAL, fields: [] });
  });

  it('gives {} for a record outside the read rule and a booking of an unreadable type', async () => {
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [NARROW]);
    try {
      const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
      const res = await answer<Page>(
        fresh.as(ws.mover.session, ws.host).call('audit.list', { limit: 100 }),
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const detailOf = (id: string, action: string) =>
        res.data.items.find((i) => i.objectId === id && i.action === action)?.detail;
      expect(detailOf(won, 'record.create')).toMatchObject({
        changes: { [STAGE]: expect.anything() },
      });
      expect(detailOf(lead, 'record.create')).toEqual({});
      expect(detailOf(bookingId, 'schedule.book')).toEqual({});
    } finally {
      await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR]);
    }
  });
});

describe('audit.list: money settings only `customize` reads', () => {
  const SECRETS = [
    'Private Person AB',
    '8001011234',
    'SE800101123401',
    'Hidden Street 1',
    'Bank A',
  ];

  it('cuts tax numbers, address and notes for a reader without customize, in the list and the export', async () => {
    const admin = app.as(ws.members.admin.session, ws.host);
    const made = await answer<{ id: string; version: number }>(
      admin.call('money.entities.create', {
        code: 'AUD',
        name: 'Audited entity',
        baseCurrency: 'SEK',
        legalName: SECRETS[0],
        country: 'SE',
        registrationNumber: SECRETS[1],
        vatNumber: SECRETS[2],
        address: { line1: SECRETS[3] },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const id = made.data.id;
    const updated = await answer(
      admin.call('money.entities.update', {
        id,
        expectedVersion: made.data.version,
        patch: { name: 'Renamed entity', address: {} },
      }),
    );
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    const rate = await answer(
      admin.call('money.rates.set', {
        base: 'EUR',
        quote: 'SEK',
        day: '2026-03-02',
        rate: '11.5',
        note: SECRETS[4],
      }),
    );
    expect(rate.status, JSON.stringify(rate.data)).toBe(200);

    // The auditor reads none of it from the entities or the rates.
    const own = app.as(auditor.session, ws.host);
    expect((await own.call('money.entities.list', {})).status).toBe(403);
    expect((await own.call('money.rates.list', {})).status).toBe(403);

    const rowsOf = async (member: Member) => [
      ...(await walk({ objectKind: 'legal_entity' }, 100, member)).filter((i) => i.objectId === id),
      ...(await walk({ objectKind: 'exchange_rate' }, 100, member)),
    ];
    const asAdmin = JSON.stringify(await rowsOf(ws.members.admin));
    for (const text of SECRETS) expect(asAdmin).toContain(text);

    const cut = await rowsOf(auditor);
    const changesOf = (action: string) =>
      cut.find((i) => i.action === action)?.detail.changes as Record<string, unknown>;
    expect(changesOf('money.entity.create')).toEqual({
      id: [null, id],
      code: [null, 'AUD'],
      name: [null, 'Audited entity'],
      baseCurrency: [null, 'SEK'],
      fiscalYearStartMonth: [null, 1],
      timeZone: [null, 'UTC'],
      isDefault: [null, expect.any(Boolean)],
    });
    expect(changesOf('money.entity.update')).toEqual({
      name: ['Audited entity', 'Renamed entity'],
    });
    expect(Object.keys(changesOf('money.rate.set'))).toEqual(['rate']);

    const window = new URLSearchParams({
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: new Date(Date.now() + 3_600_000).toISOString(),
      format: 'jsonl',
    });
    const file = await own.get(`/api/audit/export?${window}`);
    expect(file.status).toBe(200);
    const text = await file.text();
    expect(text).toContain('Renamed entity');
    for (const secret of SECRETS) {
      expect(JSON.stringify(cut)).not.toContain(secret);
      expect(text).not.toContain(secret);
    }
  });
});

describe('uuid7Floor', () => {
  it('equals tenant_fn.uuid7_floor (as the migrator) on a few dates', async () => {
    const times = [
      Date.parse('1969-07-20T20:17:40Z'),
      0,
      1,
      Date.parse('2026-12-22T01:02:03.456Z'),
      Date.parse('2038-01-19T03:14:08.999Z'),
      Date.now(),
      Date.parse('+012000-01-01T00:00:00Z'),
    ];
    const rows = await withConn('migrator', 'tenant', (c) =>
      c.query<{ ms: string; floor: string }>(
        `select t.ms::text as ms,
                tenant_fn.uuid7_floor(timestamptz 'epoch' + t.ms * interval '1 millisecond')::text
                  as floor
           from unnest($1::bigint[]) t(ms)`,
        [times],
      ),
    );
    expect(rows.map((r) => [Number(r.ms), r.floor])).toEqual(
      times.map((ms) => [ms, uuid7Floor(ms)]),
    );
    expect(uuid7Floor(0)).toBe('00000000-0000-0000-0000-000000000000');
    expect(uuid7Floor(Date.parse('+012000-01-01T00:00:00Z'))).toBe(
      'ffffffff-ffff-0000-0000-000000000000',
    );
  });
});
