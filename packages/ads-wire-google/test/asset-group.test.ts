// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { createAd } from '../src/create/ad.ts';
import { createAdGroup } from '../src/create/ad-group.ts';
import { type CreateAssetGroupInput, createAssetGroup } from '../src/create/asset-group.ts';
import { type LinkCampaignAssetsInput, linkCampaignAssets } from '../src/create/campaign-links.ts';
import type { JsonObject } from '../src/read.ts';
import type {
  CreateAdGroupInput,
  CreateAdInput,
  WireMedia,
  WireOperation,
  WireResponse,
} from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, type Fixture, fixturesOf, responseOf } from './fixtures.ts';

const GROUP_FOLDER = 'googleAds.createAssetGroup';
const LINK_FOLDER = 'googleAds.linkCampaignAssets';

function fixtureOf(file: string): Fixture {
  const found = fixturesOf(file.slice(0, file.indexOf('/'))).find((f) => f.file === file);
  if (found === undefined) throw new Error(`${file} is missing`);
  return found;
}
const INPUT = fixtureOf(`${GROUP_FOLDER}/build.json`).input as CreateAssetGroupInput;
const PHONE = '+12025550123';
const LINKS: LinkCampaignAssetsInput = {
  campaignId: '112~778~P',
  leadFormId: '666',
  phone: PHONE,
};

const withAd = (ad: Partial<CreateAdInput>): CreateAssetGroupInput => ({
  ...INPUT,
  ad: { ...INPUT.ad, ...ad },
});
const withGroup = (group: Partial<CreateAdGroupInput>): CreateAssetGroupInput => ({
  ...INPUT,
  group: { ...INPUT.group, ...group },
});

const HARMLESS = { query: 'SELECT customer.id FROM customer LIMIT 1' };
const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const many = (n: number): string[] => Array.from({ length: n }, (_, i) => `Text ${i + 1}`);
const pictures = (n: number, ratio: WireMedia['ratio'], from = 701): WireMedia[] =>
  Array.from({ length: n }, (_, i) => ({ platformId: String(from + i), ratio }));
const SQUARE = pictures(1, '1:1', 801);
const WIDE = pictures(1, '1.91:1', 802);

function bodyOf<I, O>(operation: WireOperation<I, O>, input: I): JsonObject {
  const request = operation.build(CONTEXT, input);
  expect(unknownNames(request)).toEqual([]);
  expect(accountOf(request)).toBe(CONTEXT.accountId);
  return jsonBody(request) as JsonObject;
}
const operationsOf = <I, O>(operation: WireOperation<I, O>, input: I): JsonObject[] =>
  bodyOf(operation, input).mutateOperations as JsonObject[];

/** What each operation of one kind creates, in the order sent. */
const createsOf = (operations: readonly JsonObject[], kind: string): JsonObject[] =>
  operations
    .filter((one) => kind in one)
    .map((one) => (one[kind] as { create: JsonObject }).create);

/** Code and field of the refusal, which holds whatever comes back; null when there is none. */
function refusedAs<I, O>(operation: WireOperation<I, O>, input: I): [string, string | null] | null {
  const body = bodyOf(operation, input);
  if (!('query' in body)) return null;
  expect(body).toEqual(HARMLESS);
  const answers = [answered(ALL_MADE), answered({ error: {} }, 500)].map((response) =>
    operation.parse(CONTEXT, input, response),
  );
  const [first] = answers;
  if (first === undefined || first.ok) throw new Error('a refused input was answered with success');
  for (const answer of answers) expect(answer).toEqual(first);
  expect(first.error).toMatchObject({ class: 'invalid', outcome: 'not_applied' });
  return [first.error.code, first.error.field];
}

