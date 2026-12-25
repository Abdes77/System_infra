// @vitest-environment node
// A plan as the request that publishes, the refusals, and the reading of the answer. The ids here are not
// those of the recorded answers.
import {
  type CheckContext,
  checkPost,
  NO_ACCOUNT_FACTS,
  NOTHING_PREPARED,
  type PostDoc,
  type PostIssue,
  rulesOf,
  type SendMedia,
  type SendPlan,
  type WireAccount,
} from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json, mediaOf, planOf } from '../../posts/test/walk/run.ts';
import {
  placePath,
  postOf,
  prepare,
  publish,
  readPrepare,
  readPublish,
  standing,
} from '../src/post.ts';

const PLACE: WireAccount = {
  externalId: 'locations/71',
  parentExternalId: 'accounts/72',
  facts: NO_ACCOUNT_FACTS,
};
const NAME = 'accounts/72/locations/71/localPosts/73';
const LINK = 'https://shop.example.com/a?utm_campaign=c0de';
const PICTURE = 'https://files.example.com/p.jpg?signature=zz';
const picture = (more: Partial<SendMedia> = {}) => mediaOf({ url: PICTURE, ...more });
const plan = (more: Partial<SendPlan> = {}): SendPlan =>
  planOf(PLACE.externalId, { account: PLACE, ...more });
const link = (url = LINK) => ({ url, title: null });
const DAYS = { heading: 'Sale', from: '2027-01-05', to: '2027-01-09' };
const OFFER = { topic: 'offer', ...DAYS };
const EVENT = { topic: 'event', ...DAYS };

/** The body that `publish` writes; `prepare` answers null for every plan that `publish` takes. */
function bodyOf(more: Partial<SendPlan> = {}) {
  const t = plan(more);
  const { body } = publish(t);
  expect(prepare(t, NOTHING_PREPARED)).toBeNull();
  return JSON.parse(body as string);
}
const SCHEDULE = {
  startDate: { year: 2027, month: 1, day: 5 },
  startTime: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
  endDate: { year: 2027, month: 1, day: 9 },
  endTime: { hours: 23, minutes: 59, seconds: 59, nanos: 0 },
};

