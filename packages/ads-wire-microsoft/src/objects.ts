// Campaigns, ad groups, ads and keywords as they stand. The spending guard trusts these answers, so
// what cannot be read looks careful (active, budget null), and nothing is left out without an error.
import { askUser } from './accounts.ts';
import { faultOf, partialErrors, unreadable } from './errors.ts';
import { fromVendor, withCurrency } from './money.ts';
import type { WireNote } from './note.ts';
import {
  campaignRequest,
  dayFrom,
  flags,
  idFrom,
  idText,
  isObject,
  readJson,
  refusal,
  refuse,
} from './request.ts';
import type {
  WireAnswer,
  WireContext,
  WireError,
  WireObject,
  WireObjectKind,
  WireOperation,
  WireOperations,
  WireRequest,
  WireResponse,
  WireReview,
  WireStatus,
} from './wire.ts';

type Row = Record<string, unknown>;

/** Without paging a list can be long: the most the contract allows. */
export const MAX_LIST_BYTES = 8_388_608;

/** All types. Left out, Microsoft lists search campaigns only. A type it adds later is one line here. */
const CAMPAIGN_TYPES = [
  'App',
  'Audience',
  'DynamicSearchAds',
  'Hotel',
  'ObjectiveBased',
  'PerformanceMax',
  'Search',
  'Shopping',
];
/** Without the first two, Microsoft leaves whole campaigns out of the answer. */
const CAMPAIGN_FIELDS = [
  'LifetimeBudgetFields',
  'CpvCpmBiddingScheme',
  'BidStrategyId',
  'CostPerSaleBiddingScheme',
  'CrossAccountBidStrategyFields',
  'ManualCpc',
  'ManualCpi',
  'MaxConversionValueBiddingScheme',
  'MaxConversionValueWithMaxCpc',
  'TargetCpaInMaxConversion',
  'TargetImpressionShareBiddingScheme',
  'PmaxAppCampaign',
  'PmaxXboxCampaign',
  'UnifiedCampaignFields',
];
/** All types but `Image`, which Microsoft reserves for the future. */
const AD_TYPES = [
  'AppInstall',
  'DynamicSearch',
  'ExpandedText',
  'Hotel',
  'Product',
  'ResponsiveAd',
  'ResponsiveSearch',
  'Text',
];

interface Kind {
  /** The path of the service, and the list in its answer. */
  list: string;
  query: string;
  parent: string;
  ids: string;
  asked: Row;
}
const KINDS: Readonly<Record<WireObjectKind, Kind>> = {
  campaign: {
    list: 'Campaigns',
    query: 'QueryByAccountId',
    parent: 'AccountId',
    ids: 'CampaignIds',
    asked: {
      CampaignType: flags(CAMPAIGN_TYPES),
      ReturnAdditionalFields: flags(CAMPAIGN_FIELDS),
    },
  },
  ad_group: {
    list: 'AdGroups',
    query: 'QueryByCampaignId',
    parent: 'CampaignId',
    ids: 'AdGroupIds',
    asked: {},
  },
  ad: {
    list: 'Ads',
    query: 'QueryByAdGroupId',
    parent: 'AdGroupId',
    ids: 'AdIds',
    asked: { AdTypes: AD_TYPES },
  },
  keyword: {
    list: 'Keywords',
    query: 'QueryByAdGroupId',
    parent: 'AdGroupId',
    ids: 'KeywordIds',
    asked: {},
  },
};

// ---------- requests ----------

/**
 * `KINDS[kind]` alone would find members that every object has, and take `['campaign']` for a campaign:
 * its budget would then be read as none.
 */
const isKind = (kind: unknown): kind is WireObjectKind =>
  typeof kind === 'string' && Object.hasOwn(KINDS, kind);
const NO_KIND = ['not_supported', 'kind', 'This kind of object is not known.'] as const;
const kindOf = (kind: unknown): Kind => (isKind(kind) ? KINDS[kind] : refuse(...NO_KIND));

/** The parent as Microsoft wants it: the account for a campaign, else the object above. */
function parentMember(ctx: WireContext, kind: WireObjectKind, parentId: string | null): Row {
  const id =
    kind === 'campaign'
      ? idText(ctx.accountId, 'accountId')
      : idText(
          parentId ?? refuse('missing_field', 'parentId', 'The id of the object above is missing.'),
          'parentId',
        );
  return { [kindOf(kind).parent]: id };
}

