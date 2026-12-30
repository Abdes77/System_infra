// The channel kinds of TINB2S10 through the API (autobuild/SPEC.md QINB.32 and QINB.36; docs/design/
// part-36.md 5 and 6): `inbox.channels.create`, `.update`, `.remove` and `.test` for `whatsapp`,
// `messenger`, `instagram` and `widget`; the account proof before any route is claimed (the
// connector's `account_check` against a fake Graph API through the real outgoing-call gate); the
// connection of the caller's own tenant, of the kind's connector, active; the feature keys; the
// business account's route of a WhatsApp number; the widget's own key, secret, origins and
// greeting; `inbox.whatsapp.templates.list` and `.sync`; `inbox.widget.rotateKey`; and no token
// or signing secret in any answer, audit row or event.
//
// Cases ported from the owner's repository (see THIRD_PARTY.md):
//   - `channels/whatsapp/src/server/server.db.test.ts`, "Embedded Signup": "refuses a number that
//     is not in the account, and stores nothing" → `an unproven account claims nothing…` (the
//     number the business account does not list); "disconnects: no more messages, and the token
//     is gone" → `remove releases the number's route…` (the routes go, another tenant gets
//     NOT_FOUND).
//   - `channels/messenger-instagram/src/server/server.db.test.ts`: "refuses a Page or Instagram
//     account of another business, before calling Meta" → `a second tenant proving the same
//     account gets inbox_route_taken`; "keeps a Page and its Instagram account with one business,
//     whichever was connected" → `a Page and its Instagram account stay with one workspace`;
//     "connects Messenger alone when the Page has no Instagram account" → the case of that name;
//     "disconnects: no token left…" → `each kind is created, updated and removed with its route`.
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { createConnection, metaMessaging, whatsappCloud } from '../../src/connectors/index.ts';
import { openChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { readChannel } from '../../src/inbox/channels/store.ts';
import { GRAPH_HOST } from '../../src/inbox/meta/graph.ts';
import { WIDGET_KEY_PATTERN, widgetSigningSecret } from '../../src/inbox/widget/connection.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures, uniqueGraphId } from '../inbox/support.ts';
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
  connectionId: string | null;
  settings: Record<string, unknown>;
  secretNames: string[];
  version: number;
}

const KEYS = ['inbox.core', 'inbox.whatsapp', 'inbox.meta', 'inbox.widget'];
const NEW_PROCEDURES = [
  'inbox.whatsapp.templates.list',
  'inbox.whatsapp.templates.sync',
  'inbox.widget.rotateKey',
];

// ---- a fake Graph API: the numbers of each business account, the Page of each Page token ----

/** The numbers each business account lists. */
const numbers = new Map<string, string[]>();
/** The Page (and its Instagram account) each Page token's `/me` answers. */
const pages = new Map<string, { id: string; ig: string | null }>();
/** Tokens the fake answers with a Graph error. */
const failing = new Set<string>();
let graph: TestServer;
let graphCalls = 0;

function graphReply(path: string, token: string) {
  const json = (body: unknown, status = 200) => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  graphCalls += 1;
  if (failing.has(token)) {
    return json({ error: { message: 'Invalid OAuth access token', code: 190 } }, 400);
  }
  const bare = path.replace(/^\/v\d+\.\d+/, '');
  const listed = /^\/(\d+)\/phone_numbers$/.exec(bare);
  if (listed) {
    const ids = numbers.get(listed[1] as string) ?? [];
    return json({ data: ids.map((id) => ({ id, display_phone_number: `+1 ${id}` })) });
  }
  if (bare === '/me') {
    const page = pages.get(token);
    if (!page) return json({ error: { message: 'Unknown token', code: 190 } }, 400);
    return json({
      id: page.id,
      name: 'A Page',
      ...(page.ig === null ? {} : { instagram_business_account: { id: page.ig, username: 'ig' } }),
    });
  }
  if (/^\/\d+\/message_templates$/.test(bare)) return json({ data: [] });
  return json({ error: { message: 'Unknown path', code: 100 } }, 400);
}

// ---- workspaces ----

const app = testApp();
/** Every Meta and widget key on. */
let ws: Workspace;
/** Every key on: the second tenant. */
let other: Workspace;
/** `inbox.core` and `inbox.whatsapp` only: Meta and widget are `feature_off`. */
let narrow: Workspace;
/** Every token and secret a test planted: none may appear in an answer, audit row or event. */
const planted: string[] = [];
const routes: { tenantId: string; kind: string; externalId: string }[] = [];

