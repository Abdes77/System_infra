// An ad with its creative in one request (Q41.719). People see exactly the text and the picture of
// the input: what does not fit throws, and Meta's own changes are switched off by name.
import { checkKind, checkName, parseCreated } from './create.ts';
import { imageHash, webLink } from './media.ts';
import { actPath, digits, postRequest } from './request.ts';
import type { CreateAdInput, WireContext, WireOperations, WireRequest } from './wire.ts';

const STATUS: ReadonlyMap<CreateAdInput['status'], string> = new Map([
  ['active', 'ACTIVE'],
  ['paused', 'PAUSED'],
]);

const BUTTONS: ReadonlyMap<CreateAdInput['callToAction'], string> = new Map([
  ['learn_more', 'LEARN_MORE'],
  ['contact_us', 'CONTACT_US'],
  ['get_quote', 'GET_QUOTE'],
  ['book_now', 'BOOK_NOW'],
  ['call_now', 'CALL_NOW'],
  ['shop_now', 'SHOP_NOW'],
  ['sign_up', 'SIGN_UP'],
]);

/** The only link and the only of our buttons that Meta allows with a lead form. */
const FORM_LINK = 'https://fb.me/';
const FORM_BUTTONS = ['SIGN_UP', 'GET_QUOTE', 'LEARN_MORE'];

const OPT_OUT = { enroll_status: 'OPT_OUT' };

/**
 * The changes Meta can make to a creative by itself, all switched off: a name that is missing here
 * can change what people see. Read on 2026-12-22; the table "Switches for Meta's own changes to a creative" of
 * docs/research/advertising-wire-meta.md also says which names are left out, and why.
 */
const SWITCHES = [
  // On a guide with its switch, most of them on
  // https://developers.facebook.com/documentation/ads-commerce/marketing-api/creative/advantage-creative/get-started
  ...['adapt_to_placement', 'add_text_overlay', 'creative_stickers', 'description_automation'],
  ...['enhance_cta', 'image_animation', 'image_background_gen', 'image_brightness_and_contrast'],
  ...['image_templates', 'image_text_translation', 'image_touchups', 'image_uncrop'],
  ...['inline_comment', 'media_type_automation', 'pac_relaxation', 'product_extensions'],
  ...['reveal_details_over_time', 'site_extensions', 'text_generation', 'text_optimizations'],
  ...['text_translation', 'translate_voiceover', 'video_auto_crop', 'video_filtering'],
  'video_uncrop',
  // Only a name in the reference of v27.0
  // https://developers.facebook.com/docs/marketing-api/reference/ad-creative-features-spec
  ...['ads_with_benefits', 'biz_ai', 'customize_product_recommendation', 'generate_cta'],
  ...['hide_price', 'local_store_extension', 'media_order', 'multi_photo_to_video'],
  ...['music_generation', 'profile_card', 'profile_extension', 'replace_media_text'],
  ...['show_destination_blurbs', 'show_summary', 'text_extraction_for_headline'],
  ...['text_extraction_for_tap_target', 'text_overlay_translation', 'video_highlights'],
  'video_to_image',
];

const NO_CHANGES = {
  // Left out, people can be sent to the shop, and other advertisers' ads can stand beside ours.
  destination_spec: { destination_type: 'WEBSITE_AND_SHOP_OPT_OUT' },
  contextual_multi_ads: OPT_OUT,
  degrees_of_freedom_spec: {
    creative_features_spec: Object.fromEntries(SWITCHES.map((name) => [name, OPT_OUT])),
  },
};

/** The one entry of a list, or null of an empty one. More would have to be dropped. */
function single<T>(list: readonly T[], what: string): T | null {
  if (list.length > 1) throw new TypeError(`an ad here has one ${what} at most`);
  return list[0] ?? null;
}

/** An empty text would let Meta take one from the website. */
function filled(text: string | null, what: string): string {
  if (typeof text !== 'string' || text.trim() === '') throw new TypeError(`an ad needs a ${what}`);
  return text;
}

