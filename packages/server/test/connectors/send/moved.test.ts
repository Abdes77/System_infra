// The sender of advertising before and after its neutral half moved to `connectors/send/`
// (autobuild/SPEC.md Q58.101, step TPO1S01). `moved-golden.json` holds what the four doors handed to
// the gate, what they answered, and what stood in the rows and on the log afterwards, written by this
// very file on the commit before the move: every sample of `requests.ts`, and every way a call can
// end. The file uses the doors of advertising by their old paths and nothing of the new folder, so
// it runs on both sides of the move.
//
// The gate is a stand-in that keeps what it is given, so nothing has a socket; the database is real.
// Credentials are invented per run. None of their values is in the JSON: a value of the gate stands
// there under its name with a word for where it came from, and an id under a placeholder.
//
// The JSON was written by `WRITE_GOLDEN=1 pnpm test <this file>`, only while there is no such file.
// It was written once more on `main` a6d7bb39b, whose advertising was not moved, for a sample `main`
// had added (docs/DECISIONS.md, track TPO1). No step of this track writes it again. Without the switch the test compares, and a missing entry fails.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import {
  EgressError,
  type EgressErrorCode,
  type EgressPolicy,
  type EgressRequest,
  type EgressResponse,
} from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  registerPlatformStop,
  type SendAnswer,
  sendDiscovery,
  sendManager,
  sendWire,
  sendWireAsPage,
} from '../../../src/advertising/transport/index.ts';
import type { ManagerInput } from '../../../src/advertising/transport/managed.ts';
import { managerFailureCursor } from '../../../src/advertising/transport/managers.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { getConnector } from '../../../src/connectors/index.ts';
import { REDUCING, SAMPLES, type Sample } from '../../advertising/transport/requests.ts';
import {
  type AdsTenant,
  adsTenant,
  discoveryFor,
  inputFor,
  MARKED,
  managedRow,
  markPlain,
  PLATFORMS,
  putManager,
  READS,
  rowOf,
  type SignIn,
  sampleInput,
  signIn,
  stubAds,
  stubManagerKey,
} from '../../advertising/transport/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FILE = fileURLToPath(new URL('./moved-golden.json', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const WRITE = process.env.WRITE_GOLDEN === '1';
const MINUTE = 60_000;
const LONG = 120_000;

type Golden = Record<string, Record<string, unknown>>;
const written: Golden = {};
const read = (file: string): Golden => JSON.parse(readFileSync(file, 'utf8')) as Golden;
const golden: Golden = WRITE ? {} : read(FILE);

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, member]) => [name, sorted(member)]),
  );
};

/** Compares a value with its entry of the JSON (or keeps it for the writing). */
function check(section: string, name: string, value: unknown): void {
  if (WRITE) {
    written[section] = { ...written[section], [name]: value };
    return;
  }
  const entries = golden[section] ?? {};
  expect(Object.hasOwn(entries, name), `moved-golden.json has no ${section} / ${name}`).toBe(true);
  expect(value, `${section} / ${name}`).toStrictEqual(entries[name]);
}

/** Where a renewal goes: no call of the platform. */
const tokenUrls = new Set(
  PLATFORMS.map((p) => getConnector(ADS_PLATFORMS[p].connector)?.oauth?.tokenUrl),
);

// ---------- what differs per run, and the word for it ----------

/** A credential by its value; the app's own, and those of the sign-ins and of a call. */
const words = new Map<string, string>();
/** An id by its value. */
const ids = new Map<string, string>();
/** What the gate was given in this case. */
const given = new Set<string>();
let app: ReturnType<typeof stubAds>;

/** Remembers a token, and Meta's proof made with it. */
function token(word: string, value = markPlain('token')): string {
  words.set(value, word);
  words.set(
    createHmac('sha256', app.appSecret).update(value).digest('hex'),
    `the proof of ${word}`,
  );
  return value;
}

