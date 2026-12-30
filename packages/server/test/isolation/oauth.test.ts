// K1, the OAuth flows of track TOAU (autobuild/SPEC.md Q37.66 and its "Decisions taken by
// default"; docs/design/part-37.md section 5): the promises of the two routes (the callback on the
// app host, the finish on the tenant's host, bound to the starter's session), of the token store
// and of the refresh, each pinned by one case `TOAU attack <n>: …`. The procedures
// `connections.oauth.start` and `.status` and the job `connections.oauth.refresh` have their
// generated K1 entries besides (isolation-inputs, isolation-jobs); these cases are the attacks
// those entries cannot express.
//
// One world (`./world.ts`: A and B, each with the connection `oauthConnectionId` of the fake
// code-flow connector `oauth_probe`), a tenant C made here with a connection of that connector, and
// the fake vendor of `../connectors/oauth-fake.ts` behind the real gate. The gate is wrapped only to
// record every token the vendor hands out (so every case can search for them) and, in case 7, to
// play a vendor whose API answer names the refresh token. Ages, expiries, billing stages and
// tenant status are moved by the migrator; nothing sleeps. After each case the tenants' rows of
// `platform.oauth_states` are deleted, so `OAUTH_STATE_LIMIT` is never reached. Cases that need a
// connected connection share one completed flow of A (`connectA`), made by the first case that
// asks for it.
import './faults.ts';
import { format } from 'node:util';
import { resetLoaderCaches } from '@erp/config/server';
import { type Actor, getTenantDb, type JsonObject, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import type { RecordedRequest } from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  boxOwner,
  callConnector,
  challengeOf,
  createConnection,
  newState,
  newVerifier,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthRedirectUri,
  oauthStateOwner,
  openSecrets,
  type SecretBox,
  sealSecrets,
  stateHash,
  storeTokens,
} from '../../src/connectors/index.ts';
import { platformAppHost } from '../../src/domain.ts';
import {
  CONNECTIONS_OAUTH_REFRESH_JOB,
  refreshOAuthConnections,
} from '../../src/jobs/connections-oauth-refresh.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
import {
  defineFakeOAuthConnector,
  type FakeVendor,
  startFakeVendor,
} from '../connectors/oauth-fake.ts';
import { OWN_TABLES } from './own-tables.ts';
import { createWorld, PLAN, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

/** The world's fake code-flow connector and its vendor host (`world.ts`). */
const PROBE_KEY = 'oauth_probe';
const VENDOR_HOST = 'oauth-probe.example.test';
const CLIENT_ID = 'k1-oauth-probe-client';
const CLIENT_SECRET = 'k1-oauth-probe-secret';
/** A client-credentials connector at the same fake vendor (case 7). */
const ccDef = defineFakeOAuthConnector({
  key: 'toaus09_cc',
  host: VENDOR_HOST,
  flow: 'client_credentials',
});
const OAUTH_FEATURES = ['connectors.core', 'connectors.oauth'];
const DAY = 86_400_000;
const OK = '/settings/connections?oauth=ok';
const failedWith = (code: string) => `/settings/connections?oauth=failed&code=${code}`;
const INVALID = { code: 'oauth_state_invalid' };

const app = testApp();
let w: World;
let fake: FakeVendor;
let appHost: string;
const run = newId().replaceAll('-', '').slice(-10);
const tag = () => newId().replaceAll('-', '').slice(-10);

/** A tenant as these cases use it: A and B of the world, C and the closed one made here. */
interface Party {
  name: string;
  tenantId: string;
  host: string;
  ownerId: string;
  owner: TestSession;
  oauthConnectionId: string;
}
let A: Party;
let B: Party;
let C: Party;
/** A's member (`memberEmail`, the shared role: holds `config.edit.workflows`). */
let member: TestSession;
let memberId: string;
/** A's spare member, moved to A's own role (no grant at all). */
let spare: TestSession;
/** The member of A and B, signed in on each host. */
let dualOnA: TestSession;
let dualOnB: TestSession;

/** Every token the vendor handed out, as `/token` answered it. */
const issued = new Set<string>();
/** Case 7: the vendor's `/api/me` answer names this value (a vendor that echoes a token). */
let echo: string | null = null;
const consoleLines: string[] = [];
const streamWrites: string[] = [];

const partyOf = (t: Tenant): Party => ({
  name: t === w.a ? 'A' : 'B',
  tenantId: t.ids.tenantId,
  host: t.ids.host,
  ownerId: t.ids.ownerId,
  owner: t.owner,
  oauthConnectionId: t.ids.oauthConnectionId,
});
const actorOf = (p: Party): Actor => ({ userId: p.ownerId, staffId: null, requestId: newId() });
const systemActor = (): Actor => ({ userId: null, staffId: null, requestId: newId() });

// ---- Database helpers (the migrator; every read names the tenant as well as setting it) ----

/** Runs statements as the migrator inside one tenant's transaction. */
async function asMigrator<T>(
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn((sql, params) => c.query(sql, params));
    await c.query('commit');
    return out;
  });
}

const onPlatform = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T & Record<string, unknown>>(sql, params));

/**
 * Every row of every tenant table of a tenant, as text, table by table, in the order of that text:
 * without an order the database answers in the order of the plan it picks, and that plan can change
 * while other files fill the table, so two reads of the same rows could differ (`fingerprint` of
 * `./world.ts` orders them too).
 */
async function rowsOf(tenantId: string, label: string): Promise<{ where: string; text: string }[]> {
  return asMigrator(tenantId, async (q) => {
    const tables = await q(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p')${OWN_TABLES} order by 1`,
    );
    const out: { where: string; text: string }[] = [];
    for (const { name } of tables) {
      const rows = await q(
        `select x::text as t from tenant."${String(name)}" x where x.tenant_id = $1::uuid order by 1`,
        [tenantId],
      );
      out.push({ where: `${label} tenant.${String(name)}`, text: rows.map((r) => r.t).join('\n') });
    }
    const failures = await q(
      `select x::text as t from jobs.failures x where x.tenant_id = $1::uuid order by 1`,
      [tenantId],
    );
    out.push({ where: `${label} jobs.failures`, text: failures.map((r) => r.t).join('\n') });
    return out;
  });
}

