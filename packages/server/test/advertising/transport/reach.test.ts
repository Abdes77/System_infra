// How far a request under our manager may reach (`reach.ts`): everything the wires send for an
// account stays inside it, and every way from it to our business, our manager or our signed-in
// user is refused, although the request names no id but the own one.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { checkAccount, named } from '../../../src/advertising/transport/accounts.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { staysInAccount } from '../../../src/advertising/transport/reach.ts';
import { checkRequest } from '../../../src/advertising/transport/request.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES } from './requests.ts';
import { PLATFORMS, READS } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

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
 * Three requests of the wires that a managed row may not send. Microsoft's asks for our user, and only
 * stands for a refusal of the wire itself; LinkedIn's first would list the audiences of every tenant,
 * and its second names any Page there is: a tenant's own sign-in sends that one, through discovery.
 */
const REFUSED = [
  'microsoft findTargets/build.json',
  'linkedin findTargets/build-audience.json',
  'linkedin pageNames/build.json',
];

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

/** TikTok's list of identities: with our token it names those of every tenant, of whatever kind. */
const listsIdentities = ({ url }: WireRequest): boolean => url.includes('/identity/get/');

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
        ourCenter: null,
      });
      if (!answer.ok) continue;
      taken += 1;
      expect(staysInAccount(platform, s.request, true), `${s.operation} ${s.request.url}`).toBe(
        !listsIdentities(s.request),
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
      if (listsIdentities(s.request) || s.kind === 'upload') continue;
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

  describe('the insertion orders of an account', () => {
    const billing = 'https://clientcenter.api.bingads.microsoft.com/CustomerBilling/v13';
    const account = '3456789012';
    const { customeraccountid: _, ...headers } = READS.microsoft.request.headers;
    const call = (method: WireRequest['method'], path: string, body: object): WireRequest =>
      changed('microsoft', {
        method,
        url: `${billing}/${path}`,
        headers,
        body: JSON.stringify(body),
      });
    const row = { externalId: account, parentExternalId: null };
    const refusedBy = (request: WireRequest, ids: string[] | null = ['55555']): string => {
      const objects = ids === null ? {} : { objects: { ids, owned: true } };
      const check = { platform: 'microsoft', request, row } as const;
      // Whatever the wire's `accountOf` says of it.
      const answers = [account, null].map((accountOf) =>
        checkAccount({ ...check, accountOf, ...objects }),
      );
      const [bad] = answers.filter((answer) => !answer.ok);
      if (bad !== undefined && !bad.ok) return bad.reason;
      return staysInAccount('microsoft', request, ids !== null) ? '' : 'reach';
    };

    it('a search: of the own account alone', () => {
      const own = { Field: 'AccountId', Operator: 'Equals', Value: account };
      const search = (body: object) => call('POST', 'InsertionOrders/Search', body);
      const more = {
        Ordering: [{ Field: 'Id', Order: 'Ascending' }],
        PageInfo: { Index: 0, Size: 100 },
      };
      for (const ids of [null, ['55555']]) {
        expect(refusedBy(search({ Predicates: [own], ...more }), ids)).toBe('');
        expect(refusedBy(search({ Predicates: [own] }), ids)).toBe('');
      }
      expect(refusedBy(search({ Predicates: [{ ...own, Value: '93456789012' }] }))).toBe(
        'other_account',
      );
      for (const body of [
        {},
        more,
        { Predicates: [] },
        { Predicates: null },
        { Predicates: own },
        { Predicates: [[own]] },
        { Predicates: [own, own] },
        { Predicates: [own, { Field: 'InsertionOrderId', Operator: 'Equals', Value: '55555' }] },
        { Predicates: [{ Field: 'Name', Operator: 'Contains', Value: 'x' }] },
        { Predicates: [{ Field: 'Name', Operator: 'Contains', Value: 'x' }], AccountId: account },
        { Predicates: [{ ...own, Operator: 'NotEquals' }] },
        { Predicates: [{ ...own, Operator: 'GreaterThan' }] },
        { Predicates: [{ ...own, Field: 'accountid' }] },
        { Predicates: [{ Field: 'AccountId', Value: account }] },
        { Predicates: [{ Field: 'AccountId', Operator: 'Equals' }], AccountId: account },
        { Predicates: [{ ...own, Value: [account] }] },
        { Predicates: [{ ...own, field: 'Name' }] },
        { Predicates: [own], predicates: [] },
        { predicates: [own] },
        { Predicates: [own], AccountId: account },
        { Predicates: [own], ReturnAdditionalFields: 'x' },
      ])
        expect(refusedBy(search(body)), JSON.stringify(body)).not.toBe('');
      // Nor with another method, path or a query.
      const right = { Predicates: [own] };
      expect(refusedBy(call('PUT', 'InsertionOrders/Search', right))).toBe('reach');
      for (const path of ['InsertionOrders/search', 'InsertionOrders/Search/', 'InsertionOrders'])
        expect(refusedBy(call('POST', path, right)), path).toBe('reach');
      expect(refusedBy(call('POST', 'InsertionOrders/Search?x=1', right))).toBe('reach');
    });

    const made = {
      AccountId: account,
      Name: 'x',
      SpendCapAmount: 100,
      StartDate: '2026-12-20T00:00:00Z',
      EndDate: '2027-01-20T00:00:00Z',
    };
    it('a new one: with the own account inside it, and nothing beside it', () => {
      const add = (body: object) => call('POST', 'InsertionOrder', body);
      const { AccountId: _own, ...nobodys } = made;
      for (const ids of [null, ['55555']])
        expect(refusedBy(add({ InsertionOrder: made }), ids)).toBe('');
      const foreign = { ...made, AccountId: '93456789012' };
      expect(refusedBy(add({ InsertionOrder: foreign }))).toBe('other_account');
      expect(refusedBy(add({ AccountId: account, InsertionOrder: foreign }))).toBe('other_account');
      expect(refusedBy(add({ InsertionOrder: made, x: foreign }))).toBe('other_account');
      for (const body of [
        {},
        { InsertionOrder: null },
        { InsertionOrder: nobodys },
        { AccountId: account, InsertionOrder: nobodys },
        { AccountId: account, InsertionOrder: made },
        { InsertionOrder: { ...nobodys, AccountId: null } },
        { InsertionOrder: { ...nobodys, accountId: account } },
        { InsertionOrder: { ...made, accountId: account } },
        { InsertionOrder: [made] },
        { InsertionOrder: [made, made] },
        { InsertionOrder: made, insertionOrder: made },
        { InsertionOrder: made, InsertionOrders: [made] },
        { insertionOrder: made },
        { InsertionOrder: { ...made, Id: '55555' } },
        { InsertionOrder: { ...made, PaymentMethodId: '55555' } },
        { InsertionOrder: { ...made, PendingChanges: made } },
        { InsertionOrder: { ...made, InsertionOrder: made } },
      ])
        expect(refusedBy(add(body)), JSON.stringify(body)).not.toBe('');
    });

    it('a changed one: vouched for at both doors, and with the members of the wire', () => {
      const change = (body: object) => call('PUT', 'InsertionOrder', body);
      const id = { AccountId: account, Id: '55555' };
      const PendingChanges = { SpendCapAmount: 150, EndDate: '2027-02-20T00:00:00Z' };
      for (const order of [
        { ...id, PendingChanges },
        { ...id, Status: 'Canceled' },
      ]) {
        const request = change({ InsertionOrder: order });
        expect(refusedBy(request)).toBe('');
        expect(refusedBy(request, null)).toBe('objects_missing');
        expect(staysInAccount('microsoft', request, false)).toBe(false);
        expect(refusedBy(request, ['66666'])).toBe('other_object');
        const foreign = { ...order, AccountId: '93456789012' };
        expect(refusedBy(change({ InsertionOrder: foreign }))).toBe('other_account');
        for (const method of ['POST', 'PATCH', 'DELETE'] as const)
          expect(refusedBy(call(method, 'InsertionOrder', { InsertionOrder: order }))).toBe(
            'reach',
          );
      }
      const { Id: __, ...noId } = id;
      for (const body of [
        { InsertionOrder: id },
        { InsertionOrder: { ...noId, Status: 'Canceled' } },
        { InsertionOrder: { Id: '55555', Status: 'Canceled' } },
        { AccountId: account, InsertionOrder: { Id: '55555', Status: 'Canceled' } },
        { Id: '55555', InsertionOrder: { ...noId, Status: 'Canceled' } },
        { InsertionOrder: { ...id, Status: 'Active' } },
        { InsertionOrder: { ...id, Status: 'Canceled', PendingChanges } },
        { InsertionOrder: { ...id, PendingChanges: { ...PendingChanges, Id: '55555' } } },
        { InsertionOrder: { ...id, PendingChanges: [PendingChanges] } },
        { InsertionOrder: { ...id, PendingChanges, SpendCapAmount: 1 } },
        { InsertionOrder: { ...id, Status: 'Canceled' }, x: { Id: '55555' } },
        { InsertionOrder: [{ ...id, Status: 'Canceled' }] },
      ])
        expect(refusedBy(change(body)), JSON.stringify(body)).not.toBe('');
      // Without an id that anybody read, or at another spelling of the path, it still needs the word.
      const nobody = { InsertionOrder: { ...noId, Status: 'Canceled' } };
      for (const path of ['InsertionOrder', 'insertionorder/', 'InsertionOrder/%20'])
        expect(refusedBy(call('PUT', path, nobody), null), path).toBe('objects_missing');
    });

    it('nothing else of the billing service', () => {
      for (const path of ['BillingDocumentsInfo/Query', 'AccountMonthlySpend/Query', 'Coupons'])
        for (const method of ['GET', 'POST', 'PUT'] as const)
          expect(refusedBy(call(method, path, { AccountId: account })), path).toBe('reach');
      const other = call('POST', 'InsertionOrder', { InsertionOrder: made });
      const url = other.url.replace('v13', 'v12');
      expect(refusedBy({ ...other, url })).toBe('reach');
      const host = other.url.replace('clientcenter.', 'campaign.');
      expect(refusedBy({ ...other, url: host })).toBe('reach');
    });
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
      // The account check knows our center from our manager's row; this look needs no row.
      expect(checkAccount({ ...check, ourCenter: null }).ok).toBe(true);
      expect(checkAccount({ ...check, ourCenter: center })).toEqual({
        ok: false,
        reason: 'manager_call',
      });
      expect(staysInAccount('tiktok', request, true)).toBe(false);
    }
    // Nor a kind that names no center: the token is ours, so are the accounts it may see.
    for (const type of ['TT_USER', 'CUSTOMIZED_USER']) {
      const url = `${api}/v1.3/identity/get/?${own}&identity_type=${type}`;
      const request = changed('tiktok', { url });
      refusedHere('tiktok', request);
      expect(staysInAccount('tiktok', request, false)).toBe(false);
    }
  });

  it.each(['bc_id', 'identity_authorized_bc_id'])('%s in the query of any request', (member) => {
    for (const s of SAMPLES.tiktok.filter((x) => x.kind !== 'manager' && x.account !== x.manager)) {
      const joint = s.request.url.includes('?') ? '&' : '?';
      const encoded = member.replace('bc', '%62c');
      for (const more of [
        `${member}=${s.manager}`,
        `${member}=`,
        `${member}=%5B%5D`,
        `${member}=%7B%7D`,
        `${encoded}=%5B%5D`,
        `${member.toUpperCase()}=%5B%5D`,
      ]) {
        const request = { ...s.request, url: `${s.request.url}${joint}${more}` };
        expect(staysInAccount('tiktok', request, true), request.url).toBe(false);
      }
    }
  });

  describe('an ad under a TikTok account that is linked to our center', () => {
    const center = '99999';
    const row = { externalId: '4567890123', parentExternalId: center };
    const create = `${api}/v1.3/smart_plus/ad/create/`;
    const linked = {
      identity_type: 'BC_AUTH_TT',
      identity_id: '55555',
      identity_authorized_bc_id: center,
    };
    const video = (info: object) => ({ creative_info: { ad_format: 'SINGLE_VIDEO', ...info } });
    const post = (inside: object, url = create): WireRequest =>
      changed('tiktok', {
        method: 'POST',
        url,
        headers: { ...READS.tiktok.request.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ advertiser_id: row.externalId, ...inside }),
      });
    /** The two looks in their order; `''` when both let it pass. */
    const refusedBy = (request: WireRequest, ids: string[] | null = ['55555']): string => {
      const objects = ids === null ? {} : { objects: { ids, owned: true } };
      const check = { platform: 'tiktok', request, row, accountOf: row.externalId } as const;
      const answer = checkAccount({ ...check, ...objects, ourCenter: center });
      if (!answer.ok) return answer.reason;
      return staysInAccount('tiktok', request, ids !== null) ? '' : 'reach';
    };

    it('passes with one video and with several, each naming the same center', () => {
      expect(refusedBy(post({ creative_list: [video(linked)] }))).toBe('');
      expect(refusedBy(post({ creative_list: Array(3).fill(video(linked)) }))).toBe('');
    });

    it('needs the caller’s word for the TikTok account', () => {
      const ad = post({ creative_list: [video(linked)] });
      expect(refusedBy(ad, null)).toBe('objects_missing');
      expect(staysInAccount('tiktok', ad, false)).toBe(false);
      // Another tenant's, alone and beside an own one.
      expect(refusedBy(ad, ['66666'])).toBe('other_object');
      expect(refusedBy(ad, [center])).toBe('other_object');
      const both = [video(linked), video({ ...linked, identity_id: '66666' })];
      expect(refusedBy(post({ creative_list: both }))).toBe('other_object');
    });

    it('is refused with another center, alone or beside ours', () => {
      const other = video({ ...linked, identity_authorized_bc_id: '88888' });
      for (const list of [[other], [video(linked), other], [other, video(linked)]])
        expect(refusedBy(post({ creative_list: list }))).toBe('other_manager');
    });

    it('is refused when the center stands anywhere but beside that account in the body', () => {
      const { identity_authorized_bc_id: _, ...bare } = linked;
      const alone = { identity_authorized_bc_id: center };
      const fine = { creative_list: [video(linked)] };
      expect(refusedBy(post(fine, `${create}?identity_authorized_bc_id=${center}`))).toBe('reach');
      expect(refusedBy(post(fine, `${create}?bc_id=${center}`))).toBe('reach');
      const forms: object[] = [
        alone,
        { ...fine, ...alone },
        { ...fine, bc_id: center },
        { ...fine, ad_configuration: linked },
        { ...linked },
        { creative_list: [linked] },
        { creative_list: video(linked) },
        { creative_list: [[video(linked)]] },
        { creative_list: [{ ...video(bare), ...alone }] },
        { creative_list: [{ creative_info: [linked] }] },
        { creative_list: [{ creative_info: { x: linked } }] },
        { creative_list: [{ creative_info: JSON.stringify(linked) }] },
        { creative_list: JSON.stringify([video(linked)]) },
        { creative_list: [{ Creative_Info: linked }] },
        { creative_list: [video({ ...bare, Identity_Authorized_BC_ID: center })] },
        { creative_list: [video({ ...linked, bc_id: center })] },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: [center] })] },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: 99999 })] },
        // A center as an object or in a text of JSON, whose members nobody compares with the row.
        { creative_list: [video({ ...linked, identity_authorized_bc_id: { x: '88888' } })] },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: [{ x: '88888' }] })] },
        { ...fine, ad_configuration: { identity_authorized_bc_id: { x: '88888' } } },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: '{"x":"88888"}' })] },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: `["${center}"]` })] },
        { creative_list: [video({ ...linked, identity_authorized_bc_id: '[{"x":88888}]' })] },
        // Not beside a linked account that has been compared.
        { creative_list: [video({ ...linked, identity_type: 'TT_USER' })] },
        { creative_list: [video(alone)] },
        { creative_list: [video({ ...alone, identity_type: 'BC_AUTH_TT' })] },
        { creative_list: [video({ ...linked, identity_id: ['55555'] })] },
        { creative_list: [video({ ...linked, identity_id: '{"x":"66666"}' })] },
      ];
      for (const inside of forms)
        expect(refusedBy(post(inside)), JSON.stringify(inside)).toBe('reach');
    });

    it('is refused on every other path', () => {
      for (const call of [
        'smart_plus/ad/update/',
        'smart_plus/ad/status/update/',
        'smart_plus/adgroup/create/',
        'smart_plus/campaign/create/',
        'smart_plus/ad/create',
        'smart_plus/ad/create//',
        'Smart_plus/ad/create/',
        'ad/create/',
        'event/track/',
      ])
        expect(
          refusedBy(post({ creative_list: [video(linked)] }, `${api}/v1.3/${call}`)),
          call,
        ).toBe('reach');
      const other = `${api}/v1.2/smart_plus/ad/create/`;
      expect(refusedBy(post({ creative_list: [video(linked)] }, other))).toBe('reach');
      for (const path of ['ad/get/', 'smart_plus/ad/get/', 'report/integrated/get/']) {
        const url = `${api}/v1.3/${path}?${own}&identity_authorized_bc_id=${center}`;
        expect(refusedBy(changed('tiktok', { url })), path).toBe('reach');
      }
    });
  });

  it('an ad with a button portfolio, only when it is vouched for', () => {
    const { headers } = READS.tiktok.request;
    for (const inside of [
      { call_to_action_id: '55555' },
      { ad_configuration: { call_to_action_id: '55555' } },
    ]) {
      const request = changed('tiktok', {
        method: 'POST',
        url: `${api}/v1.3/smart_plus/ad/create/`,
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ advertiser_id: '4567890123', ...inside }),
      });
      expect(staysInAccount('tiktok', request, true)).toBe(true);
      expect(staysInAccount('tiktok', request, false)).toBe(false);
    }
  });
});

