// Making a campaign, an ad set and an ad. Written from docs/research/advertising-wire-meta.md, sections
// `createCampaign`, `createAdGroup`, `createAd` and "Tables".
//
// What the request does not tell is left out of the input, never guessed. What Meta would do by itself
// because a switch is missing (another strategy, a wider audience, a changed picture) is refused.
import { cannotSay, dayHeard, jsonAnswer, unitsHeard } from './answer.ts';
import { known, type Look, type Money, type Sayer, type Understood } from './look.ts';
import {
  accountOf,
  entriesOf,
  idOf,
  isId,
  meaningOf,
  members,
  objectOf,
  type Parts,
  refuse,
  textOf,
} from './request.ts';
import { targetingHeard } from './targeting.ts';
import type { Json } from './types.ts';

type Body = Readonly<Record<string, Json>>;
interface Made {
  /** What the new object is made below, then the Page, which stands in no input. */
  objectIds: string[];
  input: Record<string, Json>;
}

const KEY = 'x-client-idempotent-key';
const words = (text: string) => text.split(' ');

/** What all three have: a name that ends with the marker, and the key against repeats. */
function namedHeard({ query, headers }: Parts, body: Body): Record<string, Json> {
  members(query.keys(), {});
  members(headers.keys(), { required: [KEY] });
  const requestId = headers.get(KEY) ?? '';
  if (!/^[\w-]{1,128}$/.test(requestId)) refuse(`${KEY} is malformed`);
  const name = textOf('name', body.name);
  const [, marker] = / \[(\w+)\]$/.exec(name) ?? [];
  if (marker === undefined) return refuse(`the name "${name}" does not end with a marker`);
  return { name, marker, requestId, status: meaningOf('status', body.status, STATUS) };
}
const STATUS = { ACTIVE: 'active', PAUSED: 'paused' };

const dailyHeard = ({ daily_budget }: Body, money: Money) =>
  daily_budget === undefined ? null : unitsHeard('daily_budget', daily_budget, money);

// The campaign

/** The amount stands on the ad sets. Where there is one, its member is left out and not said to be null. */
const BIDS: Readonly<Record<string, Json>> = {
  LOWEST_COST_WITHOUT_CAP: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
  LOWEST_COST_WITH_BID_CAP: { strategy: 'max_clicks', targetMinor: null },
  COST_CAP: { strategy: 'target_cost', maxClickMinor: null },
};
const CATEGORIES = {
  HOUSING: 'housing',
  EMPLOYMENT: 'employment',
  FINANCIAL_PRODUCTS_SERVICES: 'credit',
  ISSUES_ELECTIONS_POLITICS: 'political',
};

function categoriesHeard(value: Json | undefined): string[] {
  const list = entriesOf('special_ad_categories', value);
  if (list.length === 1 && list[0] === 'NONE') return [];
  if (new Set(list).size !== list.length) refuse('a category stands there twice');
  return list.map((one) => meaningOf('special_ad_categories', one, CATEGORIES));
}

function campaignHeard(body: Body, money: Money): Made {
  members(Object.keys(body), {
    // Without `bid_strategy` Meta takes the one with a cap.
    required: words('name status objective special_ad_categories bid_strategy buying_type'),
    optional: words('daily_budget is_adset_budget_sharing_enabled special_ad_category_country'),
  });
  if (body.buying_type !== 'AUCTION') refuse('buying_type is not AUCTION');
  const sharing = body.is_adset_budget_sharing_enabled;
  if (sharing !== 0 && sharing !== false) refuse('ad sets that share their budgets');
  const categories = categoriesHeard(body.special_ad_categories);
  const countries = body.special_ad_category_country;
  // Left out, Meta takes the country of the account; without a category it means nothing.
  if ((countries !== undefined) !== categories.length > 0) refuse('special_ad_category_country');
  return {
    objectIds: [],
    input: {
      goal: meaningOf('objective', body.objective, {
        OUTCOME_LEADS: 'leads',
        OUTCOME_TRAFFIC: 'visits',
      }),
      dailyMinor: dailyHeard(body, money),
      bid: meaningOf('bid_strategy', body.bid_strategy, BIDS),
      categories,
      ...(countries === undefined ? {} : { targeting: targetingHeard({ countries }) }),
      // Meta has neither, so a request for a campaign says that there are none.
      negativeKeywords: [],
      localServices: false,
    },
  };
}

// The ad set

const GOALS: Readonly<Record<string, { goal: string; page: boolean }>> = {
  'ON_AD LEAD_GENERATION': { goal: 'leads', page: true },
  'PHONE_CALL QUALITY_CALL': { goal: 'calls', page: true },
  'WEBSITE LINK_CLICKS': { goal: 'visits', page: false },
};