const call = <T = unknown>(path: string, input?: unknown, w: Workspace = ws) =>
  answer<T>(app.as(w.members.admin.session, w.host).call(path, input));
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];
const codesOf = (data: unknown): string[] => issuesOf(data).map((i) => i.code);
const expectNoSecret = (value: unknown) => {
  const text = JSON.stringify(value);
  for (const secret of planted) expect(text, 'a secret value').not.toContain(secret);
};
const findRoute = (kind: string, externalId: string) =>
  platformApi().inbox_route_find(kind, externalId);

type MetaKind = 'whatsapp' | 'messenger' | 'instagram';

/** A connection of the workspace for `kind`, its token planted; answers its id. */
async function connection(
  w: Workspace,
  kind: MetaKind,
  settings: Record<string, string>,
  token = `EAAGplanted${newId().replaceAll('-', '')}`,
): Promise<{ id: string; token: string }> {
  planted.push(token);
  const connector = kind === 'whatsapp' ? whatsappCloud : metaMessaging;
  const id = newId();
  const actor = { userId: null, staffId: null, requestId: newId() };
  await createConnection(
    getTenantDb(w.tenantId),
    actor,
    {
      id,
      key: unique(`${kind}_`),
      name: `${kind} connection`,
      connector: connector.key,
      settings,
      secrets: kind === 'whatsapp' ? { accessToken: token } : { pageAccessToken: token },
    },
    { features: [connector.feature] },
  );
  return { id, token };
}

/** A WhatsApp number of a business account the fake lists, with its connection. */
async function whatsappAccount(w: Workspace, waba = uniqueGraphId()) {
  const phone = uniqueGraphId();
  numbers.set(waba, [...(numbers.get(waba) ?? []), phone]);
  const conn = await connection(w, 'whatsapp', { phoneNumberId: phone, businessAccountId: waba });
  return { phone, waba, connectionId: conn.id, token: conn.token };
}

/** A Page (with an Instagram account unless `ig` is null) and its connection. */
async function metaPage(w: Workspace, ig: string | null = uniqueGraphId()) {
  const pageId = uniqueGraphId();
  const conn = await connection(w, 'messenger', {
    pageId,
    ...(ig === null ? {} : { instagramAccountId: ig }),
  });
  pages.set(conn.token, { id: pageId, ig });
  return { pageId, ig, connectionId: conn.id, token: conn.token };
}

async function create(input: Record<string, unknown>, w: Workspace = ws): Promise<Channel> {
  const res = await call<Channel>('inbox.channels.create', input, w);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expectNoSecret(res.data);
  routes.push({ tenantId: w.tenantId, kind: res.data.kind, externalId: res.data.externalId });
  return res.data;
}

const tenantRows = (w: Workspace, sql: string, params: unknown[] = []) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows as Record<string, unknown>[];
  });

/** The audit rows and events of a channel. */
const trailOf = async (w: Workspace, id: string) => ({
  audit: await tenantRows(
    w,
    `select action, detail from tenant.audit_log where object_kind = 'inbox_channel'
      and object_id = $1 order by at, id`,
    [id],
  ),
  outbox: await tenantRows(
    w,
    `select topic, payload from tenant.outbox where payload->>'channelId' = $1 order by id`,
    [id],
  ),
});

/** The signing secret sealed in a widget channel of `ws` (opened as the widget's service does). */
async function signingSecretOf(channelId: string): Promise<string> {
  const row = await readChannel(getTenantDb(ws.tenantId), channelId);
  if (row === null) throw new Error('no channel');
  const secret = widgetSigningSecret(openChannelSecrets(ws.tenantId, row));
  if (secret === null) throw new Error('no signing secret');
  return secret;
}

const channelCount = async (w: Workspace) =>
  Number((await tenantRows(w, 'select count(*)::int as n from tenant.inbox_channels'))[0]?.n);

