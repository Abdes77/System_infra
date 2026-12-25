// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { createAccount, findAccounts, MANAGER_NOTES } from '../src/manager.ts';
import markets from '../src/vendor/markets.json' with { type: 'json' };
import type { CreateAccountInput } from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems, runFixtures } from './fixtures.ts';

runFixtures('createAccount', createAccount, accountOf);
runFixtures('findAccounts', findAccounts, accountOf);

const CTX = { ...BASE_CONTEXT, accountId: '9000000201', managerId: null };
const MARKER = 'AB12CD34EF56';
const INPUT: CreateAccountInput = {
  name: `Example Plumbing [${MARKER}]`,
  marker: MARKER,
  currency: 'USD',
  timeZone: 'America/New_York',
  country: 'US',
  advertiser: {
    legalName: 'Example Plumbing LLC',
    websiteUrl: 'https://www.example.com',
    trade: 'Services',
    street: '100 Example Street',
    city: 'Springfield',
    region: 'MA',
    postalCode: '01101',
    phone: '+12025550101',
  },
  identityId: null,
  billingId: null,
};
type Advertiser = CreateAccountInput['advertiser'];
const withAddress = (change: Partial<Advertiser>, country = 'US'): CreateAccountInput => ({
  ...INPUT,
  country,
  advertiser: { ...INPUT.advertiser, ...change },
});
const bodyOf = (input: CreateAccountInput) =>
  JSON.parse(String(createAccount.build(CTX, input).body));
const addressOf = (input: CreateAccountInput) => bodyOf(input).Account.BusinessAddress;
const refused = (code: string, field: string, input: CreateAccountInput) =>
  expect(refusalProblems({ code, field }, () => createAccount.build(CTX, input))).toEqual([]);
const reply = (status: number, body: string) => ({
  status,
  headers: {},
  body: new TextEncoder().encode(body),
});

describe('every member of the input', () => {
  // The types make this list complete: a new member of the contract does not compile without a line.
  const changed: Record<Exclude<keyof CreateAccountInput, 'advertiser'>, CreateAccountInput> = {
    name: { ...INPUT, name: `Other [${MARKER}]` },
    marker: { ...INPUT, marker: 'ZZ12CD34EF56' },
    currency: { ...INPUT, currency: 'EUR' },
    timeZone: { ...INPUT, timeZone: 'America/Chicago' },
    country: { ...INPUT, country: 'CA' },
    identityId: { ...INPUT, identityId: '9000000881' },
    billingId: { ...INPUT, billingId: '9000000851' },
  };
  const inAdvertiser: Record<keyof Advertiser, CreateAccountInput> = {
    legalName: withAddress({ legalName: 'Other LLC' }),
    websiteUrl: withAddress({ websiteUrl: 'https://other.example.com' }),
    trade: withAddress({ trade: 'Retail' }),
    street: withAddress({ street: '200 Example Street' }),
    city: withAddress({ city: 'Boston' }),
    region: withAddress({ region: 'NY' }),
    postalCode: withAddress({ postalCode: '01102' }),
    phone: withAddress({ phone: '+12025550102' }),
  };
  const fate = (member: string, input: CreateAccountInput) => {
    try {
      if (JSON.stringify(bodyOf(input)) !== JSON.stringify(bodyOf(INPUT))) return 'sent';
    } catch {
      return 'refused';
    }
    const note = MANAGER_NOTES.createAccount?.note ?? '';
    const [, unsent = ''] = /Not sent[^:]*: ([^.]*)\./.exec(note) ?? [];
    return unsent.split(', ').includes(member) ? 'noted' : 'lost';
  };

  it('is sent, refused or named in the note', () => {
    const fates = Object.entries({ ...changed, ...inAdvertiser }).map(([k, v]) => [k, fate(k, v)]);
    expect(Object.fromEntries(fates)).toEqual({
      name: 'sent',
      marker: 'refused',
      currency: 'sent',
      timeZone: 'sent',
      country: 'sent',
      identityId: 'noted',
      billingId: 'refused',
      legalName: 'sent',
      websiteUrl: 'noted',
      trade: 'sent',
      street: 'sent',
      city: 'sent',
      region: 'sent',
      postalCode: 'sent',
      phone: 'noted',
    });
  });

  it('never sends what Microsoft refuses or asks for elsewhere', () => {
    const text = String(createAccount.build(CTX, INPUT).body);
    expect(text).not.toMatch(/CustomerAddress|ServiceLevel|PaymentMethodId/);
  });
});

describe('the address', () => {
  it('cuts the street at the last space that fits', () => {
    const line = 'a'.repeat(35);
    expect(addressOf(withAddress({ street: `${line} b` }))).toMatchObject({
      Line1: line,
      Line2: 'b',
    });
    expect(addressOf(withAddress({ street: ' 1  Example Street\nDoor 4 ' }))).toMatchObject({
      Line1: '1 Example Street Door 4',
    });
    refused('too_long', 'advertiser.street', withAddress({ street: `${line}a` }));
  });

  it('counts white space alone as empty', () => {
    for (const field of ['legalName', 'street', 'city', 'region', 'postalCode'] as const) {
      refused('missing_field', `advertiser.${field}`, withAddress({ [field]: ' ' }));
    }
    refused('missing_field', 'advertiser.region', withAddress({ region: 'US-' }));
  });

  it('takes only the code of its own country off the region', () => {
    expect(addressOf(withAddress({ region: 'DE-BY' }, 'DE')).StateOrProvince).toBe('BY');
    expect(addressOf(withAddress({ region: 'AT-9' }, 'DE')).StateOrProvince).toBe('AT-9');
  });
});

