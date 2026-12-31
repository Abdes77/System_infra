// The inbox's administrator procedures (step TINBS11; docs/design/part-36.md 5, D4, D8, 6 cases
// 3, 6 and 7; autobuild/SPEC.md QINB.13 and QINB.15): who may call them, `inbox.settings.bind`
// with each issue code, the workspace's own address in `inbox.settings.get` whatever host was asked
// (TUI18S07), `inbox_not_bound`, a channel's route claimed before its row is written
// and released when the write fails, another tenant's claim (`inbox_route_taken`), `remove`
// releasing the route, the mail server hosts checked on create and again on update, a kept
// password re-sealed for new settings but never carried to another host, no secret in any answer
// or audit row, `inbox.channels.test` against a real IMAP and SMTP server (ImapKit) and its limit
// of 10 an hour, `feature_off` for a kind whose key is off, the channel limit, and
// `inbox.test.receive` staging a message on a test channel.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedTemplate } from '../../../../tools/seed/templates.mjs';
import { setMockDomains } from '../../src/adapters/hosting.ts';
import { setMailSocketForTests } from '../../src/adapters/mail-socket.ts';
import {
  type ChannelRow,
  channelStoreHooks,
  createChannel,
  readChannel,
  recordChannelTest,
  verifyChannel,
} from '../../src/inbox/channels/store.ts';
import { MAX_CHANNELS_PER_TENANT } from '../../src/inbox/limits.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type LocalMailServer, startLocalMailServer } from '../inbox/email/mail-server.ts';
import { deliverVerification, grantFeatures } from '../inbox/support.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Issue {
  path: string;
  code: string;
  message?: string;
}
interface Channel {
  id: string;
  kind: string;
  name: string;
  status: string;
  externalId: string;
  settings: Record<string, unknown>;
  secretNames: string[];
  lastOkAt: string | null;
  lastErrorCode: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

const TEST_SECRET = 'planted-test-secret-7f3a9c2e';
const TEST_SECRET_2 = 'planted-test-secret-second-4b1d';
const PROCEDURES = [
  'inbox.settings.get',
  'inbox.settings.bind',
  'inbox.channels.list',
  'inbox.channels.create',
  'inbox.channels.update',
  'inbox.channels.remove',
  'inbox.channels.test',
  'inbox.channels.verify',
  'inbox.test.receive',
];

const app = testApp();
/** Bound later; `inbox.core`, `inbox.email`, `inbox.test`. */
let ws: Workspace;
/** `inbox.core` and `inbox.test` only: email is `feature_off`. Bound at once. */
let other: Workspace;
/** No inbox key at all. */
let plain: Workspace;
let mail: LocalMailServer;
/** Every secret value a test typed: none may appear in an answer or an audit row. */
const planted: string[] = [TEST_SECRET, TEST_SECRET_2];
const accounts: { tenantId: string; kind: string; externalId: string }[] = [];

const call = <T = unknown>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];
const codesOf = (data: unknown): string[] => issuesOf(data).map((i) => i.code);

/** No planted secret anywhere in a value. */
const expectNoSecret = (value: unknown) => {
  const text = JSON.stringify(value);
  for (const secret of planted) expect(text, 'a secret value').not.toContain(secret);
};

const account = () => `acct-${newId()}`;
const testInput = (over: Record<string, unknown> = {}) => ({
  kind: 'test',
  name: 'Try-out channel',
  externalId: account(),
  secrets: { secret: TEST_SECRET },
  ...over,
});
const emailInput = (over: Record<string, unknown> = {}) => ({
  kind: 'email',
  name: 'Office mailbox',
  externalId: mail.address.toUpperCase(),
  settings: mail.settings,
  secrets: { imapPassword: mail.password, smtpPassword: mail.password },
  ...over,
});

