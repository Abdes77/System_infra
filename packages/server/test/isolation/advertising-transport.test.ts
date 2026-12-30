// K1, the advertising transport of track TADH (autobuild/SPEC.md Q41.416 to Q41.425; the attack list of
// docs/design/part-41.md 10.1), written by someone who did not write it. Tenants A and B have an
// account each under one manager of ours, whose credential reaches both, and a sign-in of their own,
// on every platform. A tries to reach B's account, to use B's sign-in and to slow B down: with the ids
// swapped in the row, the request, the objects, discovery and the list of signed-in accounts; in every
// odd spelling a server may read otherwise than we do; from two processes; and by changing a request
// after it was checked. The database, the gate and the sockets are real. The platforms are ours and
// write down what reaches them, so "refused" always means that nothing arrived.
//
// The inputs of the track's database functions are in isolation-inputs/platform-api.ts; the track has
// no tenant procedure.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  type AccountRef,
  noteRate,
  registerPlatformStop,
  type SendAnswer,
  type SendInput,
  sendDiscovery,
  sendManager,
  sendWire,
  signedInAccounts,
} from '../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../src/advertising/transport/pacing.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from '../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../src/advertising/transport/wire-types.ts';
import { testApp } from '../../src/testing.ts';
import { foreignId, SAMPLES } from '../advertising/transport/requests.ts';
import {
  type AdsTenant,
  alarmsOf,
  discoveryFor,
  MANAGERS,
  managedRow,
  mark,
  PLATFORMS,
  type Platforms,
  putManager,
  putTokens,
  READS,
  reply,
  rowOf,
  type SignIn,
  signIn,
  startPlatforms,
  stubAds,
  stubManagerKey,
} from '../advertising/transport/support.ts';
import { changed, createWorld, fingerprint, type Tenant, type World } from './world.ts';

interface Party extends AdsTenant {
  /** Its own account at each platform. */
  account: Record<BuiltAdsPlatform, string>;
  signIns: Record<BuiltAdsPlatform, SignIn>;
  /** The rows only this tenant has, as TADS's `ads_accounts` will hold them. */
  rows: AccountRef[];
}

let w: World;
let world: Platforms;
let a: Party;
let b: Party;
let release: (() => Promise<void>) | undefined;
let log: ReturnType<typeof vi.spyOn>;

const byPlatform = <T>(make: (platform: BuiltAdsPlatform) => T) =>
  Object.fromEntries(PLATFORMS.map((p) => [p, make(p)])) as Record<BuiltAdsPlatform, T>;

async function party(tenant: Tenant, account: Party['account']): Promise<Party> {
  const { tenantId, ownerId } = tenant.ids;
  const actor = { userId: ownerId, staffId: null, requestId: 'k1-advertising' };
  const one = { tenantId, db: tenant.db, actor };
  const signIns = {} as Party['signIns'];
  for (const platform of PLATFORMS) signIns[platform] = await signIn(one, platform);
  const rows = PLATFORMS.flatMap((platform) => [
    managedRow(platform, { externalId: account[platform] }),
    rowOf(platform, signIns[platform].connectionId, { externalId: account[platform] }),
  ]);
  return { ...one, account, signIns, rows };
}

const ownRow = (of: Party, platform: BuiltAdsPlatform, origin: AccountRef['origin']): AccountRef =>
  of.rows.find((row) => row.platform === platform && row.origin === origin) as AccountRef;

/** The read of `READS` for the account of a party. */
const readOf = (platform: BuiltAdsPlatform, of: Party): WireRequest => {
  const { externalId, request } = READS[platform];
  return JSON.parse(JSON.stringify(request).replaceAll(externalId, of.account[platform]));
};

/** What TADS sends for a row of `of`, whose table only `of` can read; `change` is the attack. */
const inputOf = (of: Party, row: AccountRef, change: Partial<SendInput> = {}): SendInput => ({
  db: of.db,
  actor: of.actor,
  account: { id: row.id, load: async (_db, id) => of.rows.find((r) => r.id === id) ?? null },
  hosts: ADS_PLATFORMS[row.platform as BuiltAdsPlatform].hosts,
  request: readOf(row.platform as BuiltAdsPlatform, of),
  accountOf: () => row.externalId,
  objects: { ids: [], owned: async () => true },
  priority: 'safety',
  ...change,
});

const refused = (reason: string, retryAfterMs: number | null = null) => ({
  kind: 'not_sent',
  reason,
  retryAfterMs,
});
const nothingArrived = (what: string) =>
  expect([world.api.length, world.tokens.length], what).toEqual([0, 0]);
/** Refused as another tenant's: `wrong_account`, or the fixed text of a request no wire builds. */
async function isRefused(what: string, send: () => Promise<SendAnswer>): Promise<void> {
  const answer = await send().catch((error: Error) => error.message);
  if (typeof answer === 'string') expect(answer, what).toMatch(/^advertising request: [A-Za-z ]+$/);
  else expect(answer, what).toEqual(refused('wrong_account'));
  nothingArrived(what);
}
const forget = () =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.ads_alarms where tenant_id = any($1::uuid[])', [
      [a.tenantId, b.tenantId],
    ]),
  );

beforeAll(async () => {
  w = await createWorld(testApp());
  world = await startPlatforms();
  stubAds();
  const own = byPlatform((p) => READS[p].externalId);
  a = await party(w.a, own);
  b = await party(
    w.b,
    byPlatform((p) => foreignId(own[p])),
  );
  release = await withManagerRows();
}, 240_000);