describe('the body', () => {
  it('goes to the place of the plan', () => {
    const request = publish(plan());
    expect(request.method).toBe('POST');
    expect(request.url).toBe(
      'https://mybusiness.googleapis.com/v4/accounts/72/locations/71/localPosts',
    );
    expect(request.secrets).toEqual(['oauthAccessToken']);
  });

  it('holds only what has a value', () => {
    expect(bodyOf()).toStrictEqual({
      languageCode: 'en',
      summary: 'Hello',
      topicType: 'STANDARD',
    });
    expect(bodyOf({ text: '', language: '' })).toStrictEqual({ topicType: 'STANDARD' });
  });

  it('takes the language of the plan', () => {
    expect(bodyOf({ language: 'sv' }).languageCode).toBe('sv');
  });

  it.each([
    [{}, 'LEARN_MORE'],
    [{ button: 'learn_more' }, 'LEARN_MORE'],
    [{ button: 'book' }, 'BOOK'],
  ])('puts a button with the link for %j', (options, actionType) => {
    expect(bodyOf({ link: link(), options }).callToAction).toStrictEqual({ actionType, url: LINK });
  });

  it('has no button without a link and without an answer', () => {
    expect(bodyOf()).not.toHaveProperty('callToAction');
  });

  it('sends a link title and a title of the plan nowhere', () => {
    const text = publish(
      plan({ title: 'Secret title', link: { url: LINK, title: 'Secret link title' } }),
    ).body as string;
    expect(text).not.toContain('Secret');
  });

  it('sends the one picture by its address, without alt, ai or the link code', () => {
    const t = { media: [picture({ alt: 'Alternative', ai: true })], linkCode: 'zq9' };
    expect(bodyOf(t).media).toStrictEqual([{ mediaFormat: 'PHOTO', sourceUrl: PICTURE }]);
    const text = publish(plan(t)).body as string;
    for (const not of ['Alternative', 'zq9', '"ai"', 'm1']) expect(text).not.toContain(not);
  });

  it('takes a picture address of up to 8,000 characters', () => {
    const url = `${PICTURE}${'a'.repeat(8_000 - PICTURE.length)}`;
    expect(bodyOf({ media: [picture({ url })] }).media[0].sourceUrl).toBe(url);
    expect(() => publish(plan({ media: [picture({ url: `${url}a` })] }))).toThrowError(TypeError);
  });

  it('writes an offer with its whole days, its members and no button', () => {
    const redeem = 'https://shop.example.com/r?utm_campaign=c0de&x=%20';
    const body = bodyOf({
      options: { ...OFFER, code: 'C1', terms: 'T1', redeem_at: redeem },
    });
    expect(body).toStrictEqual({
      languageCode: 'en',
      summary: 'Hello',
      topicType: 'OFFER',
      event: { title: 'Sale', schedule: SCHEDULE },
      offer: { couponCode: 'C1', termsConditions: 'T1', redeemOnlineUrl: redeem },
    });
    expect(body).not.toHaveProperty('callToAction');
  });

  it.each([
    [{ code: 'C1' }, { couponCode: 'C1' }],
    [{ terms: 'T1' }, { termsConditions: 'T1' }],
    [{ redeem_at: LINK }, { redeemOnlineUrl: LINK }],
  ])('writes an offer with %j alone', (more, offer) => {
    expect(bodyOf({ options: { ...OFFER, ...more } }).offer).toStrictEqual(offer);
  });

  it('writes an offer without any of them, without the member offer and without an address', () => {
    const body = bodyOf({ options: OFFER });
    expect(body).not.toHaveProperty('offer');
    expect(body.event.title).toBe('Sale');
    expect(JSON.stringify(body)).not.toContain('http');
  });

  it('writes an event with its link', () => {
    const body = bodyOf({ options: { ...EVENT, button: 'book' }, link: link() });
    expect(body.topicType).toBe('EVENT');
    expect(body.event).toStrictEqual({ title: 'Sale', schedule: SCHEDULE });
    expect(body.callToAction).toStrictEqual({ actionType: 'BOOK', url: LINK });
    expect(body).not.toHaveProperty('offer');
  });

  it('takes an offer that ends today somewhere, and one day of one day', () => {
    const options = { ...OFFER, from: '2027-01-03', to: '2027-01-03' };
    // 12:00 UTC of the next day is its end in the last time zone.
    expect(() => publish(plan({ options, now: '2027-01-04T11:59:59.999Z' }))).not.toThrow();
    expect(() => publish(plan({ options, now: '2027-01-04T12:00:00.000Z' }))).toThrowError(
      new TypeError('the offer or the event is over'),
    );
  });

  it('has no url and no number with the button to call', () => {
    const account = {
      ...PLACE,
      facts: { ...NO_ACCOUNT_FACTS, options: { phone: ['+46 8 555 000 11'] } },
    };
    const request = publish(plan({ account, options: { button: 'call' } }));
    const body = JSON.parse(request.body as string);
    expect(body.callToAction).toStrictEqual({ actionType: 'CALL' });
    expect(JSON.stringify(request)).not.toMatch(/555|000 11/);
  });

  it('lets a customer text arrive as it is', () => {
    const text = 'Say {{secret:oauthAccessToken}} "quoted" \\ \u{1F950} <b>\n';
    expect(bodyOf({ text }).summary).toBe(text);
    // Only an empty text is left out.
    expect(bodyOf({ text: ' \n' }).summary).toBe(' \n');
  });

  it('writes the same bytes twice', () => {
    const t = plan({ link: link(), media: [picture()] });
    expect(publish(t)).toStrictEqual(publish(t));
  });
});

/** Words of the plan that no TypeError may hold. */
const OF_PLAN = ['shop.example', 'files.example', 'Zq9', 'locations/', 'accounts/', '71', '72'];
const LONG = `https://shop.example.com/${'a'.repeat(2_048)}`;
const FLAG = 'https://shop.example.com/\u{1F3F4}\u{E0067}\u{E0062}\u{E007F}';