async function create(input: Record<string, unknown>, w: Workspace = ws): Promise<Channel> {
  const res = await call<Channel>('inbox.channels.create', input, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expectNoSecret(res.data);
  accounts.push({ tenantId: w.tenantId, kind: res.data.kind, externalId: res.data.externalId });
  return res.data;
}

const findRoute = (kind: string, externalId: string) =>
  platformApi().inbox_route_find(kind, externalId);

/** The audit rows and events of a channel, read as erp_admin in the tenant. */
async function trailOf(w: Workspace, id: string) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const audit = await c.query(
      `select action, detail from tenant.audit_log where object_kind = 'inbox_channel'
        and object_id = $1 order by at, id`,
      [id],
    );
    const outbox = await c.query(
      `select topic, payload from tenant.outbox where payload->>'channelId' = $1 order by id`,
      [id],
    );
    await c.query('commit');
    return { audit, outbox };
  });
}

/** The stored row of a channel (the sealed box included), as the migrator reads it. */
async function rowOf(w: Workspace, id: string) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const [row] = await c.query(
      'select secret_box, secret_names, settings, external_id from tenant.inbox_channels where id = $1::uuid',
      [id],
    );
    await c.query('commit');
    return row;
  });
}

beforeAll(async () => {
  mail = await startLocalMailServer({ address: `office-${unique('m')}@acme-roofing.com` });
  planted.push(mail.password);
  [ws, other, plain] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  // The runtime of a tenant is cached by the request path: the keys are set before any call.
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.email', 'inbox.test', 'domains.custom']);
  await grantFeatures(other.tenantId, ['inbox.core', 'inbox.test']);
  const bound = await call('inbox.settings.bind', undefined, other);
  expect(bound.status, JSON.stringify(bound.data)).toBe(200);
}, 180_000);

afterEach(() => {
  channelStoreHooks.beforeWrite = null;
  setMailSocketForTests(null);
  setMockDomains({});
});

afterAll(async () => {
  for (const a of accounts)
    await platformApi().inbox_route_release(a.tenantId, a.kind, a.externalId);
  await mail?.stop();
});

describe('who may call the procedures', () => {
  it('answers NOT_FOUND for every procedure to a tenant without the inbox keys, like an unknown path', async () => {
    for (const path of PROCEDURES) {
      const res = await call(path, undefined, plain);
      expect(res.status, path).toBe(404);
    }
  });

  it('answers FORBIDDEN to a member without the grant customize, and writes nothing', async () => {
    for (const path of PROCEDURES) {
      const res = await call(path, undefined, ws, ws.members.sales.session);
      expect(res.status, path).toBe(403);
    }
    const list = await call<{ items: Channel[] }>('inbox.channels.list');
    expect(list.data.items).toEqual([]);
  });
});

