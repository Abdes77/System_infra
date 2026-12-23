// How far a request under our manager may reach (`reach.ts`): everything the wires send for an
// account stays inside it, and every way from it to our business, our manager or our signed-in
// user is refused, although the request names no id but the own one.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAccount, named } from '../../../src/advertising/transport/accounts.ts';
import type { BuiltAdsPlatform } from '../../../src/advertising/transport/platforms.ts';
import { staysInAccount } from '../../../src/advertising/transport/reach.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES } from './requests.ts';
import { PLATFORMS, READS } from './support.ts';

const changed = (platform: BuiltAdsPlatform, change: Partial<WireRequest>): WireRequest => ({
  ...READS[platform].request,
  ...change,
});

/** Each is one the account check lets through: only this look stands before our credential. */
function refusedHere(platform: BuiltAdsPlatform, request: WireRequest): void {
  const { externalId } = READS[platform];
  const row = { externalId, parentExternalId: '99999' };
  const objects = { ids: ['55555'], owned: true };
  for (const accountOf of [externalId, null]) {
    const answer = checkAccount({ platform, request, row, accountOf, objects });
    expect(answer.ok, 'passes the account check').toBe(true);
  }
  expect(staysInAccount(platform, request, true)).toBe(false);
}

const PACKAGES = fileURLToPath(new URL('../../../../', import.meta.url));

/** A tenant's discovery, the calls of our own manager, and notifications: none is for a managed row. */
const NOT_FOR_A_ROW =
  /^(?:manager\.|(?:listAccounts|listIdentities|createAccount|findAccounts|requestIdentity|identityState|leadHook)\/)/;
/**
 * Two requests of the wires that a managed row may not send. Microsoft's asks for our user, and only
 * stands for a refusal of the wire itself; LinkedIn's would list the audiences of every tenant.
 */
const REFUSED = ['microsoft findTargets/build.json', 'linkedin findTargets/build-audience.json'];

/**
 * Every request the fixtures of a wire say it builds, by file name. A wire that is not on this
 * branch yet has none: its fixtures are proven here as soon as it is.
 */
function built(platform: BuiltAdsPlatform): [string, WireRequest][] {
  const root = join(PACKAGES, `ads-wire-${platform}`, 'test', 'fixtures');
  if (!existsSync(root)) return [];
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' });
  return files.sort().flatMap((file): [string, WireRequest][] => {
    if (!/\/build[^/]*\.json$/.test(file) || NOT_FOR_A_ROW.test(file)) return [];
    const { request } = JSON.parse(readFileSync(join(root, file), 'utf8'));
    // The wires write a body and a query as JSON values, each in its own way.
    const { json, body = json, query = {}, ...rest } = request;
    const members = Object.entries(query).map(
      ([name, v]) =>
        `${name}=${encodeURIComponent(typeof v === 'object' ? JSON.stringify(v) : String(v))}`,
    );
    const url = members.length === 0 ? request.url : `${request.url}?${members.join('&')}`;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return [[file, { headers: {}, ...rest, url, ...(body ? { body: text } : {}) }]];
  });
}

/** Our Business Center's own list of TikTok accounts: right for a tenant's center only. */
const listsCenter = ({ url }: WireRequest): boolean =>
  url.includes('/identity/get/') && url.includes('identity_authorized_bc_id=');

describe('what the wires send stays in the account', () => {
  it.each(PLATFORMS)('%s: every sample the account check takes', (platform) => {
    let taken = 0;
    for (const s of SAMPLES[platform]) {
      // The rows of a managed account: our manager itself has none.
      if (s.kind === 'manager' || s.account === s.manager) continue;
      const answer = checkAccount({
        platform,
        request: s.request,
        row: { externalId: s.account, parentExternalId: s.manager },
        accountOf: s.accountOf === 'throws' ? null : s.accountOf,
        objects: { ids: [...s.objects, ...s.identities], owned: true },
      });
      if (!answer.ok) continue;
      taken += 1;
      expect(staysInAccount(platform, s.request, true), `${s.operation} ${s.request.url}`).toBe(
        !listsCenter(s.request),
      );
    }
    expect(taken).toBeGreaterThan(20);
  });

  it.each(PLATFORMS)('%s: every request its wire really builds for an account', (platform) => {
    const requests = built(platform);
    if (platform === 'meta') expect(requests.length).toBeGreaterThan(50);
    for (const [file, request] of requests) {
      const known = !REFUSED.includes(`${platform} ${file}`);
      expect(named(platform, request).strange, file).toBe(false);
      expect(staysInAccount(platform, request, true), file).toBe(known);
    }
  });
});

