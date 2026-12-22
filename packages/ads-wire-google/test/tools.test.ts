// @vitest-environment node
// The tools every fixture test stands on, tried with invented requests: for each address the
// package uses a right body passes and each wrong one fails. A wrong name must be found by
// `unknownNames`; a request of right names that asks for something else, by `expectRequest`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCursor } from '../src/cursor.ts';
import type { WireRequest } from '../src/wire.ts';
import { readQuery, unknownNames } from './fields.ts';
import {
  CONTEXT,
  expectRequest,
  type Fixture,
  fixtureProblems,
  readFixture,
  requestOf,
  responseOf,
} from './fixtures.ts';

type Json = Record<string, unknown>;
type Path = (string | number)[];

const ACCOUNT = 'https://googleads.googleapis.com/v26/customers/1234567890';
const NAME = 'customers/1234567890';
const HEADERS = {
  authorization: 'Bearer {{secret:oauthAccessToken}}',
  'content-type': 'application/json',
  'login-customer-id': '9876543210',
};

/** A copy of `value` with one member, item or character text changed; undefined takes it out. */
function changed<T>(value: T, path: Path, to: unknown): T {
  const copy = structuredClone(value);
  let at = copy as unknown as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) at = at[step] as typeof at;
  const last = path.at(-1) as string | number;
  if (to === undefined) delete at[last];
  else at[last] = to;
  return copy;
}

const buildFile = (url: string, body: unknown): Json => ({
  page: 'https://developers.google.com/google-ads/api/rest/common/mutate',
  read: '2026-12-21',
  confirmed: true,
  note: 'Invented for the test of the tools.',
  context: {},
  input: {},
  request: { method: 'POST', url, headers: HEADERS, body },
});
const fixtureOf = (url: string, body: unknown): Fixture =>
  readFixture('invented/build.json', buildFile(url, body));

interface Address {
  url: string;
  body: Json;
  /** What is changed, where, to what, and the names `unknownNames` then gives. */
  wrongNames: [string, Path, unknown, string[]][];
  /** Right names, but another request: only `expectRequest` can see it. */
  wrongRequests: [string, Path, unknown][];
}

const budget = {
  campaignBudgetOperation: {
    update: { resourceName: `${NAME}/campaignBudgets/777`, amountMicros: '5000000' },
    updateMask: 'amountMicros',
  },
};
const campaign = {
  campaignOperation: {
    update: {
      resourceName: `${NAME}/campaigns/111`,
      status: 'PAUSED',
      targetSpend: { cpcBidCeilingMicros: '900000' },
    },
    updateMask: 'status,targetSpend.cpcBidCeilingMicros',
  },
};
const place = {
  campaignCriterionOperation: {
    create: {
      campaign: `${NAME}/campaigns/111`,
      negative: true,
      location: { geoTargetConstant: 'geoTargetConstants/21167' },
    },
  },
};
const keyword = (text: string): Json => ({
  create: {
    adGroup: `${NAME}/adGroups/222`,
    status: 'ENABLED',
    keyword: { text, matchType: 'EXACT' },
  },
});
const exclusion = (text: string): Json => ({
  create: {
    campaign: `${NAME}/campaigns/111`,
    negative: true,
    keyword: { text, matchType: 'PHRASE' },
  },
});
const account = (accountId: string): Json => ({ accountType: 'GOOGLE_ADS', accountId });
const event = (transactionId: string, conversionValue: number): Json => ({
  transactionId,
  eventTimestamp: '2026-12-20T15:00:00Z',
  eventSource: 'WEB',
  conversionValue,
  currency: 'USD',
  adIdentifiers: { gclid: 'invented-click' },
  consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' },
});
const asset = {
  create: {
    name: 'Roof form [abcdefgh2345]',
    finalUrls: ['https://example.com/thanks'],
    leadFormAsset: {
      businessName: 'Example Roofing',
      callToActionType: 'LEARN_MORE',
      fields: [{ inputType: 'FULL_NAME' }, { inputType: 'EMAIL' }],
    },
  },
};
const assetUpdate = {
  update: { resourceName: `${NAME}/assets/888`, name: 'Roof form' },
  updateMask: 'name',
};
const proposal = {
  accountBudget: `${NAME}/accountBudgets/999`,
  proposalType: 'UPDATE',
  proposedEndTimeType: 'FOREVER',
  proposedSpendingLimitMicros: '70000000',
};

