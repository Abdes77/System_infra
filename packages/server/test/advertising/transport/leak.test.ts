// Q41.421, "Nothing leaks" (step TADHS16), written by someone who did not write the transport: every
// credential of the door is planted as a marked value and driven through every way a call can end, at
// every door and platform, against platforms that write each value back in all the ways they know.
// Then each value, in every form of `../../connectors/needles.ts`, is searched in every sink: the
// answers, the errors with stack and cause, the console, stdout and stderr, what the error reporter
// would send, the files of the gate's stand-in, and every table of every schema of the database, the
// queue, the outbox and the audit logs among them. Each sink is shown to be live by a value that must
// be found in it.
//
// The credentials: a tenant's access and refresh token, the token of a Page, the secret and the id of
// our app, Meta's proof, Microsoft's developer token, our manager's credential and access token, the
// tokens before and after a refresh, a sign-in's code and verifier. A value counts as leaked where
// nobody has to have it: a platform and its token endpoint got it, and are ours here.
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format, inspect } from 'node:util';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, unsafeDbEnv, withConn } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode, type EgressRequest } from '@erp/egress';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import {
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../../../server-admin/src/testing.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  type SendAnswer,
  sendDiscovery,
  sendManager,
  sendWire,
  sendWireAsPage,
} from '../../../src/advertising/transport/index.ts';
import {
  managerFailureCursor,
  managerMemory,
} from '../../../src/advertising/transport/managers.ts';
import { adsManagersJob } from '../../../src/advertising/transport/managers-job.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  createConnection,
  OAUTH_CALLBACK_PATH,
  OAUTH_FINISH_PATH,
  oauthStateOwner,
  openSecrets,
  type SecretBox,
  stateHash,
} from '../../../src/connectors/index.ts';
import { platformAppHost } from '../../../src/domain.ts';
import { envelopeOf } from '../../../src/middleware/report.ts';
import { testApp } from '../../../src/testing.ts';
import { formsOf, foundIn, type Needle, rootsOf } from '../../connectors/needles.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../../procedures/support.ts';
import { SAMPLES } from './requests.ts';
import {
  type AdsTenant,
  ALL_ON,
  adsTenant,
  discoveryFor,
  inputFor,
  MANAGERS,
  MARKED,
  managedRow,
  mark,
  markPlain,
  PLATFORMS,
  type Platforms,
  putManager,
  putTokens,
  READS,
  REFRESHABLE,
  reply,
  rowOf,
  signIn,
  startPlatforms,
  stubAds,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const MINUTE = 60_000;
const DSN = 'https://tadhs16public@sentry.example.test/4242';
/** Written to every sink that is no answer: found there, the search reads what it should. */
const CANARY = `tadhs16-canary-${newId().replaceAll('-', '').slice(-12)}`;

// ---- what is searched for, and where ----

const needles: Needle[] = [];
/** The random middle of every value. */
const cores = new Set<string>();
const coreOf = (value: string): string => /[0-9a-f]{30}/.exec(value)?.[0] ?? value;
/** Remembers a credential; answers it. */
function secret(name: string, value: string): string {
  // The middle alone too: it stands in every way of escaping the signs around it.
  needles.push(...formsOf(name, value), { label: `${name} (middle)`, value: coreOf(value) });
  cores.add(coreOf(value));
  return value;
}
interface Sink {
  where: string;
  text: string;
}
const answers: Sink[] = [];
const errors: Sink[] = [];
const reports: Sink[] = [];
const lines: Sink[] = [];
const files: Sink[] = [];
/**
 * What stands in every form of every value: the part all marked values share, and the values that are
 * not ours to mark (a proof, a verifier). A text without any of these needs no further look.
 */
const rootsNow = (): string[] =>
  [MARKED, ...[...cores].filter((core) => !core.includes(MARKED))].flatMap(rootsOf);
function leaksIn(sinks: readonly Sink[]): string[] {
  const roots = rootsNow();
  const suspects = sinks.filter(({ text }) => {
    const lower = text.toLowerCase();
    return roots.some((root) => lower.includes(root));
  });
  return [
    ...new Set(
      suspects.flatMap(({ where, text }) => foundIn(text, needles).map((l) => `${where}: ${l}`)),
    ),
  ];
}

/** Every form of an error: its text, its stack, its fields with the cause, and what a report holds. */
function keepError(where: string, error: unknown): void {
  const text = `${String(error)}\n${(error as Error).stack ?? ''}\n${format('%o', error)}`;
  errors.push({ where, text: `${text}\n${inspect(error, { depth: 9, showHidden: true })}` });
  reports.push({ where, text: envelopeOf(error, 'req-tadhs16', DSN) });
}

/** What came of a call: `answered 200`, `paced`, `lost`, or the text of what it threw. */
async function drive(where: string, call: () => Promise<SendAnswer>): Promise<string> {
  // A tenant's share is one request a second at most platforms, over all scopes.
  setPaceScopeForTests(`${newId()}:`);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.ads_pace_tenants where tenant_id = $1::uuid', [tenant.tenantId]),
  );
  let answer: SendAnswer;
  try {
    answer = await call();
  } catch (error) {
    keepError(where, error);
    return (error as Error).message;
  }
  const body = answer.kind === 'answered' ? Buffer.from(answer.response.body) : Buffer.alloc(0);
  // Read as text and byte by byte: a form in one of them only is a leak as well.
  for (const encoding of ['utf8', 'latin1'] as const)
    answers.push({ where, text: `${inspect(answer, { depth: 9 })}\n${body.toString(encoding)}` });
  if (answer.kind === 'answered') return `answered ${answer.response.status}`;
  return answer.kind === 'lost' ? `lost ${answer.code}` : answer.reason;
}

