import { describe, expect, it } from 'vitest';
import { wire } from '../../../../../ads-wire-tiktok/src/index.ts';
import type { WireContext, WireRequest } from '../../../../../ads-wire-tiktok/src/wire.ts';
import { checkPart, filesOf, load, type MakeSpeaker, requestOf } from './fixture-check.ts';
import { createTiktokSpeaker, type SpeakerPart, type SpeakerWorld } from './speaker.ts';
import { changeParts, type Traits } from './speaker-change.ts';
import { readPart } from './speaker-read.ts';
import type { Json } from './speaker-types.ts';

const WORLD: SpeakerWorld = {
  account: () => ({ currency: 'USD', digits: 2, timeZone: 'America/New_York' }),
  now: () => '2026-12-22T00:00:00Z',
};
const nobody = { asPage: null };
const [change] = changeParts() as [SpeakerPart, SpeakerPart];

interface Parsed {
  ok: boolean;
  value?: unknown;
  error?: { class: string; code: string };
}
interface Operation {
  build(ctx: WireContext, input: unknown): WireRequest;
  parse(ctx: WireContext, input: unknown, response: unknown): Parsed;
}

/** A request of the real wire from a fixture's input, the speaker's answer, read by the wire. */
function through(
  name: string,
  traits: Traits,
  value: Json,
  input?: Record<string, Json>,
): { parsed: Parsed; data: unknown } {
  const fixture = load(name);
  const operation = (wire.operations as unknown as Record<string, Operation>)[name.split('/')[0]!]!;
  const sent = { ...fixture.input, ...input };
  const speaker = createTiktokSpeaker(WORLD, changeParts(traits));
  const heard = speaker.hear(operation.build(fixture.ctx, sent), nobody);
  const response = speaker.say(heard, { ok: true, value });
  const body = JSON.parse(new TextDecoder().decode(response.body)) as { data: unknown };
  return { parsed: operation.parse(fixture.ctx, sent, response), data: body.data };
}

const CAMPAIGN = 'createCampaign/build-leads.json';
const GROUP = 'createAdGroup/build-clicks-price.json';
const AD = 'createAd/build-website-tt-user.json';
const STOP = 'setStatus/build-campaign-stop.json';
const BUDGET = 'setBudget/build-campaign.json';
const id = { id: '7300000000000000009' };

describe('the eighteen operations', () => {
  it('hears each of them from a request of the fixtures', () => {
    const heard = new Set<string>();
    // Those of the parts for reading and changing; the leads part adds its own five.
    const these = [readPart, ...changeParts()];
    for (const operation of these.flatMap((part) => part.operations)) {
      for (const file of filesOf(operation).filter((f) => f.startsWith('build'))) {
        const fixture = load(`${operation}/${file}`);
        const { currency, currencyDigits: digits, timeZone } = fixture.ctx;
        const account = () => ({ currency, digits, timeZone });
        const speaker = createTiktokSpeaker({ ...WORLD, account });
        heard.add(speaker.hear(requestOf(fixture), nobody).operation);
      }
    }
    expect(heard.size).toBe(18);
  });
});

describe('a create and an update as TikTok answers them', () => {
  it.each([CAMPAIGN, GROUP, AD])('%s is read by the wire as made', (name) => {
    expect(through(name, {}, id).parsed).toEqual({ ok: true, value: id });
  });

  it.each([
    ['setStatus/build-campaign-stop.json', { id: '7300000000000000001' }],
    ['setStatus/build-ad-group-start.json', { id: '7300000000000000005' }],
    ['setStatus/build-ad-remove.json', { id: '7300000000000000006' }],
    [BUDGET, { id: '7300000000000000001' }],
    ['setEndDay/build.json', { id: '7300000000000000005' }],
    ['setBid/build-click-price.json', { id: '7300000000000000005' }],
    ['setBid/build-cost-target.json', { id: '7300000000000000005' }],
  ])('%s is read by the wire as done', (name, value) => {
    expect(through(name, {}, value).parsed).toEqual({ ok: true, value });
  });

  it('answers the budget of an ad group with nothing', () => {
    const { data, parsed } = through('setBudget/build-ad-group.json', {}, id);
    expect(data).toEqual({});
    expect(parsed.error?.code).toBe('answer_incomplete');
  });

  it('says for custom targeting that no suggestions are on, though it was not asked', () => {
    const { data, parsed } = through('createAdGroup/build-manual-no-age.json', {}, id);
    expect(data).toMatchObject({ suggestion_audience_enabled: false });
    expect(parsed).toEqual({ ok: true, value: id });
  });

  it('writes the identity once for each video', () => {
    const { data } = through('createAd/build-two-videos.json', {}, id);
    const list = (data as { creative_list: { creative_info: { identity_id: string } }[] })
      .creative_list;
    expect(list.map((entry) => entry.creative_info.identity_id)).toEqual([
      '7200000000000000001',
      '7200000000000000001',
    ]);
  });
});