describe('LinkedIn', () => {
  const api = 'https://api.linkedin.com';
  const own = 'urn%3Ali%3AsponsoredAccount%3A567890123';

  describe('the state of a picture', () => {
    const mine = 'C5600FAKE0001';
    const look = (tail: string, change: Partial<WireRequest> = {}): WireRequest =>
      changed('linkedin', { url: `${api}/rest/images${tail}`, ...change });
    const refusedBy = (request: WireRequest, ids: string[] | null = [mine]): string => {
      const row = { externalId: '567890123', parentExternalId: null };
      const objects = ids === null ? {} : { objects: { ids, owned: true } };
      const check = { platform: 'linkedin', request, row, accountOf: null } as const;
      const answer = checkAccount({ ...check, ...objects });
      if (!answer.ok) return answer.reason;
      return staysInAccount('linkedin', request, ids !== null) ? '' : 'reach';
    };
    const FORMS = [
      (id: string) => `/urn%3Ali%3Aimage%3A${id}`,
      (id: string) => `/urn:li:image:${id}`,
    ];

    it('is read for one picture the caller has vouched for', () => {
      for (const form of FORMS) {
        expect(refusedBy(look(form(mine)))).toBe('');
        expect(refusedBy(look(form(mine)), null)).toBe('no_account');
        expect(staysInAccount('linkedin', look(form(mine)), false)).toBe(false);
        expect(refusedBy(look(form('C5600FAKE0002')))).toBe('other_object');
      }
    });

    it.each([
      ['a batch', `?ids=List(urn%3Ali%3Aimage%3A${mine})`],
      ['a batch beside one', `/urn%3Ali%3Aimage%3A${mine}?ids=List(urn%3Ali%3Aimage%3A${mine})`],
      ['any query', `/urn%3Ali%3Aimage%3A${mine}?fields=id`],
      ['an empty query', `/urn%3Ali%3Aimage%3A${mine}?`],
      ['a second URN', `/urn%3Ali%3Aimage%3A${mine},urn%3Ali%3Aimage%3A${mine}`],
      ['a list', `/List(urn%3Ali%3Aimage%3A${mine})`],
      ['one more segment', `/urn%3Ali%3Aimage%3A${mine}/urn%3Ali%3Aimage%3A${mine}`],
      ['a slash at the end', `/urn%3Ali%3Aimage%3A${mine}/`],
      ['a video', `/urn%3Ali%3Avideo%3A${mine}`],
      ['a document', `/urn:li:document:${mine}`],
      ['a creative', `/urn%3Ali%3AsponsoredCreative%3A${mine}`],
      ['another namespace', `/urn%3Alla%3Aimage%3A${mine}`],
      ['half encoded', `/urn:li%3Aimage%3A${mine}`],
      ['encoded twice', `/urn%253Ali%253Aimage%253A${mine}`],
      ['the kind in capitals', `/urn%3Ali%3AIMAGE%3A${mine}`],
      ['the bare id', `/${mine}`],
      ['no picture', ''],
      ['no picture, the own account beside it', `?account=${own}`],
    ])('%s is refused', (_, tail) => {
      expect(refusedBy(look(tail))).not.toBe('');
      expect(staysInAccount('linkedin', look(tail), true)).toBe(false);
    });

    it('is only read', () => {
      const headers = { ...READS.linkedin.request.headers, 'content-type': 'application/json' };
      for (const form of FORMS) {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const)
          for (const body of [undefined, '{}']) {
            const request = look(form(mine), { method, headers, ...(body ? { body } : {}) });
            expect(refusedBy(request), method).not.toBe('');
            expect(staysInAccount('linkedin', request, true), method).toBe(false);
          }
        expect(refusedBy(look(form(mine), { headers, body: '{}' }))).toBe('reach');
      }
    });

    it('does not open the names of organizations', () => {
      const url = `${api}/rest/organizationsLookup?ids=List(55555)`;
      expect(refusedBy(changed('linkedin', { url }), ['55555'])).toBe('reach');
    });
  });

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

  it('an upload carries our credential only beside headers the wires have', () => {
    const upload = SAMPLES.linkedin.find((s) => s.operation === 'uploadImage');
    if (upload === undefined) throw new Error('no upload');
    const platform = 'linkedin';
    const { request, objects } = upload;
    const row = { externalId: upload.account, parentExternalId: null };
    const looks = (change: Record<string, string>) => {
      const asked = { ...request, headers: { ...request.headers, ...change } };
      // The two looks before let it through, so what refuses it is this rule alone.
      expect(() => checkRequest(platform, ADS_PLATFORMS[platform].hosts, asked)).not.toThrow();
      const vouched = { ids: [...objects], owned: true };
      const check = { platform, request: asked, row, accountOf: null, objects: vouched } as const;
      expect(checkAccount(check).ok).toBe(true);
      return staysInAccount(platform, asked, true);
    };
    expect(JSON.stringify(request.headers)).toContain('{{secret:');
    expect(looks({})).toBe(true);
    for (const name of ['X-Other', 'cookie', 'X-Forwarded-Host', 'media-type-family'])
      expect(looks({ [name]: 'other' }), name).toBe(false);
  });

  describe('DELETE', () => {
    const account = '567890123';
    const base = `/rest/adAccounts/${account}`;
    const creative = (id: string) => `urn%3Ali%3AsponsoredCreative%3A${id}`;
    const remove = (tail: string, change: Partial<WireRequest> = {}): WireRequest =>
      changed('linkedin', { method: 'DELETE', url: `${api}${tail}`, ...change });
    /** The three looks at a managed row's request, in their order. */
    const refusedBy = (request: WireRequest, ids: string[] | null = ['55555']): string => {
      const platform = 'linkedin';
      try {
        checkRequest(platform, ADS_PLATFORMS[platform].hosts, request);
      } catch {
        return 'shape';
      }
      const row = { externalId: account, parentExternalId: null };
      const objects = ids === null ? {} : { objects: { ids, owned: true } };
      if (!checkAccount({ platform, request, row, accountOf: account, ...objects }).ok)
        return 'account';
      return staysInAccount(platform, request, ids !== null) ? '' : 'reach';
    };
    const DRAFTS = [
      `${base}/adCampaignGroups/55555`,
      `${base}/adCampaigns/55555`,
      `${base}/creatives/${creative('55555')}`,
    ];

    it('takes a draft of each kind below the own account, when it is vouched for', () => {
      for (const path of DRAFTS) {
        expect(refusedBy(remove(path)), path).toBe('');
        const headers = { ...READS.linkedin.request.headers, 'x-restli-method': 'DELETE' };
        expect(refusedBy(remove(path, { headers })), path).toBe('');
        expect(refusedBy(remove(path), null), path).toBe('reach');
        expect(refusedBy(remove(path), ['66666']), path).toBe('account');
        expect(refusedBy(remove(path.replace(account, '967890123'))), path).toBe('account');
      }
    });

    it.each([
      ['a second id', `${base}/adCampaigns/55555,55555`],
      ['a second id in a list', `${base}/adCampaigns/List(55555,55555)`],
      ['a second id behind it', `${base}/adCampaigns/55555/55555`],
      ['a second creative', `${base}/creatives/${creative('55555')},${creative('55555')}`],
      ['a creative below a LinkedIn campaign', `${base}/adCampaigns/55555/creatives/55555`],
      ['a batch', `${base}/adCampaigns?ids=List(55555)`],
      ['a batch of creatives', `${base}/creatives?ids=List(${creative('55555')})`],
      ['a batch beside one', `${base}/adCampaigns/55555?ids=List(55555)`],
      ['any query', `${base}/adCampaigns/55555?x=1`],
      ['an empty query', `${base}/adCampaigns/55555?`],
      ['a whole collection', `${base}/adCampaigns`],
      ['an empty id', `${base}/adCampaigns/`],
      ['a slash at the end', `${base}/adCampaigns/55555/`],
      ['an id too short to be compared', `${base}/adCampaigns/5555`],
      ['a group by its URN', `${base}/adCampaignGroups/urn%3Ali%3AsponsoredCampaignGroup%3A55555`],
      ['an encoded digit', `${base}/adCampaigns/%355555`],
      ['an encoded collection', `${base}/%61dCampaigns/55555`],
      ['a collection in capitals', `${base}/ADCAMPAIGNS/55555`],
      ['another collection', `${base}/adAccountUsers/55555`],
      ['another version', `/v2/adAccounts/${account}/adCampaigns/55555`],
      ['a picture', '/rest/images/urn%3Ali%3Aimage%3A55555?account=OWN'],
      ['a form', '/rest/leadForms/55555?account=OWN'],
      ['a rule for results', '/rest/conversions/55555?account=OWN'],
      ['the forms', '/rest/leadForms?ids=List(55555)&account=OWN'],
      ['the figures', '/rest/adAnalytics?account=OWN'],
    ])('%s is refused here, whatever the look before says', (_, tail) => {
      const request = remove(tail.replace('OWN', own));
      expect(refusedBy(request)).not.toBe('');
      expect(staysInAccount('linkedin', request, true)).toBe(false);
    });

    it('a body and the account itself are refused by the look before, and here as well', () => {
      const headers = { ...READS.linkedin.request.headers, 'content-type': 'application/json' };
      const request = remove(`${base}/adCampaigns/55555`, { headers, body: '{}' });
      expect(refusedBy(request)).toBe('account');
      expect(staysInAccount('linkedin', request, true)).toBe(false);
      expect(refusedBy(remove(base))).toBe('account');
      expect(staysInAccount('linkedin', remove(base), true)).toBe(false);
    });

    it('a creative in any other spelling, and another tenant’s in every one', () => {
      const every = (text: string) =>
        [...text].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).join('');
      const spellings: [string, (id: string) => string][] = [
        ['as the wire writes it', creative],
        ['plain', (id) => `urn:li:sponsoredCreative:${id}`],
        ['small hex', (id) => creative(id).replaceAll('%3A', '%3a')],
        ['half encoded', (id) => creative(id).replace('%3A', ':')],
        ['encoded in full', (id) => every(`urn:li:sponsoredCreative:${id}`)],
        ['encoded digits', (id) => `urn%3Ali%3AsponsoredCreative%3A${every(id)}`],
        ['encoded twice', (id) => creative(id).replaceAll('%', '%25')],
        ['URN in capitals', (id) => creative(id).replace('urn', 'URN')],
        ['kind in small letters', (id) => creative(id).toLowerCase().replaceAll('%3a', '%3A')],
        ['another kind', (id) => `urn%3Ali%3AsponsoredCampaign%3A${id}`],
        ['another namespace', (id) => `urn%3Alla%3AsponsoredCreative%3A${id}`],
        ['in brackets', (id) => `(${creative(id)})`],
        ['a trailing dot', (id) => `${creative(id)}.`],
        ['a trailing space', (id) => `${creative(id)}%20`],
        ['the bare id', (id) => id],
      ];
      for (const [what, spelled] of spellings) {
        const mine = refusedBy(remove(`${base}/creatives/${spelled('55555')}`));
        if (what === 'as the wire writes it') expect(mine, what).toBe('');
        else expect(mine, what).not.toBe('');
        expect(refusedBy(remove(`${base}/creatives/${spelled('95555')}`)), what).toBe('account');
      }
    });
  });
});
