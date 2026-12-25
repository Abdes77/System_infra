// @vitest-environment node
// One test for each finding of the two reviews of 24 December 2026
// (`autobuild/archive/TADG/reports/fable-isolation.review.md` and `fable-money.review.md`) that no
// other test shows. Findings 2 and 5 of the first are in `attacks.test.ts`.
import { describe, expect, it } from 'vitest';
import { googleAds, WIRE_NOTES, wire } from '../src/index.ts';
import { limitMicros, toMinorUp } from '../src/money.ts';
import type {
  CreateAdGroupInput,
  CreateAdInput,
  CreateCampaignInput,
  CreateKeywordsInput,
  SendResultsInput,
  WireContext,
  WireOperation,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import { jsonBody } from './fields.ts';
import { CONTEXT, fixturesOf } from './fixtures.ts';

type Json = Record<string, unknown>;

const { operations: ops } = wire;
const inputOf = <T>(name: string, file = 'build.json'): T =>
  structuredClone(fixturesOf(name).find((f) => f.file === `${name}/${file}`)?.input) as T;
const bodyIn = (name: string, file = 'answer.json'): Json =>
  structuredClone(fixturesOf(name).find((f) => f.file === `${name}/${file}`)?.body) as Json;
const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const isHarmless = (request: WireRequest): boolean =>
  (jsonBody(request) as Json).query === 'SELECT customer.id FROM customer LIMIT 1';
const UNKNOWN = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };
const refused = (code: string, field: string) => ({
  ok: false,
  error: { class: 'invalid', outcome: 'not_applied', code, field },
});

/**
 * The two rules of the transport of the server for a body (`transport/request.ts`, `accounts.ts`),
 * written again: it refuses the whole request, and the second one raises an alarm.
 */
function expectPasses(request: WireRequest, account = CONTEXT.accountId): void {
  expect(String(request.body)).not.toContain('{{secret:');
  const left: unknown[] = [jsonBody(request)];
  while (left.length > 0) {
    const value = left.pop();
    if (typeof value === 'object' && value !== null) left.push(...Object.values(value));
    else if (typeof value === 'string' && /^\s*customers\/[\d%]/i.test(value)) {
      expect(value.split('/')[1]).toBe(account);
    }
  }
  expect(wire.accountOf(request)).toBe(account);
}

/** Texts that keep a whole request back when they stand in it. */
const HOLDING_BACK = [
  'customers/5 stars',
  'customers/24h support',
  'customers/7:x',
  ' customers/5x',
  'customers/%35',
  `customers/${CONTEXT.accountId}:x`,
  'roof {{secret:oauthAccessToken}}',
];

describe('isolation 1: the click id of a visitor', () => {
  const RESULT = inputOf<SendResultsInput>('sendResults').results[0] as WireResult;
  const sendResults = ops.sendResults as NonNullable<typeof ops.sendResults>;

  it.each([
    'customers/7/x',
    'customers%2F7%2Fx',
    '{{secret:oauthAccessToken}}',
    'abc def',
    'abc"',
    'é',
  ])('that reads %j holds nothing back but itself', (gclid) => {
    const nobody = { email: null, phone: null };
    const results: WireResult[] = [
      { ...RESULT, ...nobody, key: 'bad', clickIds: { gclid } },
      { ...RESULT, ...nobody, key: 'next', clickIds: { gclid, wbraid: 'ExampleWbraid0001' } },
      { ...RESULT, key: 'good', clickIds: { gclid: 'ExampleGclid0001' } },
    ];
    const input: SendResultsInput = { conversionId: '888', results };
    const request = sendResults.build(CONTEXT, input);
    expectPasses(request);
    expect(request.body).not.toContain(JSON.stringify(gclid).slice(1, -1));
    const { events } = jsonBody(request) as { events: Json[] };
    expect(events.map(({ adIdentifiers }) => adIdentifiers)).toEqual([
      { wbraid: 'ExampleWbraid0001' },
      { gclid: 'ExampleGclid0001' },
    ]);
    expect(sendResults.parse(CONTEXT, input, answered({}))).toMatchObject({
      ok: true,
      value: [
        { key: 'bad', error: { code: 'no_match_key' } },
        { key: 'next', error: null },
        { key: 'good', error: null },
      ],
    });
  });

  it.each(HOLDING_BACK)('a key that reads %j is refused by itself', (key) => {
    const input = { conversionId: '888', results: [{ ...RESULT, key }, RESULT] };
    const request = sendResults.build(CONTEXT, input);
    expectPasses(request);
    expect((jsonBody(request) as { events: Json[] }).events).toHaveLength(1);
    expect(sendResults.parse(CONTEXT, input, answered({}))).toMatchObject({
      value: [{ key, error: refused('text_not_valid', 'key').error }, { error: null }],
    });
  });
});

