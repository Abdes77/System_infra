// `GET /api/audit/export` (T12GS03c, docs/design/part-12.md 4.3, autobuild/SPEC.md Q12.84): the
// workspace's admins download their audit log. The checks answer as those of an rpc call of
// `audit.list` (`authorizeProcedure`: the same status and body for each refusal); the window is at
// most 366 days; both formats hold exactly the rows `audit.list` gives, over several pages; each
// download leaves one `audit.export` row and one event, a refused one none; and without that row
// nothing is sent.
import { createHash, randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import type * as DbModule from '@erp/db';
import { commitChange, OUTBOX_SOURCE, type OutboxEvent, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type * as RecordsModule from '@erp/records';
import { eraseRecordValues } from '@erp/records/erase';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { markAudit } from '../../../records/test/erase/marks.ts';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { csvLine, parseCsv, restore } from '../../src/procedures/csv.ts';
import { AUDIT_EXPORT_PAGE } from '../../src/routes/audit-export.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { cookieOf } from '../auth/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant } from '../print/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';
import { withoutIds } from '../without-ids.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

/** A seam of the masking: the call with this number (from 1) fails, or waits for `hold`; 0 none. */
const seam = vi.hoisted(() => ({
  failAt: 0,
  holdAt: 0,
  hold: Promise.resolve(),
  held: undefined as Promise<unknown> | undefined,
  calls: 0,
}));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  const auditDetailsFor: typeof real.auditDetailsFor = (deps, entries) => {
    seam.calls += 1;
    if (seam.calls === seam.failAt) return Promise.reject(new Error('the page failed'));
    if (seam.calls === seam.holdAt) {
      const held = seam.hold.then(() => real.auditDetailsFor(deps, entries));
      seam.held = held;
      return held;
    }
    return real.auditDetailsFor(deps, entries);
  };
  return { ...real, auditDetailsFor };
});

/** While `on`, no cursor of the log can be read (a time the reader's strict pattern refuses). */
const cursors = vi.hoisted(() => ({ on: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof DbModule>();
  const decodeAuditCursor: typeof real.decodeAuditCursor = (cursor) =>
    cursors.on ? null : real.decodeAuditCursor(cursor);
  return { ...real, decodeAuditCursor };
});

const DAY = 86_400_000;
const HEADER =
  'id,at,actorUserId,actorStaffId,staffName,action,objectKind,objectId,detail,requestId';
/** `manageMembers`, and deals without their amount. */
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
const seedActor = { userId: null, staffId: null, requestId: 'audit-export-seed' };

interface Item {
  id: string;
  at: string;
  actorUserId: string | null;
  actorStaffId: string | null;
  staffName: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: unknown;
  requestId: string | null;
}
type Query = Record<string, string>;

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let auditor: Member;
let window: { from: string; to: string };
const staff = newId();
const BULK = AUDIT_EXPORT_PAGE * 2 + 5;

const get = (
  query: Query,
  session: Pick<TestSession, 'cookie'> | null = ws.members.admin.session,
  host = ws.host,
  on = app,
) => on.as(session, host).get(`/api/audit/export?${new URLSearchParams(query)}`);

/** The error answer of the route, in the shape of the rpc answers. */
async function refusal(res: Response) {
  expect(res.headers.get('content-disposition')).toBeNull();
  expect(res.headers.get('cache-control')).toBe('no-store');
  const { json } = (await res.json()) as {
    json: { code: string; data?: { issues: { path: string; code: string }[] } };
  };
  return { status: res.status, data: json };
}

/** Every row `audit.list` gives for the filters. */
async function listed(filter: Record<string, unknown>, member: Member = ws.members.admin) {
  const items: Item[] = [];
  let cursor: string | null = null;
  do {
    const res: { status: number; data: { items: Item[]; nextCursor: string | null } } =
      await answer(
        app
          .as(member.session, ws.host)
          .call('audit.list', { ...filter, limit: 100, ...(cursor ? { cursor } : {}) }),
      );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    items.push(...res.data.items);
    cursor = res.data.nextCursor;
  } while (cursor);
  return items;
}

const jsonLines = (text: string): Item[] =>
  text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Item);