/** Where the ad leads, and its button. In a call ad and with a form Meta fixes one of them. */
function targetOf({ callToAction, finalUrl, leadFormId, phone }: CreateAdInput) {
  const button = BUTTONS.get(callToAction);
  if (!button) throw new TypeError(`Meta has no button ${callToAction}`);
  if (leadFormId !== null) {
    if (phone !== null) throw new TypeError('an ad leads to a form or to a phone, not to both');
    return {
      link: FORM_LINK,
      type: FORM_BUTTONS.includes(button) ? button : 'LEARN_MORE',
      form: { lead_gen_form_id: digits(leadFormId) },
    };
  }
  const link = webLink(finalUrl);
  // Meta's limit for a creative; its page names none for the link a video is fetched from.
  if (link.length > 1_000) throw new TypeError('a link in an ad has at most 1,000 characters');
  if (phone === null) {
    if (button === 'CALL_NOW') throw new TypeError('a button to call needs a phone');
    return { link, type: button, value: { link } };
  }
  if (!/^\+[1-9]\d{1,14}$/.test(phone)) throw new TypeError('a phone must be E.164');
  return { link, type: 'CALL_NOW', value: { link: `tel:${phone}` } };
}

function storyOf(input: CreateAdInput): object {
  const headline = filled(single(input.headlines, 'headline'), 'headline');
  const message = filled(single(input.primaryTexts, 'primary text'), 'primary text');
  const text = single(input.descriptions, 'description');
  // One space keeps the place blank; left out, Meta may take a text from the website.
  const description = text === null ? ' ' : filled(text, 'description that is not blank');
  const image = single(input.images, 'image');
  const video = single(input.videos, 'video');
  if (!image) throw new TypeError('an ad needs an image; for a video it is the still');
  const image_hash = imageHash(image.platformId);
  const { link, type, form, value } = targetOf(input);
  if (!video) {
    const call_to_action = { type, value: form ?? value };
    return {
      link_data: { link, message, name: headline, description, image_hash, call_to_action },
    };
  }
  // No page of Meta shows such an ad, and `video_data` has no place for the web address.
  if (input.phone !== null) {
    throw new TypeError('an ad with a phone takes an image: with a video its web address is lost');
  }
  return {
    video_data: {
      video_id: digits(video.platformId),
      image_hash,
      title: headline,
      message,
      link_description: description,
      // A video has no link of its own, so with a form the button holds both.
      call_to_action: { type, value: form ? { link, ...form } : value },
    },
  };
}

/**
 * The request of an ad with its creative, for `createAd` and for `createAdOnInstagram`. `beside`
 * stands in the story directly beside the Page.
 */
export function adRequest(
  ctx: WireContext,
  input: CreateAdInput,
  beside: { instagram_user_id?: string },
): WireRequest {
  checkName(input.name, input.marker);
  checkKind(input.campaignKind);
  const status = STATUS.get(input.status);
  if (!status) throw new TypeError(`an ad cannot start as ${input.status}`);
  for (const name of ['paths', 'longHeadlines', 'logos', 'productIds'] as const) {
    if (input[name].length > 0) throw new TypeError(`an ad at Meta has no ${name}`);
  }
  if (ctx.identityId === null) throw new TypeError('an ad needs the Page');
  // `businessName` is not sent: Meta shows the name of the Page.
  return postRequest(
    `${actPath(ctx.accountId)}/ads`,
    {},
    {
      name: input.name,
      adset_id: digits(input.adGroupId),
      status,
      creative: {
        object_story_spec: { page_id: digits(ctx.identityId), ...beside, ...storyOf(input) },
        ...NO_CHANGES,
      },
    },
    { repeatKey: input.requestId },
  );
}

export const createAd: WireOperations['createAd'] = {
  effect: 'change',
  build: (ctx, input) => adRequest(ctx, input, {}),
  parse: parseCreated,
};
