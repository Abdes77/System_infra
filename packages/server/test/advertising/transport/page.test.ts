// `sendWireAsPage` (autobuild/SPEC.md Q41.425, step TADHS15): Meta's Page calls go out with the token
// of the Page, which is read for the one request and kept nowhere. The database, the gate and the
// sockets are real; only Meta is ours. Its Page token is marked and searched for in every answer,
// log line, error, row and file of the stand-in.
import { createHmac } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { TestHandler } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  registerPlatformStop,
  type SendAnswer,
  sendWire,
  sendWireAsPage,
} from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import { secretForms } from '../../../src/advertising/transport/secrets.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  inputFor,
  managedRow,
  mark,
  markPlain,
  PLATFORMS,
  type Platforms,
  putManager,
  READS,
  reply,
  rowOf,
  type SignIn,
  signIn,
  startPlatforms,
  stubAds,
  stubManagerKey,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type PageInput = Parameters<typeof sendWireAsPage>[0];

const MINUTE = 60_000;
const PAGE = '777000111';
const FORM = '888000222';
const FORMS_PATH = `/v27.0/${PAGE}/leadgen_forms`;

/** What TADF's `createLeadForm` sends: a change that the token of the account may not make. */
const FORMS: WireRequest = {
  method: 'POST',
  url: `https://graph.facebook.com${FORMS_PATH}?appsecret_proof={{secret:appSecretProof}}`,
  headers: {
    authorization: 'Bearer {{secret:oauthAccessToken}}',
    'content-type': 'application/json',
  },
  body: '{"name":"Offer [mk1]"}',
  secrets: ['oauthAccessToken', 'appSecretProof'],
};

let world: Platforms;
let tenant: AdsTenant;
let app: ReturnType<typeof stubAds>;
let held: SignIn;
let log: ReturnType<typeof vi.spyOn>;
/** The token of the Page in this case. */
let token: string;

beforeAll(async () => {
  world = await startPlatforms();
  tenant = await adsTenant();
  held = await signIn(tenant, 'meta');
}, 60_000);

beforeEach(() => {
  world.reset();
  app = stubAds();
  token = markPlain('page');
  meta();
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  vi.unstubAllEnvs();
  await world?.close();
});

/** Meta: the read of the Page's token, and everything else. */
function meta(
  onRead: TestHandler = () => reply(200, { access_token: token, id: PAGE }),
  onCall: TestHandler = () => reply(200, { id: FORM }),
): void {
  world.onApi = (req) => (req.path === `/v27.0/${PAGE}` ? onRead(req) : onCall(req));
}

const objects = { ids: [PAGE, FORM], owned: async () => true };
const inputOf = (change: Partial<PageInput> = {}, of = tenant, connection = held): PageInput => ({
  ...inputFor(of, rowOf('meta', connection.connectionId), {
    request: FORMS,
    accountOf: () => null,
    objects,
    priority: 'safety',
  }),
  pageId: PAGE,
  ...change,
});
const send = (change: Partial<PageInput> = {}) => sendWireAsPage(inputOf(change));
const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const later = refused('paced', MINUTE);
const proof = (value: string) => createHmac('sha256', app.appSecret).update(value).digest('hex');
const paths = () => world.api.map((req) => req.path);
const bearers = () => world.api.map((req) => req.headers.authorization?.slice('Bearer '.length));
const nothingSent = () => expect([world.api.length, world.tokens.length]).toEqual([0, 0]);
const READ = `/v27.0/${PAGE}`;