beforeEach(async () => {
  world.reset();
  stubAds();
  stubManagerKey();
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const platform of PLATFORMS) await putManager(platform);
  await forget();
});
afterEach(() => {
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  try {
    setEgressForTests(null);
    setPaceScopeForTests(null);
    vi.unstubAllEnvs();
  } finally {
    await release?.();
  }
  await world?.close();
});

const ORIGINS = ['managed', 'connected'] as const;
const CASES = PLATFORMS.flatMap((platform) => ORIGINS.map((origin) => ({ platform, origin })));
/** The credential a request arrived with. */
const tokenOf = ({ headers }: RecordedRequest): string | undefined =>
  (headers['access-token'] ?? headers.authorization?.replace('Bearer ', '')) as string | undefined;

describe.each(CASES)('$platform, $origin', ({ platform, origin }) => {
  it('each tenant reaches its own account, and only the own sign-in opens a connected one', async () => {
    for (const who of [a, b]) {
      world.reset();
      expect((await sendWire(inputOf(who, ownRow(who, platform, origin)))).kind).toBe('answered');
      expect(world.api).toHaveLength(1);
      const [request] = world.api;
      const text = JSON.stringify([request?.url, request?.headers, request?.body]);
      expect(text).toContain(who.account[platform]);
      expect(text).not.toContain((who === a ? b : a).account[platform]);
      if (origin === 'connected') {
        const sent = Buffer.from(tokenOf(request as RecordedRequest) ?? '', 'latin1');
        expect([sent.toString('utf8'), sent.toString('latin1')]).toContain(
          who.signIns[platform].access,
        );
      }
    }
    expect(log).not.toHaveBeenCalled();
  });

  it('B’s ids in the row, the request and the objects of A', async () => {
    const before = await fingerprint(w.b);
    const mine = ownRow(a, platform, origin);
    const theirs = ownRow(b, platform, origin);
    // A row of B: the table of A does not have it, and a table that answers another row is not believed.
    expect(await sendWire(inputOf(a, theirs))).toEqual(refused('no_account'));
    const other = { id: mine.id, load: async () => theirs };
    expect(await sendWire(inputOf(a, mine, { account: other }))).toEqual(refused('no_account'));
    nothingArrived('the row');

    const request = readOf(platform, b);
    const own = readOf(platform, a);
    await isRefused('the request, as it is', () => sendWire(inputOf(a, mine, { request })));
    // An `accountOf` that is mistaken, or that says B's account beside A's request.
    const accountOf = () => theirs.externalId;
    await isRefused('with B’s accountOf', () => sendWire(inputOf(a, mine, { request, accountOf })));
    await isRefused('accountOf alone', () => sendWire(inputOf(a, mine, { accountOf })));
    // The row's id with B's account in it would be A's own mistake: then A's request does not fit.
    const swapped = { id: mine.id, load: async () => ({ ...mine, externalId: theirs.externalId }) };
    await isRefused('the account of the row', () =>
      sendWire(inputOf(a, mine, { account: swapped, request: own })),
    );
    // An object of B: the caller's check says no, or was asked about another one.
    const named = SAMPLES[platform].find((s) => s.objects.length > 0 && s.kind === 'object');
    if (named === undefined) throw new Error('no sample with an object');
    const text = JSON.stringify(named.request).replaceAll(named.account, mine.externalId);
    const row = { ...mine, parentExternalId: named.manager };
    const withObject = {
      account: { id: mine.id, load: async () => row },
      request: JSON.parse(text) as WireRequest,
      accountOf: () => (named.accountOf === null ? null : mine.externalId),
    };
    const ids = [...named.objects];
    const no = { ids, owned: async () => false };
    await isRefused('not owned', () => sendWire(inputOf(a, mine, { ...withObject, objects: no })));
    const less = { ids: ids.slice(1), owned: async () => true };
    await isRefused('not listed', () =>
      sendWire(inputOf(a, mine, { ...withObject, objects: less })),
    );
    if (origin === 'managed') {
      const { objects: _, ...unvouched } = inputOf(a, mine, withObject);
      await isRefused('nobody vouches for it', () => sendWire(unvouched as SendInput));
    }
    expect(await alarmsOf(b.tenantId)).toEqual({});
    expect(changed(before, await fingerprint(w.b))).toEqual([]);
  });

  it('B’s account in every odd spelling', async () => {
    const mine = ownRow(a, platform, origin);
    const own = mine.externalId;
    const other = b.account[platform];
    const request = readOf(platform, a);
    const { url } = request;
    const body = String(request.body ?? '{}');
    const wide = [...other].map((d) => String.fromCodePoint(0xff10 + Number(d))).join('');
    const percent = [...other].map((d) => `%3${d}`).join('');
    const json = { ...request.headers, 'content-type': 'application/json' };
    const post = (text: string | Uint8Array, headers: Record<string, string> = json) => ({
      ...request,
      method: 'POST' as const,
      headers,
      body: text,
    });
    const member = {
      google: 'customerId',
      meta: 'account_id',
      microsoft: 'AccountId',
      tiktok: 'advertiser_id',
      linkedin: 'account',
    }[platform];
    const urn = (id: string) => (platform === 'linkedin' ? `urn:li:sponsoredAccount:${id}` : id);
    const two = (first: string, second: string) =>
      `{"${member}":"${urn(first)}","${member}":"${urn(second)}"}`;
    const utf16 = (text: string) => new Uint8Array(Buffer.from(`\ufeff${text}`, 'utf16le'));
    const said = JSON.stringify({ [member]: urn(other) });
    const forms: [string, WireRequest][] = [
      ['an encoded id', { ...request, url: url.replace(own, percent) }],
      ['encoded twice', { ...request, url: url.replace(own, percent.replaceAll('%', '%25')) }],
      ['full-width digits', { ...request, url: url.replace(own, encodeURIComponent(wide)) }],
      ['an encoded slash', { ...request, url: url.replace(own, `${own}%2F..%2F${other}`) }],
      ['a dot segment', { ...request, url: url.replace(own, `${own}/../${other}`) }],
      ['an encoded dot segment', { ...request, url: url.replace(own, `${own}/%2e%2e/${other}`) }],
      ['a path parameter', { ...request, url: url.replace(own, `${own};x=${other}`) }],
      ['a back slash', { ...request, url: url.replace(own, `${own}\\${other}`) }],
      ['a fragment', { ...request, url: `${url}#${other}` }],
      [
        'a second account in the query',
        {
          ...request,
          url: `${url}${url.includes('?') ? '&' : '?'}${member}=${encodeURIComponent(urn(other))}`,
        },
      ],
      [
        'the same in capitals',
        {
          ...request,
          url: `${url}${url.includes('?') ? '&' : '?'}${member.toUpperCase()}=${encodeURIComponent(urn(other))}`,
        },
      ],
      [
        'the name encoded',
        {
          ...request,
          url: `${url}${url.includes('?') ? '&' : '?'}%${member.charCodeAt(0).toString(16)}${member.slice(1)}=${encodeURIComponent(urn(other))}`,
        },
      ],
      [
        'behind a semicolon',
        {
          ...request,
          url: `${url}${url.includes('?') ? '&' : '?'}x=1;${member}=${encodeURIComponent(urn(other))}`,
        },
      ],
      ['a repeated member', post(two(own, other))],
      ['a repeated member, the own one last', post(two(other, own))],
      ['a member in capitals', post(JSON.stringify({ [member.toUpperCase()]: urn(other) }))],
      [
        'a member with an escape',
        post(said.replace(member, `\\u00${member.charCodeAt(0).toString(16)}${member.slice(1)}`)),
      ],
      ['a byte order mark', post(`\ufeff${said}`)],
      ['UTF-16', post(utf16(said))],
      [
        'UTF-16 beside the right type',
        post(utf16(said), { ...json, 'content-type': 'application/json; charset=utf-16' }),
      ],
      ['a form', post(`${member}=${other}`)],
      [
        'a form, said to be one',
        post(`${member}=${other}`, {
          ...json,
          'content-type': 'application/x-www-form-urlencoded',
        }),
      ],
      [
        'JSON that is said to be a form',
        post(JSON.stringify({ x: `&${member}=${other}&` }), {
          ...json,
          'content-type': 'application/x-www-form-urlencoded',
        }),
      ],
      [
        'JSON of no type',
        post(JSON.stringify({ x: 1 }), { authorization: 'Bearer {{secret:oauthAccessToken}}' }),
      ],
      ['two objects', post(`${body}${said}`)],
      ['a list around it', post(JSON.stringify([{ [member]: urn(other) }]))],
      ['deep inside', post(JSON.stringify({ a: [{ b: { [member]: [urn(other)] } }] }))],
      ['a header twice', { ...request, headers: { ...request.headers, 'x-a': '1', 'X-A': other } }],
      [
        'another method',
        { ...request, headers: { ...request.headers, 'x-http-method-override': 'DELETE' } },
      ],
    ];
    if (platform === 'meta' || platform === 'tiktok') {
      const inner = JSON.stringify({ [member]: other });
      forms.push(
        ['JSON inside a text', post(JSON.stringify({ promoted_object: inner }))],
        ['the same, spaced', post(JSON.stringify({ promoted_object: inner.replace(':', ' : ') }))],
        ['the same, twice over', post(JSON.stringify({ x: JSON.stringify({ y: inner }) }))],
      );
    }
    if (platform === 'google')
      forms.push([
        'the header of a linked account',
        { ...request, headers: { ...request.headers, 'Linked-Customer-Id': other } },
      ]);
    if (platform === 'microsoft')
      for (const id of [`${own},${other}`, percent, wide, `${other} `, `0${other}`])
        forms.push([
          `the header ${id}`,
          { ...request, headers: { ...request.headers, customeraccountid: id } },
        ]);
    // Microsoft's address names no account: what would change nothing there is no attack.
    const attacks = forms.filter(([, r]) => JSON.stringify(r) !== JSON.stringify(request));
    expect(attacks.length).toBeGreaterThan(platform === 'microsoft' ? 24 : 28);
    for (const [what, changedRequest] of attacks)
      await isRefused(what, () => sendWire(inputOf(a, mine, { request: changedRequest })));
    // Each is one alarm for A, none for B.
    expect(await alarmsOf(a.tenantId)).toEqual({ [platform]: attacks.length });
    expect(await alarmsOf(b.tenantId)).toEqual({});
  });
});