// ---- the platforms ----

/** The ways a server writes a value it was sent: plain, encoded, and inside a longer text. */
const written = (value: string): string[] => {
  const escaped = JSON.stringify(value).replace(
    /[<>&'+]|[^\x20-\x7e]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
  );
  return [
    value,
    encodeURIComponent(value),
    encodeURI(value),
    JSON.stringify(value),
    JSON.stringify(value).replaceAll('/', '\\/'),
    // As Gson (Google) and System.Text.Json (.NET) write it.
    JSON.stringify(value).replace(/[<>&=']/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`),
    escaped.replaceAll('\\"', '\\u0022'),
    Buffer.from(value).toString('base64'),
    Buffer.from(value).toString('base64url'),
    ...['Bearer ', 'id:', ''].map((before) =>
      Buffer.from(`${before}${value}; charset`).toString('base64'),
    ),
  ];
};
/** An answer that holds all of `values`, in its body and its headers. */
const echo = (status: number, values: readonly string[], headers = {}): TestReply =>
  reply(status, values.flatMap(written).join(' | '), {
    'x-echo': values.map(encodeURIComponent).join(' '),
    'x-echo-basic': Buffer.from(values.join(':')).toString('base64'),
    'www-authenticate': `Bearer error="${values.map((v) => Buffer.from(v).toString('base64')).join(',')}"`,
    'set-cookie': `t=${encodeURIComponent(values[0] ?? '')}`,
    ...headers,
  });

let world: Platforms;
let tenant: AdsTenant;
let app: ReturnType<typeof stubAds>;
let ws: Workspace;
let owner: StaffTestSession;
let release: (() => Promise<void>) | undefined;
const pair = () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { d, ...open } = privateKey.export({ format: 'jwk' });
  const encoded = (jwk: object) => Buffer.from(JSON.stringify(jwk)).toString('base64url');
  return { publicKey: encoded(open), privateKey: encoded({ ...open, d }) };
};
const keys = pair();
const staff = staffApp({ reportError: (error) => keepError('the staff side reported', error) });

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push({ where: `console.${method}`, text: format(...args) });
    });
  for (const name of ['stdout', 'stderr'] as const) {
    const write = process[name].write.bind(process[name]) as (...args: unknown[]) => boolean;
    vi.spyOn(process[name], 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      lines.push({ where: name, text });
      return text.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  world = await startPlatforms();
  tenant = await adsTenant();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { ...ALL_ON });
  owner = await signInStaff('owner');
  release = await withManagerRows();
}, 180_000);

