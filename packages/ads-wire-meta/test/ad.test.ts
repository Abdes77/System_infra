// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAd } from '../src/ad.ts';
import type { CreateAdInput, WireMedia } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf } from './create-inputs.ts';

const LINK = 'https://example.com/l/k3x9m2p7q4wd';
const HASH = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';
const media = (platformId: string): WireMedia => ({ platformId, ratio: '1:1' });
const adInput = (more: object = {}): CreateAdInput => ({
  campaignId: '4001',
  adGroupId: '5001',
  name: 'Spring [k3x9m2p7q4wd]',
  marker: 'k3x9m2p7q4wd',
  status: 'active',
  campaignKind: 'feed',
  finalUrl: LINK,
  businessName: 'Example business',
  headlines: ['The headline'],
  longHeadlines: [],
  descriptions: ['The description'],
  primaryTexts: ['The text'],
  paths: [],
  callToAction: 'learn_more',
  images: [media(HASH)],
  logos: [],
  videos: [],
  leadFormId: null,
  phone: null,
  productIds: [],
  requestId: 'd0000000000000000000000000000001',
  ...more,
});
const build = (more: object = {}, over: object = {}) =>
  createAd.build({ ...ctx, ...over }, adInput(more));
const creative = (more: object = {}) => bodyOf(build(more)).creative;
const story = (more: object = {}) => creative(more).object_story_spec;
const video = { videos: [media('8001')] };

/** Every text at any depth of a value. */
const textsIn = (value: unknown): unknown[] =>
  typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [value];

/** Written down a second time, so that a name lost in the source is found. */
const GROUP_1 =
  `adapt_to_placement add_text_overlay creative_stickers description_automation enhance_cta
  image_animation image_background_gen image_brightness_and_contrast image_templates
  image_text_translation image_touchups image_uncrop inline_comment media_type_automation
  pac_relaxation product_extensions reveal_details_over_time site_extensions text_generation
  text_optimizations text_translation translate_voiceover video_auto_crop video_filtering
  video_uncrop`.split(/\s+/);
const GROUP_2 = `ads_with_benefits biz_ai customize_product_recommendation generate_cta hide_price
  local_store_extension media_order multi_photo_to_video music_generation profile_card
  profile_extension replace_media_text show_destination_blurbs show_summary
  text_extraction_for_headline text_extraction_for_tap_target text_overlay_translation
  video_highlights video_to_image`.split(/\s+/);