function listRequest(
  ctx: WireContext,
  input: { cursor: string | null; kind: WireObjectKind; parentId: string | null },
): WireRequest {
  if (input.cursor !== null) {
    refuse('bad_cursor', 'cursor', 'This list has one page, so there is no cursor.');
  }
  const { list, query, asked } = kindOf(input.kind);
  const body = { ...parentMember(ctx, input.kind, input.parentId), ...asked };
  return campaignRequest(ctx, 'POST', `${list}/${query}`, body, MAX_LIST_BYTES);
}

// ---------- one object ----------

/** The words that say something else than "active". An unknown word is active. */
const STATUS: Record<WireObjectKind, ReadonlyMap<unknown, WireStatus>> = {
  campaign: new Map([
    ['Paused', 'paused'],
    ['BudgetAndManualPaused', 'paused'],
    ['Deleted', 'removed'],
  ]),
  ad_group: new Map([
    ['Paused', 'paused'],
    ['Expired', 'paused'],
    ['Deleted', 'removed'],
  ]),
  ad: new Map([
    ['Paused', 'paused'],
    ['Deleted', 'removed'],
  ]),
  keyword: new Map([
    ['Paused', 'paused'],
    ['Deleted', 'removed'],
  ]),
};
const REVIEW: ReadonlyMap<unknown, WireReview> = new Map([
  ['Active', 'approved'],
  ['ActiveLimited', 'limited'],
  ['Disapproved', 'rejected'],
  ['Inactive', 'pending'],
]);

/** The refused texts of a responsive search ad: the answer has no reason in words. */
function refusedTexts(row: Row): string[] {
  if (row.Type !== 'ResponsiveSearch') return [];
  return [row.Headlines, row.Descriptions]
    .flatMap((list): unknown[] => (Array.isArray(list) ? list : []))
    .filter(isObject)
    .filter((link) => link.EditorialStatus === 'Disapproved')
    .map((link) => (isObject(link.Asset) ? link.Asset.Text : null))
    .filter((text) => typeof text === 'string');
}

/** The landing address that Microsoft uses. null: there is none; undefined: it cannot be read. */
function firstAddress(row: Row): string | null | undefined {
  const list = row.FinalUrls ?? [];
  if (!Array.isArray(list)) return undefined;
  if (list.length === 0) return null;
  const first: unknown = list[0];
  return typeof first === 'string' && first !== '' ? first : undefined;
}

type Budget = Pick<WireObject, 'dailyMinor' | 'lifetimeMinor' | 'sharedBudgetId'>;

function budgetOf(ctx: WireContext, row: Row): Budget {
  const id = row.BudgetId;
  const own = id === null || id === undefined || id === 0 || id === '0';
  const sharedBudgetId = own ? null : idFrom(id);
  // A budget that is shared under an id we cannot read must not look like the campaign's own.
  const amount =
    own || sharedBudgetId !== null ? fromVendor(row.DailyBudget, ctx.currencyDigits) : null;
  const type = row.BudgetType;
  const daily = type === 'DailyBudgetStandard' || type === 'DailyBudgetAccelerated';
  return {
    dailyMinor: daily ? amount : null,
    // Microsoft puts the amount for the whole life into `DailyBudget` too.
    lifetimeMinor: type === 'LifetimeBudgetStandard' ? amount : null,
    sharedBudgetId,
  };
}

/** null: no end. Microsoft writes "no end" as a day in 2050 or later. */
function endDayOf(row: Row): string | null {
  const day = dayFrom(row.EndDate);
  return day !== null && day < '2050' ? day : null;
}

/** null only without a readable id; what else cannot be read gets the careful reading. */
function readObject(
  ctx: WireContext,
  kind: WireObjectKind,
  parentId: string | null,
  row: unknown,
): WireObject | null {
  const id = isObject(row) ? idFrom(row.Id) : null;
  if (!isObject(row) || id === null) return null;
  const reviewed = kind === 'ad' || kind === 'keyword';
  const name = kind === 'keyword' ? row.Text : kind === 'ad' ? '' : row.Name;
  const budget: Budget =
    kind === 'campaign'
      ? budgetOf(ctx, row)
      : { dailyMinor: null, lifetimeMinor: null, sharedBudgetId: null };
  return {
    kind,
    id,
    parentId: kind === 'campaign' ? null : parentId,
    name: typeof name === 'string' ? name : '',
    status: STATUS[kind].get(row.Status) ?? 'active',
    review: (reviewed ? REVIEW.get(row.EditorialStatus) : undefined) ?? 'unknown',
    reviewReasons: kind === 'ad' ? refusedTexts(row) : [],
    ...budget,
    endDay: kind === 'ad_group' ? endDayOf(row) : null,
    finalUrl: reviewed ? (firstAddress(row) ?? null) : null,
  };
}