/** What a tenant holds, table by table (count and hash), and its OAuth states. */
async function snapshot(tenantId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const { where, text } of await rowsOf(tenantId, '')) out[where] = text;
  const states = await onPlatform<{ t: string }>(
    'select x::text as t from platform.oauth_states x where x.tenant_id = $1::uuid order by 1',
    [tenantId],
  );
  out['platform.oauth_states'] = states.map((r) => r.t).join('\n');
  return out;
}
const differences = (before: Record<string, string>, after: Record<string, string>) =>
  Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);

async function statesOf(tenantId: string) {
  return onPlatform<{ state_hash: string; connection_id: string; code_verifier_box: SecretBox }>(
    `select state_hash, connection_id::text, code_verifier_box from platform.oauth_states
      where tenant_id = $1::uuid order by created_at`,
    [tenantId],
  );
}
const stateLeft = async (p: Party, state: string) =>
  (await statesOf(p.tenantId)).some((r) => r.state_hash === stateHash(state));

/** The connection row of a tenant, read with the tenant named. */
async function connectionRow(p: Party, id: string) {
  const [row] = await asMigrator(p.tenantId, (q) =>
    q(
      `select x::text as text, id::text, connector, host, settings, secret_box
         from tenant.integration_connections x where x.tenant_id = $1::uuid and x.id = $2::uuid`,
      [p.tenantId, id],
    ),
  );
  return row;
}
async function oauthRowText(p: Party, id: string): Promise<string> {
  const rows = await asMigrator(p.tenantId, (q) =>
    q(
      `select x::text as t from tenant.integration_oauth x
        where x.tenant_id = $1::uuid and x.connection_id = $2::uuid`,
      [p.tenantId, id],
    ),
  );
  return rows.map((r) => String(r.t)).join('\n');
}

/** The tokens in a connection's box, opened as the store opens it. */
async function tokensOf(p: Party, id: string): Promise<{ access?: string; refresh?: string }> {
  const row = await connectionRow(p, id);
  if (row?.secret_box === null || row === undefined) return {};
  const values = openSecrets(
    p.tenantId,
    boxOwner({
      id: String(row.id),
      connector: String(row.connector),
      host: String(row.host),
      settings: row.settings as JsonObject,
    }),
    row.secret_box as SecretBox,
  );
  return { access: values.oauthAccessToken, refresh: values.oauthRefreshToken };
}

/** The audit rows of a connection's connects, in a tenant. */
async function connectAudits(p: Party, id: string): Promise<number> {
  const rows = await asMigrator(p.tenantId, (q) =>
    q(
      `select 1 from tenant.audit_log where tenant_id = $1::uuid and object_kind = 'connection'
          and object_id = $2 and action = 'connection.oauth.connect'`,
      [p.tenantId, id],
    ),
  );
  return rows.length;
}

/** Moves a connection's OAuth row: expiry and when its token was stored. */
async function moveToken(p: Party, id: string, expiresIn: string, storedAgo = '1 hour') {
  await asMigrator(p.tenantId, (q) =>
    q(
      `update tenant.integration_oauth
          set expires_at = now() + $3::interval,
              connected_at = case when connected_at is null then null else now() - $4::interval end,
              refreshed_at = case when refreshed_at is null then null else now() - $4::interval end
        where tenant_id = $1::uuid and connection_id = $2::uuid`,
      [p.tenantId, id, expiresIn, storedAgo],
    ),
  );
}

/** Sets the non-payment clock of a tenant (`past_due_since`). */
async function setOverdue(tenantId: string, since: Date | null): Promise<void> {
  await onPlatform(
    `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
     values ($1::uuid, $2, now())
     on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
    [tenantId, since],
  );
}

/** A new connection of the probe connector in a tenant. */
async function newConnection(p: Party): Promise<string> {
  const id = newId();
  await createConnection(
    getTenantDb(p.tenantId),
    actorOf(p),
    {
      id,
      key: `t9_${tag()}`,
      name: `${p.name} oauth ${tag()}`,
      connector: PROBE_KEY,
      settings: {},
    },
    { features: OAUTH_FEATURES },
  );
  return id;
}

// ---- The API and the two hops ----

interface Answer {
  status: number;
  data: unknown;
  text: string;
}
async function call(
  p: { host: string },
  session: TestSession | null,
  procedure: string,
  input: unknown,
) {
  const res = await app.as(session, p.host).call(procedure, input);
  return { status: res.status, data: res.data, text: JSON.stringify(res) } as Answer;
}
const codeOf = (a: Answer) => (a.data as { code?: string } | undefined)?.code;

interface Hop {
  status: number;
  location: string | null;
  body: string;
}
async function get(
  host: string,
  path: string,
  session: TestSession | null,
  headers: Record<string, string> = {},
): Promise<Hop> {
  const res = await app.fetch(
    new Request(`https://${host}${path}`, {
      headers: {
        origin: `https://${host}`,
        ...(session ? { cookie: session.cookie } : {}),
        ...headers,
      },
      redirect: 'manual',
    }),
  );
  return { status: res.status, location: res.headers.get('location'), body: await res.text() };
}
const query = (params: Record<string, string> | [string, string][]) =>
  new URLSearchParams(params).toString();
const callback = (
  params: Record<string, string> | [string, string][],
  host = appHost,
  headers: Record<string, string> = {},
) => get(host, `${OAUTH_CALLBACK_PATH}?${query(params)}`, null, headers);
const finish = (
  p: { host: string },
  params: Record<string, string> | [string, string][],
  session: TestSession | null,
  headers: Record<string, string> = {},
) => get(p.host, `${OAUTH_FINISH_PATH}?${query(params)}`, session, headers);
/** Follows a forward of the callback on `host` (default: the host it names). */
function finishAt(location: string, session: TestSession | null, host?: string): Promise<Hop> {
  const url = new URL(location);
  return get(host ?? url.host, `${url.pathname}${url.search}`, session);
}
const bodyOf = (hop: Hop) => JSON.parse(hop.body) as unknown;

