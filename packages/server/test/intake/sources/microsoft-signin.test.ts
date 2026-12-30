// One sign-in of the real definition of `microsoft_contacts` from start to finish: the start on the
// tenant's host, the callback on the app host and the finish back on the tenant's host, through the
// whole client API and the real gate, with the token address of the definition itself answered by a
// made-up Microsoft; then one `import_account` with the token that was stored. The framework's own
// tests (../../connectors/oauth.test.ts, ../../isolation/oauth.test.ts) do this with a probe
// connector that proves its client in a header. Here: the client secret in the form body, the choice
// of account in the address, two hosts. Then the refusals of a state, none of which asks the token
// address, and that no secret of a flow comes out anywhere. Nothing here calls Microsoft.
import { format } from 'node:util';
import { resetLoaderCaches } from '@erp/config/server';
import { type Actor, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { addOrganizationMember } from '../../../src/auth/index.ts';
import {
  boxOwner,
  callConnector,
  challengeOf,
  createConnection,
  OAUTH_CALLBACK_PATH,
  oauthRedirectUri,
  oauthStateOwner,
  openSecrets,
  readConnection,
  type SecretBox,
  stateHash,
} from '../../../src/connectors/index.ts';
import { microsoftContacts } from '../../../src/connectors/types/microsoft.ts';
import { platformAppHost } from '../../../src/domain.ts';
import { signInAs, type TestSession, testApp } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { type FakeVendor, startFakeVendor } from '../../connectors/oauth-fake.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../../procedures/support.ts';
import { microsoftFake, microsoftWorld } from './fakes/microsoft.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const LOGIN = 'login.microsoftonline.com';
const GRAPH = 'graph.microsoft.com';
const TOKEN_PATH = '/common/oauth2/v2.0/token';
const FEATURES = ['connectors.core', 'connectors.oauth', 'intake.microsoft_contacts'];
const OK = '/settings/connections?oauth=ok';
const failedWith = (code: string) => `/settings/connections?oauth=failed&code=${code}`;
const INVALID = { code: 'oauth_state_invalid' };

const app = testApp();
const tag = () => newId().replaceAll('-', '').slice(-10);
let fake: FakeVendor;
let mine: Workspace;
let other: Workspace;
/** Who starts: an administrator of `mine`, and of `other` too. */
let starter: TestSession;
let starterOnOther: TestSession;
let actor: Actor;
const logs: string[] = [];

// ---------- the database, as the migrator ----------

type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
const inTenant = <T>(tenantId: string, fn: (q: Query) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn((sql, params) => c.query(sql, params));
    await c.query('commit');
    return out;
  });

/** Every row of every table of a tenant, as text: audit, outbox, call records and all the others. */
const rowsOf = ({ tenantId }: Workspace): Promise<Record<string, string[]>> =>
  inTenant(tenantId, async (q) => {
    const tables = await q(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    );
    const out: Record<string, string[]> = {};
    for (const { name } of tables) {
      const rows = await q(
        `select x::text as t from tenant."${String(name)}" x where x.tenant_id = $1::uuid order by 1`,
        [tenantId],
      );
      if (rows.length > 0) out[String(name)] = rows.map((row) => String(row.t));
    }
    return out;
  });