beforeAll(async () => {
  graph = await startTestServer((req) =>
    graphReply(req.path, (req.headers.authorization ?? '').replace(/^Bearer /, '')),
  );
  setEgressForTests(
    createTestEgress({
      resolve: { [GRAPH_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [GRAPH_HOST]: { address: '127.0.0.1', port: graph.port } },
    }),
  );
  [ws, other, narrow] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await grantFeatures(ws.tenantId, KEYS);
  await grantFeatures(other.tenantId, KEYS);
  await grantFeatures(narrow.tenantId, ['inbox.core', 'inbox.whatsapp']);
  for (const w of [ws, other, narrow]) {
    const bound = await call('inbox.settings.bind', undefined, w);
    expect(bound.status, JSON.stringify(bound.data)).toBe(200);
  }
}, 180_000);

afterAll(async () => {
  setEgressForTests(null);
  for (const r of routes) await platformApi().inbox_route_release(r.tenantId, r.kind, r.externalId);
  for (const w of [ws, other]) {
    for (const r of await platformApi().inbox_routes_of(w.tenantId)) {
      await platformApi().inbox_route_release(w.tenantId, r.kind, r.externalId);
    }
  }
  await graph?.close();
});

describe('who may call the new procedures', () => {
  it('answers NOT_FOUND to a tenant without the key and FORBIDDEN to a member without customize', async () => {
    // Without input: a procedure the tenant has answers its input's refusal, one it lacks 404.
    for (const path of NEW_PROCEDURES) {
      const res = await call(path, undefined, narrow);
      if (path === 'inbox.widget.rotateKey') expect(res.status, path).toBe(404);
      else expect(res.status, path).toBe(400);
    }
    for (const path of NEW_PROCEDURES) {
      const res = await answer(app.as(ws.members.sales.session, ws.host).call(path, undefined));
      expect(res.status, path).toBe(403);
    }
  });

  it('refuses a kind whose own key is off (feature_off) before any proof', async () => {
    const page = await metaPage(ws);
    const before = graphCalls;
    for (const input of [
      { kind: 'messenger', name: 'Page', externalId: page.pageId, connectionId: page.connectionId },
      { kind: 'widget', name: 'Chat', settings: { allowedOrigins: [] } },
    ]) {
      const res = await call('inbox.channels.create', input, narrow);
      expect(res.status).toBe(422);
      expect(codesOf(res.data)).toEqual(['feature_off']);
    }
    expect(graphCalls).toBe(before);
  });
});

describe('each kind is created, updated and removed with its route', () => {
  it('whatsapp: proven, its number and business account routed, templates queued; removed, both released', async () => {
    const wa = await whatsappAccount(ws);
    const channel = await create({
      kind: 'whatsapp',
      name: 'Sales line',
      externalId: wa.phone,
      connectionId: wa.connectionId,
    });
    expect(channel).toMatchObject({
      kind: 'whatsapp',
      status: 'active',
      externalId: wa.phone,
      connectionId: wa.connectionId,
      settings: {},
      secretNames: [],
    });
    expect(await findRoute('whatsapp', wa.phone)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    expect(await findRoute('whatsapp_account', wa.waba)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    // The proof went through the connector: one call record of source `inbox`.
    const calls = await tenantRows(
      ws,
      `select source, path, status from tenant.connector_calls where connection_id = $1::uuid`,
      [wa.connectionId],
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ source: 'inbox', status: 200 });
    expect(String(calls[0]?.path)).toMatch(/\/phone_numbers$/);
    const trail = await trailOf(ws, channel.id);
    expect(trail.outbox.map((e) => e.topic)).toEqual([
      'inbox.channels.create',
      'job.inbox.whatsapp.templates.sync',
    ]);

    const renamed = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: channel.version,
      name: 'Sales line 2',
      status: 'paused',
    });
    expect(renamed.status, JSON.stringify(renamed.data)).toBe(200);
    expect(renamed.data).toMatchObject({ name: 'Sales line 2', status: 'paused', version: 2 });
    const settings = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 2,
      settings: { phoneNumberId: wa.phone },
    });
    expect(codesOf(settings.data)).toEqual(['invalid_setting']);

    const removed = await call('inbox.channels.remove', { id: channel.id, expectedVersion: 2 });
    expect(removed.status).toBe(200);
    expect(await findRoute('whatsapp', wa.phone)).toBeNull();
    expect(await findRoute('whatsapp_account', wa.waba)).toBeNull();
    // "disconnects": another tenant cannot remove it either.
    const again = await call(
      'inbox.channels.remove',
      { id: channel.id, expectedVersion: 2 },
      other,
    );
    expect(again.status).toBe(404);
    expectNoSecret(await trailOf(ws, channel.id));
  });

  it('messenger and instagram: proven by the Page token, routed, renamed, removed', async () => {
    const page = await metaPage(ws);
    const messenger = await create({
      kind: 'messenger',
      name: 'Facebook Page',
      externalId: page.pageId,
      connectionId: page.connectionId,
    });
    const instagram = await create({
      kind: 'instagram',
      name: 'Instagram',
      externalId: page.ig,
      connectionId: page.connectionId,
    });
    expect(await findRoute('messenger', page.pageId)).toEqual({
      tenantId: ws.tenantId,
      channelId: messenger.id,
    });
    expect(await findRoute('instagram', page.ig as string)).toEqual({
      tenantId: ws.tenantId,
      channelId: instagram.id,
    });
    const tested = await call<{ ok: boolean; code: string | null }>('inbox.channels.test', {
      id: instagram.id,
    });
    expect(tested.data).toEqual({ ok: true, code: null });
    const renamed = await call<Channel>('inbox.channels.update', {
      id: instagram.id,
      expectedVersion: 1,
      name: 'Instagram 2',
    });
    expect(renamed.data).toMatchObject({ name: 'Instagram 2', version: 2 });
    for (const c of [messenger, { ...instagram, version: 2 }]) {
      const res = await call('inbox.channels.remove', { id: c.id, expectedVersion: c.version });
      expect(res.status).toBe(200);
    }
    expect(await findRoute('messenger', page.pageId)).toBeNull();
    expect(await findRoute('instagram', page.ig as string)).toBeNull();
    for (const c of [messenger, instagram]) expectNoSecret(await trailOf(ws, c.id));
  });

  it('widget: its key and signing secret made by the server, routed, its settings checked, removed', async () => {
    const channel = await create({
      kind: 'widget',
      name: 'Website chat',
      settings: { allowedOrigins: ['https://Shop.Example.com'], greeting: ' Hi there! ' },
    });
    expect(channel.externalId).toMatch(WIDGET_KEY_PATTERN);
    expect(channel).toMatchObject({
      kind: 'widget',
      connectionId: null,
      settings: { allowedOrigins: ['https://shop.example.com'], greeting: 'Hi there!' },
      secretNames: ['signingSecret'],
    });
    expect(await findRoute('widget', channel.externalId)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    const secret = await signingSecretOf(channel.id);
    expect(secret.length).toBeGreaterThan(30);
    planted.push(secret);

    const moved = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      settings: { allowedOrigins: ['https://shop.example.com', 'https://www.example.com'] },
    });
    expect(moved.status, JSON.stringify(moved.data)).toBe(200);
    expect(moved.data.settings).toEqual({
      allowedOrigins: ['https://shop.example.com', 'https://www.example.com'],
    });
    // The kept signing secret was sealed again for the new settings: it still opens.
    expect(await signingSecretOf(channel.id)).toBe(secret);
    expectNoSecret(moved.data);

    const removed = await call('inbox.channels.remove', { id: channel.id, expectedVersion: 2 });
    expect(removed.status).toBe(200);
    expect(await findRoute('widget', channel.externalId)).toBeNull();
    expectNoSecret(await trailOf(ws, channel.id));
  });

  it('widget: a given key, a given secret, a wrong origin and a long greeting are refused', async () => {
    const cases: [Record<string, unknown>, Issue[]][] = [
      [
        { externalId: 'wpk_abcdefghijklmnopqrstuvwx' },
        [{ path: 'externalId', code: 'invalid_external_id' }],
      ],
      [
        { secrets: { signingSecret: 'x'.repeat(43) } },
        [{ path: 'secrets.signingSecret', code: 'unknown_secret' }],
      ],
      [
        { settings: { allowedOrigins: ['ftp://shop.example.com', 'https://shop.example.com/a'] } },
        [
          { path: 'settings.allowedOrigins.0', code: 'invalid_setting' },
          { path: 'settings.allowedOrigins.1', code: 'invalid_setting' },
        ],
      ],
      [
        { settings: { allowedOrigins: [], greeting: 'g'.repeat(501) } },
        [{ path: 'settings.greeting', code: 'invalid_setting' }],
      ],
      [
        { settings: { allowedOrigins: [], publicKey: 'wpk_x' } },
        [{ path: 'settings', code: 'invalid_setting' }],
      ],
    ];
    const before = await channelCount(ws);
    for (const [over, issues] of cases) {
      const res = await call('inbox.channels.create', {
        kind: 'widget',
        name: 'Chat',
        settings: { allowedOrigins: [] },
        ...over,
      });
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(issuesOf(res.data).map(({ path, code }) => ({ path, code }))).toEqual(issues);
    }
    expect(await channelCount(ws)).toBe(before);
  });
});

