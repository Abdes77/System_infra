// Whose account and whose objects a finished request names (autobuild/SPEC.md Q41.417, step
// TADHS12), over the sample requests of `requests.ts`: each is accepted at the door it belongs to
// and refused at the tenant's when it belongs to another, and every swapped form is refused.
import { describe, expect, it } from 'vitest';
import {
  type AccountAnswer,
  type AccountIds,
  checkAccount,
  type NamedId,
  named,
} from '../../../src/advertising/transport/accounts.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { checkRequest } from '../../../src/advertising/transport/request.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { foreignId, SAMPLES, type Sample } from './requests.ts';

const PLATFORMS: BuiltAdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
const ALL = PLATFORMS.flatMap((p) => SAMPLES[p]);

type Door = 'tenant' | 'discovery' | 'manager';

/** Written from the orchestrator's ruling, not from the code: reads that name nothing at all. */
const LISTINGS = [
  /\/customers:listAccessibleCustomers$/,
  /\/v27\.0\/me\/(adaccounts|accounts)\?/,
  /\/User\/Query$/,
  /\/v1\.3\/bc\/get\/\?/,
  /\/rest\/(adAccounts|organizationAcls)\?/,
];
/**
 * Microsoft's search of accounts by the signed-in user names that user, so it is on no list of
 * reads that name nothing. Only the manager's table knows its path; the user's id is handed on.
 */
const byUser = (s: Sample) => s.kind === 'none' && s.request.url.endsWith('/Accounts/Search');

function doorOf(s: Sample): Door {
  if (s.kind === 'manager' || byUser(s)) return 'manager';
  return LISTINGS.some((path) => path.test(s.request.url)) ? 'discovery' : 'tenant';
}

const rowOf = (s: Sample): AccountIds => ({ externalId: s.account, parentExternalId: s.manager });
const idsOf = (s: Sample) => [...s.objects, ...s.identities];
const accountOf = (s: Sample) => (s.accountOf === 'throws' ? null : s.accountOf);

/** At the tenant's door, with everything the sample names given and owned. */
const atTenant = (s: Sample, request = s.request, row = rowOf(s)): AccountAnswer =>
  checkAccount({
    platform: s.platform,
    request,
    row,
    accountOf: accountOf(s),
    objects: { ids: idsOf(s), owned: true },
  });

const atManager = (s: Sample, request = s.request): AccountAnswer =>
  checkAccount({
    door: 'manager',
    platform: s.platform,
    request,
    manager: s.account,
    accountOf: accountOf(s),
  });

function atDoor(s: Sample, request = s.request): AccountAnswer {
  const door = doorOf(s);
  if (door === 'manager') return atManager(s, request);
  if (door === 'discovery') return checkAccount({ door, platform: s.platform, request });
  return atTenant(s, request);
}

/** What the transport does: the shape first, then the account; the manager's caller its target. */
function accepted(s: Sample, request: WireRequest): boolean {
  try {
    checkRequest(s.platform, ADS_PLATFORMS[s.platform].hosts, request);
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return false;
  }
  const answer = atDoor(s, request);
  if (!answer.ok) return false;
  const mine = [...idsOf(s), s.target, ...(byUser(s) ? ['3444444444'] : [])];
  return answer.open.every(({ id }) => mine.includes(id));
}

const label = (s: Sample) => `${s.operation} ${s.request.method} ${s.request.url}`;
const find = (platform: BuiltAdsPlatform, operation: string, url = ''): Sample => {
  const hit = SAMPLES[platform].find(
    (s) => s.operation === operation && s.request.url.includes(url),
  );
  if (!hit) throw new Error(`no sample ${platform} ${operation} ${url}`);
  return hit;
};
const reason = (answer: AccountAnswer) => (answer.ok ? 'ok' : answer.reason);