describe('the traits', () => {
  const error = (parsed: Parsed) => parsed.error?.code;

  it.each([
    [CAMPAIGN, undefined],
    [GROUP, undefined],
    [AD, { status: 'paused' }],
  ])('madeRunning: %s comes back running', (name, input) => {
    expect(through(name, {}, id, input).parsed.ok).toBe(true);
    expect(error(through(name, { madeRunning: true }, id, input).parsed)).toBe('answer_differs');
  });

  it.each([
    [CAMPAIGN, 'budget'],
    [GROUP, 'bid_price'],
    [AD, 'identity_id'],
    [BUDGET, 'budget'],
  ])('otherAnswer: %s with another %s', (name, member) => {
    const value = name === BUDGET ? { id: '7300000000000000001' } : id;
    expect(through(name, {}, value).parsed.ok).toBe(true);
    expect(error(through(name, { otherAnswer: member }, value).parsed)).toBe('answer_differs');
  });

  it('otherAnswer: fails for a member that is not there', () => {
    expect(() => through(CAMPAIGN, { otherAnswer: 'no_such' }, id)).toThrow('no member');
  });

  it.each([STOP, 'setStatus/build-ad-remove.json'])('stopsNothing: %s names nothing', (name) => {
    const value = { id: load(name).input.id as string };
    const off = through(name, {}, value);
    expect(off.parsed.ok).toBe(true);
    const on = through(name, { stopsNothing: true }, value);
    expect(on.parsed.ok).toBe(false);
    expect(JSON.stringify(on.data)).not.toContain(value.id);
  });

  it('stopsNothing: leaves a start alone', () => {
    const name = 'setStatus/build-ad-group-start.json';
    const value = { id: '7300000000000000005' };
    expect(through(name, { stopsNothing: true }, value).parsed.ok).toBe(true);
  });

  it.each([STOP, 'setStatus/build-ad-remove.json', 'setBudget/build-ad-group.json'])(
    'errorList: %s is an error',
    (name) => {
      const value = { id: load(name).input.id as string };
      expect(error(through(name, {}, value).parsed)).not.toBe('error_list');
      expect(error(through(name, { errorList: true }, value).parsed)).toBe('error_list');
    },
  );

  it.each([
    ['uploadImage/build-by-link.json', 'mk1234567890-cover-9x16.jpg'],
    ['uploadVideo/build-by-link.json', 'mk1234567890-9x16.mp4'],
  ])('nameTaken: %s is a conflict', (name, file) => {
    expect(through(name, {}, id).parsed).toEqual({ ok: true, value: id });
    const { parsed } = through(name, { nameTaken: [file] }, id);
    expect(parsed.error).toMatchObject({ class: 'conflict', code: '40911' });
  });

  /** The states the wire reads, asking one speaker again and again. */
  function states(traits: Traits, times: number): unknown[] {
    const fixture = load('videoState/build-one.json');
    const speaker = createTiktokSpeaker(WORLD, changeParts(traits));
    const input = fixture.input as { id: string };
    const request = wire.operations.videoState!.build(fixture.ctx, input);
    return Array.from({ length: times }, () => {
      const heard = speaker.hear(request, nobody);
      const response = speaker.say(heard, { ok: true, value: { state: 'ready' } });
      const parsed = wire.operations.videoState!.parse(fixture.ctx, input, response);
      return parsed.ok ? parsed.value.state : parsed.error;
    });
  }

  it('videoRuns and videoFails', () => {
    expect(states({}, 2)).toEqual(['ready', 'ready']);
    expect(states({ videoRuns: 2 }, 3)).toEqual(['running', 'running', 'ready']);
    expect(states({ videoFails: true }, 2)).toEqual(['failed', 'failed']);
    expect(states({ videoRuns: 1, videoFails: true }, 2)).toEqual(['running', 'failed']);
  });
});