describe('the connection: of this tenant, of the kind, active', () => {
  it('refuses a connection of another connector, a disabled one, one of another tenant and another account', async () => {
    const wa = await whatsappAccount(ws);
    const page = await metaPage(ws);
    const theirs = await whatsappAccount(other);
    const off = await whatsappAccount(ws);
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.integration_connections set status = 'disabled' where id = $1::uuid`,
        [off.connectionId],
      );
      await c.query('commit');
    });
    const before = { channels: await channelCount(ws), graph: graphCalls };
    const cases = [
      // A Messenger connection for a WhatsApp number.
      { kind: 'whatsapp', externalId: wa.phone, connectionId: page.connectionId },
      // A WhatsApp connection for a Page.
      { kind: 'messenger', externalId: page.pageId, connectionId: wa.connectionId },
      // Disabled.
      { kind: 'whatsapp', externalId: off.phone, connectionId: off.connectionId },
      // The other tenant's connection, with its own number: simply not found.
      { kind: 'whatsapp', externalId: theirs.phone, connectionId: theirs.connectionId },
      // The connection names another number.
      { kind: 'whatsapp', externalId: uniqueGraphId(), connectionId: wa.connectionId },
      // No connection at all.
      { kind: 'instagram', externalId: page.ig },
    ];
    for (const input of cases) {
      const res = await call('inbox.channels.create', { name: 'Line', ...input });
      expect(res.status, JSON.stringify(input)).toBe(422);
      expect(issuesOf(res.data), JSON.stringify(input)).toEqual([
        { path: 'connectionId', code: 'inbox_connection_invalid' },
      ]);
    }
    // A connection given to a kind that takes none.
    const test = await call('inbox.channels.create', {
      kind: 'widget',
      name: 'Chat',
      connectionId: wa.connectionId,
    });
    expect(codesOf(test.data)).toEqual(['inbox_connection_invalid']);
    expect(await channelCount(ws)).toBe(before.channels);
    expect(graphCalls, 'no proof was tried').toBe(before.graph);
    expect(await findRoute('whatsapp', theirs.phone)).toBeNull();
    expect(await findRoute('whatsapp_account', theirs.waba)).toBeNull();
  });
});

describe('the account proof comes before any claim', () => {
  it('an unproven account claims nothing: another number, another Page, another Instagram account, a Graph error', async () => {
    const wa = await whatsappAccount(ws);
    numbers.set(wa.waba, [uniqueGraphId()]); // the account lists another number now
    const page = await metaPage(ws);
    pages.set(page.token, { id: uniqueGraphId(), ig: page.ig }); // the token is another Page's
    const insta = await metaPage(ws);
    pages.set(insta.token, { id: insta.pageId, ig: uniqueGraphId() }); // another Instagram account
    const broken = await whatsappAccount(ws);
    failing.add(broken.token);
    const before = await channelCount(ws);
    const cases: [Record<string, unknown>, string | undefined][] = [
      [{ kind: 'whatsapp', externalId: wa.phone, connectionId: wa.connectionId }, undefined],
      [{ kind: 'messenger', externalId: page.pageId, connectionId: page.connectionId }, undefined],
      [{ kind: 'instagram', externalId: insta.ig, connectionId: insta.connectionId }, undefined],
      [
        { kind: 'whatsapp', externalId: broken.phone, connectionId: broken.connectionId },
        'http_400',
      ],
    ];
    for (const [input, message] of cases) {
      const res = await call('inbox.channels.create', { name: 'Line', ...input });
      expect(res.status, JSON.stringify(input)).toBe(422);
      expect(issuesOf(res.data)).toEqual([
        {
          path: 'externalId',
          code: 'inbox_account_unproven',
          ...(message === undefined ? {} : { message }),
        },
      ]);
      expect(await findRoute(input.kind as string, input.externalId as string)).toBeNull();
      expectNoSecret(res.data);
    }
    expect(await findRoute('whatsapp_account', wa.waba)).toBeNull();
    expect(await findRoute('whatsapp_account', broken.waba)).toBeNull();
    expect(await channelCount(ws)).toBe(before);
    // `inbox.channels.test` proves it again: the number is still not listed.
    numbers.set(wa.waba, [wa.phone]);
    const proven = await create({
      kind: 'whatsapp',
      name: 'Line',
      externalId: wa.phone,
      connectionId: wa.connectionId,
    });
    numbers.set(wa.waba, []);
    const tested = await call<{ ok: boolean; code: string | null }>('inbox.channels.test', {
      id: proven.id,
    });
    expect(tested.data).toEqual({ ok: false, code: 'inbox_account_unproven' });
    numbers.set(wa.waba, [wa.phone]);
  });

  it('a second tenant proving the same account gets inbox_route_taken, and nothing of it is held', async () => {
    const waba = uniqueGraphId();
    const mine = await whatsappAccount(ws, waba);
    await create({
      kind: 'whatsapp',
      name: 'Line',
      externalId: mine.phone,
      connectionId: mine.connectionId,
    });
    // The same number, proven with the other tenant's own token.
    const same = await connection(other, 'whatsapp', {
      phoneNumberId: mine.phone,
      businessAccountId: waba,
    });
    const taken = await call(
      'inbox.channels.create',
      { kind: 'whatsapp', name: 'Line', externalId: mine.phone, connectionId: same.id },
      other,
    );
    expect(codesOf(taken.data)).toEqual(['inbox_route_taken']);
    // Another number of the same business account: the account's route is this tenant's.
    const second = await whatsappAccount(other, waba);
    const account = await call(
      'inbox.channels.create',
      {
        kind: 'whatsapp',
        name: 'Line',
        externalId: second.phone,
        connectionId: second.connectionId,
      },
      other,
    );
    expect(codesOf(account.data)).toEqual(['inbox_route_taken']);
    expect(await findRoute('whatsapp', second.phone)).toBeNull();
    expect(await findRoute('whatsapp_account', waba)).toMatchObject({ tenantId: ws.tenantId });
    expect(await channelCount(other)).toBe(0);
  });

  it('a second number of the same account shares its route, which follows the numbers left', async () => {
    const waba = uniqueGraphId();
    const one = await whatsappAccount(ws, waba);
    const two = await whatsappAccount(ws, waba);
    const first = await create({
      kind: 'whatsapp',
      name: 'One',
      externalId: one.phone,
      connectionId: one.connectionId,
    });
    const second = await create({
      kind: 'whatsapp',
      name: 'Two',
      externalId: two.phone,
      connectionId: two.connectionId,
    });
    expect(await findRoute('whatsapp_account', waba)).toEqual({
      tenantId: ws.tenantId,
      channelId: first.id,
    });
    await call('inbox.channels.remove', { id: first.id, expectedVersion: 1 });
    expect(await findRoute('whatsapp_account', waba)).toEqual({
      tenantId: ws.tenantId,
      channelId: second.id,
    });
    await call('inbox.channels.remove', { id: second.id, expectedVersion: 1 });
    expect(await findRoute('whatsapp_account', waba)).toBeNull();
  });

  it('a Page and its Instagram account stay with one workspace', async () => {
    const page = await metaPage(ws);
    await create({
      kind: 'messenger',
      name: 'Page',
      externalId: page.pageId,
      connectionId: page.connectionId,
    });
    // The other tenant holds a token of the same Page and asks for its Instagram account.
    const theirs = await connection(other, 'instagram', {
      pageId: page.pageId,
      instagramAccountId: page.ig as string,
    });
    pages.set(theirs.token, { id: page.pageId, ig: page.ig });
    const res = await call(
      'inbox.channels.create',
      { kind: 'instagram', name: 'IG', externalId: page.ig, connectionId: theirs.id },
      other,
    );
    expect(codesOf(res.data)).toEqual(['inbox_route_taken']);
    expect(await findRoute('instagram', page.ig as string)).toBeNull();

    // And the other way round: the owner holds the Instagram account, not the Page.
    const second = await metaPage(ws);
    await create({
      kind: 'instagram',
      name: 'IG',
      externalId: second.ig,
      connectionId: second.connectionId,
    });
    const pageOfTheirs = await connection(other, 'messenger', {
      pageId: second.pageId,
      instagramAccountId: second.ig as string,
    });
    pages.set(pageOfTheirs.token, { id: second.pageId, ig: second.ig });
    const back = await call(
      'inbox.channels.create',
      { kind: 'messenger', name: 'Page', externalId: second.pageId, connectionId: pageOfTheirs.id },
      other,
    );
    expect(codesOf(back.data)).toEqual(['inbox_route_taken']);
    expect(await findRoute('messenger', second.pageId)).toBeNull();
  });

  it('connects Messenger alone when the Page has no Instagram account', async () => {
    const page = await metaPage(ws, null);
    const messenger = await create({
      kind: 'messenger',
      name: 'Page only',
      externalId: page.pageId,
      connectionId: page.connectionId,
    });
    expect(messenger.status).toBe('active');
    const ig = await call('inbox.channels.create', {
      kind: 'instagram',
      name: 'IG',
      externalId: uniqueGraphId(),
      connectionId: page.connectionId,
    });
    expect(codesOf(ig.data)).toEqual(['inbox_connection_invalid']);
  });

  it('update proves a new connection again; an unproven one changes nothing', async () => {
    const waba = uniqueGraphId();
    const wa = await whatsappAccount(ws, waba);
    const channel = await create({
      kind: 'whatsapp',
      name: 'Line',
      externalId: wa.phone,
      connectionId: wa.connectionId,
    });
    // A second connection of the same number in another business account.
    const otherWaba = uniqueGraphId();
    const next = await connection(ws, 'whatsapp', {
      phoneNumberId: wa.phone,
      businessAccountId: otherWaba,
    });
    const refused = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      connectionId: next.id,
    });
    expect(codesOf(refused.data)).toEqual(['inbox_account_unproven']);
    expect((await readChannel(getTenantDb(ws.tenantId), channel.id))?.connectionId).toBe(
      wa.connectionId,
    );
    expect(await findRoute('whatsapp_account', otherWaba)).toBeNull();

    numbers.set(otherWaba, [wa.phone]);
    const moved = await call<Channel>('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 1,
      connectionId: next.id,
    });
    expect(moved.status, JSON.stringify(moved.data)).toBe(200);
    expect(moved.data).toMatchObject({ connectionId: next.id, version: 2 });
    // The new business account is routed to it; the old one, with no number left, is released.
    expect(await findRoute('whatsapp_account', otherWaba)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    expect(await findRoute('whatsapp_account', waba)).toBeNull();
    // Of another kind: refused.
    const page = await metaPage(ws);
    const wrong = await call('inbox.channels.update', {
      id: channel.id,
      expectedVersion: 2,
      connectionId: page.connectionId,
    });
    expect(codesOf(wrong.data)).toEqual(['inbox_connection_invalid']);
  });
});

describe('inbox.whatsapp.templates', () => {
  it('lists a channel’s templates, queues a sync at most 10 times an hour, and refuses other ids', async () => {
    const wa = await whatsappAccount(ws);
    const channel = await create({
      kind: 'whatsapp',
      name: 'Line',
      externalId: wa.phone,
      connectionId: wa.connectionId,
    });
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.inbox_wa_templates (tenant_id, channel_id, name, language, status,
           category, components, external_id)
         values ($1::uuid, $2::uuid, 'follow_up', 'en_US', 'approved', 'UTILITY',
           '[{"type":"BODY","text":"Hi {{1}}"}]', '1001'),
                ($1::uuid, $2::uuid, 'appointment', 'en_US', 'pending', 'UTILITY', '[]', '1002')`,
        [ws.tenantId, channel.id],
      );
      await c.query('commit');
    });
    const list = await call<{ items: { name: string; status: string }[] }>(
      'inbox.whatsapp.templates.list',
      { channelId: channel.id },
    );
    expect(list.status).toBe(200);
    expect(list.data.items.map((t) => [t.name, t.status])).toEqual([
      ['appointment', 'pending'],
      ['follow_up', 'approved'],
    ]);
    expect(list.data.items[1]).toMatchObject({
      language: 'en_US',
      category: 'UTILITY',
      components: [{ type: 'BODY', text: 'Hi {{1}}' }],
      externalId: '1001',
      rejectionReason: null,
    });

    const outboxBefore = (await trailOf(ws, channel.id)).outbox.length;
    for (let i = 0; i < 9; i += 1) {
      const res = await call('inbox.whatsapp.templates.sync', { channelId: channel.id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({ queued: true });
    }
    // The create queued one through its own event; the procedure counts its own calls only.
    const tenth = await call('inbox.whatsapp.templates.sync', { channelId: channel.id });
    expect(tenth.status).toBe(200);
    const limited = await call('inbox.whatsapp.templates.sync', { channelId: channel.id });
    expect(limited.status).toBe(422);
    expect(codesOf(limited.data)).toEqual(['rate_limited']);
    const trail = await trailOf(ws, channel.id);
    const queued = trail.outbox.slice(outboxBefore);
    expect(queued).toHaveLength(10);
    expect(queued.every((e) => e.topic === 'job.inbox.whatsapp.templates.sync')).toBe(true);
    expect(queued[0]?.payload).toEqual({ channelId: channel.id });

    // Another tenant's channel, a channel of another kind, no id: NOT_FOUND, nothing queued.
    const widget = await create({ kind: 'widget', name: 'Chat', settings: { allowedOrigins: [] } });
    for (const [w, channelId] of [
      [other, channel.id],
      [ws, widget.id],
      [ws, 'not-an-id'],
    ] as const) {
      for (const path of ['inbox.whatsapp.templates.list', 'inbox.whatsapp.templates.sync']) {
        const res = await call(path, { channelId }, w);
        expect(res.status, `${path} ${channelId}`).toBe(404);
      }
    }
    expect((await trailOf(ws, widget.id)).outbox.map((e) => e.topic)).toEqual([
      'inbox.channels.create',
    ]);
  });
});

