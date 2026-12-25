// Q41.1012 and Q41.1013: campaign groups, LinkedIn campaigns and creatives, page by page, one by its
// id, and our own by their marker. Whatever could spend is shown: a doubt about a status is
// `active`, and an amount that cannot be read exactly is null.
import { oneOf } from './accounts.ts';
import { minorExact } from './amounts.ts';
import { digitsOf } from './currencies.ts';
import { dayOf } from './days.ts';
import { parsing, unreadable } from './errors.ts';
import { bareId, idIn, idOf, type UrnKind, urn } from './ids.ts';
import { elementsOf, isObject, nextPageToken, readJson } from './json.ts';
import { hasMarker } from './names.ts';
import { inAccount, MAX_RESPONSE, PAGE_ROWS, pageToken, restRequest } from './request.ts';
import { fields, list, record, value, type Written } from './restli.ts';
import type {
  Paged,
  WireAnswer,
  WireContext,
  WireObject,
  WireObjectKind,
  WireOperations,
  WireRequest,
  WireResponse,
  WireReview,
  WireStatus,
} from './wire.ts';

/** The first instant after the last day `dayOf` can write. */
const END_OF_9999 = 253_402_300_800_000;

type Kind = Exclude<WireObjectKind, 'keyword'>;
type ListInput = Parameters<WireOperations['listObjects']['build']>[1];

const URN_OF = {
  campaign: 'sponsoredCampaignGroup',
  ad_group: 'sponsoredCampaign',
  ad: 'sponsoredCreative',
} as const satisfies Record<Kind, UrnKind>;

/** Every status the finder of the kind takes, but `REMOVED`. */
const ASKED: Record<Kind, readonly string[]> = {
  campaign: ['ACTIVE', 'PAUSED', 'ARCHIVED', 'CANCELED', 'DRAFT', 'PENDING_DELETION'],
  ad_group: ['ACTIVE', 'PAUSED', 'ARCHIVED', 'COMPLETED', 'CANCELED', 'DRAFT', 'PENDING_DELETION'],
  ad: ['ACTIVE', 'PAUSED', 'DRAFT', 'ARCHIVED', 'CANCELED', 'PENDING_DELETION'],
};

const PAUSED: readonly unknown[] = ['PAUSED', 'DRAFT', 'ARCHIVED'];
/** LinkedIn writes both `CANCELED` and `CANCELLED` (question 20 of the research document). */
const REMOVED: readonly unknown[] = ['CANCELED', 'CANCELLED', 'REMOVED', 'PENDING_DELETION'];

function known(kind: WireObjectKind): Kind {
  if (kind !== 'campaign' && kind !== 'ad_group' && kind !== 'ad') {
    throw new TypeError('LinkedIn has campaigns, ad groups and ads, and no keywords');
  }
  return kind;
}

/**
 * The kind of what is read. A campaign and an ad group have budgets, so they are neither asked for nor
 * read with digits that are not the currency's. An ad has no amount.
 */
function readable(ctx: WireContext, kind: WireObjectKind): Kind {
  const one = known(kind);
  if (one !== 'ad') digitsOf(ctx);
  return one;
}

// ---------- the requests ----------

const COLLECTION = { campaign: 'adCampaignGroups', ad_group: 'adCampaigns', ad: 'creatives' };

const pathTo = (ctx: WireContext, kind: Kind) => [...inAccount(ctx.accountId), COLLECTION[kind]];

/** The address of one object, without a query. Only a creative is named by its URN. */
export function objectPath(ctx: WireContext, kind: WireObjectKind, id: string) {
  const one = known(kind);
  const name = one === 'ad' ? urn(URN_OF.ad, id) : bareId(URN_OF[one], id);
  return [...pathTo(ctx, one), value(name)];
}

function filters(kind: Kind, parentId: string | null): [string, Written][] {
  if (kind === 'ad') {
    const parents = parentId === null ? [] : [value(urn(URN_OF.ad_group, parentId))];
    return [
      ['q', value('criteria')],
      ...parents.map((parent): [string, Written] => ['campaigns', list([parent])]),
      ['intendedStatuses', list(ASKED.ad.map(value))],
    ];
  }
  const search: [string, Written][] = [['status', oneOf(ASKED[kind])]];
  if (kind === 'ad_group' && parentId !== null) {
    search.unshift(['campaignGroup', oneOf([urn(URN_OF.campaign, parentId)])]);
  }
  return [
    ['q', value('search')],
    ['search', record(search)],
  ];
}

/** One page of a kind, by its parent when given; the parent of a campaign is not used. */
function listRequest(ctx: WireContext, input: ListInput, order: 'any' | 'newest'): WireRequest {
  const kind = readable(ctx, input.kind);
  return restRequest({
    method: 'GET',
    path: pathTo(ctx, kind),
    query: [
      ...filters(kind, input.parentId),
      ['pageSize', value(`${PAGE_ROWS}`)],
      ...(order === 'any' ? [] : [['sortOrder', value('DESCENDING')] as const]),
      ...pageToken(input.cursor),
    ],
    // A LinkedIn campaign with long targeting can take more than 10 KB, so a page over the default.
    maxResponseBytes: MAX_RESPONSE,
    ...(kind === 'ad' ? { restliMethod: 'FINDER' as const } : {}),
  });
}

// ---------- the answers ----------

/** A word nobody knows may be one that spends. */
function statusOf(word: unknown): WireStatus {
  return PAUSED.includes(word) ? 'paused' : REMOVED.includes(word) ? 'removed' : 'active';
}

const wordsOf = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((word) => typeof word === 'string') : [];

