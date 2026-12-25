// A new asset group (Q41.614): in a Performance Max campaign it is ad group and ad in one. Google
// takes it only together with all its texts and images, so everything goes in one request, all or
// nothing. A lead form and a phone number are linked to the campaign by `linkCampaignAssets`.
import { assetGroupAdId, assetGroupId, checkNamed, resource } from '../ids.ts';
import { operation } from '../operation.ts';
import { type JsonObject, listAt, objectAt } from '../read.ts';
import { type Refusal, refusal } from '../refuse.ts';
import { mutate } from '../request.ts';
import type {
  CreateAdGroupInput,
  CreateAdInput,
  WireContext,
  WireMedia,
  WireOperation,
} from '../wire.ts';
import { checkMedia, isBetween, notComplete, pathFields } from './ad.ts';
import { campaignOfKind, newStatus } from './ad-group.ts';
import { splitAddress } from './address.ts';
import { targetsRefusal } from './criteria.ts';
import { failureIn, madeIn } from './links.ts';

/** `ad.adGroupId` is not read: there is no ad group yet. */
export interface CreateAssetGroupInput {
  group: CreateAdGroupInput;
  ad: CreateAdInput;
}

/** Numbers for what does not exist yet: the group, and from the second one on its texts. */
const NEW_GROUP = '-1';
const FIRST_TEXT = 2;

/** What an image is linked as. Google's list for asset groups has no 9:16 and no 16:9 (C11). */
const IMAGE_FIELDS: Readonly<Record<WireMedia['ratio'], string | null>> = {
  '1.91:1': 'MARKETING_IMAGE',
  '1:1': 'SQUARE_MARKETING_IMAGE',
  '4:5': 'PORTRAIT_MARKETING_IMAGE',
  '9:16': null,
  '16:9': null,
};
/** The most images of one ratio. */
const MOST_IMAGES = 20;
/** One description must have no more characters than this. */
const SHORT_DESCRIPTION = 60;

// ---------- checks and refusals ----------

function check(_ctx: WireContext, { group, ad }: CreateAssetGroupInput): void {
  for (const { name, marker, campaignId, campaignKind, status } of [group, ad]) {
    checkNamed(name, marker);
    if (campaignKind !== 'performance_max') throw new TypeError('campaignKind is another kind');
    campaignOfKind(campaignId, campaignKind);
    newStatus(status);
  }
  if (group.campaignId !== ad.campaignId) {
    throw new TypeError('group and ad are not of the same campaign');
  }
  if (group.dailyMinor !== null) {
    throw new TypeError('dailyMinor is set, but the budget is on the campaign');
  }
  splitAddress(ad.finalUrl, ad.marker);
  checkMedia([...ad.images, ...ad.logos]);
}

/** Google takes one link of a thing in one role, so what stands twice is sent and counted once. */
function distinct(values: readonly string[]): string[] {
  // The error of the language would quote a number.
  if (!Array.isArray(values)) throw new TypeError('a list of texts is not a list');
  return [...new Set(values)];
}

const idsOf = (media: readonly WireMedia[]): string[] =>
  distinct(media.map(({ platformId }) => platformId));

const hasBetween = (values: readonly string[], least: number, most: number): boolean =>
  isBetween(distinct(values), least, most);

/** The first member that is not complete by Google's page "Asset requirements", or null. */
function incomplete(ad: CreateAdInput): string | null {
  const { headlines, longHeadlines, descriptions, businessName, logos, images, paths } = ad;
  if (!hasBetween(headlines, 3, 15)) return 'ad.headlines';
  if (!hasBetween(longHeadlines, 1, 5)) return 'ad.longHeadlines';
  // Characters, not the units of a JavaScript text: an emoji is one.
  const hasShort = descriptions.some((text) => [...text].length <= SHORT_DESCRIPTION);
  if (!hasBetween(descriptions, 2, 5) || !hasShort) return 'ad.descriptions';
  if (businessName.trim() === '') return 'ad.businessName';
  if (!hasBetween(idsOf(logos), 1, 5) || logos.some(({ ratio }) => ratio !== '1:1')) {
    return 'ad.logos';
  }
  const imagesOf = (ratio: WireMedia['ratio']): string[] =>
    idsOf(images.filter((image) => image.ratio === ratio));
  const fits =
    images.every(({ ratio }) => IMAGE_FIELDS[ratio] !== null) &&
    hasBetween(imagesOf('1.91:1'), 1, MOST_IMAGES) &&
    hasBetween(imagesOf('1:1'), 1, MOST_IMAGES) &&
    hasBetween(imagesOf('4:5'), 0, MOST_IMAGES);
  if (!fits) return 'ad.images';
  return paths.length <= 2 ? null : 'ad.paths';
}