/** The rows of the CSV as `audit.list` answers them (the neutralising quote taken away). */
function csvItems(text: string): Item[] {
  const [header, ...rows] = parseCsv(text);
  expect(csvLine(header as string[])).toBe(HEADER);
  return rows.map((row) => {
    const cells = Object.fromEntries(
      row.map((cell, i) => [header?.[i], cell === '' ? null : restore(cell)]),
    ) as unknown as Item;
    return { ...cells, detail: JSON.parse(cells.detail as string) };
  });
}

const exportRows = () => listed({ action: 'audit.export' });

beforeAll(async () => {
  ws = await crmWorkspace('standard', [auditorRole]);
  auditor = ws.mover;
  await setUserRoles(ws.db, seedActor, auditor.userId, [AUDITOR]);
  await overrideFeatures(ws.tenantId, { 'audit.log': true });
  app = testApp();
  const from = new Date(Date.now() - DAY).toISOString();
  const deal = await app.as(ws.members.admin.session, ws.host).call('records.create', {
    typeId: DEAL,
    values: {
      [NAME]: '=1+1, "quoted" name',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 4200, currency: 'EUR' },
    },
  });
  expect(deal.status, JSON.stringify(deal.data)).toBe(200);
  const rows = [
    ...Array.from({ length: BULK }, (_, i) => ({
      action: 'export.test.bulk',
      staff: null as string | null,
      object: String(i),
      detail: { i } as unknown,
    })),
    {
      action: 'staff_access.read',
      staff,
      object: '-7',
      detail: { staffName: '=HYPERLINK("x")' },
    },
    { action: 'export.test.formula', staff, object: '@SUM(A1)', detail: '=2+2' },
    { action: '=export.test', staff: null, object: '+1', detail: -5 },
    { action: '\u200b=export.test', staff: null, object: '\uff0b1', detail: '\u200b=2' },
  ].map((r) => ({ ...r, id: newId() }));
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    await c.query(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, actor_user_id, actor_staff_id, action,
         object_kind, object_id, detail, request_id)
       select $1::uuid, r.id, now(), $2::uuid, r.staff, r.action, 'test', r.object, r.detail, null
         from jsonb_to_recordset($3::jsonb)
              as r(id uuid, staff uuid, action text, object text, detail jsonb)`,
      [ws.tenantId, ws.members.viewer.userId, JSON.stringify(rows)],
    );
    await c.query('commit');
  });
  // The window ends before the first export of this file, so no `audit.export` row is in it.
  window = { from, to: new Date().toISOString() };
  await new Promise((resolve) => setTimeout(resolve, 5));
}, 120_000);

describe('GET /api/audit/export: who may call it', () => {
  it('is 401 without a session and with a session of another workspace', async () => {
    const before = (await exportRows()).length;
    const none = await refusal(await get(window, null));
    expect([none.status, none.data.code]).toEqual([401, 'UNAUTHENTICATED']);
    // The same person is a member of both workspaces; the session is the other one's.
    const other = await seedTenant({
      subdomain: unique('auexp'),
      plan: 'standard',
      users: [ws.members.admin.email],
    });
    const theirs = await signInAs(ws.members.admin.email, other.host);
    const foreign = await refusal(await get(window, theirs));
    expect([foreign.status, foreign.data.code]).toEqual([401, 'UNAUTHENTICATED']);
    expect(await exportRows()).toHaveLength(before);
    // There the feature is off: the answer of an rpc call of a feature that is off.
    const off = await refusal(await get(window, theirs, other.host));
    const rpc = await app.as(theirs, other.host).call('audit.list', {});
    expect(off).toEqual(rpc);
    expect([off.status, off.data.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('is FORBIDDEN without manageMembers, as audit.list', async () => {
    const before = (await exportRows()).length;
    for (const member of [ws.members.sales, ws.members.viewer, ws.members.limited]) {
      const res = await refusal(await get(window, member.session));
      const rpc = await app.as(member.session, ws.host).call('audit.list', {});
      expect(res, member.role).toEqual(rpc);
      expect([res.status, res.data.code], member.role).toEqual([403, 'FORBIDDEN']);
    }
    expect(await exportRows()).toHaveLength(before);
  });

  it('is FORBIDDEN when a page of another hostname started it, and records nothing', async () => {
    const from = (site: string) =>
      app.fetch(
        new Request(`https://${ws.host}/api/audit/export?${new URLSearchParams(window)}`, {
          headers: { cookie: ws.members.admin.session.cookie, 'sec-fetch-site': site },
        }),
      );
    const before = (await exportRows()).length;
    for (const site of ['cross-site', 'same-site']) {
      const res = await refusal(await from(site));
      expect([res.status, res.data.code], site).toEqual([403, 'FORBIDDEN']);
    }
    expect(await exportRows()).toHaveLength(before);
    // A link of the workspace's own page, and an address typed in.
    for (const site of ['same-origin', 'none']) {
      const res = await from(site);
      expect(res.status, site).toBe(200);
      await res.text();
    }
    expect(await exportRows()).toHaveLength(before + 2);
  });

  it('answers in the read-only billing stage and not in the shut one', async () => {
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, $2, now())
           on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
          [ws.tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
        ),
      );
    const session = ws.members.admin.session;
    try {
      await overdue(15);
      const readOnly = testApp();
      const write = await answer<{ code: string }>(
        readOnly
          .as(session, ws.host)
          .call('records.create', { typeId: DEAL, values: { [NAME]: 'x', [STAGE]: 'lead' } }),
      );
      expect(write.data.code).toBe('TENANT_READ_ONLY');
      const res = await get({ ...window, action: '=export.test' }, session, ws.host, readOnly);
      expect(res.status).toBe(200);
      expect(csvItems(await res.text())).toHaveLength(1);
      await overdue(31);
      const shut = await refusal(await get(window, session, ws.host, testApp()));
      expect([shut.status, shut.data.code]).toEqual([402, 'TENANT_LOCKED']);
    } finally {
      await overdue(null);
    }
  });
});