describe('inbox.settings', () => {
  it('reports an unbound inbox, refuses a channel without a binding (inbox_not_bound), then binds', async () => {
    const before = await call<{
      bound: boolean;
      bindings: unknown;
      issues: unknown[];
      origin: string;
    }>('inbox.settings.get');
    expect(before.status).toBe(200);
    expect(before.data).toEqual({
      bound: false,
      bindings: null,
      issues: [],
      origin: `https://${ws.host}`,
    });

    const refused = await call('inbox.channels.create', testInput());
    expect(refused.status).toBe(422);
    expect(issuesOf(refused.data)).toEqual([{ path: 'inbox', code: 'inbox_not_bound' }]);

    const bound = await call<{ bindings: Record<string, { typeId: string }> }>(
      'inbox.settings.bind',
    );
    expect(bound.status, JSON.stringify(bound.data)).toBe(200);
    expect(Object.keys(bound.data.bindings).sort()).toEqual([
      'inbox_conversation',
      'inbox_message',
      'lead',
    ]);
    const after = await call<{
      bound: boolean;
      bindings: Record<string, { typeId: string }>;
      origin: string;
    }>('inbox.settings.get');
    expect(after.data.bound).toBe(true);
    expect(after.data.origin).toBe(`https://${ws.host}`);
    expect(after.data.bindings.lead?.typeId).toBe(bound.data.bindings.lead?.typeId);
  });

  it('refuses to bind with each issue code and its key: a missing type, a missing field, a field of another type', async () => {
    const email = `${unique('owner')}@inbox-admin.test`;
    const tenant = await seedTenant({
      subdomain: unique('inbind'),
      plan: 'standard',
      users: [email],
    });
    await grantFeatures(tenant.tenantId, ['inbox.core']);
    // A template of its own whose `inbox_conversation` has `subject` as long text and no other
    // field, and no `inbox_message` nor `lead` (tenant objects must have `x_` keys).
    const roleId = newId();
    const typeId = newId();
    const actor = { userId: null, staffId: null, requestId: 'inbox-admin-test' };
    const folder = mkdtempSync(join(tmpdir(), 'inbox-bind-'));
    const templateId = newId();
    writeFileSync(
      join(folder, 'template.json'),
      JSON.stringify({ id: templateId, key: unique('inbox_bind_'), name: 'Inbox bind test' }),
    );
    mkdirSync(join(folder, 'objects'));
    const objects = [
      {
        id: roleId,
        kind: 'role',
        key: 'admin',
        rev: 1,
        body: { name: { en: 'Admin' }, grants: { customize: true }, rules: {} },
      },
      {
        id: typeId,
        kind: 'record_type',
        key: 'inbox_conversation',
        rev: 1,
        body: {
          name: { en: 'Conversation' },
          pluralName: { en: 'Conversations' },
          storage: 'json',
        },
      },
      {
        id: newId(),
        kind: 'field',
        key: 'subject',
        rev: 1,
        body: { typeId, type: 'longText', name: { en: 'Subject' }, order: 10 },
      },
    ];
    writeFileSync(join(folder, 'objects', 'objects.json'), JSON.stringify({ objects }));
    const seeded = await withConn('admin', 'platform', (conn) => seedTemplate(conn, actor, folder));
    const db = getTenantDb(tenant.tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId, version: seeded.version }],
      doc: { schemaVersion: 1, objects: [] },
    });
    await setUserRoles(db, actor, tenant.users[email] as string, [roleId]);
    const session = await signInAs(email, tenant.host);
    const bare = { ...ws, tenantId: tenant.tenantId, host: tenant.host, db };

    const res = await call('inbox.settings.bind', undefined, bare, session);
    expect(res.status).toBe(422);
    const issues = issuesOf(res.data);
    expect(issues).toContainEqual({ path: 'inbox_message', code: 'inbox_type_missing' });
    expect(issues).toContainEqual({ path: 'lead', code: 'inbox_type_missing' });
    expect(issues).toContainEqual({
      path: 'inbox_conversation.status',
      code: 'inbox_field_missing',
    });
    expect(issues).toContainEqual({ path: 'inbox_conversation.subject', code: 'inbox_field_type' });

    const got = await call<{ bound: boolean; issues: { code: string; key: string }[] }>(
      'inbox.settings.get',
      undefined,
      bare,
      session,
    );
    expect(got.data.bound).toBe(false);
    expect(got.data.issues).toContainEqual({
      code: 'inbox_field_type',
      key: 'inbox_conversation.subject',
    });
  });

  it("answers the workspace's registered address through a custom domain of it", async () => {
    const name = `${unique('shop')}.example.test`;
    setMockDomains({ [name]: { verified: true } });
    expect((await call('domains.request', { hostname: name })).status).toBe(200);
    const active = await call<{ status: string }>('domains.verify', { hostname: name });
    expect(active.data.status, JSON.stringify(active.data)).toBe('active');

    const { email } = ws.members.admin;
    const onDomain = app.as(await signInAs(email, name), name);
    const res = await answer<{ origin: string }>(onDomain.call('inbox.settings.get'));
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.origin).toBe(`https://${ws.host}`);
    expect(JSON.stringify(res.data)).not.toContain(name);
  });

  it('never answers the address of a forged Host or X-Forwarded-Host', async () => {
    const { cookie } = ws.members.admin.session;
    /** The procedure called on `host`, as the API reads it from the address, with more headers. */
    const get = async (host: string, headers: Record<string, string> = {}) => {
      const res = await app.fetch(
        new Request(`https://${host}/api/rpc/inbox/settings/get`, {
          method: 'POST',
          headers: {
            origin: `https://${host}`,
            'content-type': 'application/json',
            cookie,
            ...headers,
          },
          body: JSON.stringify({}),
        }),
      );
      return { status: res.status, text: await res.text() };
    };
    for (const forged of [other.host, `${unique('stranger')}.example.com`]) {
      // Headers that name another host beside the one the request came on change nothing.
      const beside = await get(ws.host, {
        host: forged,
        'x-forwarded-host': forged,
        'x-original-host': forged,
        forwarded: `host=${forged};proto=https`,
      });
      expect(beside.status, beside.text).toBe(200);
      expect(JSON.parse(beside.text).json.origin).toBe(`https://${ws.host}`);
      expect(beside.text).not.toContain(forged);

      // A `Host` the server took for the request's own: refused, and no address is told.
      const taken = await get(forged, { 'x-forwarded-host': ws.host });
      expect([401, 403, 404], taken.text).toContain(taken.status);
      expect(taken.text).not.toContain('origin');
      expect(taken.text).not.toContain(ws.host);
      expect(taken.text).not.toContain(forged);
    }
  });
});

