// A new ad (Q41.614) in an ad group of a search or Demand Gen campaign. On search the lead form and
// the phone number are linked in the same request.
import { adId, checkNamed, digits, readAdId, readGroupId, resource } from '../ids.ts';
import { operation } from '../operation.ts';
import { type JsonObject, listAt, objectAt, Unreadable } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import { mutate } from '../request.ts';
import words from '../vendor/words.json' with { type: 'json' };
import type { CreateAdInput, WireContext, WireMedia, WireOperations } from '../wire.ts';
import { campaignOfKind, kindRefusal, newStatus } from './ad-group.ts';
import { splitAddress } from './address.ts';
import {
  callAsset,
  callLinks,
  demandGenLinkRefusal,
  failureIn,
  leadFormLink,
  madeIn,
} from './links.ts';
import { optedOut } from './settings.ts';

/** The words Google takes on the button of a Demand Gen ad; no others, only their translations. */
const BUTTONS: Readonly<Record<CreateAdInput['callToAction'], string>> = {
  learn_more: 'Learn More',
  contact_us: words.contactUs,
  get_quote: 'Get Quote',
  book_now: 'Book Now',
  call_now: 'Call Now',
  shop_now: 'Shop Now',
  sign_up: 'Sign Up',
};

/** The list of a Demand Gen ad an image stands in. Google has none for 16:9 (C11). */
const IMAGE_LISTS: Readonly<Record<WireMedia['ratio'], string | null>> = {
  '1.91:1': 'marketingImages',
  '1:1': 'squareMarketingImages',
  '4:5': 'portraitMarketingImages',
  '9:16': 'tallPortraitMarketingImages',
  '16:9': null,
};

/** Pictures and videos Google would make by itself and nobody checked: each is switched off (C2). */
const NOT_MADE_BY_GOOGLE = optedOut([
  'GENERATE_DESIGN_VERSIONS_FOR_IMAGES',
  'GENERATE_VIDEOS_FROM_OTHER_ASSETS',
  'GENERATE_ANIMATED_IMAGES_FROM_OTHER_ASSETS',
]);

// ---------- checks and refusals ----------

export function checkMedia(media: readonly WireMedia[]): void {
  for (const { platformId, ratio } of media) {
    digits(platformId, 'image');
    if (!Object.hasOwn(IMAGE_LISTS, ratio)) {
      throw new TypeError('the ratio of an image is not known');
    }
  }
}

function check(_ctx: WireContext, input: CreateAdInput): void {
  checkNamed(input.name, input.marker);
  const { letter } = campaignOfKind(input.campaignId, input.campaignKind);
  const group = readGroupId(input.adGroupId);
  if (group.kind === 'asset_group' && letter !== 'P') {
    throw new TypeError('adGroupId is not an ad group');
  }
  newStatus(input.status);
  splitAddress(input.finalUrl, input.marker);
  checkMedia([...input.images, ...input.logos]);
  if (!Object.hasOwn(BUTTONS, input.callToAction)) throw new TypeError('callToAction is not known');
  if (input.leadFormId !== null) digits(input.leadFormId, 'leadFormId');
  if (input.phone !== null) callAsset(input.phone);
}

export const isBetween = (list: readonly unknown[], least: number, most: number): boolean =>
  list.length >= least && list.length <= most;

/** The first member that is not complete, or null. */
function incompleteSearch({ headlines, descriptions, paths }: CreateAdInput): string | null {
  if (!isBetween(headlines, 3, 15)) return 'headlines';
  if (!isBetween(descriptions, 2, 4)) return 'descriptions';
  return isBetween(paths, 0, 2) ? null : 'paths';
}

/** The same for Demand Gen. */
function incompleteDemandGen(input: CreateAdInput): string | null {
  const { headlines, descriptions, businessName, logos, images } = input;
  if (!isBetween(headlines, 1, 5)) return 'headlines';
  if (!isBetween(descriptions, 1, 5)) return 'descriptions';
  if (businessName.trim() === '') return 'businessName';
  if (!isBetween(logos, 1, 5) || logos.some(({ ratio }) => ratio !== '1:1')) return 'logos';
  const fits =
    isBetween(images, 1, 20) &&
    images.every(({ ratio }) => IMAGE_LISTS[ratio] !== null) &&
    // Google asks for one of these two; the upright ones only come beside them.
    images.some(({ ratio }) => ratio === '1:1' || ratio === '1.91:1');
  return fits ? null : 'images';
}

