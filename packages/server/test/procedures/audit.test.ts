// `audit.list` of the tenant API (T12GS03b, docs/design/part-12.md 2.28 and 4.3, autobuild/SPEC.md
// Q12.84): the workspace's admins read their own audit log when the feature `audit.log` is on; the
// feature off is refused as any other feature, a member without `manageMembers` is `FORBIDDEN`.
// Pages over rows of one instant neither repeat nor skip; each filter holds; every staff touch
// carries the staff id and display name (also a staff config change whose own detail has none);
// a field hidden from the reader is cut from a record row's `changes`, and a type the reader
// cannot read gives `{}`. `uuid7Floor` (the id window of the shared reader) equals
// `tenant_fn.uuid7_floor` of migration 1120. From T12GS06b on: no reader gets the name of an
// uploaded file, a reader without `customize` no value of a module setting and no stored filter of
// an offline working set and nothing of a payment (TWS9S18), and nobody a count of records of a type
// they cannot read, or can read only in part.
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft } from '@erp/config/server';
import { type Actor, commitChange, uuid7Floor } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { bindInbox, type InboxBindings, readBinding } from '../../src/inbox/binding.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { bookSlot } from '../../src/schedule/book.ts';
import { scheduleSlots } from '../../src/schedule/slots.ts';
import { setTenantValue } from '../../src/settings-module/index.ts';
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
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { withoutIds } from '../without-ids.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** The code of tenant payments (TWS9), whose audit rows only `customize` reads. */
const PAYMENTS_SRC = new URL('../../src/tenant-payments/', import.meta.url).pathname;
const BOOKING_START = bookingField(2);
const CONVERSATION = objectOf('record_type', 'inbox_conversation').id;
const MESSAGE = objectOf('record_type', 'inbox_message').id;
const MESSAGE_AUTHOR = objectOf('field', 'author', MESSAGE).id;
/**
 * A role of the workspace: `manageMembers`, deals readable without their amount, bookings without
 * their start, inbox messages without their author; no companies, conversations or leads.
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
      [MESSAGE]: { read: { allow: true }, fields: { [MESSAGE_AUTHOR]: 'hidden' } },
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

/** `manageMembers` and the inbox conversations without their AI state. */
const NO_AI_STATE = newId();
const noAiStateRole = {
  id: NO_AI_STATE,
  kind: 'role',
  key: 'x_no_ai_state',
  rev: 1,
  body: {
    name: { en: 'No AI state' },
    grants: { manageMembers: true },
    rules: {
      [CONVERSATION]: {
        read: { allow: true },
        fields: { [objectOf('field', 'ai_state', CONVERSATION).id]: 'hidden' },
      },
    },
  },
} as ConfigObject;

/** `manageMembers`, only the deals of stage `won`, and no bookings or inbox records. */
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

/** The file `GET /api/audit/export` gives the member for the last and the next hour. */
async function exported(format: 'csv' | 'jsonl', member: Member): Promise<string> {
  const window = new URLSearchParams({
    from: new Date(Date.now() - 3_600_000).toISOString(),
    to: new Date(Date.now() + 3_600_000).toISOString(),
    format,
  });
  const file = await app.as(member.session, ws.host).get(`/api/audit/export?${window}`);
  expect(file.status).toBe(200);
  return file.text();
}

/** Runs `fn` with the mover holding `role` instead of `AUDITOR`, seen at once; its `detailOf`. */
async function asRole<T>(
  role: string,
  fn: (detailOf: (action: string, object?: string) => Promise<Item['detail']>) => Promise<T>,
): Promise<T> {
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [role]);
  try {
    const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    return await fn(async (action, object) => {
      const res = await answer<Page>(
        fresh.as(ws.mover.session, ws.host).call('audit.list', { action, limit: 100 }),
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const found = res.data.items.find((i) => object === undefined || i.objectId === object);
      expect(found, `${action} ${object}`).toBeDefined();
      return (found as Item).detail;
    });
  } finally {
    await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR]);
  }
}

// One place removes the staff members `supportStaffMember` made for this file.
afterAll(removeSupportStaff);