describe('inbox.channels: the route', () => {
  it('claims the route before the row is written, and the answer and the row hold no secret', async () => {
    const input = testInput();
    let seen: { tenantId: string; channelId: string } | null = null;
    channelStoreHooks.beforeWrite = async (action, channelId) => {
      if (action !== 'create') return;
      seen = await findRoute('test', input.externalId);
      expect(seen?.channelId).toBe(channelId);
    };
    const channel = await create(input);
    expect(seen).toEqual({ tenantId: ws.tenantId, channelId: channel.id });
    expect(await findRoute('test', input.externalId)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    expect(channel).toMatchObject({
      kind: 'test',
      name: 'Try-out channel',
      status: 'active',
      externalId: input.externalId,
      settings: {},
      secretNames: ['secret'],
      version: 1,
    });
    const row = await rowOf(ws, channel.id);
    expect(row?.secret_names).toEqual(['secret']);
    expect(row?.secret_box).not.toBeNull();
    expectNoSecret(row);
  });

  it('releases the claim when the row is not written', async () => {
    const input = testInput();
    let claimed = false;
    channelStoreHooks.beforeWrite = async (action) => {
      if (action !== 'create') return;
      claimed = (await findRoute('test', input.externalId)) !== null;
      throw new Error('the write failed');
    };
    const res = await call('inbox.channels.create', input);
    expect(res.status).toBe(500);
    expectNoSecret(res.data);
    expect(claimed).toBe(true);
    expect(await findRoute('test', input.externalId)).toBeNull();
    const list = await call<{ items: Channel[] }>('inbox.channels.list');
    expect(list.data.items.map((c) => c.externalId)).not.toContain(input.externalId);
  });

  it("answers inbox_route_taken for an account another tenant holds, and leaves that tenant's route and row as they were", async () => {
    const mine = await create(testInput());
    const res = await call(
      'inbox.channels.create',
      testInput({ externalId: mine.externalId }),
      other,
    );
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'externalId', code: 'inbox_route_taken' }]);
    expect(await findRoute('test', mine.externalId)).toEqual({
      tenantId: ws.tenantId,
      channelId: mine.id,
    });
    const theirs = await call<{ items: Channel[] }>('inbox.channels.list', undefined, other);
    expect(theirs.data.items.map((c) => c.externalId)).not.toContain(mine.externalId);
    // The same account twice in one tenant is refused the same way.
    const again = await call('inbox.channels.create', testInput({ externalId: mine.externalId }));
    expect(codesOf(again.data)).toEqual(['inbox_route_taken']);
  });

  it('remove deletes the row, then releases the route, so another tenant may claim the account', async () => {
    const mine = await create(testInput());
    const stale = await call('inbox.channels.remove', { id: mine.id, expectedVersion: 7 });
    expect(stale.status).toBe(409);
    const removed = await call('inbox.channels.remove', { id: mine.id, expectedVersion: 1 });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toEqual({});
    expect(await findRoute('test', mine.externalId)).toBeNull();
    expect((await call('inbox.channels.remove', { id: mine.id, expectedVersion: 1 })).status).toBe(
      404,
    );
    const theirs = await create(testInput({ externalId: mine.externalId }), other);
    expect(await findRoute('test', mine.externalId)).toEqual({
      tenantId: other.tenantId,
      channelId: theirs.id,
    });
    const trail = await trailOf(ws, mine.id);
    expect(trail.audit.map((r) => r.action)).toEqual([
      'inbox.channels.create',
      'inbox.channels.remove',
    ]);
  });
});