/** `field` is the first member that is not complete, or null: then nothing is refused. */
export const notComplete = (field: string | null): Refusal | null =>
  field === null
    ? null
    : refusal(
        'ad_not_complete',
        field,
        'The ad has too few or too many parts, or an image of a ratio Google has no place for.',
      );

function refuse(_ctx: WireContext, input: CreateAdInput): Refusal | null {
  const kind = kindRefusal(input.campaignKind);
  if (kind !== null) return kind;
  if (input.campaignKind !== 'demand_gen') return notComplete(incompleteSearch(input));
  return demandGenLinkRefusal(input) ?? notComplete(incompleteDemandGen(input));
}

// ---------- the ad ----------

const textsOf = (texts: readonly string[]): JsonObject[] => texts.map((text) => ({ text }));

/** The parts of the shown address, as far as there are any. */
export function pathFields([path1, path2]: readonly string[]): JsonObject {
  return {
    ...(path1 === undefined ? {} : { path1 }),
    ...(path2 === undefined ? {} : { path2 }),
  };
}

function searchAd({ headlines, descriptions, paths }: CreateAdInput): JsonObject {
  return {
    responsiveSearchAd: {
      headlines: textsOf(headlines),
      descriptions: textsOf(descriptions),
      ...pathFields(paths),
    },
  };
}

function demandGenAd(ctx: WireContext, input: CreateAdInput): JsonObject {
  const assetsOf = (media: readonly WireMedia[]): JsonObject[] =>
    media.map(({ platformId }) => ({ asset: resource(ctx, 'assets', platformId) }));
  const imageLists: JsonObject = {};
  for (const [ratio, list] of Object.entries(IMAGE_LISTS)) {
    const images = input.images.filter((image) => image.ratio === ratio);
    if (images.length === 0) continue;
    // Every refusal was answered before: an image is never left out without a word.
    if (list === null) throw new TypeError('a refused image cannot be sent');
    imageLists[list] = assetsOf(images);
  }
  return {
    // The only ad of ours with a field for its name.
    name: input.name,
    demandGenMultiAssetAd: {
      headlines: textsOf(input.headlines),
      descriptions: textsOf(input.descriptions),
      businessName: input.businessName,
      callToActionText: BUTTONS[input.callToAction],
      logoImages: assetsOf(input.logos),
      ...imageLists,
    },
  };
}

function operationsOf(ctx: WireContext, input: CreateAdInput): [JsonObject, ...JsonObject[]] {
  const { campaign, letter } = campaignOfKind(input.campaignId, input.campaignKind);
  const { finalUrl, suffix } = splitAddress(input.finalUrl, input.marker);
  const isSearch = letter === 'S';
  const create = {
    adGroup: resource(ctx, 'adGroups', input.adGroupId),
    status: newStatus(input.status),
    ad: {
      finalUrls: [finalUrl],
      finalUrlSuffix: suffix,
      ...(isSearch ? searchAd(input) : demandGenAd(ctx, input)),
    },
    ...(isSearch ? {} : { adGroupAdAssetAutomationSettings: NOT_MADE_BY_GOOGLE }),
  };
  const { leadFormId, phone, adGroupId } = input;
  return [
    { adGroupAdOperation: { create } },
    ...(leadFormId === null ? [] : [leadFormLink(ctx, campaign, leadFormId)]),
    ...(phone === null ? [] : callLinks(ctx, { kind: 'ad_group', id: adGroupId }, phone)),
  ];
}

export const createAd: WireOperations['createAd'] = operation({
  effect: 'change',
  check,
  refuse,
  build(ctx, input) {
    const operations = operationsOf(ctx, input);
    // With a link: one that is there already must not undo the ad.
    return mutate(ctx, operations, operations.length > 1 ? { partialFailure: true } : {});
  },
  read(ctx, input, json) {
    const error = failureIn(ctx, operationsOf(ctx, input), json);
    if (error !== null) return { ok: false, error };
    const [first] = listAt(json, 'mutateOperationResponses');
    const made = objectAt(first as JsonObject, 'adGroupAdResult');
    const read = readAdId(madeIn(ctx, made, 'adGroupAds'));
    if (read.kind !== 'ad' || read.adGroup !== input.adGroupId) {
      throw new Unreadable('adGroupAdResult does not name an ad of this ad group');
    }
    return { ok: true, value: { id: adId(read.adGroup, read.ad) } };
  },
});