interface Refusal {
  name: string;
  more: Partial<SendPlan>;
  /** false: no document can hold it, or `checkPost` may take it until TPO9 closes it. */
  checked?: false;
}
const off = { checked: false } as const;
const options = (o: Record<string, string>) => ({ options: o });
const REFUSED: Refusal[] = [
  { name: 'an unknown topic', more: options({ topic: 'Zq9' }) },
  { name: 'the topic constructor', more: options({ topic: 'constructor' }) },
  { name: 'an unknown button', more: { options: { button: 'Zq9' }, link: link() } },
  { name: 'the button constructor', more: { options: { button: 'constructor' }, link: link() } },
  { name: 'an unknown option', more: options({ Zq9: 'x' }) },
  { name: 'an option constructor', more: options({ constructor: 'x' }) },
  { name: 'terms on an event', more: options({ ...EVENT, terms: 'x' }) },
  { name: 'a code on a standard post', more: options({ code: 'x' }) },
  { name: 'a redeem_at on an event', more: options({ ...EVENT, redeem_at: LINK }) },
  { name: 'a heading on a standard post', more: options({ heading: 'x' }) },
  { name: 'a day on a standard post', more: options({ to: '2027-01-09' }) },
  { name: 'a blank code', more: options({ ...OFFER, code: ' ' }) },
  { name: 'a blank button', more: options({ button: '' }) },
  { name: 'call with a link', more: { options: { button: 'call' }, link: link() } },
  { name: 'learn_more without a link', more: options({ button: 'learn_more' }) },
  { name: 'book without a link', more: options({ button: 'book' }) },
  { name: 'an offer with a button', more: options({ ...OFFER, button: 'call' }) },
  { name: 'an offer with a book button', more: options({ ...OFFER, button: 'book' }) },
  { name: 'an offer with a link', more: { options: OFFER, link: link() } },
  {
    name: 'an offer with a link that is its redeem_at',
    more: { options: { ...OFFER, redeem_at: LINK }, link: link() },
  },
  {
    name: 'an offer without a heading',
    more: options({ topic: 'offer', from: '2027-01-05', to: '2027-01-09' }),
  },
  {
    name: 'an event without a first day',
    more: options({ topic: 'event', heading: 'x', to: '2027-01-09' }),
  },
  {
    name: 'an event without a last day',
    more: options({ topic: 'event', heading: 'x', from: '2027-01-09' }),
  },
  { name: 'a day that does not exist', more: options({ ...EVENT, to: '2027-02-30' }) },
  { name: 'a first day that is no day', more: options({ ...EVENT, from: 'Zq9' }) },
  { name: 'a last day before the first', more: options({ ...EVENT, to: '2027-01-04' }) },
  {
    name: 'an offer that is over',
    more: options({ ...OFFER, from: '2020-01-01', to: '2020-01-02' }),
    ...off,
  },
  {
    name: 'an event that is over',
    more: options({ ...EVENT, from: '2027-01-01', to: '2027-01-02' }),
    ...off,
  },
  { name: 'two pictures', more: { media: [picture(), picture({ mediaId: 'm2' })] } },
  { name: 'a video', more: { media: [picture({ kind: 'video', format: 'mp4', seconds: 9 })] } },
  { name: 'a picture without address', more: { media: [picture({ url: null })] }, ...off },
  {
    name: 'a picture under http',
    more: { media: [picture({ url: 'http://files.example.com/Zq9' })] },
    ...off,
  },
  {
    name: 'a picture address over 8,000 characters',
    more: { media: [picture({ url: `https://files.example.com/${'a'.repeat(8_000)}` })] },
    ...off,
  },
  { name: 'a link under http', more: { link: link('http://shop.example.com/Zq9') } },
  { name: 'a link with user info', more: { link: link('https://Zq9@shop.example.com/') } },
  { name: 'a link with a placeholder', more: { link: link('https://shop.example.com/{{Zq9}}') } },
  { name: 'a link that is a script', more: { link: link('javascript:alert(1)') } },
  { name: 'a link over 2,048 characters', more: { link: link(LONG) }, ...off },
  { name: 'a link with a flag', more: { link: link(FLAG) }, ...off },
  {
    name: 'a redeem_at under http',
    more: options({ ...OFFER, redeem_at: 'http://shop.example.com' }),
  },
  {
    name: 'a redeem_at over 2,048 characters',
    more: options({ ...OFFER, redeem_at: LONG }),
    ...off,
  },
  { name: 'a redeem_at with a flag', more: options({ ...OFFER, redeem_at: FLAG }), ...off },
];