describe.each(PLATFORMS)('the samples of %s', (platform) => {
  it('are accepted at their own door, for their own account and objects', () => {
    for (const s of SAMPLES[platform]) {
      expect(accepted(s, s.request), `${label(s)}: ${reason(atDoor(s))}`).toBe(true);
    }
  });

  it('are refused at the tenant’s door when they belong to another', () => {
    const others = SAMPLES[platform].filter((s) => doorOf(s) !== 'tenant');
    expect(others.length).toBeGreaterThan(0);
    for (const s of others) {
      // For a tenant whose own account the call names, under our manager.
      const tenant = { externalId: s.target ?? '1212121212', parentExternalId: s.account };
      for (const row of [tenant, { ...tenant, parentExternalId: null }])
        for (const said of [null, row.externalId])
          for (const objects of [undefined, { ids: idsOf(s), owned: true }]) {
            const answer = checkAccount({
              platform,
              request: s.request,
              row,
              accountOf: said,
              ...(objects ? { objects } : {}),
            });
            expect(answer.ok, label(s)).toBe(false);
          }
      expect(atTenant(s).ok && doorOf(s) === 'discovery', label(s)).toBe(false);
    }
  });

  it('are refused at the doors of discovery and the manager when they are a tenant’s', () => {
    for (const s of SAMPLES[platform].filter((x) => doorOf(x) === 'tenant')) {
      expect(
        checkAccount({ door: 'discovery', platform, request: s.request }).ok,
        `discovery: ${label(s)}`,
      ).toBe(false);
      // Our manager is another account than the tenant's.
      const manager = '8888888888';
      const answer = checkAccount({
        door: 'manager',
        platform,
        request: s.request,
        manager,
        accountOf: null,
      });
      expect(answer.ok, `manager: ${label(s)}`).toBe(false);
    }
  });

  it('are refused in every swapped form', () => {
    const through: string[] = [];
    let forms = 0;
    for (const s of SAMPLES[platform])
      for (const swap of s.swapped) {
        forms += 1;
        if (accepted(s, swap.request)) through.push(`${label(s)}: ${swap.what}`);
      }
    expect(through).toEqual([]);
    expect(forms).toBeGreaterThan(500);
  });

  it('are refused for another account, whatever `accountOf` says', () => {
    for (const s of SAMPLES[platform].filter((x) => doorOf(x) === 'tenant')) {
      const names = named(platform, s.request).ids.some(({ role }) => role === 'account');
      if (!names) continue;
      const row = { externalId: foreignId(s.account), parentExternalId: s.manager };
      for (const said of [row.externalId, s.account, null]) {
        const objects = { ids: [...idsOf(s), s.account], owned: true };
        const answer = checkAccount({
          platform,
          request: s.request,
          row,
          accountOf: said,
          objects,
        });
        expect(answer.ok, label(s)).toBe(false);
      }
    }
  });

  it('are refused when an object is left out, or is not owned', () => {
    for (const s of SAMPLES[platform].filter((x) => doorOf(x) === 'tenant')) {
      const input = { platform, request: s.request, row: rowOf(s), accountOf: accountOf(s) };
      const ids = idsOf(s);
      expect(checkAccount({ ...input, objects: { ids, owned: false } }).ok, label(s)).toBe(false);
      for (const id of ids) {
        const rest = ids.filter((other) => other !== id);
        const answer = checkAccount({ ...input, objects: { ids: rest, owned: true } });
        expect(answer.ok, `${label(s)} without ${id}`).toBe(false);
      }
    }
  });

  it('name exactly the ids they say they name', () => {
    for (const s of SAMPLES[platform]) {
      const { ids, unreadable } = named(platform, s.request);
      expect(unreadable, label(s)).toBe(false);
      if (s.request.url.includes('/dms-uploads/')) {
        expect(ids, label(s)).toEqual([]);
        continue;
      }
      const seen = new Set(ids.map(({ id }) => id));
      for (const id of [...idsOf(s), ...(s.target ? [s.target] : [])])
        expect(seen, label(s)).toContain(id);
      const known = [...idsOf(s), s.account, s.manager, s.target, ...(byUser(s) ? [...seen] : [])];
      for (const id of seen) expect(known, label(s)).toContain(id);
    }
  });
});