const clearManagers = () =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.ads_managers');
    await c.query('delete from platform.job_cursors where name = any($1::text[])', [
      PLATFORMS.map(managerFailureCursor),
    ]);
  });

beforeEach(async () => {
  world.reset();
  app = stubAds();
  for (const [name, value] of Object.entries(app)) secret(`our ${name}`, value);
  vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', keys.publicKey);
  vi.stubEnv('ADS_MANAGER_PRIVATE_KEY', keys.privateKey);
  setEgressForTests(world.gate());
  await clearManagers();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  try {
    setEgressForTests(null);
    setPaceScopeForTests(null);
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  } finally {
    await release?.();
  }
  await world?.close();
});

const proofOf = (token: string): string =>
  secret('proof', createHmac('sha256', app.appSecret).update(token).digest('hex'));

interface Held {
  access: string;
  refresh: string;
}
/**
 * Every value a platform can know of a call made with `held`. The id of our app counts where the
 * request names it (`READS` does): it stands in every sign-in address as well.
 */
const known = (
  platform: BuiltAdsPlatform,
  { access, refresh }: Held,
  door = `${platform}, connected`,
): string[] => [
  access,
  refresh,
  app.appSecret,
  ...(platform === 'meta' ? [proofOf(access)] : []),
  ...(platform === 'microsoft' ? [app.developerToken] : []),
  ...(/^tiktok, (?:connected|managed)$/.test(door) ? [app.clientId] : []),
];

interface Door {
  name: string;
  platform: BuiltAdsPlatform;
  /** A new credential, in store, that ends in `endsInMs` where it can end. */
  put(endsInMs?: number): Promise<Held>;
  send(gate?: Partial<Parameters<typeof sendWire>[0]>): Promise<SendAnswer>;
}
const managerCall = (platform: BuiltAdsPlatform) => {
  const sample = SAMPLES[platform].find(
    (s) => s.kind === 'manager' && s.operation === 'findAccounts',
  );
  if (sample === undefined) throw new Error(`no manager sample at ${platform}`);
  return {
    platform,
    tenantId: tenant.tenantId,
    hosts: ADS_PLATFORMS[platform].hosts,
    request: sample.request,
    accountOf: () => sample.accountOf as string | null,
  };
};
const managerHeld = async (platform: BuiltAdsPlatform, endsInMs?: number): Promise<Held> => {
  const held = await putManager(platform, endsInMs === undefined ? {} : { endsInMs });
  secret('manager access token', held.access);
  secret('manager credential', held.refresh);
  return held;
};
const doors: Door[] = PLATFORMS.flatMap((platform): Door[] => {
  let connectionId = '';
  const connect = async (endsInMs = 60 * MINUTE): Promise<Held> => {
    // TikTok's token has no end, and nothing refreshes it.
    const held = await signIn(tenant, platform, platform === 'tiktok' ? null : endsInMs);
    connectionId = held.connectionId;
    secret('access token', held.access);
    secret('refresh token', held.refresh);
    return held;
  };
  const manage = (endsInMs?: number) => managerHeld(platform, endsInMs);
  return [
    {
      name: `${platform}, connected`,
      platform,
      put: connect,
      send: (change) =>
        sendWire(
          inputFor(tenant, rowOf(platform, connectionId), { priority: 'safety', ...change }),
        ),
    },
    {
      name: `${platform}, discovery`,
      platform,
      put: connect,
      send: () => sendDiscovery(discoveryFor(tenant, platform, connectionId)),
    },
    {
      name: `${platform}, managed`,
      platform,
      put: manage,
      send: (change) =>
        sendWire(inputFor(tenant, managedRow(platform), { priority: 'safety', ...change })),
    },
    {
      name: `${platform}, our manager`,
      platform,
      put: manage,
      send: () => sendManager(managerCall(platform)),
    },
  ];
});