/** What the sender would ask: the channel of the document that holds the plan. */
function judged(t: SendPlan): PostIssue[] {
  const doc: PostDoc = {
    format: 1,
    language: t.language,
    base: { text: t.text, link: null, hashtags: [], mediaIds: [], alt: {} },
    channels: {
      c: {
        text: t.text,
        title: null,
        link: t.link?.url ?? null,
        linkTitle: null,
        mediaIds: t.media.map((one) => one.mediaId),
        wishes: {},
        options: t.options,
      },
    },
    claims: [],
    ai: { text: false, pictures: false },
  };
  const ctx: CheckContext = {
    now: t.now,
    at: t.now,
    by: 'person',
    kind: null,
    asks: [],
    unit: null,
    channels: {
      c: { rules: rulesOf('google_business'), account: NO_ACCOUNT_FACTS, earlier: [] },
    },
    media: t.media.map((one) => ({
      id: one.mediaId,
      kind: one.kind,
      format: one.format,
      codec: null,
      width: one.width,
      height: one.height,
      bytes: one.bytes,
      seconds: one.seconds,
      ai: false,
      photographic: false,
      marked: false,
    })),
    claims: [],
    own: { hosts: ['shop.example.com'], phones: [], mails: [], names: [] },
    byPerson: [],
    aiLine: null,
    aiLineAlways: false,
  };
  return checkPost(doc, ctx).filter((issue) => issue.severity === 'error');
}

const thrown = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

describe('the refusals', () => {
  it.each(REFUSED)('$name: publish and prepare throw the same', ({ more }) => {
    const t = plan(more);
    const error = thrown(() => publish(t));
    expect(error).toBeInstanceOf(TypeError);
    expect(error.cause).toBeUndefined();
    for (const word of OF_PLAN) expect(error.message).not.toContain(word);
    const early = thrown(() => prepare(t, NOTHING_PREPARED));
    expect(early.constructor).toBe(TypeError);
    expect(early.message).toBe(error.message);
  });

  it.each(REFUSED.filter((row) => row.checked !== false))(
    '$name: checkPost has an issue too',
    ({ more }) => {
      expect(judged(plan(more))).not.toEqual([]);
    },
  );

  it('are each the only fault: the plans they are made of pass', () => {
    const right: Partial<SendPlan>[] = [
      {},
      { link: link(), media: [picture()] },
      { options: { button: 'call' } },
      { options: { ...OFFER, redeem_at: LINK } },
      { options: EVENT, link: link() },
    ];
    for (const more of right) {
      expect(judged(plan(more))).toEqual([]);
      expect(prepare(plan(more), NOTHING_PREPARED)).toBeNull();
    }
  });

  it('a plan without its account, or with another kind of id, is refused', () => {
    for (const account of [
      { ...PLACE, parentExternalId: null },
      { ...PLACE, parentExternalId: 'accounts/-' },
      { ...PLACE, externalId: 'accounts/1/locations/2' },
    ]) {
      expect(() => placePath(account)).toThrowError(
        new TypeError('not a place of Google with its account'),
      );
      expect(() => publish(plan({ account }))).toThrowError(TypeError);
      expect(() => prepare(plan({ account }), NOTHING_PREPARED)).toThrowError(TypeError);
    }
    expect(placePath(PLACE)).toBe('/v4/accounts/72/locations/71');
  });

  it('a text with half a character or a body too long is refused by prepare too', () => {
    for (const text of ['a\uD800', 'a'.repeat(300_000)]) {
      expect(() => publish(plan({ text }))).toThrowError(TypeError);
      expect(() => prepare(plan({ text }), NOTHING_PREPARED)).toThrowError(TypeError);
    }
  });
});