describe('inbox.widget.rotateKey', () => {
  it('gives a new signing secret, revokes every session, keeps the key, answers no secret', async () => {
    const channel = await create({
      kind: 'widget',
      name: 'Chat',
      settings: { allowedOrigins: ['https://shop.example.com'] },
    });
    const before = await signingSecretOf(channel.id);
    planted.push(before);
    const sessions = [newId(), newId()];
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      for (const id of sessions) {
        await c.query(
          `insert into tenant.inbox_widget_sessions (tenant_id, id, channel_id, visitor_id, origin,
             expires_at)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'https://shop.example.com',
             now() + interval '1 day')`,
          [ws.tenantId, id, channel.id, `visitor-${id}`],
        );
      }
      await c.query('commit');
    });

    const stale = await call('inbox.widget.rotateKey', { id: channel.id, expectedVersion: 7 });
    expect(stale.status).toBe(409);
    for (const [w, id] of [
      [other, channel.id],
      [ws, newId()],
    ] as const) {
      expect((await call('inbox.widget.rotateKey', { id, expectedVersion: 1 }, w)).status).toBe(
        404,
      );
    }

    const rotated = await call<Channel>('inbox.widget.rotateKey', {
      id: channel.id,
      expectedVersion: 1,
    });
    expect(rotated.status, JSON.stringify(rotated.data)).toBe(200);
    expect(rotated.data).toMatchObject({
      id: channel.id,
      externalId: channel.externalId,
      version: 2,
      secretNames: ['signingSecret'],
    });
    const after = await signingSecretOf(channel.id);
    planted.push(after);
    expect(after).not.toBe(before);
    const revoked = await tenantRows(
      ws,
      `select id::text from tenant.inbox_widget_sessions
        where channel_id = $1::uuid and revoked_at is not null order by id`,
      [channel.id],
    );
    expect(revoked.map((r) => r.id)).toEqual([...sessions].sort());
    expect(await findRoute('widget', channel.externalId)).toEqual({
      tenantId: ws.tenantId,
      channelId: channel.id,
    });
    expectNoSecret(rotated.data);
    expectNoSecret(await trailOf(ws, channel.id));
  });
});

describe('no secret anywhere', () => {
  it('no answer, audit row or event of the workspaces holds a token or a signing secret', async () => {
    const list = await call('inbox.channels.list');
    expectNoSecret(list.data);
    for (const w of [ws, other]) {
      const audit = await tenantRows(w, 'select action, detail from tenant.audit_log');
      const outbox = await tenantRows(w, 'select topic, payload from tenant.outbox');
      expectNoSecret(audit);
      expectNoSecret(outbox);
    }
    expect(planted.length).toBeGreaterThan(10);
  });
});