interface StateRow {
  state_hash: string;
  code_verifier_box: SecretBox;
}
const stateRow = async (state: string): Promise<StateRow | undefined> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<StateRow & Record<string, unknown>>(
      'select state_hash, code_verifier_box from platform.oauth_states where state_hash = $1',
      [stateHash(state)],
    ),
  );
  return rows[0];
};
const ageOf = (state: string, minutes: number) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.oauth_states set created_at = now() - make_interval(mins => $2)
        where state_hash = $1`,
      [stateHash(state), minutes],
    ),
  );

// ---------- the flow ----------

async function connectionIn(w: Workspace, id = newId()): Promise<string> {
  await createConnection(
    w.db,
    actor,
    { id, key: `o_${tag()}`, name: 'Outlook', connector: 'microsoft_contacts', settings: {} },
    { features: FEATURES },
  );
  return id;
}

interface Started {
  state: string;
  challenge: string;
  verifier: string;
  url: URL;
}
/** `connections.oauth.start` on the tenant's host, as the person who will finish. */
async function start(connectionId: string): Promise<Started> {
  const res = await app.as(starter, mine.host).call('connections.oauth.start', { connectionId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const url = new URL((res.data as { url: string }).url);
  const state = url.searchParams.get('state') ?? '';
  const row = await stateRow(state);
  if (row === undefined) throw new Error('the start stored no state');
  const box = openSecrets(mine.tenantId, oauthStateOwner(row.state_hash), row.code_verifier_box);
  const { verifier = '' } = box;
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,}$/);
  return { state, verifier, url, challenge: url.searchParams.get('code_challenge') ?? '' };
}

interface Hop {
  status: number;
  location: string | null;
  headers: [string, string][];
  body: string;
}
async function get(session: TestSession | null, host: string, path: string): Promise<Hop> {
  const res = await app.as(session, host).get(path);
  const { status, headers } = res;
  return {
    status,
    location: headers.get('location'),
    headers: [...headers],
    body: await res.text(),
  };
}
/** Microsoft sends the browser to the app host. */
const callback = (state: string, code: string): Promise<Hop> =>
  get(
    null,
    platformAppHost(),
    `${OAUTH_CALLBACK_PATH}?${new URLSearchParams({ code, state, session_state: 'x' })}`,
  );
async function forwarded(state: string, code: string): Promise<URL> {
  const hop = await callback(state, code);
  expect(hop.status, hop.body).toBe(302);
  const to = new URL(hop.location ?? '');
  expect(to.host).toBe(mine.host);
  return to;
}
/** The finish; whatever it answers, no secret that this side knows stands in it. */
async function finish(to: URL, session = starter, host = mine.host): Promise<Hop> {
  const hop = await get(session, host, `${to.pathname}${to.search}`);
  const secrets = Object.entries({
    'client secret': [fake.clientSecret],
    state: to.searchParams.getAll('state'),
    code: to.searchParams.getAll('code'),
    'access token': [...fake.live.access],
    'refresh token': [...fake.live.refresh],
  }).flatMap(([name, values]) => values.map((value, i) => [`${name} ${i + 1}`, value]));
  expect(leaks({ finish: JSON.stringify(hop) }, Object.fromEntries(secrets))).toEqual([]);
  return hop;
}

const tokenRequests = (): RecordedRequest[] => fake.requests.filter((r) => r.method === 'POST');
const isInvalid = (hop: Hop) => {
  expect(hop.status, hop.location ?? '').toBe(400);
  expect(JSON.parse(hop.body)).toEqual(INVALID);
};
const connected = async (w: Workspace, id: string): Promise<boolean> => {
  const row = await readConnection(w.db, id);
  const [oauth] = await inTenant(w.tenantId, (q) =>
    q('select 1 from tenant.integration_oauth where tenant_id = $1 and connection_id = $2', [
      w.tenantId,
      id,
    ]),
  );
  return row?.secretBox != null || oauth !== undefined;
};

/** Where a secret of the flow is found, in any of its forms. */
function leaks(texts: Record<string, string>, secrets: Record<string, string>): string[] {
  const needles = Object.entries(secrets).flatMap(([name, value]) => {
    expect(value.length, name).toBeGreaterThan(20);
    return formsOf(name, value);
  });
  return Object.entries(texts).flatMap(([where, text]) =>
    foundIn(text, needles).map((what) => `${what} in ${where}`),
  );
}
/** All a flow leaves behind: the rows of both tenants and the lines of the log. */
async function leftBehind(): Promise<Record<string, string>> {
  const out: Record<string, string> = { log: logs.join('') };
  for (const [name, w] of Object.entries({ mine, other })) {
    for (const [table, rows] of Object.entries(await rowsOf(w))) {
      out[`${name}: ${table}`] = rows.join('\n');
    }
  }
  return out;
}

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logs.push(format(...args));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      logs.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return write(chunk, ...rest);
    }) as never);
  }
  const mailbox = microsoftWorld();
  fake = await startFakeVendor({
    host: LOGIN,
    hosts: [GRAPH],
    clientAuth: 'body',
    redirectUri: oauthRedirectUri() ?? '',
    tokenUrl: `https://${LOGIN}${TOKEN_PATH}`,
    other: (req) =>
      req.headers.host === GRAPH ? mailbox.answer(req, fake.live.access) : { status: 404 },
  });
  fake.stubClientEnv(microsoftContacts);
  setEgressForTests(fake.gate);

  mine = await crmWorkspace();
  other = await crmWorkspace();
  const { admin } = mine.members;
  actor = { userId: admin.userId, staffId: null, requestId: `req-${tag()}` };
  // The state of another tenant is tried by a person who may finish in both.
  await addOrganizationMember(other.tenantId, admin.userId);
  await setUserRoles(other.db, actor, admin.userId, [ROLE_IDS.admin]);
  // And that of another person by one who may do everything the starter may.
  await setUserRoles(mine.db, actor, mine.mover.userId, [ROLE_IDS.admin]);
  resetLoaderCaches();
  for (const w of [mine, other]) {
    await overrideFeatures(w.tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])));
  }
  starter = admin.session;
  starterOnOther = await signInAs(admin.email, other.host);
}, 120_000);

