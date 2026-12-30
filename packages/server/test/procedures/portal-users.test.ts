// `portalUsers.*` (T20AS12; docs/design/part-20.md 2.6, 2.17, 4.4, 4.6): who may call them, every
// refusal of an invitation (the address, a taken address whatever its case, the name, a linked
// record the caller cannot read or of another tenant), the invitation in the fake inbox with its
// link, the list (labels through the caller's own store, a literal search, the cursor, the status),
// the version rule, and that a new address, disabling and removing end every session and code at
// once. `enable` gives back `invited` or `active`, `sessionsEnd` counts, the sixth invitation in 24
// hours is refused, and no audit detail or event payload holds an address.
import type { ConfigObject } from '@erp/config';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { portalUrlFor } from '../../src/portal/domain.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from './support.ts';

interface Row {
  id: string;
  email: string;
  name: string;
  status: 'invited' | 'active' | 'disabled';
  record: { typeId: string; id: string; label: string | null } | null;
  roleIds: string[];
  invitedAt: string;
  activatedAt: string | null;
  lastSignInAt: string | null;
  version: number;
}
interface Issue {
  path: string;
  code: string;
}
type Who = 'admin' | 'sales' | 'viewer' | 'limited' | 'manager';

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
/** A role of the tenant itself: it may manage members and read companies, never deals. */
const MANAGER_ROLE = '0190f300-0000-7000-8000-000000002012';
const managerRole: ConfigObject = {
  id: MANAGER_ROLE,
  kind: 'role',
  key: 'x_portal_manager',
  rev: 1,
  body: {
    name: { en: 'Portal manager' },
    grants: { manageMembers: true },
    rules: { [COMPANY]: { read: { allow: true } } },
  },
};
const seedActor = { userId: null, staffId: null, requestId: 'portal-users-seed' };

const app = testApp();
let ws: Workspace;
/** A tenant on the same template: its records are not ws's. */
let other: Workspace;
/** A tenant whose plan does not have the feature `portal`. */
let plain: { host: string; cookie: string };
let companyId: string;
let dealId: string;
let otherCompanyId: string;

const address = (label = 'pu') => `${unique(label)}@example.test`;

const as = (who: Who) =>
  who === 'manager' ? app.as(ws.mover.session, ws.host) : app.as(ws.members[who].session, ws.host);
const call = <T>(path: string, input?: unknown, who: Who = 'admin') =>
  answer<T>(as(who).call(path, input));
const issuesOf = (data: unknown): Issue[] =>
  (data as { data?: { issues?: Issue[] } }).data?.issues ?? [];

async function invite(input: Record<string, unknown>, who: Who = 'admin'): Promise<Row> {
  const res = await call<Row>('portalUsers.invite', { name: 'Portal person', ...input }, who);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
}