describe.each(PLATFORMS)('%s: B’s sign-in', (platform) => {
  it('opens nothing for A: not in a row, not in discovery, not in the list of accounts', async () => {
    const before = await fingerprint(w.b);
    const { connectionId } = b.signIns[platform];
    const row = { ...ownRow(a, platform, 'connected'), connectionId };
    const account = { id: row.id, load: async () => row };
    expect(await sendWire(inputOf(a, row, { account }))).toEqual(refused('sign_in_again'));
    expect(await sendDiscovery(discoveryFor(a, platform, connectionId))).toEqual(
      refused('sign_in_again'),
    );
    // Nor as our manager's: the row then contradicts itself.
    const both = { ...ownRow(a, platform, 'managed'), connectionId };
    const load = async () => both;
    await isRefused('a managed row with it', () =>
      sendWire(inputOf(a, both, { account: { id: both.id, load } })),
    );
    if (platform === 'tiktok') {
      const scopes = [`advertiser:${b.account.tiktok}`];
      await putTokens(b, connectionId, { access: mark('access'), endsInMs: null, scopes });
      expect(await signedInAccounts({ db: b.db, connectionId })).toEqual([b.account.tiktok]);
    }
    expect(await signedInAccounts({ db: a.db, connectionId })).toEqual([]);
    nothingArrived('B’s sign-in');
    if (platform !== 'tiktok') expect(changed(before, await fingerprint(w.b))).toEqual([]);
  });
});