describe.each(doors)('$name', ({ name, platform, put, send }) => {
  it('an answer that writes every value back, for each status', async () => {
    const held = await put();
    const values = known(platform, held, name);
    for (const status of [200, 400, 403, 429, 500]) {
      world.onApi = () => echo(status, values);
      expect(await drive(`${name}, ${status}`, () => send())).toBe(`answered ${status}`);
      expect(answers.at(-1)?.text).toContain('[secret]');
      expect(answers.at(-1)?.text).not.toContain('set-cookie');
    }
    // The control: the platform did get the token, and the app secret and refresh token never.
    const got = JSON.stringify(world.api.map(({ url, headers, body }) => [url, headers, body]));
    expect(got).toContain(coreOf(held.access));
    for (const value of [held.refresh, app.appSecret])
      if (value !== held.access) expect(got).not.toContain(coreOf(value));
  });

  it('a 401, a refresh that is refused, and one that works', async () => {
    const held = await put();
    const values = known(platform, held, name);
    world.onApi = () => echo(401, values);
    const said = values.flatMap(written).join(' ');
    // TikTok gives no refresh token, and our manager's Meta token has no end.
    world.onToken = () => reply(400, { error: 'invalid_grant', error_description: said });
    const first = await drive(`${name}, refused refresh`, () => send());
    expect(['sign_in_again', 'answered 401']).toContain(first);
    if (world.tokens.length === 0) return;

    const before = await put();
    const next = {
      access: secret('next access', mark('next')),
      refresh: secret('next refresh', mark('nextr')),
    };
    const all = [...known(platform, before, name), ...known(platform, next, name)];
    world.onToken = () =>
      reply(200, { access_token: next.access, refresh_token: next.refresh, expires_in: 7200 });
    world.onApi = (req) =>
      echo(JSON.stringify(req.headers).includes(coreOf(before.access)) ? 401 : 200, all);
    expect(await drive(`${name}, repeated`, () => send())).toBe('answered 200');
    // Our manager's replaced refresh token can live on, and may come back in an answer much later. A
    // connection's box has no place for the replaced one (F-TADH-1).
    const later = [
      ...known(platform, next, name),
      ...(/manage/.test(name) ? [before.refresh] : []),
    ];
    world.onApi = () => echo(200, later);
    expect(await drive(`${name}, after the refresh`, () => send())).toBe('answered 200');
  });
});

describe('each way the gate can fail', () => {
  const CODES: EgressErrorCode[] = [
    'scheme',
    'port',
    'ip_literal',
    'credentials_in_url',
    'host_not_allowed',
    'host_blocked',
    'self_host',
    'dns_failed',
    'address_not_public',
    'connect_failed',
    'tls',
    'timeout',
    'redirect_blocked',
    'too_many_redirects',
    'response_too_large',
    'body_too_large',
    'header_not_allowed',
    'secret_unknown',
  ];
  /** A gate that fails with everything it was given in its error. */
  const broken = (error: (req: EgressRequest) => unknown): Egress => ({
    ...world.gate(),
    request: async (req) => {
      throw error(req);
    },
  });
  it.each(PLATFORMS)(
    '%s: every code, and an error that is no code',
    { timeout: 30_000 },
    async (platform) => {
      for (const door of doors.filter((d) => d.platform === platform)) {
        await door.put();
        for (const code of CODES) {
          setEgressForTests(
            broken((req) =>
              Object.assign(new EgressError(code), { cause: { req, secrets: req.secrets } }),
            ),
          );
          expect(await drive(`${door.name}, ${code}`, () => door.send())).not.toMatch(/^answered/);
        }
        setEgressForTests(
          broken((req) => new Error(`socket: ${JSON.stringify(req)}`, { cause: req.secrets })),
        );
        expect(await drive(`${door.name}, no code`, () => door.send())).toBe(
          'advertising transport: unexpected',
        );
      }
    },
  );
  it.each(PLATFORMS)('%s: the same while a token is refreshed', async (platform) => {
    for (const door of doors.filter((d) => d.platform === platform)) {
      for (const code of ['timeout', 'tls', 'secret_unknown'] as const) {
        await clearManagers();
        await door.put(MINUTE);
        setEgressForTests(
          broken((req) => Object.assign(new EgressError(code), { cause: [req, req.secrets] })),
        );
        expect(await drive(`${door.name}, refresh ${code}`, () => door.send())).not.toMatch(
          /^answered/,
        );
      }
      // The only errors of the gate without a code have a fixed text (`packages/egress/src/request.ts`);
      // `connectors/oauth/refresh.ts` passes them on as they are.
      setEgressForTests(broken(() => new TypeError('invalid egress body')));
      await clearManagers();
      await door.put(MINUTE);
      expect(await drive(`${door.name}, refresh no code`, () => door.send())).not.toMatch(
        /^answered/,
      );
    }
  });
});