/** An id becomes its word; a credential, all of which have `MARKED`, must not be there at all. */
function plain(value: unknown): unknown {
  let text = JSON.stringify(value);
  for (const [id, word] of ids) text = text.replaceAll(id, word);
  if (text.includes(MARKED)) throw new Error('a credential in the clear');
  return JSON.parse(text);
}

/** The body for a token endpoint, which holds its values itself, with their words instead. */
function wordsIn(body: string): string {
  let text = body;
  for (const [value, word] of words)
    for (const form of [
      new URLSearchParams({ value }).toString().slice('value='.length),
      encodeURIComponent(value),
      JSON.stringify(value).slice(1, -1),
    ])
      text = text.replaceAll(form, `{${word}}`);
  return text;
}

const bytesOf = (body: string | Uint8Array | undefined): Buffer =>
  typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body ?? new Uint8Array());

/** The bytes as the one text that encodes to them, else in base64. */
function bodyLine(body: string | Uint8Array | undefined): string {
  if (body === undefined) return 'no body';
  const bytes = bytesOf(body);
  try {
    return `body: ${new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)}`;
  } catch {
    return `body in base64: ${bytes.toString('base64')}`;
  }
}
const headerLines = (headers: Readonly<Record<string, string>> = {}): string[] =>
  Object.entries(headers).map(([name, value]) => `${name}: ${value}`);
/** Members nobody expects, so that one more is a difference. */
const more = (rest: object): string[] =>
  Object.keys(rest).length === 0 ? [] : [JSON.stringify(rest)];

/** A request for the gate, whole: the headers in their order, the secrets by name and word. */
function requestLines(request: EgressRequest, policy: EgressPolicy): string[] {
  const { method, url, headers, body, secrets = {}, ...rest } = request;
  for (const value of Object.values(secrets)) given.add(value);
  return [
    `${method} ${url}`,
    ...headerLines(headers),
    bodyLine(tokenUrls.has(url) && typeof body === 'string' ? wordsIn(body) : body),
    ...Object.entries(secrets).map(([name, value]) => {
      const word = words.get(value);
      if (word === undefined) throw new Error(`a value nobody made: ${name}`);
      return `secret ${name}: ${word}`;
    }),
    `policy ${JSON.stringify(policy)}`,
    ...more(rest),
  ];
}

/** A wait that runs down while the case runs: to the next ten seconds. */
const about = (ms: number | null): number | null =>
  ms === null ? null : Math.ceil(ms / 10_000) * 10_000;

function answerLines(answer: SendAnswer): string[] {
  if (answer.kind === 'answered') {
    const { kind, response, ...others } = answer;
    const { status, headers, body, ...rest } = response;
    return [
      `${kind} ${status}`,
      ...headerLines(headers),
      bodyLine(body),
      ...more(rest),
      ...more(others),
    ];
  }
  if (answer.kind === 'lost') return [JSON.stringify(answer)];
  return [JSON.stringify({ ...answer, retryAfterMs: about(answer.retryAfterMs) })];
}

// ---------- the gate and the case ----------

type Reply = [status: number, body?: unknown, headers?: Record<string, string>];
/** `undefined`: the answer of a platform to which nothing is wrong. */
type Handler = (request: EgressRequest, nth: number) => Reply | undefined;
const fine: Reply = [200, { ok: true }, { 'x-request-id': 'r1' }];

let sent: string[][] = [];
let onApi: Handler;
let onToken: Handler;
let calls = 0;
let log: ReturnType<typeof vi.spyOn>;
let scope = '';
let tenant: AdsTenant;
let release: (() => Promise<void>) | undefined;
const signIns = {} as Record<BuiltAdsPlatform, SignIn>;

/** Remembers a sign-in under the words of the first token, and its connection. */
function known(held: SignIn): SignIn {
  token('access', held.access);
  words.set(held.refresh, 'refresh');
  ids.set(held.connectionId, '{connection}');
  return held;
}

