// What both Google connectors (`google_sheets`, `google_contacts`) must hold beside their own tests
// (TIMPVGS05a): a token of any form Google may use arrives unchanged; removing a connection ends
// that connection only; who else than an import can call an operation of a connection that somebody
// signed in; and no two answers share an object. One made-up Google answers for all of them behind
// the real gate. Its revoke does what Google's does (from memory): it ends every sign-in of the
// person, so a removal that asked for one would show here.
import type { ConfigObject, Json, JsonObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Actor, getTenantDb, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { EgressResponse } from '@erp/egress';
import {
  createTestEgress,
  type RecordedRequest,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  type ConnectorCallSource,
  callConnector,
  createConnection,
  revokeTokens,
  storeTokens,
} from '../../../src/connectors/index.ts';
import type { ConnectorDef, ConnectorOperation } from '../../../src/connectors/registry.ts';
import { googleContacts, googleSheets } from '../../../src/connectors/types/google.ts';
import { connectorKind } from '../../../src/datasources/connector-kind.ts';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../../src/testing.ts';
import { startRun } from '../../../src/workflows/runs.ts';
import { setStepRuntime } from '../../../src/workflows/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  ACCOUNT,
  type GoogleContactsWorld,
  googleContactsFake,
  googleContactsWorld,
  PEOPLE,
  STRANGE,
} from './fakes/google-contacts.ts';
import { googleSheetsFake, SPREADSHEET_A } from './fakes/google-sheets.ts';
import type { FakeWorld } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FEATURES = [
  'connectors.core',
  'connectors.oauth',
  'intake.google_contacts',
  'intake.google_sheets',
  'workflows.core',
  'workflows.connectors',
  'datasources.core',
  'imports.scheduled',
  'records.csv',
];
const HOSTS = [...new Set([...googleContactsFake.hosts, ...googleSheetsFake.hosts])];
const API = 'https://people.googleapis.com/v1';
const tag = () => newId().replaceAll('-', '').slice(-12);

/** One good input of every operation, all of which the made-up Google answers. */
const HEADS = { spreadsheet: SPREADSHEET_A, tabs: [{ tab: 'Kunder', columns: 26, to: 20 }] };
const PAGE = { spreadsheet: SPREADSHEET_A, tab: 'Kunder', columns: 3, rows: [{ from: 2, to: 4 }] };
const OPERATIONS: readonly [ConnectorDef, string, JsonObject][] = [
  [googleContacts, 'import_page', { size: 1 }],
  [googleContacts, 'import_groups', { size: 2 }],
  [googleContacts, 'import_account', {}],
  [googleContacts, 'import_count', {}],
  [googleContacts, 'check_access', {}],
  [googleSheets, 'import_spreadsheet', { spreadsheet: SPREADSHEET_A }],
  [googleSheets, 'import_heads', HEADS],
  [googleSheets, 'import_page', PAGE],
  [googleSheets, 'check_access', {}],
];
/** For `it.each`: the names first, for the title. */
const NAMED = OPERATIONS.map(([def, key, input]) => [def.key, key, def, input] as const);

// ---------- the workspace: one record type, two roles and the workflows ----------

const THING = newId();
const TITLE = newId();
/** May edit workflows, and so connections; the other role may not. */
const BUILDER = newId();
const SELLER = newId();
const object = (id: string, kind: string, key: string, body: unknown) =>
  ({ id, kind, key, rev: 1, body }) as ConfigObject;
const yes = { allow: true };
const role = (id: string, key: string, grants: Record<string, true>) =>
  object(id, 'role', key, {
    name: { en: key },
    grants,
    rules: { [THING]: { read: yes, create: yes, update: yes } },
  });
const objects = [
  object(THING, 'record_type', 'x_thing', {
    name: { en: 'Thing' },
    pluralName: { en: 'Things' },
    storage: 'json',
    labelFieldId: TITLE,
  }),
  object(TITLE, 'field', 'x_title', {
    typeId: THING,
    name: { en: 'Title' },
    order: 1,
    type: 'text',
    indexed: true,
  }),
  role(BUILDER, 'x_builder', { 'config.edit.workflows': true }),
  role(SELLER, 'x_seller', {}),
];