describe('our manager’s credential', () => {
  const beyond: [string, BuiltAdsPlatform, Partial<WireRequest>][] = [
    [
      'the TikTok accounts tenants linked to our center',
      'tiktok',
      {
        url: `https://business-api.tiktok.com/open_api/v1.3/identity/get/?advertiser_id=${READS.tiktok.externalId}&identity_type=BC_AUTH_TT&identity_authorized_bc_id=${MANAGERS.tiktok}`,
      },
    ],
    [
      'the audiences of every tenant',
      'linkedin',
      {
        url: 'https://api.linkedin.com/rest/adTargetingEntities?q=adTargetingFacet&facet=urn%3Ali%3AadTargetingFacet%3AaudienceMatchingSegments',
      },
    ],
    [
      'the links of our manager',
      'google',
      {
        url: `https://googleads.googleapis.com/v26/customers/${READS.google.externalId}/customerManagerLinks:mutate`,
        body: '{"operations":[]}',
      },
    ],
    [
      'a table nobody looked at',
      'google',
      { body: '{"query":"SELECT customer_user_access.email_address FROM customer_user_access"}' },
    ],
    [
      'the lists shared below our customer',
      'microsoft',
      {
        url: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/SharedEntities/Query',
        body: '{"SharedEntityType":"NegativeKeywordList"}',
      },
    ],
    [
      'an audience of B under a name nobody knows',
      'meta',
      {
        method: 'POST',
        url: `https://graph.facebook.com/v27.0/act_${READS.meta.externalId}/adsets?appsecret_proof={{secret:appSecretProof}}`,
        body: JSON.stringify({ targeting: { custom_audiences: [{ id: '4999999999' }] } }),
      },
    ],
  ];
  it.each(beyond)('does not fetch %s', async (what, platform, change) => {
    const { request } = READS[platform];
    const headers = { ...request.headers, 'content-type': 'application/json' };
    const mine = ownRow(a, platform, 'managed');
    // A caller that vouches for everything it is asked: only the lists of the door stand here.
    const objects = { ids: [MANAGERS.tiktok, '4999999999'], owned: async () => true };
    const accountOf = () =>
      /act_|customers|advertiser_id/.test(change.url ?? request.url) ? mine.externalId : null;
    const input = { request: { ...request, headers, ...change }, objects, accountOf };
    if (platform === 'linkedin') delete (input as Partial<typeof input>).objects;
    const { objects: _, ...bare } = inputOf(a, mine);
    await isRefused(what, () => sendWire({ ...bare, ...input } as SendInput));
    expect(await alarmsOf(a.tenantId)).toEqual({ [platform]: 1 });
  });

  it('does not move money or close an account of B for A', async () => {
    const calls = PLATFORMS.flatMap((p) => SAMPLES[p]).filter((s) => s.target !== undefined);
    expect(calls.map((s) => `${s.platform} ${s.operation}`)).toEqual([
      'tiktok readBalance',
      'tiktok moveBalance',
      'tiktok listTransfers',
      'tiktok closeAccount',
      'tiktok listLinkedIdentities',
      'linkedin closeAccount',
    ]);
    for (const s of calls) {
      const other = foreignId(String(s.target));
      const request = JSON.parse(JSON.stringify(s.request).replaceAll(String(s.target), other));
      const accountOf = () => (s.accountOf === s.target ? other : (s.accountOf as string));
      const owned = async (id: string) => id === s.target;
      for (const id of [other, String(s.target)])
        await isRefused(`${s.operation} as ${id}`, () =>
          sendManager({
            platform: s.platform,
            tenantId: a.tenantId,
            hosts: ADS_PLATFORMS[s.platform].hosts,
            request,
            accountOf,
            target: { id, owned },
          }),
        );
      // The same through the tenant's door, where nothing of a manager's may go.
      const row = {
        ...ownRow(a, s.platform, 'managed'),
        externalId: String(s.target),
        parentExternalId: s.manager,
      };
      const account = { id: row.id, load: async () => row };
      await isRefused(`${s.operation} at the tenant’s door`, () =>
        sendWire(inputOf(a, row, { account, request: s.request, accountOf: () => null })),
      );
    }
    expect(await alarmsOf(b.tenantId)).toEqual({});
  });
});