describe('isolation 3: texts that keep a request back', () => {
  it.each(HOLDING_BACK)('the keyword %j is refused alone', (bad) => {
    const NOT_VALID = { class: 'invalid', code: 'keyword_not_valid', outcome: 'not_applied' };
    const keywords = inputOf<CreateKeywordsInput>('createKeywords');
    const list = ['roof repair', bad, 'new roof'].map((text) => ({
      text,
      match: 'broad' as const,
    }));
    const create = ops.createKeywords as NonNullable<typeof ops.createKeywords>;
    const negative = ops.addNegativeKeywords as NonNullable<typeof ops.addNegativeKeywords>;
    const texts = list.map(({ text }) => text);
    const id = '111~777~S';
    for (const [request, answer] of [
      [
        create.build(CONTEXT, { ...keywords, keywords: list }),
        create.parse(CONTEXT, { ...keywords, keywords: list }, answered({})),
      ],
      [
        negative.build(CONTEXT, { campaignId: id, texts }),
        negative.parse(CONTEXT, { campaignId: id, texts }, answered({})),
      ],
    ] as const) {
      expectPasses(request);
      expect((jsonBody(request) as { operations: unknown[] }).operations).toHaveLength(2);
      const { value } = answer as { value: { error: { code: string } }[] };
      expect(value[1]?.error).toMatchObject(NOT_VALID);
      expect(value.map(({ error }) => error.code === 'keyword_not_valid')).toEqual([
        false,
        true,
        false,
      ]);
    }
    const campaign = { ...inputOf<CreateCampaignInput>('createCampaign'), negativeKeywords: [bad] };
    expect(ops.createCampaign.parse(CONTEXT, campaign, answered({}))).toMatchObject(
      refused('keyword_not_valid', 'negativeKeywords'),
    );
  });

  it('every other text that holds a placeholder is a refusal and never a throw', () => {
    const SECRET = '{{secret:oauthAccessToken}}';
    const ad = inputOf<CreateAdInput>('createAd');
    const campaign = inputOf<CreateCampaignInput>('createCampaign');
    const both = inputOf<{ group: CreateAdGroupInput; ad: CreateAdInput }>(
      'googleAds.createAssetGroup',
    );
    const form = inputOf<Json & { notify: Json }>('createLeadForm');
    const cases: [WireOperation<never, unknown>, unknown, string][] = [
      [ops.createCampaign, { ...campaign, name: `${SECRET} [${campaign.marker}]` }, 'name'],
      [ops.createAd, { ...ad, headlines: [SECRET, ...ad.headlines.slice(1)] }, 'headlines'],
      [ops.createAd, { ...ad, finalUrl: `${ad.finalUrl}&a=${SECRET}` }, 'finalUrl'],
      [
        googleAds.createAssetGroup,
        { ...both, ad: { ...both.ad, headlines: [...both.ad.headlines, SECRET] } },
        'ad.headlines',
      ],
      [ops.findTargets, { query: SECRET, kind: 'place', country: null }, 'query'],
      [ops.createConversion as never, { name: SECRET, kind: 'won' }, 'name'],
      [ops.createLeadForm as never, { ...form, description: SECRET }, 'description'],
      [
        ops.createLeadForm as never,
        { ...form, notify: { ...form.notify, key: SECRET } },
        'notify.key',
      ],
    ] as [WireOperation<never, unknown>, unknown, string][];
    for (const [operation, input, field] of cases) {
      const request = operation.build(CONTEXT, input as never);
      expect(isHarmless(request), field).toBe(true);
      expectPasses(request);
      for (const response of [answered({}), answered({}, 500)]) {
        const answer = operation.parse(CONTEXT, input as never, response);
        expect(answer).toMatchObject(refused('text_not_valid', field));
        expect(JSON.stringify(answer)).not.toContain('secret:');
      }
    }
    // A cursor is ours: one that holds such a text is none.
    const cursor = Buffer.from(`g1.campaign.${SECRET}`).toString('base64url');
    const figures = inputOf<Json>('readFigures');
    expect(() =>
      ops.readFigures?.build(CONTEXT, { ...figures, level: 'campaign', cursor } as never),
    ).toThrow(TypeError);
  });
});