describe('broken speakers are found', () => {
  /** The speaker with one side of it broken. */
  const broken =
    (part: {
      request?: (request: WireRequest) => WireRequest;
      input?: (input: Record<string, Json>) => Record<string, Json>;
      data?: (body: string) => string;
      zone?: string;
    }): MakeSpeaker =>
    (world, parts) => {
      const real = createTiktokSpeaker(
        {
          ...world,
          account: (of) => ({
            ...world.account(of)!,
            ...(part.zone ? { timeZone: part.zone } : {}),
          }),
        },
        parts,
      );
      return {
        ...real,
        hear(request, at) {
          const heard = real.hear(part.request?.(request) ?? request, at);
          if (part.input) heard.input = part.input(heard.input as Record<string, Json>);
          return heard;
        },
        say(heard, result) {
          const response = real.say(heard, result);
          if (!part.data) return response;
          const body = part.data(new TextDecoder().decode(response.body));
          return { ...response, body: new TextEncoder().encode(body) };
        },
      };
    };

  it.each<[string, MakeSpeaker, string]>([
    [
      'a renamed member accepted',
      broken({
        request: (request) => ({
          ...request,
          body: (request.body as string).replace('"zzz":1,', ''),
        }),
      }),
      'accepted with an unknown member',
    ],
    [
      'a budget times 100',
      broken({
        input: (input) =>
          typeof input.dailyMinor === 'number'
            ? { ...input, dailyMinor: input.dailyMinor * 100 }
            : input,
      }),
      'dailyMinor is heard as',
    ],
    ['the end day in UTC', broken({ zone: 'UTC' }), 'is not the end of a day'],
    [
      'an ad without its identity',
      broken({
        request: (request) => {
          const body = request.body as string;
          if (body.includes('"identity_id"')) return request;
          const added = '"creative_info":{"identity_type":"TT_USER","identity_id":"1",';
          return { ...request, body: body.replaceAll('"creative_info":{', added) };
        },
      }),
      'accepted with no identity',
    ],
    [
      'an update that gives back the old amount',
      broken({ data: (body) => body.replace('"budget":25.5', '"budget":50') }),
      'setBudget/answer-campaign.json: another value',
    ],
  ])('%s', (_, make, found) => {
    expect(checkPart(change, make).problems.join('\n')).toContain(found);
  });
});

describe('a name of `unheard` that is not needed is found', () => {
  const FIXTURE = 'createAdGroup/build-leads.json';
  it.each([
    ['a path that is sent', { createAdGroup: { 'targeting.places.id': '' } }, 'is sent'],
    ['a member of one fixture', { [FIXTURE]: { name: '' } }, 'is heard'],
    ['a path of one fixture', { [FIXTURE]: { 'targeting.languages': '' } }, 'is heard'],
  ])('%s', (_, more, found) => {
    const unheard = { ...change.unheard };
    for (const [key, names] of Object.entries(more)) unheard[key] = { ...unheard[key], ...names };
    const { problems } = checkPart({ ...change, unheard });
    expect(problems).toContainEqual(
      expect.stringMatching(`^${FIXTURE}: .* named unheard and ${found}`),
    );
  });
});