describe('inbox.channels: mailboxes', () => {
  it('stores the mailbox address in lower case, checks every host before anything is claimed, and refuses invalid input', async () => {
    const refusals: [Record<string, unknown>, Issue][] = [
      [
        { settings: { ...mail.settings, imap: { ...mail.settings.imap, host: '127.0.0.1' } } },
        { path: 'settings.imap.host', code: 'host', message: 'ip_literal' },
      ],
      [
        { settings: { ...mail.settings, smtp: { ...mail.settings.smtp, host: 'mail.internal' } } },
        { path: 'settings.smtp.host', code: 'host', message: 'host_blocked' },
      ],
      [
        { settings: { ...mail.settings, imap: { ...mail.settings.imap, host: 'imap.erp.test' } } },
        { path: 'settings.imap.host', code: 'host', message: 'self_host' },
      ],
      [
        { settings: { ...mail.settings, smtp: { ...mail.settings.smtp, port: 25 } } },
        { path: 'settings.smtp.port', code: 'invalid_setting' },
      ],
      [{ externalId: 'not an address' }, { path: 'externalId', code: 'invalid_external_id' }],
      [{ name: '  ' }, { path: 'name', code: 'invalid_name' }],
      [
        { secrets: { imapPassword: mail.password } },
        { path: 'secrets.smtpPassword', code: 'secret_required' },
      ],
      [
        { secrets: { imapPassword: mail.password, smtpPassword: mail.password, token: 'x' } },
        { path: 'secrets.token', code: 'unknown_secret' },
      ],
    ];
    for (const [over, issue] of refusals) {
      const input = emailInput({
        ...over,
        externalId: over.externalId ?? `box-${newId()}@acme.test`,
      });
      const res = await call('inbox.channels.create', input);
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(issuesOf(res.data), JSON.stringify(over)).toContainEqual(issue);
      expectNoSecret(res.data);
      expect(await findRoute('email', String(input.externalId).toLowerCase())).toBeNull();
    }
    const tooShort = await call(
      'inbox.channels.create',
      testInput({ secrets: { secret: 'short' } }),
    );
    expect(issuesOf(tooShort.data)).toEqual([{ path: 'secrets.secret', code: 'secret_invalid' }]);
    const withSettings = await call(
      'inbox.channels.create',
      testInput({ settings: { anything: true } }),
    );
    expect(codesOf(withSettings.data)).toEqual(['invalid_setting']);
  });

  /** A mailbox of its own for a case, at an address of its own. */
  const ownMailbox = () => create(emailInput({ externalId: `box-${newId()}@acme.test` }));

  /** Delivers the verification message of a mailbox made at `since` and lets the check find it. */
  async function prove(channel: Channel, since: number): Promise<void> {
    const proof = await deliverVerification(channel.externalId, since, (raw) => mail.deliver(raw));
    planted.push(/\[([A-Za-z0-9_-]{22})\]/.exec(proof.subject)?.[1] as string);
    const verified = await call('inbox.channels.verify', { id: channel.id });
    expect(verified.data).toEqual({ state: 'verified' });
    expectNoSecret(verified.data);
  }

  async function provenMailbox(): Promise<Channel> {
    mail.use();
    const since = Date.now();
    const channel = await ownMailbox();
    await prove(channel, since);
    return channel;
  }

  /**
   * No answer, audit row or event of the channel holds a secret; the audit names them, and holds
   * exactly `actions`.
   */
  async function expectCleanTrail(channel: Channel, actions: string[]) {
    const list = await call<{ items: Channel[] }>('inbox.channels.list');
    expectNoSecret(list.data);
    expect(list.data.items.find((c) => c.id === channel.id)?.secretNames).toEqual([
      'imapPassword',
      'smtpPassword',
    ]);
    const trail = await trailOf(ws, channel.id);
    expect(trail.audit.map((r) => r.action)).toEqual(actions.map((a) => `inbox.channels.${a}`));
    expect(trail.audit[0]?.detail).toMatchObject({
      kind: 'email',
      secretNames: ['imapPassword', 'smtpPassword'],
    });
    expectNoSecret(trail);
    return trail;
  }

  it('adds a mailbox, proves it and tests it against the real servers', async () => {
    mail.use();
    const since = Date.now();
    const channel = await create(emailInput());
    expect(channel.externalId).toBe(mail.address.toLowerCase());
    expect(channel.secretNames).toEqual(['imapPassword', 'smtpPassword']);
    // The mailbox is proven before its address is held (TINB2S16): unverified, no route, and
    // nothing (not even the administrator) activates it.
    expect(channel.status).toBe('unverified');
    expect(await findRoute('email', channel.externalId)).toBeNull();
    const activate = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      status: 'active',
    });
    expect(activate.status).toBe(422);
    expect(issuesOf(activate.data)).toEqual([{ path: 'status', code: 'inbox_unverified' }]);
    const pending = await call('inbox.channels.verify', { id: channel.id });
    expect(pending.status, JSON.stringify(pending.data)).toBe(200);
    expect(pending.data).toEqual({ state: 'pending' });
    // The verification message reaches the mailbox: the check finds it and claims the route.
    await prove(channel, since);
    expect(await findRoute('email', channel.externalId)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });

    const tested = await call<{ ok: boolean; code: string | null }>('inbox.channels.test', {
      id: channel.id,
    });
    expect(tested.status, JSON.stringify(tested.data)).toBe(200);
    expect(tested.data).toEqual({ ok: true, code: null });
    await expectCleanTrail(channel, ['create', 'verify', 'verify', 'test']);
  });

  it('re-seals the kept password of a mailbox for new settings, and it still logs in', async () => {
    const channel = await provenMailbox();
    // A settings change without new secrets: the old box opened with the old owner, sealed
    // again for the new settings, so the mailbox still logs in.
    const boxBefore = (await rowOf(ws, channel.id))?.secret_box;
    const renamed = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      name: 'Front office',
      settings: { ...mail.settings, fromName: 'Acme Roofing' },
    });
    expect(renamed.status, JSON.stringify(renamed.data)).toBe(200);
    expect(renamed.data).toMatchObject({ name: 'Front office', version: 2 });
    expect(renamed.data.secretNames).toEqual(['imapPassword', 'smtpPassword']);
    expect((await rowOf(ws, channel.id))?.secret_box).not.toEqual(boxBefore);
    const again = await call('inbox.channels.test', { id: channel.id });
    expect(again.data).toEqual({ ok: true, code: null });
    await expectCleanTrail(channel, ['create', 'verify', 'update', 'test']);
  });

  it('never carries the kept password of a mailbox to another host, and refuses a stale version', async () => {
    const channel = await provenMailbox();
    const renamed = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      name: 'Front office',
    });
    expect(renamed.data).toMatchObject({ name: 'Front office', version: 2 });

    // Another IMAP host needs its password again; the new host is checked as on create.
    const moved = {
      ...mail.settings,
      imap: { ...mail.settings.imap, host: 'imap.elsewhere.test' },
    };
    const kept = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 2,
      settings: moved,
    });
    expect(kept.status).toBe(422);
    expect(issuesOf(kept.data)).toEqual([
      { path: 'secrets.imapPassword', code: 'secret_required' },
    ]);
    const blocked = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 2,
      settings: { ...mail.settings, imap: { ...mail.settings.imap, host: 'mail.localhost' } },
      secrets: { imapPassword: mail.password },
    });
    expect(issuesOf(blocked.data)).toContainEqual({
      path: 'settings.imap.host',
      code: 'host',
      message: 'host_blocked',
    });
    const stale = await call('inbox.channels.update', { id: channel.id, expectedVersion: 1 });
    expect(stale.status).toBe(409);
    // What was refused left no trace.
    await expectCleanTrail(channel, ['create', 'verify', 'update']);
  });

  it('answers the code only when the mail server refuses the password of a mailbox', async () => {
    const channel = await provenMailbox();
    // A wrong SMTP password: the test answers the code, never the server's text.
    const wrong = 'planted-wrong-password-91ab';
    planted.push(wrong);
    const changed = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      secrets: { smtpPassword: wrong },
    });
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    expectNoSecret(changed.data);
    const failed = await call('inbox.channels.test', { id: channel.id });
    expect(failed.data).toEqual({ ok: false, code: 'auth_failed' });
    const trail = await expectCleanTrail(channel, ['create', 'verify', 'update', 'test']);
    expect(trail.audit[2]?.detail).toMatchObject({ secretsSet: ['smtpPassword'] });
  });

  it('answers feature_off for a mailbox when the tenant lacks inbox.email', async () => {
    const res = await call(
      'inbox.channels.create',
      emailInput({ externalId: `box-${newId()}@acme.test` }),
      other,
    );
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'kind', code: 'feature_off' }]);
    // Every kind is managed since TINB2S10: a widget needs `inbox.widget`, which this tenant lacks.
    const widget = await call('inbox.channels.create', testInput({ kind: 'widget' }), other);
    expect(issuesOf(widget.data)).toEqual([{ path: 'kind', code: 'feature_off' }]);
  });

  it('answers feature_off to update, test and remove of a stored mailbox when the tenant lacks inbox.email, and changes nothing', async () => {
    // A mailbox stored and proven the way `create` and its proof store it (TINB2S16), in a
    // tenant that has no `inbox.email`.
    const actor = { userId: null, staffId: null, requestId: 'inbox-admin-test' };
    const db = getTenantDb(other.tenantId);
    const since = Date.now();
    const stored = await createChannel(db, actor, {
      kind: 'email',
      name: 'Stored mailbox',
      externalId: `stored-${newId()}@acme.test`,
      settings: mail.settings,
      secrets: { imapPassword: mail.password, smtpPassword: mail.password },
    });
    accounts.push({ tenantId: other.tenantId, kind: 'email', externalId: stored.externalId });
    mail.use();
    await deliverVerification(stored.externalId, since, (raw) => mail.deliver(raw));
    const proven = await verifyChannel(db, actor, (await readChannel(db, stored.id)) as ChannelRow);
    expect(proven).toBe('verified');
    const calls: [string, Record<string, unknown>][] = [
      ['inbox.channels.update', { id: stored.id, expectedVersion: 1, name: 'Renamed' }],
      ['inbox.channels.test', { id: stored.id }],
      ['inbox.channels.remove', { id: stored.id, expectedVersion: 1 }],
    ];
    for (const [path, input] of calls) {
      const res = await call(path, input, other);
      expect(res.status, path).toBe(422);
      expect(issuesOf(res.data), path).toEqual([{ path: 'kind', code: 'feature_off' }]);
    }
    const list = await call<{ items: Channel[] }>('inbox.channels.list', undefined, other);
    expect(list.data.items.find((c) => c.id === stored.id)).toMatchObject({
      name: 'Stored mailbox',
      version: 1,
    });
    expect(await findRoute('email', stored.externalId)).toEqual({
      tenantId: other.tenantId,
      channelId: stored.id,
    });
    expect((await trailOf(other, stored.id)).audit.map((r) => r.action)).toEqual([
      'inbox.channels.create',
      'inbox.channels.verify',
    ]);
  });
});