describe('without `objects`', () => {
  const bare = (s: Sample, said = accountOf(s)) =>
    reason(
      checkAccount({ platform: s.platform, request: s.request, row: rowOf(s), accountOf: said }),
    );

  it('a request that names its account passes, unless it names an identity', () => {
    for (const s of ALL.filter((x) => doorOf(x) === 'tenant' && x.accountOf !== null)) {
      const child =
        s.platform === 'microsoft' &&
        s.request.url.includes('campaign.api') &&
        s.objects.length > 0;
      expect(bare(s), label(s)).toBe(s.identities.length > 0 || child ? 'objects_missing' : 'ok');
    }
  });

  it('a request that names objects only does not, nor an upload', () => {
    const only = ALL.filter((s) => doorOf(s) === 'tenant' && s.accountOf === null);
    for (const s of only.filter((x) => idsOf(x).length > 0))
      expect(bare(s), label(s)).toBe('no_account');
    const upload = find('linkedin', 'uploadImage');
    const empty = { ...upload, objects: [] };
    expect(reason(atTenant(empty))).toBe('no_account');
  });

  it('only the fixed reads name nothing', () => {
    const free = ALL.filter(
      (s) => s.accountOf === null && idsOf(s).length === 0 && bare(s) === 'ok',
    );
    expect([...new Set(free.map((s) => new URL(s.request.url).pathname))].sort()).toEqual([
      '/places/invented.zip',
      '/reports/invented-0001.zip',
      '/rest/adTargetingEntities',
      '/v27.0/search',
    ]);
    const search = find('meta', 'findTargets');
    const me = { ...search.request, url: search.request.url.replace('/search', '/me') };
    expect(atTenant(search, me).ok).toBe(true);
    for (const [from, to] of [
      ['/search', '/search/'],
      ['/search', '/me/'],
      ['/search', '/searchx'],
      ['/search', '/me/accounts'],
      ['v27.0', 'v26.0'],
    ] as const) {
      const url = search.request.url.replace(from, to);
      expect(atTenant(search, { ...search.request, url }).ok, url).toBe(false);
    }
    for (const s of free)
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const)
        expect(atTenant(s, { ...s.request, method }).ok, `${method} ${label(s)}`).toBe(false);
  });

  it('Meta’s object in the path needs `objects`, whatever account a member names', () => {
    const s = find('meta', 'setBudget');
    const url = `${s.request.url}&account_id=${s.account}`;
    const input = { platform: s.platform, request: { ...s.request, url }, row: rowOf(s) };
    expect(reason(checkAccount({ ...input, accountOf: s.account }))).toBe('objects_missing');
    const objects = { ids: s.objects, owned: true };
    expect(checkAccount({ ...input, accountOf: s.account, objects }).ok).toBe(true);
  });

  it('a changing request that names nothing stays refused, whatever objects are given', () => {
    const results = find('linkedin', 'sendResults');
    const request = { ...results.request, body: JSON.stringify({ elements: [] }) };
    expect(reason(atTenant(results, request))).toBe('names_nothing');
    expect(reason(atTenant({ ...results, accountOf: results.account }, request))).toBe(
      'names_nothing',
    );
  });

  it('a download carries no secret', () => {
    const s = find('microsoft', 'downloadReport');
    expect(atTenant(s, { ...s.request, secrets: ['oauthAccessToken'] }).ok).toBe(false);
  });
});