function refuse(_ctx: WireContext, { group, ad }: CreateAssetGroupInput): Refusal | null {
  // As in `createAdGroup`: no campaign of ours has them, so they would be dropped without a word.
  const targets = targetsRefusal(group.targeting);
  if (targets !== null) return { ...targets, field: 'group.targeting.targets' };
  if (ad.leadFormId !== null || ad.phone !== null) {
    return refusal(
      'link_separately',
      ad.leadFormId !== null ? 'ad.leadFormId' : 'ad.phone',
      'In Performance Max a lead form or phone number is linked to the campaign by a request of its own.',
    );
  }
  return notComplete(incomplete(ad));
}

// ---------- the asset group ----------

/**
 * Texts, then the group, then its links in one unbroken run: Google wants a thing before what names
 * it, and counts the parts after each run of links.
 */
function operationsOf(ctx: WireContext, { group, ad }: CreateAssetGroupInput): JsonObject[] {
  const assetGroup = resource(ctx, 'assetGroups', NEW_GROUP);
  const { campaign } = campaignOfKind(group.campaignId, group.campaignKind);
  const { finalUrl, suffix } = splitAddress(ad.finalUrl, ad.marker);
  const isActive = newStatus(group.status) === 'ENABLED' && newStatus(ad.status) === 'ENABLED';

  const texts: [fieldType: string, texts: readonly string[]][] = [
    ['HEADLINE', ad.headlines],
    ['LONG_HEADLINE', ad.longHeadlines],
    ['DESCRIPTION', ad.descriptions],
    ['BUSINESS_NAME', [ad.businessName]],
  ];
  // A text with two roles is one asset with two links.
  const assets = new Map(
    distinct(texts.flatMap(([, list]) => list)).map((text, i) => [
      text,
      resource(ctx, 'assets', `-${FIRST_TEXT + i}`),
    ]),
  );
  const media = (list: readonly WireMedia[], fieldOf: (one: WireMedia) => string | null) =>
    list.map((one) => {
      const fieldType = fieldOf(one);
      // Every refusal was answered before: an image is never left out without a word.
      if (fieldType === null) throw new TypeError('a refused image cannot be sent');
      return { asset: resource(ctx, 'assets', one.platformId), fieldType };
    });
  const links = [
    ...texts.flatMap(([fieldType, list]) =>
      list.map((text) => ({ asset: assets.get(text) as string, fieldType })),
    ),
    ...media(ad.images, ({ ratio }) => IMAGE_FIELDS[ratio]),
    ...media(ad.logos, () => 'LOGO'),
  ];
  const once = new Map(links.map((link) => [`${link.asset} ${link.fieldType}`, link]));

  return [
    ...[...assets].map(([text, resourceName]) => ({
      assetOperation: { create: { resourceName, textAsset: { text } } },
    })),
    {
      assetGroupOperation: {
        create: {
          resourceName: assetGroup,
          campaign: resource(ctx, 'campaigns', campaign),
          name: group.name,
          finalUrls: [finalUrl],
          finalUrlSuffix: suffix,
          status: isActive ? 'ENABLED' : 'PAUSED',
          ...pathFields(ad.paths),
        },
      },
    },
    ...[...once.values()].map((link) => ({
      assetGroupAssetOperation: { create: { assetGroup, ...link } },
    })),
  ];
}

export const createAssetGroup: WireOperation<
  CreateAssetGroupInput,
  { adGroupId: string; adId: string }
> = operation({
  effect: 'change',
  check,
  refuse,
  // Never with `partialFailure`: the group is made whole or not at all.
  build: (ctx, input) => mutate(ctx, operationsOf(ctx, input)),
  read(ctx, input, json) {
    const operations = operationsOf(ctx, input);
    const error = failureIn(ctx, operations, json);
    if (error !== null) return { ok: false, error };
    // One answer for each operation, in the same order.
    const at = operations.findIndex((one) => 'assetGroupOperation' in one);
    const answer = listAt(json, 'mutateOperationResponses')[at] as JsonObject;
    const id = madeIn(ctx, objectAt(answer, 'assetGroupResult'), 'assetGroups');
    return { ok: true, value: { adGroupId: assetGroupId(id), adId: assetGroupAdId(id) } };
  },
});