it('isolation 4: an account is found by the marker at the end of its name only', () => {
  const name = 'Evil [vvvvvvvvvvvv] Ltd [xxxxxxxxxxxx]';
  const body = bodyIn('manager.findAccounts');
  const [row] = body.results as { customerClient: Json }[];
  const only = {
    ...body,
    results: [{ customerClient: { ...row?.customerClient, descriptiveName: name } }],
  };
  const ctx = fixturesOf('manager.findAccounts', 'answer')[0]?.context as WireContext;
  const found = (marker: string): unknown => {
    const answer = wire.manager?.findAccounts.parse(ctx, { cursor: null, marker }, answered(only));
    if (!answer?.ok) throw new Error('the page cannot be read');
    return answer.value.items.map((item) => item.name);
  };
  expect(found('vvvvvvvvvvvv')).toEqual([]);
  expect(found('xxxxxxxxxxxx')).toEqual([name]);
});

describe('isolation 6: accountOf is a whole check by itself', () => {
  const OTHER = '5555555555';
  const ads = ops.setBudget.build(CONTEXT, inputOf('setBudget'));
  const data = ops.sendResults?.build(CONTEXT, inputOf('sendResults')) as WireRequest;
  const with_ = (request: WireRequest, more: Json): WireRequest => ({
    ...request,
    body: JSON.stringify({ ...(jsonBody(request) as Json), ...more }),
  });

  it.each([
    ['linked-customer-id', OTHER],
    ['Linked-Customer-Id', OTHER],
    ['x-goog-user-project', 'other'],
    ['login-customer-id', 'customers/5'],
    ['Login-Customer-Id', OTHER],
    ['Authorization', 'Bearer another'],
    ['Content-Type', 'text/plain'],
  ])('throws for the header %s: %s', (name, value) => {
    for (const request of [ads, data]) {
      expect(wire.accountOf(request)).toBe(CONTEXT.accountId);
      const headers = { ...request.headers, [name]: value };
      expect(() => wire.accountOf({ ...request, headers })).toThrow(TypeError);
    }
  });

  it('takes our manager as login, whoever it is: the transport compares it', () => {
    const headers = { ...ads.headers, 'login-customer-id': OTHER };
    expect(wire.accountOf({ ...ads, headers })).toBe(CONTEXT.accountId);
  });

  it.each(['customerId', 'customer_id', 'CustomerId'])('throws for %s at any depth', (name) => {
    for (const request of [ads, data]) {
      for (const value of [OTHER, CONTEXT.accountId]) {
        for (const more of [
          { [name]: value },
          { x: { [name]: value } },
          { x: [[{ [name]: 5 }]] },
        ]) {
          expect(() => wire.accountOf(with_(request, more))).toThrow(TypeError);
        }
      }
      expect(wire.accountOf(with_(request, { x: name }))).toBe(CONTEXT.accountId);
    }
  });

  it('throws for a text of another account at both hosts, whatever follows the number', () => {
    for (const request of [ads, data]) {
      expect(() => wire.accountOf(with_(request, { x: `customers/${OTHER}:x` }))).toThrow(
        TypeError,
      );
    }
  });
});