interface Started {
  connectionId: string;
  state: string;
  challenge: string;
  verifier: string;
  answer: Answer;
}
/** `connections.oauth.start` as a member on the tenant's host; its state, challenge and verifier. */
async function start(p: Party, connectionId: string, session: TestSession): Promise<Started> {
  const answer = await call(p, session, 'connections.oauth.start', { connectionId });
  expect(answer.status, answer.text).toBe(200);
  const q = new URL((answer.data as { url: string }).url).searchParams;
  const state = q.get('state') ?? '';
  const hash = stateHash(state);
  const row = (await statesOf(p.tenantId)).find((r) => r.state_hash === hash);
  expect(row, 'the start stored its state').toBeDefined();
  const verifier =
    openSecrets(p.tenantId, oauthStateOwner(hash), row?.code_verifier_box as SecretBox).verifier ??
    '';
  return { connectionId, state, challenge: q.get('code_challenge') ?? '', verifier, answer };
}

/** The callback's forward of a state and code, checked to go to the tenant's own host. */
async function forward(s: Started, code: string, p: Party, host = appHost): Promise<string> {
  const cb = await callback({ state: s.state, code }, host);
  expect(cb.status, cb.body).toBe(302);
  const to = new URL(cb.location ?? '');
  expect(to.protocol).toBe('https:');
  expect(to.host).toBe(p.host);
  expect(to.pathname).toBe(OAUTH_FINISH_PATH);
  expect([...to.searchParams.keys()].sort()).toEqual(['code', 'state']);
  return cb.location ?? '';
}

/** A state of a tenant stored as the start stores one, with a box of these values. */
async function plant(
  p: Party,
  connectionId: string,
  values: Record<string, string>,
): Promise<{ state: string; verifier: string }> {
  const state = newState();
  const hash = stateHash(state);
  const verifier = newVerifier();
  const box = sealSecrets(p.tenantId, oauthStateOwner(hash), { verifier, ...values });
  await platformApi().oauth_state_put(hash, p.tenantId, connectionId, box as unknown as JsonObject);
  return { state, verifier };
}

const tokenRequests = (since: number): RecordedRequest[] =>
  fake.requests.slice(since).filter((r) => r.path === '/token');

/** A's `oauthConnectionId`, connected once by A's owner through both hops (shared). */
let connected: Promise<void> | null = null;
function connectA(): Promise<void> {
  connected ??= (async () => {
    const s = await start(A, A.oauthConnectionId, A.owner);
    const location = await forward(s, fake.issueCode(s.challenge), A);
    const fin = await finishAt(location, A.owner);
    expect(fin.location, fin.body).toBe(OK);
  })();
  return connected;
}

/** B's connection made with the very id of A's OAuth connection (ids are the client's). */
let twin: Promise<void> | null = null;
function twinInB(): Promise<void> {
  twin ??= (async () => {
    const made = await call(B, B.owner, 'connections.create', {
      id: A.oauthConnectionId,
      key: `twin_${run}`,
      name: 'B twin of A',
      connector: PROBE_KEY,
      settings: {},
    });
    expect(made.status, made.text).toBe(200);
  })();
  return twin;
}

/** The searched forms of planted values. */
const needlesOf = (values: Record<string, string>): Needle[] =>
  Object.entries(values).flatMap(([name, value]) => formsOf(name, value));
const leaks = (texts: { where: string; text: string }[], needles: Needle[]) =>
  texts.flatMap(({ where, text }) => foundIn(text, needles).map((l) => `${where}: ${l}`));
const logs = () => [
  { where: 'console', text: consoleLines.join('\n') },
  { where: 'stdout/stderr', text: streamWrites.join('') },
];

const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