async function manager(platform: BuiltAdsPlatform): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name = $1', [managerFailureCursor(platform)]),
  );
  const { access, refresh } = await putManager(platform);
  token('our manager’s access', access);
  if (refresh !== access) words.set(refresh, 'our manager’s refresh');
}

beforeAll(async () => {
  release = await withManagerRows();
  app = stubAds();
  stubManagerKey();
  words.set(app.appSecret, 'app secret');
  words.set(app.developerToken, 'developer token');
  words.set(app.clientId, 'client id');
  tenant = await adsTenant();
  ids.set(tenant.tenantId, '{tenant}');
  for (const platform of PLATFORMS) {
    signIns[platform] = known(await signIn(tenant, platform));
    await manager(platform);
  }
}, LONG);

beforeEach(() => {
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  setEgressForTests({
    check: () => ({ ok: true, host: 'unused' }),
    async request(request, policy): Promise<EgressResponse> {
      const isToken = tokenUrls.has(request.url);
      sent.push(requestLines(request, policy));
      if (!isToken) calls += 1;
      const [status, body = {}, headers = {}] = isToken
        ? (onToken(request, calls) ?? [500])
        : (onApi(request, calls) ?? (isTokenRead(request) ? pageAnswer() : fine));
      const { hostname: host, pathname: path } = new URL(request.url);
      return {
        status,
        headers: { 'content-type': 'application/json', ...headers },
        body: new Uint8Array(Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))),
        address: '203.0.113.1',
        ms: 1,
        call: { method: request.method, host, path },
      };
    },
  });
});

afterEach(() => {
  registerPlatformStop(null);
  log.mockRestore();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await release?.();
  if (!WRITE) return;
  // `wx`: a file that is there is never written over.
  writeFileSync(FILE, JSON.stringify(sorted(written)), { flag: 'wx' });
  execFileSync('node_modules/.bin/biome', ['format', '--write', FILE], { cwd: ROOT });
}, LONG);

/** What the case left in the four tables, and nothing of the case before. */
const rowsOf = () =>
  withConn('migrator', 'platform', async (c) => {
    const pace = await c.query(
      `select platform || ' ' || substr(bucket, $2::int) || ' ' || sum(used) as row
         from platform.ads_pace where starts_with(bucket, $1) group by platform, bucket order by 1`,
      [scope, scope.length + 1],
    );
    const share = await c.query(
      `select platform || ' ' || sum(used) as row from platform.ads_pace_tenants
        where tenant_id = $1::uuid group by platform order by 1`,
      [tenant.tenantId],
    );
    // How long a stop holds, and a pause under it, in seconds from its first moment.
    const holds = await c.query(
      `select platform || ' ' || substr(account, $2::int) || ' ' || streak || ' '
              || round(extract(epoch from until - created_at)) || ' '
              || round(extract(epoch from safety_until - created_at)) as row
         from platform.ads_holds where starts_with(account, $1) order by 1`,
      [scope, scope.length + 1],
    );
    const alarms = await c.query(
      `select platform || ' ' || code || ' ' || sum(count) as row from platform.ads_alarms
        where tenant_id = $1::uuid group by platform, code order by 1`,
      [tenant.tenantId],
    );
    const list = (rows: Record<string, unknown>[]) => rows.map(({ row }) => row);
    return {
      pace: list(pace),
      share: list(share),
      holds: list(holds),
      alarms: list(alarms),
    };
  });