describe('manager fields', () => {
  it('Microsoft’s customer is the account’s own, not our manager’s', () => {
    const s = find('microsoft', 'setStatus');
    const ours = find('microsoft', 'createAccount').account;
    expect(atTenant(s).ok).toBe(true);
    const row = { externalId: s.account, parentExternalId: ours };
    expect(reason(atTenant(s, s.request, row))).toBe('other_manager');
    expect(reason(atTenant(s, s.request, { ...row, parentExternalId: null }))).toBe(
      'other_manager',
    );
  });

  it('a manager field of a row without a parent is refused, but Google’s own account', () => {
    const search = find('google', 'getAccount');
    const alone = { externalId: search.account, parentExternalId: null };
    expect(reason(atTenant(search, search.request, alone))).toBe('other_manager');
    const own = {
      ...search.request,
      headers: { ...search.request.headers, 'login-customer-id': search.account },
    };
    expect(atTenant(search, own, alone).ok).toBe(true);
    expect(reason(atTenant(search, own))).toBe('other_manager');
  });

  it('two tenants under one manager do not reach each other', () => {
    for (const s of ALL.filter((x) => doorOf(x) === 'tenant' && x.accountOf !== null)) {
      const other = { externalId: '6060606060', parentExternalId: s.manager };
      const answer = checkAccount({
        platform: s.platform,
        request: s.request,
        row: other,
        accountOf: other.externalId,
        objects: { ids: idsOf(s), owned: true },
      });
      expect(answer.ok, label(s)).toBe(false);
    }
  });
});

describe('a tenant’s door and calls of our manager', () => {
  const tenant = (s: Sample, change: Partial<WireRequest> = {}) =>
    reason(
      checkAccount({
        platform: s.platform,
        request: { ...s.request, ...change },
        row: { externalId: s.target ?? '', parentExternalId: s.account },
        accountOf: s.target ?? null,
        objects: { ids: [s.target ?? ''], owned: true },
      }),
    );

  it('refuses to move money or to close an account, though both are the tenant’s own', () => {
    const move = find('tiktok', 'moveBalance');
    const close = find('linkedin', 'closeAccount');
    for (const s of [move, close]) {
      expect(tenant(s)).toBe('manager_call');
      const { url } = s.request;
      for (const [what, other] of [
        ['a spare slash', url.replace(/\/$|$/, '//')],
        [
          'an encoded letter',
          url.replace('/bc/', '/b%63/').replace('/adAccounts/', '/adAccount%73/'),
        ],
        ['letter case', url.replace('/bc/', '/BC/').replace('/adAccounts/', '/adaccounts/')],
      ] as const)
        expect(tenant(s, { url: other }), what).not.toBe('ok');
    }
  });

  it('refuses a listing, also with the tenant’s own account written into it', () => {
    const member = { google: '', meta: 'account_id', microsoft: '', tiktok: 'advertiser_id' };
    for (const s of ALL.filter((x) => doorOf(x) === 'discovery')) {
      const row = { externalId: '1212121212', parentExternalId: null };
      const name = s.platform === 'linkedin' ? 'account' : member[s.platform];
      const joint = s.request.url.includes('?') ? '&' : '?';
      const url = name === '' ? s.request.url : `${s.request.url}${joint}${name}=1212121212`;
      const own = { 'login-customer-id': '1212121212', CustomerAccountId: '1212121212' };
      const request = { ...s.request, url, headers: { ...s.request.headers, ...own } };
      for (const objects of [undefined, { ids: ['1212121212'], owned: true }]) {
        const input = { platform: s.platform, request, row, accountOf: row.externalId };
        const answer = checkAccount({ ...input, ...(objects ? { objects } : {}) });
        expect(['not_listed', 'manager_call'], label(s)).toContain(reason(answer));
      }
    }
  });

  it('an unknown door is the tenant’s', () => {
    const s = find('microsoft', 'listAccounts', 'User/Query');
    const input = { door: 'staff', platform: s.platform, request: s.request, row: rowOf(s) };
    expect(checkAccount({ ...input, accountOf: null } as never).ok).toBe(false);
  });
});