beforeAll(async () => {
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      streamWrites.push(
        typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString(),
      );
      return write(chunk, ...rest);
    }) as never);
  }
  w = await createWorld(app);
  A = partyOf(w.a);
  B = partyOf(w.b);
  appHost = platformAppHost();
  expect(appHost).not.toBe('');
  const redirectUri = oauthRedirectUri();
  expect(redirectUri).not.toBeNull();
  fake = await startFakeVendor({
    host: VENDOR_HOST,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    redirectUri: redirectUri as string,
  });
  const cc = ccDef.oauth;
  if (cc === undefined) throw new Error('toaus09_cc has no oauth');
  vi.stubEnv(cc.clientIdEnv, CLIENT_ID);
  vi.stubEnv(cc.clientSecretEnv, CLIENT_SECRET);
  // The real gate, seen from outside: the tokens of every `/token` answer are remembered; in case
  // 7 the vendor's `/api/me` answer names `echo` (after the gate, as a vendor's text would be).
  const gate: Egress = {
    check: (url, policy) => fake.gate.check(url, policy),
    async request(req, policy) {
      const res = await fake.gate.request(req, policy);
      const path = new URL(req.url).pathname;
      if (path === '/token') {
        try {
          const body = JSON.parse(Buffer.from(res.body).toString('utf8')) as Record<
            string,
            unknown
          >;
          for (const name of ['access_token', 'refresh_token']) {
            if (typeof body[name] === 'string') issued.add(body[name] as string);
          }
        } catch {
          // Not a token answer.
        }
      }
      if (path === '/api/me' && echo !== null && res.status === 200) {
        return { ...res, body: Buffer.from(JSON.stringify({ id: echo }), 'utf8') };
      }
      return res;
    },
  };
  setEgressForTests(gate);

  // A's members: the member (shared role), the spare moved to A's own role (no grants).
  const spareEmail = `spare.${w.a.sentinel}@example.test`;
  await setUserRoles(w.a.db, actorOf(A), w.a.ids.spareId, [w.a.ids.roleId]);
  resetLoaderCaches();
  memberId = w.a.ids.memberId;
  member = await signInAs(w.a.memberEmail, A.host);
  spare = await signInAs(spareEmail, A.host);
  dualOnA = w.dual.onA;
  dualOnB = await signInAs(w.dual.email, B.host);

  // Tenant C: a connection of the probe connector.
  const sentinel = `k1c${run}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [ownerEmail] });
  const cOwner = await signInAs(ownerEmail, seeded.host);
  C = {
    name: 'C',
    tenantId: seeded.tenantId,
    host: seeded.host,
    ownerId: seeded.users[ownerEmail] as string,
    owner: cOwner,
    oauthConnectionId: newId(),
  };
  await createConnection(
    getTenantDb(C.tenantId),
    actorOf(C),
    {
      id: C.oauthConnectionId,
      key: `o_${sentinel}`,
      name: 'C oauth',
      connector: PROBE_KEY,
      settings: {},
    },
    { features: OAUTH_FEATURES },
  );
  // The states the world planted (its K1 entries need them, these cases do not).
  await onPlatform('delete from platform.oauth_states where tenant_id = any($1::uuid[])', [
    [A.tenantId, B.tenantId, C.tenantId],
  ]);
}, 240_000);

afterEach(async () => {
  echo = null;
  fake.mode.error = null;
  await onPlatform('delete from platform.oauth_states where tenant_id = any($1::uuid[])', [
    [A.tenantId, B.tenantId, C.tenantId],
  ]);
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fake?.close();
});

it('TOAU attack 1: a state of A completes only in A, whether the callback is called on the app host or on B', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, dualOnA);
  const before = await snapshot(B.tenantId);
  const code = fake.issueCode(s.challenge);
  // The callback names A's host on the app host and on B's host alike.
  const fromApp = await forward(s, code, A, appHost);
  const fromB = await forward(s, code, A, B.host);
  expect(fromB).toBe(fromApp);
  // The starter is a member of B too: B's finish route with their B session still refuses A's state.
  const onB = await finishAt(fromB, dualOnB, B.host);
  expect(onB.status).toBe(400);
  expect(bodyOf(onB)).toEqual(INVALID);
  expect(await stateLeft(A, s.state)).toBe(true);
  // A's own host finishes it, into A's connection.
  const fin = await finishAt(fromB, dualOnA);
  expect(fin.location, fin.body).toBe(OK);
  const status = await call(A, A.owner, 'connections.oauth.status', { connectionId: id });
  expect((status.data as { connected: boolean }).connected).toBe(true);
  expect(await connectAudits(A, id)).toBe(1);
  // Nothing of B changed: connections, OAuth rows, audit, outbox, states.
  expect(differences(before, await snapshot(B.tenantId))).toEqual([]);
});

it("TOAU attack 2: B's connection with the very id of A's leaves B's box and row as they were", async () => {
  // B's twin of an OAuth connection of A, with a sealed box of its own. It is written as the
  // migrator, as `connections.create` writes it (case 11 makes its twin through the API): so the
  // twin exists whatever the guards of the create, and only the finish's writes are on trial.
  const id = await newConnection(A);
  const owner = boxOwner({ id, connector: PROBE_KEY, host: VENDOR_HOST, settings: {} });
  const bToken = `B-own-at-${run}`;
  const bBox = sealSecrets(B.tenantId, owner, { oauthAccessToken: bToken });
  await asMigrator(B.tenantId, (q) =>
    q(
      `insert into tenant.integration_connections
         (tenant_id, id, key, name, connector, host, settings, secret_box, secret_names, created_by)
       values ($1::uuid, $2::uuid, $3, 'B twin of A', $4, $5, '{}'::jsonb, $6::jsonb,
               array['oauthAccessToken'], $7::uuid)`,
      [B.tenantId, id, `twin2_${run}`, PROBE_KEY, VENDOR_HOST, JSON.stringify(bBox), B.ownerId],
    ),
  );
  const bRow = await connectionRow(B, id);
  const bOauth = await oauthRowText(B, id);
  expect(bRow).toBeDefined();
  const s = await start(A, id, A.owner);
  const fin = await finishAt(await forward(s, fake.issueCode(s.challenge), A), A.owner);
  expect(fin.location, fin.body).toBe(OK);
  // A's row holds the sign-in; B's twin row, its box and its OAuth row are what they were.
  expect(await oauthRowText(A, id)).toContain(A.ownerId);
  expect((await tokensOf(A, id)).access).toBeDefined();
  expect((await connectionRow(B, id))?.text).toBe(bRow?.text);
  expect((await tokensOf(B, id)).access).toBe(bToken);
  expect(await oauthRowText(B, id)).toBe(bOauth);
  expect(bOauth).toBe('');
});

it('TOAU attack 3: a state finishes once; the second finish answers oauth_state_invalid and changes nothing', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  expect((await finishAt(location, A.owner)).location).toBe(OK);
  const row = await oauthRowText(A, id);
  const box = (await connectionRow(A, id))?.text;
  const mark = fake.requests.length;
  const again = await finishAt(location, A.owner);
  expect(again.status).toBe(400);
  expect(bodyOf(again)).toEqual(INVALID);
  expect(await oauthRowText(A, id)).toBe(row);
  expect((await connectionRow(A, id))?.text).toBe(box);
  expect(await connectAudits(A, id)).toBe(1);
  expect(tokenRequests(mark)).toHaveLength(0);
  // The callback refuses the spent state too.
  expect((await callback({ state: s.state, code: 'x' })).status).toBe(400);
});

it('TOAU attack 4: a state 11 minutes old answers 400 on the callback and the finish; nothing written', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  await onPlatform(
    `update platform.oauth_states set created_at = now() - interval '11 minutes'
      where state_hash = $1`,
    [stateHash(s.state)],
  );
  const before = await snapshot(A.tenantId);
  const mark = fake.requests.length;
  const cb = await callback({ state: s.state, code: 'abc' });
  expect(cb.status).toBe(400);
  expect(bodyOf(cb)).toEqual(INVALID);
  const fin = await finishAt(location, A.owner);
  expect(fin.status).toBe(400);
  expect(bodyOf(fin)).toEqual(INVALID);
  expect(tokenRequests(mark)).toHaveLength(0);
  const after = await snapshot(A.tenantId);
  // The only change allowed: none of A's tables, the state row as it was.
  expect(differences(before, after)).toEqual([]);
  expect(await oauthRowText(A, id)).toBe('');
});

it('TOAU attack 5: a forged state, the SHA-256 of a state, two state parameters: 400, the same body', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const forged = newState();
  const attempts: [string, string][][] = [
    [
      ['state', forged],
      ['code', 'abc'],
    ],
    [
      ['state', stateHash(s.state)],
      ['code', 'abc'],
    ],
    [
      ['state', s.state],
      ['state', forged],
      ['code', 'abc'],
    ],
    [
      ['state', forged],
      ['state', s.state],
      ['code', 'abc'],
    ],
    [
      ['state', s.state],
      ['state', s.state],
      ['code', 'abc'],
    ],
  ];
  const mark = fake.requests.length;
  for (const params of attempts) {
    const cb = await callback(params);
    expect(cb.status, JSON.stringify(params)).toBe(400);
    expect(bodyOf(cb)).toEqual(INVALID);
    const fin = await finish(A, params, A.owner);
    expect(fin.status, JSON.stringify(params)).toBe(400);
    expect(bodyOf(fin)).toEqual(INVALID);
  }
  expect(await stateLeft(A, s.state)).toBe(true);
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
});

it('TOAU attack 6: the code verifier never leaves the server, and a copied verifier box opens nowhere', async () => {
  const id = await newConnection(A);
  const s1 = await start(A, id, A.owner);
  const s2 = await start(A, id, A.owner);
  for (const s of [s1, s2]) {
    expect(s.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challengeOf(s.verifier)).toBe(s.challenge);
  }
  const needles = needlesOf({ 'verifier 1': s1.verifier, 'verifier 2': s2.verifier });
  // The box of s1 copied by the migrator onto the row of s2; the browser holds a code for s1's
  // challenge, so only s1's verifier would make the exchange succeed.
  const box1 = (await statesOf(A.tenantId)).find((r) => r.state_hash === stateHash(s1.state));
  await onPlatform(
    'update platform.oauth_states set code_verifier_box = $2::jsonb where state_hash = $1',
    [stateHash(s2.state), JSON.stringify(box1?.code_verifier_box)],
  );
  const mark = fake.requests.length;
  const cb = await callback({ state: s2.state, code: fake.issueCode(s1.challenge) });
  expect(cb.status).toBe(302);
  expect(new URL(cb.location ?? '').host).toBe(A.host);
  const fin = await finishAt(cb.location ?? '', A.owner);
  expect(fin.location).toBe(failedWith('secrets_unavailable'));
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect(await connectAudits(A, id)).toBe(0);

  const states = await onPlatform<{ t: string }>(
    'select x::text as t from platform.oauth_states x where x.tenant_id = any($1::uuid[])',
    [[A.tenantId, B.tenantId, C.tenantId]],
  );
  const found = leaks(
    [
      { where: 'start answer 1', text: s1.answer.text },
      { where: 'start answer 2', text: s2.answer.text },
      { where: 'callback', text: `${cb.status} ${cb.location} ${cb.body}` },
      { where: 'finish', text: `${fin.status} ${fin.location} ${fin.body}` },
      { where: 'platform.oauth_states', text: states.map((r) => r.t).join('\n') },
      ...(await rowsOf(A.tenantId, 'A')),
      ...(await rowsOf(B.tenantId, 'B')),
      ...(await rowsOf(C.tenantId, 'C')),
      ...logs(),
    ],
    needles,
  );
  expect(found).toEqual([]);
});

it('TOAU attack 7: no form of a token in any answer, audit or outbox row, call record, notification, job failure or log', async () => {
  // A full code flow, then a refresh before a call, then a client-credentials call.
  await connectA();
  await moveToken(A, A.oauthConnectionId, '30 seconds', '10 minutes');
  const mark = fake.requests.length;
  const tested = await call(A, A.owner, 'connections.test', { id: A.oauthConnectionId });
  expect(tested.data, tested.text).toMatchObject({ ok: true, status: 200 });
  const grants = tokenRequests(mark).map((r) => new URLSearchParams(r.body).get('grant_type'));
  expect(grants).toEqual(['refresh_token']);
  const ccId = newId();
  const made = await call(A, A.owner, 'connections.create', {
    id: ccId,
    key: `cc_${run}`,
    name: 'A client credentials',
    connector: ccDef.key,
    settings: {},
  });
  expect(made.status, made.text).toBe(200);
  const ccTest = await call(A, A.owner, 'connections.test', { id: ccId });
  expect(ccTest.data, ccTest.text).toMatchObject({ ok: true, status: 200 });
  // A refused client-credentials token: the administrators get a notification.
  await moveToken(A, ccId, '10 seconds', '10 minutes');
  fake.mode.error = { status: 400, error: 'invalid_grant', description: 'refused' };
  const refused = await call(A, A.owner, 'connections.test', { id: ccId });
  expect(refused.data, refused.text).toMatchObject({ ok: false, code: 'oauth_refresh_failed' });
  fake.mode.error = null;
  const notified = await asMigrator(A.tenantId, (q) =>
    q(
      `select 1 from tenant.notifications where tenant_id = $1::uuid and kind = 'connections.oauth.failed'`,
      [A.tenantId],
    ),
  );
  expect(notified.length).toBeGreaterThan(0);
  // A vendor whose API answer names the refresh token: what the call gives back never does.
  const { refresh } = await tokensOf(A, A.oauthConnectionId);
  expect(refresh).toBeDefined();
  echo = refresh ?? null;
  const runtime = await platformApi().tenant_runtime(A.tenantId);
  const echoed = await callConnector(getTenantDb(A.tenantId), actorOf(A), {
    connectionId: A.oauthConnectionId,
    operation: 'me',
    input: {},
    source: 'test',
    features: runtime?.features ?? [],
  });
  echo = null;
  expect(echoed.ok).toBe(true);

  expect(issued.size).toBeGreaterThanOrEqual(4);
  const needles = [...issued].flatMap((t, i) => formsOf(`token ${i}`, t));
  const answers: { where: string; text: string }[] = [
    { where: 'connections.test (refresh)', text: tested.text },
    { where: 'connections.test (client credentials)', text: ccTest.text },
    { where: 'connections.test (refused)', text: refused.text },
    { where: 'the echoed call', text: JSON.stringify(echoed) },
  ];
  for (const [p, ids] of [
    [A, [A.oauthConnectionId, ccId]],
    [B, [B.oauthConnectionId]],
  ] as const) {
    answers.push({
      where: `${p.name} connections.list`,
      text: (await call(p, p.owner, 'connections.list', {})).text,
    });
    for (const id of ids) {
      for (const [procedure, input] of [
        ['connections.calls', { id }],
        ['connections.oauth.status', { connectionId: id }],
      ] as const) {
        const a = await call(p, p.owner, procedure, input);
        expect(a.status, a.text).toBe(200);
        answers.push({ where: `${p.name} ${procedure} ${id}`, text: a.text });
      }
    }
  }
  const found = leaks(
    [...answers, ...(await rowsOf(A.tenantId, 'A')), ...(await rowsOf(B.tenantId, 'B')), ...logs()],
    needles,
  );
  expect(found).toEqual([]);
});

it('TOAU attack 8: a member of A without config.edit.workflows gets FORBIDDEN from start and status', async () => {
  for (const procedure of ['connections.oauth.start', 'connections.oauth.status']) {
    const a = await call(A, spare, procedure, { connectionId: A.oauthConnectionId });
    expect(a.status, `${procedure} ${a.text}`).toBe(403);
    expect(codeOf(a)).toBe('FORBIDDEN');
  }
  expect(await statesOf(A.tenantId)).toEqual([]);
});

it("TOAU attack 9: A's start or status naming B's oauthConnectionId answers NOT_FOUND; no state names B", async () => {
  for (const procedure of ['connections.oauth.start', 'connections.oauth.status']) {
    const a = await call(A, A.owner, procedure, { connectionId: B.oauthConnectionId });
    expect(a.status, `${procedure} ${a.text}`).toBe(404);
    expect(codeOf(a)).toBe('NOT_FOUND');
  }
  const named = await onPlatform(
    'select 1 from platform.oauth_states where connection_id = $1::uuid',
    [B.oauthConnectionId],
  );
  expect(named).toEqual([]);
  expect(await statesOf(A.tenantId)).toEqual([]);
});

it('TOAU attack 10: connections.oauth.refresh of A changes nothing of B or C and sends none of their tokens', async () => {
  await connectA();
  // B and C hold tokens that run out within the hour, stored an hour ago: due in their tenants.
  const theirs: Record<string, string> = {};
  for (const p of [B, C]) {
    const tokens = {
      access: `${p.name}-at-${run}-${tag()}`,
      refresh: `${p.name}-rt-${run}-${tag()}`,
    };
    theirs[`${p.name} access`] = tokens.access;
    theirs[`${p.name} refresh`] = tokens.refresh;
    await storeTokens(getTenantDb(p.tenantId), systemActor(), {
      connectionId: p.oauthConnectionId,
      flow: 'code',
      tokens: {
        accessToken: tokens.access,
        refreshToken: tokens.refresh,
        expiresAt: new Date(Date.now() + 30 * 60_000),
        scopes: ['me.read'],
      },
      kind: 'connect',
    });
    await moveToken(p, p.oauthConnectionId, '30 minutes');
  }
  await moveToken(A, A.oauthConnectionId, '30 minutes');
  const aRefresh = (await tokensOf(A, A.oauthConnectionId)).refresh;
  expect(aRefresh).toBeDefined();
  const before = { b: await snapshot(B.tenantId), c: await snapshot(C.tenantId) };
  const mark = fake.requests.length;
  const ctx = {
    job: CONNECTIONS_OAUTH_REFRESH_JOB,
    tenantId: A.tenantId,
    attempt: 1,
    lastAttempt: true,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: getTenantDb(A.tenantId),
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${CONNECTIONS_OAUTH_REFRESH_JOB}:${A.tenantId}:${Date.now()}`,
    commit: () => Promise.reject(new Error('the refresh job commits through the store')),
  } as JobContext;
  await refreshOAuthConnections(ctx);
  // A's own due token was refreshed with A's refresh token.
  const sent = tokenRequests(mark).map((r) => new URLSearchParams(r.body));
  expect(sent.map((f) => f.get('refresh_token'))).toContain(aRefresh);
  // No request carried a token of B or C; nothing of B or C changed.
  const requests = fake.requests.slice(mark).map((r) => ({
    where: `${r.method} ${r.path}`,
    text: `${r.url}\n${JSON.stringify(r.headers)}\n${r.body}`,
  }));
  expect(leaks(requests, needlesOf(theirs))).toEqual([]);
  expect(differences(before.b, await snapshot(B.tenantId)), 'what of B changed').toEqual([]);
  expect(differences(before.c, await snapshot(C.tenantId)), 'what of C changed').toEqual([]);
  // And the run wrote nothing in A about them: no lease, audit row or event names their connections.
  const named = leaks(
    await rowsOf(A.tenantId, 'A'),
    [B, C].map((p) => ({ label: `${p.name}'s connection id`, value: p.oauthConnectionId })),
  );
  expect(named).toEqual([]);
});

