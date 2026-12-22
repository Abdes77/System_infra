// Reads one row of an answer as an object in the common form (Q41.611). What is not known is read so
// that the spending guard still counts it; what is missing or has another form is an error.
import { joinAddress } from '../create/address.ts';
import {
  adGroupId,
  adId,
  assetGroupAdId,
  assetGroupId,
  campaignId,
  keywordId,
  lastId,
  letterOf,
} from '../ids.ts';
import { toMinor } from '../money.ts';
import {
  digitsAt,
  flagAt,
  type JsonObject,
  listAt,
  member,
  numberOr0,
  objectAt,
  optObject,
  optText,
  textAt,
  Unreadable,
} from '../read.ts';
import { checkDay } from '../time.ts';
import type { WireContext, WireObject, WireObjectKind, WireReview, WireStatus } from '../wire.ts';
import type { Stage } from './sources.ts';

export interface Found {
  /** Google's number, by which the pages are ordered. */
  number: string;
  item: WireObject;
  /** The suffix as Google has it: it holds an ad's marker, also when there is no address. */
  suffix: string | null;
}

/** Only `PAUSED` is paused: a status we do not know may be spending money. */
function statusOf(own: JsonObject, ...parents: JsonObject[]): WireStatus {
  const status = optText(own, 'status');
  if ([status, ...parents.map((parent) => optText(parent, 'status'))].includes('REMOVED')) {
    return 'removed';
  }
  return status === 'PAUSED' ? 'paused' : 'active';
}

function textsAt(o: JsonObject, key: string): string[] {
  return listAt(o, key).map((text) => {
    if (typeof text !== 'string') throw new Unreadable(`${key} holds more than texts`);
    return text;
  });
}

function addressOf(o: JsonObject): string | null {
  const [first] = textsAt(o, 'finalUrls');
  return first ? joinAddress(first, optText(o, 'finalUrlSuffix')) : null;
}

/** An object with what only campaigns, or only some kinds, have left empty. */
function objectOf(
  found: Pick<WireObject, 'kind' | 'id' | 'parentId' | 'name' | 'status'> & Partial<WireObject>,
): WireObject {
  return {
    review: 'unknown',
    reviewReasons: [],
    dailyMinor: null,
    lifetimeMinor: null,
    sharedBudgetId: null,
    endDay: null,
    finalUrl: null,
    ...found,
  };
}

/** The number of the campaign's budget; `0` when Google names none. */
function budgetOf(campaign: JsonObject): string {
  const name = optText(campaign, 'campaignBudget');
  return name ? digitsAt({ campaignBudget: lastId(name) }, 'campaignBudget') : '0';
}

const idOfCampaign = (campaign: JsonObject): string =>
  campaignId({
    campaign: digitsAt(campaign, 'id'),
    budget: budgetOf(campaign),
    letter: letterOf(optText(campaign, 'advertisingChannelType') ?? ''),
  });

/**
 * Null for an amount that is not there or cannot be read. Also for 0, which Google takes for no
 * budget: whoever counts must not take it for a campaign that cannot spend.
 */
function amountAt(ctx: WireContext, budget: JsonObject, key: string): number | null {
  const micros = member(budget, key);
  if (typeof micros !== 'string' && typeof micros !== 'number') return null;
  try {
    return toMinor(micros, ctx.currencyDigits) || null;
  } catch {
    return null;
  }
}

/** The day of `2027-01-31 23:59:59`, in the account's zone; null for a campaign without an end. */
function endDayOf(campaign: JsonObject): string | null {
  const end = optText(campaign, 'endDateTime');
  if (!end) return null;
  try {
    return checkDay(end.split(' ', 1)[0] as string, 'endDateTime');
  } catch {
    throw new Unreadable('endDateTime does not start with a day');
  }
}

function campaignFrom(ctx: WireContext, row: JsonObject): Found {
  const campaign = objectAt(row, 'campaign');
  const budget = optObject(row, 'campaignBudget') ?? {};
  const budgetNumber = budgetOf(campaign);
  const shared = flagAt(budget, 'explicitlyShared') || numberOr0(budget, 'referenceCount') > 1;
  const item = objectOf({
    kind: 'campaign',
    id: idOfCampaign(campaign),
    parentId: null,
    name: textAt(campaign, 'name'),
    status: statusOf(campaign),
    dailyMinor:
      optText(budget, 'period') === 'DAILY' ? amountAt(ctx, budget, 'amountMicros') : null,
    lifetimeMinor: amountAt(ctx, budget, 'totalAmountMicros'),
    sharedBudgetId: shared && budgetNumber !== '0' ? budgetNumber : null,
    endDay: endDayOf(campaign),
  });
  return { number: digitsAt(campaign, 'id'), item, suffix: null };
}