describe('what TikTok would refuse or could not mean', () => {
  const speaker = createTiktokSpeaker(WORLD);
  /** The fixture's request with members of its body replaced; undefined takes one out. */
  const altered = (name: string, members: Record<string, unknown>): WireRequest => {
    const request = requestOf(load(name));
    const body = JSON.parse(request.body as string) as object;
    return { ...request, body: JSON.stringify({ ...body, ...members }) };
  };
  const spec = (name: string, members: Record<string, unknown>) => {
    const body = load(name).request.body as unknown as { targeting_spec: object };
    return { targeting_spec: { ...body.targeting_spec, ...members } };
  };
  const END = 'setEndDay/build.json';
  const MANUAL = 'createAdGroup/build-manual-no-age.json';
  const creative = load(AD).request.body as unknown as {
    creative_list: { creative_info: object }[];
  };
  const info = creative.creative_list[0]!.creative_info;
  const CENTRE = { identity_authorized_bc_id: '7100000000000000009' };
  const CUSTOM = 'createAd/build-website-customized-user.json';
  const withCentre = (name: string) => {
    const body = load(name).request.body as unknown as { ad_configuration: object };
    return { ad_configuration: { ...body.ad_configuration, ...CENTRE } };
  };
  const customCreative = load(CUSTOM).request.body as unknown as typeof creative;
  const creatives = (members: object) => ({
    creative_list: [{ creative_info: { ...info, ...members } }],
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['an end and a price at once', END, { bid_price: 1.5 }],
    ['an end within a day', END, { schedule_end_time: '2027-02-11 05:00:00' }],
    ['a day that is none', END, { schedule_end_time: '2027-02-30 04:59:59' }],
    ['a price of nothing', 'setBid/build-click-price.json', { bid_price: 0 }],
    ['half a cent', BUDGET, { budget: 25.505 }],
    ['a budget as text', CAMPAIGN, { budget: '50' }],
    ['a budget that raises itself', CAMPAIGN, { budget_auto_adjust_strategy: undefined }],
    ['a request id that is no number', CAMPAIGN, { request_id: 'abc' }],
    ['a request id of 65 bits', CAMPAIGN, { request_id: '18446744073709551616' }],
    ['no sales destination', 'createCampaign/build-sales.json', { sales_destination: undefined }],
    ['an emoji in a name', CAMPAIGN, { campaign_name: 'Winter \u{1F600}' }],
    ['a flag in a name', CAMPAIGN, { campaign_name: 'Winter \u{1F1E9}\u{1F1EA}' }],
    ['a name too long', CAMPAIGN, { campaign_name: '冬'.repeat(257) }],
    ['a click paid by views', GROUP, { billing_event: 'OCPM' }],
    ['no price with a cost cap', GROUP, { bid_price: undefined }],
    ['no end', GROUP, { schedule_end_time: undefined }],
    ['a start long past', GROUP, { schedule_start_time: '2026-12-21 11:00:00' }],
    ['ages with automatic targeting', GROUP, spec(GROUP, { age_groups: ['AGE_25_34'] })],
    ['custom targeting without ages', MANUAL, spec(MANUAL, { age_groups: undefined })],
    ['a gap between ages', MANUAL, spec(MANUAL, { age_groups: ['AGE_18_24', 'AGE_35_44'] })],
    ['a language with a region', MANUAL, spec(MANUAL, { languages: ['en-US'] })],
    ['a language TikTok does not have', MANUAL, spec(MANUAL, { languages: ['zh-Hans'] })],
    ['interests widened', MANUAL, spec(MANUAL, { smart_interest_behavior_enabled: true })],
    ['a page and an address', AD, { page_list: [{ page_id: '7500000000000000001' }] }],
    ['an ad without identity', AD, creatives({ identity_type: undefined, identity_id: undefined })],
    ['a centre with another identity', AD, creatives({ identity_authorized_bc_id: '71' })],
    ['a centre beside the identity of the videos', AD, withCentre(AD)],
    [
      'another centre beside that of the videos',
      'createAd/build-website-bc-auth-tt.json',
      withCentre('createAd/build-website-bc-auth-tt.json'),
    ],
    [
      'a centre with the video beside an identity of the ad',
      CUSTOM,
      {
        creative_list: customCreative.creative_list.map((entry) => ({
          creative_info: { ...entry.creative_info, ...CENTRE },
        })),
      },
    ],
    ['six texts', AD, { ad_text_list: Array(6).fill({ ad_text: 'a' }) }],
    ['two statuses', STOP, { operation_status: 'PAUSE' }],
    ['two campaigns', STOP, { campaign_ids: ['1', '2'] }],
    ['a fixed video', 'uploadVideo/build-by-link.json', { auto_fix_enabled: true }],
    ['no link', 'uploadImage/build-by-link.json', { image_url: 'http://example.com/a.jpg' }],
    ['a file name too long', 'uploadImage/build-by-link.json', { file_name: 'a'.repeat(101) }],
  ])('refuses %s', (_, name, members) => {
    expect(() => speaker.hear(altered(name, members), nobody)).toThrow(/TikTok would refuse/);
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['the sign of a trade mark in a name', CAMPAIGN, { campaign_name: 'Winter\u00AE [mk1]' }],
    ['a language of three letters', MANUAL, spec(MANUAL, { languages: ['raj', 'zh-Hant'] })],
  ])('takes %s', (_, name, members) => {
    expect(() => speaker.hear(altered(name, members), nobody)).not.toThrow();
  });

  it('refuses an account that does not exist', () => {
    const none = createTiktokSpeaker({ ...WORLD, account: () => null });
    expect(() => none.hear(requestOf(load(STOP)), nobody)).toThrow('does not exist');
  });
});