/** Runs `sql` as the table owner inside the tenant's database, the tenant set. */
async function owned<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = (await c.query(sql, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** Two sessions and one sign-in code of the portal user. */
async function seedAccess(portalUserId: string): Promise<void> {
  for (const remember of [false, true]) {
    await owned(
      `insert into tenant.portal_sessions
         (tenant_id, id, portal_user_id, token_hash, host, remember, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'x.portal.example.test', $5, now() + interval '1 hour')`,
      [ws.tenantId, newId(), portalUserId, newId(), remember],
    );
  }
  await owned(
    `insert into tenant.portal_codes (tenant_id, id, portal_user_id, code_hash, expires_at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, now() + interval '10 minutes')`,
    [ws.tenantId, newId(), portalUserId, newId()],
  );
}
/** The portal user's sessions and codes still stored. */
async function access(portalUserId: string): Promise<{ sessions: number; codes: number }> {
  const [row] = await owned<{ sessions: number; codes: number }>(
    `select (select count(*)::int from tenant.portal_sessions where portal_user_id = $1::uuid) as sessions,
            (select count(*)::int from tenant.portal_codes where portal_user_id = $1::uuid) as codes`,
    [portalUserId],
  );
  return row ?? { sessions: -1, codes: -1 };
}

/** A portal user written directly (no invitation sent). */
async function seedUser(status: 'invited' | 'active' = 'invited'): Promise<string> {
  const id = newId();
  await owned(
    `insert into tenant.portal_users (tenant_id, id, email, name, status, activated_at)
     values ($1::uuid, $2::uuid, $3, 'Seeded person', $4, case when $4 = 'active' then now() end)`,
    [ws.tenantId, id, address('seed'), status],
  );
  return id;
}

beforeAll(async () => {
  [ws, other] = await Promise.all([crmWorkspace('standard', [managerRole]), crmWorkspace()]);
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [MANAGER_ROLE]);
  // `portal` on (its key first: no migration fills it), and external mail allowed.
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'portal',
    ]);
    for (const tenantId of [ws.tenantId, other.tenantId]) {
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features, limits)
         values ($1::uuid, $2::jsonb, $3::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || $2::jsonb,
               limits = platform.tenant_overrides.limits || $3::jsonb`,
        [tenantId, JSON.stringify({ portal: true }), JSON.stringify({ 'email.external': 1000 })],
      );
    }
  });
  const email = address('plain');
  const seeded = await seedTenant({ subdomain: unique('pl'), plan: 'standard', users: [email] });
  plain = { host: seeded.host, cookie: (await signInAs(email, seeded.host)).cookie };

  const create = async (w: Workspace, typeId: string, values: Record<string, unknown>) => {
    const res = await app
      .as(w.members.admin.session, w.host)
      .call('records.create', { typeId, values });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return (res.data as { id: string }).id;
  };
  [companyId, dealId, otherCompanyId] = await Promise.all([
    create(ws, COMPANY, { [COMPANY_NAME]: 'Acme Portal Company' }),
    create(ws, DEAL, {
      [NAME]: 'Portal deal',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 1, currency: 'EUR' },
    }),
    create(other, COMPANY, { [COMPANY_NAME]: 'Other tenant company' }),
  ]);
}, 60_000);

/** Every procedure with an input that would be valid. */
const everyCall = (): [string, unknown][] => {
  const id = newId();
  return [
    ['portalUsers.list', {}],
    ['portalUsers.invite', { email: address(), name: 'Nobody' }],
    ['portalUsers.update', { id, version: 1, name: 'Nobody' }],
    ['portalUsers.disable', { id }],
    ['portalUsers.enable', { id }],
    ['portalUsers.remove', { id }],
    ['portalUsers.resendInvitation', { id }],
    ['portalUsers.resetSignIn', { id }],
    ['portalUsers.sessionsEnd', { id }],
  ];
};

describe('who may call', () => {
  it('refuses a member without manageMembers on all nine procedures', async () => {
    for (const who of ['sales', 'viewer', 'limited'] as const) {
      for (const [path, input] of everyCall()) {
        expect([who, path, (await as(who).call(path, input)).status]).toEqual([who, path, 403]);
      }
    }
  });

  it('answers NOT_FOUND on all nine while the feature portal is off', async () => {
    const client = app.as({ cookie: plain.cookie }, plain.host);
    for (const [path, input] of everyCall()) {
      expect([path, (await client.call(path, input)).status]).toEqual([path, 404]);
    }
  });
});

describe('invite', () => {
  it('stores the address trimmed and lower cased, links the record and sends the invitation with its link', async () => {
    const since = Date.now();
    const email = address('Invite');
    const row = await invite({
      email: `  ${email.toUpperCase()} `,
      name: '  Ada Customer ',
      record: { typeId: COMPANY, id: companyId },
    });
    expect(row).toMatchObject({
      email: email.toLowerCase(),
      name: 'Ada Customer',
      status: 'invited',
      record: { typeId: COMPANY, id: companyId, label: 'Acme Portal Company' },
      roleIds: [],
      activatedAt: null,
      lastSignInAt: null,
      version: 1,
    });
    const [mail, ...more] = await readFakeInboxSince(email.toLowerCase(), since);
    expect(more).toEqual([]);
    const sub = ws.host.split('.')[0] as string;
    const link = `${portalUrlFor(sub, '/signin')}#email=${encodeURIComponent(email.toLowerCase())}`;
    expect(mail?.text).toContain(link);
    expect(mail?.tenantId).toBe(ws.tenantId);
    const [message] = await owned<Record<string, unknown>>(
      `select kind, ref_kind, ref_id from tenant.email_messages where ref_id = $1`,
      [row.id],
    );
    expect(message).toEqual({ kind: 'portal.invitation', ref_kind: 'portal_user', ref_id: row.id });
  });

  it('refuses an implausible address, a missing or too long name, and names every issue', async () => {
    const before = await owned<{ n: number }>('select count(*)::int as n from tenant.portal_users');
    for (const email of [
      'not-an-address',
      'two@at@example.test',
      'a b@example.test',
      '@x.test',
      '',
    ]) {
      const res = await call('portalUsers.invite', { email, name: 'X' });
      expect([email, res.status, issuesOf(res.data)]).toEqual([
        email,
        422,
        [{ path: 'email', code: 'invalid_email' }],
      ]);
    }
    const blank = await call('portalUsers.invite', { email: 'bad', name: '   ' });
    expect(issuesOf(blank.data)).toEqual([
      { path: 'email', code: 'invalid_email' },
      { path: 'name', code: 'required' },
    ]);
    const long = await call('portalUsers.invite', { email: address(), name: 'n'.repeat(101) });
    expect(issuesOf(long.data)).toEqual([{ path: 'name', code: 'too_long' }]);
    expect(
      (await call('portalUsers.invite', { email: address(), name: 'n'.repeat(100) })).status,
    ).toBe(200);
    const after = await owned<{ n: number }>('select count(*)::int as n from tenant.portal_users');
    expect(after[0]?.n).toBe((before[0]?.n ?? 0) + 1);
  });

  it('refuses an address that is taken, whatever its case', async () => {
    const email = address('taken');
    await invite({ email });
    const res = await call('portalUsers.invite', { email: ` ${email.toUpperCase()}`, name: 'Y' });
    expect([res.status, issuesOf(res.data)]).toEqual([422, [{ path: 'email', code: 'taken' }]]);
  });

  it('refuses a record the caller cannot read, an unknown one and one of another tenant', async () => {
    const cases: [Who, unknown][] = [
      ['manager', { typeId: DEAL, id: dealId }],
      ['admin', { typeId: COMPANY, id: newId() }],
      ['admin', { typeId: COMPANY, id: otherCompanyId }],
      ['admin', { typeId: newId(), id: companyId }],
      ['admin', { typeId: COMPANY, id: 'no-uuid' }],
    ];
    for (const [who, record] of cases) {
      const res = await call('portalUsers.invite', { email: address(), name: 'Z', record }, who);
      expect([who, record, res.status, issuesOf(res.data)]).toEqual([
        who,
        record,
        422,
        [{ path: 'record', code: 'unknown_record' }],
      ]);
    }
    // The manager may link a company, which they read.
    const row = await invite(
      { email: address(), record: { typeId: COMPANY, id: companyId } },
      'manager',
    );
    expect(row.record?.label).toBe('Acme Portal Company');
  });
});