function adGroupFrom(row: JsonObject): Found {
  const campaign = objectAt(row, 'campaign');
  const adGroup = objectAt(row, 'adGroup');
  const number = digitsAt(adGroup, 'id');
  const item = objectOf({
    kind: 'ad_group',
    id: adGroupId(number),
    parentId: idOfCampaign(campaign),
    name: textAt(adGroup, 'name'),
    status: statusOf(adGroup, campaign),
  });
  return { number, item, suffix: null };
}

function assetGroupReview(assetGroup: JsonObject, reasons: readonly string[]): WireReview {
  if (reasons.includes('ASSET_GROUP_DISAPPROVED')) return 'rejected';
  if (reasons.includes('ASSET_GROUP_LIMITED')) return 'limited';
  if (reasons.includes('ASSET_GROUP_UNDER_REVIEW')) return 'pending';
  return optText(assetGroup, 'primaryStatus') === 'ELIGIBLE' ? 'approved' : 'unknown';
}

/** An asset group is an ad group and at the same time the one ad in it. */
function assetGroupFrom(row: JsonObject, kind: WireObjectKind): Found {
  const campaign = objectAt(row, 'campaign');
  const assetGroup = objectAt(row, 'assetGroup');
  const number = digitsAt(assetGroup, 'id');
  const reviewReasons = textsAt(assetGroup, 'primaryStatusReasons');
  const ids =
    kind === 'ad'
      ? { kind, id: assetGroupAdId(number), parentId: assetGroupId(number) }
      : { kind, id: assetGroupId(number), parentId: idOfCampaign(campaign) };
  const item = objectOf({
    ...ids,
    name: textAt(assetGroup, 'name'),
    status: statusOf(assetGroup, campaign),
    review: assetGroupReview(assetGroup, reviewReasons),
    reviewReasons,
    finalUrl: addressOf(assetGroup),
  });
  return { number, item, suffix: optText(assetGroup, 'finalUrlSuffix') };
}

/** The approval decides; a running review counts only while there is no known approval. */
function adReview(policy: JsonObject): WireReview {
  switch (optText(policy, 'approvalStatus')) {
    case 'DISAPPROVED':
      return 'rejected';
    case 'APPROVED_LIMITED':
    case 'AREA_OF_INTEREST_ONLY':
      return 'limited';
    case 'APPROVED':
      return 'approved';
    default:
      return optText(policy, 'reviewStatus') === 'REVIEW_IN_PROGRESS' ? 'pending' : 'unknown';
  }
}

function adFrom(row: JsonObject): Found {
  const adGroup = objectAt(row, 'adGroup');
  const adGroupAd = objectAt(row, 'adGroupAd');
  const ad = objectAt(adGroupAd, 'ad');
  const policy = optObject(adGroupAd, 'policySummary') ?? {};
  const number = digitsAt(ad, 'id');
  const parentId = adGroupId(digitsAt(adGroup, 'id'));
  const item = objectOf({
    kind: 'ad',
    id: adId(parentId, number),
    parentId,
    // Only some forms of ads have a name.
    name: optText(ad, 'name') ?? '',
    status: statusOf(adGroupAd, adGroup, objectAt(row, 'campaign')),
    review: adReview(policy),
    reviewReasons: listAt(policy, 'policyTopicEntries').map((entry) =>
      textAt(entry as JsonObject, 'topic'),
    ),
    finalUrl: addressOf(ad),
  });
  return { number, item, suffix: optText(ad, 'finalUrlSuffix') };
}

function keywordReview(criterion: JsonObject): WireReview {
  switch (optText(criterion, 'approvalStatus')) {
    case 'APPROVED':
      return 'approved';
    case 'DISAPPROVED':
      return 'rejected';
    case 'PENDING_REVIEW':
    case 'UNDER_REVIEW':
      return 'pending';
    default:
      return 'unknown';
  }
}

function keywordFrom(row: JsonObject): Found {
  const adGroup = objectAt(row, 'adGroup');
  const criterion = objectAt(row, 'adGroupCriterion');
  const number = digitsAt(criterion, 'criterionId');
  const parentId = adGroupId(digitsAt(adGroup, 'id'));
  const item = objectOf({
    kind: 'keyword',
    id: keywordId(parentId, number),
    parentId,
    name: textAt(objectAt(criterion, 'keyword'), 'text'),
    status: statusOf(criterion, adGroup, objectAt(row, 'campaign')),
    review: keywordReview(criterion),
    reviewReasons: textsAt(criterion, 'disapprovalReasons'),
    finalUrl: addressOf(criterion),
  });
  return { number, item, suffix: null };
}

/** `row` is one of `results` of the query of `stage`; `kind` is what was asked for. */
export function foundIn(
  ctx: WireContext,
  stage: Stage,
  kind: WireObjectKind,
  row: JsonObject,
): Found {
  switch (stage) {
    case 'campaign':
      return campaignFrom(ctx, row);
    case 'ad_group':
      return adGroupFrom(row);
    case 'asset_group':
      return assetGroupFrom(row, kind);
    case 'ad':
      return adFrom(row);
    case 'keyword':
      return keywordFrom(row);
  }
}