function expectBroken<I, O>(operation: WireOperation<I, O>, input: I): void {
  let thrown: unknown;
  try {
    operation.build(CONTEXT, input);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(TypeError);
  // Never a value of the input.
  expect((thrown as TypeError).message).not.toMatch(/\d{3}|example|Roof|Spring|yz23|mnop/);
  expect(operation.parse(CONTEXT, input, answered(ALL_MADE))).toMatchObject({
    ok: false,
    error: { class: 'unknown', outcome: 'unknown' },
  });
}

const ALL_MADE = fixtureOf(`${GROUP_FOLDER}/answer.json`).body as {
  mutateOperationResponses: JsonObject[];
};
const UNKNOWN = { ok: false, error: { class: 'unknown', outcome: 'unknown' } };

describe.each([
  [GROUP_FOLDER, createAssetGroup as WireOperation<unknown, unknown>],
  [LINK_FOLDER, linkCampaignAssets as WireOperation<unknown, unknown>],
])('%s, the fixtures', (folder, operation) => {
  const fixtures = fixturesOf(folder);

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

describe('createAssetGroup, the number of parts', () => {
  const short = 'a'.repeat(60);
  const long = 'a'.repeat(61);
  it.each<[string, Partial<CreateAdInput>, string | null]>([
    ['2 headlines', { headlines: many(2) }, 'headlines'],
    ['3 headlines', { headlines: many(3) }, null],
    ['15 headlines', { headlines: many(15) }, null],
    ['16 headlines', { headlines: many(16) }, 'headlines'],
    ['3 headlines, two the same', { headlines: ['One', 'Two', 'One'] }, 'headlines'],
    ['no long headline', { longHeadlines: [] }, 'longHeadlines'],
    ['1 long headline', { longHeadlines: many(1) }, null],
    ['5 long headlines', { longHeadlines: many(5) }, null],
    ['6 long headlines', { longHeadlines: many(6) }, 'longHeadlines'],
    ['1 description', { descriptions: many(1) }, 'descriptions'],
    ['2 descriptions', { descriptions: many(2) }, null],
    ['5 descriptions', { descriptions: many(5) }, null],
    ['6 descriptions', { descriptions: many(6) }, 'descriptions'],
    ['a description of 60', { descriptions: [`${long}b`, short] }, null],
    ['no description under 61', { descriptions: [`${long}b`, long] }, 'descriptions'],
    ['60 emojis', { descriptions: [long, '\u{1F3E0}'.repeat(60)] }, null],
    ['61 emojis', { descriptions: [long, '\u{1F3E0}'.repeat(61)] }, 'descriptions'],
    ['a blank business name', { businessName: ' ' }, 'businessName'],
    ['no logo', { logos: [] }, 'logos'],
    ['1 logo', { logos: pictures(1, '1:1') }, null],
    ['5 logos', { logos: pictures(5, '1:1') }, null],
    ['6 logos', { logos: pictures(6, '1:1') }, 'logos'],
    ['a logo of 4:5', { logos: [...SQUARE, ...pictures(1, '4:5')] }, 'logos'],
    ['no image', { images: [] }, 'images'],
    ['no wide image', { images: SQUARE }, 'images'],
    ['no square image', { images: WIDE }, 'images'],
    ['one of each', { images: [...SQUARE, ...WIDE] }, null],
    ['20 square images', { images: [...pictures(20, '1:1'), ...WIDE] }, null],
    ['21 square images', { images: [...pictures(21, '1:1'), ...WIDE] }, 'images'],
    ['20 wide images', { images: [...pictures(20, '1.91:1'), ...SQUARE] }, null],
    ['21 wide images', { images: [...pictures(21, '1.91:1'), ...SQUARE] }, 'images'],
    ['20 portraits', { images: [...SQUARE, ...WIDE, ...pictures(20, '4:5')] }, null],
    ['21 portraits', { images: [...SQUARE, ...WIDE, ...pictures(21, '4:5')] }, 'images'],
    ['an image of 9:16', { images: [...SQUARE, ...WIDE, ...pictures(1, '9:16')] }, 'images'],
    ['an image of 16:9', { images: [...SQUARE, ...WIDE, ...pictures(1, '16:9')] }, 'images'],
    ['2 paths', { paths: ['roofs', 'lyon'] }, null],
    ['3 paths', { paths: ['roofs', 'lyon', 'spring'] }, 'paths'],
  ])('%s', (_what, more, field) => {
    expect(refusedAs(createAssetGroup, withAd(more))).toEqual(
      field && ['ad_not_complete', `ad.${field}`],
    );
  });

  it('asks for the links to be made separately before it counts', () => {
    expect(refusedAs(createAssetGroup, withAd({ leadFormId: '666', headlines: [] }))).toEqual([
      'link_separately',
      'ad.leadFormId',
    ]);
    expect(refusedAs(createAssetGroup, withAd({ phone: PHONE, headlines: [] }))).toEqual([
      'link_separately',
      'ad.phone',
    ]);
  });
});

describe('createAssetGroup, what is sent', () => {
  it('makes one asset with two links of a text that is headline and description', () => {
    const text = 'Free quote in one day';
    const operations = operationsOf(
      createAssetGroup,
      withAd({ descriptions: [text, 'We repair roofs.'] }),
    );
    const assets = createsOf(operations, 'assetOperation').filter(
      ({ textAsset }) => (textAsset as { text: string }).text === text,
    );
    expect(assets).toHaveLength(1);
    const links = createsOf(operations, 'assetGroupAssetOperation').filter(
      ({ asset }) => asset === assets[0]?.resourceName,
    );
    expect(links.map(({ fieldType }) => fieldType)).toEqual(['HEADLINE', 'DESCRIPTION']);
  });

  it('links once what stands twice in one role', () => {
    const { headlines, images, logos } = INPUT.ad;
    const twice = withAd({
      headlines: [...headlines, ...headlines.slice(0, 1)],
      images: [...images, ...images],
      logos: [...logos, ...logos],
    });
    expect(bodyOf(createAssetGroup, twice)).toEqual(bodyOf(createAssetGroup, INPUT));
  });

  it('makes everything before it is named, with links in one run, the most there can be', () => {
    const images = (['1:1', '1.91:1', '4:5'] as const).flatMap((ratio, i) =>
      pictures(20, ratio, 1000 * (i + 1)),
    );
    const numbered = (what: string, n: number) => many(n).map((text) => `${what} ${text}`);
    const input = withAd({
      headlines: numbered('Headline', 15),
      longHeadlines: numbered('Long', 5),
      descriptions: numbered('About', 5),
      images,
      logos: pictures(5, '1:1'),
    });
    const body = bodyOf(createAssetGroup, input);
    // All or nothing.
    expect(body).not.toHaveProperty('partialFailure');
    const operations = body.mutateOperations as JsonObject[];
    const kinds = operations.map((one) => Object.keys(one)[0]);
    expect(kinds).toEqual([
      ...Array(26).fill('assetOperation'),
      'assetGroupOperation',
      ...Array(91).fill('assetGroupAssetOperation'),
    ]);
    const made = new Set(
      ['assetOperation', 'assetGroupOperation'].flatMap((kind) =>
        createsOf(operations, kind).map(({ resourceName }) => resourceName),
      ),
    );
    expect(made.size).toBe(27);
    const links = createsOf(operations, 'assetGroupAssetOperation');
    for (const { assetGroup, asset } of links) {
      expect(made).toContain(assetGroup);
      if (String(asset).includes('/-')) expect(made).toContain(asset);
    }
    const count = (fieldType: string) => links.filter((one) => one.fieldType === fieldType).length;
    expect(
      [
        'HEADLINE',
        'LONG_HEADLINE',
        'DESCRIPTION',
        'BUSINESS_NAME',
        'SQUARE_MARKETING_IMAGE',
        'MARKETING_IMAGE',
        'PORTRAIT_MARKETING_IMAGE',
        'LOGO',
      ].map(count),
    ).toEqual([15, 5, 5, 1, 20, 20, 20, 5]);
  });

  it.each([
    ['active', 'active', 'ENABLED'],
    ['active', 'paused', 'PAUSED'],
    ['paused', 'active', 'PAUSED'],
    ['paused', 'paused', 'PAUSED'],
  ] as const)('with the group %s and the ad %s is %s', (group, ad, status) => {
    const input = { group: { ...INPUT.group, status: group }, ad: { ...INPUT.ad, status: ad } };
    const [create] = createsOf(operationsOf(createAssetGroup, input), 'assetGroupOperation');
    expect(create).toMatchObject({ status, name: INPUT.group.name });
    expect(create?.finalUrlSuffix).toContain(INPUT.ad.marker);
  });

  it('sends one path alone, and nothing of what the group cannot have', () => {
    const [create] = createsOf(
      operationsOf(createAssetGroup, withAd({ paths: ['roofs'] })),
      'assetGroupOperation',
    );
    expect(create).toMatchObject({ path1: 'roofs' });
    expect(create).not.toHaveProperty('path2');
    const other: CreateAssetGroupInput = {
      group: {
        ...INPUT.group,
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 200 },
        targeting: { ...INPUT.group.targeting, places: [], ageMin: 25, gender: 'female' },
      },
      ad: { ...INPUT.ad, adGroupId: 'not read', videos: pictures(1, '16:9') },
    };
    expect(bodyOf(createAssetGroup, other)).toEqual(bodyOf(createAssetGroup, INPUT));
  });

  it.each<[string, CreateAssetGroupInput]>([
    ['a group of another kind', withGroup({ campaignKind: 'search' })],
    ['an ad of another kind', withAd({ campaignKind: 'demand_gen' })],
    [
      'a campaign of another kind',
      {
        group: { ...INPUT.group, campaignId: '111~777~S' },
        ad: { ...INPUT.ad, campaignId: '111~777~S' },
      },
    ],
    ['two campaigns', withAd({ campaignId: '113~778~P' })],
    ['a campaign with two budgets', withAd({ campaignId: '112~779~P' })],
    ['a budget of its own', withGroup({ dailyMinor: 5000 })],
    ['a budget of 0', withGroup({ dailyMinor: 0 })],
    ['a group without its marker', withGroup({ name: 'Spring roofs' })],
    ['the marker of the ad on the group', withGroup({ name: INPUT.ad.name })],
    ['an ad without its marker', withAd({ name: 'Spring roofs ad' })],
    ['an address without the marker', withAd({ finalUrl: 'https://www.example.com/spring' })],
    ['an address with another marker', withAd({ marker: 'yz234567abce' })],
    ['no known status of the group', withGroup({ status: 'removed' as 'paused' })],
    ['no known status of the ad', withAd({ status: 'removed' as 'paused' })],
    ['an image that is no number', withAd({ images: [{ platformId: '1/2', ratio: '1:1' }] })],
    ['a logo that is no number', withAd({ logos: [{ platformId: '', ratio: '1:1' }] })],
    ['no known ratio', withAd({ images: pictures(1, 'toString' as '1:1') })],
  ])('throws for %s', (_what, input) => expectBroken(createAssetGroup, input));

  it('is the only way: ad group and ad alone are still refused', () => {
    const refusal = ['asset_group_needs_ad', 'campaignKind'];
    expect(refusedAs(createAdGroup, INPUT.group)).toEqual(refusal);
    expect(refusedAs(createAd, { ...INPUT.ad, adGroupId: 'g333' })).toEqual(refusal);
  });
});

describe('createAssetGroup, the answer', () => {
  const GROUP_AT = 7;
  const parse = (body: unknown, status = 200) =>
    createAssetGroup.parse(CONTEXT, INPUT, answered(body, status));
  /** The full answer with another entry in one place. */
  const withEntry = (at: number, entry: JsonObject) => ({
    mutateOperationResponses: ALL_MADE.mutateOperationResponses.map((one, i) =>
      i === at ? entry : one,
    ),
  });
  const named = (resourceName: unknown) =>
    withEntry(GROUP_AT, { assetGroupResult: { resourceName } });

  it.each<[string, unknown]>([
    ['nothing', {}],
    ['no entry of the group', withEntry(GROUP_AT, {})],
    ['no name of the group', withEntry(GROUP_AT, { assetGroupResult: {} })],
    ['a link that was not made', withEntry(12, {})],
    ['an end too early', { mutateOperationResponses: ALL_MADE.mutateOperationResponses.slice(1) }],
    ['a group of another account', named('customers/9876543210/assetGroups/333')],
    ['another object', named('customers/1234567890/adGroups/333')],
    ['the number we made up', named('customers/1234567890/assetGroups/-1')],
    ['two numbers', named('customers/1234567890/assetGroups/333~4')],
    ['a name that is no text', named(333)],
  ])('is unknown when it has %s', (_what, body) => {
    expect(parse(body)).toMatchObject(UNKNOWN);
  });

  it('is unknown when it cannot be read, or Google fails', () => {
    const html = { status: 200, headers: {}, body: new TextEncoder().encode('<html>') };
    expect(createAssetGroup.parse(CONTEXT, INPUT, html)).toMatchObject(UNKNOWN);
    expect(parse(ALL_MADE, 503)).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });
});

describe('linkCampaignAssets', () => {
  const FORM: LinkCampaignAssetsInput = { ...LINKS, phone: null };
  const CALL: LinkCampaignAssetsInput = { ...LINKS, leadFormId: null };
  type Failure = [group: string, code: string, index?: number];
  const THERE: Failure = ['mutateError', 'RESOURCE_ALREADY_EXISTS'];
  const NOT_VERIFIED: Failure = ['assetLinkError', 'CUSTOMER_NOT_VERIFIED'];
  const envelope = (failures: Failure[], code: number) => ({
    code,
    message: 'Not possible.',
    details: [
      {
        '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
        errors: failures.map(([group, name, index = 0]) => ({
          errorCode: { [group]: name },
          message: 'Not possible.',
          location: { fieldPathElements: [{ fieldName: 'mutate_operations', index }] },
        })),
      },
    ],
  });
  const failed = (input: LinkCampaignAssetsInput, failures: Failure[], status = 409) =>
    linkCampaignAssets.parse(
      CONTEXT,
      input,
      answered({ error: envelope(failures, status) }, status),
    );
  const FORM_MADE = {
    campaignAssetResult: { resourceName: 'customers/1234567890/campaignAssets/112~666~LEAD_FORM' },
  };
  const PHONE_MADE = { assetResult: { resourceName: 'customers/1234567890/assets/667' } };
  const CALL_MADE = {
    campaignAssetResult: { resourceName: 'customers/1234567890/campaignAssets/112~667~CALL' },
  };
  const parse = (input: LinkCampaignAssetsInput, responses: unknown[], failures?: Failure[]) =>
    linkCampaignAssets.parse(
      CONTEXT,
      input,
      answered({
        mutateOperationResponses: responses,
        ...(failures === undefined ? {} : { partialFailureError: envelope(failures, 3) }),
      }),
    );
  const SUCCESS = { ok: true, value: { ok: true } };

  it('takes a link that is there as success, the form alone too', () => {
    expect(failed(FORM, [THERE])).toEqual(SUCCESS);
    expect(failed(FORM, [THERE], 400)).toEqual(SUCCESS);
    expect(parse(LINKS, [{}, PHONE_MADE, {}], [THERE, [...THERE, 2] as Failure])).toEqual(SUCCESS);
    expect(parse(CALL, [PHONE_MADE, {}], [[...THERE, 1] as Failure])).toEqual(SUCCESS);
  });

  it.each<[string, LinkCampaignAssetsInput, Failure[], number, string]>([
    ['another fault beside it', FORM, [THERE, NOT_VERIFIED], 409, 'not_applied'],
    ['another fault before it', FORM, [NOT_VERIFIED, THERE], 409, 'not_applied'],
    ['a status that leaves it open', FORM, [THERE], 500, 'unknown'],
    ['more than the form was sent', LINKS, [THERE], 409, 'not_applied'],
    ['the number alone, whose asset comes first', CALL, [THERE], 409, 'not_applied'],
    ['no Google Ads error', FORM, [], 409, 'not_applied'],
  ])('is no success with %s', (_what, input, failures, status, outcome) => {
    expect(failed(input, failures, status)).toMatchObject({ ok: false, error: { outcome } });
  });

  it('tells a failure when only a part was made', () => {
    const invalid: Failure = ['assetError', 'CALL_INVALID_PHONE_NUMBER', 1];
    const parent: Failure = ['newResourceCreationError', 'TEMP_ID_RESOURCE_HAD_ERRORS', 2];
    // The form was there already, so nothing was made.
    expect(parse(LINKS, [{}, {}, {}], [THERE, invalid, parent])).toMatchObject({
      ok: false,
      error: { code: 'assetError.CALL_INVALID_PHONE_NUMBER', outcome: 'not_applied' },
    });
    expect(parse(LINKS, [{}, PHONE_MADE, CALL_MADE], [NOT_VERIFIED])).toMatchObject({
      ok: false,
      error: { code: 'assetLinkError.CUSTOMER_NOT_VERIFIED', outcome: 'unknown' },
    });
  });

  it.each<[string, LinkCampaignAssetsInput, unknown[]]>([
    ['nothing', FORM, []],
    ['an empty entry', FORM, [{}]],
    ['no link of the number', LINKS, [FORM_MADE, PHONE_MADE]],
    ['the asset alone', CALL, [PHONE_MADE, {}]],
  ])('is unknown when the answer has %s', (_what, input, responses) => {
    expect(parse(input, responses)).toMatchObject(UNKNOWN);
  });

  it('refuses Demand Gen, the form first', () => {
    const campaignId = '113~779~D';
    expect(refusedAs(linkCampaignAssets, { ...LINKS, campaignId })).toEqual([
      'lead_form_not_supported',
      'leadFormId',
    ]);
    expect(refusedAs(linkCampaignAssets, { ...CALL, campaignId })?.[0]).toBe('phone_not_supported');
    expect(refusedAs(linkCampaignAssets, LINKS)).toBeNull();
  });

  it.each<[string, LinkCampaignAssetsInput]>([
    ['neither form nor number', { ...FORM, leadFormId: null }],
    ['neither on Demand Gen', { campaignId: '113~779~D', leadFormId: null, phone: null }],
    ['a search campaign', { ...LINKS, campaignId: '111~777~S' }],
    ['a campaign of a kind we never make', { ...LINKS, campaignId: '114~780~O' }],
    ['no campaign id', { ...LINKS, campaignId: '112' }],
    ['a form that is no number', { ...LINKS, leadFormId: 'x' }],
    ['a form without a number', { ...LINKS, leadFormId: '' }],
    ['a number without its country', { ...LINKS, phone: '2025550123' }],
  ])('throws for %s', (_what, input) => expectBroken(linkCampaignAssets, input));
});