interface Kept {
  id: string;
  key: string;
}
/** The connections the administrator signs in and somebody else's workflow calls. */
const SIGNED: Record<string, Kept> = {
  google_contacts: { id: newId(), key: `gc_${tag()}` },
  google_sheets: { id: newId(), key: `gs_${tag()}` },
};
const signed = (connector: string): Kept => SIGNED[connector] as Kept;

/** The two kinds of member a step's input can have. */
type Member = { formula: string } | { en: string };
const step = (
  connector: string,
  operation: string,
  input: Record<string, Member>,
  more: { next?: string; saveAs?: string; outputs?: JsonObject[] } = {},
) => ({
  id: newId(),
  type: 'callConnector',
  connectionId: signed(connector).id,
  operation,
  input,
  saveAs: 'kept',
  ...more,
});
const SHEET = { spreadsheet: { en: SPREADSHEET_A } };

const second = step(
  'google_contacts',
  'import_page',
  { size: { formula: '1' }, page_token: { formula: 'kept.next' } },
  { saveAs: 'more' },
);
const STEPS = {
  contacts: [
    step(
      'google_contacts',
      'import_page',
      { size: { formula: '1' } },
      { next: second.id, outputs: [{ name: 'next', pointer: '/next', type: 'text' }] },
    ),
    second,
  ],
  groups: [step('google_contacts', 'import_groups', { size: { formula: '2' } })],
  account: [step('google_contacts', 'import_account', {})],
  count: [step('google_contacts', 'import_count', {})],
  spreadsheet: [step('google_sheets', 'import_spreadsheet', SHEET)],
  // The nearest a step comes to the lists these two ask for: a text and a list of texts.
  headsText: [
    step('google_sheets', 'import_heads', { ...SHEET, tabs: { en: JSON.stringify(HEADS.tabs) } }),
  ],
  pageText: [
    step('google_sheets', 'import_page', {
      ...SHEET,
      tab: { en: 'Kunder' },
      columns: { formula: '3' },
      rows: { en: JSON.stringify(PAGE.rows) },
    }),
  ],
} as const;
type Flow = keyof typeof STEPS;
const FLOWS = Object.fromEntries(Object.keys(STEPS).map((name) => [name, newId()])) as Record<
  Flow,
  string
>;
const workflows = (Object.keys(STEPS) as Flow[]).map((name) =>
  object(FLOWS[name], 'workflow', `x_google_${name.toLowerCase()}`, {
    name: { en: name },
    enabled: true,
    start: STEPS[name][0].id,
    trigger: { kind: 'button', typeId: THING },
    runAs: { kind: 'trigger' },
    steps: STEPS[name],
  }),
);

// ---------- one made-up Google ----------

const app = testApp();
interface Person {
  userId: string;
  session: TestSession;
}
let ws: {
  tenantId: string;
  host: string;
  db: TenantDb;
  admin: Person;
  builder: Person;
  seller: Person;
};
let server: TestServer;
/** The administrator, who signs every connection in. */
let owner: Actor;
/** The access tokens Google takes now; all of one person. */
const live = new Set<string>();
let contacts: GoogleContactsWorld;
let sheets: FakeWorld;
/** Every request handed to the gate, also one it refuses. */
const handed: { method: string; url: string }[] = [];
let says: Json | null = null;

function google(req: RecordedRequest): TestReply | Promise<TestReply> {
  const host = req.headers.host ?? '';
  if (host === 'oauth2.googleapis.com' && req.path === '/revoke') {
    live.clear();
    return { status: 200, body: '{}' };
  }
  if (says !== null) return { status: 200, body: JSON.stringify(says) };
  if (host === 'people.googleapis.com') return contacts.answer(req, live);
  if (host === 'sheets.googleapis.com') return sheets.answer(req, live);
  return { status: 404, body: '{}' };
}

