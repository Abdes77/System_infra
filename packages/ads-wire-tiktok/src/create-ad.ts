// Creating an ad (Q41.910) from the texts, pictures and videos given, and from nothing else: what
// TikTok would add or change by itself is switched off in every request.
import { at, idAt, listAt, readAnswer, sameAsSent, textAt } from './answer.ts';
import { errorOf, missing } from './errors.ts';
import { readIdentity } from './identities.ts';
import { checkLink, checkMediaId } from './media.ts';
import { checkMarked, checkName } from './names.ts';
import { operation } from './operation.ts';
import { checkId, refuse } from './refuse.ts';
import { type Body, post } from './request.ts';
import { differs, strangeField } from './same.ts';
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
/** Where an ad leads: the list, and what each entry holds. */
const DESTINATIONS = [
  ['landing_page_url_list', 'landing_page_url'],
  ['page_list', 'page_id'],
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
  return { landing_page_url_list: [{ landing_page_url: checkLink(finalUrl, 'finalUrl') }] };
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

/**
 * The first field in which the ad speaks for somebody else or leads elsewhere: another account,
 * ad group or name, another identity, a video that was not sent or one too few, another address or
 * form.
 */
function strangeIn(sent: Body, data: unknown, input: CreateAdInput): string | undefined {
  const strange = strangeField(data, {
    sent: { ...sent, campaign_id: input.campaignId },
    ids: ['advertiser_id', 'adgroup_id', 'campaign_id'],
    values: [],
    name: 'ad_name',
    marker: input.marker,
  });
  if (strange !== undefined) return strange;

  const [first] = sent.creative_list as Body[];
  const ownInfo = at(first, 'creative_info');
  const own = at(ownInfo, 'identity_id') === undefined ? sent.ad_configuration : ownInfo;
  const infos = (listAt(data, 'creative_list') ?? []).map((entry) => at(entry, 'creative_info'));
  for (const shown of [at(data, 'ad_configuration'), ...infos]) {
    for (const key of ['identity_id', 'identity_type', 'identity_authorized_bc_id']) {
      // Where it does not count, the field is empty or 0.
      const stated = at(shown, key) || '0';
      if (stated !== '0' && stated !== at(own, key)) return key;
    }
  }
  const videos = input.videos.map(({ platformId }) => platformId);
  const shown = infos.map((info) => at(at(info, 'video_info'), 'video_id') ?? null);
  const named = shown.filter((video) => video !== null).map(String);
  if (named.some((video) => !videos.includes(video))) return 'video_id';
  // An entry without a video's id may stand for any of ours; beyond those, one is missing.
  const absent = new Set(videos.filter((video) => !named.includes(video)));
  const isStated = at(data, 'creative_list') !== undefined;
  if (isStated && absent.size > shown.length - named.length) return 'creative_list';

  for (const [list, key] of DESTINATIONS) {
    const stated = at(data, list);
    if (stated === undefined) continue;
    const wanted = (sent[list] as Body[] | undefined) ?? [];
    const got = (stated ?? []) as unknown[];
    if (!Array.isArray(got) || got.length !== wanted.length) return list;
    if (wanted.some((entry, i) => String(at(got[i], key)) !== entry[key])) return list;
  }
  return undefined;
}

export const createAd = operation<CreateAdInput, { id: string }>({
  effect: 'change',
  build: (ctx, input) => post('/smart_plus/ad/create/', bodyOf(ctx, input)),
  parse(ctx, input, response) {
    const answer = readAnswer(response);
    if (!answer.ok) return answer;
    // `ad_material_id` and `smart_plus_creative_id` are ids of creatives, not of the ad.
    const id = idAt(answer.data, 'smart_plus_ad_id');
    if (id === undefined) return { ok: false, error: missing('smart_plus_ad_id') };
    const sent = bodyOf(ctx, input);
    if (!sameAsSent(sent, answer.data, ['operation_status']) || hasOwnChanges(sent, answer.data)) {
      const message = `TikTok made ad ${id} with another status than asked, or with changes of its own`;
      return { ok: false, error: errorOf('answer_differs', message) };
    }
    const strange = strangeIn(sent, answer.data, input);
    if (strange !== undefined) return differs(`ad ${id}`, strange);
    return { ok: true, value: { id } };
  },
});
