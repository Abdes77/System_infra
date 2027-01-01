// @vitest-environment node
// Q41.1019: what the fixtures of `createAd` do not show: every sign that is escaped, every label, the
// edges of the landing page, and every input that must be refused.
import { describe, expect, it } from 'vitest';
import { webAddress } from '../src/ads.ts';
import { WIRE_NOTES, wire } from '../src/index.ts';
import type { CreateAdInput, WireContext, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT, buildFixture, fixtureFile } from './fixtures.ts';

const { createAd } = wire.operations;
const { input: AD } = buildFixture<CreateAdInput>(fixtureFile('createAd', 'build'));

const build = (input: object, ctx: Partial<WireContext> = {}) =>
  createAd.build({ ...BASE_CONTEXT, ...ctx }, { ...AD, ...input });
const creativeOf = (input: object) => JSON.parse(String(build(input).body)).creative;
const postOf = (input: object) => creativeOf(input).inlineContent.post;

/** A landing page of this many characters, with the marker at its end. */
const landing = (length: number, scheme = 'https') => {
  const [head, end] = [`${scheme}://example.com/`, '?erp=ef56'];
  return `${head}${'a'.repeat(length - head.length - end.length)}${end}`;
};

describe('the post', () => {
  // An ad must never appear as a post on the customer's page.
  it.each([
    {},
    { status: 'active' },
    { leadFormId: '7', callToAction: 'sign_up' },
    { distribution: { feedDistribution: 'MAIN_FEED' } },
  ])('is never distributed, %j', (input) => {
    expect(postOf(input).distribution).toStrictEqual({
      feedDistribution: 'NONE',
      thirdPartyDistributionChannels: [],
    });
    expect(String(build(input).body)).not.toContain('MAIN_FEED');
  });

  it('is by the page of the context, for the account of the context', () => {
    const request = build({}, { accountId: '510000002', identityId: '99' });
    const { post } = JSON.parse(String(request.body)).creative.inlineContent;
    expect(request.url).toContain('/adAccounts/510000002/creatives?action=createInline');
    expect(post.author).toBe('urn:li:organization:99');
    expect(post.adContext.dscAdAccount).toBe('urn:li:sponsoredAccount:510000002');
    expect(request.headers).not.toHaveProperty('X-RestLi-Method');
  });

  it.each([
    ['Plain text, 5 % off!\nNext line: "now" & \'here\'', null],
    ['\\|{}@[]()<>#*_~', '\\\\\\|\\{\\}\\@\\[\\]\\(\\)\\<\\>\\#\\*\\_\\~'],
    ['a\\(b', 'a\\\\\\(b'],
    ['@[Eddy](urn:li:person:1)', '\\@\\[Eddy\\]\\(urn:li:person:1\\)'],
    ['{hashtag|#|roof}', '\\{hashtag\\|\\#\\|roof\\}'],
    ['  屋根 🏠 $& ', null],
  ])('escapes the first primary text %j', (text, written) => {
    expect(postOf({ primaryTexts: [text, 'another'] }).commentary).toBe(written ?? text);
  });

  it('takes the sign of a placeholder in the text, where it is escaped, and nowhere else', () => {
    const sign = '{{secret:oauthAccessToken}}';
    expect(postOf({ primaryTexts: [sign] }).commentary).toBe('\\{\\{secret:oauthAccessToken\\}\\}');
    expect(String(build({ primaryTexts: [sign] }).body)).not.toContain('{{secret:');
    expect(() => build({ headlines: [sign] })).toThrow(TypeError);
    expect(() => build({ name: `${sign} [ef56]` })).toThrow(TypeError);
    expect(() => build({ finalUrl: `https://example.com/?a=${sign}` })).toThrow(TypeError);
  });

  it('has the first headline as it is, and the first image', () => {
    const images = ['a_-1', 'b'].map((platformId) => ({ platformId, ratio: '1:1' }));
    expect(postOf({ headlines: ['Roof (new) #1', 'another'], images }).content).toStrictEqual({
      media: { title: 'Roof (new) #1', id: 'urn:li:image:a_-1' },
    });
  });

  it.each([
    landing(500),
    landing(500, 'http'),
    'HTTPS://Example.com/Weg?b=%2F&a={x}&erp=ef56#top',
    'https://example.com:8443/größe?erp=ef56',
  ])('sends the landing page unchanged, %s', (finalUrl) => {
    expect(postOf({ finalUrl }).contentLandingPage).toBe(finalUrl);
  });

  it('takes a landing page whose host has an umlaut however often addresses were checked', () => {
    // `URL.canParse` of Node 22 answers false for it from about the 4,300th call of a process on.
    let refused = 0;
    for (let n = 0; n < 20_000; n++) {
      try {
        webAddress('https://münchen.example/?erp=ef56', 'the landing page');
      } catch {
        refused++;
      }
    }
    expect(refused).toBe(0);
    expect(() => webAddress('https://[', 'the landing page')).toThrow(TypeError);
  });
});