const ADDRESSES: Record<string, Address> = {
  'googleAds:mutate': {
    url: `${ACCOUNT}/googleAds:mutate`,
    body: { mutateOperations: [budget, campaign, place] },
    wrongNames: [
      ['a wrong member of the request', ['partialFail'], true, ['partialFail']],
      [
        'a wrong operation',
        ['mutateOperations', 0],
        { budgetOperation: budget.campaignBudgetOperation },
        ['mutateOperations[0].budgetOperation'],
      ],
      [
        'an operation we never send',
        ['mutateOperations', 0],
        { customerOperation: { update: {} } },
        ['mutateOperations[0].customerOperation'],
      ],
      [
        'a wrong member',
        ['mutateOperations', 1, 'campaignOperation', 'update', 'endDate'],
        '2027-02-05',
        ['mutateOperations[1].campaignOperation.update.endDate'],
      ],
      [
        'a member every object has by itself',
        ['mutateOperations', 1, 'campaignOperation', 'update', 'constructor'],
        'x',
        ['mutateOperations[1].campaignOperation.update.constructor'],
      ],
      [
        'a wrong enum value',
        ['mutateOperations', 1, 'campaignOperation', 'update', 'status'],
        'ACTIVE',
        ['mutateOperations[1].campaignOperation.update.status ACTIVE'],
      ],
      [
        'an enum value that is only for reading',
        ['mutateOperations', 1, 'campaignOperation', 'update', 'status'],
        'UNKNOWN',
        ['mutateOperations[1].campaignOperation.update.status UNKNOWN'],
      ],
      [
        'a wrong mask',
        ['mutateOperations', 1, 'campaignOperation', 'updateMask'],
        'status,targetSpend.ceilingMicros',
        ['mutateOperations[1].campaignOperation.updateMask targetSpend.ceilingMicros'],
      ],
      [
        'a mask in snake_case',
        ['mutateOperations', 0, 'campaignBudgetOperation', 'updateMask'],
        'amount_micros',
        ['mutateOperations[0].campaignBudgetOperation.updateMask amount_micros'],
      ],
      [
        'a mask with a space',
        ['mutateOperations', 1, 'campaignOperation', 'updateMask'],
        'status, name',
        ['mutateOperations[1].campaignOperation.updateMask  name'],
      ],
      [
        'an empty mask',
        ['mutateOperations', 0, 'campaignBudgetOperation', 'updateMask'],
        '',
        ['mutateOperations[0].campaignBudgetOperation.updateMask '],
      ],
      [
        'a mask that names a field with fields of its own (C3)',
        ['mutateOperations', 1, 'campaignOperation', 'updateMask'],
        'status,targetSpend',
        ['mutateOperations[1].campaignOperation.updateMask targetSpend'],
      ],
      [
        'a text where an object belongs',
        ['mutateOperations', 2, 'campaignCriterionOperation', 'create', 'location'],
        'geoTargetConstants/21167',
        ['mutateOperations[2].campaignCriterionOperation.create.location (is an object)'],
      ],
      [
        'an object where a value belongs',
        ['mutateOperations', 0, 'campaignBudgetOperation', 'update', 'amountMicros'],
        { value: '5000000' },
        ['mutateOperations[0].campaignBudgetOperation.update.amountMicros (is no object)'],
      ],
      [
        'one object where a list belongs',
        ['mutateOperations'],
        budget,
        ['mutateOperations (is a list)'],
      ],
    ],
    wrongRequests: [
      [
        'another amount',
        ['mutateOperations', 0, 'campaignBudgetOperation', 'update', 'amountMicros'],
        '50000000',
      ],
      [
        'an amount as a number',
        ['mutateOperations', 0, 'campaignBudgetOperation', 'update', 'amountMicros'],
        5000000,
      ],
      [
        'a missing exclusion',
        ['mutateOperations', 2, 'campaignCriterionOperation', 'create', 'negative'],
        undefined,
      ],
      [
        'a shorter mask',
        ['mutateOperations', 1, 'campaignOperation', 'updateMask'],
        'targetSpend.cpcBidCeilingMicros',
      ],
      [
        'another account',
        ['mutateOperations', 1, 'campaignOperation', 'update', 'resourceName'],
        'customers/9876543210/campaigns/111',
      ],
      ['one more operation', ['mutateOperations', 3], place],
      ['one operation less', ['mutateOperations'], [budget, campaign]],
      ['another order', ['mutateOperations'], [campaign, budget, place]],
      ['partial failure', ['partialFailure'], true],
      ['only a check', ['validateOnly'], true],
    ],
  },
  'assets:mutate': {
    url: `${ACCOUNT}/assets:mutate`,
    body: { operations: [asset, assetUpdate] },
    wrongNames: [
      [
        'a wrong member',
        ['operations', 0, 'create', 'leadFormAsset', 'headLine'],
        'x',
        ['operations[0].create.leadFormAsset.headLine'],
      ],
      [
        'a wrong enum value in a list',
        ['operations', 0, 'create', 'leadFormAsset', 'fields', 1, 'inputType'],
        'E_MAIL',
        ['operations[0].create.leadFormAsset.fields[1].inputType E_MAIL'],
      ],
      [
        'a wrong mask',
        ['operations', 1, 'updateMask'],
        'title',
        ['operations[1].updateMask title'],
      ],
      [
        'one address where a list belongs',
        ['operations', 0, 'create', 'finalUrls'],
        'https://example.com/thanks',
        ['operations[0].create.finalUrls (is a list)'],
      ],
    ],
    wrongRequests: [
      [
        'another order of the fields',
        ['operations', 0, 'create', 'leadFormAsset', 'fields'],
        [{ inputType: 'EMAIL' }, { inputType: 'FULL_NAME' }],
      ],
      ['another name', ['operations', 0, 'create', 'name'], 'Roof form [abcdefgh2346]'],
      ['one more operation', ['operations', 2], assetUpdate],
      ['another order', ['operations'], [assetUpdate, asset]],
    ],
  },
  'campaignCriteria:mutate': {
    url: `${ACCOUNT}/campaignCriteria:mutate`,
    body: { operations: [exclusion('free'), exclusion('jobs')], partialFailure: true },
    wrongNames: [
      [
        'a wrong member',
        ['operations', 0, 'create', 'isNegative'],
        true,
        ['operations[0].create.isNegative'],
      ],
      [
        'a wrong enum value',
        ['operations', 1, 'create', 'keyword', 'matchType'],
        'phrase',
        ['operations[1].create.keyword.matchType phrase'],
      ],
      [
        'a wrong mask',
        ['operations', 0],
        { update: { bidModifier: 1.5 }, updateMask: 'bidModifiers' },
        ['operations[0].updateMask bidModifiers'],
      ],
    ],
    wrongRequests: [
      ['a missing exclusion', ['operations', 1, 'create', 'negative'], undefined],
      ['another amount', ['operations', 0, 'create', 'bidModifier'], 1.5],
      ['one more operation', ['operations', 2], exclusion('free')],
      ['another order', ['operations'], [exclusion('jobs'), exclusion('free')]],
      ['no partial failure', ['partialFailure'], undefined],
    ],
  },
  'adGroupCriteria:mutate': {
    url: `${ACCOUNT}/adGroupCriteria:mutate`,
    body: {
      operations: [
        keyword('roof repair'),
        {
          update: { resourceName: `${NAME}/adGroupCriteria/222~555`, cpcBidMicros: '900000' },
          updateMask: 'cpcBidMicros',
        },
      ],
      partialFailure: true,
    },
    wrongNames: [
      [
        'a wrong member',
        ['operations', 0, 'create', 'keyword', 'match'],
        'EXACT',
        ['operations[0].create.keyword.match'],
      ],
      [
        'a wrong enum value',
        ['operations', 0, 'create', 'status'],
        'ACTIVE',
        ['operations[0].create.status ACTIVE'],
      ],
      ['a wrong mask', ['operations', 1, 'updateMask'], 'bid', ['operations[1].updateMask bid']],
    ],
    wrongRequests: [
      ['another amount', ['operations', 1, 'update', 'cpcBidMicros'], '9000000'],
      ['another match', ['operations', 0, 'create', 'keyword', 'matchType'], 'BROAD'],
      ['one more operation', ['operations', 2], keyword('roof')],
      ['another order', ['operations'], [keyword('roof'), keyword('roof repair')]],
    ],
  },
  'accountBudgetProposals:mutate': {
    url: `${ACCOUNT}/accountBudgetProposals:mutate`,
    body: { operation: { create: proposal } },
    wrongNames: [
      [
        'a wrong member',
        ['operation', 'create', 'spendingLimitMicros'],
        '70000000',
        ['operation.create.spendingLimitMicros'],
      ],
      [
        'a wrong enum value',
        ['operation', 'create', 'proposedEndTimeType'],
        'NEVER',
        ['operation.create.proposedEndTimeType NEVER'],
      ],
      [
        'a wrong mask',
        ['operation', 'updateMask'],
        'spendingLimitMicros',
        ['operation.updateMask spendingLimitMicros'],
      ],
      [
        'a list where one operation belongs',
        ['operation'],
        [{ create: proposal }],
        ['operation (is no list)'],
      ],
      [
        'the member of the other addresses',
        [],
        { operations: [{ create: proposal }] },
        ['operations'],
      ],
    ],
    wrongRequests: [
      ['another amount', ['operation', 'create', 'proposedSpendingLimitMicros'], '700000000'],
      ['no limit', ['operation', 'create', 'proposedSpendingLimitMicros'], undefined],
      ['another proposal', ['operation', 'create', 'proposalType'], 'END'],
      ['one more operation', ['operation', 'remove'], `${NAME}/accountBudgetProposals/1`],
    ],
  },
  ':createCustomerClient': {
    url: 'https://googleads.googleapis.com/v26/customers/9876543210:createCustomerClient',
    body: {
      customerClient: {
        descriptiveName: 'Example Roofing [abcdefgh2345]',
        currencyCode: 'USD',
        timeZone: 'America/New_York',
      },
    },
    wrongNames: [
      ['a wrong member', ['customerClient', 'name'], 'x', ['customerClient.name']],
      ['a wrong enum value', ['accessRole'], 'OWNER', ['accessRole OWNER']],
    ],
    wrongRequests: [
      ['another currency', ['customerClient', 'currencyCode'], 'EUR'],
      ['a person who gets access', ['emailAddress'], 'person@example.com'],
    ],
  },
  'events:ingest': {
    url: 'https://datamanager.googleapis.com/v1/events:ingest',
    body: {
      destinations: [
        {
          operatingAccount: account('1234567890'),
          loginAccount: account('9876543210'),
          productDestinationId: '666',
        },
      ],
      encoding: 'HEX',
      events: [event('won-1', 1200.5), event('won-2', 80)],
    },
    wrongNames: [
      ['a wrong member', ['events', 0, 'orderId'], 'won-1', ['events[0].orderId']],
      [
        'a wrong member of an account',
        ['destinations', 0, 'loginAccount', 'customerId'],
        '1',
        ['destinations[0].loginAccount.customerId'],
      ],
      ['a wrong enum value', ['encoding'], 'hex', ['encoding hex']],
      [
        'consent of another service',
        ['events', 1, 'consent', 'adUserData'],
        'GRANTED',
        ['events[1].consent.adUserData GRANTED'],
      ],
      [
        'consent that says nothing',
        ['events', 1, 'consent', 'adUserData'],
        'CONSENT_STATUS_UNSPECIFIED',
        ['events[1].consent.adUserData CONSENT_STATUS_UNSPECIFIED'],
      ],
      [
        'a member of Google Ads',
        ['events', 0, 'adIdentifiers', 'gclidDateTimePair'],
        'x',
        ['events[0].adIdentifiers.gclidDateTimePair'],
      ],
    ],
    wrongRequests: [
      ['another amount', ['events', 0, 'conversionValue'], 1200],
      ['consent left out', ['events', 1, 'consent'], undefined],
      ['another account', ['destinations', 0, 'operatingAccount', 'accountId'], '9876543210'],
      ['one more event', ['events', 2], event('won-1', 1200.5)],
      ['another order', ['events'], [event('won-2', 80), event('won-1', 1200.5)]],
      ['only a check', ['validateOnly'], true],
    ],
  },
};