async function workspace(): Promise<typeof ws> {
  const emails = [
    `admin${tag()}@example.test`,
    `builder${tag()}@example.test`,
    `seller${tag()}@example.test`,
  ] as const;
  const tenant = await seedTenant({
    subdomain: `google${tag()}`,
    plan: 'standard',
    users: [...emails],
  });
  await withConn('migrator', 'platform', async (c) => {
    for (const key of FEATURES) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      'insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::jsonb)',
      [tenant.tenantId, JSON.stringify(Object.fromEntries(FEATURES.map((key) => [key, true])))],
    );
  });
  const db = getTenantDb(tenant.tenantId);
  const seeding = { userId: null, staffId: null, requestId: `google-${tag()}` };
  await commitVersion(db, seeding, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 1, objects: [...objects, ...workflows] },
  });
  const person = async (email: string, roleId: string): Promise<Person> => {
    const userId = tenant.users[email] as string;
    await setUserRoles(db, seeding, userId, [roleId]);
    return { userId, session: await signInAs(email, tenant.host) };
  };
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    db,
    admin: await person(emails[0], BUILDER),
    builder: await person(emails[1], BUILDER),
    seller: await person(emails[2], SELLER),
  };
}

beforeAll(async () => {
  server = await startTestServer(google);
  const target = { address: '127.0.0.1', port: server.port };
  const gate = createTestEgress({
    resolve: Object.fromEntries(HOSTS.map((host) => [host, ['127.0.0.1']])),
    allowAddresses: ['127.0.0.1'],
    connect: Object.fromEntries(HOSTS.map((host) => [host, target])),
  });
  setEgressForTests({
    check: (url, policy) => gate.check(url, policy),
    request: (req, policy) => {
      handed.push({ method: req.method, url: req.url });
      return gate.request(req, policy);
    },
  });
  // Everything a revoke would need is there: a missing one would hide it.
  vi.stubEnv('OAUTH_GOOGLE_CLIENT_ID', 'made-up-client');
  vi.stubEnv('OAUTH_GOOGLE_CLIENT_SECRET', 'made-up-client-secret');
  ws = await workspace();
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  owner = { userId: ws.admin.userId, staffId: null, requestId: `google-${tag()}` };
  for (const [connector, kept] of Object.entries(SIGNED)) await signIn(connector, kept);
}, 120_000);

beforeEach(() => {
  contacts = googleContactsWorld();
  sheets = googleSheetsFake.world();
  handed.length = 0;
  server.requests.length = 0;
  says = null;
});

afterAll(async () => {
  setStepRuntime(null);
  setEgressForTests(null);
  vi.unstubAllEnvs();
  await server.close();
  await closeJobsHarness();
  resetJobs();
}, 30_000);

/** A connection of the administrator, signed in with tokens of its own; the two tokens. */
async function signIn(connector: string, { id, key }: Kept) {
  await createConnection(
    ws.db,
    owner,
    { id, key, name: 'Google', connector, settings: {} },
    { features: FEATURES },
  );
  const tokens = { accessToken: `at-${tag()}-${tag()}`, refreshToken: `rt-${tag()}-${tag()}` };
  live.add(tokens.accessToken);
  await storeTokens(ws.db, owner, {
    connectionId: id,
    flow: 'code',
    kind: 'connect',
    tokens: { ...tokens, scopes: [], expiresAt: new Date(Date.now() + 7_200_000) },
  });
  return { id, ...tokens };
}

/** A call as an import makes it, or the test of a connection. */
const call = (
  operation: string,
  input: JsonObject = {},
  connectionId = signed('google_contacts').id,
) =>
  callConnector(ws.db, owner, {
    connectionId,
    operation,
    input,
    // The test of a connection is open to `test` alone, every other operation to the import.
    source: operation.startsWith('import_') ? 'import' : 'test',
    features: FEATURES,
  });

async function output(operation: string, input: JsonObject = {}, connectionId?: string) {
  const got = await call(operation, input, connectionId);
  if (!got.ok) throw new Error(`${operation} answers ${got.code}`);
  return got.output;
}

/** The whole address of the last request, as Google got it. */
function asked(): URL {
  const got = server.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return new URL(`https://${got.headers.host}${got.url}`);
}

const answer = async <T>(got: Promise<{ status: number; data: unknown }>) =>
  (await got) as { status: number; data: T };

const textIn = (got: Record<string, Json>, name: string): string => {
  const value = got[name];
  if (typeof value !== 'string') throw new Error(`no ${name}`);
  return value;
};

function asMigrator<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ query: (sql, params) => c.query(sql, params) } as SqlRunner);
    await c.query('commit');
    return out;
  });
}

// ---------- M3 ----------