describe('what an account under our manager may ask besides (TADHS16d)', () => {
  const mineOf = (platform: BuiltAdsPlatform, parentExternalId?: string) => {
    const row = {
      ...ownRow(a, platform, 'managed'),
      ...(parentExternalId === undefined ? {} : { parentExternalId }),
    };
    return { row, account: { id: row.id, load: async () => row } };
  };
  /** Only what is A's is A's. */
  const vouched = (ids: string[], own: string[]) => ({
    ids,
    owned: async (_db: unknown, _id: string, asked: readonly string[]) =>
      asked.every((id) => own.includes(id)),
  });
  const passes = async (what: string, send: () => Promise<SendAnswer>) => {
    setPaceScopeForTests(`${newId()}:`);
    expect((await send()).kind, what).toBe('answered');
    expect(world.api, what).toHaveLength(1);
    world.reset();
  };
  const json = (platform: BuiltAdsPlatform) => ({
    ...READS[platform].request.headers,
    'content-type': 'application/json',
  });

  it('TikTok: the list of our center’s accounts at no door of a tenant', async () => {
    const center = MANAGERS.tiktok;
    const url = `https://business-api.tiktok.com/open_api/v1.3/identity/get/?advertiser_id=${a.account.tiktok}&identity_type=BC_AUTH_TT&identity_authorized_bc_id=${center}`;
    const request = { ...READS.tiktok.request, url };
    const objects = { ids: [center], owned: async () => true };
    for (const origin of ORIGINS)
      for (const parentExternalId of [center, foreignId(center), null]) {
        const row = { ...ownRow(a, 'tiktok', origin), parentExternalId };
        const account = { id: row.id, load: async () => row };
        await isRefused(`${origin} below ${parentExternalId}`, () =>
          sendWire(inputOf(a, row, { account, request, objects })),
        );
      }
    const { connectionId } = a.signIns.tiktok;
    await expect(
      sendDiscovery(discoveryFor(a, 'tiktok', connectionId, { request })),
    ).rejects.toThrow('not for discovery (manager_call)');
    nothingArrived('discovery');
    // Nor at our manager's own door, without the one account it is asked for (TADMS07b).
    await isRefused('sendManager', () =>
      sendManager({
        platform: 'tiktok',
        tenantId: a.tenantId,
        hosts: ADS_PLATFORMS.tiktok.hosts,
        request,
        accountOf: () => center,
      }),
    );
  });

  it('TikTok: an ad under A’s linked account, not under B’s, nor in another center', async () => {
    const center = MANAGERS.tiktok;
    const { row, account } = mineOf('tiktok', center);
    const [own, other] = ['7444444444444444441', '7444444444444444442'];
    const url = 'https://business-api.tiktok.com/open_api/v1.3/smart_plus/ad/create/';
    const video = (id: string, bc = center) => ({
      creative_info: {
        identity_type: 'BC_AUTH_TT',
        identity_id: id,
        identity_authorized_bc_id: bc,
      },
    });
    const ad = (list: object[], ids: string[] | null, change: object = {}) => {
      const request: WireRequest = {
        ...READS.tiktok.request,
        method: 'POST',
        url,
        headers: json('tiktok'),
        body: JSON.stringify({ advertiser_id: a.account.tiktok, creative_list: list }),
        ...change,
      };
      const input = inputOf(a, row, { account, request });
      const { objects: _, ...bare } = input;
      return () => sendWire(ids === null ? bare : { ...input, objects: vouched(ids, [own]) });
    };
    await passes('two videos', ad([video(own), video(own)], [own]));
    await isRefused('no objects', ad([video(own)], null));
    await isRefused('B’s, not listed', ad([video(other)], [own]));
    await isRefused('B’s, not owned', ad([video(other)], [other]));
    await isRefused('B’s beside an own one', ad([video(own), video(other)], [own, other]));
    await isRefused('two centers', ad([video(own), video(own, foreignId(center))], [own]));
    const query = { url: `${url}?identity_authorized_bc_id=${center}` };
    await isRefused('the center in the query', ad([video(own)], [own], query));
    await isRefused('at another depth', ad([video(own).creative_info], [own]));
  });

  it('LinkedIn: the state of A’s picture, not of B’s', async () => {
    const { row, account } = mineOf('linkedin');
    const look = (tail: string, ids: string[]) => {
      const url = `https://api.linkedin.com/rest/images${tail}`;
      const request = { ...READS.linkedin.request, url };
      const objects = vouched(ids, ['C56OWN1']);
      return () => sendWire(inputOf(a, row, { account, request, objects, accountOf: () => null }));
    };
    await passes('A’s', look('/urn%3Ali%3Aimage%3AC56OWN1', ['C56OWN1']));
    await isRefused('B’s, not listed', look('/urn%3Ali%3Aimage%3AC56HERS', ['C56OWN1']));
    await isRefused('B’s, not owned', look('/urn%3Ali%3Aimage%3AC56HERS', ['C56HERS']));
    await isRefused(
      'both',
      look('/urn%3Ali%3Aimage%3AC56OWN1,urn%3Ali%3Aimage%3AC56HERS', ['C56OWN1']),
    );
    await isRefused('a batch', look('?ids=List(urn%3Ali%3Aimage%3AC56OWN1)', ['C56OWN1']));
  });

  it('Microsoft: A’s insertion orders, not B’s', async () => {
    const { row, account } = mineOf('microsoft');
    const [own, other] = [a.account.microsoft, b.account.microsoft];
    const { customeraccountid: _, ...headers } = json('microsoft') as Record<string, string>;
    const send = (method: 'POST' | 'PUT', path: string, body: object, ids: string[] | null) => {
      const url = `https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13/${path}`;
      const request: WireRequest = {
        ...READS.microsoft.request,
        method,
        url,
        headers,
        body: JSON.stringify(body),
      };
      const { objects: __, ...bare } = inputOf(a, row, { account, request });
      return () => sendWire(ids === null ? bare : { ...bare, objects: vouched(ids, ['55555']) });
    };
    const of = (Value: string) => ({ Field: 'AccountId', Operator: 'Equals', Value });
    const search = (...Predicates: object[]) =>
      send('POST', 'InsertionOrders/Search', { Predicates }, null);
    await passes('A’s list', search(of(own)));
    await isRefused('B’s list', search(of(other)));
    await isRefused('both', search(of(own), of(other)));
    await isRefused('everybody’s', search());

    const made = { Name: 'x', SpendCapAmount: 1, StartDate: 'x', EndDate: 'x' };
    const add = (body: object) => send('POST', 'InsertionOrder', body, null);
    await passes('a new one', add({ InsertionOrder: { AccountId: own, ...made } }));
    await isRefused('for B', add({ InsertionOrder: { AccountId: other, ...made } }));
    await isRefused('for nobody', add({ AccountId: own, InsertionOrder: made }));

    const end = (Id: string, ids: string[] | null, AccountId = own) =>
      send('PUT', 'InsertionOrder', { InsertionOrder: { AccountId, Id, Status: 'Canceled' } }, ids);
    await passes('A’s is ended', end('55555', ['55555']));
    await isRefused('without objects', end('55555', null));
    await isRefused('B’s order in A’s account', end('66666', ['66666']));
    await isRefused('B’s order, not listed', end('66666', ['55555']));
    await isRefused('B’s account', end('55555', ['55555'], other));
  });

  it('LinkedIn: no spelling with which a tenant ends its ad account by DELETE', async () => {
    const own = a.account.linkedin;
    for (const origin of ORIGINS)
      for (const path of [
        `adAccounts/${own}`,
        `adAccounts/${own}/%20`,
        `adAccounts/${own}/-`,
        `%20adAccounts/${own}`,
      ]) {
        const url = `https://api.linkedin.com/rest/${path}`;
        const request: WireRequest = { ...READS.linkedin.request, method: 'DELETE', url };
        const objects = { ids: [own], owned: async () => true };
        await isRefused(`${origin} ${path}`, () =>
          sendWire(inputOf(a, ownRow(a, 'linkedin', origin), { request, objects })),
        );
      }
    // A draft below it goes, with an own sign-in too.
    const url = `https://api.linkedin.com/rest/adAccounts/${own}/adCampaigns/55555`;
    const request: WireRequest = { ...READS.linkedin.request, method: 'DELETE', url };
    for (const origin of ORIGINS)
      await passes(origin, () =>
        sendWire(
          inputOf(a, ownRow(a, 'linkedin', origin), {
            request,
            objects: vouched(['55555'], ['55555']),
          }),
        ),
      );
  });
});