/** Runs calls one after the other as one case, and answers everything they did. */
async function record(...doors: (() => Promise<SendAnswer>)[]): Promise<unknown> {
  sent = [];
  calls = 0;
  given.clear();
  log.mockClear();
  // No longer than an account's key may be with it.
  scope = `${newId().slice(-12)}:`;
  setPaceScopeForTests(scope);
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['ads_pace_tenants', 'ads_alarms'])
      await c.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenant.tenantId]);
  });
  const answers: unknown[] = [];
  for (const door of doors) {
    try {
      answers.push(answerLines(await door()));
    } catch (error) {
      const { name, message, cause } = error as Error;
      answers.push({ throws: `${name}: ${message}`, cause: cause ?? null });
    }
  }
  const all = { sent, answers, log: log.mock.calls, ...(await rowsOf()) };
  // What is empty says so by not being there: `check` compares the whole of both sides.
  return plain(
    Object.fromEntries(Object.entries(all).filter(([, v]) => !Array.isArray(v) || v.length > 0)),
  );
}

// ---------- the doors ----------

/** An invented account of ours for the row of a case. */
const mine = <T extends { id: string }>(row: T): T => {
  ids.set(row.id, '{account}');
  return row;
};
const PAGE = '777000111';

const viaWire = (s: Sample) =>
  sendWire(
    sampleInput(
      tenant,
      mine(
        rowOf(s.platform, signIns[s.platform].connectionId, {
          externalId: s.account,
          parentExternalId: s.manager,
        }),
      ),
      s,
    ),
  );
const viaManaged = (s: Sample) =>
  sendWire(
    sampleInput(
      tenant,
      mine(managedRow(s.platform, { externalId: s.account, parentExternalId: s.manager })),
      s,
    ),
  );
function viaPage(s: Sample) {
  const row = rowOf(s.platform, signIns[s.platform].connectionId, {
    externalId: s.account,
    parentExternalId: s.manager,
  });
  const input = sampleInput(tenant, mine(row), s);
  const objects = { ids: [...s.objects, ...s.identities, PAGE], owned: async () => true };
  return sendWireAsPage({ ...input, objects, pageId: PAGE });
}
const viaDiscovery = (s: Sample) =>
  sendDiscovery(
    discoveryFor(tenant, s.platform, signIns[s.platform].connectionId, { request: s.request }),
  );
function managerInput(s: Sample): ManagerInput {
  const id = s.target ?? s.identities[0];
  return {
    platform: s.platform,
    tenantId: tenant.tenantId,
    hosts: ADS_PLATFORMS[s.platform].hosts,
    request: s.request,
    accountOf: () => (s.accountOf === 'throws' ? null : s.accountOf),
    ...(id === undefined ? {} : { target: { id, owned: async (asked) => asked === id } }),
  };
}
const viaManager = (s: Sample) => sendManager(managerInput(s));

const all = (platform: BuiltAdsPlatform): Sample[] => [
  ...new Set([...SAMPLES[platform], ...REDUCING[platform]]),
];
const isTokenRead = (request: EgressRequest): boolean =>
  request.url.startsWith(`https://graph.facebook.com/v27.0/${PAGE}?fields=access_token&`);
const pageAnswer = (): Reply => [200, { access_token: token('the Page’s'), id: PAGE }];

const DOORS = {
  'sendWire, connected': viaWire,
  'sendWire, managed': viaManaged,
  sendWireAsPage: viaPage,
  sendDiscovery: viaDiscovery,
  sendManager: viaManager,
};

describe.each(Object.entries(DOORS))('every sample through %s', (door, send) => {
  it.each(PLATFORMS)(
    '%s',
    async (platform) => {
      onToken = () => [500];
      onApi = () => undefined;
      for (const [i, s] of all(platform).entries())
        check(door, `${platform} ${i} ${s.operation}`, await record(() => send(s)));
    },
    LONG,
  );
});

// ---------- the ways a call ends ----------

interface Fault {
  /** The platform's answer to the call that fails, by its number among those. */
  api?: Handler;
  token?: Handler;
  /** How long the token still lives; default an hour. */
  endsInMs?: number | null;
  /** Before the call. */
  before?: () => void;
  /** How often the door is used. */
  times?: number;
}