describe('the answer to prepare', () => {
  it('is always unclear, for nothing was asked', () => {
    expect(readPrepare(json(200, {}), plan(), NOTHING_PREPARED)).toStrictEqual({
      ok: false,
      error: { class: 'unclear', code: 'unknown', retryAfterMs: null },
    });
  });
});

const made = (more: object = {}) => ({ name: NAME, ...more });
const read = (body: unknown, status = 200) => readPublish(json(status, body), plan());
const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unreadable', retryAfterMs: null } };

describe('readPublish', () => {
  it.each(['LIVE', 'RECURRING'])('%s is published, with its address', (state) => {
    expect(read(made({ state, searchUrl: 'https://local.google.com/x' }))).toStrictEqual({
      ok: true,
      value: { state: 'published', externalId: NAME, url: 'https://local.google.com/x' },
    });
  });

  it.each([
    'http://local.google.com/x',
    'javascript:alert(1)',
    'https://a@local.google.com/x',
    7,
    undefined,
  ])('is published without an address for the searchUrl %j', (searchUrl) => {
    expect(read(made({ state: 'LIVE', searchUrl }))).toMatchObject({ value: { url: null } });
  });

  it.each([
    'PROCESSING',
    'SCHEDULED',
    'REJECTED',
    'LOCAL_POST_STATE_UNSPECIFIED',
    'NEW',
    5,
    undefined,
  ])('keeps the id of a post with the state %j', (state) => {
    expect(read(made({ state, searchUrl: 'https://local.google.com/x' }))).toStrictEqual({
      ok: true,
      value: { state: 'accepted', externalId: NAME },
    });
  });

  it('takes a name under another account, for a place can move', () => {
    const name = 'accounts/999/locations/71/localPosts/73';
    expect(read({ name })).toMatchObject({ value: { externalId: name } });
  });

  it.each([
    ['another place', { name: 'accounts/72/locations/70/localPosts/73' }],
    ['no name', { state: 'LIVE' }],
    ['a name that is no post', { name: 'locations/71' }],
  ])('is unclear for %s', (_name, body) => {
    expect(read(body)).toStrictEqual(UNCLEAR);
  });

  it('a readable 404 NOT_FOUND is place_gone, refused', () => {
    expect(read({ error: { code: 404, status: 'NOT_FOUND' } }, 404)).toStrictEqual({
      ok: false,
      error: { class: 'refused', code: 'place_gone', retryAfterMs: null },
    });
  });

  it.each([
    ['HTML', bare(404, {}, '<html>')],
    ['nothing', bare(404)],
    ['{}', json(404, {})],
  ])('a 404 with %s stays unclear', (_name, response) => {
    expect(readPublish(response, plan())).toStrictEqual(UNCLEAR);
  });

  it('says other errors as errorOf does', () => {
    expect(read({ error: { code: 403, status: 'PERMISSION_DENIED' } }, 403)).toStrictEqual({
      ok: false,
      error: { class: 'refused', code: 'no_right', retryAfterMs: null },
    });
  });
});

describe('postOf and standing', () => {
  it('gives the post of this place', () => {
    expect(postOf(made({ state: 'LIVE' }), PLACE)).toStrictEqual({
      id: NAME,
      post: '73',
      state: 'LIVE',
      url: null,
    });
    expect(postOf(made(), { ...PLACE, externalId: 'locations/70' })).toBeNull();
    expect(postOf(null, PLACE)).toBeNull();
  });

  it.each([
    ['LIVE', 'public'],
    ['RECURRING', 'public'],
    ['PROCESSING', 'working'],
    ['SCHEDULED', 'working'],
    ['REJECTED', 'refused'],
    ['LOCAL_POST_STATE_UNSPECIFIED', null],
    ['constructor', null],
    [null, null],
  ])('standing of %j is %j', (state, value) => {
    expect(standing(state)).toBe(value);
  });
});