function adGroupHeard(body: Body, money: Money): Made {
  members(Object.keys(body), {
    required: words(
      'name campaign_id status billing_event destination_type optimization_goal end_time targeting',
    ),
    optional: words('promoted_object start_time bid_amount daily_budget'),
  });
  if (body.billing_event !== 'IMPRESSIONS') refuse('billing_event is not IMPRESSIONS');
  const aim = `${body.destination_type} ${body.optimization_goal}`;
  const { goal, page } = meaningOf('the goal', aim, GOALS);
  const { promoted_object: promoted, start_time: start } = body;
  if (page !== (promoted !== undefined)) refuse(`promoted_object with the goal ${aim}`);
  const pages = page
    ? [pageHeard(objectOf('promoted_object', promoted, { required: ['page_id'] }))]
    : [];
  const campaignId = idOf(textOf('campaign_id', body.campaign_id));
  const { timeZone } = money;
  return {
    objectIds: [campaignId, ...pages],
    input: {
      campaignId,
      goal,
      dailyMinor: dailyHeard(body, money),
      ...(start === undefined
        ? {}
        : { startDay: dayHeard('start_time', start, 'first', timeZone) }),
      endDay: dayHeard('end_time', body.end_time, 'last', timeZone),
      // The amount alone: its strategy stands on the campaign.
      bid: {
        maxClickMinor:
          body.bid_amount === undefined ? null : unitsHeard('bid_amount', body.bid_amount, money),
      },
      targeting: targetingHeard({ targeting: body.targeting }),
    },
  };
}
const pageHeard = ({ page_id }: Body) => idOf(textOf('page_id', page_id));

// The ad

/** Meta's changes to a creative that the wire opts out of. The first four are on by themselves. */
const ON_BY_ITSELF = words(
  'adapt_to_placement description_automation inline_comment product_extensions',
);
const FEATURES = [
  ...ON_BY_ITSELF,
  ...words('add_text_overlay creative_stickers enhance_cta image_animation image_background_gen'),
  ...words('image_brightness_and_contrast image_templates image_text_translation image_touchups'),
  ...words('image_uncrop media_type_automation pac_relaxation reveal_details_over_time'),
  ...words('site_extensions text_generation text_optimizations text_translation'),
  ...words('translate_voiceover video_auto_crop video_filtering video_uncrop ads_with_benefits'),
  ...words('biz_ai customize_product_recommendation generate_cta hide_price media_order'),
  ...words('local_store_extension multi_photo_to_video music_generation profile_card'),
  ...words('profile_extension replace_media_text show_destination_blurbs show_summary'),
  ...words('text_extraction_for_headline text_extraction_for_tap_target'),
  ...words('text_overlay_translation video_highlights video_to_image'),
];

function checkSwitches(creative: Body): void {
  const off = (name: string, value: Json | undefined) => {
    const { enroll_status } = objectOf(name, value, { required: ['enroll_status'] });
    if (enroll_status !== 'OPT_OUT') refuse(`${name} is not switched off`);
  };
  off('contextual_multi_ads', creative.contextual_multi_ads);
  const shop = objectOf('destination_spec', creative.destination_spec, {
    required: ['destination_type'],
  });
  if (shop.destination_type !== 'WEBSITE_AND_SHOP_OPT_OUT') refuse('the shop is not switched off');
  const freedom = objectOf('degrees_of_freedom_spec', creative.degrees_of_freedom_spec, {
    required: ['creative_features_spec'],
  });
  const features = objectOf('creative_features_spec', freedom.creative_features_spec, {
    required: ON_BY_ITSELF,
    optional: FEATURES,
  });
  for (const [name, value] of Object.entries(features)) off(name, value);
}

const BUTTONS = Object.fromEntries(
  words('LEARN_MORE CONTACT_US GET_QUOTE BOOK_NOW CALL_NOW SHOP_NOW SIGN_UP').map((word) => [
    word,
    word.toLowerCase(),
  ]),
);
/** Of ours, the buttons Meta takes with a form (else 1373054). */
const WITH_FORM = ['get_quote', 'learn_more', 'sign_up'];
const FORM_LINK = 'https://fb.me/';