describe('list', () => {
  it("gives a record's label only to a caller who may read it", async () => {
    const tag = unique('lbl');
    const row = await invite({ email: address(tag), record: { typeId: DEAL, id: dealId } });
    const seen = async (who: Who) =>
      (await call<{ users: Row[] }>('portalUsers.list', { search: tag }, who)).data.users;
    expect((await seen('admin')).map((u) => u.record)).toEqual([
      { typeId: DEAL, id: dealId, label: 'Portal deal' },
    ]);
    expect((await seen('manager')).map((u) => [u.id, u.record])).toEqual([
      [row.id, { typeId: DEAL, id: dealId, label: null }],
    ]);
  });

  it('searches email and name literally, ignoring case, with % and _', async () => {
    const tag = unique('srch');
    const percent = await invite({ email: address(), name: `${tag} 100% sure` });
    const underscore = await invite({ email: address(), name: `${tag} Under_score` });
    const lookalike = await invite({ email: address(), name: `${tag} UnderXscore 1000 sure` });
    const byMail = await invite({ email: address(`${tag}mail`), name: 'Mail match' });
    const found = async (search: string) =>
      (await call<{ users: Row[] }>('portalUsers.list', { search })).data.users.map((u) => u.id);
    expect(await found(`${tag} 100%`)).toEqual([percent.id]);
    expect(await found('r_s')).toEqual(expect.arrayContaining([underscore.id]));
    expect(await found(`${tag} Under_`)).toEqual([underscore.id]);
    expect((await found(`${tag} %`)).length).toBe(0);
    expect(await found(`${tag.toUpperCase()}MAIL`)).toEqual([byMail.id]);
    expect(await found(tag)).toEqual(
      expect.arrayContaining([percent.id, underscore.id, lookalike.id, byMail.id]),
    );
  });

  it('pages by email with a cursor and filters by status', async () => {
    const tag = unique('page');
    const made: Row[] = [];
    for (const letter of ['c', 'a', 'b'])
      made.push(await invite({ email: `${letter}${tag}@example.test` }));
    const sorted = made.map((r) => r.email).sort();
    const first = await call<{ users: Row[]; nextCursor: string | null }>('portalUsers.list', {
      search: tag,
      limit: 2,
    });
    expect(first.data.users.map((u) => u.email)).toEqual(sorted.slice(0, 2));
    expect(first.data.nextCursor).toBe(first.data.users[1]?.id);
    const second = await call<{ users: Row[]; nextCursor: string | null }>('portalUsers.list', {
      search: tag,
      limit: 2,
      cursor: first.data.nextCursor,
    });
    expect(second.data.users.map((u) => u.email)).toEqual(sorted.slice(2));
    expect(second.data.nextCursor).toBeNull();
    for (const cursor of ['nope', newId()]) {
      const bad = await call('portalUsers.list', { cursor });
      expect([bad.status, issuesOf(bad.data)]).toEqual([
        422,
        [{ path: 'cursor', code: 'invalid_cursor' }],
      ]);
    }
    expect((await call('portalUsers.list', { limit: 101 })).status).toBe(400);
    const disabled = made[0] as Row;
    expect((await call('portalUsers.disable', { id: disabled.id })).status).toBe(200);
    const only = async (status: string) =>
      (await call<{ users: Row[] }>('portalUsers.list', { search: tag, status })).data.users.map(
        (u) => u.id,
      );
    expect(await only('disabled')).toEqual([disabled.id]);
    expect((await only('invited')).sort()).toEqual([made[1]?.id, made[2]?.id].sort());
    expect(await only('active')).toEqual([]);
  });
});