describe.each(Object.entries(ADDRESSES))('a request to %s', (_, address) => {
  const { url, body, wrongNames, wrongRequests } = address;
  const fixture = fixtureOf(url, body);
  const requestWith = (path: Path, to: unknown): WireRequest => ({
    ...requestOf(fixture),
    body: JSON.stringify(path.length === 0 ? to : changed(body, path, to)),
  });

  it('passes when it is right', () => {
    expect(unknownNames(requestOf(fixture))).toEqual([]);
    expectRequest(requestOf(fixture), fixture);
  });

  it.each(wrongNames)('fails with %s', (_label, path, to, names) => {
    const request = requestWith(path, to);
    expect(unknownNames(request)).toEqual(names);
    expect(() => expectRequest(request, fixture)).toThrow('body');
  });

  it.each(wrongRequests)('fails with %s', (_label, path, to) => {
    const request = requestWith(path, to);
    expect(unknownNames(request)).toEqual([]);
    expect(() => expectRequest(request, fixture)).toThrow('body');
  });
});

describe('a search', () => {
  const url = `${ACCOUNT}/googleAds:search`;
  const query =
    'SELECT campaign.id, campaign.end_date_time, metrics.cost_micros, segments.date ' +
    "FROM campaign WHERE campaign.status != 'REMOVED' AND campaign.id > 0 " +
    "AND campaign.name LIKE '%O\\'Neil AND [[]x[]]%' " +
    "AND segments.date BETWEEN '2026-12-01' AND '2026-12-20' ORDER BY campaign.id LIMIT 500";
  const fixture = fixtureOf(url, { query, pageToken: 'page-2' });
  const search = (text: string, rest: Json = { pageToken: 'page-2' }): WireRequest => ({
    ...requestOf(fixture),
    body: JSON.stringify({ query: text, ...rest }),
  });
  /** The query with one piece changed; the piece must be there. */
  const having = (piece: string, to: string): string => {
    expect(query).toContain(piece);
    return query.replace(piece, to);
  };

  it('is read by its parts', () => {
    const { where, ...rest } = readQuery(query);
    expect(rest).toEqual({
      select: ['campaign.id', 'campaign.end_date_time', 'metrics.cost_micros', 'segments.date'],
      from: 'campaign',
      orderBy: ['campaign.id'],
      limit: '500',
    });
    expect(where.map(({ text }) => text)).toEqual([
      "campaign.status != 'REMOVED'",
      'campaign.id > 0',
      "campaign.name LIKE '%O\\'Neil AND [[]x[]]%'",
      "segments.date BETWEEN '2026-12-01' AND '2026-12-20'",
    ]);
  });

  it.each([
    ['as it is', query],
    [
      'with its fields in another order',
      having('campaign.id, campaign.end_date_time', 'campaign.end_date_time, campaign.id'),
    ],
    ['with one more field', having('campaign.id,', 'campaign.id, campaign.name,')],
    [
      'with its conditions in another order',
      having(
        "campaign.status != 'REMOVED' AND campaign.id > 0",
        "campaign.id > 0 AND campaign.status != 'REMOVED'",
      ),
    ],
    [
      'with fields that hold a digit',
      having(
        'campaign.id,',
        'campaign.id, ad_group_ad.ad.responsive_search_ad.path1, metrics.video_quartile_p25_rate, ' +
          'conversion_action.google_analytics_4_settings.event_name,',
      ),
    ],
    ['with other spaces', having('campaign.id > 0', 'campaign.id>0').replace(' FROM', '\n  FROM')],
    ['with the usual order written out', having('BY campaign.id', 'BY campaign.id ASC')],
  ])('passes %s', (_label, text) => {
    expect(unknownNames(search(text))).toEqual([]);
    expectRequest(search(text), fixture);
  });

  it.each([
    ['a wrong field', 'campaign.end_date_time', 'campaign.end_date', ['campaign.end_date']],
    ['a field below a value', 'campaign.end_date_time', 'campaign.name.x', ['campaign.name.x']],
    [
      'a digit set apart',
      'campaign.end_date_time',
      'ad_group_ad.ad.responsive_search_ad.path_1',
      ['ad_group_ad.ad.responsive_search_ad.path_1'],
    ],
    ['a wrong metric', 'metrics.cost_micros', 'metrics.cost', ['metrics.cost']],
    ['a wrong segment', 'segments.date FROM', 'segments.day FROM', ['segments.day']],
    ['a wrong resource', 'campaign.end_date_time', 'campaigns.id', ['campaigns.id']],
    ['a type that is no resource', 'campaign.end_date_time', 'target_spend.x', ['target_spend.x']],
    ['a whole resource', 'campaign.end_date_time', 'campaign', ['campaign']],
    [
      'an object with fields of its own',
      'campaign.end_date_time',
      'campaign.target_spend',
      ['campaign.target_spend'],
    ],
    [
      'a field inside a list',
      'campaign.end_date_time',
      'user_interest.availabilities.channel',
      ['user_interest.availabilities.channel'],
    ],
    ['a wrong field in a condition', 'campaign.id > 0', 'campaign.no > 0', ['campaign.no']],
    ['a wrong enum value', "!= 'REMOVED'", "!= 'DELETED'", ['campaign.status DELETED']],
    [
      'a wrong enum value in a list',
      "campaign.status != 'REMOVED'",
      "campaign.status IN ('PAUSED', 'ACTIVE')",
      ['campaign.status ACTIVE'],
    ],
    ['a wrong field to order by', 'BY campaign.id', 'BY campaign.number', ['campaign.number']],
    ['a wrong source', 'FROM campaign', 'FROM campaigns', ['FROM campaigns']],
    ['a source that is none', 'FROM campaign', 'FROM metrics', ['FROM metrics']],
  ])('fails with %s', (_label, piece, to, names) => {
    const text = having(piece, to);
    expect(unknownNames(search(text))).toEqual(names);
    expect(() => expectRequest(search(text), fixture)).toThrow();
  });

  it.each([
    ['a missing condition', ' AND campaign.id > 0', ''],
    ['another condition', 'campaign.id > 0', 'campaign.id > 1'],
    ['one more condition', 'campaign.id > 0', "campaign.id > 0 AND campaign.name = 'x'"],
    ['another status', "!= 'REMOVED'", "= 'REMOVED'"],
    ['another last day', '2026-12-20', '2026-12-21'],
    ['a text that is not escaped the same way', "O\\'Neil", 'O"Neil'],
    ['a field too few', 'metrics.cost_micros, ', ''],
    ['one more segment', 'segments.date FROM', 'segments.date, segments.device FROM'],
    ['another order', 'BY campaign.id', 'BY campaign.id DESC'],
    ['no order', ' ORDER BY campaign.id', ''],
    ['another limit', 'LIMIT 500', 'LIMIT 50'],
    ['no limit', ' LIMIT 500', ''],
    ['another source', 'FROM campaign', 'FROM ad_group'],
  ])('fails with %s', (_label, piece, to) => {
    const text = having(piece, to);
    expect(unknownNames(search(text))).toEqual([]);
    expect(() => expectRequest(search(text), fixture)).toThrow();
  });

  it.each([
    ['words in small letters', 'SELECT', 'select'],
    ['a field in camelCase', 'campaign.end_date_time', 'campaign.endDateTime'],
    ['a text that ends too early', "O\\'Neil", "O'Neil"],
    ['OR', "'REMOVED' AND", "'REMOVED' OR"],
    ['no operator', 'campaign.id > 0', 'campaign.id'],
    ['a clause we never write', 'LIMIT 500', 'LIMIT 500 PARAMETERS include_drafts=true'],
    ['a second query', 'LIMIT 500', 'LIMIT 500; SELECT customer.id FROM customer'],
    ['a trailing comma', 'segments.date FROM', 'segments.date, FROM'],
    ['a comment', 'LIMIT 500', 'LIMIT 500 --'],
    ['no space after a number', 'campaign.id > 0 AND', 'campaign.id > 0AND'],
    ['no space after a text', "'2026-12-20' ORDER", "'2026-12-20'ORDER"],
  ])('is not read with %s', (_label, piece, to) => {
    const text = having(piece, to);
    expect(() => unknownNames(search(text))).toThrow('the query');
    expect(() => expectRequest(search(text), fixture)).toThrow('the query');
  });

  it('fails with a wrong or another member beside the query', () => {
    expect(unknownNames(search(query, { page: 'x' }))).toEqual(['page']);
    for (const rest of [{}, { pageToken: 'page-3' }, { pageToken: 'page-2', pageSize: 5 }]) {
      expect(unknownNames(search(query, rest))).toEqual([]);
      expect(() => expectRequest(search(query, rest), fixture)).toThrow('body');
    }
  });

  it('fails without a query', () => {
    const request = { ...requestOf(fixture), body: '{"pageToken":"page-2"}' };
    expect(() => unknownNames(request)).toThrow('no query');
    expect(() => expectRequest(request, fixture)).toThrow('query');
  });
});