describe('a request that changes after it was checked', () => {
  it.each(CASES)(
    '$platform, $origin: what was checked is what is sent',
    async ({ platform, origin }) => {
      const mine = ownRow(a, platform, origin);
      const theirs = readOf(platform, b);
      const request = structuredClone(readOf(platform, a)) as {
        -readonly [K in keyof WireRequest]: WireRequest[K];
      };
      // The caller's own code writes B's request over it while the row, the objects or a slot is waited for.
      const objects = {
        ids: [],
        owned: async () => {
          Object.assign(request, theirs);
          Object.assign(request.headers, theirs.headers);
          return true;
        },
      };
      expect((await sendWire(inputOf(a, mine, { request, objects }))).kind).toBe('answered');
      expect(JSON.stringify(request)).toContain(b.account[platform]);
      const [sent] = world.api;
      const text = JSON.stringify([sent?.url, sent?.headers, sent?.body]);
      expect(text).toContain(a.account[platform]);
      expect(text).not.toContain(b.account[platform]);
    },
  );

  /** Runs `change` when every check has passed and the slot is taken: at the second look at the stop. */
  const atTheLastMoment = (change: () => void) => {
    let looks = 0;
    registerPlatformStop(async () => {
      looks += 1;
      if (looks === 2) change();
      return false;
    });
  };

  it.each(CASES)(
    '$platform, $origin: nor through what the caller’s functions are given',
    async ({ platform, origin }) => {
      const mine = ownRow(a, platform, origin);
      const theirs = readOf(platform, b);
      // `accountOf` keeps the request it was asked about, and writes B's over it at once or later.
      for (const when of ['at once', 'later'] as const) {
        world.reset();
        const kept: WireRequest[] = [];
        const overwrite = () => {
          for (const one of kept) {
            // The headers first, inside the object it was given: `assign` puts another in its place.
            Object.assign(one.headers, theirs.headers);
            Object.assign(one, theirs);
          }
        };
        const accountOf = (request: WireRequest) => {
          kept.push(request);
          if (when === 'at once') overwrite();
          return mine.externalId;
        };
        atTheLastMoment(overwrite);
        const answer = await sendWire(inputOf(a, mine, { accountOf }));
        expect(answer.kind, when).toBe('answered');
        expect(JSON.stringify(kept), when).toContain(b.account[platform]);
        const [sent] = world.api;
        const text = JSON.stringify([sent?.url, sent?.headers, sent?.body]);
        expect(text).toContain(a.account[platform]);
        expect(text).not.toContain(b.account[platform]);
      }
    },
  );

  it.each(ORIGINS)('microsoft, %s: nor through the bytes of a body', async (origin) => {
    const mine = ownRow(a, 'microsoft', origin);
    const request = readOf('microsoft', a);
    const said = (of: Party) => JSON.stringify({ AccountId: of.account.microsoft });
    // A `Buffer`, as `Buffer.from` makes one: its own `slice` is no copy.
    for (const body of [Buffer.from(said(a)), new Uint8Array(Buffer.from(said(a)))]) {
      world.reset();
      atTheLastMoment(() => body.set(Buffer.from(said(b))));
      const input = inputOf(a, mine, { request: { ...request, body } });
      expect((await sendWire(input)).kind).toBe('answered');
      expect(Buffer.from(body).toString()).toBe(said(b));
      expect(world.api[0]?.body).toBe(said(a));
    }
  });

  it.each(CASES)('$platform, $origin: nor the list of objects', async ({ platform, origin }) => {
    const named = SAMPLES[platform].find((s) => s.objects.length > 0 && s.kind === 'object');
    if (named === undefined) throw new Error('no sample with an object');
    const mine = ownRow(a, platform, origin);
    const text = JSON.stringify(named.request).replaceAll(named.account, mine.externalId);
    const row = { ...mine, parentExternalId: named.manager };
    // It was asked about none, says yes to that, and adds what the request names to its list.
    const objects = {
      ids: [] as string[],
      owned: async (_db: unknown, _id: string, ids: readonly string[]) => {
        (ids as string[]).push(...named.objects, ...named.identities);
        return true;
      },
    };
    await isRefused('added to the list', () =>
      sendWire(
        inputOf(a, mine, {
          account: { id: mine.id, load: async () => row },
          request: JSON.parse(text) as WireRequest,
          accountOf: () => (named.accountOf === null ? null : mine.externalId),
          objects,
        }),
      ),
    );
  });

  it('at our manager’s door neither', async () => {
    const s = PLATFORMS.flatMap((p) => SAMPLES[p]).find((one) => one.operation === 'moveBalance');
    if (s === undefined) throw new Error('no sample');
    const other = foreignId(String(s.target));
    const kept: { body?: unknown }[] = [];
    const answer = await sendManager({
      platform: s.platform,
      tenantId: a.tenantId,
      hosts: ADS_PLATFORMS[s.platform].hosts,
      request: s.request,
      accountOf: (request) => {
        kept.push(request);
        return s.accountOf as string;
      },
      target: {
        id: String(s.target),
        owned: async () => {
          for (const one of kept) one.body = String(one.body).replaceAll(String(s.target), other);
          return true;
        },
      },
    });
    expect(answer.kind).toBe('answered');
    expect(String(kept[0]?.body)).toContain(other);
    expect(world.api[0]?.body).toBe(s.request.body);
  });
});