/** Where the button leads: to a web page, to a form of Meta's, or to a phone. */
function buttonHeard(value: Json | undefined, link: string | null) {
  const button = objectOf('call_to_action', value, { required: ['type', 'value'] });
  const callToAction = meaningOf('call_to_action', button.type, BUTTONS);
  const to = objectOf('call_to_action.value', button.value, {
    optional: ['link', 'lead_gen_form_id'],
  });
  const own = to.link === undefined ? null : textOf('call_to_action.value.link', to.link);
  if (to.lead_gen_form_id !== undefined) {
    if (!WITH_FORM.includes(callToAction)) refuse(`the button ${callToAction} with a form`);
    if ((link ?? own) !== FORM_LINK || (own ?? link) !== FORM_LINK) {
      refuse(`a form with another link than ${FORM_LINK}`);
    }
    const leadFormId = idOf(textOf('lead_gen_form_id', to.lead_gen_form_id));
    return { callToAction, finalUrl: FORM_LINK, leadFormId, phone: null };
  }
  const [, phone] = /^tel:(\+[1-9]\d{6,14})$/.exec(own ?? '') ?? [];
  if ((phone !== undefined) !== (callToAction === 'call_now')) refuse('a button to call');
  // A video has no other place for the address, so it would be lost.
  const finalUrl = phone === undefined ? own : link;
  if (finalUrl === null || !/^https?:\/\/[^\s]+$/.test(finalUrl) || finalUrl.length > 1000) {
    return refuse(`the link ${finalUrl}`);
  }
  if (phone === undefined && link !== null && link !== own) refuse('two different links');
  if (finalUrl === FORM_LINK) refuse(`${FORM_LINK} without a form`);
  return { callToAction, finalUrl, leadFormId: null, phone: phone ?? null };
}

/** One space is the way to leave a description blank; left out, Meta takes a text from the website. */
const descriptionHeard = (name: string, value: Json | undefined) =>
  value === ' ' ? [] : [textOf(name, value)];

function imageHeard(value: Json | undefined): Json[] {
  const platformId = textOf('image_hash', value);
  return /^[0-9a-f]{32}$/.test(platformId) ? [{ platformId }] : refuse(`the image ${platformId}`);
}

function adHeard(body: Body): Made {
  members(Object.keys(body), { required: words('name adset_id status creative') });
  const creative = objectOf('creative', body.creative, {
    required: words(
      'object_story_spec destination_spec contextual_multi_ads degrees_of_freedom_spec',
    ),
  });
  checkSwitches(creative);
  const story = objectOf('object_story_spec', creative.object_story_spec, {
    required: ['page_id'],
    optional: ['link_data', 'video_data'],
  });
  if ((story.link_data === undefined) === (story.video_data === undefined)) {
    refuse('an ad needs either link_data or video_data');
  }
  const adGroupId = idOf(textOf('adset_id', body.adset_id));
  const shared = {
    adGroupId,
    // An ad at Meta has none of these.
    longHeadlines: [],
    paths: [],
    logos: [],
    productIds: [],
  };
  const objectIds = [adGroupId, pageHeard(story)];
  if (story.link_data !== undefined) {
    const data = objectOf('link_data', story.link_data, {
      required: words('link message name description image_hash call_to_action'),
    });
    return {
      objectIds,
      input: {
        ...shared,
        ...buttonHeard(data.call_to_action, textOf('link', data.link)),
        headlines: [textOf('name', data.name)],
        descriptions: descriptionHeard('description', data.description),
        primaryTexts: [textOf('message', data.message)],
        images: imageHeard(data.image_hash),
        videos: [],
      },
    };
  }
  const data = objectOf('video_data', story.video_data, {
    required: words('video_id image_hash title message link_description call_to_action'),
  });
  return {
    objectIds,
    input: {
      ...shared,
      ...buttonHeard(data.call_to_action, null),
      headlines: [textOf('title', data.title)],
      descriptions: descriptionHeard('link_description', data.link_description),
      primaryTexts: [textOf('message', data.message)],
      images: imageHeard(data.image_hash),
      videos: [{ platformId: idOf(textOf('video_id', data.video_id)) }],
    },
  };
}

const EDGES: Readonly<
  Record<string, { operation: string; heard: (body: Body, money: Money) => Made }>
> = {
  campaigns: { operation: 'createCampaign', heard: campaignHeard },
  adsets: { operation: 'createAdGroup', heard: adGroupHeard },
  ads: { operation: 'createAd', heard: adHeard },
};

export function hearCreate(parts: Parts, look: Look): Understood | null {
  const [on = '', edge = '', ...more] = parts.path;
  const { method, body } = parts;
  const kind = Object.hasOwn(EDGES, edge) ? EDGES[edge] : undefined;
  if (method !== 'POST' || !kind || more.length > 0 || body === null) return null;
  const accountId = accountOf(on);
  if (accountId === null) return null;
  const { objectIds, input } = kind.heard(body, known(look.account(accountId), accountId));
  return {
    operation: kind.operation,
    accountId,
    managerId: null,
    objectIds,
    input: { ...namedHeard(parts, body), ...input },
  };
}

/** The id of what was made, as each request that makes something answers. */
export const made: Sayer = (_heard, value) => {
  const { id } = value as { id: string };
  return isId(id) ? jsonAnswer({ id }) : cannotSay(`the new id ${id}`);
};

export const createAnswers: Readonly<Record<string, Sayer>> = {
  createCampaign: made,
  createAdGroup: made,
  createAd: made,
};