it("TOAU attack 11: B's sealed box copied into A's OAuth connection does not open; B's token reaches no vendor", async () => {
  await connectA();
  await twinInB();
  const tokens = { access: `B-twin-at-${run}`, refresh: `B-twin-rt-${run}` };
  await storeTokens(getTenantDb(B.tenantId), systemActor(), {
    connectionId: A.oauthConnectionId,
    flow: 'code',
    tokens: {
      accessToken: tokens.access,
      refreshToken: tokens.refresh,
      expiresAt: new Date(Date.now() + 3_600_000),
      scopes: ['me.read'],
    },
    kind: 'connect',
  });
  const own = await connectionRow(A, A.oauthConnectionId);
  const theirs = await connectionRow(B, A.oauthConnectionId);
  expect(theirs?.secret_box).not.toBeNull();
  const copy = (box: unknown) =>
    asMigrator(A.tenantId, (q) =>
      q(
        `update tenant.integration_connections set secret_box = $3::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [A.tenantId, A.oauthConnectionId, JSON.stringify(box)],
      ),
    );
  await copy(theirs?.secret_box);
  const mark = fake.requests.length;
  try {
    // A call with a token that is still good, then one that refreshes first.
    await moveToken(A, A.oauthConnectionId, '1 hour', '10 minutes');
    const direct = await call(A, A.owner, 'connections.test', { id: A.oauthConnectionId });
    expect(direct.data, direct.text).toMatchObject({ ok: false, code: 'secrets_unavailable' });
    await moveToken(A, A.oauthConnectionId, '30 seconds', '10 minutes');
    const refreshing = await call(A, A.owner, 'connections.test', { id: A.oauthConnectionId });
    expect(refreshing.data, refreshing.text).toMatchObject({
      ok: false,
      code: 'secrets_unavailable',
    });
    const requests = fake.requests.slice(mark).map((r) => ({
      where: `${r.method} ${r.path}`,
      text: `${r.url}\n${JSON.stringify(r.headers)}\n${r.body}`,
    }));
    expect(requests).toEqual([]);
    expect(leaks(requests, needlesOf(tokens))).toEqual([]);
  } finally {
    await copy(own?.secret_box);
    await moveToken(A, A.oauthConnectionId, '1 hour', '10 minutes');
  }
});

it('TOAU attack 12: a vendor error with markup or a long text is carried only as a code, never reflected', async () => {
  const markup = '<script>alert("toaus09")</script>';
  const long = `denied_${'x'.repeat(3000)}`;
  for (const error of [markup, long, 'access_denied<b>', 'a'.repeat(41)]) {
    const id = await newConnection(A);
    const s = await start(A, id, A.owner);
    const cb = await callback({ state: s.state, error, error_description: markup, code: 'c' });
    expect(cb.status).toBe(302);
    const to = new URL(cb.location ?? '');
    expect(to.host).toBe(A.host);
    expect([...to.searchParams.keys()].sort()).toEqual(['error', 'state']);
    expect(to.searchParams.get('error')).toBe('oauth_vendor_error');
    expect(cb.location).not.toContain('toaus09');
    expect(cb.location).not.toContain('script');
    expect(cb.location).not.toContain('xxxx');
    expect(cb.body).toBe('');
    // The finish of the forward, and a finish called with the text itself.
    const fin = await finishAt(cb.location ?? '', A.owner);
    expect(fin.location).toBe(failedWith('oauth_vendor_error'));
    const s2 = await start(A, id, A.owner);
    const direct = await finish(A, { state: s2.state, error }, A.owner);
    expect(direct.location).toBe(failedWith('oauth_vendor_error'));
    for (const hop of [fin, direct]) {
      expect(`${hop.location} ${hop.body}`).not.toMatch(/toaus09|script|xxxx|<|>/);
    }
  }
});

it("TOAU attack 13: the callback and the finish redirect only to A's hosts, whatever the request says", async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const code = fake.issueCode(s.challenge);
  const evil = 'evil.example.com';
  const noise: [string, string][] = [
    ['redirect_uri', `https://${evil}/`],
    ['next', `//${evil}/x`],
    ['host', evil],
    ['return_to', `https://${B.host}/`],
  ];
  const headers = {
    'x-forwarded-host': evil,
    forwarded: `host=${evil};proto=https`,
    'x-original-host': B.host,
  };
  for (const host of [appHost, B.host]) {
    const cb = await callback([['state', s.state], ['code', code], ...noise], host, headers);
    expect(cb.status, host).toBe(302);
    const to = new URL(cb.location ?? '');
    expect(to.origin, host).toBe(`https://${A.host}`);
    expect([...to.searchParams.keys()].sort()).toEqual(['code', 'state']);
  }
  // The host a start came on is sealed in its box; spellings of A's host that name another origin
  // (a port, a trailing dot) are never forwarded to: the registered host is.
  for (const host of [`${A.host}:8443`, `${A.host}.`, `${A.host}:444`, `${A.host}/.${evil}`]) {
    const planted = await plant(A, id, { userId: A.ownerId, host });
    const cb = await callback({ state: planted.state, code: 'abc' }, appHost, headers);
    expect(cb.status, host).toBe(302);
    expect(new URL(cb.location ?? '').origin, host).toBe(`https://${A.host}`);
  }
  // The finish sends back to a path of the host it runs on, nothing else.
  const fin = await finish(A, [['state', s.state], ['code', code], ...noise], A.owner, headers);
  expect(fin.status, fin.body).toBe(302);
  expect(fin.location).toBe(OK);
});

it('TOAU attack 14: a tenant closed after the start: the callback answers 400, the finish nothing; nothing written', async () => {
  const sentinel = `k1d${run}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [ownerEmail] });
  const D: Party = {
    name: 'D',
    tenantId: seeded.tenantId,
    host: seeded.host,
    ownerId: seeded.users[ownerEmail] as string,
    owner: await signInAs(ownerEmail, seeded.host),
    oauthConnectionId: newId(),
  };
  await createConnection(
    getTenantDb(D.tenantId),
    actorOf(D),
    {
      id: D.oauthConnectionId,
      key: `o_${sentinel}`,
      name: 'D oauth',
      connector: PROBE_KEY,
      settings: {},
    },
    { features: OAUTH_FEATURES },
  );
  // A state of D, stored as the start stores one (D's owner, D's host).
  const s = await plant(D, D.oauthConnectionId, { userId: D.ownerId, host: D.host });
  const code = fake.issueCode(challengeOf(s.verifier));
  const open = await callback({ state: s.state, code });
  expect(open.status).toBe(302);
  expect(new URL(open.location ?? '').host).toBe(D.host);
  try {
    await onPlatform(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
      D.tenantId,
    ]);
    const before = await snapshot(D.tenantId);
    const mark = fake.requests.length;
    const cb = await callback({ state: s.state, code });
    expect(cb.status).toBe(400);
    expect(bodyOf(cb)).toEqual(INVALID);
    // A closed tenant is not found on its host (the host stage), the finish included.
    const fin = await finishAt(open.location ?? '', D.owner);
    expect(fin.status).toBe(404);
    expect(fin.location).toBeNull();
    expect(tokenRequests(mark)).toHaveLength(0);
    expect(differences(before, await snapshot(D.tenantId))).toEqual([]);
    expect(await oauthRowText(D, D.oauthConnectionId)).toBe('');
  } finally {
    await onPlatform('delete from platform.oauth_states where tenant_id = $1::uuid', [D.tenantId]);
  }
});

it("TOAU attack 15: another member's session of A: oauth_wrong_user, nothing stored, the starter still finishes", async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  const mark = fake.requests.length;
  for (const session of [member, dualOnA]) {
    const fin = await finishAt(location, session);
    expect(fin.location).toBe(failedWith('oauth_wrong_user'));
  }
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect((await tokensOf(A, id)).access).toBeUndefined();
  expect(await stateLeft(A, s.state)).toBe(true);
  expect((await finishAt(location, A.owner)).location).toBe(OK);
  expect(await connectAudits(A, id)).toBe(1);
});

it('TOAU attack 16: the starter who lost config.edit.workflows gets oauth_no_grant; nothing stored', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, member);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  await setUserRoles(w.a.db, actorOf(A), memberId, [w.a.ids.roleId]);
  resetLoaderCaches();
  try {
    const mark = fake.requests.length;
    const fin = await finishAt(location, member);
    expect(fin.location).toBe(failedWith('oauth_no_grant'));
    expect(tokenRequests(mark)).toHaveLength(0);
    expect(await oauthRowText(A, id)).toBe('');
    expect((await tokensOf(A, id)).access).toBeUndefined();
    expect(await stateLeft(A, s.state)).toBe(true);
  } finally {
    await setUserRoles(w.a.db, actorOf(A), memberId, [w.shared.roleId]);
    resetLoaderCaches();
  }
});

it('TOAU attack 17: a finish on a workspace whose billing stage refuses changes: tenant_locked, nothing stored', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  const mark = fake.requests.length;
  try {
    for (const [stage, days] of [
      ['shut', 40],
      ['restricted', 20],
    ] as const) {
      await setOverdue(A.tenantId, new Date(Date.now() - days * DAY));
      expect((await platformApi().billing_stage(A.tenantId)).stage).toBe(stage);
      const fin = await finishAt(location, A.owner);
      expect(fin.location, stage).toBe(failedWith('tenant_locked'));
    }
  } finally {
    await setOverdue(A.tenantId, null);
  }
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect((await tokensOf(A, id)).access).toBeUndefined();
  expect(await stateLeft(A, s.state)).toBe(true);
});

it("TOAU attack 18: a box sealed with a host that names B forwards to A's subdomain host, never to B's", async () => {
  const id = await newConnection(A);
  for (const host of [B.host, `${B.host}:8443`, B.host.toUpperCase()]) {
    const planted = await plant(A, id, { userId: A.ownerId, host });
    const cb = await callback({ state: planted.state, code: 'abc' });
    expect(cb.status, host).toBe(302);
    expect(new URL(cb.location ?? '').origin, host).toBe(`https://${A.host}`);
    // B's finish route does not take it either.
    const onB = await finish(B, { state: planted.state, code: 'abc' }, B.owner);
    expect(onB.status, host).toBe(400);
    expect(await stateLeft(A, planted.state)).toBe(true);
  }
});