beforeEach(() => {
  fake.reset();
  // Microsoft names the scopes it gave, and leaves `offline_access` out (from memory).
  fake.mode.scope = 'Contacts.Read User.Read';
  logs.length = 0;
});

afterEach(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.oauth_states where tenant_id = any($1::uuid[])', [
      [mine.tenantId, other.tenantId],
    ]),
  );
});

afterAll(async () => {
  setEgressForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fake?.close();
});

describe('a sign-in from start to finish', () => {
  it('stores the tokens in its own connection, and import_account goes out with them', async () => {
    const [id, second] = [await connectionIn(mine), await connectionIn(mine)];
    const s = await start(id);
    expect(`${s.url.origin}${s.url.pathname}`).toBe(microsoftContacts.oauth?.authorizeUrl);
    expect(Object.fromEntries(s.url.searchParams)).toEqual({
      response_type: 'code',
      client_id: fake.clientId,
      redirect_uri: `https://${platformAppHost()}${OAUTH_CALLBACK_PATH}`,
      scope: 'Contacts.Read User.Read offline_access',
      state: s.state,
      code_challenge: challengeOf(s.verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    const code = fake.issueCode(s.challenge);
    const to = await forwarded(s.state, code);
    expect(fake.requests).toEqual([]);
    const end = await finish(to);
    expect(end, end.body).toMatchObject({ status: 302, location: OK, body: '' });
    expect(end.headers).toContainEqual(['location', OK]);

    // One token request, to the definition's own address, with the client's proof in the form only.
    expect(fake.requests).toHaveLength(1);
    const [asked] = tokenRequests();
    expect(`https://${asked?.headers.host}${asked?.url}`).toBe(microsoftContacts.oauth?.tokenUrl);
    expect(asked?.headers).not.toHaveProperty('authorization');
    expect(Object.fromEntries(new URLSearchParams(asked?.body))).toEqual({
      grant_type: 'authorization_code',
      code,
      redirect_uri: oauthRedirectUri(),
      code_verifier: s.verifier,
      client_id: fake.clientId,
      client_secret: fake.clientSecret,
    });

    // Both tokens are in the box of this connection, and nothing is in the one beside it.
    const [access = '', refresh = ''] = [...fake.live.access, ...fake.live.refresh];
    const row = await readConnection(mine.db, id);
    if (row?.secretBox == null) throw new Error('no tokens were stored');
    expect(openSecrets(mine.tenantId, boxOwner(row), row.secretBox)).toEqual({
      oauthAccessToken: access,
      oauthRefreshToken: refresh,
    });
    expect(await connected(mine, second)).toBe(false);
    const status = await app
      .as(starter, mine.host)
      .call('connections.oauth.status', { connectionId: id });
    expect(status.data).toMatchObject({ connected: true, scopes: ['Contacts.Read', 'User.Read'] });

    const runtime = await platformApi().tenant_runtime(mine.tenantId);
    const account = await callConnector(mine.db, actor, {
      connectionId: id,
      operation: 'import_account',
      input: {},
      source: 'import',
      features: runtime?.features ?? [],
    });
    expect(account).toMatchObject({ ok: true, output: { id: microsoftFake.account.id } });
    expect(fake.requests).toHaveLength(2);
    const read = fake.requests[1];
    expect([read?.method, read?.headers.host, read?.path]).toEqual(['GET', GRAPH, '/v1.0/me']);
    expect(read?.headers.authorization).toBe(`Bearer ${access}`);

    // No secret came out. The state and the code are in the browser's addresses by design.
    console.error('signin-log-canary');
    const left = await leftBehind();
    const hidden = {
      'client secret': fake.clientSecret,
      verifier: s.verifier,
      'access token': access,
      'refresh token': refresh,
    };
    const answers = {
      start: s.url.href,
      callback: to.href,
    };
    expect(leaks(answers, hidden)).toEqual([]);
    const shown = {
      ...left,
      finish: JSON.stringify(end),
      status: JSON.stringify(status),
      import_account: JSON.stringify(account),
    };
    expect(leaks(shown, { ...hidden, code, state: s.state })).toEqual([]);
    // The search looked at what there is to look at, and finds what is there.
    expect(left.log).toContain('signin-log-canary');
    expect(left['mine: audit_log']).toMatch(/connection\.oauth\.connect/);
    expect(left['mine: outbox']).toMatch(/connection\.oauth\.started/);
    expect(left['mine: connector_calls']).toContain('/v1.0/me');
    expect(leaks({ callback: to.href }, { code })).not.toEqual([]);
  });

  it('a refusal of the token address ends in a code, without its text and with nothing stored', async () => {
    const id = await connectionIn(mine);
    const s = await start(id);
    const code = fake.issueCode(s.challenge);
    const description = `AADSTS7000215: wrong secret ${fake.clientSecret} ${code} ${s.verifier}`;
    fake.mode.error = { status: 401, error: 'invalid_client', description };
    const end = await finish(await forwarded(s.state, code));
    expect(end.location).toBe(failedWith('oauth_invalid_client'));
    expect(tokenRequests()).toHaveLength(1);
    expect(await connected(mine, id)).toBe(false);
    const shown = { ...(await leftBehind()), finish: JSON.stringify(end) };
    const secrets = { 'client secret': fake.clientSecret, code, verifier: s.verifier };
    expect(leaks(shown, secrets)).toEqual([]);
    expect(Object.values(shown).join('\n')).not.toContain('AADSTS');
  });
});

describe('a state that is refused, and the token address is not asked', () => {
  it('used twice', async () => {
    const id = await connectionIn(mine);
    const s = await start(id);
    const to = await forwarded(s.state, fake.issueCode(s.challenge));
    expect((await finish(to)).location).toBe(OK);
    expect(tokenRequests()).toHaveLength(1);
    const before = await rowsOf(mine);
    isInvalid(await finish(to));
    // Not with a code that was never used either.
    const code = fake.issueCode(s.challenge);
    isInvalid(await callback(s.state, code));
    to.searchParams.set('code', code);
    isInvalid(await finish(to));
    expect(fake.requests).toHaveLength(1);
    expect(await rowsOf(mine)).toEqual(before);
  });

  it('of another tenant, whose administrator the starter is too', async () => {
    // The other tenant has a connection with the very same id.
    const id = await connectionIn(mine);
    await connectionIn(other, id);
    const s = await start(id);
    const to = await forwarded(s.state, fake.issueCode(s.challenge));
    const before = await rowsOf(other);
    isInvalid(await finish(to, starterOnOther, other.host));
    expect(fake.requests).toEqual([]);
    expect(await rowsOf(other)).toEqual(before);
    expect(await connected(mine, id)).toBe(false);
    // It is not used up, and good where it belongs.
    expect((await finish(to)).location).toBe(OK);
    expect(await connected(mine, id)).toBe(true);
    expect(await connected(other, id)).toBe(false);
  });

  it('of another person of the same tenant, with the same rights', async () => {
    const id = await connectionIn(mine);
    const s = await start(id);
    const to = await forwarded(s.state, fake.issueCode(s.challenge));
    const before = await rowsOf(mine);
    const end = await finish(to, mine.mover.session);
    expect(end.location).toBe(failedWith('oauth_wrong_user'));
    expect(fake.requests).toEqual([]);
    expect(await rowsOf(mine)).toEqual(before);
    expect((await finish(to)).location).toBe(OK);
  });

  it('older than 10 minutes, on both hops', async () => {
    const id = await connectionIn(mine);
    const s = await start(id);
    const code = fake.issueCode(s.challenge);
    const to = await forwarded(s.state, code);
    await ageOf(s.state, 11);
    const before = await rowsOf(mine);
    isInvalid(await callback(s.state, code));
    isInvalid(await finish(to));
    expect(fake.requests).toEqual([]);
    expect(await rowsOf(mine)).toEqual(before);
    // Its age alone was the reason.
    await ageOf(s.state, 9);
    expect((await finish(to)).location).toBe(OK);
  });
});