describe('tokens', () => {
  const SIGNS = ['&', '=', '#', '?', '%', '/', '+', '^', '"', '<', '>', '\\', '|'];
  const holdsSigns = (token: string) => {
    for (const sign of SIGNS) expect(token, sign).toContain(sign);
  };

  it('a page token with every sign arrives as one parameter, unchanged, over two pages', async () => {
    contacts.strangeTokens();
    const first = await output('import_page', { size: 1000 });
    const next = textIn(first, 'next');
    holdsSigns(next);
    expect(next.startsWith(STRANGE[0])).toBe(true);
    const last = await output('import_page', { size: 1000, page_token: next });
    expect([(first.rows as Json[]).length, (last.rows as Json[]).length]).toEqual([
      1000,
      PEOPLE + 1 - 1000,
    ]);
    const url = asked();
    expect(url.origin + url.pathname).toBe(`${API}/people/me/connections`);
    expect(url.hash).toBe('');
    expect([...url.searchParams.keys()]).toEqual([
      'pageSize',
      'pageToken',
      'personFields',
      'sources',
      'requestSyncToken',
      'prettyPrint',
    ]);
    expect(url.searchParams.getAll('pageToken')).toEqual([next]);
    // The token holds `&pageSize=1`; it changes nothing.
    expect(url.searchParams.getAll('pageSize')).toEqual(['1000']);
    expect(server.requests).toHaveLength(2);
  });

  it('a sync token too, with a page token beside it, over two pages', async () => {
    contacts.strangeTokens();
    const first = await output('import_page', { size: 1000 });
    const end = await output('import_page', { size: 1000, page_token: textIn(first, 'next') });
    const sync = textIn(end, 'sync');
    holdsSigns(sync);
    // 1,001 deletions: more than one page of changes.
    for (let n = 100; n <= 1100; n += 1) {
      contacts.deleteRow('contacts', (0x4f2a9c0000000000n + BigInt(n)).toString(16));
    }
    const changes = await output('import_page', { size: 1000, sync_token: sync });
    expect(asked().searchParams.getAll('syncToken')).toEqual([sync]);
    const next = textIn(changes, 'next');
    const last = await output('import_page', { size: 1000, sync_token: sync, page_token: next });
    expect(asked().searchParams.getAll('syncToken')).toEqual([sync]);
    expect(asked().searchParams.getAll('pageToken')).toEqual([next]);
    expect([(changes.rows as Json[]).length, (last.rows as Json[]).length]).toEqual([1000, 1]);
  });

  it('and the page token of the groups', async () => {
    contacts.strangeTokens();
    const names: Json[] = [];
    let page: string | undefined;
    do {
      const got = await output('import_groups', { size: 3, ...(page && { page_token: page }) });
      if (page !== undefined) expect(asked().searchParams.getAll('pageToken')).toEqual([page]);
      names.push(...(got.rows as JsonObject[]).map((group) => group.name as Json));
      page = got.next as string | undefined;
      if (page !== undefined) holdsSigns(page);
    } while (page !== undefined);
    expect(names).toEqual(['myContacts', 'starred', 'Kunder', 'VIP|Guld', 'Leverantörer']);
    expect(server.requests).toHaveLength(2);
  });

  it('every printable ASCII character but the space and the braces, both ways', async () => {
    const all = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
    const good = all.filter((sign) => !' {}'.includes(sign)).join('');
    expect(good).toHaveLength(92);
    says = { nextPageToken: good, nextSyncToken: good };
    expect(await output('import_page', { size: 1, page_token: good, sync_token: good })).toEqual({
      rows: [],
      next: good,
      sync: good,
    });
    expect(asked().searchParams.getAll('pageToken')).toEqual([good]);
    expect(asked().searchParams.getAll('syncToken')).toEqual([good]);
  });

  it('refuses braces, a space, control characters, non-ASCII and 16,385 characters: no request', async () => {
    const bad = [
      '{',
      'a}',
      '{{secret:oauthAccessToken}}',
      'a b',
      ' ',
      '',
      ...Array.from({ length: 32 }, (_, i) => `a${String.fromCharCode(i)}`),
      'a\u007f',
      'a\u0085',
      'a\u00a0',
      'å',
      '\u{1f389}',
      '\ud83c',
      't'.repeat(16_385),
    ];
    for (const token of bad) {
      for (const [operation, input] of [
        ['import_page', { size: 1, page_token: token }],
        ['import_page', { size: 1, sync_token: token }],
        ['import_groups', { size: 1, page_token: token }],
      ] as const) {
        expect(await call(operation, input), JSON.stringify(token).slice(0, 40)).toMatchObject({
          ok: false,
          code: 'invalid_input',
        });
      }
    }
    expect(handed).toEqual([]);
    expect(server.requests).toHaveLength(0);
  }, 30_000);

  it('and the same in an answer is bad_answer', async () => {
    for (const token of ['a{', '}', 'a b', 'a\n', 'å', 't'.repeat(16_385)]) {
      for (const name of ['nextPageToken', 'nextSyncToken']) {
        says = { [name]: token };
        expect(await output('import_page', { size: 1 })).toEqual({ error: 'bad_answer' });
      }
    }
  });
});