describe('the creative', () => {
  it.each([
    ['learn_more', 'LEARN_MORE'],
    ['contact_us', 'LEARN_MORE'],
    ['book_now', 'LEARN_MORE'],
    ['call_now', 'LEARN_MORE'],
    ['get_quote', 'VIEW_QUOTE'],
    ['shop_now', 'SHOP_NOW'],
    ['sign_up', 'SIGN_UP'],
  ])('labels %s as %s, on the post and on the form', (callToAction, label) => {
    const creative = creativeOf({ callToAction, leadFormId: '7' });
    expect(creative.inlineContent.post.contentCallToActionLabel).toBe(label);
    expect(creative.leadgenCallToAction).toStrictEqual({
      destination: 'urn:li:adForm:7',
      label,
    });
    expect(creative.inlineContent.post).not.toHaveProperty('leadgenCallToAction');
    expect(creativeOf({ callToAction })).not.toHaveProperty('leadgenCallToAction');
  });

  it.each([
    ['active', 'ACTIVE'],
    ['paused', 'PAUSED'],
  ])('is %s as %s, in its ad group', (status, word) => {
    const { intendedStatus, campaign } = creativeOf({ status, adGroupId: '5', campaignId: '6' });
    expect([intendedStatus, campaign]).toEqual([word, 'urn:li:sponsoredCampaign:5']);
  });

  it('has a name of at most 200 bytes with its marker', () => {
    const { name } = creativeOf({ name: `${'é'.repeat(200)} [ef56]` });
    expect(name).toMatch(/^é+ \[ef56\]$/);
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(200);
  });
});

describe('createAd refuses', () => {
  const image = (platformId: unknown) => ({ images: [{ platformId, ratio: '1:1' }] });
  it.each<[string, object, Partial<WireContext>?]>([
    ['no page', {}, { identityId: null }],
    ['a page that is no number', {}, { identityId: 'example' }],
    ['an account that is no number', {}, { accountId: '1/../2' }],
    ...['search', 'performance_max', 'demand_gen', 'product'].map(
      (campaignKind): [string, object] => [`the kind ${campaignKind}`, { campaignKind }],
    ),
    ['no image', { images: [] }],
    ['an image named by its URN', image('urn:li:image:a')],
    ['an image without an id', image('')],
    ['an image with a sign no id has', image('a/b')],
    ['a video', { videos: [{ platformId: 'a', ratio: '16:9' }] }],
    ['no primary text', { primaryTexts: [] }],
    ['an empty primary text', { primaryTexts: ['', 'another'] }],
    ['a primary text of white space', { primaryTexts: [' \n\t\u00a0'] }],
    ['no headline', { headlines: [] }],
    ['an empty headline', { headlines: ['', 'another'] }],
    ['a headline of white space', { headlines: ['  '] }],
    ['a landing page of 501 characters', { finalUrl: landing(501) }],
    ...[
      ...['', 'example.com/r', '//example.com/r', 'ftp://example.com', 'javascript:alert(1)'],
      ...['https://', 'https:example.com', 'https://exa mple.com', ' https://example.com'],
      ...['https://example.com/\n', 'https://example.com/a b', 'https:\\\\example.com', null],
      ...['https:///example.com/r', 'http:////example.com/r'],
    ].map((finalUrl): [string, object] => [
      `the landing page ${JSON.stringify(finalUrl)}`,
      { finalUrl },
    ]),
    ['a call to action nobody knows', { callToAction: 'buy' }],
    ['a call to action of every object', { callToAction: 'constructor' }],
    ['a form that is no number', { leadFormId: 'urn:li:adForm:7' }],
    ['an empty form', { leadFormId: '' }],
    ['an ad group that is no number', { adGroupId: 'urn:li:sponsoredCampaign:1' }],
    ['the status removed', { status: 'removed' }],
    ['a name without its marker', { name: 'Text 1' }],
    ['a body over the limit', { primaryTexts: ['a'.repeat(262_144)] }],
  ])('%s', (_, input, ctx) => {
    expect(() => build(input, ctx)).toThrow(TypeError);
  });
});

describe('the answer of createAd', () => {
  const parse = (status: number, id?: string) => {
    const headers: Record<string, string> = id === undefined ? {} : { 'x-restli-id': id };
    const response: WireResponse = { status, headers, body: new Uint8Array() };
    return createAd.parse(BASE_CONTEXT, AD, response);
  };

  it('gives the id from a bare number, a URN and an encoded URN', () => {
    for (const id of ['7', 'urn:li:sponsoredCreative:7', 'urn%3Ali%3AsponsoredCreative%3A7']) {
      expect(parse(201, id)).toEqual({ ok: true, value: { id: '7' } });
    }
  });

  it('is unknown when the ad may exist and no id can be read', () => {
    for (const answer of [
      parse(201),
      parse(201, 'urn:li:share:7'),
      parse(200, '7'),
      parse(204, '7'),
      parse(302, '7'),
    ]) {
      expect(answer).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
    }
  });

  it('has a note that says what is not confirmed', () => {
    expect(WIRE_NOTES.createAd?.confirmed).toBe(false);
    expect(WIRE_NOTES.createAd?.note).toMatch(/distribution .*leadgenCallToAction/);
  });
});