describe('inbox.channels.verify', () => {
  it('answers verified for a test channel (it needs no proof) and NOT_FOUND for an unknown id', async () => {
    const channel = await create(testInput());
    const res = await call('inbox.channels.verify', { id: channel.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ state: 'verified' });
    expect((await call('inbox.channels.verify', { id: newId() })).status).toBe(404);
  });
});

describe('inbox.channels.test', () => {
  it('allows 10 tests of a channel an hour; the 11th answers rate_limited, another channel is not limited', async () => {
    const channel = await create(testInput());
    for (let i = 0; i < 10; i += 1) {
      const res = await call('inbox.channels.test', { id: channel.id });
      expect(res.status, `test ${i + 1}`).toBe(200);
      expect(res.data).toEqual({ ok: true, code: null });
    }
    const eleventh = await call('inbox.channels.test', { id: channel.id });
    expect(eleventh.status).toBe(422);
    expect(issuesOf(eleventh.data)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    const trail = await trailOf(ws, channel.id);
    expect(trail.audit.filter((r) => r.action === 'inbox.channels.test')).toHaveLength(10);

    const second = await create(testInput());
    expect((await call('inbox.channels.test', { id: second.id })).data).toEqual({
      ok: true,
      code: null,
    });
    expect((await call('inbox.channels.test', { id: newId() })).status).toBe(404);
    expect((await call('inbox.channels.test', { id: 'not-an-id' })).status).toBe(404);
  });

  it('counts the recorded tests of the last hour, not only those this process started', async () => {
    // Ten tests recorded as another process of the server would record them: this process has
    // started none of them, so only the recorded count can refuse the next one.
    const channel = await create(testInput());
    const actor = { userId: null, staffId: null, requestId: 'inbox-admin-test' };
    for (let i = 0; i < 10; i += 1) {
      await recordChannelTest(ws.db, actor, channel.id, { ok: true, code: null });
    }
    const res = await call('inbox.channels.test', { id: channel.id });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'id', code: 'rate_limited' }]);
    const trail = await trailOf(ws, channel.id);
    expect(trail.audit.filter((r) => r.action === 'inbox.channels.test')).toHaveLength(10);
  });
});