// ---------- M2 ----------

describe('removal', () => {
  /** The whole rows of a connection. */
  const rowsOf = (id: string) =>
    asMigrator(async (tx) => ({
      connection: await tx.query<{ row: JsonObject }>(
        'select to_jsonb(c) as row from tenant.integration_connections c where c.id = $1::uuid',
        [id],
      ),
      oauth: await tx.query<{ row: JsonObject }>(
        'select to_jsonb(o) as row from tenant.integration_oauth o where o.connection_id = $1::uuid',
        [id],
      ),
    }));

  /** The tables of the tenant that hold one of `texts` in any column. */
  const tablesWith = (texts: readonly string[]) =>
    asMigrator(async (tx) => {
      const tables = await tx.query<{ name: string }>(
        `select c.table_name as name from information_schema.columns c
           join information_schema.tables t using (table_schema, table_name)
          where c.table_schema = 'tenant' and c.column_name = 'tenant_id'
            and t.table_type = 'BASE TABLE' order by 1`,
      );
      expect(tables.length).toBeGreaterThan(50);
      const found: string[] = [];
      for (const { name } of tables) {
        const [hit] = await tx.query(
          `select 1 from tenant."${name}" t
            where t.tenant_id = $1::uuid
              and exists (select 1 from unnest($2::text[]) x where strpos(t::text, x) > 0) limit 1`,
          [ws.tenantId, texts],
        );
        if (hit !== undefined) found.push(name);
      }
      return found;
    });

  const works = async (contactsId: string, sheetsId: string) => {
    expect(await output('import_account', {}, contactsId)).toEqual({
      id: ACCOUNT.id,
      label: ACCOUNT.label,
    });
    expect(
      await output('import_spreadsheet', { spreadsheet: SPREADSHEET_A }, sheetsId),
    ).toMatchObject({ title: 'Kundregister (påhittat)' });
  };

  it.each([googleContacts, googleSheets].map((def) => [def.key, def] as const))(
    '%s: ends that connection only, and Google hears nothing',
    async (connector, def) => {
      const fresh = () => ({ id: newId(), key: `g_${tag()}` });
      const gone = await signIn(connector, fresh());
      // The same person's other connections, one of each connector.
      const others = [
        await signIn('google_contacts', fresh()),
        await signIn('google_sheets', fresh()),
      ];
      const [otherContacts, otherSheets] = others.map(({ id }) => id) as [string, string];
      await works(otherContacts, otherSheets);
      const before = await Promise.all(others.map(({ id }) => rowsOf(id)));
      for (const row of before) expect([row.connection.length, row.oauth.length]).toEqual([1, 1]);

      // The sealed box of the connection: its long texts, which are found while it is there.
      const box = (await rowsOf(gone.id)).connection[0]?.row.secret_box;
      const sealed = JSON.stringify(box).match(/[A-Za-z0-9+/_=-]{40,}/g) ?? [];
      expect(sealed.length).toBeGreaterThan(0);
      expect(await tablesWith(sealed)).toEqual(['integration_connections']);

      handed.length = 0;
      expect(await revokeTokens(ws.db, gone.id)).toBe('none');
      const res = await answer(
        app.as(ws.admin.session, ws.host).call('connections.remove', { id: gone.id }),
      );
      expect(res).toMatchObject({ status: 200, data: { ok: true } });
      expect(handed).toEqual([]);

      expect(await rowsOf(gone.id)).toEqual({ connection: [], oauth: [] });
      const tokens = [gone.accessToken, gone.refreshToken];
      const forms = tokens.flatMap((token) => formsOf('token', token));
      expect(await tablesWith([...sealed, ...forms.map(({ value }) => value)])).toEqual([]);
      const audit = await asMigrator((tx) =>
        tx.query<{ detail: JsonObject }>(
          `select detail from tenant.audit_log
            where object_id = $1 and action = 'connection.remove'`,
          [gone.id],
        ),
      );
      expect(audit.map(({ detail }) => detail)).toEqual([
        { key: expect.any(String), connector, revoke: 'none' },
      ]);
      expect(foundIn(JSON.stringify([audit, res.data]), forms)).toEqual([]);

      // Nothing of the others changed, and Google still takes their tokens.
      expect(await Promise.all(others.map(({ id }) => rowsOf(id)))).toEqual(before);
      await works(otherContacts, otherSheets);
      expect(await call('check_access', {}, gone.id)).toMatchObject({
        ok: false,
        code: 'connection_missing',
      });
      expect(def.oauth).toBeDefined();
      expect(def.oauth).not.toHaveProperty('revokeUrl');
    },
    60_000,
  );
});

