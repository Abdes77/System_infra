// @vitest-environment node
// Creating an ad (Q41.910) beyond the fixtures: nothing asked is lost, TikTok adds nothing, both
// kinds of identity stand where they belong, and which answers are no success.
import { describe, expect, it } from 'vitest';
import { createAd } from '../src/create-ad.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { Refusal } from '../src/refuse.ts';
import type { CreateAdInput, WireContext, WireMedia, WireOperation } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf, loadFixtures } from './support.ts';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: '7100000000000000001',
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: 'TT_USER:7200000000000000001',
  now: '2027-01-05T15:00:00.000Z',
};
const media = (platformId: string, ratio: string) => ({ platformId, ratio }) as WireMedia;
const input: CreateAdInput = {
  campaignId: '7300000000000000001',
  adGroupId: '7300000000000000002',
  name: 'Spring [mk12345678]',
  marker: 'mk12345678',
  status: 'active',
  campaignKind: 'feed',
  finalUrl: 'https://www.example.com/?utm_id=mk12345678',
  businessName: 'Example Plumbing',
  headlines: [],
  longHeadlines: [],
  descriptions: [],
  primaryTexts: ['Book today'],
  paths: [],
  callToAction: 'learn_more',
  images: [media('tall', '9:16'), media('wide', '16:9')],
  logos: [],
  videos: [media('v1', '9:16')],
  leadFormId: null,
  phone: null,
  productIds: [],
  requestId: '0123456789abcdef0123456789abcdef',
};
const LEAD = { leadFormId: '7400000000000000001' };
const IDENTITIES = [
  'TT_USER:7200000000000000001',
  'BC_AUTH_TT:7200000000000000002:7100000000000000001',
  'CUSTOMIZED_USER:7200000000000000003',
];

type Changes = { [K in keyof CreateAdInput]?: unknown };
const build = (changes: Changes = {}, context = ctx) =>
  createAd.build(context, { ...input, ...changes } as CreateAdInput);
const bodyOf = (changes: Changes = {}, context = ctx) =>
  JSON.parse(build(changes, context).body as string);

/** The fields of the body that change, all of them, or the refusal: its code and field. */
type Effect = [change: Changes, effect: string[] | `${Refusal}: ${string}`];