describe('at every platform', () => {
  it.each(PLATFORMS)('%s: what stands beside the account must be vouched for', (platform) => {
    let seen = 0;
    for (const s of SAMPLES[platform]) {
      if (s.kind === 'manager' || s.objects.length + s.identities.length === 0) continue;
      if (listsCenter(s.request) || s.kind === 'upload') continue;
      seen += 1;
      expect(staysInAccount(platform, s.request, true), s.request.url).toBe(true);
      expect(staysInAccount(platform, s.request, false), s.request.url).toBe(false);
    }
    expect(seen).toBeGreaterThan(8);
  });

  it.each(PLATFORMS)('%s: a header that no wire sends', (platform) => {
    const { request } = READS[platform];
    expect(staysInAccount(platform, request, true)).toBe(true);
    for (const name of ['x-goog-user-project', 'cookie', 'X-Forwarded-Host', 'authorization'])
      refusedHere(platform, { ...request, headers: { ...request.headers, [name]: 'other' } });
  });

  it.each<[BuiltAdsPlatform, string, object]>([
    ['google', '/customers/1234567890/assets:mutate', { sharedSetId: '55555' }],
    ['meta', 'act_2345678901/ads', { product_set_id: '55555' }],
    ['meta', 'act_2345678901/adsets', { targeting: { custom_audiences: [{ id: '55555' }] } }],
    ['microsoft', 'Campaigns', { AccountId: '3456789012', SharedListIds: ['55555'] }],
    ['tiktok', 'smart_plus/ad/create/', { advertiser_id: '4567890123', library_id: '55555' }],
    ['linkedin', 'adAccounts/567890123/adCampaigns', { audienceId: 55555 }],
  ])('%s: a member that holds an id nobody here knows, %s %j', (platform, path, body) => {
    const root = {
      google: 'https://googleads.googleapis.com/v26',
      meta: 'https://graph.facebook.com/v27.0/',
      microsoft: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/',
      tiktok: 'https://business-api.tiktok.com/open_api/v1.3/',
      linkedin: 'https://api.linkedin.com/rest/',
    }[platform];
    const { headers } = READS[platform].request;
    const request = (inside: object): WireRequest =>
      changed(platform, {
        method: 'POST',
        url: `${root}${path}`,
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(inside),
      });
    refusedHere(platform, request(body));
    const { advertiser_id, AccountId } = body as Record<string, unknown>;
    expect(staysInAccount(platform, request({ advertiser_id, AccountId }), true)).toBe(true);
  });
});

