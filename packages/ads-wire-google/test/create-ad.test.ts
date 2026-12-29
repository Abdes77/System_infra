// @vitest-environment node
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import mobiles from 'libphonenumber-js/examples.mobile.json';
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { createAd } from '../src/create/ad.ts';
import { createAdGroup } from '../src/create/ad-group.ts';
import { callAsset, callLinks, failureOf, isLinkThere, leadFormLink } from '../src/create/links.ts';
import type { JsonObject } from '../src/read.ts';
import type {
  CreateAdGroupInput,
  CreateAdInput,
  WireAnswer,
  WireError,
  WireMedia,
  WireOperation,
  WireResponse,
} from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

const inputOf = <I>(file: string): I => {
  const operation = file.slice(0, file.indexOf('/'));
  const found = fixturesOf(operation).find((f) => f.file === file);
  if (found === undefined) throw new Error(`${file} is missing`);
  return found.input as I;
};
const GROUP = inputOf<CreateAdGroupInput>('createAdGroup/build.json');
const DG_GROUP = inputOf<CreateAdGroupInput>('createAdGroup/build-demand_gen.json');
const AD = inputOf<CreateAdInput>('createAd/build.json');
const DG_AD = inputOf<CreateAdInput>('createAd/build-demand_gen.json');
const PMAX = { campaignId: '112~778~P', campaignKind: 'performance_max' } as const;
const PHONE = '+12025550123';

const HARMLESS = { query: 'SELECT customer.id FROM customer LIMIT 1' };
const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `Text ${i + 1}`);
const pictures = (n: number, ratio: WireMedia['ratio'] = '1:1'): WireMedia[] =>
  Array.from({ length: n }, (_, i) => ({ platformId: String(701 + i), ratio }));