const renewed = (): Reply => [
  200,
  {
    access_token: token('the renewed access'),
    expires_in: 7200,
    refresh_token: (() => {
      const value = markPlain('refresh');
      words.set(value, 'the renewed refresh');
      return value;
    })(),
  },
];
/** Every value the platform or its token endpoint was given, and what the renewal brought. */
function echo(status: number): Reply {
  const said = [
    ...given,
    ...[...words].flatMap(([v, w]) => (w === 'the renewed refresh' ? [v] : [])),
  ];
  return [status, { said }, { 'x-said': encodeURIComponent(said.join(' ')), 'set-cookie': 'a=b' }];
}
/** The first call at 401, each later one is fine. */
const once401: Handler = (_, nth) => (nth === 1 ? [401, { error: 'dead' }] : undefined);

const CODES: Record<EgressErrorCode, true> = {
  scheme: true,
  credentials_in_url: true,
  ip_literal: true,
  port: true,
  host_not_allowed: true,
  host_blocked: true,
  self_host: true,
  dns_failed: true,
  address_not_public: true,
  header_not_allowed: true,
  secret_unknown: true,
  body_too_large: true,
  response_too_large: true,
  timeout: true,
  connect_failed: true,
  tls: true,
  too_many_redirects: true,
};
const ends = (code: EgressErrorCode): Reply => {
  throw new EgressError(code, undefined, `${code} with ${[...words.keys()].join(' ')}`);
};

let isSealed = false;
const seal = () => registerPlatformStop(async () => isSealed);

const FAULTS: Record<string, Fault> = {
  '401, then renewed': { api: once401, token: renewed },
  '401 for both tokens': { api: () => [401, { error: 'dead' }], token: renewed },
  '401, the renewal refused': { api: once401, token: () => [400, { error: 'invalid_grant' }] },
  '401, the renewal not possible now': { api: once401, token: () => [503] },
  '401, the renewal ends in a timeout': { api: once401, token: () => ends('timeout') },
  '401 of a token without an end': { api: once401, endsInMs: null },
  '401, a stop of the account with it': {
    api: (_, nth) => (nth === 1 ? [401] : [429, {}, { 'retry-after': '120' }]),
    token: renewed,
    times: 2,
  },
  '401, then the seal': {
    before: seal,
    api: (_, nth) => {
      isSealed = nth === 1;
      return [401];
    },
    token: renewed,
  },
  '401, then no answer': { api: (_, nth) => (nth === 1 ? [401] : ends('timeout')), token: renewed },
  'the seal from the start': {
    before() {
      seal();
      isSealed = true;
    },
  },
  '429 with a time, and a second call': {
    api: () => [429, {}, { 'retry-after': '120' }],
    times: 2,
  },
  '429 without a time, and a second call': { api: () => [429], times: 2 },
  '200 with a usage above the limit, and a second call': {
    api: () => [
      200,
      {},
      {
        'x-business-use-case-usage':
          '{"1":[{"call_count":90,"estimated_time_to_regain_access":3}]}',
      },
    ],
    times: 2,
  },
  '500': { api: () => [500, 'down'] },
  'a token that is about to end': { endsInMs: 4 * MINUTE, token: renewed },
  'every value written back': { api: () => echo(200) },
  'every value written back after a renewal': {
    api: (_, nth) => echo(nth === 1 ? 401 : 400),
    token: renewed,
  },
  'an error that is none of the gate': {
    api: (request) => {
      throw new Error(`at ${request.url} ${JSON.stringify(request.secrets)}`);
    },
  },
  ...Object.fromEntries(
    (Object.keys(CODES) as EgressErrorCode[]).map((code) => [
      `the gate: ${code}`,
      { api: () => ends(code) },
    ]),
  ),
};