describe('a Page call', () => {
  it('reads the token with the account’s own, and sends the request with the Page’s', async () => {
    expect(await send()).toMatchObject({ kind: 'answered', response: { status: 200 } });
    expect(paths()).toEqual([READ, FORMS_PATH]);
    expect(bearers()).toEqual([held.access, token]);
    const [read, call] = world.api;
    expect(read?.method).toBe('GET');
    expect(read?.query).toEqual({ fields: 'access_token', appsecret_proof: proof(held.access) });
    expect(call?.query).toEqual({ appsecret_proof: proof(token) });
    expect(call?.body).toBe(FORMS.body);
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps nothing: the next request reads the token again', async () => {
    await send();
    await send();
    expect(paths()).toEqual([READ, FORMS_PATH, READ, FORMS_PATH]);
  });

  it('takes a slot for each of the two', async () => {
    const taken = async () => {
      const [row] = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select coalesce(sum(used), 0)::int as n from platform.ads_pace
            where platform = 'meta' and bucket = $1`,
          [`${scope}app`],
        ),
      );
      return Number(row?.n);
    };
    const scope = `${newId()}:`;
    setPaceScopeForTests(scope);
    expect((await send({ cost: 3 })).kind).toBe('answered');
    expect(await taken()).toBe(4);
  });

  it('the account’s stop holds the read too', async () => {
    meta(undefined, () => reply(429, {}, { 'retry-after': '120' }));
    expect(await send()).toMatchObject({ kind: 'answered', response: { status: 429 } });
    expect(await send()).toMatchObject({ kind: 'not_sent', reason: 'paced' });
    expect(world.api).toHaveLength(2);
  });
});

describe('the checks', () => {
  const cases: [string, Partial<PageInput>][] = [
    ['a pageId that is not in objects.ids', { objects: { ...objects, ids: [FORM] } }],
    ['objects not owned', { objects: { ...objects, owned: async () => false } }],
    ['no objects', { objects: undefined as never }],
    ['another Page', { pageId: '777000112' }],
    ...['', '0x1', 'me', `${PAGE}/accounts`, `${PAGE}?x=1`, ` ${PAGE}`, `${PAGE}\n`, '７７７'].map(
      (pageId): [string, Partial<PageInput>] => [
        `a pageId of other signs: ${JSON.stringify(pageId)}`,
        { pageId, objects: { ...objects, ids: [pageId, PAGE, FORM] } },
      ],
    ),
    [
      'a pageId that is a number',
      { pageId: 777000111 as unknown as string, objects: { ...objects, ids: [PAGE, FORM] } },
    ],
    [
      'a request that names what is not owned',
      { objects: { ...objects, ids: ['1'] }, pageId: '1' },
    ],
    ['accountOf names another account', { accountOf: () => '999' }],
  ];
  it.each(cases)('wrong_account, with one alarm: %s', async (_, change) => {
    const before = (await alarmsOf(tenant.tenantId)).meta ?? 0;
    const input = inputOf(change);
    expect(await sendWireAsPage(input)).toEqual(refused('wrong_account'));
    expect((await alarmsOf(tenant.tenantId)).meta).toBe(before + 1);
    expect(log.mock.calls).toEqual([
      [
        'ads.wrong_account',
        { tenantId: tenant.tenantId, accountId: input.account.id, platform: 'meta' },
      ],
    ]);
    nothingSent();
  });

  it('no_account, feature_off and platform_stopped, as for sendWire', async () => {
    const { account } = inputOf();
    expect(await send({ account: { id: account.id, load: async () => null } })).toEqual(
      refused('no_account'),
    );
    const off = await adsTenant({ 'advertising.meta': false });
    expect(await sendWireAsPage(inputOf({}, off))).toEqual(refused('feature_off'));
    registerPlatformStop(async () => true);
    expect(await send()).toEqual(refused('platform_stopped', MINUTE));
    nothingSent();
  });

  it.each(PLATFORMS.filter((p) => p !== 'meta'))('%s has no Pages: it throws', async (platform) => {
    const input = inputFor(tenant, rowOf(platform, newId()), { objects });
    await expect(sendWireAsPage({ ...input, pageId: PAGE })).rejects.toThrow(
      new TypeError('advertising request: only Meta has Pages'),
    );
    nothingSent();
  });

  it('the caller cannot ask for the token, through this door or that of the account', async () => {
    const url = `https://graph.facebook.com/v27.0/${PAGE}?fields=access_token&appsecret_proof={{secret:appSecretProof}}`;
    const request: WireRequest = { ...READS.meta.request, url };
    for (const door of [() => send({ request }), () => sendWire(inputOf({ request }))])
      await expect(door()).rejects.toThrow(
        new TypeError('advertising request: the token of a Page'),
      );
    nothingSent();
  });

  it('the connection of another tenant reads nothing', async () => {
    const other = await adsTenant();
    expect(await sendWireAsPage(inputOf({}, other))).toEqual(refused('sign_in_again'));
    nothingSent();
  });
});

describe('the token cannot be read: the request never left', () => {
  const error = (code: number, more: object = {}, status = 400) =>
    reply(status, { error: { message: 'no', type: 'OAuthException', code, ...more } });
  const cases: [string, () => ReturnType<TestHandler>, ReturnType<typeof refused>][] = [
    ['a 500', () => reply(500), later],
    ['a 503 with an error', () => error(190, {}, 503), later],
    ['a 429', () => reply(429), later],
    ['too many calls, in the body', () => error(80004), later],
    ['a fault that passes', () => error(2), later],
    ['a fault Meta calls passing', () => error(9999, { is_transient: true }), later],
    ['no JSON', () => reply(200, '<html>'), later],
    ['a list', () => reply(200, []), later],
    ['null', () => reply(200, 'null'), later],
    ['nothing', () => reply(200, ''), later],
    ['a redirect', () => reply(302, {}, { location: 'https://graph.facebook.com/' }), later],
    ['a 400 without an error', () => reply(400, {}), later],
    ['an error without a code', () => reply(400, { error: { message: 'no' } }), later],
    ['a token that is no text', () => reply(200, { id: PAGE, access_token: 5 }), later],
    ['a token no header can hold', () => reply(200, { access_token: `${token}\r\nx: y` }), later],
    ['the token of another Page', () => reply(200, { id: FORM, access_token: token }), later],
    ['an answer too large', () => reply(200, 'x'.repeat(70_000)), later],
    ['a dead token', () => error(190, { error_subcode: 463 }), refused('sign_in_again')],
    ['a dead session', () => error(102), refused('sign_in_again')],
    ['no role on the Page', () => error(190, { error_subcode: 492 }), refused('no_account')],
    ['no permission', () => error(200, {}, 403), refused('no_account')],
    ['a Page nobody shows us', () => error(100, { error_subcode: 33 }), refused('no_account')],
    ['a Page without a token', () => reply(200, { id: PAGE }), refused('no_account')],
    ['an empty token', () => reply(200, { id: PAGE, access_token: '' }), refused('no_account')],
  ];
  it.each(cases)('%s', async (_, onRead, expected) => {
    meta(onRead);
    expect(await send()).toEqual(expected);
    expect(paths()).toEqual([READ]);
  });

  it.each([
    ['a 429', () => reply(429, {}, { 'retry-after': '120' })],
    ['a code of the rate in the body', () => error(17)],
  ])('%s stops the account', async (_, onRead) => {
    meta(onRead);
    await send();
    expect(await send()).toMatchObject({ kind: 'not_sent', reason: 'paced' });
    expect(world.api).toHaveLength(1);
  });

  it('a timeout of the read is paced, one of the request is lost', async () => {
    const gate = world.gate();
    setEgressForTests({
      check: gate.check,
      request: (req, policy) => gate.request(req, { ...policy, timeoutMs: 1_000 }),
    });
    meta(() => ({ hang: true }));
    expect(await send()).toEqual(later);
    expect(paths()).toEqual([READ]);
    world.api.length = 0;
    meta(undefined, () => ({ hang: true }));
    expect(await send()).toEqual({ kind: 'lost', code: 'timeout' });
    expect(paths()).toEqual([READ, FORMS_PATH]);
  });

  it('a connection that must sign in again', async () => {
    const never = await signIn(tenant, 'meta', 'never');
    expect(await sendWireAsPage(inputOf({}, tenant, never))).toEqual(refused('sign_in_again'));
    nothingSent();
  });
});

describe('a 401', () => {
  it('of the read: the account’s token is refreshed once, and the token read once more', async () => {
    const own = await signIn(tenant, 'meta');
    const fresh = mark('access');
    world.onToken = () =>
      reply(200, { access_token: fresh, expires_in: 7200, refresh_token: mark('refresh') });
    meta((req) =>
      req.headers.authorization === `Bearer ${fresh}`
        ? reply(200, { access_token: token, id: PAGE })
        : reply(401),
    );
    expect((await sendWireAsPage(inputOf({}, tenant, own))).kind).toBe('answered');
    expect(paths()).toEqual([READ, READ, FORMS_PATH]);
    expect(bearers()).toEqual([own.access, fresh, token]);
    expect(world.tokens).toHaveLength(1);
  });

  it('of the read, twice: sign_in_again', async () => {
    const own = await signIn(tenant, 'meta', null);
    meta(() => reply(401));
    expect(await sendWireAsPage(inputOf({}, tenant, own))).toEqual(refused('sign_in_again'));
    expect(paths()).toEqual([READ]);
  });

  it('of the request: the answer, without a refresh', async () => {
    meta(undefined, () => reply(401, { error: { code: 190 } }));
    expect(await send()).toMatchObject({ kind: 'answered', response: { status: 401 } });
    expect(paths()).toEqual([READ, FORMS_PATH]);
    expect(world.tokens).toHaveLength(0);
  });
});

describe('under our manager', () => {
  let release: (() => Promise<void>) | undefined;
  let access: string;
  beforeAll(async () => {
    release = await withManagerRows();
  }, 120_000);
  afterAll(() => release?.());
  beforeEach(async () => {
    stubManagerKey();
    ({ access } = await putManager('meta'));
  });

  const managed = (change: Partial<PageInput> = {}, of = tenant): PageInput => {
    const row = managedRow('meta');
    return { ...inputOf(change, of), account: { id: row.id, load: async () => row } };
  };
  const verified = async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`select verified_at from platform.ads_managers where platform = 'meta'`),
    );
    return row?.verified_at !== null;
  };

  it('the token is read with our credential', async () => {
    expect((await sendWireAsPage(managed())).kind).toBe('answered');
    expect(bearers()).toEqual([access, token]);
    expect(await verified()).toBe(true);
  });

  it('what is answered to the Page’s token proves nothing of ours', async () => {
    meta(() => reply(400, { error: { code: 190 } }));
    expect(await sendWireAsPage(managed())).toEqual(refused('sign_in_again'));
    expect(await verified()).toBe(false);
  });

  it('the Page of another tenant under the same manager is not reached', async () => {
    const other = await adsTenant();
    const pages: Record<string, string> = { [tenant.tenantId]: PAGE, [other.tenantId]: FORM };
    const owned = async (db: { tenantId: string }, _: string, ids: readonly string[]) =>
      ids.every((id) => pages[db.tenantId] === id);
    const input = managed({ objects: { ids: [PAGE], owned } }, other);
    expect(await sendWireAsPage(input)).toEqual(refused('wrong_account'));
    expect(await alarmsOf(other.tenantId)).toEqual({ meta: 1 });
    nothingSent();
    expect((await sendWireAsPage(managed({ objects: { ids: [PAGE], owned } }))).kind).toBe(
      'answered',
    );
  });

  it('wrong_account for a managed row with a connection', async () => {
    const row = managedRow('meta', { connectionId: held.connectionId });
    const account = { id: row.id, load: async () => row };
    expect(await sendWireAsPage(inputOf({ account }))).toEqual(refused('wrong_account'));
    nothingSent();
  });
});