describe('what a caller does wrong', () => {
  it.each(doors.filter((d) => /connected|managed/.test(d.name)))(
    '$name: a function that throws with the credential in its hand, and a body that holds it',
    async ({ name, platform, put, send }) => {
      const { access } = await put();
      const thrower = () => {
        throw new Error(`no account in ${access}`, { cause: access });
      };
      expect(await drive(`${name}, accountOf throws`, () => send({ accountOf: thrower }))).toBe(
        'wrong_account',
      );
      const objects = { ids: ['1'], owned: async () => thrower() };
      expect(await drive(`${name}, owned throws`, () => send({ objects }))).toBe('wrong_account');
      const { request } = READS[platform];
      if (request.body === undefined) return;
      for (const text of [access, Buffer.from(`Bearer ${access}`).toString('base64')]) {
        const body = JSON.stringify({ ...JSON.parse(String(request.body)), note: text });
        // Google's search takes no further member under our manager.
        expect(
          await drive(`${name}, in the body`, () => send({ request: { ...request, body } })),
        ).toMatch(/^(?:advertising request: a credential in the body|wrong_account)$/);
      }
    },
  );
});

describe('the token of a Page', () => {
  const PAGE = '777000111';
  const request: WireRequest = {
    method: 'POST',
    url: `https://graph.facebook.com/v27.0/${PAGE}/leadgen_forms?appsecret_proof={{secret:appSecretProof}}`,
    headers: {
      authorization: 'Bearer {{secret:oauthAccessToken}}',
      'content-type': 'application/json',
    },
    body: '{"name":"Offer"}',
    secrets: ['oauthAccessToken', 'appSecretProof'],
  };
  it.each(['connected', 'managed'])(
    '%s: read, used and forgotten, whatever Meta answers',
    async (origin) => {
      const door = doors.find((d) => d.name === `meta, ${origin}`) as Door;
      const held = await door.put();
      const row =
        origin === 'managed'
          ? managedRow('meta')
          : rowOf('meta', (await signIn(tenant, 'meta')).connectionId);
      if (row.connectionId !== null)
        await putTokens(tenant, row.connectionId, { ...held, endsInMs: 60 * MINUTE });
      const page = secret('page token', markPlain('page'));
      const all = [...known('meta', held), page, proofOf(page)];
      const call = () =>
        sendWireAsPage({
          ...inputFor(tenant, row, { request, accountOf: () => null, priority: 'safety' }),
          objects: { ids: [PAGE], owned: async () => true },
          pageId: PAGE,
        });
      const onRead = (answer: () => TestReply) => {
        world.onApi = (req) => (req.path === `/v27.0/${PAGE}` ? answer() : echo(200, all));
      };
      onRead(() => reply(200, { id: PAGE, access_token: page }));
      expect(await drive(`page, ${origin}`, call)).toBe('answered 200');
      // An answer that is not what we asked for has the token in it, and is given to nobody.
      onRead(() => reply(200, { id: '1', access_token: page, said: all }));
      expect(await drive(`page of another, ${origin}`, call)).toBe('paced');
      onRead(() => echo(500, all));
      expect(await drive(`page, 500, ${origin}`, call)).toBe('paced');
      onRead(() => reply(400, { error: { code: 190, message: all.join(' ') } }));
      expect(await drive(`page, dead, ${origin}`, call)).toBe('sign_in_again');
    },
  );
});