describe('no member of the input is lost', () => {
  const noField = (field: keyof CreateAdInput, value: unknown): Effect[] => [
    [{ [field]: [value] }, `text_not_supported: ${field}`],
    [{ ...LEAD, [field]: [value] }, `text_not_supported: ${field}`],
  ];
  const many = (count: number, ratio = '9:16') =>
    Array.from({ length: count }, (_, n) => media(`v${n}`, ratio));
  // By member, so that a new one in the contract does not compile here until it has its lines.
  const effects: Record<keyof CreateAdInput, Effect[]> = {
    // The ad group implies it.
    campaignId: [[{ campaignId: '7300000000000000009' }, []]],
    adGroupId: [
      [{ adGroupId: '7300000000000000003' }, ['adgroup_id']],
      [{ adGroupId: 'x' }, 'id_invalid: adGroupId'],
    ],
    name: [
      [{ name: 'Summer [mk12345678]' }, ['ad_name']],
      [{ name: 'Summer' }, 'marker_missing: name'],
      // TikTok would invent a name.
      [{ name: '' }, 'marker_missing: name'],
      [{ name: 'Spring \u{1F337} [mk12345678]' }, 'emoji: name'],
      [{ name: `${'x'.repeat(500)} [mk12345678]` }, 'too_long: name'],
    ],
    marker: [
      [{ marker: '' }, 'marker_missing: marker'],
      [{ marker: 'mk87654321' }, 'marker_missing: name'],
      // No field of its own: a shorter one that also stands in the name changes nothing.
      [{ marker: 'Spring' }, []],
    ],
    status: [
      [{ status: 'paused' }, ['operation_status']],
      [{ status: 'removed' }, 'not_supported: status'],
      [{ status: undefined }, 'not_supported: status'],
    ],
    campaignKind: ['search', 'performance_max', 'demand_gen', 'product', undefined].map(
      (campaignKind): Effect => [{ campaignKind }, 'not_supported: campaignKind'],
    ),
    finalUrl: [
      [{ finalUrl: 'https://www.example.com/other' }, ['landing_page_url_list']],
      [{ finalUrl: '' }, 'lead_form_missing: leadFormId'],
      [{ finalUrl: ' ' }, 'lead_form_missing: leadFormId'],
    ],
    // The identity carries the name.
    businessName: [[{ businessName: 'Another' }, []]],
    headlines: noField('headlines', 'Fast help'),
    longHeadlines: noField('longHeadlines', 'Fast help near you'),
    descriptions: noField('descriptions', 'Open all day'),
    primaryTexts: [
      [{ primaryTexts: ['Book now', 'Call us'] }, ['ad_text_list']],
      [{ primaryTexts: ['1', '2', '3', '4', '5'] }, ['ad_text_list']],
      [{ primaryTexts: ['1', '2', '3', '4', '5', '6'] }, 'too_many: primaryTexts'],
      [{ primaryTexts: [] }, 'text_not_supported: primaryTexts'],
      [{ primaryTexts: ['Book now', ' '] }, 'text_not_supported: primaryTexts'],
    ],
    paths: noField('paths', 'repair'),
    callToAction: [
      ...['contact_us', 'get_quote', 'book_now', 'call_now', 'shop_now', 'sign_up'].map(
        (callToAction): Effect => [{ callToAction }, ['call_to_action_list']],
      ),
      [{ callToAction: 'LEARN_MORE' }, 'not_supported: callToAction'],
      [{ callToAction: 'constructor' }, 'not_supported: callToAction'],
      [{ callToAction: undefined }, 'not_supported: callToAction'],
    ],
    images: [
      [{ images: [media('other', '9:16')] }, ['creative_list']],
      [{ images: [] }, 'cover_missing: images'],
      [{ images: [media('', '9:16')] }, 'id_invalid: images'],
      // No video needs it as a cover.
      [{ images: [media('tall', '9:16')] }, []],
    ],
    logos: noField('logos', media('logo', '1:1')),
    videos: [
      [{ videos: [media('v2', '9:16')] }, ['creative_list']],
      [{ videos: many(50) }, ['creative_list']],
      [{ videos: many(51) }, 'too_many: videos'],
      [{ videos: [] }, 'video_missing: videos'],
      [{ videos: [media('v 2', '9:16')] }, 'id_invalid: videos'],
    ],
    leadFormId: [
      [LEAD, ['landing_page_url_list', 'page_list']],
      [{ leadFormId: '' }, 'id_invalid: leadFormId'],
      [{ leadFormId: 'form' }, 'id_invalid: leadFormId'],
    ],
    phone: ['+12015550123', '', undefined].map(
      (phone): Effect => [{ phone }, 'not_supported: phone'],
    ),
    productIds: noField('productIds', 'B000000001'),
    // TikTok has no field for it.
    requestId: [[{ requestId: 'fedcba9876543210fedcba9876543210' }, []]],
  };

  it.each(Object.values(effects).flat())('%j: %j', (changes, effect) => {
    if (typeof effect === 'string') {
      const [code, field] = effect.split(': ') as [Refusal, string];
      expectRefusal(() => build(changes), code, field);
      return;
    }
    const [before, after] = [bodyOf(), bodyOf(changes)];
    const names = [...new Set([...Object.keys(before), ...Object.keys(after)])];
    const changed = names.filter((n) => JSON.stringify(before[n]) !== JSON.stringify(after[n]));
    expect(changed.sort()).toEqual(effect);
  });

  it('a lead ad needs no address and does not send one', () => {
    expect(bodyOf({ ...LEAD, finalUrl: '' })).toEqual(bodyOf(LEAD));
    expect(bodyOf(LEAD).page_list).toEqual([{ page_id: LEAD.leadFormId }]);
  });

  it('the note names every member that changes nothing, and says how to find a lost ad', () => {
    const { note, confirmed } = WIRE_NOTES.createAd as { note: string; confirmed: boolean };
    const silent = ['marker', 'campaignId', 'requestId', 'businessName', 'finalUrl', 'images'];
    for (const name of [...silent, 'findByMarker', 'call_to_action_id'])
      expect(note).toContain(name);
    expect(confirmed).toBe(false);
  });
});