const sampleOf = (platform: BuiltAdsPlatform, operation: string): Sample => {
  const found = SAMPLES[platform].find((s) => s.operation === operation);
  if (found === undefined) throw new Error(`no sample ${platform} ${operation}`);
  return found;
};
/** A change of one object at Meta, which takes the object's window too. */
const CHANGE = REDUCING.meta[0] as Sample;
const READ: WireRequest = READS.meta.request;

/** The door with a sign-in or a credential of the case, and which calls the fault is about. */
const FAULTY: Record<
  string,
  { prepare(fault: Fault): Promise<() => Promise<SendAnswer>>; isOther?: typeof isTokenRead }
> = {
  'a change at Meta': {
    async prepare({ endsInMs }) {
      const held = known(
        await signIn(tenant, 'meta', endsInMs === undefined ? 60 * MINUTE : endsInMs),
      );
      const row = mine(
        rowOf('meta', held.connectionId, {
          externalId: CHANGE.account,
          parentExternalId: CHANGE.manager,
        }),
      );
      return () => sendWire(sampleInput(tenant, row, CHANGE));
    },
  },
  'a read at Meta on the tenant’s share': {
    async prepare({ endsInMs }) {
      const held = known(
        await signIn(tenant, 'meta', endsInMs === undefined ? 60 * MINUTE : endsInMs),
      );
      const row = mine(rowOf('meta', held.connectionId));
      return () => sendWire(inputFor(tenant, row, { request: READ }));
    },
  },
  'the read of a Page’s token': {
    async prepare({ endsInMs }) {
      const held = known(
        await signIn(tenant, 'meta', endsInMs === undefined ? 60 * MINUTE : endsInMs),
      );
      const row = mine(rowOf('meta', held.connectionId));
      return () => sendWireAsPage(pageInput(row));
    },
    // Here the call of the Page itself is the other one.
    isOther: (request) => !isTokenRead(request),
  },
  'the call of a Page': {
    async prepare({ endsInMs }) {
      const held = known(
        await signIn(tenant, 'meta', endsInMs === undefined ? 60 * MINUTE : endsInMs),
      );
      const row = mine(rowOf('meta', held.connectionId));
      return () => sendWireAsPage(pageInput(row));
    },
    isOther: isTokenRead,
  },
  'discovery at Microsoft': {
    async prepare({ endsInMs }) {
      const held = known(
        await signIn(tenant, 'microsoft', endsInMs === undefined ? 60 * MINUTE : endsInMs),
      );
      return () => sendDiscovery(discoveryFor(tenant, 'microsoft', held.connectionId));
    },
  },
  'our manager at Google': {
    async prepare() {
      await manager('google');
      return () => viaManager(sampleOf('google', 'findAccounts'));
    },
  },
  'our manager at Meta': {
    async prepare() {
      await manager('meta');
      return () => viaManager(sampleOf('meta', 'findAccounts'));
    },
  },
};

const FORMS: WireRequest = {
  method: 'POST',
  url: `https://graph.facebook.com/v27.0/${PAGE}/leadgen_forms?appsecret_proof={{secret:appSecretProof}}`,
  headers: {
    authorization: 'Bearer {{secret:oauthAccessToken}}',
    'content-type': 'application/json',
  },
  body: '{"name":"Offer [mk1]"}',
  secrets: ['oauthAccessToken', 'appSecretProof'],
};
const pageInput = (row: ReturnType<typeof rowOf>) => ({
  ...inputFor(tenant, row, {
    request: FORMS,
    accountOf: () => null,
    objects: { ids: [PAGE], owned: async () => true },
    priority: 'safety',
    cost: 2,
  }),
  pageId: PAGE,
});