describe('money 1: the surcharges of Google', () => {
  it.each(['readFigures', 'googleAds.accountCapFor', 'googleAds.readAccountBudget'])(
    'stand in the note of %s, with the page, the day and the rates',
    (name) => {
      const note = WIRE_NOTES[name]?.note ?? '';
      expect(note).toContain('https://support.google.com/google-ads/answer/9750227');
      expect(note).toContain('2026-12-24');
      expect(note).toContain('on top of');
      for (const rate of [
        'Austria 5 %',
        'United Kingdom 2 %',
        'Spain 3 %',
        'France 2 % (3 % from 2027-01-01)',
        'Italy 2.5 % (3 % from 2027-01-01)',
        'Turkey 4.5 % (2.25 % from 2027-01-01)',
      ]) {
        expect(note).toContain(rate);
      }
      expect(note).toContain('OP5');
      expect(note).toContain(
        'https://support.google.com/google-ads/answer/2375370, read 2026-12-24',
      );
      expect(note).toContain('billing address');
      expect(note).toContain('taken from the next prepayment');
    },
  );
});

it('the notes say how a caller plans places, daily budgets and end days', () => {
  for (const name of ['createCampaign', 'setBudget', 'setEndDay']) {
    const note = WIRE_NOTES[name]?.note ?? '';
    expect(note, name).toMatch(/`largestMovableDaily` of `@erp\/ads`, not with `largestDaily`/);
    expect(note, name).toMatch(/is refused, pause the campaign/);
  }
  expect(WIRE_NOTES.createCampaign?.note).toContain('places in the United States only');
  expect(WIRE_NOTES.readFigures?.note).toContain('`user_location_view`');
});

describe('money 2: digits that are not those of the currency, or a currency nobody knows', () => {
  const campaign = inputOf<CreateCampaignInput>('createCampaign');
  const budget = inputOf<never>('setBudget');
  const bid = { kind: 'campaign', id: '111~777~S', bid: campaign.bid } as never;
  const cap = googleAds.accountCapFor({ billingSetupId: '555', accountBudgetId: null });

  it.each([
    ['USD', 0],
    ['JPY', 2],
    ['KWD', 2],
    ['HUF', 2],
    ['USD', '2' as unknown as number],
    // A currency nobody knows has no digits, whatever the context says.
    ['XYZ', 2],
    ['XYZ', 0],
    ['usd', 2],
    ['', 2],
    [undefined as unknown as string, 2],
    ['toString', 2],
    // Found by the review of the repairs: a list reads as its only text when a table is asked.
    [['USD'] as unknown as string, 2],
    [['JOD'] as unknown as string, 3],
  ])('%s with %j: nothing is built and nothing is read', (currency, currencyDigits) => {
    const ctx = { ...CONTEXT, currency, currencyDigits };
    expect(() => ops.createCampaign.build(ctx, campaign)).toThrow(TypeError);
    expect(() => ops.setBudget.build(ctx, budget)).toThrow(TypeError);
    expect(() => ops.setBid.build(ctx, bid)).toThrow(TypeError);
    expect(() => cap.build(ctx, { moreMinor: 1234, spentMinor: 0 })).toThrow(TypeError);
    for (const [name, operation] of [
      ['readFigures', ops.readFigures],
      ['readSearchTerms', ops.readSearchTerms],
      ['listObjects', ops.listObjects],
      ['getObject', ops.getObject],
      ['findByMarker', ops.findByMarker],
      ['googleAds.readAccountBudget', googleAds.readAccountBudget],
    ] as [string, WireOperation<never, unknown>][]) {
      const answer = operation.parse(ctx, inputOf(name, 'answer.json'), answered(bodyIn(name)));
      expect(answer, name).toMatchObject(UNKNOWN);
    }
  });
});