describe('two processes', () => {
  /** The same transport a second time, with memory, pool and gate of its own. */
  async function secondProcess() {
    vi.resetModules();
    const transport = await import('../../src/advertising/transport/index.ts');
    const adapters = await import('../../src/adapters/egress.ts');
    const pacing = await import('../../src/advertising/transport/pacing.ts');
    adapters.setEgressForTests(world.gate());
    return { ...transport, scope: pacing.setPaceScopeForTests };
  }

  it('A and B at once, while the manager’s token is made anew: each gets its own answer', async () => {
    const second = await secondProcess();
    const scope = `${newId()}:`;
    setPaceScopeForTests(scope);
    second.scope(scope);
    await putManager('google', { endsInMs: 60_000 });
    const access = mark('fresh');
    world.onToken = async () => {
      await new Promise((done) => setTimeout(done, 200));
      return reply(200, { access_token: access, refresh_token: mark('next'), expires_in: 7200 });
    };
    // The platform answers with the account it was asked about.
    world.onApi = (req) => reply(200, { asked: /customers\/(\d+)/.exec(req.path)?.[1] });
    const all = [a, b, a, b].map(async (of, i) => {
      const send = i < 2 ? sendWire : second.sendWire;
      const answer = await send(inputOf(of, ownRow(of, 'google', 'managed')));
      if (answer.kind !== 'answered') throw new Error(JSON.stringify(answer));
      return [of.account.google, JSON.parse(Buffer.from(answer.response.body).toString()).asked];
    });
    for (const [own, asked] of await Promise.all(all)) expect(asked).toBe(own);
    expect([world.tokens.length, world.api.length]).toEqual([1, 4]);
  });

  it('a stop, a used-up share and an alarm of A, noted in one, hold A in both and B in none', async () => {
    const second = await secondProcess();
    const scope = `${newId()}:`;
    setPaceScopeForTests(scope);
    second.scope(scope);
    for (const platform of PLATFORMS) {
      const [mine, theirs] = [ownRow(a, platform, 'managed'), ownRow(b, platform, 'managed')];
      world.reset();
      world.onApi = (req) => {
        const text = JSON.stringify([req.url, req.headers, req.body]);
        return reply(text.includes(a.account[platform]) ? 429 : 200, {}, { 'retry-after': '90' });
      };
      expect(await sendWire(inputOf(a, mine))).toMatchObject({ response: { status: 429 } });
      for (const send of [sendWire, second.sendWire]) {
        expect(await send(inputOf(a, mine))).toMatchObject({ reason: 'paced' });
        expect(await send(inputOf(b, theirs))).toMatchObject({ response: { status: 200 } });
      }
      await second.noteRate({ platform, accountId: a.account[platform], retryAfterMs: 90_000 });
      expect(await sendWire(inputOf(b, theirs))).toMatchObject({ response: { status: 200 } });
      await second.sendWire(inputOf(a, mine, { request: readOf(platform, b) }));
    }
    expect(await alarmsOf(a.tenantId)).toEqual(byPlatform(() => 1));
    expect(await alarmsOf(b.tenantId)).toEqual({});
  }, 30_000);

  it('a crowd of A’s requests leaves B its share of the same second', async () => {
    const second = await secondProcess();
    const scope = `${newId()}:`;
    setPaceScopeForTests(scope);
    second.scope(scope);
    const normal = { priority: 'normal' as const };
    // Five a second for the whole app, one of them for one tenant.
    const crowd = Array.from({ length: 24 }, (_, i) =>
      (i % 2 ? sendWire : second.sendWire)(inputOf(a, ownRow(a, 'microsoft', 'managed'), normal)),
    );
    const ofB = await second.sendWire(inputOf(b, ownRow(b, 'microsoft', 'managed'), normal));
    expect(ofB.kind).toBe('answered');
    const ofA = await Promise.all(crowd);
    expect(ofA.filter((one) => one.kind === 'answered').length).toBeLessThanOrEqual(4);
    expect(ofA.some((one) => one.kind === 'not_sent' && one.reason === 'paced')).toBe(true);
  }, 30_000);
});