describe('the credential of our manager on its way in', () => {
  const call = async (procedure: string, input: unknown) => {
    const res = await staff.call(procedure, input, owner.cookie);
    answers.push({ where: `${procedure} (${res.status})`, text: JSON.stringify(res.data ?? null) });
    return res;
  };
  const set = (platform: BuiltAdsPlatform, refreshToken: unknown, more = {}) =>
    call('advertisingManagers.setCredential', {
      platform,
      externalId: MANAGERS[platform],
      billingId: null,
      refreshToken,
      ...more,
    });
  const runJob = () =>
    adsManagersJob({ memory: managerMemory() }).run('00000000-0000-7000-8000-000000000000', {
      remainingMs: () => 60_000,
    } as never);
  const stateOf = async (platform: BuiltAdsPlatform) => {
    const row = await platformApi('client').ads_manager_get(platform);
    return [row?.state, row?.lastError];
  };
  const credential = (name: string) => secret(name, markPlain('handed'));

  it('the staff procedures, right and wrong, and the job that opens the inbox', async () => {
    const value = credential('handed over');
    world.onToken = () => echo(400, [value, app.appSecret]);
    expect((await set('google', value)).status).toBe(200);
    expect((await call('advertisingManagers.list', {})).status).toBe(200);
    expect((await call('advertisingManagers.check', { platform: 'google' })).status).toBe(200);
    // An answer nobody can read is no refusal: the credential waits.
    await runJob();
    expect(world.tokens).toHaveLength(1);
    expect(await stateOf('google')).toEqual(['received', null]);
    for (const wrong of [`${value}\n`, `${value}é`, value.repeat(300), [value], { value }, null])
      expect((await set('google', wrong)).status).toBe(400);
    expect((await set('google', value, { credential: value })).status).toBe(400);
    expect(
      (await set('google', value, { externalId: `${value}${value}${value}${value}` })).status,
    ).toBe(400);
    vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', '');
    expect((await set('google', value)).status).toBe(422);
  });

  it('an inbox for another key, for another account, and a credential of a bad shape', async () => {
    vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', pair().publicKey);
    await set('google', credential('for another key'));
    await runJob();
    expect(await stateOf('google')).toEqual(['failed', 'inbox_unreadable']);
    vi.stubEnv('ADS_MANAGER_PUBLIC_KEY', keys.publicKey);
    await set('google', credential('for another account'));
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.ads_managers set external_id = 'x' where platform = 'google'`),
    );
    await runJob();
    expect(await stateOf('google')).toEqual(['failed', 'inbox_mismatch']);
    await set('meta', `${credential('with a space')}  x`);
    await runJob();
    expect(await stateOf('meta')).toEqual(['failed', 'bad_shape']);
  });

  it.each(REFRESHABLE)(
    '%s: a store that fails after the platform has answered',
    async (platform) => {
      await managerHeld(platform, MINUTE);
      // Sealed, two tokens of this size are more than the column takes.
      const long = (name: string) => secret(name, mark('long')) + '"'.repeat(16_000);
      const tokens = {
        access_token: long('unstored access'),
        refresh_token: long('unstored refresh'),
      };
      world.onToken = () => reply(200, { ...tokens, expires_in: 7200 });
      const door = doors.find((d) => d.name === `${platform}, managed`) as Door;
      expect(await drive(`${platform}, failed store`, () => door.send())).toMatch(
        /ADS_MANAGER_INPUT/,
      );
      expect(world.api).toHaveLength(0);
    },
  );

  it('a connection that is deleted while its token is refreshed', async () => {
    for (const platform of REFRESHABLE) {
      const door = doors.find((d) => d.name === `${platform}, connected`) as Door;
      await door.put(MINUTE);
      const access = secret('unstored token', mark('gone'));
      world.onToken = async () => {
        await withConn('migrator', 'tenant', async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
          await c.query('delete from tenant.integration_connections where tenant_id = $1::uuid', [
            tenant.tenantId,
          ]);
          await c.query('commit');
        });
        return reply(200, { access_token: access, expires_in: 7200 });
      };
      expect(await drive(`${platform}, deleted`, () => door.send())).toBe('sign_in_again');
    }
  });
});

describe('a sign-in', () => {
  const api = testApp({ reportError: (error) => keepError('the client side reported', error) });
  const get = async (
    path: string,
    params: Record<string, string>,
    host: string,
    session: never,
  ) => {
    const res = await api.as(session, host).get(`${path}?${new URLSearchParams(params)}`);
    const location = res.headers.get('location') ?? '';
    return { status: res.status, location, text: await res.text() };
  };
  it.each(PLATFORMS)(
    '%s: code, verifier, app secret and tokens, refused and stored',
    async (platform) => {
      const name = platform === 'tiktok' ? 'auth_code' : 'code';
      for (const good of [false, true]) {
        const connectionId = newId();
        const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'req-tadhs16' };
        const connector = ADS_PLATFORMS[platform].connector;
        await createConnection(
          ws.db,
          actor,
          { id: connectionId, key: `s_${newId().slice(-8)}`, name: 'S', connector, settings: {} },
          { features: Object.keys(ALL_ON) },
        );
        const session = ws.members.admin.session as never;
        const started = await api
          .as(session, ws.host)
          .call('connections.oauth.start', { connectionId });
        expect(started.status, JSON.stringify(started.data)).toBe(200);
        const url = new URL((started.data as { url: string }).url);
        const state = url.searchParams.get('state') ?? '';
        const hash = stateHash(state);
        const row = await platformApi().oauth_state_peek(hash);
        const box = openSecrets(
          ws.tenantId,
          oauthStateOwner(hash),
          row?.codeVerifierBox as SecretBox,
        );
        const verifier = secret('verifier', box.verifier ?? '');
        const code = secret('code', mark('code'));
        const access = secret('signed-in access', mark('signed'));
        const refresh = secret('signed-in refresh', mark('signedr'));
        const all = [code, verifier, app.appSecret, access, refresh];
        const said = all.flatMap(written).join(' ');
        let sent: RecordedRequest | undefined;
        world.onToken = (req) => {
          sent = req;
          if (!good)
            return reply(400, {
              code: 40_110,
              error: 'invalid_grant',
              error_description: said,
              message: said,
            });
          const tokens = { access_token: access, refresh_token: refresh, expires_in: 3600 };
          return reply(200, { ...tokens, code: 0, message: said, data: { access_token: access } });
        };
        const forward = await get(
          OAUTH_CALLBACK_PATH,
          { state, [name]: code },
          platformAppHost(),
          null as never,
        );
        expect(forward.status, forward.text).toBe(302);
        // The address the browser goes on to holds the code by design; the page it ends on must not.
        const params = Object.fromEntries(new URL(forward.location).searchParams);
        const done = await get(OAUTH_FINISH_PATH, params, ws.host, session);
        answers.push({ where: `${platform}, end of a sign-in`, text: JSON.stringify(done) });
        expect(done.location).toBe(
          `/settings/connections?oauth=${good ? 'ok' : `failed&code=${platform === 'tiktok' ? 'oauth_vendor_error' : 'oauth_invalid_grant'}`}`,
        );
        expect(decodeURIComponent(sent?.body ?? '')).toContain(coreOf(code));
        for (const procedure of ['connections.list', 'connections.oauth.status']) {
          const input = procedure === 'connections.list' ? {} : { connectionId };
          const res = await api.as(session, ws.host).call(procedure, input);
          expect(res.status, JSON.stringify(res.data)).toBe(200);
          answers.push({ where: procedure, text: JSON.stringify(res.data) });
        }
      }
    },
  );
});

it('the files of the gate’s stand-in hold every request and no value', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tadhs16-'));
  try {
    setEgressForTests(null);
    vi.stubEnv('FAKE_EGRESS_DIR', dir);
    for (const door of doors) {
      await clearManagers();
      await door.put();
      expect(await drive(`${door.name}, stand-in`, () => door.send())).toBe('answered 200');
    }
    for (const file of readdirSync(dir)) {
      const text = readFileSync(join(dir, file), 'utf8');
      files.push({ where: 'a file of the stand-in', text });
      // Also as the request was, not as JSON writes it.
      files.push({
        where: 'a file of the stand-in',
        text: inspect(JSON.parse(text), { depth: 9 }),
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  expect(files).toHaveLength(2 * doors.length);
  for (const { text } of files) expect(text).toContain('{{secret:oauthAccessToken}}');
});

/**
 * Every row of every table of every schema, as text, that holds one of `roots` (lower case), and how
 * many rows of each table hold `control`. Read as the local superuser: no policy hides a row.
 */
async function databaseRows(roots: string[], control: string[]) {
  for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
  const done = new Set<string>();
  const suspects: Sink[] = [];
  const live = new Map<string, number>();
  for (const target of ['platform', 'tenant'] as const)
    await withConn('client', target, async (c) => {
      const [db] = await c.query('select current_database()::text as name');
      if (done.has(String(db?.name))) return;
      done.add(String(db?.name));
      const tables = await c.query(
        `select format('%I.%I', n.nspname, c.relname) as name
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where c.relkind in ('r', 'p') and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'`,
      );
      for (const { name } of tables) {
        const rows = await c
          .query(
            `select coalesce(array_agg(y.s) filter (where exists (
                      select 1 from unnest($1::text[]) n where strpos(y.s, n) > 0)), '{}') as hits,
                    count(*) filter (where exists (
                      select 1 from unnest($2::text[]) n where strpos(y.s, n) > 0))::int as live
               from ${String(name)} x cross join lateral (select lower(x::text) as s offset 0) y`,
            [roots, control],
          )
          // Another file dropped its own table after the listing.
          .catch((error: { code?: string }) => {
            if (['42P01', '3F000'].includes(error.code ?? '')) return [];
            throw error;
          });
        for (const row of rows) {
          live.set(String(name), Number(row.live));
          for (const text of row.hits as string[]) suspects.push({ where: String(name), text });
        }
      }
    });
  return { suspects, live };
}