describe('the door of discovery', () => {
  const check = (s: Sample, change: Partial<WireRequest> = {}) =>
    checkAccount({
      door: 'discovery',
      platform: s.platform,
      request: { ...s.request, ...change },
    }).ok;
  const listings = ALL.filter((s) => doorOf(s) === 'discovery');

  it('takes its fixed list, by method and exact path', () => {
    expect(listings).toHaveLength(8);
    for (const s of listings) {
      expect(check(s), label(s)).toBe(true);
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
        if (method !== s.request.method)
          expect(check(s, { method }), `${method} ${label(s)}`).toBe(false);
      const [path = '', query] = s.request.url.split('?');
      const tail = query === undefined ? '' : `?${query}`;
      for (const url of [
        `${path}/${tail}`,
        `${path}%2F${tail}`,
        `${path}/x${tail}`,
        `${path}/12345${tail}`,
      ])
        expect(check(s, { url }), url).toBe(false);
    }
  });

  it('takes nothing that names an account, an object or a user', () => {
    expect(check(find('google', 'listAccounts', 'googleAds:search'))).toBe(false);
    expect(check(find('microsoft', 'listAccounts', 'Accounts/Search'))).toBe(false);
    expect(check(find('meta', 'getAccount'))).toBe(false);
    const user = find('microsoft', 'listAccounts', 'User/Query');
    expect(check(user, { body: '{"UserId":"3444444444"}' })).toBe(false);
  });
});

describe('the door of our manager', () => {
  const open = (s: Sample, request = s.request) => {
    const answer = atManager(s, request);
    return answer.ok
      ? { ids: answer.open.map((x) => x.id), needs: answer.needsTarget }
      : answer.reason;
  };

  it('hands on the one id a call names beside the manager', () => {
    const table = ALL.filter((s) => s.kind === 'manager').map((s) => [
      `${s.platform} ${s.operation}`,
      open(s),
    ]);
    const none = { ids: [], needs: false };
    expect(Object.fromEntries(table)).toEqual({
      'google createAccount': none,
      'google findAccounts': none,
      'google closeAccount': none,
      'meta createAccount': none,
      'meta findAccounts': none,
      'meta requestIdentity': { ids: ['4444444444444441'], needs: true },
      'meta identityState': none,
      'microsoft createAccount': none,
      'microsoft findAccounts': none,
      'tiktok createAccount': none,
      'tiktok findAccounts': none,
      'tiktok readBalance': { ids: ['7111111111111111111'], needs: false },
      'tiktok moveBalance': { ids: ['7111111111111111111'], needs: true },
      'linkedin createAccount': { ids: ['544444444'], needs: false },
      'linkedin findAccounts': none,
      'linkedin requestIdentity': { ids: ['544444444', '544444444'], needs: true },
      'linkedin identityState': none,
      'linkedin closeAccount': { ids: ['511111111'], needs: true },
    });
    expect(open(find('microsoft', 'listAccounts', 'Accounts/Search'))).toEqual({
      ids: ['3444444444'],
      needs: false,
    });
  });

  it('refuses another manager, another method and a second id', () => {
    for (const s of ALL.filter((x) => x.kind === 'manager')) {
      const other = checkAccount({
        door: 'manager',
        platform: s.platform,
        request: s.request,
        manager: '',
        accountOf: null,
      });
      expect(other.ok, label(s)).toBe(false);
      expect(atManager(s, { ...s.request, method: 'DELETE' }).ok, label(s)).toBe(false);
    }
    const move = find('tiktok', 'moveBalance');
    const body = JSON.parse(String(move.request.body)) as object;
    const twice = { ...body, inner: { advertiser_id: '7999999999999999999' } };
    expect(open(move, { ...move.request, body: JSON.stringify(twice) })).toBe('other_object');
    // `accountOf` of a call that moves money must say our Business Center.
    const wrong = { ...move, accountOf: move.target ?? null };
    expect(open(wrong)).toBe('account_of');
  });
});