describe('the frame of a request', () => {
  const { url, body } = ADDRESSES['googleAds:mutate'] as Address;
  const fixture = fixtureOf(url, body);
  const right = requestOf(fixture);

  it('may write its header names in any case and its body as bytes', () => {
    const { authorization, ...headers } = HEADERS;
    const bytes = new TextEncoder().encode(right.body as string);
    const request = {
      ...right,
      headers: { ...headers, Authorization: authorization },
      body: bytes,
    };
    expect(unknownNames(request)).toEqual([]);
    expectRequest(request, fixture);
  });

  it.each<[string, Partial<WireRequest>]>([
    ['another method', { method: 'PUT' }],
    ['another account', { url: url.replace('1234567890', '9876543210') }],
    ['a parameter in the address', { url: `${url}?alt=json` }],
    ['a header too few', { headers: { authorization: HEADERS.authorization } }],
    ['a header too many', { headers: { ...HEADERS, 'developer-token': 'x' } }],
    [
      'a header without a value',
      { headers: { ...HEADERS, 'developer-token': undefined as never } },
    ],
    ['a member no request has', { redirect: 'follow' } as Partial<WireRequest>],
    ['a header twice', { headers: { ...HEADERS, Authorization: HEADERS.authorization } }],
    ['another manager', { headers: { ...HEADERS, 'login-customer-id': '1234567890' } }],
    ['no secret named', { secrets: [] }],
    ['a secret too many', { secrets: ['oauthAccessToken', 'developerToken'] }],
    ['a limit nobody asked for', { maxRequestBytes: 6_291_456 }],
    ['an answer limit nobody asked for', { maxResponseBytes: 8_388_608 }],
    ['no body', { body: undefined }],
  ])('fails with %s', (_label, change) => {
    expect(() => expectRequest({ ...right, ...change }, fixture)).toThrow();
  });

  it('keeps the limits of the fixture', () => {
    const file = changed(buildFile(url, body), ['request', 'maxResponseBytes'], 8_388_608);
    const limited = readFixture('invented/build.json', file);
    expectRequest({ ...right, maxResponseBytes: 8_388_608 }, limited);
    expect(() => expectRequest(right, limited)).toThrow('maxResponseBytes');
  });

  it.each([
    ['a member twice', '{"partialFailure":true,"partialFailure":false}'],
    ['a number too large to be exact', '{"validateOnly":9007199254740993}'],
    ['a mark before it', '\ufeff{}'],
    ['its end missing', '{"mutateOperations":['],
  ])('refuses a body with %s', (_label, text) => {
    for (const written of [text, new TextEncoder().encode(text)]) {
      expect(() => unknownNames({ ...right, body: written })).toThrow();
      expect(() => expectRequest({ ...right, body: written }, fixture)).toThrow();
    }
  });

  it.each<[string, Partial<WireRequest>]>([
    ['another version', { url: url.replace('v26', 'v25') }],
    ['another host', { url: url.replace('googleads.', 'ads.') }],
    ['no encryption', { url: url.replace('https', 'http') }],
    ['an address the package does not use', { url: `${ACCOUNT}/campaigns:mutate` }],
    ['a name every object has', { url: `${ACCOUNT}/constructor` }],
    ['more behind the address', { url: `${url}/x` }],
    ['a reading method', { method: 'GET' }],
    ['a body that is no object', { body: '[]' }],
  ])('has no known names with %s', (_label, change) => {
    expect(() => unknownNames({ ...right, ...change })).toThrow();
  });

  it('has no body for the list of accounts', () => {
    const list = 'https://googleads.googleapis.com/v26/customers:listAccessibleCustomers';
    const file = changed(buildFile(list, null), ['request', 'method'], 'GET');
    const without = readFixture('invented/build.json', file);
    const request = requestOf(without);
    expect(request).not.toHaveProperty('body');
    expect(unknownNames(request)).toEqual([]);
    expectRequest(request, without);
    expect(() => unknownNames({ ...request, body: '{}' })).toThrow('no body');
    expect(() => expectRequest({ ...request, body: '' }, without)).toThrow('body');
    expect(() => unknownNames({ ...request, method: 'POST' })).toThrow('address');
  });
});

