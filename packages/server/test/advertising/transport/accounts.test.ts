// Whose account and whose objects a finished request names (autobuild/SPEC.md Q41.417, step
// TADHS12), over the sample requests of `requests.ts`: each is accepted at the door it belongs to
// and refused at the tenant's when it belongs to another, and every swapped form is refused.
import { describe, expect, it } from 'vitest';
import {
  type AccountAnswer,
  type AccountIds,
  centersAsked,
  checkAccount,
  type NamedId,
  named,
} from '../../../src/advertising/transport/accounts.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { checkRequest, LINKEDIN_HEADERS } from '../../../src/advertising/transport/request.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { foreignId, SAMPLES, type Sample } from './requests.ts';

const PLATFORMS: BuiltAdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
const ALL = PLATFORMS.flatMap((p) => SAMPLES[p]);

type Door = 'tenant' | 'discovery' | 'manager';

/** Written from the wire specs, not from the code: what a sign-in can see before any row exists. */
const LISTINGS = [
  /\/customers:listAccessibleCustomers$/,
  /\/v27\.0\/me\/(adaccounts|accounts)\?/,
  /\/User\/Query$/,
  /\/Accounts\/Search$/,
  /\/v1\.3\/bc\/get\/\?/,
  /\/rest\/(adAccounts|organizationAcls)\?/,
];
/** Microsoft's search of accounts by the signed-in user: the sample does not list that user's id. */
const byUser = (s: Sample) => s.kind === 'none' && s.request.url.endsWith('/Accounts/Search');

function doorOf(s: Sample): Door {
  if (s.kind === 'manager') return 'manager';
  return LISTINGS.some((path) => path.test(s.request.url)) ? 'discovery' : 'tenant';
}

const rowOf = (s: Sample): AccountIds => ({ externalId: s.account, parentExternalId: s.manager });
const idsOf = (s: Sample) => [...s.objects, ...s.identities];
const accountOf = (s: Sample) => (s.accountOf === 'throws' ? null : s.accountOf);
/** What the caller must vouch for: TikTok's center of an identity is held against the row instead. */
const vouchedOf = (s: Sample) =>
  idsOf(s).filter((id) => s.platform !== 'tiktok' || id !== s.manager);
/** The samples ask with the row's own Business Center; `our Business Center` below says it is ours. */
const NO_CENTER = { ourCenter: null };