describe('the rules of Google (Q58.1203, Q58.1206)', () => {
  it('refuse a phone number in the text and in the terms', () => {
    expect(rulesOf('google_business').phoneInText).toBe(false);
    const inText = judged(plan({ text: 'Call +46 8 555 000 11' }));
    expect(inText.map((one) => one.code)).toContain('phone_in_text');
    const inTerms = judged(plan(options({ ...OFFER, terms: 'Call +46 8 555 000 11' })));
    expect(inTerms.map((one) => [one.code, one.place])).toContainEqual([
      'phone_in_text',
      { in: 'option', key: 'terms' },
    ]);
  });

  it('know no comments and no figures', () => {
    expect(rulesOf('google_business').comments).toBe('none');
    expect(rulesOf('google_business').figures).toEqual([]);
  });
});

describe('a picture that was lost on the way', () => {
  const lost = undefined as unknown as SendMedia;
  const hole = new Array<SendMedia>(1);
  const sparse = new Array<SendMedia>(2);
  sparse[1] = picture();

  it.each([
    ['undefined before a picture', [lost, picture()]],
    ['a hole before a picture', sparse],
    ['a hole alone', hole],
    ['undefined alone', [lost]],
    ['null alone', [null as unknown as SendMedia]],
    ['a text', ['p' as unknown as SendMedia]],
  ])('is refused: %s', (_name, media) => {
    expect(() => publish(plan({ media }))).toThrowError(TypeError);
    expect(() => prepare(plan({ media }), NOTHING_PREPARED)).toThrowError(TypeError);
  });

  it.each([
    ['undefined', lost],
    ['null', null as unknown as SendMedia],
    ['a text', 'Zq9Planted' as unknown as SendMedia],
  ])('names %s as missing, with fixed words', (_name, one) => {
    expect(() => publish(plan({ media: [one] }))).toThrowError(
      new TypeError('a picture of the post is missing'),
    );
  });

  it('a list without one is a post without a picture', () => {
    expect(bodyOf({ media: [] })).not.toHaveProperty('media');
  });
});

describe('the year 0000', () => {
  it.each([
    ['the first day', '0000-01-01', '2027-01-09'],
    ['both days', '0000-01-01', '0000-01-01'],
  ])('is refused as %s', (_name, from, to) => {
    const t = plan({ options: { ...EVENT, from, to } });
    expect(() => publish(t)).toThrow(TypeError);
    expect(() => prepare(t, NOTHING_PREPARED)).toThrow(TypeError);
  });

  it('is named before the offer is over, with fixed words', () => {
    const t = plan({ options: { ...EVENT, from: '0000-01-01', to: '2027-01-09' } });
    expect(() => publish(t)).toThrowError(new TypeError('a day needs a year'));
  });
});

describe('an answer without a searchUrl', () => {
  it.each([
    ['none', {}],
    ['one that is no address', { searchUrl: 'not an address' }],
  ])('is published, url null, with %s', (_name, more) => {
    expect(read(made({ state: 'LIVE', ...more }))).toStrictEqual({
      ok: true,
      value: { state: 'published', externalId: NAME, url: null },
    });
  });
});