describe('Meta', () => {
  const at = (tail: string) => ({ url: `https://graph.facebook.com/v27.0/${tail}` });
  const own = 'act_2345678901';
  const fields = (text: string) => at(`${own}?fields=${encodeURIComponent(text)}`);
  it.each([
    'business{owned_ad_accounts}',
    'name,business{id,client_ad_accounts{name}}',
    'business.fields(owned_ad_accounts)',
    'business.limit(5){name}',
    'campaigns{account{business{owned_ad_accounts}}}',
    'owner_business{id}',
    'agencies{owned_ad_accounts}',
    'agencies',
    'users',
    'id,assigned_users',
    'owned_ad_accounts',
    'client_ad_accounts',
    'shared_accounts,id',
    'adaccounts',
    'businesses',
    'creative{account{business{owned_ad_accounts}}}',
    'creative{object_story_spec,adaccounts}',
    'xcreative{id}',
    'creative{id}{business{owned_ad_accounts}}',
    '["business{owned_ad_accounts}"]',
    'name, business {owned_ad_accounts}',
    '',
  ])('fields=%s', (text) => refusedHere('meta', changed('meta', fields(text))));

  it.each([
    ['a second fields', `${own}?fields=id&fields=business%7Bowned_ad_accounts%7D`],
    ['fields in capitals', `${own}?FIELDS=business%7Bowned_ad_accounts%7D`],
    ['fields, encoded', `${own}?%66ields=business%7Bowned_ad_accounts%7D`],
    ['another object by id', `${own}?id=99999&fields=name`],
    ['a list of businesses', `${own}/agencies`],
    ['a list of people', `${own}/assigned_users?business=99999`],
    ['the path of a business', '55555/client_ad_accounts'],
    ['another version', `${own}?fields=id`.replace('act', '../v26.0/act').replace('../', '')],
    ['a third part', `${own}/campaigns/business`],
    ['an encoded edge', `${own}/%61gencies`],
  ])('%s', (_, tail) => {
    const url = tail.startsWith('v26.0') ? `https://graph.facebook.com/${tail}` : at(tail).url;
    refusedHere('meta', changed('meta', { url }));
  });

  it.each([
    ['tracking_specs', [{ 'action.type': ['offsite_conversion'], fb_pixel: ['4999999999999999'] }]],
    ['tracking_specs', [{ 'action.type': ['leadgen'], leadgen: [4999999999999999], page: ['1'] }]],
    ['targeting', { custom_audiences: ['4999999999999999'] }],
    ['targeting', { excluded_custom_audiences: [4999999999999999] }],
    ['targeting', { connections: ['4999999999999999'] }],
  ])(
    'an object under a member whose name does not say that it holds an id: %s %j',
    (name, value) => {
      const request = changed('meta', {
        method: 'POST',
        url: `https://graph.facebook.com/v27.0/${own}/adsets`,
        headers: { ...READS.meta.request.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ [name]: value }),
      });
      // Nobody vouched for it; and a caller that vouched for something else did not mean it.
      expect(staysInAccount('meta', request, false)).toBe(false);
      const row = { externalId: '2345678901', parentExternalId: null };
      const objects = { ids: ['1'], owned: true };
      expect(checkAccount({ platform: 'meta', request, row, accountOf: null, objects })).toEqual({
        ok: false,
        reason: 'other_object',
      });
    },
  );

  it.each([
    'search?type=user&q=Ann',
    'search?type=adaccount&q=shop',
    'search?type=adinterest&type=page&q=shop',
    'search?q=shop',
  ])('a search for something else than places and interests: %s', (tail) => {
    const request = changed('meta', at(tail));
    const row = { externalId: '2345678901', parentExternalId: null };
    const objects = { ids: [], owned: true };
    expect(checkAccount({ platform: 'meta', request, row, accountOf: null, objects }).ok).toBe(
      true,
    );
    expect(staysInAccount('meta', request, true)).toBe(false);
  });

  it('fields in the body of a change', () => {
    const post = (body: object) =>
      changed('meta', {
        ...at(`${own}/campaigns`),
        method: 'POST',
        body: JSON.stringify(body),
      });
    refusedHere('meta', post({ name: 'x', fields: 'account{business{owned_ad_accounts}}' }));
    refusedHere('meta', post({ fields: ['business{owned_ad_accounts}'] }));
    expect(staysInAccount('meta', post({ name: 'business{owned_ad_accounts}' }), true)).toBe(true);
  });
});

it('Meta: a picture copied from another account names that account', () => {
  const copy = (id: string) => {
    const request = changed('meta', {
      method: 'POST',
      url: 'https://graph.facebook.com/v27.0/act_2345678901/adimages',
      body: JSON.stringify({ copy_from: { source_account_id: id, hash: 'fakehash' } }),
    });
    const row = { externalId: '2345678901', parentExternalId: null };
    return checkAccount({ platform: 'meta', request, row, accountOf: row.externalId });
  };
  expect(copy('2345678901').ok).toBe(true);
  expect(copy('92345678901')).toEqual({ ok: false, reason: 'other_account' });
});