describe('what a request can hide', () => {
  const s = find('tiktok', 'setEndDay');
  const other = foreignId(s.account);
  const body = String(s.request.body);
  const refused = (change: Partial<WireRequest>, sample = s) =>
    expect(atTenant(sample, { ...sample.request, ...change }).ok).toBe(false);

  it('refuses a body it cannot read as one plain JSON text', () => {
    refused({ body: `advertiser_id=${s.account}` });
    refused({ body: `${body} ` });
    refused({ body: '' });
    refused({ body: new Uint8Array([0xff, 0xfe, 0x7b]) });
    refused({ body: body.replace(`"${s.account}"`, '71111111111111111110') });
    refused({ body: body.replace(`"${s.account}"`, 'true') });
    refused({ body: body.replace(s.account, '') });
    refused({ body: `${'['.repeat(200_000)}${']'.repeat(200_000)}` });
    const bytes = new TextEncoder().encode(body);
    expect(atTenant(s, { ...s.request, body: bytes }).ok).toBe(true);
  });

  it('reads a query as the platform does', () => {
    const list = find('tiktok', 'videoState');
    for (const name of ['advertiser_ids[0]', 'ADVERTISER_ID', 'advertiser%5Fid', '%ZZ'])
      refused({ url: `${list.request.url}&${name}=${other}` }, list);
    refused({ url: `${list.request.url}&advertiser_id` }, list);
  });

  it('reads the conditions of a filter', () => {
    const meta = find('meta', 'listObjects');
    const filter = (field: string, value: unknown) =>
      `${meta.request.url}&filtering=${encodeURIComponent(JSON.stringify([{ field, operator: 'IN', value }]))}`;
    refused({ url: filter('campaign.id', ['4999999999999999']) }, meta);
    expect(atTenant(meta, { ...meta.request, url: filter('name', '[mk1]') }).ok).toBe(true);
    const find1 = find('microsoft', 'findAccounts');
    const by = (Field: string, Value: string) => ({
      ...find1.request,
      body: JSON.stringify({ Predicates: [{ Field, Operator: 'Equals', Value }] }),
    });
    expect(atManager(find1, by('CustomerId', find1.account)).ok).toBe(true);
    expect(atManager(find1, by('CustomerId', '3999999999')).ok).toBe(false);
    expect(atManager(find1, by('AccountId', '3999999999')).ok).toBe(false);
  });

  it('does not take the words of an advertisement for ids', () => {
    const ad = find('google', 'createAd');
    const words = (text: string) => ({
      ...ad.request,
      body: String(ad.request.body).replace('"One"', JSON.stringify(text)),
    });
    for (const text of ['customers/clients', 'Call 2025550100', 'see customers/9999999999/x'])
      expect(atTenant(ad, words(text)).ok, text).toBe(true);
    const post = find('linkedin', 'createAd');
    const site = 'https://www.example.test/feed/urn:li:activity:12345678';
    const linked = String(post.request.body).replace(
      'https://shop.example.test/offer?ref=mk1',
      site,
    );
    expect(atTenant(post, { ...post.request, body: linked }).ok).toBe(true);
  });

  it('knows a constant of a platform from an object', () => {
    const create = find('google', 'createAdGroup');
    const ids = (path: string): NamedId[] =>
      [...named('google', { ...create.request, body: JSON.stringify({ x: path }) }).ids].slice(2);
    expect(ids(`customers/${create.account}/userInterests/80138`)).toEqual([
      { role: 'account', id: create.account, place: 'body' },
    ]);
    expect(ids(`customers/${create.account}/campaigns/-1`)).toHaveLength(1);
    expect(ids(`customers/${create.account}/adGroupAds/1~2`).map((x) => x.id)).toEqual([
      create.account,
      '1',
      '2',
    ]);
  });
});