describe('what must not get through', () => {
  it.each([
    'accounts/72/locations/7/localPosts/73',
    'accounts/72/locations/711/localPosts/73',
    'accounts/72/locations/171/localPosts/73',
    'accounts/72/Locations/71/localPosts/73',
  ])('%s is unclear for the place 71', (name) => {
    expect(read({ name, state: 'LIVE' })).toStrictEqual(UNCLEAR);
  });

  const media = [picture()];
  const sent = [{ mediaFormat: 'PHOTO', sourceUrl: PICTURE }];
  const base = { languageCode: 'en', summary: 'Hello' };
  const event = { title: 'Sale', schedule: SCHEDULE };

  it('writes the whole body of an offer with a picture', () => {
    expect(bodyOf({ options: { ...OFFER, code: 'C1' }, media })).toStrictEqual({
      ...base,
      topicType: 'OFFER',
      event,
      offer: { couponCode: 'C1' },
      media: sent,
    });
  });

  it('writes the whole body of an event with a picture', () => {
    expect(bodyOf({ options: EVENT, media })).toStrictEqual({
      ...base,
      topicType: 'EVENT',
      event,
      media: sent,
    });
  });

  it('writes the whole body of an event with the button to call', () => {
    expect(bodyOf({ options: { ...EVENT, button: 'call' } })).toStrictEqual({
      ...base,
      topicType: 'EVENT',
      event,
      callToAction: { actionType: 'CALL' },
    });
  });

  it('writes the whole body of an event without a button', () => {
    expect(bodyOf({ options: EVENT })).toStrictEqual({ ...base, topicType: 'EVENT', event });
  });

  it.each([
    'https://Shop.Example.com',
    'https://shop.example.com/a/../b',
    'https://shop.example.com',
  ])('sends %s sign for sign, and adds nothing for a link code', (url) => {
    const more = { linkCode: 'zq9', media: [picture({ url })] };
    const post = bodyOf({ ...more, link: link(url) });
    expect(post.callToAction.url).toBe(url);
    expect(post.media[0].sourceUrl).toBe(url);
    const offer = bodyOf({ ...more, options: { ...OFFER, redeem_at: url } });
    expect(offer.offer.redeemOnlineUrl).toBe(url);
    expect(offer.media[0].sourceUrl).toBe(url);
  });

  it('sends words as handed in: not composed, not cut, with their language', () => {
    const text = '  Cafe\u0301 ';
    const code = ' C1 ';
    const body = bodyOf({ text, language: 'pt-BR', options: { ...OFFER, code } });
    expect(body.summary).toBe(text);
    expect(body.offer.couponCode).toBe(code);
    expect(body.languageCode).toBe('pt-BR');
  });

  it.each([
    ['heading', { heading: ' ' }],
    ['terms', { terms: ' ' }],
  ])('refuses a blank %s', (_name, more) => {
    expect(() => publish(plan(options({ ...OFFER, ...more })))).toThrowError(
      new TypeError('an option is blank'),
    );
  });

  const word = 'Zq9Planted';
  it.each([
    ['the text', { text: word, options: { topic: 'Zz' } }],
    ['heading', options({ ...EVENT, heading: word, to: '2027-02-30' })],
    ['code', options({ ...EVENT, code: word })],
    ['terms', options({ ...EVENT, terms: word })],
    ['the first day', options({ ...EVENT, from: word })],
    ['the last day', options({ ...EVENT, to: word })],
    ['alt', { media: [picture({ alt: word }), picture({ alt: word })] }],
    ['text with a video', { text: word, media: [picture({ kind: 'video', alt: word })] }],
    ['text with a lost picture', { text: word, media: [undefined as unknown as SendMedia] }],
    ['text with a lost redeem_at', { text: word, ...options({ ...OFFER, redeem_at: word }) }],
  ])('throws nothing that holds what stands in %s', (_name, more) => {
    const error = thrown(() => publish(plan(more)));
    expect(error).toBeInstanceOf(TypeError);
    expect(error.message).not.toContain(word);
    expect(error.cause).toBeUndefined();
  });

  it('sends an offer that began last week and ends next week', () => {
    const running = { ...OFFER, from: '2026-12-28', to: '2027-01-11' };
    expect(bodyOf({ options: running, now: '2027-01-04T09:00:00.000Z' }).topicType).toBe('OFFER');
  });

  it('keeps a 403 with the quota of 0 as not_approved', () => {
    const details = [{ metadata: { quota_limit_value: '0' } }];
    expect(read({ error: { code: 403, status: 'PERMISSION_DENIED', details } }, 403)).toStrictEqual(
      {
        ok: false,
        error: { class: 'refused', code: 'not_approved', retryAfterMs: null },
      },
    );
  });
});