describe('Google', () => {
  const customer = 'https://googleads.googleapis.com/v26/customers/1234567890';
  it.each([
    'SELECT customer_client.id FROM customer_client',
    'SELECT customer_client.id, customer.id FROM CUSTOMER_CLIENT',
    'SELECT customer_client_link.client_customer FROM customer_client_link',
    'SELECT customer_manager_link.manager_customer FROM customer_manager_link',
    // Tables nobody has looked at, also as a field beside a known table.
    'SELECT customer_user_access.email_address FROM customer_user_access',
    'SELECT payments_account.name FROM payments_account',
    'SELECT campaign.id, customer_client.id FROM campaign',
    'SELECT campaign.id FROM campaign WHERE customer_client.id = 1',
    'SELECT campaign.id, customer_client .id FROM campaign',
    "SELECT campaign.id FROM campaign WHERE campaign.name = 'x' AND customer_client.id = 1",
    "SELECT campaign.id FROM campaign WHERE campaign.name = 'it\\'s' AND customer_client.id = 1",
    // A text that never ends could hide the rest.
    "SELECT campaign.id FROM campaign WHERE campaign.name = 'x",
    'SELECT campaign.id FROM campaign WHERE campaign.name = "x" AND customer_client.id = 1',
    'SELECT campaign.id FROM campaign FROM customer_client',
    ' SELECT campaign.id FROM campaign',
    'select campaign.id from campaign',
    '',
  ])('%s', (query) => {
    for (const tail of ['search', 'searchStream'])
      refusedHere(
        'google',
        changed('google', {
          url: `${customer}/googleAds:${tail}`,
          body: JSON.stringify({ query }),
        }),
      );
  });

  it('a read of what stands above the customer, a search without a text, another address', () => {
    const { headers, secrets } = READS.google.request;
    refusedHere('google', { method: 'GET', url: `${customer}/paymentsAccounts`, headers, secrets });
    refusedHere('google', changed('google', { body: '{}' }));
    refusedHere('google', changed('google', { body: '{"query":["x"]}' }));
    refusedHere(
      'google',
      changed('google', {
        url: 'https://googleads.googleapis.com/v25/customers:listAccessibleCustomers',
        body: '{"customerId":"1234567890"}',
      }),
    );
    refusedHere(
      'google',
      changed('google', {
        url: 'https://datamanager.googleapis.com/v1/accounts:search',
        body: '{"customerId":"1234567890"}',
      }),
    );
  });

  it('a text that holds a table’s name is no table', () => {
    const query =
      "SELECT campaign.id FROM campaign WHERE campaign.name = 'customer_client.id, it\\'s' LIMIT 1";
    const request = changed('google', { body: JSON.stringify({ query }) });
    expect(staysInAccount('google', request, true)).toBe(true);
  });

  it.each([
    ['the links to managers', `${customer}/customerManagerLinks:mutate`, { operations: [] }],
    ['the link moved', `${customer}/customerManagerLinks:moveManagerLink`, {}],
    ['the people of the account', `${customer}/customerUserAccessInvitations:mutate`, {}],
    ['a payment of our manager', `${customer}/billingSetups:mutate`, {}],
    ['the customer itself', customer, {}],
    ['an unknown call', `${customer}/googleAds:somethingNew`, {}],
    ['a known call further down', `${customer}/x/googleAds:mutate`, {}],
    [
      'an unknown change',
      `${customer}/googleAds:mutate`,
      { mutateOperations: [{ newOperation: {} }] },
    ],
    ['changes that are no list', `${customer}/googleAds:mutate`, { mutateOperations: {} }],
    [
      'a further member of a search',
      `${customer}/googleAds:search`,
      { query: 'SELECT campaign.id FROM campaign', searchSettings: {} },
    ],
  ])('%s', (_, url, body) =>
    refusedHere('google', changed('google', { url, body: JSON.stringify(body) })),
  );

  it('a name that holds the word is no table', () => {
    const body = JSON.stringify({ operations: [{ create: { name: 'customer_client' } }] });
    const request = changed('google', { url: `${customer}/assets:mutate`, body });
    expect(staysInAccount('google', request, true)).toBe(true);
  });
});

describe('Microsoft', () => {
  const client = 'https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13';
  const campaign = 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13';
  const report = 'https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport';
  const own = { AccountId: '3456789012' };
  it.each([
    ['the customers our user sees', `${client}/CustomersInfo/Query`, { TopN: 100 }],
    ['the same beside the own account', `${client}/CustomersInfo/Query`, own],
    ['the accounts our user sees', `${client}/AccountsInfo/Query`, {}],
    ['the search of customers', `${client}/Customers/Search`, {}],
    ['the links of accounts', `${client}/ClientLinks/Search`, {}],
    ['an account that is not named', `${client}/Account/Query`, { AccountId: null }],
    ['a report about every account', `${report}/Submit`, { ReportRequest: { Scope: {} } }],
    [
      'the same with the own account beside the scope',
      `${report}/Submit`,
      { ...own, ReportRequest: { Scope: { AccountIds: null } } },
    ],
    ['an empty scope', `${report}/Submit`, { ReportRequest: { Scope: { AccountIds: [] } } }],
    ['no scope', `${report}/Submit`, {}],
    ['another call of reports', `${report}/List`, {}],
    ['the accounts of a shared list', `${campaign}/SharedEntities/Query`, {}],
    ['an unknown call of campaigns', `${campaign}/AccountProperties/Query`, own],
    ['another version', campaign.replace('v13', 'v14').concat('/Campaigns/QueryByIds'), own],
    ['a query beside the body', `${campaign}/Campaigns/QueryByAccountId?x=1`, own],
  ])('%s', (_, url, body) =>
    refusedHere('microsoft', changed('microsoft', { url, body: JSON.stringify(body) })),
  );

  it('a call without the account in its header, or with a method nobody sends', () => {
    const { headers, ...rest } = READS.microsoft.request;
    const { customeraccountid: _, ...others } = headers;
    refusedHere('microsoft', { ...rest, headers: others });
    refusedHere('microsoft', changed('microsoft', { method: 'PATCH' }));
    refusedHere('microsoft', changed('microsoft', { method: 'DELETE' }));
  });

  it('a report by its id needs the caller’s word that it is the account’s', () => {
    const body = '{"ReportRequestId":"of-another-tenant"}';
    const request = changed('microsoft', { url: `${report}/Poll`, body });
    const row = { externalId: '3456789012', parentExternalId: null };
    const check = { platform: 'microsoft', request, row, accountOf: row.externalId } as const;
    // The account check takes it for the account in the header.
    expect(checkAccount(check).ok).toBe(true);
    expect(staysInAccount('microsoft', request, false)).toBe(false);
    const objects = { ids: ['mine'], owned: true };
    expect(checkAccount({ ...check, objects })).toEqual({ ok: false, reason: 'other_object' });
  });
});