describe('inbox.test.receive', () => {
  it('stages an inbound message on a test channel, and refuses another kind', async () => {
    const channel = await create(testInput({ secrets: { secret: TEST_SECRET_2 } }));
    const res = await call<{ messageId: string }>('inbox.test.receive', {
      channelId: channel.id,
      from: 'visitor-1',
      text: 'Do you repair roofs?',
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [row] = await ws.db.read((tx) =>
      tx.query<{ state: string; channel_id: string; payload: { text: string } }>(
        `select state, channel_id::text, payload from tenant.inbox_messages
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, res.data.messageId],
      ),
    );
    expect(row).toMatchObject({ state: 'staged', channel_id: channel.id });
    expect(row?.payload.text).toBe('Do you repair roofs?');

    const paused = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      status: 'paused',
    });
    expect(paused.data.status).toBe('paused');
    const refused = await call('inbox.test.receive', {
      channelId: channel.id,
      from: 'visitor-1',
      text: 'Hello?',
    });
    expect(issuesOf(refused.data)).toEqual([{ path: 'channelId', code: 'channel_inactive' }]);

    const list = await call<{ items: Channel[] }>('inbox.channels.list');
    const email = list.data.items.find((c) => c.kind === 'email');
    expect(email).toBeDefined();
    const wrongKind = await call('inbox.test.receive', {
      channelId: email?.id,
      from: 'visitor-1',
      text: 'Hello',
    });
    expect(issuesOf(wrongKind.data)).toEqual([{ path: 'channelId', code: 'not_test_channel' }]);
    expect(
      (await call('inbox.test.receive', { channelId: newId(), from: 'x', text: 'y' })).status,
    ).toBe(404);
  });
});

describe('the channel limit', () => {
  it(`refuses the channel after ${MAX_CHANNELS_PER_TENANT} with inbox_channel_limit and claims nothing`, async () => {
    const have = (await call<{ items: Channel[] }>('inbox.channels.list', undefined, other)).data
      .items.length;
    for (let i = have; i < MAX_CHANNELS_PER_TENANT; i += 1) await create(testInput(), other);
    const input = testInput();
    const res = await call('inbox.channels.create', input, other);
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'kind', code: 'inbox_channel_limit' }]);
    expect(await findRoute('test', input.externalId)).toBeNull();
  });
});
