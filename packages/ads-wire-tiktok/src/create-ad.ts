// Creating an ad (Q41.910) from the texts, pictures and videos given, and from nothing else: what
// TikTok would add or change by itself is switched off in every request.
import { at, idAt, listAt, readAnswer, sameAsSent, textAt } from './answer.ts';
import { errorOf, missing } from './errors.ts';
import { readIdentity } from './identities.ts';
import { checkMediaId } from './media.ts';
import { checkMarked, checkName } from './names.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import words from './vendor/words.json' with { type: 'json' };
import type { CreateAdInput, WireContext } from './wire.ts';

const MAX_VIDEOS = 50;
const MAX_TEXTS = 5;
const CALLS_TO_ACTION: Readonly<Record<string, string>> = words.callsToAction;
/** Parts of an ad that TikTok's feed does not have. */
const WITHOUT_FIELD = [
  'headlines',
  'longHeadlines',
  'descriptions',
  'paths',
  'logos',
  'productIds',
] as const;
/** The kinds of material that `auto_add_rule` can let TikTok add to a running ad. */
const AUTO_ADD_GROUPS = [
  'own_content_auto_add_toggle',
  'creator_content_auto_add_toggle',
  'aigc_auto_add_toggle',
] as const;

/** An ad shows one identity: a linked one stands with each video, a custom one with the ad. */
function identityFields(ctx: WireContext): { ofVideo: Body; ofAd: Body } {
  if (ctx.identityId === null) refuse('identity_missing', 'identityId');
  const identity = readIdentity(ctx.identityId);
  const fields = { identity_type: identity.type, identity_id: identity.id };
  if (identity.type === 'CUSTOMIZED_USER') return { ofVideo: {}, ofAd: fields };
  const center = identity.type === 'BC_AUTH_TT' ? identity.bcId : undefined;
  return {
    ofVideo: { ...fields, identity_authorized_bc_id: center },
    // TikTok's own default, but said: OFF would also post the video on the profile. TikTok knows it
    // for linked ones only.
    ofAd: { dark_post_status: 'ON' },
  };
}

/** One entry per video, each with a cover: a picture of its ratio, else the first one. */
function creativesOf({ videos, images }: CreateAdInput, ofVideo: Body): Body[] {
  if (videos.length === 0) refuse('video_missing', 'videos');
  if (videos.length > MAX_VIDEOS) refuse('too_many', 'videos');
  return videos.map(({ platformId, ratio }) => {
    const cover = images.find((image) => image.ratio === ratio) ?? images[0];
    if (cover === undefined) return refuse('cover_missing', 'images');
    return {
      creative_info: {
        ad_format: 'SINGLE_VIDEO',
        video_info: { video_id: checkMediaId(platformId, 'videos') },
        image_info: [{ web_uri: checkMediaId(cover.platformId, 'images') }],
        ...ofVideo,
      },
    };
  });
}

function textsOf({ primaryTexts }: CreateAdInput): Body[] {
  if (primaryTexts.length > MAX_TEXTS) refuse('too_many', 'primaryTexts');
  const isText = (text: unknown) => typeof text === 'string' && text.trim() !== '';
  if (primaryTexts.length === 0 || !primaryTexts.every(isText)) {
    refuse('text_not_supported', 'primaryTexts');
  }
  return primaryTexts.map((ad_text) => ({ ad_text }));
}

/** The goal is not in the input: without a form it is an ad for a website. */
function destinationOf({ leadFormId, finalUrl }: CreateAdInput): Body {
  if (leadFormId !== null) return { page_list: [{ page_id: checkId(leadFormId, 'leadFormId') }] };
  if (typeof finalUrl !== 'string' || finalUrl.trim() === '') {
    refuse('lead_form_missing', 'leadFormId');
  }
  return { landing_page_url_list: [{ landing_page_url: finalUrl }] };
}

/** `WIRE_NOTES.createAd` names the members that are neither sent nor refused. */
function bodyOf(ctx: WireContext, input: CreateAdInput): Body {
  const { adGroupId, name, marker, status, campaignKind, callToAction, phone } = input;
  if (status !== 'active' && status !== 'paused') refuse('not_supported', 'status');
  if (campaignKind !== 'feed') refuse('not_supported', 'campaignKind');
  if (phone !== null) refuse('not_supported', 'phone');
  for (const field of WITHOUT_FIELD) {
    if (input[field].length > 0) refuse('text_not_supported', field);
  }
  if (!Object.hasOwn(CALLS_TO_ACTION, callToAction)) refuse('not_supported', 'callToAction');
  const { ofVideo, ofAd } = identityFields(ctx);
  return {
    advertiser_id: checkId(ctx.accountId, 'accountId'),
    adgroup_id: checkId(adGroupId, 'adGroupId'),
    ad_name: checkMarked(checkName(name, 'name'), marker),
    // Without it TikTok starts the ad at once.
    operation_status: status === 'active' ? 'ENABLE' : 'DISABLE',
    creative_list: creativesOf(input, ofVideo),
    ad_text_list: textsOf(input),
    call_to_action_list: [{ call_to_action: CALLS_TO_ACTION[callToAction] }],
    ...destinationOf(input),
    ad_configuration: {
      // Left out, each is on by default in an account that TikTok approved for it. `auto_add_rule`
      // cannot be sent beside the first.
      creative_auto_add_toggle: false,
      creative_auto_enhancement_strategy_list: [],
      ...ofAd,
    },
  };
}

/** Whether TikTok made the ad with something on that was switched off. */
function hasOwnChanges(sent: Body, data: unknown): boolean {
  const made = at(data, 'ad_configuration');
  const enhancements = listAt(made, 'creative_auto_enhancement_strategy_list') ?? [];
  const isPosted =
    at(sent.ad_configuration, 'dark_post_status') === 'ON' &&
    textAt(made, 'dark_post_status') === 'OFF';
  // Cannot be sent beside `creative_auto_add_toggle`, so only the answer tells when it is on.
  const rule = at(made, 'auto_add_rule');
  const isAdding = AUTO_ADD_GROUPS.some((group) => at(rule, group) === 'ENABLE_AUTO_ADD');
  return (
    at(made, 'creative_auto_add_toggle') === true || isAdding || enhancements.length > 0 || isPosted
  );
}

export const createAd = operation<CreateAdInput, { id: string }>({
  effect: 'change',
  build: (ctx, input) => post('/smart_plus/ad/create/', bodyOf(ctx, input)),
  parse(ctx, input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    // `ad_material_id` and `smart_plus_creative_id` are ids of creatives, not of the ad.
    const id = idAt(answer.data, 'smart_plus_ad_id');
    // 0 is TikTok's "none".
    if (id === undefined || /^0+$/.test(id)) {
      return { ok: false, error: missing('smart_plus_ad_id') };
    }
    const sent = bodyOf(ctx, input);
    if (!sameAsSent(sent, answer.data, ['operation_status']) || hasOwnChanges(sent, answer.data)) {
      const message = `TikTok made ad ${id} with another status than asked, or with changes of its own`;
      return { ok: false, error: errorOf('answer_differs', message) };
    }
    return { ok: true, value: { id } };
  },
});