function bodyOf<I>(operation: WireOperation<I, { id: string }>, input: I): JsonObject {
  const request = operation.build(CONTEXT, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(CONTEXT.accountId);
  return jsonBody(request) as JsonObject;
}
const operationsOf = <I>(operation: WireOperation<I, { id: string }>, input: I): JsonObject[] =>
  bodyOf(operation, input).mutateOperations as JsonObject[];

/** The code and field of the refusal, which holds whatever comes back; null when there is none. */
function refusedAs<I>(
  operation: WireOperation<I, { id: string }>,
  input: I,
): [string, string | null] | null {
  const body = bodyOf(operation, input);
  if (!('query' in body)) return null;
  expect(body).toEqual(HARMLESS);
  const made = {
    mutateOperationResponses: [
      {
        adGroupResult: { resourceName: 'customers/1234567890/adGroups/222' },
        adGroupAdResult: { resourceName: 'customers/1234567890/adGroupAds/222~444' },
      },
    ],
  };
  const answers = [answered(made), answered({ error: {} }, 500), answered('<html>', 403)].map(
    (response): WireAnswer<{ id: string }> => operation.parse(CONTEXT, input, response),
  );
  const [first] = answers;
  if (first === undefined || first.ok) throw new Error('a refused input was answered with success');
  for (const answer of answers) expect(answer).toEqual(first);
  expect(first.error).toMatchObject({ class: 'invalid', outcome: 'not_applied' });
  return [first.error.code, first.error.field];
}

function expectBroken<I>(operation: WireOperation<I, { id: string }>, input: I): void {
  let thrown: unknown;
  try {
    operation.build(CONTEXT, input);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  // Never a value of the input.
  expect((thrown as TypeError).message).not.toMatch(/\d{3}|example|Roof|Spring|yz23|mnop/);
  expect(operation.parse(CONTEXT, input, answered({}))).toMatchObject({
    ok: false,
    error: { class: 'unknown', outcome: 'unknown' },
  });
}

describe.each([
  ['createAdGroup', createAdGroup as WireOperation<unknown, { id: string }>],
  ['createAd', createAd as WireOperation<unknown, { id: string }>],
])('%s, the fixtures', (name, operation) => {
  const fixtures = fixturesOf(name);

  it('changes, and has fixtures of each sort', () => {
    expect(operation.effect).toBe('change');
    expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    const request = operation.build(f.context, f.input);
    expect(unknownNames(request)).toEqual([]);
    expect(accountOf(request)).toBe(f.context.accountId);
    if (f.kind === 'build') expectRequest(request, f);
    else expect(operation.parse(f.context, f.input, responseOf(f))).toEqual(f.answer);
  });
});

describe('createAdGroup', () => {
  const aimed = (
    targeting: Partial<CreateAdGroupInput['targeting']>,
    input = DG_GROUP,
  ): CreateAdGroupInput => ({ ...input, targeting: { ...input.targeting, ...targeting } });

  it.each<[string, Partial<CreateAdGroupInput['targeting']>]>([
    ['no limit', {}],
    ['an age', { ageMin: 18, ageMax: 64 }],
    ['a gender', { gender: 'male' }],
  ])('switches optimized targeting off on Demand Gen with %s', (_what, targeting) => {
    const [first, ...limits] = operationsOf(createAdGroup, aimed(targeting));
    const { create } = (first as { adGroupOperation: { create: JsonObject } }).adGroupOperation;
    expect(create.optimizedTargetingEnabled).toBe(false);
    expect(create).not.toHaveProperty('type');
    expect(create).not.toHaveProperty('audienceSetting');
    for (const limit of limits) {
      expect(limit).toMatchObject({
        adGroupCriterionOperation: { create: { adGroup: create.resourceName, negative: true } },
      });
    }
    expect(bodyOf(createAdGroup, aimed(targeting))).not.toHaveProperty('partialFailure');
  });

  it.each(['interest', 'industry', 'job_function', 'seniority', 'firm_size', 'audience'] as const)(
    'refuses the target %s on both kinds',
    (facet) => {
      const targets = [{ facet, id: '80432', label: 'x' }];
      for (const input of [GROUP, DG_GROUP]) {
        expect(refusedAs(createAdGroup, aimed({ targets }, input))).toEqual([
          'target_not_supported',
          'targeting.targets',
        ]);
      }
    },
  );

  it('answers the first refusal that fits', () => {
    const wrong = { targets: [{ facet: 'interest', id: '1', label: 'x' }], ageMin: 30 } as const;
    const targeting = { ...wrong, targets: [...wrong.targets] };
    expect(refusedAs(createAdGroup, { ...aimed(targeting), ...PMAX })?.[0]).toBe(
      'asset_group_needs_ad',
    );
    expect(refusedAs(createAdGroup, aimed(targeting))?.[0]).toBe('target_not_supported');
    expect(refusedAs(createAdGroup, aimed({ ageMin: 30, ageMax: 31 }))).toEqual([
      'age_not_supported',
      'targeting.ageMin',
    ]);
    expect(refusedAs(createAdGroup, aimed({ ageMax: 65 }))).toEqual([
      'age_not_supported',
      'targeting.ageMax',
    ]);
    const other = { campaignId: '114~779~O', campaignKind: 'feed' } as const;
    expect(refusedAs(createAdGroup, { ...GROUP, ...other })?.[0]).toBe('kind_not_supported');
    expect(refusedAs(createAdGroup, GROUP)).toBeNull();
    expect(refusedAs(createAdGroup, aimed({ ageMin: 25, ageMax: 64 }))).toBeNull();
  });

  it.each<[string, CreateAdGroupInput]>([
    ['a campaign of another kind', { ...GROUP, campaignId: '113~779~D' }],
    ['Performance Max with a search campaign', { ...GROUP, campaignKind: 'performance_max' }],
    ['a kind Google does not have', { ...GROUP, campaignKind: 'feed' }],
    ['no campaign id', { ...GROUP, campaignId: '111' }],
    ['a budget of its own', { ...GROUP, dailyMinor: 5000 }],
    ['a budget of 0', { ...DG_GROUP, dailyMinor: 0 }],
    ['a name without its marker', { ...GROUP, name: 'Roof repair' }],
    ['another marker in the name', { ...GROUP, marker: 'mnopqrstuvwy' }],
    ['no known status', { ...GROUP, status: 'removed' as 'paused' }],
    ['no known gender', aimed({ gender: 'x' as 'all' })],
  ])('throws for %s', (_what, input) => expectBroken(createAdGroup, input));

  const made = (resourceName: unknown) => ({
    mutateOperationResponses: [{ adGroupResult: { resourceName } }],
  });
  it.each<[string, unknown]>([
    ['nothing', {}],
    ['an empty entry', { mutateOperationResponses: [{}] }],
    ['another account', made('customers/9876543210/adGroups/222')],
    ['another object', made('customers/1234567890/campaigns/222')],
    ['the number we made up', made('customers/1234567890/adGroups/-1')],
    ['an ad', made('customers/1234567890/adGroups/222~444')],
  ])('is unknown when the answer has %s', (_what, body) => {
    expect(createAdGroup.parse(CONTEXT, GROUP, answered(body))).toMatchObject({
      ok: false,
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });
});

describe('createAd, the number of parts', () => {
  const incomplete = (field: string) => ['ad_not_complete', field];
  it.each<[string, Partial<CreateAdInput>, string | null]>([
    ['2 headlines', { headlines: many(2) }, 'headlines'],
    ['3 headlines', { headlines: many(3) }, null],
    ['15 headlines', { headlines: many(15) }, null],
    ['16 headlines', { headlines: many(16) }, 'headlines'],
    ['1 description', { descriptions: many(1) }, 'descriptions'],
    ['2 descriptions', { descriptions: many(2) }, null],
    ['4 descriptions', { descriptions: many(4) }, null],
    ['5 descriptions', { descriptions: many(5) }, 'descriptions'],
    ['no path', { paths: [] }, null],
    ['2 paths', { paths: many(2) }, null],
    ['3 paths', { paths: many(3) }, 'paths'],
  ])('search with %s', (_what, more, field) => {
    expect(refusedAs(createAd, { ...AD, ...more })).toEqual(field && incomplete(field));
  });

  it.each<[string, Partial<CreateAdInput>, string | null]>([
    ['no headline', { headlines: [] }, 'headlines'],
    ['1 headline', { headlines: many(1) }, null],
    ['5 headlines', { headlines: many(5) }, null],
    ['6 headlines', { headlines: many(6) }, 'headlines'],
    ['no description', { descriptions: [] }, 'descriptions'],
    ['1 description', { descriptions: many(1) }, null],
    ['5 descriptions', { descriptions: many(5) }, null],
    ['6 descriptions', { descriptions: many(6) }, 'descriptions'],
    ['a blank business name', { businessName: ' ' }, 'businessName'],
    ['no logo', { logos: [] }, 'logos'],
    ['1 logo', { logos: pictures(1) }, null],
    ['5 logos', { logos: pictures(5) }, null],
    ['6 logos', { logos: pictures(6) }, 'logos'],
    ['a logo of 4:5', { logos: [...pictures(1), ...pictures(1, '4:5')] }, 'logos'],
    ['a logo of 16:9', { logos: pictures(1, '16:9') }, 'logos'],
    ['no image', { images: [] }, 'images'],
    ['1 square image', { images: pictures(1) }, null],
    ['1 wide image', { images: pictures(1, '1.91:1') }, null],
    ['20 images', { images: [...pictures(12), ...pictures(8, '9:16')] }, null],
    ['21 images', { images: [...pictures(12), ...pictures(9, '9:16')] }, 'images'],
    ['an image of 16:9', { images: [...pictures(1), ...pictures(1, '16:9')] }, 'images'],
    ['upright images only', { images: [...pictures(2, '4:5'), ...pictures(2, '9:16')] }, 'images'],
  ])('Demand Gen with %s', (_what, more, field) => {
    expect(refusedAs(createAd, { ...DG_AD, ...more })).toEqual(field && incomplete(field));
  });

  it('answers the first refusal that fits', () => {
    const none = { headlines: [], leadFormId: '666', phone: PHONE };
    expect(refusedAs(createAd, { ...DG_AD, ...none })?.[0]).toBe('lead_form_not_supported');
    expect(refusedAs(createAd, { ...DG_AD, ...none, leadFormId: null })?.[0]).toBe(
      'phone_not_supported',
    );
    expect(refusedAs(createAd, { ...DG_AD, headlines: [] })?.[0]).toBe('ad_not_complete');
    expect(refusedAs(createAd, { ...AD, ...none })?.[0]).toBe('ad_not_complete');
    expect(refusedAs(createAd, { ...AD, ...none, ...PMAX })?.[0]).toBe('asset_group_needs_ad');
    const other = { campaignId: '114~779~O', campaignKind: 'product' } as const;
    expect(refusedAs(createAd, { ...AD, ...other })?.[0]).toBe('kind_not_supported');
  });
});

describe('createAd, what is sent', () => {
  const adOf = (input: CreateAdInput): JsonObject => {
    const [first] = operationsOf(createAd, input);
    return (first as { adGroupAdOperation: { create: { ad: JsonObject } } }).adGroupAdOperation
      .create.ad;
  };

  it('keeps every text and image, the most there can be', () => {
    const ratios = ['1:1', '1.91:1', '4:5', '9:16'] as const;
    const images = pictures(20).map((image, i) => ({
      ...image,
      ratio: ratios[i % 4] as WireMedia['ratio'],
    }));
    const ad = adOf({ ...DG_AD, headlines: many(5), descriptions: many(5), images })
      .demandGenMultiAssetAd as Record<string, { asset: string }[]>;
    const lists = ['square', '', 'portrait', 'tallPortrait'].map((name) =>
      name === '' ? 'marketingImages' : `${name}MarketingImages`,
    );
    lists.forEach((list, at) => {
      expect(ad[list]?.map(({ asset }) => asset)).toEqual(
        images
          .filter((_, i) => i % 4 === at)
          .map(({ platformId }) => `customers/1234567890/assets/${platformId}`),
      );
    });
    expect(ad.headlines).toHaveLength(5);
    expect(ad.descriptions).toHaveLength(5);
  });

  it.each([
    ['learn_more', 'Learn More'],
    ['contact_us', 'Contact Us'],
    ['get_quote', 'Get Quote'],
    ['book_now', 'Book Now'],
    ['call_now', 'Call Now'],
    ['shop_now', 'Shop Now'],
    ['sign_up', 'Sign Up'],
  ] as const)('writes the button %s as %s, on Demand Gen only', (callToAction, text) => {
    expect(adOf({ ...DG_AD, callToAction }).demandGenMultiAssetAd).toMatchObject({
      callToActionText: text,
    });
    expect(JSON.stringify(adOf({ ...AD, callToAction }))).not.toContain(text);
  });

  it('leaves out what the ad has no field for', () => {
    const extra = {
      longHeadlines: many(1),
      primaryTexts: many(1),
      videos: pictures(1),
      productIds: ['1'],
    };
    expect(bodyOf(createAd, { ...AD, ...extra, images: pictures(1), logos: pictures(1) })).toEqual(
      bodyOf(createAd, AD),
    );
    expect(bodyOf(createAd, { ...DG_AD, ...extra, paths: many(3) })).toEqual(
      bodyOf(createAd, DG_AD),
    );
  });

  it.each([AD, DG_AD])('always holds the marker in the suffix', (input) => {
    expect(adOf(input).finalUrlSuffix).toContain(input.marker);
  });

  it.each<[string, CreateAdInput]>([
    [
      'an address without the marker',
      { ...AD, finalUrl: 'https://example.com/?utm_source=google' },
    ],
    ['the marker elsewhere', { ...AD, finalUrl: `https://example.com/${AD.marker}?utm_source=a` }],
    ['an address that is not https', { ...AD, finalUrl: AD.finalUrl.replace('https', 'http') }],
    ['a campaign of another kind', { ...AD, campaignId: '113~779~D' }],
    ['an asset group', { ...AD, adGroupId: 'g333' }],
    ['no ad group', { ...AD, adGroupId: '' }],
    ['a name without its marker', { ...AD, name: 'Roof repair ad' }],
    ['no known status', { ...AD, status: 'x' as 'paused' }],
    ['no known button', { ...DG_AD, callToAction: 'toString' as 'sign_up' }],
    ['no known ratio', { ...DG_AD, images: pictures(1, '3:2' as '1:1') }],
    ['an image that is no number', { ...DG_AD, images: [{ platformId: '1/2', ratio: '1:1' }] }],
    ['a logo that is no number', { ...DG_AD, logos: [{ platformId: '', ratio: '1:1' }] }],
    ['a form that is no number', { ...AD, leadFormId: 'x' }],
    ['a phone that cannot be read', { ...AD, phone: '2025550123' }],
  ])('throws for %s', (_what, input) => expectBroken(createAd, input));
});

describe('the phone number', () => {
  it.each([
    ['+12025550123', 'US', '2025550123'],
    ['+14165550123', 'CA', '4165550123'],
    ['+17875550123', 'PR', '7875550123'],
    ['+18005550199', 'US', '8005550199'],
  ])('%s is of %s', (phone, countryCode, phoneNumber) => {
    expect(callAsset(phone)).toEqual({ countryCode, phoneNumber });
  });

  // The library's own example of each country, so that no number stands here.
  it('is the same number again when it is read in its country, for every country', () => {
    const numbers = Object.entries(mobiles).map(
      ([country, national]) =>
        parsePhoneNumberFromString(national, country as 'US')?.number as string,
    );
    expect(numbers.length).toBeGreaterThan(200);
    for (const number of numbers) {
      const { countryCode, phoneNumber } = callAsset(number);
      expect(parsePhoneNumberFromString(phoneNumber, countryCode as 'US')?.number).toBe(number);
    }
    const countries = new Set(numbers.map((number) => callAsset(number).countryCode));
    for (const country of ['DE', 'FR', 'GB', 'IT', 'NL', 'SE']) {
      expect(countries).toContain(country);
    }
  });

  it.each([
    ['nothing', ''],
    ['no country', '2025550123'],
    ['spaces', '+1 202 555 0123'],
    ['an extension', '+12025550123 ext. 5'],
    ['a digit too few', '+1202555012'],
    ['a digit too many', '+120255501234'],
    // Here the country is known from its code alone.
    ['far too few digits for its country', '+4912'],
    ['an area nobody has', '+15555550123'],
    ['no text', 12025550123 as unknown as string],
  ])('throws for %s', (_what, phone) => {
    expect(() => callAsset(phone)).toThrow(
      new TypeError('phone is not a full number of a known country'),
    );
  });

  it('is linked to a campaign as in the fixtures of Performance Max', () => {
    for (const f of fixturesOf('googleAds.linkCampaignAssets', 'build')) {
      const { campaignId, leadFormId, phone } = f.input as {
        campaignId: string;
        leadFormId: string | null;
        phone: string | null;
      };
      const { body } = f.request as { body: { mutateOperations?: JsonObject[] } };
      if (body.mutateOperations === undefined) continue;
      const id = campaignId.slice(0, campaignId.indexOf('~'));
      expect([
        ...(leadFormId === null ? [] : [leadFormLink(f.context, id, leadFormId)]),
        ...(phone === null ? [] : callLinks(f.context, { kind: 'campaign', id }, phone)),
      ]).toEqual(body.mutateOperations);
    }
  });
});

// ---------- an answer with links ----------

type Failure = [index: number | null, group: string, code: string];
const AD_MADE = { adGroupAdResult: { resourceName: 'customers/1234567890/adGroupAds/222~444' } };
const FORM_MADE = {
  campaignAssetResult: { resourceName: 'customers/1234567890/campaignAssets/111~666~LEAD_FORM' },
};
const PHONE_MADE = { assetResult: { resourceName: 'customers/1234567890/assets/667' } };
const CALL_MADE = {
  adGroupAssetResult: { resourceName: 'customers/1234567890/adGroupAssets/222~667~CALL' },
};
const partly = (mutateOperationResponses: unknown[], failures: Failure[], grpc = 3) => ({
  mutateOperationResponses,
  partialFailureError: {
    code: grpc,
    message: 'Request contains an invalid argument.',
    details: [
      {
        '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
        errors: failures.map(([index, group, code]) => ({
          errorCode: { [group]: code },
          message: 'Not possible.',
          location: {
            fieldPathElements: [
              index === null ? { fieldName: 'x' } : { fieldName: 'mutate_operations', index },
            ],
          },
        })),
      },
    ],
  },
});

describe('createAd, the answer with links', () => {
  const BOTH: CreateAdInput = { ...AD, leadFormId: '666', phone: PHONE };
  const parse = (body: unknown, input = BOTH) => createAd.parse(CONTEXT, input, answered(body));
  const there = (index: number): Failure => [index, 'mutateError', 'RESOURCE_ALREADY_EXISTS'];
  const parentFailed: Failure = [3, 'newResourceCreationError', 'TEMP_ID_RESOURCE_HAD_ERRORS'];
  const SUCCESS = { ok: true, value: { id: '222~444' } };

  it('sends ad, form, number and its link in this order', () => {
    expect(operationsOf(createAd, BOTH).map((one) => Object.keys(one)[0])).toEqual([
      'adGroupAdOperation',
      'campaignAssetOperation',
      'assetOperation',
      'adGroupAssetOperation',
    ]);
  });

  it('is success when everything was made, or a link was there', () => {
    const all = [AD_MADE, FORM_MADE, PHONE_MADE, CALL_MADE];
    expect(parse({ mutateOperationResponses: all })).toEqual(SUCCESS);
    expect(parse(partly([AD_MADE, {}, PHONE_MADE, CALL_MADE], [there(1)]))).toEqual(SUCCESS);
    expect(parse(partly([AD_MADE, {}, PHONE_MADE, {}], [there(1), there(3)]))).toEqual(SUCCESS);
    // The other form an empty entry may have (OP14).
    const empty = { campaignAssetResult: {} };
    expect(parse(partly([AD_MADE, empty, PHONE_MADE, CALL_MADE], [there(1)]))).toEqual(SUCCESS);
  });

  const LINK_ERROR: Failure = [1, 'assetLinkError', 'CUSTOMER_NOT_VERIFIED'];
  const AD_ERROR: Failure = [0, 'adError', 'LINE_TOO_WIDE'];
  const PHONE_ERROR: Failure = [2, 'assetError', 'CALL_INVALID_PHONE_NUMBER'];
  it.each<[string, unknown, string, WireError['outcome']]>([
    [
      'the ad alone failed',
      partly([{}, FORM_MADE, PHONE_MADE, CALL_MADE], [AD_ERROR]),
      'adError.LINE_TOO_WIDE',
      'unknown',
    ],
    [
      'the ad failed after a link in the list of errors',
      partly([{}, {}, PHONE_MADE, CALL_MADE], [LINK_ERROR, AD_ERROR]),
      'adError.LINE_TOO_WIDE',
      'unknown',
    ],
    [
      'everything failed',
      partly([{}, {}, {}, {}], [AD_ERROR, LINK_ERROR, PHONE_ERROR, parentFailed]),
      'adError.LINE_TOO_WIDE',
      'not_applied',
    ],
    [
      'the ad failed and the form was linked before',
      partly([{}, {}, {}, {}], [AD_ERROR, there(1), PHONE_ERROR, parentFailed]),
      'adError.LINE_TOO_WIDE',
      'not_applied',
    ],
    [
      'everything failed, one by a fault of Google',
      partly(
        [{}, {}, {}, {}],
        [AD_ERROR, [1, 'internalError', 'INTERNAL_ERROR'], PHONE_ERROR, parentFailed],
      ),
      'adError.LINE_TOO_WIDE',
      'unknown',
    ],
    [
      'one operation has neither result nor error',
      partly([{}, {}, {}, {}], [AD_ERROR, PHONE_ERROR, parentFailed]),
      'adError.LINE_TOO_WIDE',
      'unknown',
    ],
    [
      'a link that was there hides no other failure',
      partly([AD_MADE, {}, {}, {}], [there(1), PHONE_ERROR, parentFailed]),
      'assetError.CALL_INVALID_PHONE_NUMBER',
      'unknown',
    ],
    [
      'a link has a second error',
      partly([AD_MADE, {}, PHONE_MADE, CALL_MADE], [there(1), LINK_ERROR]),
      'assetLinkError.CUSTOMER_NOT_VERIFIED',
      'unknown',
    ],
    [
      'the number, not a link, is said to be there',
      partly([AD_MADE, FORM_MADE, {}, CALL_MADE], [there(2)]),
      'mutateError.RESOURCE_ALREADY_EXISTS',
      'unknown',
    ],
    [
      'the ad is said to be there',
      partly([{}, FORM_MADE, PHONE_MADE, CALL_MADE], [there(0)]),
      'mutateError.RESOURCE_ALREADY_EXISTS',
      'unknown',
    ],
    [
      'an error names no operation',
      partly([AD_MADE, FORM_MADE, PHONE_MADE, CALL_MADE], [[null, 'adError', 'UNKNOWN']]),
      'adError.UNKNOWN',
      'unknown',
    ],
    [
      'an error names an operation nobody sent',
      partly([AD_MADE, FORM_MADE, PHONE_MADE, CALL_MADE], [[4, 'adError', 'UNKNOWN']]),
      'adError.UNKNOWN',
      'unknown',
    ],
    [
      'the ad was not made and the error names no operation',
      partly([{}, FORM_MADE, PHONE_MADE, CALL_MADE], [[null, 'adError', 'UNKNOWN']]),
      'adError.UNKNOWN',
      'unknown',
    ],
    [
      'an operation has both a result and an error',
      partly([AD_MADE, FORM_MADE, PHONE_MADE, CALL_MADE], [LINK_ERROR]),
      'assetLinkError.CUSTOMER_NOT_VERIFIED',
      'unknown',
    ],
    [
      'the ad was not made and nothing says why',
      { mutateOperationResponses: [{}, FORM_MADE, PHONE_MADE, CALL_MADE] },
      'unreadable_answer',
      'unknown',
    ],
    [
      'a link was not made and nothing says why',
      { mutateOperationResponses: [AD_MADE, FORM_MADE, PHONE_MADE] },
      'unreadable_answer',
      'unknown',
    ],
    ['the answer is empty', {}, 'unreadable_answer', 'unknown'],
  ])('%s', (_what, body, code, outcome) => {
    expect(parse(body)).toMatchObject({ ok: false, error: { code, outcome } });
  });

  it.each<[string, string]>([
    ['another ad group', 'customers/1234567890/adGroupAds/223~444'],
    ['another account', 'customers/9876543210/adGroupAds/222~444'],
    ['another object', 'customers/1234567890/adGroupAssets/222~444'],
    ['no ad number', 'customers/1234567890/adGroupAds/222'],
  ])('is unknown when the ad is of %s', (_what, resourceName) => {
    const body = { mutateOperationResponses: [{ adGroupAdResult: { resourceName } }] };
    expect(parse(body, AD)).toMatchObject({
      ok: false,
      error: { class: 'unknown', outcome: 'unknown' },
    });
  });

  it('takes no failure without a link as success either', () => {
    expect(parse(partly([{}], [AD_ERROR]), AD)).toMatchObject({
      ok: false,
      error: { code: 'adError.LINE_TOO_WIDE', outcome: 'not_applied' },
    });
  });
});

describe('failureOf for links alone', () => {
  it('reads the partial failures of Performance Max', () => {
    let compared = 0;
    for (const f of fixturesOf('googleAds.linkCampaignAssets')) {
      const { campaignId, leadFormId, phone } = f.input as Record<string, string | null>;
      if (f.kind === 'build' || f.status !== 200 || !campaignId?.endsWith('~P')) continue;
      const id = campaignId.slice(0, campaignId.indexOf('~'));
      const operations = [
        ...(leadFormId ? [leadFormLink(f.context, id, leadFormId)] : []),
        ...(phone ? callLinks(f.context, { kind: 'campaign', id }, phone) : []),
      ];
      const { ok, error } = f.answer as { ok: boolean; error?: WireError };
      expect(failureOf(operations, f.body as JsonObject)).toEqual(ok ? null : error);
      compared += 1;
    }
    expect(compared).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['a number', 7],
    ['an object', {}],
    ['an empty text', ''],
  ])('takes %s for no name of a link', (_what, resourceName) => {
    const operations = [leadFormLink(CONTEXT, '111', '666')];
    const json = { mutateOperationResponses: [{ campaignAssetResult: { resourceName } }] };
    expect(failureOf(operations, json)).toMatchObject({ class: 'unknown', outcome: 'unknown' });
  });

  it('knows a link that is there by its one code', () => {
    const error = { code: 'mutateError.RESOURCE_ALREADY_EXISTS' } as WireError;
    expect(isLinkThere(error)).toBe(true);
    for (const code of [
      'mutateError.MUTATE_NOT_ALLOWED',
      'assetLinkError.DUPLICATE_ASSETS_FOUND',
    ]) {
      expect(isLinkThere({ ...error, code })).toBe(false);
    }
  });
});