/** Runs one fault; the calls it is about are counted from 1. */
async function runFault(door: string, fault: Fault): Promise<unknown> {
  const { prepare, isOther = () => false } = FAULTY[door] as (typeof FAULTY)[string];
  isSealed = false;
  const kept = new Map(words);
  const send = await prepare(fault);
  let nth = 0;
  onToken = fault.token ?? (() => [500]);
  onApi = (request) => {
    if (isOther(request)) return undefined;
    nth += 1;
    return fault.api?.(request, nth);
  };
  fault.before?.();
  const result = await record(...Array.from({ length: fault.times ?? 1 }, () => send));
  registerPlatformStop(null);
  // The values of this case are not those of the next: only the sign-ins of the file stay.
  words.clear();
  for (const [value, word] of kept) words.set(value, word);
  return result;
}

describe.each(Object.keys(FAULTY))('every way it ends: %s', (door) => {
  it(
    'is as before',
    async () => {
      for (const [name, fault] of Object.entries(FAULTS))
        check(`ends, ${door}`, name, await runFault(door, fault));
    },
    LONG,
  );
});

describe('what Meta answers to the read of a Page’s token', () => {
  const error = (code: unknown, more = {}): Reply => [400, { error: { code, ...more } }];
  const ANSWERS: Record<string, () => Reply> = {
    'a rate': () => error(4),
    'a rate of an account': () => error(80_004),
    'a dead token': () => error(190),
    'no role on the Page': () => error(190, { error_subcode: 492 }),
    'a code that passes': () => error(2),
    'a code nobody knows': () => error(100),
    'no code': () => [400, { error: { message: 'x' } }],
    'an error with 200': () => [200, { error: {} }],
    'another Page': () => [200, { access_token: token('another Page’s'), id: '1' }],
    'no token': () => [200, { id: PAGE }],
    'a token that is no header': () => [200, { access_token: 'a b', id: PAGE }],
    'no JSON': () => [200, '<html>'],
  };
  it.each(Object.keys(ANSWERS))(
    '%s',
    async (name) => {
      const fault = { api: () => (ANSWERS[name] as () => Reply)() };
      check(
        'the read of a Page’s token',
        name,
        await runFault('the read of a Page’s token', fault),
      );
    },
    LONG,
  );
});

// ---------- the JSON itself ----------

describe('moved-golden.json', () => {
  it('is not written over, and holds nothing this test does not compare', () => {
    if (WRITE) {
      expect(existsSync(FILE), 'the golden values never change: the file exists').toBe(false);
      return;
    }
    const doors = PLATFORMS.flatMap((p) => all(p).map((s, i) => `${p} ${i} ${s.operation}`));
    for (const door of Object.keys(DOORS))
      expect(Object.keys(golden[door] ?? {}).sort(), door).toEqual([...doors].sort());
    for (const door of Object.keys(FAULTY))
      expect(Object.keys(golden[`ends, ${door}`] ?? {}).sort(), door).toEqual(
        Object.keys(FAULTS).sort(),
      );
    expect(Object.keys(golden)).toHaveLength(
      Object.keys(DOORS).length + Object.keys(FAULTY).length + 1,
    );
    expect(Object.keys(golden['the read of a Page’s token'] ?? {})).toHaveLength(12);
  });

  it('a missing file, one other header and another order of them are failures', async () => {
    if (WRITE) return;
    expect(() => read(`${FILE}.gone`)).toThrow('ENOENT');
    onApi = () => undefined;
    const door = 'sendWire, connected';
    const at = all('google').findIndex((s) => s.operation === 'setStatus');
    const s = all('google')[at] as Sample;
    const name = `google ${at} ${s.operation}`;
    const seen = (await record(() => viaWire(s))) as { sent: string[][] };
    check(door, name, seen);
    const [line = '', first = '', ...rest] = seen.sent[0] ?? [];
    expect(first).toMatch(/^[a-z-]+: /);
    for (const other of [
      [line, `${first}x`, ...rest],
      [line, first.toUpperCase(), ...rest],
      [line, ...rest],
      [line, 'x-new: 1', first, ...rest],
      [line, ...rest.slice(0, 1), first, ...rest.slice(1)],
    ])
      expect(() => check(door, name, { ...seen, sent: [other] })).toThrow();
  });
});