describe('GET /api/audit/export: the query', () => {
  it('takes at most 366 days', async () => {
    const start = Date.parse('2024-01-01T00:00:00.000Z');
    const span = (ms: number) => ({
      from: '2024-01-01',
      to: new Date(start + ms).toISOString(),
    });
    const before = (await exportRows()).length;
    for (const days of [0, 365, 366]) {
      const res = await get(span(days * DAY));
      expect(res.status, `${days} days`).toBe(200);
      expect(await res.text()).toBe(`${HEADER}\r\n`);
    }
    expect(await exportRows()).toHaveLength(before + 3);
    for (const ms of [367 * DAY, 366 * DAY + 1, -1]) {
      const res = await refusal(await get(span(ms)));
      expect([res.status, res.data.code], `${ms} ms`).toEqual([422, 'VALIDATION']);
      expect(res.data.data?.issues).toEqual([{ path: 'to', code: 'out_of_range' }]);
    }
    expect(await exportRows()).toHaveLength(before + 3);
  });

  it('refuses what it cannot read, and records nothing', async () => {
    const before = (await exportRows()).length;
    const cases: [Query, { path: string; code: string }[]][] = [
      [
        {},
        [
          { path: 'from', code: 'required' },
          { path: 'to', code: 'required' },
        ],
      ],
      // A day that does not exist, a text only `Date.parse` takes, a time without its zone.
      [{ ...window, from: '2026-02-30' }, [{ path: 'from', code: 'invalid_date' }]],
      [{ ...window, to: '1 Jan 2026 ("a")' }, [{ path: 'to', code: 'invalid_date' }]],
      [{ ...window, to: '2026-01-01T00:00:00' }, [{ path: 'to', code: 'invalid_date' }]],
      [{ ...window, format: 'xlsx' }, [{ path: 'format', code: 'invalid_value' }]],
      [{ ...window, format: 'toString' }, [{ path: 'format', code: 'invalid_value' }]],
      [{ ...window, format: '' }, [{ path: 'format', code: 'invalid_value' }]],
      [{ ...window, staffOnly: 'yes' }, [{ path: 'staffOnly', code: 'invalid_value' }]],
      [{ ...window, actorUserId: 'me' }, [{ path: 'actorUserId', code: 'invalid_id' }]],
      [{ ...window, action: 'a'.repeat(201) }, [{ path: 'action', code: 'too_long' }]],
      [{ ...window, action: 'a\0b' }, [{ path: 'action', code: 'invalid_value' }]],
      [{ ...window, objectKind: '\0' }, [{ path: 'objectKind', code: 'invalid_value' }]],
    ];
    for (const [query, issues] of cases) {
      const res = await refusal(await get(query));
      expect([res.status, res.data.code], JSON.stringify(query)).toEqual([422, 'VALIDATION']);
      expect(res.data.data?.issues, JSON.stringify(query)).toEqual(issues);
    }
    // Another method is no route.
    const post = await app.fetch(
      new Request(`https://${ws.host}/api/audit/export?${new URLSearchParams(window)}`, {
        method: 'POST',
        headers: { cookie: ws.members.admin.session.cookie, origin: `https://${ws.host}` },
      }),
    );
    expect(post.status).toBe(404);
    expect(await exportRows()).toHaveLength(before);
  });
});

