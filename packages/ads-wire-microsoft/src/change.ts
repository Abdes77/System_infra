// Changes to what exists: status, amount per day, last day and bid strategy. Only the changed field
// goes beside the ids, and Microsoft sends no id back. Done is what `changeResult` says, no more.
import { amount, biddingScheme, NO_END } from './create.ts';
import { changeResult } from './errors.ts';
import { withCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import { campaignRequest, dayObject, idText, refuse } from './request.ts';
import type {
  WireAnswer,
  WireObjectKind,
  WireOperations,
  WireResponse,
  WireStatus,
} from './wire.ts';

/** The most ad groups Microsoft changes in one request. */
const MOST_AD_GROUPS = 1000;

/**
 * `path` is also the name of the list in a `PUT`, `ids` of the list in a `DELETE`; `parent` is the
 * member that names what the object is in (null: the account).
 */
const KINDS = new Map<WireObjectKind, { path: string; ids: string; parent: string | null }>([
  ['campaign', { path: 'Campaigns', ids: 'CampaignIds', parent: null }],
  ['ad_group', { path: 'AdGroups', ids: 'AdGroupIds', parent: 'CampaignId' }],
  ['ad', { path: 'Ads', ids: 'AdIds', parent: 'AdGroupId' }],
  ['keyword', { path: 'Keywords', ids: 'KeywordIds', parent: 'AdGroupId' }],
]);

/** `removed` is no status at Microsoft but a `DELETE`. */
const STATUS_WORDS = new Map<WireStatus, string>([
  ['active', 'Active'],
  ['paused', 'Paused'],
]);

function parentOf(parentId: string | null): string {
  if (parentId === null) {
    return refuse('missing_field', 'parentId', 'The id of what the object is in is missing.');
  }
  return idText(parentId, 'parentId');
}

/** Budget and bid strategy exist on the campaign only. */
function campaignOnly(kind: string): void {
  if (kind !== 'campaign') {
    refuse('not_supported', 'kind', 'Microsoft keeps the budget and the bidding on the campaign.');
  }
}

/** The answer to a change of one object. */
function changed(response: WireResponse, id: string): WireAnswer<{ id: string }> {
  const result = changeResult(response, 'PartialErrors', 1);
  if (!result.ok) return result;
  const error = result.errors[0] ?? null;
  return error === null ? { ok: true, value: { id } } : { ok: false, error };
}

export const setStatus: WireOperations['setStatus'] = {
  effect: 'change',
  build(ctx, input) {
    const kind =
      KINDS.get(input.kind) ?? refuse('not_supported', 'kind', 'This kind of object is not known.');
    const owner =
      kind.parent === null
        ? { AccountId: idText(ctx.accountId, 'accountId') }
        : { [kind.parent]: parentOf(input.parentId) };
    const id = idText(input.id, 'id');
    if (input.status === 'removed') {
      return campaignRequest(ctx, 'DELETE', kind.path, { ...owner, [kind.ids]: [id] });
    }
    const Status =
      STATUS_WORDS.get(input.status) ??
      refuse('not_supported', 'status', 'This status is not known.');
    // Without its kind an ad cannot be read; ours are all responsive search ads.
    const type = input.kind === 'ad' ? { Type: 'ResponsiveSearch' } : {};
    return campaignRequest(ctx, 'PUT', kind.path, {
      ...owner,
      [kind.path]: [{ ...type, Id: id, Status }],
    });
  },
  parse: (_ctx, input, response) => changed(response, input.id),
};

export const setBudget: WireOperations['setBudget'] = withCurrency({
  effect: 'change',
  build(ctx, input) {
    campaignOnly(input.kind);
    return campaignRequest(ctx, 'PUT', 'Campaigns', {
      AccountId: idText(ctx.accountId, 'accountId'),
      Campaigns: [
        {
          Id: idText(input.id, 'id'),
          // Without it a campaign could read the amount as the money for its whole life.
          BudgetType: 'DailyBudgetStandard',
          DailyBudget: amount(ctx, input.dailyMinor, 'dailyMinor'),
        },
      ],
    });
  },
  parse: (_ctx, input, response) => changed(response, input.id),
});

export const setEndDay: WireOperations['setEndDay'] = {
  effect: 'change',
  build(ctx, input) {
    const { adGroupIds, endDay } = input;
    if (adGroupIds.length === 0) {
      refuse('missing_field', 'adGroupIds', 'The end is on the ad groups: none is named.');
    }
    if (adGroupIds.length > MOST_AD_GROUPS) {
      refuse('too_many', 'adGroupIds', 'Microsoft changes at most 1,000 ad groups at once.');
    }
    const EndDate = dayObject(endDay, 'endDay');
    if (endDay >= NO_END) {
      refuse('bad_day', 'endDay', 'From 2 January 2050 on, Microsoft reads "no end".');
    }
    return campaignRequest(ctx, 'PUT', 'AdGroups', {
      CampaignId: idText(input.campaignId, 'campaignId'),
      AdGroups: adGroupIds.map((id) => ({ Id: idText(id, 'adGroupIds'), EndDate })),
    });
  },
  parse(_ctx, input, response) {
    const result = changeResult(response, 'PartialErrors', input.adGroupIds.length);
    if (!result.ok) return result;
    const refused = result.errors.find((error) => error !== null);
    // The other ad groups may have the new end, so "nothing happened" is never claimed.
    return refused
      ? { ok: false, error: { ...refused, outcome: 'unknown' } }
      : { ok: true, value: { id: input.campaignId } };
  },
};

export const setBid: WireOperations['setBid'] = withCurrency({
  effect: 'change',
  build(ctx, input) {
    campaignOnly(input.kind);
    return campaignRequest(ctx, 'PUT', 'Campaigns', {
      AccountId: idText(ctx.accountId, 'accountId'),
      Campaigns: [{ Id: idText(input.id, 'id'), BiddingScheme: biddingScheme(input.bid, ctx) }],
    });
  },
  parse: (_ctx, input, response) => changed(response, input.id),
});

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';
const LISTED =
  'Done only with a 2xx answer that has the list PartialErrors and no error in it. An answer ' +
  'without the list, {} too, is outcome unknown';
const UNCONFIRMED = 'This is unconfirmed (no page shows the answer of a change that went well).';
const DONE = `${LISTED}: read the object back. ${UNCONFIRMED}`;
const ONLY_FIELD = 'Only the changed field goes beside the ids; what is left out stays as it is';

export const CHANGE_NOTES: Record<string, WireNote> = {
  setStatus: {
    page: `${PAGES}/updatecampaigns?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Switches a campaign, ad group, ad or keyword on or off, or removes it (DELETE). Set a ' +
      'campaign active only after readTargets showed a wanted place in force and the intent ' +
      `PeopleIn. ${ONLY_FIELD} (IsPolitical of a campaign alone goes back to false, which does no ` +
      'harm). A removed object does not come back; removing it twice may give a not-found code. An ' +
      'ad goes with Type ResponsiveSearch, so an ad of another kind may be refused. Refused: an ad ' +
      'group, ad or keyword without parentId. Not sent here: parentId of a campaign. Requests for ' +
      'ad groups, ads and keywords name the account in the header only, so the caller checks that ' +
      'the object is in this account. A campaign that Microsoft paused for its budget does not ' +
      `start again by itself once we paused it. The id of the answer is the one that was sent. ${DONE}`,
  },
  setBudget: {
    page: `${PAGES}/updatecampaigns?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Sets the amount per day of a campaign, with BudgetType DailyBudgetStandard, so that it never ' +
      'becomes an amount for the whole life of the campaign. A cut takes back nothing that was ' +
      'spent; the rest of the month counts at the new amount. A shared budget is refused with 1159. ' +
      'Refused: an ad group (Microsoft keeps the budget on the campaign), an amount of 0 or one too large to be sent without a change. The ' +
      `smallest amount is not checked: Microsoft refuses (4912). ${DONE}`,
  },
  setEndDay: {
    page: `${PAGES}/updateadgroups?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'Sets the last day, included and in the time zone of the campaign, on all ad groups named, in ' +
      'one request: the end is on the ad groups. An ad group made after the list was read is ' +
      'missed, so the caller lists them right before. A later end wakes up an expired ad group. ' +
      'Refused: no ad group or more than 1,000, a day that does not exist, 2 January 2050 or later ' +
      '(Microsoft reads "no end"). Not checked: a day before the start or before today (Microsoft ' +
      'refuses). When any ad group is refused, the error has the outcome unknown, also when all ' +
      `were refused: read the ad groups back. The id of the answer is the campaign's. ${DONE}`,
  },
  setBid: {
    page: `${PAGES}/updatecampaigns?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `Sets the bid strategy of a campaign. ${ONLY_FIELD}. Not sent here: bid.maxClickMinor ` +
      '(nothing caps a click: Microsoft refuses a cap outside portfolio strategies, 611274); ' +
      'bid.targetMinor without target_cost (nothing does). A TargetCpa that is left out ' +
      '(max_conversions after target_cost) probably stays as it was and holds the bids down: ' +
      "unconfirmed, and the caller sees it only in Microsoft's screens or in the live check. " +
      'Refused: an ad group (a strategy there is passed over without an error), target_cost ' +
      `without a target above 0 or with one too large to be sent without a change. ${LISTED}. ` +
      `${UNCONFIRMED} No operation reads a bid strategy back: after the outcome unknown send the same ` +
      'setBid again, which sets the same strategy once more.',
  },
};