/** At the tenant's door, with everything the sample names given and owned. */
const atTenant = (s: Sample, request = s.request, row = rowOf(s)): AccountAnswer =>
  checkAccount({
    platform: s.platform,
    request,
    row,
    accountOf: accountOf(s),
    objects: { ids: idsOf(s), owned: true },
    ...NO_CENTER,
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
  if (door === 'discovery')
    return checkAccount({ door, platform: s.platform, request, ...NO_CENTER });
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
  const mine = [...idsOf(s), s.target];
  return answer.open.every(({ id }) => mine.includes(id));
}

/** The only swapped forms that pass: a read of discovery with a second account beside it. */
const SECOND_ACCOUNTS: Record<BuiltAdsPlatform, string[]> = {
  google: [],
  meta: [
    'listAccounts: a second account in a further query member account_id',
    'listIdentities: a second account in a further query member account_id',
  ],
  microsoft: ['listAccounts', 'listAccounts', 'findTargets'].flatMap((operation) => [
    `${operation}: a second account in a further body member AccountId`,
    `${operation}: a second account in a further header CustomerAccountId`,
  ]),
  tiktok: ['listAccounts: a second account in a further query member advertiser_id'],
  linkedin: [
    'listAccounts: a second account in a further query member account',
    'listIdentities: a second account in a further query member account',
  ],
};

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

  it('are refused at the door of the manager when they are a tenant’s', () => {
    for (const s of SAMPLES[platform].filter((x) => doorOf(x) === 'tenant')) {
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
        if (!accepted(s, swap.request)) continue;
        // Discovery compares no id: with a second account beside it the same read is still a read
        // of what the tenant's own connection may see, and no request for the tenant's door.
        const read = doorOf(s) === 'discovery' && swap.what.startsWith('a second account in');
        expect(read && !atTenant(s, swap.request).ok, `${label(s)}: ${swap.what}`).toBe(true);
        through.push(`${s.operation}: ${swap.what}`);
      }
    expect(through).toEqual(SECOND_ACCOUNTS[platform]);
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
          ...NO_CENTER,
        });
        expect(answer.ok, label(s)).toBe(false);
      }
    }
  });

  it('are refused when an object is left out, or is not owned', () => {
    for (const s of SAMPLES[platform].filter((x) => doorOf(x) === 'tenant')) {
      const input = {
        platform,
        request: s.request,
        row: rowOf(s),
        accountOf: accountOf(s),
        ...NO_CENTER,
      };
      const ids = vouchedOf(s);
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
      checkAccount({
        platform: s.platform,
        request: s.request,
        row: rowOf(s),
        accountOf: said,
        ...NO_CENTER,
      }),
    );

  it('a request that names its account passes, unless it names an identity', () => {
    for (const s of ALL.filter((x) => doorOf(x) === 'tenant' && x.accountOf !== null)) {
      const child =
        s.platform === 'microsoft' &&
        (s.request.url.includes('campaign.api') || s.request.method === 'PUT') &&
        s.objects.length > 0;
      const identity = vouchedOf(s).some((id) => s.identities.includes(id));
      expect(bare(s), label(s)).toBe(identity || child ? 'objects_missing' : 'ok');
    }
  });

  it('a request that names objects only does not, nor an upload', () => {
    const only = ALL.filter((s) => doorOf(s) === 'tenant' && s.accountOf === null);
    for (const s of only.filter((x) => idsOf(x).length > 0))
      expect(bare(s), label(s)).toBe('no_account');
    const upload = find('linkedin', 'uploadImage');
    // The picture stands in the address, so the ids the caller gives must hold it.
    for (const objects of [[], ['544444444'], ['C5600FAKE0000000002']])
      expect(reason(atTenant({ ...upload, objects }))).toBe('other_object');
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
    // `/me` would list what the token reaches, our manager's too.
    const asks = (fields: string) =>
      reason(atTenant(search, { ...me, url: `${me.url}&fields=${fields}` }));
    expect(asks('id,name')).toBe('ok');
    for (const fields of ['adaccounts', 'id%2Caccounts%7Bname%7D', 'businesses{id}', ''])
      expect(asks(fields), fields).toBe('not_listed');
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
        ...NO_CENTER,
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

  it('refuses to delete an account, and what lies in our Business Center', () => {
    const close = find('linkedin', 'closeAccount');
    for (const method of ['DELETE', 'PUT', 'PATCH'] as const)
      expect(tenant(close, { method, body: undefined }), method).toBe('manager_call');
    expect(tenant(close, { method: 'GET', headers: {}, body: undefined })).toBe('ok');
    const balance = find('tiktok', 'readBalance');
    const own = `advertiser_id=${balance.target}&bc_id=${balance.account}`;
    for (const path of [
      'advertiser/balance/get/',
      'advertiser/balance/get',
      'advertiser/Balance/get/',
      'advertiser/b%61lance/get/',
      'bc/asset/get/',
      'bc/asset/get',
      'bc/member/get/',
    ]) {
      const url = `https://business-api.tiktok.com/open_api/v1.3/${path}?${own}`;
      expect(tenant(balance, { url }), path).toBe('manager_call');
    }
  });

  it('refuses to delete a LinkedIn account at every door, however its address is written', () => {
    const own = '511111111';
    const urn = `urn%3Ali%3AsponsoredAccount%3A${own}`;
    const { headers, secrets } = find('linkedin', 'getAccount').request;
    for (const path of [
      `/rest/adAccounts/${own}`,
      `/rest/adAccounts/${own}/`,
      `/rest/adAccounts/${own}?account=${urn}`,
      `/rest//adAccounts//${own}`,
      `/rest/adaccounts/${own}`,
      `/rest/%61dAccounts/${own}`,
      `/rest/adAccounts/%35${own.slice(1)}`,
      `/rest/adAccounts/${urn}`,
      `/rest/adAccounts(${own})?account=${urn}`,
      `/rest/adAccounts?ids=List(${own})&account=${urn}`,
      `/rest/adAccounts?ids=List(${urn})`,
      `/v2/adAccounts/${own}`,
      `/v2/adAccountsV2/${own}?account=${urn}`,
      `/v2/adAccountsV2/${own}/?account=${urn}`,
      // What stands behind or before it means nothing to a server that trims, so the form decides.
      `/rest/adAccounts/${own}/%20`,
      `/rest/adAccounts/${own}/-`,
      `/rest/%20adAccounts/${own}`,
      `/rest/adAccounts%20/${own}`,
      `/rest/adAccounts/${own}/%09/%20`,
      `/rest/adAccounts/${own}/x`,
      `/rest/x/adAccounts/${own}`,
      `/rest/adAccounts/${own}/adCampaigns`,
      `/rest/adAccounts/${own}/adCampaigns/%20`,
      `/rest/adAccounts/${own}/adCampaigns/1234`,
    ])
      for (const kind of [undefined, 'DELETE']) {
        const request: WireRequest = {
          method: 'DELETE',
          url: `https://api.linkedin.com${path}`,
          headers: { ...headers, ...(kind === undefined ? {} : { 'X-RestLi-Method': kind }) },
          secrets,
        };
        const platform = 'linkedin';
        // An empty id is no id, a control sign no text: refused before any door looks at the address.
        const torn = path.includes('//') || path.includes('%09');
        checkRequest(platform, ADS_PLATFORMS[platform].hosts, request);
        const row = { externalId: own, parentExternalId: null };
        for (const accountOf of [own, null])
          for (const objects of [undefined, { ids: [own], owned: true }]) {
            const given = objects === undefined ? {} : { objects };
            const answer = checkAccount({ platform, request, row, accountOf, ...given });
            expect(reason(answer), path).toBe(torn ? 'unreadable' : 'manager_call');
          }
        expect(reason(checkAccount({ door: 'discovery', platform, request })), path).toBe(
          torn ? 'unreadable' : 'not_listed',
        );
        for (const manager of [own, find('linkedin', 'closeAccount').account])
          for (const accountOf of [own, manager, null]) {
            const answer = checkAccount({ door: 'manager', platform, request, manager, accountOf });
            expect(reason(answer), path).toBe(torn ? 'unreadable' : 'not_listed');
          }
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
  /** As the transport asks: the shape first, then this door. */
  const at = (s: Pick<Sample, 'platform' | 'request'>, change: Partial<WireRequest> = {}) => {
    const request = { ...s.request, ...change };
    try {
      checkRequest(s.platform, ADS_PLATFORMS[s.platform].hosts, request);
    } catch {
      return 'shape';
    }
    return reason(checkAccount({ door: 'discovery', platform: s.platform, request, ...NO_CENTER }));
  };
  const get = (platform: BuiltAdsPlatform, address: string) =>
    at({
      platform,
      request: {
        method: 'GET',
        url: `https://${address}`,
        // Without them no request of LinkedIn gets as far as its account.
        headers: platform === 'linkedin' ? LINKEDIN_HEADERS : {},
        secrets: [],
      },
    });
  const NEEDED = ['listAccounts', 'listIdentities', 'getAccount'];
  const needed = ALL.filter((s) => s.kind !== 'manager' && NEEDED.includes(s.operation));
  /** TikTok's list for our Business Center (TADT Q41.909): a tenant's discovery has no manager. */
  const ofOurs = (s: Sample) => s.request.url.includes('/advertiser/balance/get/');

  it.each(PLATFORMS)('takes what discovery and connecting need at %s (TADS Q41.1120)', (p) => {
    const mine = needed.filter((s) => s.platform === p);
    const operations = new Set(mine.map((s) => s.operation));
    // The wires of Google and Microsoft have no `listIdentities`.
    expect([...operations].sort()).toEqual(
      p === 'google' || p === 'microsoft' ? ['getAccount', 'listAccounts'] : [...NEEDED].sort(),
    );
    for (const s of mine) expect(at(s), label(s)).toBe(ofOurs(s) ? 'manager_call' : 'ok');
    // Whatever account it names: no row exists to compare with.
    const s = find(p, 'getAccount');
    const other = (text: string) => text.replaceAll(s.account, foreignId(s.account));
    const url = other(s.request.url);
    const body = s.request.body === undefined ? {} : { body: other(String(s.request.body)) };
    expect(at(s, { url, ...body })).toBe('ok');
  });

  it('takes no sample that changes something, and no POST beside its list', () => {
    const reads = [
      /\/v26\/customers\/\d+\/googleAds:search$/,
      /\/CustomerManagement\/v13\/(User\/Query|Accounts\/Search|Account\/Query)$/,
    ];
    let refused = 0;
    for (const s of ALL.filter((x) => x.request.method !== 'GET')) {
      if (s.request.method === 'POST' && reads.some((path) => path.test(s.request.url))) continue;
      refused += 1;
      expect(at(s), label(s)).not.toBe('ok');
    }
    expect(refused).toBeGreaterThan(80);
  });

  it('takes no other method, no override and no POST with a query', () => {
    for (const s of needed.filter((x) => !ofOurs(x))) {
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)
        if (method !== s.request.method)
          // A bare GET is a read of its own, wherever it goes.
          for (const body of [s.request.body, undefined, '{}'])
            if (method !== 'GET' || body !== undefined)
              expect(at(s, { method, body }), `${method} ${label(s)}`).not.toBe('ok');
      const { headers, url } = s.request;
      for (const name of ['X-HTTP-Method-Override', 'x-http-method', 'X-Method-Override'])
        for (const value of ['DELETE', 'POST', 'GET'])
          expect(at(s, { headers: { ...headers, [name]: value } })).toBe('shape');
      for (const value of ['DELETE', 'PARTIAL_UPDATE', 'BATCH_CREATE'])
        expect(at(s, { headers: { ...headers, 'X-RestLi-Method': value } })).toBe('shape');
      if (s.request.method === 'POST')
        for (const tail of ['?', '?x=1', '/', '%2F', '%2Fx', '/x', ':mutate'])
          expect(at(s, { url: `${url}${tail}` }), `${url}${tail}`).not.toBe('ok');
      else expect(at(s, { body: '{}' }), label(s)).not.toBe('ok');
    }
    const meta = find('meta', 'getAccount');
    for (const member of ['method=delete', 'METHOD=post', 'batch=%5B%5D', 'batch[0]=x'])
      expect(at(meta, { url: `${meta.request.url}&${member}` }), member).toBe('shape');
    const google = find('google', 'getAccount');
    for (const path of ['googleAds:mutate', 'googleAds:searchStream', 'campaigns:mutate']) {
      const url = google.request.url.replace('googleAds:search', path);
      expect(at(google, { url }), path).toBe('not_listed');
    }
  });

  it('takes no path of our manager but the six discovery needs itself', () => {
    const passes = ALL.filter((s) => s.kind === 'manager' && at(s) === 'ok');
    expect(passes.map((s) => `${s.platform} ${s.operation}`)).toEqual([
      // All `googleAds:search` of a customer.
      'google findAccounts',
      'google closeAccount',
      // The request of `listIdentities`; here no center is ours (`our Business Center` below).
      'tiktok listLinkedIdentities',
      // The requests of `listAccounts` and `listIdentities`.
      'linkedin findAccounts',
      'linkedin identityState',
    ]);
    // The other two: `getAccount` has the path of `closeAccount`, `listAccounts` of `findAccounts`.
    expect(at(find('linkedin', 'closeAccount'))).toBe('not_listed');
    expect(at(find('microsoft', 'findAccounts'))).toBe('manager_call');
    // With GET, and in every form a server may read the same way.
    const graph = 'graph.facebook.com/v27.0';
    const tiktok = 'business-api.tiktok.com/open_api/v1.3';
    for (const [platform, address] of [
      ['google', 'googleads.googleapis.com/v26/customers/2222222222:createCustomerClient'],
      ['google', 'googleads.googleapis.com/v26/customers/2222222222/googleAds:search'],
      ['meta', `${graph}/4222222222222222`],
      ['meta', `${graph}/4222222222222222/?fields=client_pages`],
      ['meta', `${graph}/%34222222222222222`],
      ['meta', `${graph}/4222222222222222/owned_ad_accounts`],
      ['meta', `${graph}/4222222222222222/owned_ad_accounts/`],
      ['meta', `${graph}//4222222222222222//owned_ad_accounts`],
      ['meta', `${graph}/4222222222222222/OWNED_ad_accounts`],
      ['meta', `${graph}/4222222222222222/%6Fwned_ad_accounts`],
      ['meta', `${graph}/4222222222222222/adaccount`],
      ['meta', `${graph}/4222222222222222/client_pages`],
      ['tiktok', `${tiktok}/advertiser/balance/get/?bc_id=7222222222222222222`],
      ['tiktok', `${tiktok}/advertiser/balance/get?bc_id=7222222222222222222`],
      ['tiktok', `${tiktok}/bc/transfer/`],
      ['tiktok', `${tiktok}/bc/advertiser/create/`],
      ['tiktok', `${tiktok}/bc/advertiser/disable/`],
      ['tiktok', `${tiktok}/bc/account/transaction/get/?bc_id=7222222222222222222`],
      ['tiktok', `${tiktok}/bc/industry/get/?lang=en`],
      ['linkedin', 'api.linkedin.com/rest/AdAccounts?q=search'],
      ['linkedin', 'api.linkedin.com/rest/adaccounts/511111111'],
    ] as const)
      expect(get(platform, address), address).toBe('manager_call');
    // Another version or host would be a second way to the same calls.
    for (const [platform, address] of [
      ['meta', 'graph.facebook.com/4222222222222222/owned_ad_accounts'],
      ['meta', 'graph.facebook.com/v26.0/4222222222222222/owned_ad_accounts'],
      ['meta', `${graph}/?ids=4222222222222222`],
      ['meta', `${graph}/owned_ad_accounts?IDS=4222222222222222`],
      ['google', 'googleads.googleapis.com/v25/customers:listAccessibleCustomers'],
      ['google', 'datamanager.googleapis.com/v1/x'],
      ['tiktok', 'business-api.tiktok.com/open_api/v1.2/bc/get/'],
      ['linkedin', 'api.linkedin.com/v2/adAccountsV2'],
      ['linkedin', 'www.linkedin.com/dms-uploads/C5600FAKE0000000001/uploaded-image/0'],
      ['microsoft', 'fakereports0001.blob.core.windows.net/x.zip'],
    ] as const)
      expect(get(platform, address), address).toBe('not_listed');
  });

  it('cannot read an upload address that names no picture, and neither can the other doors', () => {
    const url = 'https://www.linkedin.com/dms-uploads/x';
    expect(get('linkedin', 'www.linkedin.com/dms-uploads/x')).toBe('unreadable');
    const upload = find('linkedin', 'uploadImage');
    expect(reason(atTenant(upload))).toBe('ok');
    const asked = { ...upload.request, url };
    expect(at(upload, { url })).toBe('unreadable');
    expect(reason(atTenant(upload, asked))).toBe('unreadable');
    expect(reason(atManager(upload, asked))).toBe('unreadable');
  });

  it('takes Microsoft’s search of accounts by one user only', () => {
    const s = find('microsoft', 'listAccounts', 'Accounts/Search');
    const user = { Field: 'UserId', Operator: 'Equals', Value: '3444444444' };
    const by = (root: unknown) => at(s, { body: JSON.stringify(root) });
    expect(by({ Predicates: [user], PageInfo: { Index: 1, Size: 100 } })).toBe('ok');
    for (const root of [
      {},
      [],
      null,
      { Predicates: [] },
      { Predicates: null },
      { Predicates: user },
      { Predicates: [null] },
      { Predicates: [{ ...user, Field: 'CustomerId' }] },
      { Predicates: [{ ...user, Field: 'AccountName', Operator: 'Contains' }] },
      { Predicates: [{ ...user, Operator: 'NotEquals' }] },
      { Predicates: [{ ...user, Value: '' }] },
      { Predicates: [{ ...user, Value: 'x' }] },
      { Predicates: [{ ...user, field: 'CustomerId' }] },
      { Predicates: [user, { ...user, Field: 'CustomerId' }] },
      { Predicates: [user], predicates: [{ ...user, Field: 'CustomerId' }] },
      { predicates: [user] },
    ])
      expect(by(root), JSON.stringify(root)).not.toBe('ok');
    expect(at(s, { body: undefined })).toBe('manager_call');
  });

  it('gives nobody the token of a Page', () => {
    for (const address of [
      'me/accounts',
      'me/accounts/?limit=100',
      'me/accounts?fields=id,access_token',
      'me/accounts?fields=id%2Caccess%5Ftoken',
      'act_4111111111111111?fields=promote_pages%7Baccess_token%7D',
      'oauth/access_token?grant_type=fb_exchange_token',
    ])
      expect(get('meta', `graph.facebook.com/v27.0/${address}`), address).toBe('not_listed');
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
      'tiktok listTransfers': { ids: ['7111111111111111111'], needs: true },
      'tiktok closeAccount': { ids: ['7111111111111111111'], needs: true },
      'tiktok listTrades': none,
      'tiktok listLinkedIdentities': { ids: ['7111111111111111111'], needs: true },
      'linkedin createAccount': { ids: ['544444444'], needs: false },
      'linkedin findAccounts': none,
      'linkedin requestIdentity': { ids: ['544444444', '544444444'], needs: true },
      'linkedin identityState': none,
      'linkedin closeAccount': { ids: ['511111111'], needs: true },
    });
    // By a user it is a tenant's own discovery.
    expect(open(find('microsoft', 'listAccounts', 'Accounts/Search'))).toBe('other_object');
  });

  it('without a tenant takes the lists and the closings, and nothing beside them', () => {
    const alone = (s: Sample, request = s.request, accountOf = s.accountOf as string | null) =>
      checkAccount({
        door: 'manager',
        platform: s.platform,
        request,
        manager: s.account,
        accountOf,
        noTenant: true,
      });
    const calls = ALL.filter((s) => s.kind === 'manager');
    const label = (s: Sample) => `${s.platform} ${s.operation}`;
    expect(calls.filter((s) => alone(s).ok).map(label)).toEqual([
      'google findAccounts',
      // Google has no closing: its wire only reads our manager there.
      'google closeAccount',
      'meta findAccounts',
      'microsoft findAccounts',
      'tiktok findAccounts',
      'tiktok closeAccount',
      'tiktok listTrades',
      'linkedin findAccounts',
      'linkedin closeAccount',
    ]);
    // On the row of a list, but about one account.
    expect(alone(find('tiktok', 'readBalance'))).toEqual({ ok: false, reason: 'not_listed' });
  });

  it('LinkedIn: the closing says nothing but the end of the account', () => {
    const s = find('linkedin', 'closeAccount');
    const body = String(s.request.body);
    const bodies = [
      body.replace('PENDING_DELETION', 'ACTIVE'),
      body.replace('"status":', '"name":'),
      body.replace('{"status":', '{"name":"x","status":'),
      body.replace('{"patch":', '{"x":1,"patch":'),
      '{}',
      undefined,
    ];
    for (const noTenant of [true, false])
      for (const other of bodies) {
        expect(other).not.toBe(body);
        const request = { ...s.request, body: other } as WireRequest;
        const accountOf = s.accountOf as string;
        const { platform, account: manager } = s;
        const answer = checkAccount({
          door: 'manager',
          platform,
          request,
          manager,
          accountOf,
          noTenant,
        });
        expect(answer, String(other)).toEqual({ ok: false, reason: 'not_listed' });
      }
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

describe('TikTok’s four calls with a form of their own (Q41.1212)', () => {
  const T1 = '7111111111111111111';
  const T2 = foreignId(T1);
  const BC = '7222222222222222222';
  type Members = Record<string, unknown>;
  /** The sample with other members, written as the wire writes them. */
  const ask = (operation: string, members: Members, said?: string | null) => {
    const s = SAMPLES.tiktok.find((x) => x.operation === operation && x.kind === 'manager');
    if (s === undefined) throw new Error(`no sample ${operation}`);
    const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
    const query = Object.entries(members).map(([n, v]) => `${n}=${encodeURIComponent(text(v))}`);
    const { request } = s;
    return atManager(
      said === undefined ? s : { ...s, accountOf: said },
      request.method === 'GET'
        ? { ...request, url: `${request.url.split('?')[0]}?${query.join('&')}` }
        : { ...request, body: JSON.stringify(members) },
    );
  };
  const times = { start_time: '2026-11-30 00:00:00', end_time: '2026-12-23 23:59:59' };
  const pages = { page: '2', page_size: '50' };
  const transfers = (filtering: unknown, more: Members = {}) => ({
    bc_id: BC,
    filtering,
    ...pages,
    ...more,
  });
  const linked = {
    advertiser_id: T1,
    identity_type: 'BC_AUTH_TT',
    identity_authorized_bc_id: BC,
    ...pages,
  };
  const left = (from: Members, name: string) =>
    Object.fromEntries(Object.entries(from).filter(([n]) => n !== name));
  const fine = transfers({ account_ids: [T1], ...times });

  it('pass as the wire writes them, also a later page', () => {
    for (const answer of [
      ask('listTransfers', fine),
      ask('closeAccount', { bc_id: BC, advertiser_ids: [T1] }),
      ask('listLinkedIdentities', linked),
    ]) {
      expect(answer).toMatchObject({ ok: true, needsTarget: true, settled: true });
      expect(answer.ok && answer.open.map(({ id }) => id)).toEqual([T1]);
    }
    const trades = ask('listTrades', { lang: 'en' });
    expect(trades).toEqual({ ok: true, open: [], needsTarget: false, settled: true });
  });

  it.each<[string, Members]>([
    ['two accounts', transfers({ account_ids: [T1, T2], ...times })],
    ['the same account twice', transfers({ account_ids: [T1, T1], ...times })],
    ['no account in the list', transfers({ account_ids: [], ...times })],
    ['no list', transfers({ ...times })],
    ['no filter: the transfers of every tenant', left(fine, 'filtering')],
    ['the account as a number', transfers({ account_ids: [7111111], ...times })],
    ['the account without a list', transfers({ account_ids: T1, ...times })],
    ['a list in the list', transfers({ account_ids: [[T1]], ...times })],
    ['an object in the list', transfers({ account_ids: [{ account_ids: T1 }], ...times })],
    ['the list as text', transfers({ account_ids: JSON.stringify([T1]), ...times })],
    ['the filter in a list', transfers([{ account_ids: [T1], ...times }])],
    ['the filter one level deeper', transfers({ filtering: { account_ids: [T1] }, ...times })],
    ['the account under another name', transfers({ advertiser_ids: [T1], ...times })],
    ['the account under a name nobody knows', transfers({ accounts: [T1], ...times })],
    ['the account beside the filter', transfers(times, { account_ids: [T1] })],
    ['the account in the query alone', transfers(times, { advertiser_id: T1 })],
    ['another under a name nobody knows', transfers({ ...times, account_ids: [T1], payees: [T2] })],
    ['another beside the filter', { ...fine, account_id: T2 }],
    ['our center as the account', transfers({ account_ids: [BC], ...times })],
    ['no center', left(fine, 'bc_id')],
    ['another center', { ...fine, bc_id: foreignId(BC) }],
    ['a second center', { ...fine, child_bc_id: foreignId(BC) }],
  ])('the list of transfers is refused with %s', (_, members) => {
    expect(ask('listTransfers', members).ok).toBe(false);
  });

  it.each<[string, Members]>([
    ['two accounts', { bc_id: BC, advertiser_ids: [T1, T2] }],
    ['no account in the list', { bc_id: BC, advertiser_ids: [] }],
    ['no list', { bc_id: BC }],
    ['the account as a number', { bc_id: BC, advertiser_ids: [7111111] }],
    ['the account without a list', { bc_id: BC, advertiser_ids: T1 }],
    ['a list in the list', { bc_id: BC, advertiser_ids: [[T1]] }],
    ['the account under another name', { bc_id: BC, advertiser_id: T1 }],
    ['the name in other letters', { bc_id: BC, Advertiser_ids: [T1] }],
    ['the list one level deeper', { bc_id: BC, x: { advertiser_ids: [T1] } }],
    ['another account beside it', { bc_id: BC, advertiser_ids: [T1], account_id: T2 }],
    ['our center as the account', { bc_id: BC, advertiser_ids: [BC] }],
    ['our center beside the account', { bc_id: BC, advertiser_ids: [T1, BC] }],
    ['no center', { advertiser_ids: [T1] }],
    ['the center in a list', { bc_id: [BC], advertiser_ids: [T1] }],
  ])('the closing is refused with %s', (_, members) => {
    expect(ask('closeAccount', members).ok).toBe(false);
  });

  it.each<[string, Members]>([
    ...Object.keys(linked).map((n): [string, Members] => [`no ${n}`, left(linked, n)]),
    ['another account', { ...linked, advertiser_id: T2 }],
    ['the account in a list', { ...linked, advertiser_id: [T1] }],
    ['our center as the account', { ...linked, advertiser_id: BC }],
    ['two accounts', { ...linked, advertiser_ids: [T2] }],
    ['another center', { ...linked, identity_authorized_bc_id: foreignId(BC) }],
    ['our center under another name', { ...left(linked, 'identity_authorized_bc_id'), bc_id: BC }],
    ...['TT_USER', 'CUSTOMIZED_USER', 'AUTH_CODE', 'bc_auth_tt'].map((type): [string, Members] => [
      `the kind ${type}`,
      { ...linked, identity_type: type },
    ]),
    ['a second kind in a filter', { ...linked, filtering: { identity_type: 'TT_USER' } }],
  ])('the list of linked accounts is refused with %s', (_, members) => {
    expect(ask('listLinkedIdentities', members).ok).toBe(false);
  });

  it('are refused with a member twice, a query beside the body or a body beside the query', () => {
    for (const s of SAMPLES.tiktok.filter((x) => x.kind === 'manager').slice(-4)) {
      const { request } = s;
      const [path, query = ''] = request.url.split('?');
      const changes: Partial<WireRequest>[] =
        request.method === 'GET'
          ? [
              ...query.split('&').map((one) => ({ url: `${path}?${query}&${one}` })),
              { url: `${path}` },
              { body: '{}' },
              { body: JSON.stringify({ advertiser_id: T1 }) },
            ]
          : [
              { url: `${path}?advertiser_ids=%5B%22${T1}%22%5D` },
              { url: `${path}?` },
              { body: '' },
            ];
      for (const change of changes)
        expect(atManager(s, { ...request, ...change }).ok, JSON.stringify(change)).toBe(false);
      const { body: _, ...bare } = request;
      expect(atManager(s, bare).ok).toBe(request.method === 'GET');
    }
  });

  it('say whose `accountOf` they take: our center, nobody or the target', () => {
    const said = (operation: string, members: Members) =>
      [BC, T1, T2, null].filter((id) => ask(operation, members, id).ok);
    expect(said('listTransfers', fine)).toEqual([BC]);
    expect(said('closeAccount', { bc_id: BC, advertiser_ids: [T1] })).toEqual([BC]);
    expect(said('listTrades', { lang: 'en' })).toEqual([null]);
    expect(said('listLinkedIdentities', linked)).toEqual([T1]);
  });
});

describe('our Business Center at TikTok’s list of identities', () => {
  const list = find('tiktok', 'listIdentities', 'identity_authorized_bc_id');
  const ours = list.manager ?? '';
  const own = SAMPLES.tiktok.find((s) => s.manager !== ours) as Sample;
  const at = (url: string): WireRequest => ({ ...list.request, url });
  const doors = (request: WireRequest, given: { ourCenter?: string | null }, parent = ours) => {
    const row = { externalId: list.account, parentExternalId: parent };
    const objects = { ids: [ours, list.account], owned: true };
    const input = { platform: 'tiktok' as const, request, ...given };
    return [
      reason(checkAccount({ ...input, row, accountOf: list.account })),
      reason(checkAccount({ ...input, row, accountOf: list.account, objects })),
      reason(checkAccount({ ...input, door: 'discovery' })),
    ];
  };

  it('is refused at the doors of a tenant, whatever the parent of the row is', () => {
    for (const parent of [ours, foreignId(ours), ''])
      expect(doors(list.request, { ourCenter: ours }, parent)).toEqual(
        Array(3).fill('manager_call'),
      );
    // Our manager's table takes the list as `listLinkedIdentities` asks for it: this one has no page.
    const input = { door: 'manager', platform: 'tiktok', request: list.request } as const;
    expect(reason(checkAccount({ ...input, manager: ours, accountOf: null }))).toBe('not_listed');
  });

  it('is refused in every spelling of the address and of the center', () => {
    const { url } = list.request;
    for (const other of [
      url.replace('/get/', '/get'),
      url.replace('/get/', '/get//'),
      url.replace('/get/', '/get/%20'),
      url.replace('/get/', '/get/-'),
      url.replace('/identity/', '/Identity/'),
      url.replace('/identity/', '/%69dentity/'),
      url.replace('/identity/', '/%20identity/'),
      url.replace('/identity/', '//identity/'),
      url.replace('v1.3', 'v1.2'),
      url.replace('v1.3', 'v2.0'),
      url.replace('identity_authorized_bc_id', 'IDENTITY_authorized_bc_id'),
      url.replace('identity_authorized_bc_id', '%69dentity_authorized_bc_id'),
      url.replace('identity_authorized_bc_id', 'bc_id'),
      url.replace(ours, `%20${ours}`),
      url.replace(ours, `+${ours}`),
      url.replace(ours, `${ours}%20`),
      url.replace(ours, `0${ours}`),
      url.replace(ours, `${ours}.0`),
      url.replace(ours, `%2B${ours}`),
      url.replace(ours, `%37${ours.slice(1)}`),
      url.replace(ours, `%2537${ours.slice(1)}`),
      url.replace(ours, `${own.manager},${ours}`),
      url.replace(ours, encodeURIComponent(JSON.stringify([ours]))),
      url.replace(ours, encodeURIComponent(JSON.stringify(ours))),
      url.replace(ours, encodeURIComponent(JSON.stringify({ [ours]: 1 }))),
      url.replace(ours, '%5B%5D'),
      `${own.request.url}&identity_authorized_bc_id=${ours}`,
      `${url}&identity_authorized_bc_id=${own.manager}`,
      `${own.request.url}&filtering=${encodeURIComponent(JSON.stringify({ identity_authorized_bc_id: ours }))}`,
    ])
      for (const answer of doors(at(other), { ourCenter: ours })) {
        // An encoding in a second layer is not read at all.
        expect(['manager_call', 'unreadable'], other).toContain(answer);
      }
  });

  it('lets a tenant list the identities of its own center', () => {
    const parent = own.manager ?? '';
    for (const ourCenter of [ours, null])
      expect(doors(own.request, { ourCenter }, parent)).toEqual(['ok', 'ok', 'ok']);
    // And without a center, whoever asks: those of its own account.
    const plain = find('tiktok', 'listIdentities', 'TT_USER');
    expect(doors(plain.request, {})).toEqual(['ok', 'ok', 'ok']);
  });

  it('is refused with any center when nobody read which one is ours', () => {
    for (const s of [list, own])
      expect(doors(s.request, {}, s.manager ?? '')).toEqual(Array(3).fill('manager_call'));
    // Only there: elsewhere the row alone decides, and nobody needs to read it.
    const ad = SAMPLES.tiktok.find((s) => s.operation === 'createAd' && s.identities.length > 0);
    if (ad === undefined) throw new Error('no ad');
    expect(centersAsked('tiktok', list.request)).toContain(ours);
    expect(centersAsked('tiktok', ad.request)).toEqual([]);
    const answer = checkAccount({
      platform: 'tiktok',
      request: ad.request,
      row: rowOf(ad),
      accountOf: ad.account,
      objects: { ids: idsOf(ad), owned: true },
    });
    expect(answer.ok).toBe(true);
  });

  it('an identity’s center does not make a request one of that center itself', () => {
    const row = { externalId: ours, parentExternalId: ours };
    const assets = (member: string) =>
      at(`https://business-api.tiktok.com/open_api/v1.3/bc/asset/get/?${member}=${ours}`);
    const input = { platform: 'tiktok' as const, row, accountOf: null, ourCenter: null };
    expect(checkAccount({ ...input, request: assets('bc_id') }).ok).toBe(true);
    expect(reason(checkAccount({ ...input, request: assets('identity_authorized_bc_id') }))).toBe(
      'manager_call',
    );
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

  it('refuses a member that is written in brackets', () => {
    const meta = find('meta', 'createCampaign');
    for (const name of ['promoted_object[page_id]', 'promoted_object%5Bpage_id%5D', 'ids[]'])
      refused({ url: `${meta.request.url}&${name}=4999999999999999` }, meta);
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

  it('reads JSON that stands as a text in the body, at Meta and TikTok', () => {
    const meta = find('meta', 'createAdGroup');
    const inside = (value: unknown) => ({
      body: String(meta.request.body).replace(
        /"promoted_object":\{[^}]*\}/,
        `"promoted_object":${JSON.stringify(value)}`,
      ),
    });
    const [page = ''] = meta.identities;
    const own = JSON.stringify({ page_id: page });
    expect(atTenant(meta, { ...meta.request, ...inside(own) }).ok).toBe(true);
    refused(inside(JSON.stringify({ page_id: '4999999999999999' })), meta);
    refused(inside(own.replace(':', ': ')), meta);
    refused(inside(`{"page_id":"4999999999999999",${own.slice(1)}`), meta);
    // What a person writes may begin like JSON.
    for (const text of ['[mk1] New', '[1, 2]', '{ "a": }', '[]'])
      expect(
        atTenant(meta, {
          ...meta.request,
          body: String(meta.request.body).replace('"Invented [mk1]"', JSON.stringify(text)),
        }).ok,
        text,
      ).toBe(true);
    const report = find('tiktok', 'readFigures');
    const by = (ids: string[]) =>
      encodeURIComponent(
        JSON.stringify([{ field_name: 'campaign_ids', filter_value: JSON.stringify(ids) }]),
      );
    refused({ url: `${report.request.url}&filtering=${by(['7999999999999999999'])}` }, report);
  });

  it('refuses a semicolon that some servers take for the end of a member or a segment', () => {
    const list = find('tiktok', 'videoState');
    refused({ url: `${list.request.url}&x=1;advertiser_id=${other}` }, list);
    refused({ url: list.request.url.replace('/info/', '/info;x/') }, list);
    refused({ url: list.request.url.replace('/info/', '/info%3Bx/') }, list);
    expect(atTenant(list, { ...list.request, url: `${list.request.url}&x=1%3B2` }).ok).toBe(true);
  });

  it('says when a member holds an id that it does not know', () => {
    const strange = (platform: 'tiktok' | 'microsoft' | 'meta', inside: object) =>
      named(platform, {
        ...find(platform, platform === 'microsoft' ? 'setBudget' : 'createAdGroup').request,
        body: JSON.stringify(inside),
      }).strange;
    for (const inside of [{ library_id: '1' }, { a: [{ music_ids: [1] }] }, { id: '5' }])
      expect(strange('tiktok', inside), JSON.stringify(inside)).toBe(true);
    for (const inside of [{ bid: 5, valid: '1', paid: 1 }, { request_id: '1' }, { x_id: null }])
      expect(strange('tiktok', inside), JSON.stringify(inside)).toBe(false);
    for (const name of ['SharedListId', 'sharedlistids', 'TAGID', 'WebId'])
      expect(strange('microsoft', { [name]: '1' }), name).toBe(true);
    expect(strange('microsoft', { CpcBid: '1', UserIds: [{ x: 1 }] })).toBe(false);
    expect(strange('meta', { custom_audiences: [{ id: '1' }] })).toBe(true);
    expect(strange('meta', { flexible_spec: [{ interests: [{ id: '1' }] }] })).toBe(false);
  });

  it('takes TikTok’s button portfolio for an object, wherever it stands', () => {
    const ad = find('tiktok', 'setEndDay');
    const mine = '7333333333333333339';
    const other = foreignId(mine);
    const at = (inside: object, ids: string[] | null) => {
      const root = { ...(JSON.parse(String(ad.request.body)) as object), ...inside };
      return reason(
        checkAccount({
          platform: 'tiktok',
          request: { ...ad.request, body: JSON.stringify(root) },
          row: rowOf(ad),
          accountOf: ad.account,
          ...(ids === null ? {} : { objects: { ids: [...ad.objects, ...ids], owned: true } }),
        }),
      );
    };
    for (const place of [
      (id: string) => ({ call_to_action_id: id }),
      (id: string) => ({ Call_To_Action_ID: id }),
      (id: string) => ({ ad_configuration: { call_to_action_id: id } }),
      (id: string) => ({ ad_configuration: JSON.stringify({ call_to_action_id: id }) }),
      (id: string) => ({ creative_list: [{ creative_info: { call_to_action_id: [id] } }] }),
    ]) {
      expect(at(place(mine), [mine])).toBe('ok');
      expect(at(place(other), [mine])).toBe('other_object');
      expect(at(place(mine), [])).toBe('other_object');
    }
    expect(at({ call_to_action_id: 7333339 }, ['7333339'])).toBe('ok');
    expect(at({ call_to_action_id: 7333339 }, [mine])).toBe('other_object');
  });

  it('holds the center of a TikTok identity against the row’s parent, vouched for or not', () => {
    const s = find('tiktok', 'listIdentities', 'identity_authorized_bc_id');
    const bc = s.manager ?? '';
    expect(named('tiktok', s.request).ids).toContainEqual({
      role: 'manager',
      id: bc,
      place: 'query',
      ofIdentity: true,
    });
    const input = {
      platform: s.platform,
      request: s.request,
      accountOf: s.account,
      ...NO_CENTER,
    };
    const at = (parentExternalId: string | null, objects?: { ids: string[]; owned: true }) => {
      const row = { externalId: s.account, parentExternalId };
      return reason(checkAccount({ ...input, row, ...(objects ? { objects } : {}) }));
    };
    expect(at(bc)).toBe('ok');
    for (const parent of [foreignId(bc), null])
      for (const objects of [undefined, { ids: [bc], owned: true as const }])
        expect(at(parent, objects)).toBe('other_manager');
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