describe('money 3: an answer that is not one to a search', () => {
  const READS: [string, WireOperation<never, unknown>, unknown][] = [
    ['listObjects', ops.listObjects, { items: [], nextCursor: null }],
    ['getObject', ops.getObject, null],
    ['readFigures', ops.readFigures as never, { items: [], nextCursor: null }],
    ['googleAds.readAccountBudget', googleAds.readAccountBudget, null],
  ];

  it.each(READS)(
    '%s: {} is unknown, and an empty answer of a search is empty',
    (name, one, empty) => {
      const input = inputOf<never>(name, 'answer.json');
      for (const body of [{}, { results: [] }, { fieldMask: '' }, { fieldMask: null }]) {
        expect(one.parse(CONTEXT, input, answered(body)), JSON.stringify(body)).toMatchObject(
          UNKNOWN,
        );
      }
      const answer = one.parse(
        CONTEXT,
        input,
        answered({ fieldMask: 'campaign.id,metrics.costMicros' }),
      );
      expect(answer).toEqual({ ok: true, value: empty });
    },
  );

  // Found by the review of the repairs: without rows, an answer to another question read as
  // "nothing was spent".
  it('readFigures: a fieldMask that does not name the cost is of another question', () => {
    const input = inputOf<never>('readFigures', 'answer.json');
    const read = (fieldMask: string) =>
      (ops.readFigures as WireOperation<never, unknown>).parse(
        CONTEXT,
        input,
        answered({ fieldMask }),
      );
    for (const fieldMask of [
      'customer.id',
      'campaign.id,campaign.name,campaign.status',
      'customer.id,segments.date,metrics.clicks',
      'customer.id,xmetrics.costMicros',
      'customer.id,metrics.costMicrosTotal',
      'metrics',
    ]) {
      expect(read(fieldMask), fieldMask).toMatchObject(UNKNOWN);
    }
    const whole = bodyIn('readFigures').fieldMask as string;
    expect(whole).toContain('metrics.costMicros');
    for (const fieldMask of [whole, 'metrics.costMicros', 'customer.id, metrics.cost_micros']) {
      expect(read(fieldMask), fieldMask).toEqual({
        ok: true,
        value: { items: [], nextCursor: null },
      });
    }
  });
});

describe('money 4: amounts in what Google bills', () => {
  const euro = (currency: string, currencyDigits: number): WireContext => ({
    ...CONTEXT,
    currency,
    currencyDigits,
  });

  it.each([
    ['JOD', 3, 12_345, '12340000'],
    ['JOD', 3, 12_340, '12340000'],
    ['JOD', 3, 10, '10000'],
    ['TND', 3, 9_999, '9990000'],
    ['RSD', 2, 1_234, '12000000'],
    ['RSD', 2, 1_200, '12000000'],
    ['USD', 2, 1_234, '12340000'],
    ['JPY', 0, 1_234, '1234000000'],
    ['KWD', 3, 12_345, '12345000'],
    ['HUF', 0, 1, '1000000'],
  ])(
    '%s with %i digits, %i: %s micros in budget, bid and cap',
    (currency, digits, minor, micros) => {
      const ctx = euro(currency, digits);
      expect(limitMicros(ctx, minor)).toBe(micros);
      const campaign = {
        ...inputOf<CreateCampaignInput>('createCampaign'),
        dailyMinor: minor,
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: minor } as const,
      };
      expect(ops.createCampaign.build(ctx, campaign).body).toContain(`"amountMicros":"${micros}"`);
      expect(ops.createCampaign.build(ctx, campaign).body).toContain(
        `"cpcBidCeilingMicros":"${micros}"`,
      );
      const budget = { kind: 'campaign', id: '111~777~S', dailyMinor: minor } as const;
      expect(ops.setBudget.build(ctx, budget).body).toContain(`"amountMicros":"${micros}"`);
      const cap = googleAds.accountCapFor({ billingSetupId: '555', accountBudgetId: '999' });
      expect(cap.build(ctx, { moreMinor: minor - 1, spentMinor: 1 }).body).toContain(
        `"proposedSpendingLimitMicros":"${micros}"`,
      );
    },
  );

  it.each([
    ['JOD', 3, 9],
    ['TND', 3, 1],
    ['RSD', 2, 99],
  ])(
    '%s: %i digits, %i is below the smallest amount and refused, never sent as 0',
    (currency, digits, minor) => {
      const ctx = euro(currency, digits);
      const campaign = inputOf<CreateCampaignInput>('createCampaign');
      const click = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: minor } as const;
      const cost = { strategy: 'target_cost', targetMinor: minor, maxClickMinor: null } as const;
      const cap = googleAds.accountCapFor({ billingSetupId: '555', accountBudgetId: null });
      const cases = [
        [ops.createCampaign, { ...campaign, dailyMinor: minor }, 'dailyMinor'],
        [ops.createCampaign, { ...campaign, bid: click }, 'bid.maxClickMinor'],
        [ops.setBudget, { kind: 'campaign', id: '1~2~S', dailyMinor: minor }, 'dailyMinor'],
        [ops.setBid, { kind: 'campaign', id: '1~2~S', bid: click }, 'bid.maxClickMinor'],
        [ops.setBid, { kind: 'campaign', id: '1~2~D', bid: cost }, 'bid.targetMinor'],
        [cap, { moreMinor: minor, spentMinor: 0 }, 'moreMinor'],
      ] as unknown as [WireOperation<unknown, unknown>, unknown, string][];
      for (const [operation, input, field] of cases) {
        expect(isHarmless(operation.build(ctx, input)), field).toBe(true);
        expect(operation.parse(ctx, input, answered({}))).toMatchObject(
          refused('amount_too_small', field),
        );
      }
    },
  );
});