describe('the videos and their covers', () => {
  const covers = (videos: WireMedia[], images: WireMedia[]) =>
    bodyOf({ videos, images }).creative_list.map(
      ({ creative_info: info }: { creative_info: Record<string, unknown> }) => {
        expect(info.ad_format).toBe('SINGLE_VIDEO');
        return [info.video_info, info.image_info];
      },
    );
  const entry = (video: string, cover: string) => [{ video_id: video }, [{ web_uri: cover }]];

  it('are paired by ratio, else with the first picture', () => {
    const videos = [media('a', '16:9'), media('b', '9:16'), media('c', '1:1')];
    const images = [media('tall', '9:16'), media('wide', '16:9'), media('wide2', '16:9')];
    expect(covers(videos, images)).toEqual([
      entry('a', 'wide'),
      entry('b', 'tall'),
      entry('c', 'tall'),
    ]);
  });
});

describe('the identity', () => {
  const parts = (identityId: string) => {
    const videos = [media('v1', '9:16'), media('v2', '9:16')];
    const { creative_list, ad_configuration } = bodyOf({ videos }, { ...ctx, identityId });
    const pick = (fields: object) =>
      Object.fromEntries(Object.entries(fields).filter(([key]) => key.startsWith('identity')));
    const ofVideos = creative_list.map((entry: { creative_info: object }) =>
      pick(entry.creative_info),
    );
    return { ofVideos, ofAd: pick(ad_configuration) };
  };

  it('stands with every video when it is a linked account', () => {
    const user = { identity_type: 'TT_USER', identity_id: '7200000000000000001' };
    expect(parts(IDENTITIES[0] as string)).toEqual({ ofVideos: [user, user], ofAd: {} });
    const center = {
      identity_type: 'BC_AUTH_TT',
      identity_id: '7200000000000000002',
      identity_authorized_bc_id: '7100000000000000001',
    };
    expect(parts(IDENTITIES[1] as string)).toEqual({ ofVideos: [center, center], ofAd: {} });
  });

  it('stands with the ad when it is a custom one', () => {
    const custom = { identity_type: 'CUSTOMIZED_USER', identity_id: '7200000000000000003' };
    expect(parts(IDENTITIES[2] as string)).toEqual({ ofVideos: [{}, {}], ofAd: custom });
  });

  it('is needed, in the form of listIdentities', () => {
    const refused = (identityId: unknown, code: Refusal) =>
      expectRefusal(() => build({}, { ...ctx, identityId } as WireContext), code, 'identityId');
    refused(null, 'identity_missing');
    const others = ['', '7200000000000000001', 'AUTH_CODE:72', 'BC_AUTH_TT:72', 'TT_USER:72:71'];
    for (const text of [...others, undefined]) refused(text, 'identity_shape');
    const other = { ...ctx, accountId: 'act_1' };
    expectRefusal(() => build({}, other), 'id_invalid', 'accountId');
  });
});

describe('what TikTok does without being asked', () => {
  const adBodies = () => {
    const own = IDENTITIES.flatMap((identityId) =>
      [{}, LEAD, { status: 'paused', videos: [media('a', '1:1'), media('b', '9:16')] }].map(
        (changes) => ({ identityId, body: bodyOf(changes, { ...ctx, identityId }) }),
      ),
    );
    const fixtures = loadFixtures('createAd').filter(({ kind }) => kind === 'build');
    expect(fixtures.length).toBeGreaterThanOrEqual(7);
    const read = fixtures.map(({ ctx: context, input: given }) => ({
      identityId: context.identityId as string,
      body: JSON.parse(createAd.build(context, given as CreateAdInput).body as string),
    }));
    return [...own, ...read];
  };

  it('is switched off in every body of an ad', () => {
    for (const { identityId, body } of adBodies()) {
      const { ad_configuration: configuration } = body;
      expect(configuration.creative_auto_add_toggle).toBe(false);
      expect(configuration.creative_auto_enhancement_strategy_list).toEqual([]);
      const isCustom = identityId.startsWith('CUSTOMIZED_USER');
      expect(configuration.dark_post_status).toBe(isCustom ? undefined : 'ON');
      // Refused beside the first one.
      expect(JSON.stringify(body)).not.toContain('auto_add_rule');
    }
  });

  it('never starts what was asked for stopped: every body that creates says its status', () => {
    const makers = { createCampaign: 4, createAdGroup: 8, createAd: 7 };
    for (const [name, least] of Object.entries(makers)) {
      const operation = wire.operations[name as keyof typeof makers] as WireOperation<
        unknown,
        unknown
      >;
      const builds = loadFixtures(name).filter(({ kind }) => kind === 'build');
      expect(builds.length).toBeGreaterThanOrEqual(least);
      for (const { file, ctx: context, input: given } of builds) {
        const body = JSON.parse(operation.build(context, given).body as string);
        const { status } = given as { status: string };
        const asked = status === 'active' ? 'ENABLE' : 'DISABLE';
        expect(body.operation_status, `${name}/${file}`).toBe(asked);
      }
    }
  });
});