describe('what is counted for a tenant', () => {
  it('a paced call and an alarm of A change no count of B', async () => {
    const both = async (of: Party, other: Party) => {
      const row = ownRow(of, 'google', 'managed');
      expect((await sendWire(inputOf(of, row, { priority: 'normal' }))).kind).toBe('answered');
      const request = readOf('google', other);
      expect(await sendWire(inputOf(of, row, { request }))).toEqual(refused('wrong_account'));
    };
    const counts = ['platform.ads_alarms', 'platform.ads_pace_tenants'];
    // B has a row in both tables, so a change of it is seen as well as a new one.
    await both(b, a);
    const [ofA, ofB] = [await fingerprint(w.a), await fingerprint(w.b)];
    for (const name of counts) expect(ofB[name], name).toContain(b.tenantId);
    await both(a, b);
    expect(changed(ofB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect(changed(ofA, await fingerprint(w.a))).toEqual(expect.arrayContaining(counts));
  });
});

describe('what would hold everybody', () => {
  it('an account called * is no account: its 429 would stop the whole platform', async () => {
    for (const [platform, origin] of CASES.map((c) => [c.platform, c.origin] as const))
      for (const externalId of [
        '*',
        '',
        ' ',
        `${a.account[platform]}:`,
        'connection:1',
        'x'.repeat(101),
      ]) {
        const row = { ...ownRow(a, platform, origin), externalId };
        const account = { id: row.id, load: async () => row };
        const text = JSON.stringify(readOf(platform, a)).replaceAll(
          a.account[platform],
          externalId,
        );
        const request = JSON.parse(text) as WireRequest;
        await isRefused(`${platform} ${externalId}`, () =>
          sendWire(inputOf(a, row, { account, request })),
        );
      }
    expect((await sendWire(inputOf(b, ownRow(b, 'meta', 'managed')))).kind).toBe('answered');
  });

  it('A’s wait at our manager’s own calls is no wait of B’s account', async () => {
    await noteRate({ platform: 'meta', accountId: MANAGERS.meta, retryAfterMs: 90_000 });
    expect((await sendWire(inputOf(b, ownRow(b, 'meta', 'managed')))).kind).toBe('answered');
  });
});

describe('a platform that staff stop while a request is on its way', () => {
  it.each(CASES)(
    '$platform, $origin: neither the first try nor the repeat leaves',
    async ({ platform, origin }) => {
      let stopped = false;
      registerPlatformStop(async () => stopped);
      const mine = ownRow(a, platform, origin);
      const objects = {
        ids: [],
        owned: async () => {
          stopped = true;
          return true;
        },
      };
      const later = refused('platform_stopped', 60_000);
      expect(await sendWire(inputOf(a, mine, { objects }))).toEqual(later);
      nothingArrived('the first try');

      // The first try is refused with a 401, a new token is there, and staff stop the platform.
      stopped = false;
      if (origin === 'connected')
        await putTokens(a, String(mine.connectionId), {
          access: mark('a'),
          refresh: mark('r'),
          endsInMs: 3_600_000,
        });
      world.onApi = async () => {
        stopped = true;
        if (origin === 'managed') await putManager(platform);
        else
          await putTokens(a, String(mine.connectionId), {
            access: mark('a'),
            refresh: mark('r'),
            endsInMs: 3_600_000,
          });
        return reply(401);
      };
      expect(await sendWire(inputOf(a, mine))).toEqual(later);
      expect(world.api).toHaveLength(1);
    },
  );
});