describe('the extract', () => {
  const file = new URL('./fixtures/v26-fields.json', import.meta.url);
  const text = readFileSync(file, 'utf8');
  const { sources, ads, dataManager, lists } = JSON.parse(text);

  it('is under 400 kB and names both documents', () => {
    expect(Buffer.byteLength(text)).toBeLessThan(400_000);
    expect(sources).toEqual({
      ads: {
        page: 'https://googleads.googleapis.com/$discovery/rest?version=v26',
        revision: expect.stringMatching(/^\d{8}$/),
      },
      dataManager: {
        page: 'https://datamanager.googleapis.com/$discovery/rest?version=v1',
        revision: expect.stringMatching(/^\d{8}$/),
      },
    });
  });

  it('holds every type it names, and lists only of members it has', () => {
    for (const [types, repeated] of [
      [ads, lists.ads],
      [dataManager, lists.dataManager],
    ]) {
      for (const members of Object.values<Json>(types)) {
        for (const member of Object.values(members)) {
          if (typeof member === 'string') expect(types).toHaveProperty([member]);
        }
      }
      for (const [type, names] of Object.entries<string[]>(repeated)) {
        for (const name of names) expect(types).toHaveProperty([type, name]);
      }
    }
  });

  it('is cut to the operations we send', () => {
    expect(ads).not.toHaveProperty('GoogleAdsRow');
    expect(Object.keys(ads.MutateOperation)).toHaveLength(12);
    // Of the two types with this name the one for queries.
    expect(ads.Metrics).toHaveProperty('costMicros', null);
    expect(ads.Metrics).toHaveProperty('conversionsValue', null);
  });
});