describe('the answer', () => {
  const id = '7300000000000000006';
  const made = { smart_plus_ad_id: id, operation_status: 'ENABLE' };
  const parse = (data: unknown, changes: Changes = {}, context = ctx) =>
    createAd.parse(context, { ...input, ...changes } as CreateAdInput, {
      status: 200,
      headers: {},
      body: bytesOf(JSON.stringify({ code: 0, message: 'OK', data })),
    });
  const success = { ok: true, value: { id } };
  const differs = { ok: false, error: { class: 'unknown', code: 'answer_differs' } };
  const configured = (ad_configuration: unknown) => ({ ...made, ad_configuration });

  it('is success with the id and nothing that differs', () => {
    expect(parse(made)).toEqual(success);
    expect(parse({ smart_plus_ad_id: id })).toEqual(success);
    const off = {
      creative_auto_add_toggle: false,
      creative_auto_enhancement_strategy_list: [],
      dark_post_status: 'ON',
    };
    // Neither adds anything by itself.
    const rule = {
      own_content_auto_add_toggle: 'DISABLE_AUTO_ADD',
      aigc_auto_add_toggle: 'APPROVAL_REQUIRED',
    };
    const others = [{ auto_add_rule: rule }, { auto_add_rule: null }, { tracking_info: {} }];
    for (const configuration of [off, {}, null, ...others]) {
      expect(parse(configured(configuration))).toEqual(success);
    }
    // With a custom identity the ads-only mode is not ours to set.
    const custom = { ...ctx, identityId: IDENTITIES[2] as string };
    expect(parse(configured({ dark_post_status: 'OFF' }), {}, custom)).toEqual(success);
  });

  it.each<[string, unknown, Changes?]>([
    ['another status', { ...made, operation_status: 'DISABLE' }],
    ['a running one asked for stopped', made, { status: 'paused' }],
    ['one that is frozen', { ...made, operation_status: 'FROZEN' }],
    ['a status of null', { ...made, operation_status: null }],
    ['new assets of TikTok', configured({ creative_auto_add_toggle: true })],
    ['enhancements', configured({ creative_auto_enhancement_strategy_list: ['MUSIC_REFRESH'] })],
    ...['own_content', 'creator_content', 'aigc'].map((group): [string, unknown] => [
      `a rule that adds ${group}`,
      configured({ auto_add_rule: { [`${group}_auto_add_toggle`]: 'ENABLE_AUTO_ADD' } }),
    ]),
    ['a post on the profile', configured({ dark_post_status: 'OFF' })],
  ])('is unknown with %s', (_what, data, changes) => {
    const answer = parse(data, changes);
    expect(answer).toMatchObject(differs);
    // The ad exists: the error must not say that nothing happened, and names it.
    expect(answer).toMatchObject({ error: { outcome: 'unknown' } });
    expect((answer as { error: { message: string } }).error.message).toContain(id);
  });

  it('is unknown without the id of the ad', () => {
    for (const smart_plus_ad_id of [undefined, null, '', '0', 0, 'x', 7.5, []]) {
      const creative = { ad_material_id: '78', smart_plus_creative_id: '79' };
      const answer = parse({ ...made, smart_plus_ad_id, creative_list: [creative], ad_id: '80' });
      const error = { class: 'unknown', field: 'smart_plus_ad_id', outcome: 'unknown' };
      expect(answer).toMatchObject({ ok: false, error });
    }
    expect(parse(null)).toMatchObject({ ok: false, error: { outcome: 'unknown' } });
  });
});