describe('createAd', () => {
  it.each([
    ['two headlines', { headlines: ['a', 'b'] }],
    ['two primary texts', { primaryTexts: ['a', 'b'] }],
    ['two descriptions', { descriptions: ['a', 'b'] }],
    ['two images', { images: [media(HASH), media(HASH)] }],
    ['two videos', { videos: [media('8001'), media('8002')] }],
    ['no headline', { headlines: [] }],
    ['an empty headline', { headlines: [''] }],
    ['no primary text', { primaryTexts: [] }],
    ['a blank primary text', { primaryTexts: [' \n'] }],
    ['an empty description', { descriptions: [''] }],
    ['neither image nor video', { images: [] }],
  ])('ad-one-each: %s throws', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it('ad-one-each: no description sends one space, with an image and with a video', () => {
    expect(story({ descriptions: [] }).link_data.description).toBe(' ');
    expect(story({ descriptions: [], ...video }).video_data.link_description).toBe(' ');
  });

  it.each([
    ['paths', { paths: ['shoes'] }],
    ['longHeadlines', { longHeadlines: ['A long one'] }],
    ['logos', { logos: [media(HASH)] }],
    ['productIds', { productIds: ['1'] }],
    ['a video without a still', { ...video, images: [] }],
    ['a name without the marker', { name: 'Spring' }],
    ['a marker that is not at the end', { name: 'Spring [k3x9m2p7q4wd] 2' }],
    ['a search campaign', { campaignKind: 'search' }],
    ['an unknown status', { status: 'removed' }],
    ['an unknown button', { callToAction: 'buy' }],
    ['a button to call without a phone', { callToAction: 'call_now' }],
    ['a link that is no address', { finalUrl: 'example.com' }],
    ['a link over 1,000 characters', { finalUrl: `https://example.com/${'a'.repeat(981)}` }],
    ['an image without a hash', { images: [media('')] }],
    ['a video whose id is no number', { videos: [media('v/1')] }],
    ['an ad set whose id is no number', { adGroupId: '' }],
  ])('ad-throws: %s', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it('ad: a scheme in capitals passes and the link goes out as written', () => {
    const link = 'HTTPS://EXAMPLE.com/l';
    expect(story({ finalUrl: link })).toMatchObject({
      link_data: { link, call_to_action: { value: { link } } },
    });
  });

  it('ad: every text, link and picture once and unchanged, and nothing else', () => {
    const text = '  „Äpfel“ & <b>20 %</b>\n\n+1 \\ "x" 🍏 ';
    const link = `${LINK}?utm=a%20b&x=ä#top`;
    const more = { primaryTexts: [text], finalUrl: link, headlines: [' H '] };
    expect(story(more)).toEqual({
      page_id: '3001',
      link_data: {
        link,
        message: text,
        name: ' H ',
        description: 'The description',
        image_hash: HASH,
        call_to_action: { type: 'LEARN_MORE', value: { link } },
      },
    });
    expect(story({ ...more, ...video })).toEqual({
      page_id: '3001',
      video_data: {
        video_id: '8001',
        image_hash: HASH,
        title: ' H ',
        message: text,
        link_description: 'The description',
        call_to_action: { type: 'LEARN_MORE', value: { link } },
      },
    });
    const body = bodyOf(build());
    expect(Object.keys(body)).toEqual(['name', 'adset_id', 'status', 'creative']);
    expect(textsIn(body)).not.toContain('Example business');
  });

  it.each([
    ['sign_up', 'SIGN_UP'],
    ['get_quote', 'GET_QUOTE'],
    ['learn_more', 'LEARN_MORE'],
    ['contact_us', 'LEARN_MORE'],
    ['book_now', 'LEARN_MORE'],
    ['call_now', 'LEARN_MORE'],
    ['shop_now', 'LEARN_MORE'],
  ])('ad-lead-form: %s becomes %s and the link is https://fb.me/', (callToAction, type) => {
    const form = { callToAction, leadFormId: '9001' };
    const { link_data } = story(form);
    expect(link_data.link).toBe('https://fb.me/');
    expect(link_data.call_to_action).toEqual({ type, value: { lead_gen_form_id: '9001' } });
    expect(story({ ...form, ...video }).video_data.call_to_action).toEqual({
      type,
      value: { link: 'https://fb.me/', lead_gen_form_id: '9001' },
    });
  });

  it('ad-lead-form: a bad form id, or a phone beside the form, throws', () => {
    expect(() => build({ leadFormId: 'x' })).toThrow(TypeError);
    expect(() => build({ leadFormId: '9001', phone: '+12125550123' })).toThrow(TypeError);
  });

  it('ad-call: a phone gives CALL_NOW with tel:, whatever the button of the input', () => {
    const button = { type: 'CALL_NOW', value: { link: 'tel:+12125550123' } };
    for (const callToAction of ['call_now', 'learn_more']) {
      const call = { callToAction, phone: '+12125550123' };
      expect(story(call).link_data).toMatchObject({ link: LINK, call_to_action: button });
      // Until TADFS13 this was sent, and the web address was lost without a word.
      expect(() => build({ ...call, ...video })).toThrow('web address is lost');
    }
  });

  it('ad-call: without the Page it throws, and so does every other ad', () => {
    for (const more of [{ phone: '+12125550123' }, {}, { leadFormId: '9001' }, video]) {
      expect(() => build(more)).not.toThrow();
      expect(() => build(more, { identityId: null })).toThrow(TypeError);
    }
  });

  it('ad-call: a phone that is not E.164 throws', () => {
    for (const phone of ['', '2125550123', '+1 212 555 0123', '+0123', 'tel:+12125550123']) {
      expect(() => build({ phone })).toThrow(TypeError);
    }
  });

  it('ad-no-changes: all 44 switches, the shop and other advertisers are opted out', () => {
    const optOut = { enroll_status: 'OPT_OUT' };
    const names = [...GROUP_1, ...GROUP_2];
    expect([GROUP_1.length, GROUP_2.length, new Set(names).size]).toEqual([25, 19, 44]);
    for (const more of [{}, video, { leadFormId: '9001' }, { phone: '+12125550123' }]) {
      const { object_story_spec, ...rest } = creative(more);
      expect(object_story_spec).toBeDefined();
      // Exactly these: nothing of group 3 and no `asset_feed_spec`.
      expect(rest).toEqual({
        destination_spec: { destination_type: 'WEBSITE_AND_SHOP_OPT_OUT' },
        contextual_multi_ads: optOut,
        degrees_of_freedom_spec: {
          creative_features_spec: Object.fromEntries(names.map((name) => [name, optOut])),
        },
      });
    }
  });

  it('ad-repeat-key: requestId is in the header; a bad one throws', () => {
    expect(build({ requestId: 'd_1-Z' }).headers['x-client-idempotent-key']).toBe('d_1-Z');
    for (const requestId of ['', 'a b', 'a.b', 'a'.repeat(129), undefined, null]) {
      expect(() => build({ requestId })).toThrow(TypeError);
    }
  });

  it('ad-no-id: an ad without an id is unknown', () => {
    const parse = (body: unknown) => createAd.parse(ctx, adInput(), respond(body));
    expect(goodOf(parse({ id: '6001' }))).toEqual({ id: '6001' });
    for (const body of [{}, { success: true }, { id: null }, { id: '' }, { id: 'x' }, [], '']) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(createAd, adInput(), [{ id: '6001' }]);
  });
});
