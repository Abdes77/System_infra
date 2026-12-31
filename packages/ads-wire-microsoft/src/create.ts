// A paused search campaign, its ad groups and its ads. What Microsoft does not take in the same
// request is named in CREATE_NOTES, so that nobody believes it was set.
import { faultOf, holdsNothing, partialErrors, unreadable } from './errors.ts';
import { toVendorLanguages } from './languages.ts';
import { toVendor, withCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import { checkMarker } from './objects.ts';
import {
  campaignRequest,
  dayObject,
  idFrom,
  idText,
  isObject,
  readJson,
  refuse,
} from './request.ts';
import { toVendorZone } from './time-zones.ts';
import type {
  WireAnswer,
  WireBid,
  WireCampaignKind,
  WireContext,
  WireOperations,
  WireResponse,
} from './wire.ts';

const CAMPAIGN_NAME_LENGTH = 128;
const AD_GROUP_NAME_LENGTH = 256;
const ADDRESS_LENGTH = 2048;
/** From this day on Microsoft reads "no end". */
export const NO_END = '2050-01-02';

// ---------- what is refused ----------

function checkKind(kind: WireCampaignKind, field: string): void {
  if (kind !== 'search') refuse('not_supported', field, 'Only search campaigns are made here.');
}

/** Without its marker the object could never be found again. */
function checkMarked(text: string, marker: string, field: string): void {
  checkMarker(marker);
  if (!text.includes(marker)) refuse('marker_missing', field, 'The marker is missing here.');
}

function checkLength(text: string, max: number, field: string): void {
  if (text.length > max) refuse('too_long', field, `Microsoft takes at most ${max} characters.`);
}

function checkCount(list: readonly string[], min: number, max: number, field: string): void {
  if (list.length < min) refuse('too_few', field, `Microsoft needs at least ${min}.`);
  if (list.length > max) refuse('too_many', field, `Microsoft takes at most ${max}.`);
}

/** Between braces Microsoft puts a text of its own. */
function checkBraces(texts: readonly string[], field: string): void {
  if (texts.some((text) => /[{}]/.test(text))) {
    refuse('placeholder', field, 'Braces are placeholders of Microsoft.');
  }
}

/** An amount above 0. */
export function amount(ctx: WireContext, minor: number | null, field: string): number {
  if (minor === null) return refuse('missing_field', field, 'The amount is missing.');
  const value = toVendor(minor, ctx.currencyDigits, field);
  return value > 0 ? value : refuse('bad_amount', field, 'The amount must be above 0.');
}

// ---------- requests ----------

/** The pages also have long names (`MaxClicksBiddingScheme`); Microsoft's own client sends these. */
export type BiddingScheme = { Type: 'MaxClicks' } | { Type: 'MaxConversions'; TargetCpa?: number };

/** `BiddingScheme` of a campaign. `maxClickMinor` has no place in it. */
export function biddingScheme(bid: WireBid, ctx: WireContext): BiddingScheme {
  switch (bid.strategy) {
    case 'max_clicks':
      return { Type: 'MaxClicks' };
    case 'max_conversions':
      return { Type: 'MaxConversions' };
    case 'target_cost':
      return {
        Type: 'MaxConversions',
        TargetCpa: amount(ctx, bid.targetMinor, 'bid.targetMinor'),
      };
    default:
      return refuse('not_supported', 'bid.strategy', 'This bid strategy is not known.');
  }
}

/** `Active` only for the exact word: a mistake must not spend money. */
const statusWord = (status: string) => (status === 'active' ? 'Active' : 'Paused');

const textAssets = (texts: readonly string[]) =>
  texts.map((text) => ({ Asset: { Type: 'TextAsset', Text: text } }));

// ---------- answers ----------

/**
 * The id of the one object that was sent. Only a single id without an error says that it was made.
 * An error beside anything in the list leaves the outcome open: the object may exist.
 */
export function createdId(response: WireResponse, member: string): WireAnswer<{ id: string }> {
  const parsed = readJson(response);
  const body = isObject(parsed) ? parsed : {};
  const ids = body[member];
  const error = faultOf(response) ?? partialErrors(body.PartialErrors, 1, response)[0] ?? null;
  if (error !== null) {
    return { ok: false, error: holdsNothing(ids) ? error : { ...error, outcome: 'unknown' } };
  }
  // Two ids for one object: something was made that nobody asked for.
  const id = Array.isArray(ids) && ids.length === 1 ? idFrom(ids[0]) : null;
  return id === null ? { ok: false, error: unreadable(member) } : { ok: true, value: { id } };
}

// ---------- operations ----------

export const createCampaign: WireOperations['createCampaign'] = withCurrency({
  effect: 'change',
  build(ctx, input) {
    checkKind(input.kind, 'kind');
    checkMarked(input.name, input.marker, 'name');
    checkLength(input.name, CAMPAIGN_NAME_LENGTH, 'name');
    return campaignRequest(ctx, 'POST', 'Campaigns', {
      AccountId: idText(ctx.accountId, 'accountId'),
      Campaigns: [
        {
          Name: input.name,
          Status: 'Paused',
          CampaignType: 'Search',
          BudgetType: 'DailyBudgetStandard',
          DailyBudget: amount(ctx, input.dailyMinor, 'dailyMinor'),
          TimeZone: toVendorZone(ctx.timeZone, 'campaign'),
          Languages: toVendorLanguages(input.targeting.languages, 'targeting.languages'),
          // Each of these has a costly default when it is left out: EnhancedCpc, ads outside the
          // search pages, no word about the days, and texts that Microsoft writes itself.
          BiddingScheme: biddingScheme(input.bid, ctx),
          AudienceAdsBidAdjustment: -100,
          UseCampaignLevelDates: false,
          IsPolitical: input.categories.includes('political'),
          Settings: [{ Type: 'ResponsiveSearchAdsSetting', AutoGeneratedAssetsEnabled: false }],
        },
      ],
    });
  },
  parse: (_ctx, _input, response) => createdId(response, 'CampaignIds'),
});

export const createAdGroup: WireOperations['createAdGroup'] = {
  effect: 'change',
  build(ctx, input) {
    const { startDay, endDay } = input;
    checkKind(input.campaignKind, 'campaignKind');
    if (input.dailyMinor !== null) {
      refuse('not_supported', 'dailyMinor', 'Microsoft keeps the budget on the campaign.');
    }
    checkMarked(input.name, input.marker, 'name');
    checkLength(input.name, AD_GROUP_NAME_LENGTH, 'name');
    const StartDate = dayObject(startDay, 'startDay');
    const EndDate = dayObject(endDay, 'endDay');
    if (endDay < startDay) refuse('bad_day', 'endDay', 'The last day is before the first.');
    if (endDay >= NO_END) {
      refuse('bad_day', 'endDay', 'From 2 January 2050 on, Microsoft reads "no end".');
    }
    return campaignRequest(ctx, 'POST', 'AdGroups', {
      CampaignId: idText(input.campaignId, 'campaignId'),
      AdGroups: [
        {
          Name: input.name,
          Status: statusWord(input.status),
          StartDate,
          // Left out, the ad group would never end and would run on the pages of partners.
          EndDate,
          Network: 'OwnedAndOperatedOnly',
        },
      ],
    });
  },
  parse: (_ctx, _input, response) => createdId(response, 'AdGroupIds'),
};

/**
 * Not `URL.canParse`: that of our Node (22.24.0) says no to every host with an umlaut, for good, after
 * some 5,000 calls in one process.
 */
function isAddress(text: string): boolean {
  try {
    return new URL(text).href !== '';
  } catch {
    return false;
  }
}

export const createAd: WireOperations['createAd'] = {
  effect: 'change',
  build(ctx, input) {
    const { finalUrl, headlines, descriptions, paths } = input;
    checkKind(input.campaignKind, 'campaignKind');
    // A host begins with a letter or a digit: `https://?m=…` has none. A URL parser drops some control
    // characters without a word, so none is let through. What it cannot read is no address. It is only
    // asked: the address goes out as it was given.
    if (!/^https?:\/\/[\p{L}\p{N}][^\s\p{Cc}]*$/u.test(finalUrl) || !isAddress(finalUrl)) {
      refuse('bad_url', 'finalUrl', 'The address must be a whole http:// or https:// address.');
    }
    checkMarked(finalUrl, input.marker, 'finalUrl');
    checkLength(finalUrl, ADDRESS_LENGTH, 'finalUrl');
    checkBraces([finalUrl], 'finalUrl');
    checkCount(headlines, 3, 15, 'headlines');
    checkBraces(headlines, 'headlines');
    checkCount(descriptions, 2, 4, 'descriptions');
    checkBraces(descriptions, 'descriptions');
    checkCount(paths, 0, 2, 'paths');
    checkBraces(paths, 'paths');
    return campaignRequest(ctx, 'POST', 'Ads', {
      AdGroupId: idText(input.adGroupId, 'adGroupId'),
      Ads: [
        {
          Type: 'ResponsiveSearch',
          Status: statusWord(input.status),
          FinalUrls: [finalUrl],
          Headlines: textAssets(headlines),
          Descriptions: textAssets(descriptions),
          ...Object.fromEntries(paths.map((path, i) => [`Path${i + 1}`, path])),
        },
      ],
    });
  },
  parse: (_ctx, _input, response) => createdId(response, 'AdIds'),
};

// ---------- notes ----------

// The form "Not sent here: member, member (why); member (why). " is read by the tests.
const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';
const NO_REQUEST_ID = 'requestId (Microsoft has no field against repeats)';
const DOUBT =
  'Done only with an id and no error. With the outcome unknown the object may exist: look with ' +
  'findByMarker before it is made again.';

export const CREATE_NOTES: Record<string, WireNote> = {
  createCampaign: {
    page: `${PAGES}/addcampaigns?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Makes one search campaign, always paused, with its own daily budget. Without setTargets the ' +
      'campaign advertises worldwide, and with excluded places alone in the rest of the world. Switch it ' +
      'on only after readTargets shows a wanted place in force and the intent PeopleIn; the order is ' +
      'setTargets, readTargets, setIntent, readTargets. ' +
      'Not sent here: status (Paused goes out, whatever comes in); targeting.places, ' +
      'targeting.excludedPlaces (setTargets does it); negativeKeywords ' +
      '(addNegativeKeywords does it); startDay, endDay (createAdGroup does it and setEndDay changes the ' +
      'end: the days are on the ad groups); bid.maxClickMinor (nothing does: Microsoft refuses a cap per ' +
      'click, 611274); bid.targetMinor without target_cost (nothing does); targeting.ageMin, ' +
      'targeting.ageMax, targeting.gender, targeting.targets (nothing does: setTargets refuses them, ' +
      'because they only change bids); categories other than political (nothing does: there is no field); ' +
      `goal, localServices (nothing does: there is no field); ${NO_REQUEST_ID}. ` +
      'Refused: another kind than search, no budget or one of 0, target_cost without a target above 0, an ' +
      'amount too large to be sent without a change, a name over 128 characters or without its marker ' +
      '(12 characters, no white space), a language Microsoft does not offer for search, a ' +
      'time zone it does not name. An empty list of languages is sent as All: people of every language. ' +
      'IsPolitical is true only for political, and Microsoft then always ' +
      'refuses the campaign. Its rule for sensitive trades: financial services (credit too), insurance, ' +
      'education, employment and housing may not be targeted by personal traits, place among them; ' +
      'nothing stops a wrong campaign when it is made. TimeZone is ctx.timeZone, and the last days of the ' +
      'ad groups are counted in it. Open, for the live check: read BiddingScheme and Settings back, the ' +
      'setting with ResponsiveSearchAdsSetting added to ReturnAdditionalFields. The pages spell the Type ' +
      'of both in two ways, and an account without the feature may pass the setting over without an ' +
      `error: Microsoft's own ad texts would then be on. ${DOUBT}`,
  },
  createAdGroup: {
    page: `${PAGES}/addadgroups?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Makes one ad group with its first and last day, both included, in the time zone of the campaign, on ' +
      "Microsoft's own search pages only. Not sent here: bid (ignored: the bid strategy is on the " +
      'campaign, see createCampaign and setBid); targeting (the places and languages of the campaign ' +
      'hold, see setTargets); goal, categories (nothing does: there is no field); ' +
      `${NO_REQUEST_ID}. Refused: another campaignKind than search, a dailyMinor (the budget is on the ` +
      'campaign), a day that does not exist, an end before the start, an end on 2 January 2050 or later ' +
      '(Microsoft reads "no end"), a name over 256 characters or without its marker (12 characters, no ' +
      'white space). Every status but active is sent as Paused. Open: whether Microsoft takes an end on the day of the start; it is sent, ' +
      `and the text of code 1204 asks for a later one. ${DOUBT}`,
  },
  createAd: {
    page: `${PAGES}/addads?view=bingads-13`,
    read: '2026-12-22',
    confirmed: true,
    note:
      'Makes one responsive search ad. Not sent here: campaignId (the ad group decides, and nobody checks ' +
      'that it belongs to this campaign); name (an ad has none, its marker is in finalUrl); phone (nothing ' +
      'does here: createPhone and attachPhone put a number on the campaign); images, logos, videos (a ' +
      'search ad has no picture); businessName, longHeadlines, primaryTexts, callToAction, leadFormId, ' +
      `productIds (nothing does: there is no field); ${NO_REQUEST_ID}. ` +
      'Refused: another campaignKind than search, fewer than 3 or more than 15 headlines, fewer than 2 or ' +
      'more than 4 descriptions, more than 2 paths, a brace in one of these texts or in finalUrl ' +
      '(Microsoft would put a text of its own there), a finalUrl without its marker (12 characters, ' +
      'no white space), over 2,048 characters or no whole http:// or https:// address, one ' +
      'with white space or a control character or one that no URL parser reads too. It is sent exactly as ' +
      'given: invisible characters in it (a soft hyphen in the host, which a browser passes over) are ' +
      'not looked at. The length of a text is not checked, because ' +
      'wide characters count double: the text checker does it, and Microsoft refuses. Every status but ' +
      `active is sent as Paused. Equal ads are allowed, so a repeat makes a second one. ${DOUBT}`,
  },
};