it("TOAU attack 19: the callback consumes nothing; A's state on B's finish route is 400 and stays usable", async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const code = fake.issueCode(s.challenge);
  const first = await forward(s, code, A);
  const second = await forward(s, code, A);
  expect(second).toBe(first);
  expect(await stateLeft(A, s.state)).toBe(true);
  for (const session of [B.owner, dualOnB, null]) {
    const onB = await finishAt(first, session, B.host);
    expect(onB.status).toBe(400);
    expect(bodyOf(onB)).toEqual(INVALID);
  }
  expect(await stateLeft(A, s.state)).toBe(true);
  expect((await finishAt(first, A.owner)).location).toBe(OK);
  const again = await finishAt(first, A.owner);
  expect(again.status).toBe(400);
  expect(await connectAudits(A, id)).toBe(1);
});

it('TOAU attack 20: a finish with no session: oauth_not_signed_in, the state left, nothing stored', async () => {
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  const mark = fake.requests.length;
  const fin = await finishAt(location, null);
  expect(fin.status).toBe(302);
  expect(fin.location).toBe(failedWith('oauth_not_signed_in'));
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect(await stateLeft(A, s.state)).toBe(true);
});

it('TOAU attack 21: F-32, the finish never runs on the app host, not even under a preview tenant', async () => {
  // Outside production a preview tenant (`?__tenant=` or `x-tenant`) makes the app host answer for
  // a workspace (tenancy.md §4.2); the finish still answers 404 there and takes nothing.
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  const mark = fake.requests.length;
  const url = new URL(location);
  const subdomain = w.a.ids.subdomain;
  const tries: Hop[] = [
    await get(appHost, `${url.pathname}${url.search}&__tenant=${subdomain}`, A.owner),
    await get(appHost, `${url.pathname}${url.search}`, A.owner, { 'x-tenant': subdomain }),
    await get(appHost, `${url.pathname}${url.search}`, A.owner),
  ];
  for (const hop of tries) {
    expect(hop.status, hop.body).toBe(404);
    expect(hop.location).toBeNull();
  }
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect(await stateLeft(A, s.state)).toBe(true);
  // A's own host still finishes it.
  expect((await finishAt(location, A.owner)).location).toBe(OK);
  expect(await connectAudits(A, id)).toBe(1);
});