describe('a fixture on disk', () => {
  const build = buildFile(`${ACCOUNT}/googleAds:mutate`, { mutateOperations: [budget] });
  const head = Object.fromEntries(Object.entries(build).filter(([name]) => name !== 'request'));
  const answer: Json = {
    ...head,
    status: 200,
    headers: { 'request-id': 'invented' },
    body: { results: [] },
    answer: { ok: true, value: { items: [], nextCursor: null } },
  };
  const failure = {
    class: 'auth',
    code: 'authenticationError.OAUTH_TOKEN_EXPIRED',
    message: 'The token has expired.',
    retryAfterMs: null,
    field: null,
    outcome: 'not_applied',
  };
  const error: Json = { ...answer, status: 401, answer: { ok: false, error: failure } };

  it('is read with the whole context and its markers in place', () => {
    const cursor = { $cursor: { stage: 'ad_group', token: '222' } };
    const fixture = readFixture('invented/answer-second.json', {
      ...answer,
      context: { currency: 'JPY', currencyDigits: 0 },
      input: { cursor, bytes: { $base64: '/9j/4A==' } },
      answer: { ok: true, value: { items: [], nextCursor: cursor } },
    });
    expect(fixture).toMatchObject({ file: 'invented/answer-second.json', kind: 'answer' });
    expect(fixture.context).toEqual({ ...CONTEXT, currency: 'JPY', currencyDigits: 0 });
    const input = fixture.input as { cursor: string; bytes: Uint8Array };
    expect(readCursor(input.cursor, ['ad_group'])).toEqual({ stage: 'ad_group', token: '222' });
    expect(input.bytes).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
    expect(fixture.answer).toEqual({ ok: true, value: { items: [], nextCursor: input.cursor } });
  });

  it.each<[string, unknown, string]>([
    ['JSON', { results: [] }, '{"results":[]}'],
    ['a raw text', { $text: '<html>502</html>' }, '<html>502</html>'],
    ['bytes', { $base64: 'YWJj' }, 'abc'],
    ['nothing', null, ''],
  ])('gives an answer of %s', (_label, body, text) => {
    const response = responseOf(readFixture('invented/answer.json', { ...answer, body }));
    expect(response).toEqual({
      status: 200,
      headers: { 'request-id': 'invented' },
      body: new TextEncoder().encode(text),
    });
  });

  it.each<[string, string, Json]>([
    ['a name of no kind', 'invented/request.json', answer],
    ['a marker that does not exist', 'invented/answer.json', { ...answer, input: { $bytes: '' } }],
    [
      'a marker with more beside it',
      'invented/answer.json',
      { ...answer, input: { $base64: '', x: 1 } },
    ],
    ['a marker inside a body', 'invented/answer.json', { ...answer, body: { a: { $text: 'x' } } }],
    ['bytes that are not base64', 'invented/answer.json', { ...answer, input: { $base64: '?' } }],
    [
      'a cursor without a token',
      'invented/answer.json',
      { ...answer, input: { $cursor: { stage: 'ad' } } },
    ],
  ])('is not read with %s', (_label, file, raw) => {
    expect(() => readFixture(file, raw)).toThrow();
  });

  it('holds a request or an answer, not both', () => {
    expect(() => responseOf(readFixture('invented/build.json', build))).toThrow('no answer');
    const fixture = readFixture('invented/answer.json', answer);
    expect(() => expectRequest(requestOf(fixtureOf(ACCOUNT, {})), fixture)).toThrow('no request');
  });

  it('has no problem when it is right', () => {
    expect(fixtureProblems('setBudget/build.json', build)).toEqual([]);
    expect(fixtureProblems('setBudget/answer.json', answer)).toEqual([]);
    expect(fixtureProblems('setBudget/error-expired.json', error)).toEqual([]);
    // These two refuse everything.
    expect(fixtureProblems('setAccountCap/answer.json', error)).toEqual([]);
    expect(fixtureProblems('manager.closeAccount/answer.json', error)).toEqual([]);
    const { page, read, confirmed, note } = head;
    const hook = { page, read, confirmed, note, body: '{}', key: 'k', verify: true, leads: null };
    expect(fixtureProblems('leadHook/answer.json', hook)).toEqual([]);
  });

  it.each<[string, Json, Path, unknown]>([
    ['no page', build, ['page'], undefined],
    ['a page of somebody else', build, ['page'], 'https://google.com.example.com/ads'],
    ['a page of an account', build, ['page'], `${ACCOUNT}/googleAds:search`],
    ['a day that does not exist', build, ['read'], '2026-02-30'],
    ['a day in another form', build, ['read'], '21-12-2026'],
    ['confirmed as a text', build, ['confirmed'], 'yes'],
    ['no note', build, ['note'], ''],
    ['no context', build, ['context'], undefined],
    ['a context member of no use', build, ['context', 'country'], 'US'],
    ['a context member that says nothing new', build, ['context', 'currency'], 'USD'],
    ['no input', build, ['input'], undefined],
    ['a member of another kind', build, ['status'], 200],
    ['no request', build, ['request'], undefined],
    ['a limit written wrong', build, ['request', 'maxRequestByte'], 5],
    ['no headers', build, ['request', 'headers'], undefined],
    ['a name Google does not know', build, ['request', 'body', 'partialFail'], true],
    ['a status that is none', answer, ['status'], 0],
    ['a header in capitals', answer, ['headers', 'Request-Id'], 'x'],
    ['no body', answer, ['body'], undefined],
    ['an answer that is an error', answer, ['answer'], { ok: false, error: failure }],
    ['an answer with half a form', answer, ['answer', 'value'], undefined],
    ['an error that is an answer', error, ['answer'], { ok: true, value: null }],
    ['an error without its field', error, ['answer', 'error', 'field'], undefined],
  ])('has a problem with %s', (_label, raw, path, to) => {
    const kind = raw === build ? 'build' : raw === answer ? 'answer' : 'error';
    expect(fixtureProblems(`setBudget/${kind}.json`, changed(raw, path, to))).not.toEqual([]);
  });

  /** In two parts, so that no scanner takes this file for a leak. */
  const token = (start: string): string => `${start}${'A1b2C3d4'.repeat(4)}`;

  it.each<[string, unknown]>([
    ['a token of Google', token('ya29.a0')],
    ['a refresh token', token('1//0')],
    ['an API key', token('AIza')],
    ['a header with a token', `Bearer ${token('')}`],
    ['another secret', '{{secret:developerToken}}'],
    ['the invented token outside `errors`', 'ya29.invented'],
    ['a member for a token', { access_token: 'x' }],
    ['a token in bytes', { $base64: btoa(token('ya29.a0')) }],
    ['an address of a person', 'Write to jane.doe@example.org now'],
    ['an address of a person, written for a web address', 'e=max%40web.de'],
    ['an address with spaces', ' Max @ Gmail.com '],
    ['an address that only ends like ours', 'max@notexample.com'],
    ['a phone number', '+1 212 555 1234'],
    ['a phone number of another country', '+33612345678'],
    ['a national phone number', 'call (212) 555-1234'],
    ['a phone number without a sign', { phoneNumber: '2125551234' }],
    ['a phone number beside its name', { fieldType: 'PHONE_NUMBER', fieldValue: '2125551234' }],
    ['a phone number as a number', { phone: 2125551234 }],
    ['a phone number in JSON text', '{"column":"PHONE_NUMBER","text":"2125551234"}'],
    ['an address in JSON text', '{"e":"max\\u0040web.de"}'],
    ['a member for a token in bytes', { $base64: btoa('{"access_token":"x"}') }],
    ['a web address of somebody', 'https://roofing.test/x?gclid=1'],
  ])('has a problem with %s', (_label, value) => {
    const raw = { ...answer, input: { value } };
    expect(fixtureProblems('setBudget/answer.json', raw)).not.toEqual([]);
    expect(fixtureProblems('leadHook/answer.json', { ...head, body: value })).not.toEqual([]);
  });

  it('has no problem with invented values and the examples of Google', () => {
    const input = {
      emails: ['john.smith@EXAMPLE.COM', ' Jane.Doe+x@Gmail.com ', 'j.ane.doe@googlemail.com'],
      phones: ['+18005550199', '+1 (212) 555-0142', '%2B12125550142'],
      phone: '212-555-0142',
      lead: { fieldType: 'PHONE_NUMBER', fieldValue: '2125550142' },
      account: '123-456-7890',
      at: ['2026-12-21 10:00:00-05:00', '2026-12-21T15:00:00.000Z'],
      url: 'https://www.example.com/roof?utm_content=abcdefgh2345',
      hash: '8e621e3d0368'.repeat(5),
      secret: 'Bearer {{secret:oauthAccessToken}}',
    };
    expect(fixtureProblems('setBudget/answer.json', { ...answer, input })).toEqual([]);
    const headers = { 'www-authenticate': 'Bearer realm="https://accounts.google.com/"' };
    const body = {
      message: 'The token ya29.invented is old. 1//invented too: Bearer ya29.invented.',
    };
    const refused = { ...error, input: null, headers, body };
    expect(fixtureProblems('errors/error-token.json', refused)).toEqual([]);
  });
});