// ---------- answers ----------

/** The list of an answer and its partial error. Only a list is a list: `null` may hide something. */
export function readRows(
  response: WireResponse,
  member: string,
): { rows: unknown[] | null; partial: WireError | null } | { fault: WireError } {
  const fault = faultOf(response);
  if (fault !== null) return { fault };
  const body = readJson(response);
  const { [member]: rows, PartialErrors: errors } = isObject(body) ? body : ({} as Row);
  const found = (Array.isArray(errors) ? errors : [errors ?? null])
    .flatMap((entry) => partialErrors([entry], 1, response))
    .filter((error) => error !== null);
  return {
    rows: Array.isArray(rows) ? rows : null,
    // "Not found" is the harmless reading, so it counts only when nothing else is wrong.
    partial: found.find((error) => error.class !== 'notFound') ?? found[0] ?? null,
  };
}

/** Every object of the answer with its row, or an error: never a shorter list. */
function readList(
  ctx: WireContext,
  input: { kind: WireObjectKind; parentId: string | null },
  response: WireResponse,
): WireAnswer<{ item: WireObject; row: Row }[]> {
  const { list } = KINDS[input.kind];
  const answer = readRows(response, list);
  if ('fault' in answer) return { ok: false, error: answer.fault };
  if (answer.partial !== null) return { ok: false, error: answer.partial };
  if (answer.rows === null) return { ok: false, error: unreadable(list) };
  const found: { item: WireObject; row: Row }[] = [];
  for (const row of answer.rows) {
    const item = readObject(ctx, input.kind, input.parentId, row);
    if (item === null) return { ok: false, error: unreadable(list) };
    found.push({ item, row: row as Row });
  }
  return { ok: true, value: found };
}

// ---------- operations ----------

/** Ad groups, ads and keywords hold no amount: they are read with any currency, also for a stop. */
const isCampaign = ({ kind }: { kind: WireObjectKind }) => kind === 'campaign';

/** A read of one of the four kinds. Of another one `build` asked nothing, so no answer is read. */
const readingKinds = <I extends { kind: WireObjectKind }, O>(
  operation: WireOperation<I, O>,
): WireOperation<I, O> =>
  withCurrency(
    {
      ...operation,
      parse: (ctx, input, response) =>
        isKind(input.kind)
          ? operation.parse(ctx, input, response)
          : { ok: false, error: refusal(...NO_KIND) },
    },
    isCampaign,
  );

export const listObjects: WireOperations['listObjects'] = readingKinds({
  effect: 'read',
  build: listRequest,
  parse(ctx, input, response) {
    const answer = readList(ctx, input, response);
    if (!answer.ok) return answer;
    return { ok: true, value: { items: answer.value.map(({ item }) => item), nextCursor: null } };
  },
});

export const getObject: WireOperations['getObject'] = readingKinds({
  effect: 'read',
  build(ctx, { kind, id, parentId }) {
    const { list, ids, asked } = kindOf(kind);
    return campaignRequest(ctx, 'POST', `${list}/QueryByIds`, {
      ...parentMember(ctx, kind, parentId),
      [ids]: [idText(id, 'id')],
      ...asked,
    });
  },
  parse(ctx, { kind, id, parentId }, response) {
    const { list } = KINDS[kind];
    const answer = readRows(response, list);
    if ('fault' in answer) return { ok: false, error: answer.fault };
    const { rows, partial } = answer;
    if (partial !== null && partial.class !== 'notFound') return { ok: false, error: partial };
    // One id was asked for, so a longer list is not the answer to this question.
    if (rows === null || rows.length > 1) return { ok: false, error: unreadable(list) };
    const row = rows[0] ?? null;
    if (row === null) return { ok: true, value: null };
    const object = readObject(ctx, kind, parentId, row);
    return object?.id === id ? { ok: true, value: object } : { ok: false, error: unreadable(list) };
  },
});

