// Our ids (Q41.605) and every check of a text before it goes into an address, a resource name or a
// query (Q41.604). Ids are opaque to callers; only this file makes and reads them. `\d` matches
// ASCII digits only, and `$` without the `m` flag is the very end of the text.
import type { WireCampaignKind, WireContext } from './wire.ts';

/** A number of Google: at most 19 digits, no sign, no leading zero. */
const NUMBER = /^[1-9]\d{0,18}$/;
const CAMPAIGN = /^([1-9]\d{0,18})~(0|[1-9]\d{0,18})~([SPDO])$/;
const GROUP = /^(g?)([1-9]\d{0,18})$/;
const AD = /^([1-9]\d{0,18})~([1-9]\d{0,18})$/;
const ASSET_GROUP_AD = /^g([1-9]\d{0,18})~ad$/;
/** A number, a negative temporary number, or `<number>~<number>`. */
const RESOURCE_ID = /^(?:-?[1-9]\d{0,18}|[1-9]\d{0,18}~[1-9]\d{0,18})$/;
const COLLECTION = /^[a-z][A-Za-z]*$/;
const MARKER = /^[a-z2-7]{12}$/;

export type CampaignLetter = 'S' | 'P' | 'D' | 'O';

/** The text in the form, as the parts of the match; anything that is not a text never matches. */
function partsOf(value: unknown, form: RegExp, what: string): RegExpExecArray {
  const match = typeof value === 'string' ? form.exec(value) : null;
  if (match === null) throw new TypeError(`${what} does not have the expected form`);
  return match;
}

export function digits(value: unknown, what: string): string {
  return partsOf(value, NUMBER, what)[0];
}

/** `channelType` is Google's `advertising_channel_type`; a kind we never make is `O`. */
export function letterOf(channelType: string): CampaignLetter {
  switch (channelType) {
    case 'SEARCH':
      return 'S';
    case 'PERFORMANCE_MAX':
      return 'P';
    case 'DEMAND_GEN':
      return 'D';
    default:
      return 'O';
  }
}

export function letterOfKind(kind: WireCampaignKind): CampaignLetter | null {
  switch (kind) {
    case 'search':
      return 'S';
    case 'performance_max':
      return 'P';
    case 'demand_gen':
      return 'D';
    default:
      return null;
  }
}

/** `budget` is `0` when Google named none. */
export function campaignId(parts: {
  campaign: string;
  budget: string;
  letter: CampaignLetter;
}): string {
  const campaign = digits(parts.campaign, 'campaign');
  const budget = parts.budget === '0' ? '0' : digits(parts.budget, 'budget');
  const id = `${campaign}~${budget}~${parts.letter}`;
  partsOf(id, CAMPAIGN, 'letter');
  return id;
}

export function readCampaignId(id: string): {
  campaign: string;
  budget: string;
  letter: CampaignLetter;
} {
  const [, campaign, budget, letter] = partsOf(id, CAMPAIGN, 'campaign id');
  return {
    campaign: campaign as string,
    budget: budget as string,
    letter: letter as CampaignLetter,
  };
}

export function adGroupId(n: string): string {
  return digits(n, 'ad group');
}

export function assetGroupId(n: string): string {
  return `g${digits(n, 'asset group')}`;
}

export function readGroupId(id: string): { kind: 'ad_group' | 'asset_group'; id: string } {
  const [, prefix, n] = partsOf(id, GROUP, 'group id');
  return { kind: prefix === 'g' ? 'asset_group' : 'ad_group', id: n as string };
}

export function adId(adGroup: string, ad: string): string {
  return `${digits(adGroup, 'ad group')}~${digits(ad, 'ad')}`;
}

export function assetGroupAdId(n: string): string {
  return `g${digits(n, 'asset group')}~ad`;
}

export function readAdId(
  id: string,
): { kind: 'ad'; adGroup: string; ad: string } | { kind: 'asset_group'; id: string } {
  const assetGroup = typeof id === 'string' ? ASSET_GROUP_AD.exec(id) : null;
  if (assetGroup !== null) return { kind: 'asset_group', id: assetGroup[1] as string };
  const [, adGroup, ad] = partsOf(id, AD, 'ad id');
  return { kind: 'ad', adGroup: adGroup as string, ad: ad as string };
}

export function keywordId(adGroup: string, criterion: string): string {
  return `${digits(adGroup, 'ad group')}~${digits(criterion, 'criterion')}`;
}

export function readKeywordId(id: string): { adGroup: string; criterion: string } {
  const [, adGroup, criterion] = partsOf(id, AD, 'keyword id');
  return { adGroup: adGroup as string, criterion: criterion as string };
}

/** A resource name of the account: `customers/<accountId>/<collection>/<id>`. */
export function resource(
  ctx: Pick<WireContext, 'accountId'>,
  collection: string,
  id: string,
): string {
  const account = digits(ctx.accountId, 'accountId');
  const [name] = partsOf(collection, COLLECTION, 'collection');
  const [last] = partsOf(id, RESOURCE_ID, 'id');
  return `customers/${account}/${name}/${last}`;
}

/** What stands after the last `/`. The caller checks it as an id before it uses it. */
export function lastId(resourceName: string): string {
  if (typeof resourceName !== 'string') throw new TypeError('resourceName is not a text');
  return resourceName.slice(resourceName.lastIndexOf('/') + 1);
}

/** The number in `customers/<number>`, the name of an account itself; null for anything else. */
export function accountIn(resourceName: unknown): string | null {
  if (typeof resourceName !== 'string') return null;
  return /^customers\/([1-9]\d{0,18})$/.exec(resourceName)?.[1] ?? null;
}

/**
 * A text that begins with `customers/<number>`. Wider than Google's own form (letters of any case,
 * digits of any script, more or encoded slashes, space before, characters nobody sees), so that no
 * spelling slips through. What follows the first digit or `%` does not matter: the transport takes
 * `customers/5 stars` for a name too, and would keep the whole request back.
 */
const RESOURCE = /^[\s/]*customers(?:\/|%2F)(?:[\s/+-]|%2F)*([\p{Nd}%][^/]*?)(?:\/|%2F|$)/iu;

/** What stands in such a text in the place of the account; null for any other text. */
export const accountNamed = (text: string): string | null =>
  RESOURCE.exec(text.replace(/\p{Cf}/gu, ''))?.[1] ?? null;

/**
 * Whether a text holds the beginning of a placeholder. The server puts credentials in place of
 * these at its gate, never in a body, and refuses the whole request for one there.
 */
export const holdsPlaceholder = (text: string): boolean => text.includes('{{secret:');

export function checkMarker(marker: string): string {
  return partsOf(marker, MARKER, 'marker')[0];
}

/** A name of an object we make ends with ` [<marker>]`, and a name of its own stands before it. */
export function checkNamed(name: string, marker: string): string {
  const suffix = ` [${checkMarker(marker)}]`;
  if (
    typeof name !== 'string' ||
    !name.endsWith(suffix) ||
    name.slice(0, -suffix.length).trim() === ''
  ) {
    throw new TypeError('name does not end with its marker after a name');
  }
  return name;
}