describe('the token of the Page is nowhere', () => {
  const written = (value: string): string[] => [
    value,
    encodeURIComponent(value),
    JSON.stringify(value),
    Buffer.from(value).toString('base64'),
    Buffer.from(value).toString('base64url'),
  ];
  const textOf = (answer: SendAnswer): string =>
    answer.kind === 'answered'
      ? `${JSON.stringify(answer.response.headers)}\n${Buffer.from(answer.response.body).toString('utf8')}`
      : JSON.stringify(answer);

  it('in the answer to the request, with the account’s token and both proofs', async () => {
    const values = [token, proof(token), held.access, held.refresh, proof(held.access)];
    values.push(app.appSecret);
    const echo = () =>
      reply(400, values.flatMap(written).join(' | '), {
        'x-echo': encodeURIComponent(token),
        'x-echo64': Buffer.from(token).toString('base64'),
      });
    meta(undefined, echo);
    const text = textOf(await send());
    expect(text).toContain('[secret]');
    for (const value of values)
      for (const form of secretForms(value)) expect(text.includes(form)).toBe(false);
  });

  it('in an answer about the read, a log line, an error or a row', async () => {
    const own = await adsTenant();
    const signedIn = await signIn(own, 'meta');
    const answers: string[] = [];
    const run = async (change: Partial<PageInput> = {}) => {
      setPaceScopeForTests(`${newId()}:`);
      const input = inputOf(change, own, signedIn);
      answers.push(
        await sendWireAsPage(input).then(textOf, (e: Error) => `${e.stack} ${JSON.stringify(e)}`),
      );
    };
    await run();
    for (const status of [400, 401, 403, 429, 500]) {
      meta(() => reply(status, { access_token: token, error: { code: 10, message: token } }));
      await run();
    }
    meta(() => reply(200, { access_token: `${token} `, id: PAGE }));
    await run();
    meta(undefined, () => reply(500, { error: { message: token } }));
    await run();
    // A body with the token in it is an error, and says nothing of it.
    meta();
    await run({ request: { ...FORMS, body: JSON.stringify({ name: token }) } });
    expect(answers.at(-1)).toContain('a credential in the body');

    const needles = formsOf('page', token);
    expect(foundIn(answers.join('\n'), needles)).toEqual([]);
    expect(foundIn(JSON.stringify(log.mock.calls), needles)).toEqual([]);
    const rows = await rowsOf(own.tenantId);
    expect(rows).toContain(signedIn.connectionId);
    expect(rows).toContain('ads_pace');
    expect(foundIn(rows, needles)).toEqual([]);
  }, 30_000);

  /** Every row of the tenant, and of the platform's tables a request can write. */
  async function rowsOf(tenantId: string): Promise<string> {
    const ofTenant = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const tables = await c.query(
        `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
      );
      const out: unknown[] = [];
      for (const { name } of tables)
        out.push(
          name,
          await c.query(
            `select x::text as t from tenant."${String(name)}" x where x.tenant_id = $1::uuid`,
            [tenantId],
          ),
        );
      await c.query('commit');
      return out;
    });
    const ofPlatform = await withConn('migrator', 'platform', async (c) => {
      const out: unknown[] = [];
      for (const table of [
        'ads_pace',
        'ads_pace_tenants',
        'ads_holds',
        'ads_alarms',
        'job_cursors',
      ])
        out.push(table, await c.query(`select x::text as t from platform.${table} x`));
      return out;
    });
    return JSON.stringify([ofTenant, ofPlatform]);
  }

  it('in a file of the stand-in', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-page-token-'));
    try {
      vi.stubEnv('FAKE_EGRESS_DIR', dir);
      setEgressForTests(null);
      const answers = {
        [`graph.facebook.com${READ}`]: { status: 200, body: { access_token: token, id: PAGE } },
        [`graph.facebook.com${FORMS_PATH}`]: { status: 200, body: { id: FORM, echo: token } },
      };
      writeFileSync(join(dir, 'responses.json'), JSON.stringify(answers));
      const answer = await send();
      expect(textOf(answer)).toContain(FORM);
      const calls = readdirSync(dir).filter((name) => name !== 'responses.json');
      expect(calls).toHaveLength(2);
      const written = calls.map((name) => readFileSync(join(dir, name), 'utf8')).join('\n');
      expect(written).toContain('{{secret:oauthAccessToken}}');
      expect(foundIn(`${written}\n${textOf(answer)}`, formsOf('page', token))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