// ---------- M1 ----------

describe('who can call', () => {
  type Row = Record<string, unknown>;

  /** Runs a workflow as the seller, who signed in nothing; the run and its step runs. */
  async function run(flow: Flow): Promise<{ run: Row; steps: Row[] }> {
    const { seller } = ws;
    const made = await answer<{ id: string }>(
      app.as(seller.session, ws.host).call('records.create', {
        typeId: THING,
        values: { [TITLE]: `Google ${tag()}` },
      }),
    );
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const started = await startRun(
      ws.db,
      null,
      {
        workflowId: FLOWS[flow],
        trigger: { kind: 'button', recordId: made.data.id, commandId: newId() },
        startedBy: seller.userId,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });
    return asMigrator(async (tx) => {
      const [found] = await tx.query('select * from tenant.workflow_runs where id = $1::uuid', [
        started.runId,
      ]);
      const steps = await tx.query(
        'select * from tenant.workflow_step_runs where run_id = $1::uuid order by seq',
        [started.runId],
      );
      return { run: found as Row, steps: steps as Row[] };
    });
  }

  /** Runs `body` with the operation open to every caller, as all were before TIMPVH. */
  async function openToAll<T>(def: ConnectorDef, key: string, body: () => Promise<T>): Promise<T> {
    const op = def.operations.find((one) => one.key === key) as ConnectorOperation;
    const { sources } = op;
    expect(sources).toEqual(['import']);
    delete op.sources;
    try {
      return await body();
    } finally {
      op.sources = sources;
    }
  }

  /** What a refused step leaves: a failed run, nothing asked of Google and nothing kept. */
  function expectRefused({ run: ended, steps }: { run: Row; steps: Row[] }): void {
    expect(ended).toMatchObject({ status: 'failed', error_code: 'connector_refused', vars: {} });
    expect(steps).toMatchObject([{ error_detail: 'invalid_input', output: {} }]);
    expect(handed).toEqual([]);
  }

  // The positive control of the refusals below: the same run is answered while the operation names
  // no callers, so it is `sources` that refuses, not the step.
  it('the connections were signed in by the administrator, and the runs are the seller’s', async () => {
    const { run: done } = await openToAll(googleContacts, 'import_count', () => run('count'));
    expect(done).toMatchObject({ status: 'done', started_by: ws.seller.userId });
    for (const { id } of Object.values(SIGNED)) {
      const [oauth] = await asMigrator((tx) =>
        tx.query(
          'select connected_by::text from tenant.integration_oauth where connection_id = $1::uuid',
          [id],
        ),
      );
      expect(oauth).toEqual({ connected_by: ws.admin.userId });
    }
    const calls = await asMigrator((tx) =>
      tx.query<{ actor: string }>(
        `select actor_user_id::text as actor from tenant.audit_log
          where action = 'connector.call' and request_id like $1`,
        [`wf:${done.id}:%`],
      ),
    );
    expect(calls).toEqual([{ actor: ws.seller.userId }]);
  }, 30_000);

  // Was "GAP until TIMPVH": a step of anybody's workflow was answered from the personal sign-in of a
  // colleague, and the answer stayed in the run (docs/THREAT_MODEL.md, "The workflow gap, closed").
  it('a workflow step calling import_page on a colleague’s sign-in is refused, and nothing is asked', async () => {
    const refused = await run('contacts');
    expectRefused(refused);
    const calls = await asMigrator((tx) =>
      tx.query('select id from tenant.connector_calls where run_id = $1::uuid', [
        refused.run.id as string,
      ]),
    );
    expect(calls).toEqual([]);
    // The run's page shows the refusal and nothing of the address book.
    const shown = await answer<{ steps: { output: Json }[] }>(
      app
        .as(ws.admin.session, ws.host)
        .call('workflows.runGet', { runId: refused.run.id as string }),
    );
    expect(shown.data.steps.map((s) => s.output)).toEqual([{}]);
    // Positive control: the import itself is answered.
    expect((await output('import_page', { size: 1 })).rows).toHaveLength(1);
  }, 30_000);

  it.each([
    ['groups', 'google_contacts', 'import_groups'],
    ['account', 'google_contacts', 'import_account'],
    ['count', 'google_contacts', 'import_count'],
    ['spreadsheet', 'google_sheets', 'import_spreadsheet'],
  ] as const)(
    'the step %s (%s, %s) is refused too',
    async (flow) => {
      expectRefused(await run(flow));
    },
    30_000,
  );

  it.each(NAMED)(
    'no caller but the listed one: %s %s',
    async (connector, operation, _def, input) => {
      const listed = operation.startsWith('import_') ? 'import' : 'test';
      const from = (source: ConnectorCallSource) =>
        callConnector(ws.db, owner, {
          connectionId: signed(connector).id,
          operation,
          input,
          source,
          features: FEATURES,
        });
      const all = [
        'test',
        'workflow',
        'schedule',
        'datasource',
        'import',
        'script',
        'inbox',
      ] as const;
      for (const source of all) {
        if (source === listed) continue;
        expect(await from(source), source).toMatchObject({ ok: false, code: 'invalid_input' });
      }
      expect(handed).toEqual([]);
      await from(listed);
      expect(handed).toHaveLength(1);
    },
  );

  // The id that `import_spreadsheet` needs is no secret: each call is kept with its path, and the
  // list of calls is open to whoever may build workflows. The refusal of the steps does not change this.
  it('another builder reads the id of a colleague’s spreadsheet in the list of calls', async () => {
    await output('import_page', PAGE, signed('google_sheets').id);
    const got = await answer<{ items: { source: string; path: string }[] }>(
      app
        .as(ws.builder.session, ws.host)
        .call('connections.calls', { id: signed('google_sheets').id, limit: 1 }),
    );
    expect(got).toMatchObject({
      status: 200,
      data: { items: [{ source: 'import', path: `/v4/spreadsheets/${SPREADSHEET_A}` }] },
    });
    const seller = app.as(ws.seller.session, ws.host);
    expect(
      (await answer(seller.call('connections.calls', { id: signed('google_sheets').id }))).status,
    ).toBe(403);
  });

  it.each([['headsText'], ['pageText']] as const)(
    'a step cannot read cells of a sheet: %s',
    async (flow) => {
      const { run: ended, steps } = await run(flow);
      expect(ended).toMatchObject({ status: 'failed', error_code: 'connector_refused' });
      expect(steps[0]).toMatchObject({ error_detail: 'invalid_input', output: {} });
      expect(handed).toEqual([]);
    },
    30_000,
  );

  const rows = { format: 'json', pointer: '/connections' } as const;

  it.each(NAMED)('a data source is refused: %s %s', async (connector, operation, def, input) => {
    const op = def.operations.find(({ key }) => key === operation);
    expect(op).not.toHaveProperty('rows');
    const got = await connectorKind.rows(
      {
        db: ws.db,
        actor: owner,
        features: FEATURES,
        params: {},
        body: {
          name: { en: 'Google' },
          kind: 'connector',
          connectionKey: signed(connector).key,
          operation,
          input,
          params: [],
          rows,
          columns: [{ key: 'id', name: { en: 'Id' }, type: 'text', from: '/resourceName' }],
        },
      },
      10,
    );
    expect(got).toEqual({ error: 'operation_not_allowed' });
    expect(handed).toEqual([]);
  });

  it.each(NAMED)(
    'a scheduled import is refused: %s %s',
    async (connector, operation, _def, input) => {
      const definition = {
        connectionId: signed(connector).id,
        operation,
        input,
        rows,
        mapping: [{ from: '/resourceName', fieldId: TITLE }],
        typeId: THING,
      };
      const admin = app.as(ws.admin.session, ws.host);
      const schedule = { every: 'day', hour: 2, minute: 30, timeZone: 'Europe/Stockholm' };
      for (const asking of [
        admin.call('importSchedules.preview', definition),
        admin.call('importSchedules.create', {
          id: newId(),
          name: 'Nightly',
          ...definition,
          schedule,
        }),
      ]) {
        expect(await answer(asking)).toMatchObject({
          status: 422,
          data: { data: { issues: [{ path: 'operation', code: 'operation_not_allowed' }] } },
        });
      }
      expect(handed).toEqual([]);
    },
  );

  it('the test of a connection asks its one constant question and gives a status only', async () => {
    const admin = app.as(ws.admin.session, ws.host);
    for (const [connector, status] of [
      ['google_contacts', 200],
      ['google_sheets', 404],
    ] as const) {
      const got = await answer(admin.call('connections.test', { id: signed(connector).id }));
      expect(got.data).toEqual({ ok: true, status, ms: expect.any(Number) });
    }
    expect(handed.map(({ url }) => new URL(url).search)).toEqual([
      '?pageSize=1&personFields=metadata&sources=READ_SOURCE_TYPE_CONTACT&prettyPrint=false',
      '?fields=spreadsheetId&prettyPrint=false',
    ]);
  });
});