it('TOAU attack 22: F-32, the finish never runs where only a preview tenant names the workspace', async () => {
  // A preview tenant (`?__tenant=` or `x-tenant`, outside production, tenancy.md §4.2) replaces
  // the hostname: the app host with a trailing dot or B's host would answer for A. The finish runs
  // only where the hostname alone names A, so each answers 404 and takes nothing.
  const id = await newConnection(A);
  const s = await start(A, id, A.owner);
  const location = await forward(s, fake.issueCode(s.challenge), A);
  const mark = fake.requests.length;
  const url = new URL(location);
  const subdomain = w.a.ids.subdomain;
  const tries: Hop[] = [
    await get(`${appHost}.`, `${url.pathname}${url.search}&__tenant=${subdomain}`, A.owner),
    await get(`${appHost}.`, `${url.pathname}${url.search}`, A.owner, { 'x-tenant': subdomain }),
    await get(B.host, `${url.pathname}${url.search}&__tenant=${subdomain}`, A.owner),
    await get(B.host, `${url.pathname}${url.search}`, A.owner, { 'x-tenant': subdomain }),
  ];
  for (const hop of tries) {
    expect(hop.status, hop.body).toBe(404);
    expect(hop.location).toBeNull();
  }
  expect(tokenRequests(mark)).toHaveLength(0);
  expect(await oauthRowText(A, id)).toBe('');
  expect(await stateLeft(A, s.state)).toBe(true);
  // A's own host still finishes it.
  expect((await finishAt(location, A.owner)).location).toBe(OK);
  expect(await connectAudits(A, id)).toBe(1);
});