describe('update', () => {
  it('answers NOT_FOUND for an unknown id and CONFLICT for a stale version', async () => {
    for (const id of [newId(), 'not-a-uuid']) {
      expect((await call('portalUsers.update', { id, version: 1, name: 'X' })).status).toBe(404);
    }
    const row = await invite({ email: address() });
    const renamed = await call<Row>('portalUsers.update', { id: row.id, version: 1, name: 'New' });
    expect(renamed.data).toMatchObject({ name: 'New', version: 2, email: row.email });
    const stale = await call('portalUsers.update', { id: row.id, version: 1, name: 'Old' });
    expect(stale.status).toBe(409);
    const taken = await invite({ email: address() });
    const clash = await call('portalUsers.update', { id: row.id, version: 2, email: taken.email });
    expect([clash.status, issuesOf(clash.data)]).toEqual([422, [{ path: 'email', code: 'taken' }]]);
  });

  it('ends every session and code on a new address only, and unlinks the record with null', async () => {
    const row = await invite({ email: address(), record: { typeId: COMPANY, id: companyId } });
    await seedAccess(row.id);
    const same = await call<Row>('portalUsers.update', {
      id: row.id,
      version: 1,
      email: row.email.toUpperCase(),
      name: 'Same address',
    });
    expect(same.data.email).toBe(row.email);
    expect(await access(row.id)).toEqual({ sessions: 2, codes: 1 });
    const fresh = address('moved');
    const moved = await call<Row>('portalUsers.update', {
      id: row.id,
      version: 2,
      email: fresh,
      record: null,
    });
    expect(moved.data).toMatchObject({ email: fresh, record: null, version: 3 });
    expect(await access(row.id)).toEqual({ sessions: 0, codes: 0 });
  });
});

describe('disable, enable, remove, sessionsEnd', () => {
  it('disable ends every session and code; enable gives back invited or active', async () => {
    const invited = await invite({ email: address() });
    await seedAccess(invited.id);
    const off = await call<Row>('portalUsers.disable', { id: invited.id });
    expect(off.data).toMatchObject({ status: 'disabled', version: 2 });
    expect(await access(invited.id)).toEqual({ sessions: 0, codes: 0 });
    expect((await call<Row>('portalUsers.enable', { id: invited.id })).data.status).toBe('invited');

    const active = await seedUser('active');
    await call('portalUsers.disable', { id: active });
    expect((await call<Row>('portalUsers.enable', { id: active })).data.status).toBe('active');
  });

  it('remove deletes the user with every session and code', async () => {
    const row = await invite({ email: address() });
    await seedAccess(row.id);
    expect((await call('portalUsers.remove', { id: row.id })).data).toEqual({ removed: true });
    expect(await access(row.id)).toEqual({ sessions: 0, codes: 0 });
    expect(await owned('select 1 from tenant.portal_users where id = $1::uuid', [row.id])).toEqual(
      [],
    );
    expect((await call('portalUsers.remove', { id: row.id })).status).toBe(404);
    for (const path of ['portalUsers.disable', 'portalUsers.enable', 'portalUsers.sessionsEnd']) {
      expect([path, (await call(path, { id: row.id })).status]).toEqual([path, 404]);
    }
  });

  it('sessionsEnd ends the sessions, keeps the codes and counts', async () => {
    const row = await invite({ email: address() });
    await seedAccess(row.id);
    expect((await call('portalUsers.sessionsEnd', { id: row.id })).data).toEqual({ ended: 2 });
    expect(await access(row.id)).toEqual({ sessions: 0, codes: 1 });
    expect((await call('portalUsers.sessionsEnd', { id: row.id })).data).toEqual({ ended: 0 });
  });
});