describe('GET /api/audit/export: the file', () => {
  it('holds exactly the rows of audit.list in both formats, over several pages', async () => {
    const expected = await listed(window);
    expect(expected.length).toBeGreaterThan(BULK);
    const csv = await get(window);
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(csv.headers.get('cache-control')).toBe('no-store');
    const day = (text: string) => text.slice(0, 10);
    const name = `audit-${day(window.from)}-${day(window.to)}`;
    expect(csv.headers.get('content-disposition')).toBe(`attachment; filename="${name}.csv"`);
    expect(csvItems(await csv.text())).toEqual(expected);

    const jsonl = await get({ ...window, format: 'jsonl' });
    expect(jsonl.headers.get('content-type')).toBe('application/x-ndjson');
    expect(jsonl.headers.get('content-disposition')).toBe(`attachment; filename="${name}.jsonl"`);
    const text = await jsonl.text();
    expect(text.endsWith('}\n')).toBe(true);
    expect(jsonLines(text)).toEqual(expected);
    expect(HEADER).toBe(Object.keys(expected[0] as Item).join(','));
  });

  it('holds the rows of the filters, with the staff names', async () => {
    const viewer = ws.members.viewer.userId;
    const filters: [Query, Record<string, unknown>, number][] = [
      [{ staffOnly: 'true' }, { staffOnly: true }, 2],
      [{ staffOnly: 'false', action: 'export.test.bulk' }, { action: 'export.test.bulk' }, BULK],
      [
        { actorUserId: viewer, objectKind: 'test' },
        { actorUserId: viewer, objectKind: 'test' },
        BULK + 4,
      ],
      [{ actorUserId: staff }, { actorUserId: staff }, 0],
      [{ objectKind: 'record', action: '' }, { objectKind: 'record' }, 1],
    ];
    for (const [query, input, count] of filters) {
      const expected = await listed({ ...window, ...input });
      expect(expected, JSON.stringify(query)).toHaveLength(count);
      const res = await get({ ...window, ...query, format: 'jsonl' });
      expect(jsonLines(await res.text()), JSON.stringify(query)).toEqual(expected);
    }
    const res = await get({ ...window, staffOnly: 'true', format: 'jsonl' });
    for (const item of jsonLines(await res.text())) {
      expect(item).toMatchObject({ actorStaffId: staff, staffName: '=HYPERLINK("x")' });
    }
  });

  it('cuts the fields hidden from the person who exports', async () => {
    const expected = await listed({ ...window, objectKind: 'record' }, auditor);
    for (const format of ['csv', 'jsonl']) {
      const query = { ...window, objectKind: 'record', format };
      const text = await (await get(query, auditor.session)).text();
      expect(format === 'csv' ? csvItems(text) : jsonLines(text)).toEqual(expected);
      expect(text).toContain(NAME);
      expect(text).not.toContain(AMOUNT);
      expect(withoutIds(text)).not.toContain('4200');
      expect(withoutIds(await (await get(query)).text())).toContain('4200');
    }
  });

  it('shows an erased value as empty, as the list does (T12IS03j)', async () => {
    const admin = ws.members.admin;
    const made = await app.as(admin.session, ws.host).call<{ id: string }>('records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'Deal of Nora Export',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 7300, currency: 'EUR' },
      },
    });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const { id } = made.data;
    const schema = await publishedSchema(ws.tenantId);
    const actor = { userId: admin.userId, staffId: null, requestId: 'test.erase' };
    const fieldIds = [NAME, AMOUNT];
    await commitChange(ws.db, {
      actor,
      action: 'test.erase',
      object: { kind: 'test', id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        eraseRecordValues(tx, schema, {
          ...{ typeId: DEAL, id, fieldIds, actor },
          cause: { kind: 'erasure' },
        }),
      audit: () => ({}),
      events: (r) => r.events,
    });
    // The row of the creation as the later walk over the log leaves it, and that of the erasure.
    expect(await markAudit({ tenantId: ws.tenantId, target: 'tenant' }, id, fieldIds)).toBe(2);

    const query = { from: window.to, to: new Date(Date.now() + 1000).toISOString() };
    const changesOf = (items: Item[]) =>
      items
        .filter((item) => item.objectId === id)
        .map((item) => (item.detail as { changes: Record<string, unknown> }).changes);
    for (const member of [admin, auditor]) {
      const expected = await listed({ ...query, objectKind: 'record' }, member);
      const [erasure, creation] = changesOf(expected);
      expect(erasure).toMatchObject({ [NAME]: [null, null] });
      expect(creation).toMatchObject({ [NAME]: [null, null], [STAGE]: [null, 'lead'] });
      for (const changes of [erasure, creation]) {
        if (member === admin) expect(changes?.[AMOUNT]).toEqual([null, null]);
        else expect(changes).not.toHaveProperty(AMOUNT);
      }
      expect(JSON.stringify(expected)).not.toContain('$erased');
      for (const format of ['csv', 'jsonl']) {
        const res = await get({ ...query, objectKind: 'record', format }, member.session);
        const text = await res.text();
        expect(format === 'csv' ? csvItems(text) : jsonLines(text)).toEqual(expected);
        expect(text).not.toContain('$erased');
      }
    }
  });

  it('neutralises the cells a spreadsheet would run', async () => {
    const text = await (await get({ ...window, objectKind: 'test' })).text();
    const rows = parseCsv(text).filter((row) => row[5] !== 'export.test.bulk');
    const cells = rows.slice(1).map((row) => [row[4], row[5], row[7], row[8]]);
    expect(cells).toHaveLength(4);
    expect(cells).toContainEqual([
      `'=HYPERLINK("x")`,
      'staff_access.read',
      `'-7`,
      JSON.stringify({ staffName: '=HYPERLINK("x")' }),
    ]);
    expect(cells).toContainEqual([
      `'=HYPERLINK("x")`,
      'export.test.formula',
      `'@SUM(A1)`,
      '"=2+2"',
    ]);
    expect(cells).toContainEqual(['', `'=export.test`, `'+1`, `'-5`]);
    expect(cells).toContainEqual(['', `\u200b'=export.test`, `'\uff0b1`, '"\u200b=2"']);
    for (const cell of rows.flat()) expect(cell).not.toMatch(/^[\s\u200b]*[=+\-@\uff0b]/);
  });
});

