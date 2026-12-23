// How far a request under our manager may reach (`reach.ts`): everything the wires send for an
// account stays inside it, and every way from it to our business, our manager or our signed-in
// user is refused, although the request names no id but the own one.
import { describe, expect, it } from 'vitest';
import { fixtureFiles } from '../../../../ads-wire-meta/test/fixture-files.ts';
import { checkAccount } from '../../../src/advertising/transport/accounts.ts';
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
        true,
      );
    }
    expect(taken).toBeGreaterThan(20);
  });

  it('Meta: every request the wire really builds for an account', () => {
    // Discovery with a tenant's own sign-in, and the calls of our own business.
    const others =
      /^(?:listAccounts|listIdentities|createAccount|findAccounts|requestIdentity|identityState)\//;
    const built = fixtureFiles<{ request: WireRequest }>('build').filter(
      ([file]) => !others.test(file),
    );
    expect(built.length).toBeGreaterThan(50);
    for (const [file, { request }] of built) {
      const body =
        request.body === undefined || typeof request.body === 'string'
          ? request.body
          : JSON.stringify(request.body);
      const sent = { ...request, ...(body === undefined ? {} : { body }) };
      expect(staysInAccount('meta', sent, true), file).toBe(true);
    }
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

  it('a name that holds the word is no table', () => {
    const body = JSON.stringify({ operations: [{ create: { name: 'customer_client' } }] });
    const request = changed('google', { url: `${customer}/assets:mutate`, body });
    expect(staysInAccount('google', request, true)).toBe(true);
  });
});

describe('Microsoft', () => {
  const client = 'https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13';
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
  ])('%s', (_, url, body) =>
    refusedHere('microsoft', changed('microsoft', { url, body: JSON.stringify(body) })),
  );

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
  ])('%s', (_, tail) => refusedHere('tiktok', changed('tiktok', { url: `${api}${tail}` })));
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
  ])('%s', (_, tail) => refusedHere('linkedin', changed('linkedin', { url: `${api}${tail}` })));
});