function reviewOf(x: unknown): { review: WireReview; reviewReasons: string[] } {
  const { status, rejectionReasons } = isObject(x) ? x : {};
  switch (status) {
    case 'PENDING':
    case 'NEEDS_REVIEW':
      return { review: 'pending', reviewReasons: [] };
    case 'APPROVED':
      return { review: 'approved', reviewReasons: [] };
    case 'REJECTED':
      return { review: 'rejected', reviewReasons: wordsOf(rejectionReasons) };
    default:
      return { review: 'unknown', reviewReasons: [] };
  }
}

function minorOf(ctx: WireContext, budget: unknown): number | null {
  if (!isObject(budget) || budget.currencyCode !== ctx.currency) return null;
  return minorExact(budget.amount, digitsOf(ctx));
}

/** `runSchedule.end` is exclusive. An end that is no instant is no end we can promise: null. */
function endDayOf(schedule: unknown): string | null {
  const end = isObject(schedule) ? schedule.end : null;
  return typeof end === 'number' && end > 0 && end <= END_OF_9999 ? dayOf(end - 1) : null;
}

/** The address an ad leads to. LinkedIn gives it only for one ad that is read by its id. */
function landingPageOf({ metadata }: Record<string, unknown>): string | null {
  const page = isObject(metadata) ? metadata.landingPage : null;
  return typeof page === 'string' && page !== '' ? page : null;
}

/** One object of an answer, without its landing address; null without its id. */
function readObject(ctx: WireContext, kind: Kind, x: Record<string, unknown>): WireObject | null {
  const id = idIn(x.id, URN_OF[kind]);
  if (id === null) return null;
  const common = {
    kind,
    id,
    name: typeof x.name === 'string' ? x.name : '',
    sharedBudgetId: null,
    finalUrl: null,
  };
  if (kind === 'ad') {
    return {
      ...common,
      parentId: idOf(x.campaign, URN_OF.ad_group),
      status: statusOf(x.intendedStatus),
      ...reviewOf(x.review),
      dailyMinor: null,
      lifetimeMinor: null,
      endDay: null,
    };
  }
  return {
    ...common,
    parentId: kind === 'campaign' ? null : idOf(x.campaignGroup, URN_OF.campaign),
    status: statusOf(x.status),
    review: 'unknown',
    reviewReasons: wordsOf(x.servingStatuses).filter((word) => word !== 'RUNNABLE'),
    dailyMinor: minorOf(ctx, x.dailyBudget),
    lifetimeMinor: minorOf(ctx, x.totalBudget),
    endDay: endDayOf(x.runSchedule),
  };
}

/** One page, of it the objects `keep` wants. One that cannot be read makes all of it unreadable. */
function readPage(
  ctx: WireContext,
  input: ListInput,
  { body }: WireResponse,
  keep: (object: WireObject, landingPage: string | null) => boolean,
): WireAnswer<Paged<WireObject>> {
  const kind = readable(ctx, input.kind);
  const json = readJson(body);
  if (!json.ok) return unreadable('The answer with the objects is not JSON');
  const items: WireObject[] = [];
  for (const element of elementsOf(json.value)) {
    const object = isObject(element) ? readObject(ctx, kind, element) : null;
    if (!isObject(element) || object === null) return unreadable('An object of the list has no id');
    if (keep(object, landingPageOf(element))) items.push(object);
  }
  return { ok: true, value: { items, nextCursor: nextPageToken(json.value, input.cursor) } };
}

// ---------- the operations ----------

export const listObjects: WireOperations['listObjects'] = {
  effect: 'read',
  build: (ctx, input) => listRequest(ctx, input, 'any'),
  parse: parsing([200], (ctx, input, response) => readPage(ctx, input, response, () => true)),
};

/** The members of a creative that are read; `metadata` comes only when it is named. */
const AD_FIELDS = fields([
  'id',
  'name',
  'campaign',
  'intendedStatus',
  'review',
  'servingHoldReasons',
  'metadata',
]);

export const getObject: WireOperations['getObject'] = {
  effect: 'read',
  build: (ctx, input) => {
    const kind = readable(ctx, input.kind);
    return restRequest({
      method: 'GET',
      path: objectPath(ctx, kind, input.id),
      query: kind === 'ad' ? [['fields', AD_FIELDS]] : [],
      maxResponseBytes: MAX_RESPONSE,
    });
  },
  parse: parsing([200, 404], (ctx, input, { status, body }) => {
    const kind = readable(ctx, input.kind);
    if (status === 404) return { ok: true, value: null };
    const json = readJson(body);
    if (!json.ok || !isObject(json.value)) return unreadable('The answer is not one JSON object');
    const object = readObject(ctx, kind, json.value);
    if (object === null) return unreadable('The object of the answer has no id');
    if (object.id !== input.id) return unreadable('The answer is about another object');
    const finalUrl = kind === 'ad' ? landingPageOf(json.value) : null;
    return { ok: true, value: { ...object, finalUrl } };
  }),
};

/** An empty marker is a mistake: every landing address would match it, and no name. */
export function needed(marker: string): string {
  if (marker === '') throw new TypeError('The marker is empty');
  return marker;
}

export const findByMarker: WireOperations['findByMarker'] = {
  effect: 'read',
  build: (ctx, input) => {
    needed(input.marker);
    return listRequest(ctx, input, 'newest');
  },
  parse: parsing([200], (ctx, input, response) => {
    const marker = needed(input.marker);
    return readPage(
      ctx,
      input,
      response,
      ({ name }, page) => hasMarker(name, marker) || (page?.includes(marker) ?? false),
    );
  }),
};