// ---------- N1 ----------

describe('fresh answers', () => {
  const EMPTY: EgressResponse = {
    status: 204,
    headers: {},
    body: new Uint8Array(),
    address: '127.0.0.1',
    ms: 1,
    call: { method: 'GET', host: 'people.googleapis.com', path: '/' },
  };
  const answerWith = (body: Json): EgressResponse => ({
    ...EMPTY,
    status: 200,
    body: new TextEncoder().encode(JSON.stringify(body)),
  });

  /** Every object and array inside a value. */
  function objectsIn(value: unknown, into = new Set<object>()): Set<object> {
    if (typeof value === 'object' && value !== null && !into.has(value)) {
      into.add(value);
      for (const inner of Object.values(value)) objectsIn(inner, into);
    }
    return into;
  }
  const shared = (a: unknown, b: unknown) => {
    const seen = objectsIn(a);
    return [...objectsIn(b)].filter((inner) => seen.has(inner));
  };

  /** Writes into every object and list of an answer, as a caller may. */
  function spoil(value: unknown): void {
    for (const inner of objectsIn(value)) {
      if (Array.isArray(inner)) inner.push('spoiled');
      else Object.assign(inner, { spoiled: true });
    }
  }

  const readTwice = (operation: ConnectorOperation, res: EgressResponse) => {
    const first = operation.read(res);
    const before = structuredClone(first);
    spoil(first);
    expect(first).not.toEqual(before);
    const next = operation.read(res);
    expect(next).toEqual(before);
    expect(shared(first, next)).toEqual([]);
  };
  const operationOf = (def: ConnectorDef, key: string) =>
    def.operations.find((o) => o.key === key) as ConnectorOperation;

  it.each(NAMED)('%s %s: an answer that was changed changes no other', (_name, key, def) => {
    const operation = operationOf(def, key);
    for (const status of [204, 304]) readTwice(operation, { ...EMPTY, status });
    // Nothing in it, and something the operation cannot read.
    readTwice(operation, answerWith({}));
    readTwice(operation, answerWith([]));
  });

  it('the lists of two empty pages are two lists', () => {
    for (const key of ['import_page', 'import_groups']) {
      const { read } = operationOf(googleContacts, key);
      const first = read(EMPTY);
      (first.rows as Json[]).push({ resourceName: 'people/c1' });
      expect(read(EMPTY)).toEqual({ rows: [], empty: true });
    }
  });

  it.each(NAMED)('%s %s: two requests share no object either', (_name, key, def, input) => {
    const { build } = operationOf(def, key);
    const view = { host: '', settings: {} };
    const first = build(view, input);
    expect(shared(first, build(view, input))).toEqual([]);
  });
});
