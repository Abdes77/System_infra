// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAd } from '../src/ad.ts';
import { metaInstagram } from '../src/instagram.ts';
import type { CreateAdInput, WireContext } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';
import { fixtureFiles } from './fixture-files.ts';

const { readPageInstagram, createPageInstagram, createAdOnInstagram } = metaInstagram;
const ctx = defaultContext;
const IG = '17841400000000001';
const page = { pageId: '3001' };

const ads = fixtureFiles<{ input: CreateAdInput; ctx?: Partial<WireContext> }>('build').filter(
  ([file]) => file.startsWith('createAd/'),
);
const base = ads.find(([file]) => file === 'createAd/build-image.json')?.[1].input as CreateAdInput;
const onInstagram = (more: object = {}) => ({ ...base, instagramUserId: IG, ...more });

describe('the ad on Instagram', () => {
  it.each(ads)('instagram-ad: %s differs by the one member alone', (_file, fixture) => {
    const context = { ...ctx, ...fixture.ctx };
    const plain = createAd.build(context, fixture.input);
    const made = createAdOnInstagram.build(context, { ...fixture.input, instagramUserId: IG });
    const body = bodyOf(made);
    const spec = body.creative.object_story_spec;
    expect(Object.keys(spec).slice(0, 2)).toEqual(['page_id', 'instagram_user_id']);
    expect(spec.instagram_user_id).toBe(IG);
    delete spec.instagram_user_id;
    expect({ ...made, body: JSON.stringify(body) }).toEqual(plain);
  });

  it.each<[string, object, object?]>([
    ['a name without the marker', { name: 'x' }],
    ['another kind of campaign', { campaignKind: 'search' }],
    ['an unknown status', { status: 'removed' }],
    ['two headlines', { headlines: ['a', 'b'] }],
    ['no primary text', { primaryTexts: [] }],
    ['no image', { images: [] }],
    ['a path', { paths: ['a'] }],
    ['a logo', { logos: [{ platformId: '1', ratio: '1:1' }] }],
    ['a call button without phone', { callToAction: 'call_now' }],
    ['no web link', { finalUrl: 'javascript:alert(1)' }],
    ['form and phone', { leadFormId: '9001', phone: '+12125550123' }],
    ['a bad ad set', { adGroupId: 'x' }],
    ['no key against repeats', { requestId: '' }],
    ['no Page', {}, { identityId: null }],
  ])('instagram-ad: %s is refused by both', (_what, more, over = {}) => {
    const context = { ...ctx, ...over };
    expect(() => createAd.build(context, { ...base, ...more })).toThrow(TypeError);
    expect(() => createAdOnInstagram.build(context, onInstagram(more))).toThrow(TypeError);
  });

  it.each([undefined, null, '', '0', 'act_1', 17])(
    'instagram-ad: the account %j is no id',
    (instagramUserId) => {
      const input = onInstagram({ instagramUserId });
      expect(() => createAdOnInstagram.build(ctx, input)).toThrow(TypeError);
    },
  );

  it('instagram-ad: 5,000 broken answers', () => {
    expectSturdy(createAdOnInstagram, onInstagram(), [{ id: '6001' }]);
  });
});

describe('the account of a Page', () => {
  const read = (body: unknown) => readPageInstagram.parse(ctx, page, respond(body));

  it('instagram-read: asks the Page for the id; the change names the same edge', () => {
    const asked = new URL(readPageInstagram.build(ctx, page).url);
    const made = createPageInstagram.build(ctx, page);
    expect(asked.pathname).toBe('/v27.0/3001/page_backed_instagram_accounts');
    expect(asked.searchParams.get('fields')).toBe('id');
    expect(new URL(made.url).pathname).toBe(asked.pathname);
    expect([made.method, made.body]).toEqual(['POST', '{}']);
    for (const pageId of ['', 'act_1', '1/2']) {
      expect(() => readPageInstagram.build(ctx, { pageId })).toThrow(TypeError);
      expect(() => createPageInstagram.build(ctx, { pageId })).toThrow(TypeError);
    }
  });

  it.each([
    [{}, null],
    [{ data: [] }, null],
    [{ data: [{ id: IG }] }, IG],
    [{ id: IG }, IG],
  ])('instagram-read: %j gives %j', (body, id) => {
    expect(goodOf(read(body))).toEqual({ id });
  });

  it.each([
    [{ data: [{ id: '1' }, { id: '2' }] }],
    [{ data: [{ id: '1' }], paging: { next: 'https://x.example', cursors: { after: 'c' } } }],
    [{ data: [{}] }],
    [{ data: null }],
    [{ success: true }],
    [{ id: null }],
    [[]],
    ['null'],
    [''],
  ])('instagram-read: %j is an error, not "none"', (body) => {
    expect(errorOf(read(body))).toMatchObject(unreadable);
  });

  it('instagram-read: 5,000 broken answers', () => {
    expectSturdy(readPageInstagram, page, [{ data: [{ id: IG }] }, {}]);
    expectSturdy(createPageInstagram, page, [{ id: IG }]);
  });
});