/** Our marker: 12 characters without white space. A shorter one would find what is not ours. */
export function checkMarker(marker: unknown): void {
  if (typeof marker !== 'string' || !/^\S{12}$/.test(marker)) {
    refuse('bad_marker', 'marker', 'A marker has 12 characters and no white space.');
  }
}

export const findByMarker: WireOperations['findByMarker'] = readingKinds({
  effect: 'read',
  build(ctx, input) {
    checkMarker(input.marker);
    return listRequest(ctx, input);
  },
  parse(ctx, input, response) {
    const answer = readList(ctx, input, response);
    if (!answer.ok) return answer;
    const items: WireObject[] = [];
    for (const { item, row } of answer.value) {
      const text = input.kind === 'ad' ? firstAddress(row) : item.name || undefined;
      // It may be ours: "not found" would lead to a second one.
      if (text === undefined) return { ok: false, error: unreadable(KINDS[input.kind].list) };
      if (text?.includes(input.marker)) items.push(item);
    }
    return { ok: true, value: { items, nextCursor: null } };
  },
});

export const findTargets: WireOperations['findTargets'] = {
  effect: 'read',
  build: askUser,
  parse: () => ({
    ok: false,
    error: {
      class: 'invalid',
      code: 'not_supported',
      message: 'Microsoft has no search for targets; its places are in a file.',
      retryAfterMs: null,
      field: null,
      outcome: 'not_applied',
    },
  }),
};

// ---------- notes ----------

const PAGES = 'https://learn.microsoft.com/en-us/advertising/campaign-management-service';
const READING =
  'A status that is not known is active, a budget or an end day that cannot be read is null. ' +
  'BudgetPaused and Suspended are active, because Microsoft can start such a campaign again; an ad ' +
  'group that is Expired is paused. dailyMinor is the shared amount when sharedBudgetId is set. A ' +
  'campaign has no endDay here: the end is on the ad groups. An ad has no name. reviewReasons holds ' +
  'the refused texts of a responsive search ad, because the answer has no reason in words. The ' +
  'parentId given for a campaign is not looked at. Ad groups, ads and keywords name the account in ' +
  'the header only, so Microsoft may answer for an object of another account of the same customer.';
const ONE_PAGE =
  'Microsoft has no paging here: nextCursor is null and the answer may have 8,388,608 bytes. An ' +
  'answer with partial errors is an error, not a shorter list. That only [] means "none" and that ' +
  'null may hide something is our reading, for the live check. Deleted objects are never returned.';

export const OBJECT_NOTES: Record<string, WireNote> = {
  listObjects: {
    page: `${PAGES}/getcampaignsbyaccountid?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      `${ONE_PAGE} All eight types of campaigns and eight types of ads are asked for; a type that ` +
      `Microsoft adds later is not in the answer until it stands in our list. ${READING}`,
  },
  getObject: {
    page: `${PAGES}/getcampaignsbyids?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'null means "not found": an empty place without a partial error or with one of class notFound. ' +
      'Which code comes with an unknown id is not on the page. Code 516 says that the object exists and ' +
      'has a type we did not ask for: an error, never "not found". When the object above is unknown, the ' +
      `whole request is refused, which is an error too. ${READING}`,
  },
  findByMarker: {
    page: `${PAGES}/getcampaignsbyaccountid?view=bingads-13`,
    read: '2026-12-22',
    confirmed: false,
    note:
      'The request of listObjects; the marker is looked for here, as it is written: in the name of a ' +
      'campaign or an ad group, in the first landing address of an ad. A marker that has not 12 ' +
      'characters, or has white space, is refused. When the name or address of one object cannot be ' +
      'read, the answer is unreadable, because it could be ours. Equal ads are allowed in one ad group, ' +
      `so more than one can be found. ${ONE_PAGE} ${READING}`,
  },
  findTargets: {
    page: 'https://learn.microsoft.com/en-us/advertising/customer-management-service/getuser?view=bingads-13',
    read: '2026-12-22',
    confirmed: true,
    note:
      'Always answers invalid, not_supported, not_applied: Microsoft has no search for targets. Places ' +
      'come from placesFile. query, kind and country are not sent; the request is a harmless read, and ' +
      'its answer, which holds personal data of our own user, is not looked at.',
  },
};