describe('TikTok', () => {
  const api = 'https://business-api.tiktok.com/open_api';
  const own = 'advertiser_id=4567890123';
  it.each([
    ['the report of our center', `/v1.3/report/integrated/get/?${own}&bc_id=99999&report_type=BC`],
    ['the catalogs of our center', `/v1.3/catalog/get/?${own}&bc_id=99999`],
    ['who allowed our app', `/v1.3/oauth2/advertiser/get/?${own}`],
    ['our user', `/v1.3/user/info/?${own}`],
    ['another version', `/v1.2/campaign/get/?${own}`],
    ['an unknown list', `/v1.3/pixel/list/?${own}`],
    ['the audiences', `/v1.3/dmp/custom_audience/list/?${own}`],
    ['a known path without its slash', `/v1.3/campaign/get?${own}`],
    ['a known path in capitals', `/v1.3/Campaign/get/?${own}`],
    [
      'the report of our center, without its id',
      `/v1.3/report/integrated/get/?${own}&report_type=BC`,
    ],
    [
      'the report type twice',
      `/v1.3/report/integrated/get/?${own}&report_type=BASIC&report_type=BC`,
    ],
    ['identities without a type', `/v1.3/identity/get/?${own}`],
    ['identities of single posts', `/v1.3/identity/get/?${own}&identity_type=AUTH_CODE`],
    ['identities of centers', `/v1.3/identity/get/?${own}&identity_type=BC_AUTH_TT`],
    ['a change by GET', `/v1.3/smart_plus/campaign/update/?${own}`],
  ])('%s', (_, tail) => refusedHere('tiktok', changed('tiktok', { url: `${api}${tail}` })));

  it('the TikTok accounts of our center, for whoever asks: they are those of every tenant', () => {
    const center = '99999';
    const row = { externalId: '4567890123', parentExternalId: center };
    const objects = { ids: [center], owned: true };
    for (const type of ['BC_AUTH_TT', 'TT_USER']) {
      const url = `${api}/v1.3/identity/get/?${own}&identity_type=${type}&identity_authorized_bc_id=${center}`;
      const request = changed('tiktok', { url });
      const check = { platform: 'tiktok', request, row, accountOf: null, objects } as const;
      expect(checkAccount(check).ok).toBe(true);
      expect(staysInAccount('tiktok', request, true)).toBe(false);
    }
    const url = `${api}/v1.3/identity/get/?${own}&identity_type=CUSTOMIZED_USER`;
    expect(staysInAccount('tiktok', changed('tiktok', { url }), true)).toBe(true);
  });
});

describe('LinkedIn', () => {
  const api = 'https://api.linkedin.com';
  const own = 'urn%3Ali%3AsponsoredAccount%3A567890123';
  it.each([
    ['the accounts of our member', `/rest/adAccountUsers?q=authenticatedUser&account=${own}`],
    ['the older API', `/v2/adAccountsV2?q=search&account=${own}`],
    ['the people of the account', '/rest/adAccounts/567890123/adAccountUsers'],
    ['a projection', '/rest/adAccounts/567890123?projection=(id,reference~(name))'],
    ['a decoration', '/rest/adAccounts/567890123?decoration=(reference~)'],
    ['a decorated field', '/rest/adAccounts/567890123?fields=id,reference~(name)'],
    [
      'the audiences our member sees',
      `/rest/adTargetingEntities?q=typeahead&facet=urn%3Ali%3AadTargetingFacet%3AaudienceMatchingSegments&query=x&account=${own}`,
    ],
    ['words of no facet', `/rest/adTargetingEntities?q=typeahead&query=x&account=${own}`],
    [
      'words of two facets',
      `/rest/adTargetingEntities?q=typeahead&facet=urn%3Ali%3AadTargetingFacet%3Alocations&facet=urn%3Ali%3AadTargetingFacet%3AdynamicSegments&account=${own}`,
    ],
  ])('%s', (_, tail) => refusedHere('linkedin', changed('linkedin', { url: `${api}${tail}` })));
});