describe('GET /api/audit/export: the download is in the log', () => {
  it('writes one row and one event for each export', async () => {
    const events = () =>
      inTenant<Pick<OutboxEvent, 'payload'>>(
        ws.tenantId,
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = 'audit.exported' order by o.id`,
        [ws.tenantId],
      );
    const [rowsBefore, eventsBefore] = [await exportRows(), await events()];
    const filters = { actorUserId: ws.members.viewer.userId, objectKind: 'test' };
    const res = await get(
      { ...window, ...filters, staffOnly: 'true', format: 'jsonl' },
      auditor.session,
    );
    expect(res.status).toBe(200);
    await res.text();
    const rows = await exportRows();
    expect(rows).toHaveLength(rowsBefore.length + 1);
    const detail = { ...window, format: 'jsonl', filters: { ...filters, staffOnly: true } };
    expect(rows[0]).toMatchObject({
      actorUserId: auditor.userId,
      actorStaffId: null,
      objectKind: 'audit',
      objectId: ws.tenantId,
      detail,
      requestId: res.headers.get('x-request-id'),
    });
    const after = await events();
    expect(after).toHaveLength(eventsBefore.length + 1);
    expect(after.at(-1)?.payload).toEqual(detail);
  });

  it('writes none for a HEAD request, which gets the headers and no row', async () => {
    const before = (await exportRows()).length;
    const head = (query: Query, session: TestSession | null) =>
      app.fetch(
        new Request(`https://${ws.host}/api/audit/export?${new URLSearchParams(query)}`, {
          method: 'HEAD',
          headers: session ? { cookie: session.cookie } : {},
        }),
      );
    const res = await head(window, ws.members.admin.session);
    expect([res.status, await res.text()]).toEqual([200, '']);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toContain('attachment');
    expect(res.headers.get('cache-control')).toBe('no-store');
    // The checks are those of the download.
    expect((await head(window, null)).status).toBe(401);
    expect((await head(window, ws.members.viewer.session)).status).toBe(403);
    expect((await head({}, ws.members.admin.session)).status).toBe(422);
    expect(await exportRows()).toHaveLength(before);
  });

  it('names the staff member of a support session', async () => {
    const supportStaff = await supportStaffMember();
    const token = randomBytes(32).toString('hex');
    await withConn('admin', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, 'Dana Support', now() + interval '60 seconds')`,
        [
          newId(),
          createHash('sha256').update(token).digest('hex'),
          ws.members.admin.userId,
          ws.tenantId,
          supportStaff,
        ],
      ),
    );
    const redeemed = await app.as(null, ws.host).get(`/api/handoff/redeem?token=${token}`);
    expect(redeemed.status).toBe(302);
    const res = await get(window, { cookie: cookieOf(redeemed) });
    expect(res.status).toBe(200);
    await res.text();
    expect((await exportRows())[0]).toMatchObject({
      actorUserId: ws.members.admin.userId,
      actorStaffId: supportStaff,
      staffName: 'Dana Support',
    });
  });

  it('sends nothing when the row cannot be written', async () => {
    const before = (await exportRows()).length;
    const reported: unknown[] = [];
    const failing = testApp({ reportError: (error) => void reported.push(error) });
    const remove = registerPreCommitCheck(async (change) => {
      if (change.action === 'audit.export' && change.object.id === ws.tenantId) {
        throw new Error('no audit row');
      }
    });
    try {
      for (const format of ['csv', 'jsonl']) {
        const res = await get({ ...window, format }, undefined, ws.host, failing);
        expect(res.status).toBe(500);
        expect(res.headers.get('content-disposition')).toBeNull();
        const text = await res.text();
        expect(text).toContain('INTERNAL_SERVER_ERROR');
        expect(text).not.toContain('export.test');
      }
    } finally {
      remove();
    }
    expect(reported).toHaveLength(2);
    expect(await exportRows()).toHaveLength(before);
  });

  it('breaks the download off when a later page fails, and reports it', async () => {
    const reported: string[] = [];
    const failing = testApp({
      reportError: (error, at) => void reported.push(`${(error as Error).message} ${at.requestId}`),
    });
    try {
      // The first page: an error answer.
      Object.assign(seam, { calls: 0, failAt: 1 });
      const first = await refusal(await get(window, undefined, ws.host, failing));
      expect(first.status).toBe(500);
      expect(reported).toHaveLength(1);
      // The second page: the body fails, so no client takes the file for whole.
      Object.assign(seam, { calls: 0, failAt: 2 });
      const res = await get(window, undefined, ws.host, failing);
      expect(res.status).toBe(200);
      await expect(res.text()).rejects.toThrow('the page failed');
      expect(reported.slice(1)).toEqual([`the page failed ${res.headers.get('x-request-id')}`]);
    } finally {
      Object.assign(seam, { calls: 0, failAt: 0 });
    }
  });

  it('breaks the download off when the cursor of the next page cannot be read', async () => {
    const reported: string[] = [];
    const failing = testApp({
      reportError: (error) => void reported.push((error as Error).message),
    });
    try {
      cursors.on = true;
      const res = await get(window, undefined, ws.host, failing);
      expect(res.status).toBe(200);
      // Read by hand and not to its end: a file that starts again from the newest row has none.
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      expect((await reader.read()).done).toBe(false);
      const second = await reader.read().then(
        () => 'the file goes on',
        (error: Error) => error.message,
      );
      expect(second).toBe('audit export: the cursor of the next page could not be read');
      expect(reported).toEqual(['audit export: the cursor of the next page could not be read']);
    } finally {
      cursors.on = false;
    }
  });

  it('reports nothing when the caller leaves while a page is read', async () => {
    const reported: unknown[] = [];
    const watching = testApp({ reportError: (error) => void reported.push(error) });
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      Object.assign(seam, { calls: 0, holdAt: 2, hold, held: undefined });
      const res = await get(window, undefined, ws.host, watching);
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      expect((await reader.read()).done).toBe(false);
      const second = reader.read();
      await vi.waitFor(() => expect(seam.held).toBeDefined());
      await reader.cancel();
      expect((await second).done).toBe(true);
      release();
      await seam.held;
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(reported).toEqual([]);
      expect(seam.calls).toBe(2);
    } finally {
      release();
      Object.assign(seam, { calls: 0, holdAt: 0, held: undefined });
    }
  });
});