describe('resendInvitation', () => {
  it('sends again only to an invited user, at most five invitations in 24 hours', async () => {
    const active = await seedUser('active');
    const refused = await call('portalUsers.resendInvitation', { id: active });
    expect([refused.status, issuesOf(refused.data)]).toEqual([
      422,
      [{ path: 'id', code: 'not_invited' }],
    ]);

    const seeded = await seedUser('invited');
    const [{ email } = { email: '' }] = await owned<{ email: string }>(
      'select email from tenant.portal_users where id = $1::uuid',
      [seeded],
    );
    const since = Date.now();
    for (let i = 1; i <= 5; i += 1) {
      const res = await call('portalUsers.resendInvitation', { id: seeded });
      expect([i, res.status, res.data]).toEqual([i, 200, { sent: true }]);
    }
    const sixth = await call('portalUsers.resendInvitation', { id: seeded });
    expect([sixth.status, issuesOf(sixth.data)]).toEqual([
      422,
      [{ path: 'id', code: 'rate_limited' }],
    ]);
    expect(await readFakeInboxSince(email, since)).toHaveLength(5);

    // The first invitation counts: four more, then refused.
    const invited = await invite({ email: address() });
    for (let i = 1; i <= 4; i += 1) {
      expect((await call('portalUsers.resendInvitation', { id: invited.id })).status).toBe(200);
    }
    expect((await call('portalUsers.resendInvitation', { id: invited.id })).status).toBe(422);
  });
});

describe('resendInvitation under concurrent calls', () => {
  it('eight resends at once send five invitations at most', async () => {
    // The count reads the events committed before the user's row lock was taken; the message
    // rows it counted before are written after the commit (T20AS15).
    const seeded = await seedUser('invited');
    const [{ email } = { email: '' }] = await owned<{ email: string }>(
      'select email from tenant.portal_users where id = $1::uuid',
      [seeded],
    );
    const since = Date.now();
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => call('portalUsers.resendInvitation', { id: seeded })),
    );
    const statuses = answers.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 200, 200, 200, 422, 422, 422]);
    for (const r of answers.filter((x) => x.status === 422)) {
      expect(issuesOf(r.data)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    }
    expect(await readFakeInboxSince(email, since)).toHaveLength(5);
  });
});

describe('audit and events', () => {
  it('hold the portal user id and never an address', async () => {
    // Row security shows this tenant's rows alone; naming it too lets the database use the index in
    // place of reading what every other test wrote.
    const tenant = [ws.tenantId];
    const audit = await owned<{ action: string; detail: unknown }>(
      `select action, detail from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1 and action like 'portal.user.%'`,
      tenant,
    );
    expect(audit.length).toBeGreaterThan(0);
    const actions = new Set(audit.map((a) => a.action));
    for (const action of [
      'portal.user.invite',
      'portal.user.update',
      'portal.user.disable',
      'portal.user.enable',
      'portal.user.remove',
      'portal.user.resend',
      'portal.user.sessions_end',
    ]) {
      expect(actions, action).toContain(action);
    }
    expect(JSON.stringify(audit)).not.toContain('@');
    expect(audit.find((a) => a.action === 'portal.user.invite')?.detail).toMatchObject({
      roleIds: [],
    });
    const events = await owned<{ topic: string; payload: Record<string, unknown> }>(
      `select topic, payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1
          and (topic like 'portal.user.%' or topic = 'portal.session.ended')`,
      tenant,
    );
    expect(events.length).toBeGreaterThan(0);
    expect(new Set(events.map((e) => e.topic))).toEqual(
      new Set([
        'portal.user.invited',
        'portal.user.updated',
        'portal.user.disabled',
        'portal.user.enabled',
        'portal.user.removed',
        'portal.session.ended',
      ]),
    );
    expect(JSON.stringify(events)).not.toContain('@');
    for (const e of events) expect(Object.keys(e.payload)).toEqual(['portalUserId']);
  });
});