describe('the market', () => {
  it('has the 207 countries of the page', () => {
    expect(Object.keys(markets)).toHaveLength(207);
    expect(Object.keys(markets).every((code) => /^[A-Z]{2}$/.test(code))).toBe(true);
  });

  it.each([
    ['DE', 'German'],
    ['CH', 'German'],
    ['BR', 'Portuguese'],
    ['ID', 'English'],
    ['IN', 'English'],
    ['PH', 'English'],
    ['TW', 'TraditionalChinese'],
  ])('%s is %s', (country, language) => {
    expect(bodyOf({ ...INPUT, country }).Customer.MarketLanguage).toBe(language);
  });

  it('refuses what is no country of the table', () => {
    for (const country of ['us', '', 'XX', 'toString']) {
      refused('unknown_country', 'country', { ...INPUT, country });
    }
  });
});

describe('never two accounts', () => {
  const REFUSAL = '{"Code":1139,"Details":null,"Message":"The address is missing."}';

  it('says "not applied" for a refusal without an account', () => {
    const result = createAccount.parse(CTX, INPUT, reply(500, `{"OperationErrors":[${REFUSAL}]}`));
    expect(result).toMatchObject({ ok: false, error: { code: '1139', outcome: 'not_applied' } });
  });

  it('refuses a marker that could not find the account again', () => {
    refused('bad_marker', 'marker', { ...INPUT, marker: '' });
    const run = () => findAccounts.build(CTX, { cursor: null, marker: '' });
    expect(refusalProblems({ code: 'bad_marker', field: 'marker' }, run)).toEqual([]);
  });

  it.each([
    ['an answer that got lost at a front server', 502, '<html></html>'],
    ['no body with an error', 500, ''],
    ['a time-out', 408, ''],
    ['an empty answer', 200, ''],
    ['an empty object', 200, '{}'],
    ['half an answer', 200, '{"CustomerId":"9000000202","Acc'],
    ['an answer without the account', 200, '{"CustomerId":"9000000202"}'],
    ['an account 0', 200, '{"CustomerId":"9000000202","AccountId":0}'],
    ['an id that lost digits', 200, '{"AccountId":9007199254740993}'],
    ['a list', 200, '[]'],
    [
      'an account beside an error',
      200,
      `{"AccountId":"9000000102","OperationErrors":[${REFUSAL}]}`,
    ],
    ['an account in a refusal', 500, `{"AccountId":"9000000102","OperationErrors":[${REFUSAL}]}`],
  ])('%s leaves the outcome open', (_what, status, body) => {
    const result = createAccount.parse(CTX, INPUT, reply(status, body));
    expect(result).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });

  it('does not say "none" when a name cannot be read', () => {
    const row = { Id: '9000000102', CurrencyCode: 'USD', Name: null };
    const response = reply(200, JSON.stringify({ Accounts: [row] }));
    const byMarker = findAccounts.parse(CTX, { cursor: null, marker: MARKER }, response);
    expect(byMarker).toMatchObject({ ok: false, error: { code: 'unreadable', field: 'Accounts' } });
    const all = findAccounts.parse(CTX, { cursor: null, marker: null }, response);
    expect(all).toMatchObject({ ok: true, value: { items: [{ accountId: '9000000102' }] } });
  });

  it('is what the notes warn of', () => {
    expect(Object.keys(MANAGER_NOTES)).toEqual(['createAccount', 'findAccounts']);
    for (const { note } of Object.values(MANAGER_NOTES)) expect(note).toContain('5 minutes');
    expect(MANAGER_NOTES.createAccount?.note).toContain('never be unlinked');
    expect(MANAGER_NOTES.createAccount?.note).toContain('Aggregator');
    expect(MANAGER_NOTES.createAccount?.note).toContain('a currency we do not know');
    expect(MANAGER_NOTES.findAccounts?.note).toContain('proves nothing');
  });
});

it('what is no currency is refused, and an id beside an error leaves the outcome open', () => {
  // The last four have the form of a code, and no operation of ours could work in such an account.
  for (const currency of ['usd', '', 'Dollar', 'VEF', 'HRK', 'ABC', 'XXX'])
    refused('bad_currency', 'currency', { ...INPUT, currency });
  const outcome = (body: object) => {
    const text = JSON.stringify({ ...body, OperationErrors: [{ Code: 1001 }] });
    const answer = createAccount.parse(CTX, INPUT, reply(200, text));
    return answer.ok ? 'ok' : answer.error.outcome;
  };
  expect(outcome({ CustomerId: '9000000901', AccountId: null })).toBe('unknown');
  expect(outcome({ AccountId: 'x' })).toBe('unknown');
  expect(outcome({ CustomerId: 0, AccountId: '0' })).toBe('not_applied');
});

it('an error in a list that nobody reads here is neither "no account" nor an account that was made', () => {
  const PartialErrors = [{ Code: 1001, Message: 'No.' }];
  const found = reply(200, JSON.stringify({ Accounts: [], PartialErrors }));
  expect(findAccounts.parse(CTX, { cursor: null, marker: 'AB12CD34EF56' }, found)).toMatchObject({
    ok: false,
    error: { field: 'PartialErrors', outcome: 'unknown' },
  });
  const made = reply(200, JSON.stringify({ AccountId: '9000000901', PartialErrors }));
  expect(createAccount.parse(CTX, INPUT, made)).toMatchObject({
    ok: false,
    error: { outcome: 'unknown' },
  });
});