describe('money 6: the ages and gender of a search ad group', () => {
  const group = inputOf<CreateAdGroupInput>('createAdGroup');
  const aimed = (more: Partial<CreateAdGroupInput['targeting']>): CreateAdGroupInput => ({
    ...group,
    targeting: { ...group.targeting, ageMin: null, ageMax: null, gender: 'all', ...more },
  });

  it('are sent as exclusions of the ad group', () => {
    const request = ops.createAdGroup.build(
      CONTEXT,
      aimed({ ageMin: 25, ageMax: 44, gender: 'female' }),
    );
    const { mutateOperations } = jsonBody(request) as { mutateOperations: Json[] };
    const [first, ...limits] = mutateOperations;
    expect(first).toHaveProperty('adGroupOperation.create.type', 'SEARCH_STANDARD');
    expect(limits).toHaveLength(7);
    for (const limit of limits) {
      expect(limit).toMatchObject({
        adGroupCriterionOperation: {
          create: { adGroup: 'customers/1234567890/adGroups/-1', negative: true },
        },
      });
    }
  });

  it('are refused where Google has no such step, and none sends none', () => {
    for (const more of [{ ageMin: 21 }, { ageMax: 30 }]) {
      const [name] = Object.keys(more);
      expect(ops.createAdGroup.parse(CONTEXT, aimed(more), answered({}))).toMatchObject(
        refused('age_not_supported', `targeting.${name}`),
      );
    }
    const { mutateOperations } = jsonBody(ops.createAdGroup.build(CONTEXT, aimed({}))) as Json;
    expect(mutateOperations).toHaveLength(1);
  });

  it('a note says what is the campaign’s', () => {
    expect(WIRE_NOTES.createAdGroup?.note).toMatch(
      /the campaign has them: places, languages, bid and end/,
    );
  });
});