it('no value is in any sink, in any form, and every sink is live', async () => {
  expect(cores.size).toBeGreaterThan(150);
  // The answers and the errors: every door and every end of a call is among them.
  expect(answers.length).toBeGreaterThan(400);
  expect(errors.length).toBeGreaterThan(100);
  expect(leaksIn(answers), 'answers').toEqual([]);
  expect(leaksIn(errors), 'errors').toEqual([]);
  expect(leaksIn(reports), 'reports').toEqual([]);
  expect(leaksIn(files), 'files').toEqual([]);

  console.error(CANARY);
  process.stdout.write(`${CANARY}\n`);
  process.stderr.write(`${CANARY}\n`);
  const at = lines.filter(({ text }) => text.includes(CANARY)).map(({ where }) => where);
  expect(at.sort()).toEqual(['console.error', 'stderr', 'stdout']);
  // The transport did write lines, of a refused account and of a failed credential.
  const logged = lines.map(({ text }) => text).join('\n');
  expect(logged).toContain('ads.wrong_account');
  expect(logged).toContain('ads.manager_failed google');
  expect(leaksIn(lines), 'console, stdout and stderr').toEqual([]);

  // The search itself finds a planted value in each form, so an empty list means something.
  const planted = secret('planted', mark('planted'));
  for (const form of written(planted))
    expect(leaksIn([{ where: 'x', text: form }])).not.toEqual([]);

  // The search looks for the roots first: every form of every value has one of them.
  const roots = rootsNow();
  const uncovered = needles.filter(
    ({ value }) => !roots.some((root) => value.toLowerCase().includes(root)),
  );
  expect(uncovered.map(({ label }) => label)).toEqual([]);
  // One planted row shows that the search of the database finds a value, here inside base64.
  const cursor = `tadhs16-control-${newId()}`;
  const hidden = Buffer.from(`Bearer ${planted}`).toString('base64');
  await platformApi('client').job_cursor_set(cursor, hidden);
  const control = [tenant.tenantId, ws.tenantId, owner.staffId];
  const { suspects: all, live } = await databaseRows(roots, control).finally(() =>
    withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.job_cursors where name = $1', [cursor]),
    ),
  );
  const suspects = all.filter(({ text }) => !text.includes(cursor));
  expect(all.length - suspects.length, 'the planted row').toBe(1);
  expect(leaksIn(suspects), 'the database').toEqual([]);
  // What is known to be in each table was read: the audit logs, the outbox, the alarms, the boxes.
  for (const table of [
    'tenant.audit_log',
    'tenant.outbox',
    'tenant.integration_connections',
    'tenant.integration_oauth',
    'platform.ads_alarms',
    'platform.staff_audit',
  ])
    expect(live.get(table), table).toBeGreaterThan(0);
  expect(
    [...live.keys()].some((name) => /^(?:pgboss|jobs)\./.test(name)),
    'the queue',
  ).toBe(true);
}, 120_000);