beforeAll(async () => {
  ws = await crmWorkspace('standard', [auditorRole, narrowRole, noAiStateRole]);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [AUDITOR]);
  auditor = ws.mover;
  await overrideFeatures(ws.tenantId, {
    'audit.log': true,
    'money.entities': true,
    'money.currencies': true,
    'money.packs': true,
    'finance.tax': true,
    'finance.tax_provider': true,
    'files.attachments': true,
    'records.csv': true,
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
    expect(withoutIds(JSON.stringify(dealDetail))).not.toContain('4200');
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
    const slots = await scheduleSlots({
      store,
      bindings,
      settings,
      now,
      from: now,
      days: 1,
      calendarBusy: [],
    });
    const booked = await bookSlot({
      db: ws.db,
      store,
      bindings,
      settings,
      actor,
      now,
      calendarBusy: [],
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

  it('the row of a stored document file: {} without the document, never its size and hash', async () => {
    const rowOf = (documentId: string) => ({
      table: 'tenant.audit_log_v2' as const,
      action: 'finance.document.render',
      kind: 'document_render',
      detail: {
        typeId: DEAL,
        documentId,
        kind: 'pdf',
        fileId: newId(),
        bytes: 4,
        sha256: sha256('file'),
      },
    });
    const details = [rowOf(won), rowOf(lead)];
    const [wonRow, leadRow] = await seedRows(details);
    const shown = details.map(({ detail: { bytes, sha256: hash, ...rest } }) => rest);
    const seen = await walk({ objectKind: 'document_render' }, 100, ws.members.admin);
    expect(seen.find((i) => i.id === wonRow)?.detail).toEqual(shown[0]);
    expect(seen.find((i) => i.id === leadRow)?.detail).toEqual(shown[1]);
    await asRole(NARROW, async (detailOf) => {
      expect(await detailOf('finance.document.render', wonRow)).toEqual(shown[0]);
      expect(await detailOf('finance.document.render', leadRow)).toEqual({});
    });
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

describe('audit.list: tax registrations and VAT checks only `customize` reads', () => {
  it('shows a reader without customize nothing of them, in the list and the export', async () => {
    const admin = app.as(ws.members.admin.session, ws.host);
    async function ok<T>(path: string, input: object): Promise<T> {
      const res = await answer<T>(admin.call(path, input));
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
      return res.data;
    }
    const legalEntityId = (
      await ok<{ id: string }>('money.entities.create', {
        code: 'TAXAUD',
        name: 'Taxed entity',
        baseCurrency: 'SEK',
        country: 'SE',
      })
    ).id;
    await ok('money.packs.apply', { legalEntityId });
    const made = await ok<{ id: string; version: number }>('finance.tax.registrations.create', {
      legalEntityId,
      country: 'DE',
      scheme: 'vat',
      vatNumber: 'DE123456788',
      validFrom: '2026-01-01',
    });
    await ok('finance.tax.registrations.update', {
      id: made.id,
      expectedVersion: made.version,
      patch: { validTo: '2026-11-30' },
    });
    await ok('finance.vat.check', { vatNumber: 'DE123456788', legalEntityId });

    // The auditor reads neither from the tax procedures.
    const own = app.as(auditor.session, ws.host);
    for (const [path, input] of [
      ['finance.tax.registrations.list', { legalEntityId }],
      ['finance.vat.history', {}],
    ] as const) {
      expect((await own.call(path, input)).status, path).toBe(403);
    }

    const KINDS = ['tax_registration', 'vat_check'];
    const rowsOf = async (member: Member) =>
      (await Promise.all(KINDS.map((objectKind) => walk({ objectKind }, 100, member)))).flat();
    const full = await rowsOf(ws.members.admin);
    expect(full.map((i) => i.action).sort()).toEqual([
      'finance.tax.registration.create',
      'finance.tax.registration.update',
      'finance.vat.asked',
      'finance.vat.checked',
    ]);
    for (const row of full) expect(row.detail, row.action).toMatchObject({ country: 'DE' });

    const cut = await rowsOf(auditor);
    expect(cut.map((i) => i.id).sort()).toEqual(full.map((i) => i.id).sort());
    for (const row of cut) expect(row.detail, row.action).toEqual({});

    const window = new URLSearchParams({
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: new Date(Date.now() + 3_600_000).toISOString(),
      format: 'jsonl',
    });
    const file = await own.get(`/api/audit/export?${window}`);
    expect(file.status).toBe(200);
    const lines = (await file.text())
      .split('\n')
      .filter((line) => KINDS.some((kind) => line.includes(`"${kind}"`)));
    expect(lines).toHaveLength(full.length);
    for (const line of lines) expect(line).not.toMatch(/"DE"|2026-01-01|2026-11-30|"valid"/);
  });

  it('nor the tax provider account of a legal entity, whose rows are about the entity', async () => {
    const admin = app.as(ws.members.admin.session, ws.host);
    const made = await answer<{ id: string }>(
      admin.call('money.entities.create', {
        code: 'TAXUS',
        name: 'Provider entity',
        baseCurrency: 'USD',
        country: 'US',
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const legalEntityId = made.data.id;
    const accounts = ['acct_1Audited000001', 'acct_1Audited000002'] as const;
    for (const [path, input] of [
      ['money.packs.apply', { legalEntityId }],
      ['finance.taxProvider.set', { legalEntityId, accountRef: accounts[0], expectedVersion: 0 }],
      ['finance.taxProvider.set', { legalEntityId, accountRef: accounts[1], expectedVersion: 1 }],
    ] as const) {
      const res = await answer(admin.call(path, input));
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    }
    const own = app.as(auditor.session, ws.host);
    expect((await own.call('finance.taxProvider.get', { legalEntityId })).status).toBe(403);

    const action = 'finance.taxProvider.set';
    const full = await walk({ action }, 100, ws.members.admin);
    // Newest first.
    expect(full.map((i) => i.detail)).toEqual([
      { changes: { accountRef: [accounts[0], accounts[1]] } },
      { changes: { accountRef: [null, accounts[0]] } },
    ]);
    const cut = await walk({ action }, 100, auditor);
    expect(cut.map((i) => [i.id, i.objectId, i.detail])).toEqual(
      full.map((i) => [i.id, legalEntityId, { changes: {} }]),
    );
    for (const format of ['csv', 'jsonl'] as const) {
      expect(await exported(format, ws.members.admin)).toContain(accounts[1]);
      const text = await exported(format, auditor);
      expect(text).toContain(action);
      expect(text).not.toContain('acct_');
    }
  });
});

describe('audit.list: the name of an uploaded file', () => {
  const MARK = 'Payroll-2026-Jane-Doe';

  it('reaches no reader, in the list and both files', async () => {
    const started = await answer<{ fileId: string }>(
      app.as(ws.members.admin.session, ws.host).call('files.uploadStart', {
        name: `${MARK}.pdf`,
        size: 4,
        contentType: 'application/pdf',
        sha256: sha256('mark'),
      }),
    );
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const { fileId } = started.data;
    for (const member of [auditor, ws.members.admin]) {
      const rows = await walk({ objectKind: 'file' }, 100, member);
      const row = rows.find((i) => i.objectId === fileId && i.action === 'file.upload.start');
      expect(row?.detail, member.role).toEqual({
        fileId,
        size: 4,
        contentType: 'application/pdf',
      });
      expect(JSON.stringify(rows), member.role).not.toContain(MARK);
      for (const format of ['csv', 'jsonl'] as const) {
        const text = await exported(format, member);
        expect(text, format).toContain(fileId);
        expect(text, format).not.toContain(MARK);
      }
    }
  });
});

describe('audit.list: module settings only `customize` reads', () => {
  it('cuts before and after for a reader without customize', async () => {
    const key = 'navigation.desktop';
    await setTenantValue(ws.db, seedActor, {
      module: 'shell',
      key,
      value: 'bottom',
      expectedVersion: null,
    });
    const row = async (member: Member) =>
      (await walk({ action: 'settings.module.set' }, 100, member)).find(
        (i) => i.objectId === `shell.${key}`,
      )?.detail;
    expect(await row(ws.members.admin)).toMatchObject({ module: 'shell', key, after: 'bottom' });
    expect(Object.keys((await row(ws.members.admin)) ?? {})).toContain('before');
    expect(await row(auditor)).toEqual({ module: 'shell', key, version: expect.any(Number) });
    const line = (await exported('jsonl', auditor))
      .split('\n')
      .find((l) => l.includes('settings.module.set'));
    expect(Object.keys(JSON.parse(line as string).detail).sort()).toEqual([
      'key',
      'module',
      'version',
    ]);
  });
});

describe('audit.list: offline working sets only `customize` reads', () => {
  it('cuts the stored filter, which may name a hidden field, in the list and both files', async () => {
    const MARK = '987654321';
    const workingSet = {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'gt', left: { field: AMOUNT }, right: { value: MARK } } },
      maxRows: 500,
    };
    const set = { typeId: DEAL, before: null, after: workingSet };
    const change = { typeId: DEAL, before: workingSet, after: { ...workingSet, filter: null } };
    const removed = { typeId: DEAL, before: workingSet };
    const ids = await seedRows(
      [set, change, removed].map((detail) => ({
        table: 'tenant.audit_log_v2' as const,
        action: detail === removed ? 'offline.working_set_remove' : 'offline.working_set_set',
        kind: 'offline_working_set',
        object: DEAL,
        detail,
      })),
    );
    const details = async (member: Member) => {
      const rows = await walk({ objectKind: 'offline_working_set' }, 100, member);
      return ids.map((id) => rows.find((i) => i.id === id)?.detail);
    };
    expect(await details(ws.members.admin)).toEqual([set, change, removed]);
    // The auditor reads deals, without their amount, and holds no `customize`.
    expect(await details(auditor)).toEqual([{ typeId: DEAL }, { typeId: DEAL }, { typeId: DEAL }]);
    for (const format of ['csv', 'jsonl'] as const) {
      expect(await exported(format, ws.members.admin), format).toContain(MARK);
      const lines = (await exported(format, auditor))
        .split('\n')
        .filter((l) => l.includes('offline_working_set'));
      expect(lines, format).toHaveLength(ids.length);
      expect(lines.join('\n'), format).toContain(DEAL);
      expect(lines.join('\n'), format).not.toContain(MARK);
      expect(lines.join('\n'), format).not.toContain(AMOUNT);
    }
  });
});

describe('audit.list: payments only `customize` reads', () => {
  it('gives {} for the rows of payments and of the payment account, in the list and both files', async () => {
    const PAID_FOR = newId();
    const rows = [
      {
        action: 'payments.refund',
        kind: 'payment',
        detail: { refundId: newId(), referenceId: PAID_FOR, amountMinor: 7654321, currency: 'EUR' },
      },
      { action: 'payments.revive', kind: 'payments', detail: { count: 7654321, stuck: 0 } },
      { action: 'payments.account_connect', kind: 'payment_account', detail: { state: 'limited' } },
    ];
    // These are all the kinds the payments code writes rows of: a later one is added here too.
    const written = readdirSync(PAYMENTS_SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => [
        ...readFileSync(join(PAYMENTS_SRC, f), 'utf8').matchAll(
          /\bobject(?::| =) \{ kind: '(\w+)'/g,
        ),
      ])
      .map((found) => found[1]);
    expect(written.length).toBeGreaterThanOrEqual(15);
    expect([...new Set(written)].sort()).toEqual(rows.map((r) => r.kind).sort());
    const ids = await seedRows(rows.map((r) => ({ table: 'tenant.audit_log_v2' as const, ...r })));
    const details = async (member: Member) => {
      const seen = await Promise.all(
        rows.map(({ kind }) => walk({ objectKind: kind }, 100, member)),
      );
      return ids.map((id) => seen.flat().find((i) => i.id === id)?.detail);
    };
    expect(await details(ws.members.admin)).toEqual(rows.map((r) => r.detail));
    // The auditor holds `manageMembers` and no `customize`.
    expect(await details(auditor)).toEqual([{}, {}, {}]);
    for (const format of ['csv', 'jsonl'] as const) {
      expect(await exported(format, ws.members.admin), format).toContain(PAID_FOR);
      const lines = (await exported(format, auditor))
        .split('\n')
        .filter((l) => l.includes('payments.'));
      expect(lines, format).toHaveLength(ids.length);
      expect(lines.join('\n'), format).not.toMatch(new RegExp(`${PAID_FOR}|7654321|limited`));
    }
  });
});

describe('audit.list: counts of records', () => {
  const UNIQUE_FIELD = COMPANY_NAME;
  let messageId: string;
  let conversationRecord: string;

  beforeAll(async () => {
    const schema = await publishedSchema(ws.tenantId);
    const inbox: InboxBindings = await bindInbox(ws.db, seedActor, schema);
    const { store } = await inboxRecords(ws.tenantId);
    const { lead: l, inbox_conversation: c, inbox_message: m } = inbox;
    const lead = await store.create(l.typeId, { values: { [l.fields.name]: 'Counted' } });
    const conversation = await store.create(CONVERSATION, {
      values: {
        [c.fields.subject]: 'Counted',
        [c.fields.status]: 'open',
        [c.fields.lead]: lead.id,
      },
    });
    const message = await store.create(MESSAGE, {
      values: {
        [m.fields.conversation]: conversation.id,
        [m.fields.direction]: 'out',
        [m.fields.author]: 'member',
        [m.fields.sent_at]: '2026-03-03T03:03:03Z',
      },
    });
    messageId = message.id;
    conversationRecord = conversation.id;
  }, 60_000);

  it('an export, an import and its end: {} for an unreadable type, no count under a read rule', async () => {
    const admin = app.as(ws.members.admin.session, ws.host);
    const imports: Record<string, string> = {};
    for (const typeId of [DEAL, COMPANY]) {
      const file = await answer(admin.call('records.exportCsv', { typeId }));
      expect(file.status, JSON.stringify(file.data)).toBe(200);
      const started = await answer<{ importId: string }>(
        admin.call('records.importStart', {
          typeId,
          mode: 'create',
          csv: typeId === DEAL ? 'name,stage\r\nCounted,lead\r\n' : 'name\r\nCounted\r\n',
        }),
      );
      expect(started.status, JSON.stringify(started.data)).toBe(200);
      imports[typeId] = started.data.importId;
      const cancelled = await admin.call('records.importCancel', started.data);
      expect(cancelled.status).toBe(200);
    }
    const [deals, companies] = [imports[DEAL] as string, imports[COMPANY] as string];
    // The rows the import job wrote before its detail named the type.
    const done = { status: 'done', created: 1, updated: 0 };
    await seedRows(
      [deals, companies, newId()].map((importId) => ({
        table: 'tenant.audit_log_v2' as const,
        action: 'audit.test.import.done',
        kind: 'import',
        object: importId,
        detail: { importId, ...done },
      })),
    );

    const rowsOf = async (member: Member) => {
      const all = [
        ...(await walk({ action: 'records.exported' }, 100, member)),
        ...(await walk({ objectKind: 'import' }, 100, member)),
      ];
      return (action: string, object: string) =>
        all.find((i) => i.action === action && i.objectId === object)?.detail;
    };
    const start = (typeId: string) => ({
      importId: imports[typeId],
      typeId,
      mode: 'create',
      rows: 1,
    });
    const cancel = (typeId: string) => ({
      importId: imports[typeId],
      typeId,
      status: 'cancelled',
    });
    // The auditor reads no company: nothing tells how many there are.
    const asAuditor = await rowsOf(auditor);
    expect(asAuditor('records.exported', COMPANY)).toEqual({});
    for (const action of ['import.start', 'import.cancel', 'audit.test.import.done']) {
      expect(asAuditor(action, companies), action).toEqual({});
    }
    // The admin reads all of both types and sees the rows as written.
    const asAdmin = await rowsOf(ws.members.admin);
    for (const typeId of [DEAL, COMPANY]) {
      const id = imports[typeId] as string;
      expect(asAdmin('records.exported', typeId)).toEqual({
        typeId,
        rows: expect.any(Number),
        truncated: false,
      });
      expect(asAdmin('import.start', id)).toEqual(start(typeId));
      expect(asAdmin('import.cancel', id)).toEqual(cancel(typeId));
      expect(asAdmin('audit.test.import.done', id)).toEqual({ importId: id, ...done });
    }
    // So does the auditor for the deals: all of them are readable, though not their amount.
    expect(asAuditor('records.exported', DEAL)).toEqual(asAdmin('records.exported', DEAL));
    expect(asAuditor('import.start', deals)).toEqual(start(DEAL));
    expect(asAuditor('audit.test.import.done', deals)).toEqual({ importId: deals, ...done });
    const lines = (await exported('jsonl', auditor)).split('\n');
    const line = lines.find((l) => l.includes('"records.exported"') && l.includes(COMPANY));
    expect(JSON.parse(line as string).detail).toEqual({});
    // Only the deals of one stage: the counts take in deals this reader cannot see.
    await asRole(NARROW, async (detailOf) => {
      expect(await detailOf('records.exported', DEAL)).toEqual({ typeId: DEAL });
      expect(await detailOf('import.start', deals)).toEqual({
        importId: deals,
        typeId: DEAL,
        mode: 'create',
      });
      expect(await detailOf('audit.test.import.done', deals)).toEqual({
        importId: deals,
        status: 'done',
      });
    });
  });

  it('a recalculation, the build of an index and of a unique field', async () => {
    const of = (action: string, kind: string, object: string, detail: unknown) => ({
      table: 'tenant.audit_log_v2' as const,
      action: `audit.test.${action}`,
      kind,
      object,
      detail,
    });
    const recalculated = { typeId: DEAL, count: 7, changed: 3 };
    const filled = { typeId: DEAL, fieldId: AMOUNT, count: 7, ready: false };
    const built = { fieldId: UNIQUE_FIELD, state: 'building', count: 7 };
    await seedRows([
      of('recalculated', 'type', DEAL, recalculated),
      of('nameless', 'type', COMPANY, { count: 7 }),
      of('filled', 'record_index_field', AMOUNT, filled),
      of('built', 'field', UNIQUE_FIELD, built),
      of('gone', 'field', newId(), { state: 'building', count: 7 }),
    ]);
    const detailOf = async (action: string, member: Member) =>
      (await walk({ action: `audit.test.${action}` }, 10, member))[0]?.detail;
    const admin = ws.members.admin;
    expect(await detailOf('recalculated', admin)).toEqual(recalculated);
    expect(await detailOf('filled', admin)).toEqual(filled);
    expect(await detailOf('built', admin)).toEqual(built);
    expect(await detailOf('recalculated', auditor)).toEqual(recalculated);
    // A count about a field hidden from the reader.
    expect(await detailOf('filled', auditor)).toEqual({
      typeId: DEAL,
      fieldId: AMOUNT,
      ready: false,
    });
    expect(await detailOf('nameless', auditor)).toEqual({});
    expect(await detailOf('built', auditor)).toEqual({});
    await asRole(NARROW, async (narrow) => {
      expect(await narrow('audit.test.recalculated')).toEqual({ typeId: DEAL });
    });
    // A field no type has now: whose records were counted is not known.
    expect(await detailOf('gone', admin)).toEqual({});
  });

  it('the rows of the inbox and the schedule about their records', async () => {
    const conversationId = newId();
    const row = (action: string, kind: string, object: string, detail: unknown) => ({
      table: 'tenant.audit_log_v2' as const,
      action,
      kind,
      object,
      detail,
    });
    const sent = { conversationId, author: 'member' };
    const assigned = { conversationId, newLead: false, newConversation: true, leadCandidates: 4 };
    const swept = { deleted: [], checked: 5 };
    // A read mark of a chat (TINB2): about the channel, with the count of the messages it changed.
    const channelId = newId();
    const marked = { channelId, status: 'read', changed: 6 };
    await seedRows([
      row('inbox.message.send', 'inbox_message', messageId, sent),
      row('inbox.message.assign', 'inbox_message', messageId, assigned),
      row('inbox.conversation.takeOver', 'inbox_conversation', conversationId, {
        held: 3,
        until: null,
      }),
      row('schedule.holds.sweep', 'schedule_holds_sweep', ws.tenantId, swept),
      row('inbox.message.status', 'inbox_channel', channelId, marked),
    ]);
    const detailOf = async (action: string, member: Member) =>
      (await walk({ action }, 10, member))[0]?.detail;
    const admin = ws.members.admin;
    expect(await detailOf('inbox.message.send', admin)).toEqual(sent);
    expect(await detailOf('inbox.message.assign', admin)).toEqual(assigned);
    expect(await detailOf('inbox.conversation.takeOver', admin)).toEqual({ held: 3, until: null });
    expect(await detailOf('schedule.holds.sweep', admin)).toEqual(swept);
    // Messages without their author, no lead and no conversation.
    expect(await detailOf('inbox.message.send', auditor)).toEqual({ conversationId });
    expect(await detailOf('inbox.message.assign', auditor)).toEqual({
      conversationId,
      newConversation: true,
    });
    expect(await detailOf('inbox.conversation.takeOver', auditor)).toEqual({});
    expect(await detailOf('schedule.holds.sweep', auditor)).toEqual(swept);
    expect(await detailOf('inbox.message.status', admin)).toEqual(marked);
    await asRole(NARROW, async (narrow) => {
      expect(await narrow('inbox.message.send')).toEqual({});
      expect(await narrow('schedule.holds.sweep')).toEqual({});
      expect(await narrow('inbox.message.status')).toEqual({ channelId, status: 'read' });
    });
  });

  it('the AI state in the release of a conversation, for who sees that field', async () => {
    const released = { released: 1, aiState: 'on' };
    await seedRows([
      {
        table: 'tenant.audit_log_v2',
        action: 'inbox.conversation.release',
        kind: 'inbox_conversation',
        object: conversationRecord,
        detail: released,
      },
    ]);
    const detailOf = async (member: Member) =>
      (await walk({ action: 'inbox.conversation.release' }, 10, member))[0]?.detail;
    expect(await detailOf(ws.members.admin)).toEqual(released);
    expect(await detailOf(auditor)).toEqual({});
    await asRole(NO_AI_STATE, async (hidden) => {
      expect(await hidden('inbox.conversation.release')).toEqual({ released: 1 });
    });
  });

  it('a stored inbox binding that lacks a type: the log is read, the rows of that type give {}', async () => {
    const conversationId = newId();
    await seedRows(
      (['lead', 'inbox_message'] as const).map((kind) => ({
        table: 'tenant.audit_log_v2' as const,
        action: 'audit.test.unbound',
        kind,
        object: messageId,
        detail: { conversationId, leadCandidates: 4 },
      })),
    );
    const bindings = (set: string, params: unknown[]) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        const rows = await c.query(
          `update tenant.inbox_settings set bindings = ${set} where tenant_id = $1::uuid
           returning bindings->>'lead' as lead`,
          [ws.tenantId, ...params],
        );
        await c.query('commit');
        return rows;
      });
    const { stored } = await readBinding(ws.db);
    expect(await bindings(`bindings - 'lead'`, [])).toEqual([{ lead: null }]);
    try {
      const rows = await walk({ action: 'audit.test.unbound' }, 10, ws.members.admin);
      const detailOf = (kind: string) => rows.find((i) => i.objectKind === kind)?.detail;
      expect(detailOf('lead')).toEqual({});
      // Whose leads were counted is not known: the count goes, the message's row stays.
      expect(detailOf('inbox_message')).toEqual({ conversationId });
    } finally {
      await bindings('$2::text::jsonb', [JSON.stringify(stored)]);
    }
    expect((await readBinding(ws.db)).issues).toEqual([]);
  });

  it('the counts of all record types together, for who reads all of every type', async () => {
    const detail = {
      runId: 'r',
      tables: { records: { inserted: 9 } },
      outbox: { setAside: 2 },
      versions: { records: 12, legal_entities: 3 },
    };
    await seedRows([
      {
        table: 'tenant.audit_log_v2',
        action: 'audit.test.split',
        kind: 'tenant_storage',
        detail: { stage: 'copy', rows: 9 },
      },
      {
        table: 'tenant.audit_log_v2',
        action: 'audit.test.restored',
        kind: 'tenant_restore_run',
        detail,
      },
    ]);
    const detailOf = async (action: string, member: Member) =>
      (await walk({ action }, 10, member))[0]?.detail;
    expect(await detailOf('audit.test.split', ws.members.admin)).toEqual({
      stage: 'copy',
      rows: 9,
    });
    expect(await detailOf('audit.test.restored', ws.members.admin)).toEqual(detail);
    expect(await detailOf('audit.test.split', auditor)).toEqual({ stage: 'copy' });
    expect(await detailOf('audit.test.restored', auditor)).toEqual({ runId: 'r' });
  });

  it('the upkeep of stored totals: its counts of records, for who reads all of every type', async () => {
    const seen = async (action: string, member: Member) =>
      (await walk({ action }, 10, member))[0]?.detail;
    // As `changeTotals` of `jobs/totals-sync.ts` writes them, for `totals.sync` and `totals.check`.
    const synced = { applied: 7, synced: 1 };
    const built = { built: 1000, live: 1, disabled: 0 };
    const deleted = { deleted: 12 };
    const rows = Object.entries({ synced, built, deleted }).map(([name, detail]) => ({
      table: 'tenant.audit_log_v2' as const,
      action: `audit.test.totals.${name}`,
      kind: 'totals',
      object: ws.tenantId,
      detail,
    }));
    await seedRows(rows);
    for (const { action, detail } of rows) {
      expect(await seen(action, ws.members.admin), action).toEqual(detail);
    }
    expect(await seen('audit.test.totals.synced', auditor)).toEqual({ synced: 1 });
    expect(await seen('audit.test.totals.built', auditor)).toEqual({ live: 1, disabled: 0 });
    expect(await seen('audit.test.totals.deleted', auditor)).toEqual({});
  });

  it('the records the assistant found for another member, for who reads all of every type', async () => {
    const conversationId = newId();
    // As `auditOf` of `ai/conversations.ts` writes it, for both actions.
    const exchange = {
      conversationId,
      questionMessageId: newId(),
      answerMessageId: newId(),
      questionSeq: 1,
      seq: 2,
      messageCount: 2,
      tokens: 120,
    };
    const actions = ['ai.conversation_create', 'ai.message_add'];
    await seedRows(
      actions.map((action) => ({
        table: 'tenant.audit_log_v2' as const,
        action,
        kind: 'ai_conversation',
        object: conversationId,
        detail: { ...exchange, groundsCount: 9 },
      })),
    );
    const lines = (await exported('jsonl', auditor)).split('\n');
    for (const action of actions) {
      const detailOf = async (member: Member) => (await walk({ action }, 10, member))[0]?.detail;
      expect(await detailOf(ws.members.admin), action).toEqual({ ...exchange, groundsCount: 9 });
      expect(await detailOf(auditor), action).toEqual(exchange);
      const line = lines.find((l) => l.includes(`"${action}"`) && l.includes(conversationId));
      expect(JSON.parse(line as string).detail, action).toEqual(exchange);
      await asRole(NARROW, async (narrow) => {
        expect(await narrow(action, conversationId), action).toEqual(exchange);
      });
    }
  });

  it('the records an import of another system wrote, for who reads all of every type', async () => {
    const [projectId, runId] = [newId(), newId()];
    // As `settleRun` of `intake/settle.ts` and `jobs/intake-sweep.ts` write them.
    const seeds = [
      ['intake.run.settle', 'intake_run', runId, { projectId, runId }, { written: 9, refused: 2 }],
      ['intake.run.clear_ledger', 'intake_run', runId, {}, { writes: 9 }],
      [
        'intake.project.delete',
        'intake_project',
        projectId,
        { runs: 3, projects: 1 },
        { links: 9 },
      ],
    ] as const;
    await seedRows(
      seeds.map(([action, kind, object, rest, counted]) => ({
        table: 'tenant.audit_log_v2' as const,
        action,
        kind,
        object,
        detail: { ...rest, ...counted },
      })),
    );
    for (const [action, , , rest, counted] of seeds) {
      const detailOf = async (member: Member) => (await walk({ action }, 10, member))[0]?.detail;
      expect(await detailOf(ws.members.admin), action).toEqual({ ...rest, ...counted });
      expect(await detailOf(auditor), action).toEqual(rest);
    }
  });

  it('the rows of API keys count calls and no records: whole for who manages the keys', async () => {
    // T09A: as `api-keys/store.ts` and the job `api_keys.audit` write them. No member of theirs
    // names a record type or counts records, so there is no type to name, and `apiKeys.list` and
    // `apiKeys.usage` show the same to the same grant.
    await overrideFeatures(ws.tenantId, { 'api.keys': true });
    const id = newId();
    const admin = testApp().as(ws.members.admin.session, ws.host);
    const roleId = NARROW;
    const made = await answer<{ id: string; key: string }>(
      admin.call('apiKeys.create', { id, name: 'Counted', roleId }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const usage = {
      hour: '2026-03-03T03:00:00.000Z',
      calls: 12,
      errors: 3,
      addresses: ['203.0.113.7'],
    };
    await seedRows([
      {
        table: 'tenant.audit_log_v2',
        action: 'api_key.usage',
        kind: 'api_key',
        object: id,
        detail: usage,
      },
    ]);
    const last4 = made.data.key.slice(-4);
    const created = { name: 'Counted', roleId, expiresAt: null, last4 };
    const rowsOf = async (member: Member) =>
      Object.fromEntries(
        (await walk({ objectKind: 'api_key' }, 100, member)).map((i) => [i.action, i.detail]),
      );
    for (const member of [ws.members.admin, auditor]) {
      expect(await rowsOf(member)).toEqual({ 'api_key.create': created, 'api_key.usage': usage });
    }
    // Only the deals of one stage, and no other type: these numbers tell nothing of either.
    await asRole(NARROW, async (detailOf) => {
      expect(await detailOf('api_key.usage', id)).toEqual(usage);
      expect(await detailOf('api_key.create', id)).toEqual(created);
    });
    expect(await exported('jsonl', auditor)).not.toContain(made.data.key.slice(-43));
  });

  it('what a key writes names its type: cut and hidden as a member’s own row is', async () => {
    const id = newId();
    const admin = testApp().as(ws.members.admin.session, ws.host);
    const made = await answer<{ key: string }>(
      admin.call('apiKeys.create', { id, name: 'Writer', roleId: ROLE_IDS.admin }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const write = async (typeId: string, values: Record<string, unknown>) => {
      const res = await testApp().fetch(
        new Request(`https://${ws.host}/api/v1/records/create`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${made.data.key}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ typeId, values }),
        }),
      );
      const row = (await res.json()) as { id: string };
      expect(res.status, JSON.stringify(row)).toBe(200);
      return row.id;
    };
    const deal = await write(DEAL, {
      [NAME]: 'By a key',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 4_711, currency: 'EUR' },
    });
    const company = await write(COMPANY, { [COMPANY_NAME]: 'By a key' });
    const rows = await walk({ action: 'record.create' }, 100, auditor);
    const row = (object: string) => rows.find((i) => i.objectId === object);
    expect(row(deal)?.detail).toMatchObject({
      typeId: DEAL,
      changes: { [NAME]: [null, 'By a key'] },
    });
    expect(withoutIds(JSON.stringify(row(deal)?.detail))).not.toContain('4711');
    expect(row(company)?.detail).toEqual({});
    expect(row(deal)).toMatchObject({ actorUserId: null, actorStaffId: null });
    expect(row(deal)?.requestId).toMatch(new RegExp(`^apikey:${id}:`));
  });

  it('a scheduled import: {} for an unreadable type, no count under a read rule', async () => {
    const at = '2026-03-03T03:00:00.000Z';
    // As `import-schedules/fire.ts` and `import-schedules/store.ts` write them.
    const rows = [DEAL, COMPANY].map((typeId) => {
      const id = newId();
      const by = { ownerUserId: newId(), connectionId: newId() };
      const outcome = { importId: newId(), code: null, rows: 7, status: 'active', manual: false };
      return {
        typeId,
        id,
        fire: { scheduleId: id, typeId, at, ...by, ...outcome },
        create: { version: 1, ...by, typeId },
      };
    });
    await seedRows(
      rows.flatMap((r) =>
        (['fire', 'create'] as const).map((verb) => ({
          table: 'tenant.audit_log_v2' as const,
          action: `import_schedule.${verb}`,
          kind: 'import_schedule',
          object: r.id,
          detail: r[verb],
        })),
      ),
    );
    const rowsOf = async (member: Member) => {
      const all = await walk({ objectKind: 'import_schedule' }, 100, member);
      return (verb: string, id: string) =>
        all.find((i) => i.action === `import_schedule.${verb}` && i.objectId === id)?.detail;
    };
    const asAdmin = await rowsOf(ws.members.admin);
    const asAuditor = await rowsOf(auditor);
    for (const r of rows) {
      for (const verb of ['fire', 'create'] as const) {
        expect(asAdmin(verb, r.id), verb).toEqual(r[verb]);
        // The auditor reads every deal and no company.
        expect(asAuditor(verb, r.id), verb).toEqual(r.typeId === DEAL ? r[verb] : {});
      }
    }
    const [deal, company] = rows as [(typeof rows)[number], (typeof rows)[number]];
    await asRole(NARROW, async (narrow) => {
      const { rows: _rows, ...fire } = deal.fire;
      expect(await narrow('import_schedule.fire', deal.id)).toEqual(fire);
      // Every number at the top goes, so the version of the schedule too.
      const { version: _version, ...create } = deal.create;
      expect(await narrow('import_schedule.create', deal.id)).toEqual(create);
      for (const verb of ['fire', 'create']) {
        expect(await narrow(`import_schedule.${verb}`, company.id), verb).toEqual({});
      }
    });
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