describe('money 7: what was spent or may be spent is read rounded up', () => {
  it.each([
    ['0', 0, 0],
    ['1', 0, 1],
    ['490000', 0, 1],
    ['1490000', 0, 2],
    ['100490000', 0, 101],
    ['12340000', 2, 1234],
    ['12340001', 2, 1235],
    ['9007199254740991000000', 0, Number.MAX_SAFE_INTEGER],
  ])('%s with %i digits is %i', (micros, digits, minor) => {
    expect(toMinorUp(micros, digits)).toBe(minor);
  });

  it('a cost and a daily budget in forints; a conversion value stays half up', () => {
    const ctx = { ...CONTEXT, currency: 'HUF', currencyDigits: 0 };
    const row = (costMicros: string, conversionsValue: number): Json => ({
      customer: { resourceName: 'customers/1234567890', id: '1234567890' },
      segments: { date: '2026-12-01' },
      metrics: { costMicros, conversionsValue },
    });
    const figures = { level: 'account', from: '2026-12-01', to: '2026-12-01', cursor: null };
    const results = [row('490000', 0.4), row('1490000', 0.5), row('2000000', 2)];
    const answer = ops.readFigures?.parse(
      ctx,
      figures as never,
      answered({ fieldMask: 'customer.id,metrics.costMicros', results }),
    );
    expect(answer).toMatchObject({
      value: {
        items: [
          { spendMinor: 1, valueMinor: 0 },
          { spendMinor: 2, valueMinor: 1 },
          { spendMinor: 2, valueMinor: 2 },
        ],
      },
    });
    const body = bodyIn('listObjects');
    const [first] = body.results as { campaignBudget: Json }[];
    const budget = { ...first?.campaignBudget, period: 'DAILY', amountMicros: '100490000' };
    const listed = ops.listObjects.parse(
      ctx,
      inputOf('listObjects', 'answer.json'),
      answered({ ...body, results: [{ ...first, campaignBudget: budget }] }),
    );
    expect(listed).toMatchObject({ value: { items: [{ dailyMinor: 101 }] } });
  });
});

it('money 8: any limit of age leaves out the people of unknown age', () => {
  const campaign = inputOf<CreateCampaignInput>('createCampaign');
  for (const [ageMin, ageMax, unknown] of [
    [null, 34, true],
    [18, null, true],
    [18, 34, true],
    [25, null, true],
    [null, null, false],
  ] as const) {
    const targeting = { ...campaign.targeting, ageMin, ageMax };
    const { body } = ops.createCampaign.build(CONTEXT, { ...campaign, targeting });
    expect(String(body).includes('AGE_RANGE_UNDETERMINED'), `${ageMin} ${ageMax}`).toBe(unknown);
  }
});

it('money 9: only an approved account budget is the one that runs', () => {
  const body = bodyIn('googleAds.readAccountBudget');
  const [row] = body.results as { accountBudget: Json }[];
  const read = (status: unknown) =>
    googleAds.readAccountBudget.parse(
      CONTEXT,
      {},
      answered({ ...body, results: [{ accountBudget: { ...row?.accountBudget, status } }] }),
    );
  expect(read('APPROVED')).toMatchObject({ ok: true, value: { accountBudgetId: '999' } });
  for (const status of ['PENDING', 'CANCELLED', 'UNKNOWN', 'approved']) {
    expect(read(status), status).toEqual({ ok: true, value: null });
  }
  // Without a status nobody knows; null would make the caller propose a second budget.
  expect(read(null)).toMatchObject(UNKNOWN);
});

describe('money 11: the limits in the answer are those of what was made', () => {
  it.each([
    ['createCampaign', 'campaignCriterionResult', 'campaignCriteria/999~2840'],
    ['createCampaign', 'campaignCriterionResult', 'campaigns/5'],
    ['createCampaign', 'campaignCriterionResult', 'campaignCriteria/111'],
    ['createAdGroup', 'adGroupCriterionResult', 'adGroupCriteria/999~10'],
    ['createAdGroup', 'adGroupCriterionResult', 'campaignCriteria/222~10'],
  ] as const)('%s: %s %s is unknown', (name, result, other) => {
    const body = bodyIn(name) as { mutateOperationResponses: Record<string, Json>[] };
    const operation = ops[name] as WireOperation<never, unknown>;
    const input = inputOf<never>(name, 'answer.json');
    expect(operation.parse(CONTEXT, input, answered(body)).ok).toBe(true);
    const at = body.mutateOperationResponses.findLastIndex((one) => result in one);
    body.mutateOperationResponses[at] = {
      [result]: { resourceName: `customers/1234567890/${other}` },
    };
    expect(operation.parse(CONTEXT, input, answered(body))).toMatchObject(UNKNOWN);
  });
});
