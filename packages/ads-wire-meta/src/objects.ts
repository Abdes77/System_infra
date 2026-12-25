// Campaigns, ad sets and ads as Meta has them (Q41.713).
import {
  isObject,
  pageQuery,
  part,
  plainText,
  readId,
  readOrAbsent,
  readPage,
  readText,
} from './answers.ts';
import { member, readAnswer } from './errors.ts';
import { checkDigits, fromMeta, unlessWrongCurrency } from './money.ts';
import { actPath, digits, getRequest } from './request.ts';
import { localDay, readInstant } from './time.ts';
import type {
  WireAnswer,
  WireContext,
  WireObject,
  WireObjectKind,
  WireOperations,
  WireReview,
  WireStatus,
} from './wire.ts';

interface Shape {
  /** The list of these objects under an account or a parent. */
  edge: string;
  /** The members that hold the parent's id and the end; null where Meta has none. */
  parent: string | null;
  end: string | null;
  fields: string;
  /** Every `effective_status` an object of this kind can have, but `DELETED`: Meta refuses it in a filter. */
  states: readonly string[];
}

const ALL_STATES = [
  ...['ACTIVE', 'PAUSED', 'PENDING_REVIEW', 'DISAPPROVED', 'PREAPPROVED', 'PENDING_BILLING_INFO'],
  ...['CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'ARCHIVED'],
];

const SHAPES: ReadonlyMap<WireObjectKind, Shape> = new Map([
  [
    'campaign',
    {
      edge: 'campaigns',
      parent: null,
      end: 'stop_time',
      fields: 'id,name,status,effective_status,daily_budget,lifetime_budget,stop_time,issues_info',
      states: ['ACTIVE', 'PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'ARCHIVED'],
    },
  ],
  [
    'ad_group',
    {
      edge: 'adsets',
      parent: 'campaign_id',
      end: 'end_time',
      fields:
        'id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,end_time,issues_info',
      states: ['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'IN_PROCESS', 'WITH_ISSUES', 'ARCHIVED'],
    },
  ],
  [
    'ad',
    {
      edge: 'ads',
      parent: 'adset_id',
      end: null,
      fields:
        'id,name,adset_id,status,effective_status,ad_review_feedback,issues_info,creative{object_story_spec}',
      states: ALL_STATES,
    },
  ],
]);

/** Throws on `keyword`, which Meta does not have. */
function shapeOf(kind: WireObjectKind): Shape {
  const shape = SHAPES.get(kind);
  if (!shape) throw new TypeError(`Meta has no objects of the kind ${kind}`);
  return shape;
}

/** The states a filter on objects of this kind names so that archived ones come too. */
export const statesOf = (kind: WireObjectKind): readonly string[] => shapeOf(kind).states;

/** A state we do not know counts as running, so that nobody takes its spending for ended. */
const STATUS: ReadonlyMap<unknown, WireStatus> = new Map([
  ['ACTIVE', 'active'],
  ['PAUSED', 'paused'],
  ['ARCHIVED', 'removed'],
  ['DELETED', 'removed'],
]);

/** By `effective_status`. A state taken over from a parent says nothing about the review. */
const REVIEW: ReadonlyMap<unknown, WireReview> = new Map([
  ['DISAPPROVED', 'rejected'],
  ['PENDING_REVIEW', 'pending'],
  ['IN_PROCESS', 'pending'],
  ['WITH_ISSUES', 'limited'],
  ['ACTIVE', 'approved'],
  ['PAUSED', 'approved'],
  ['PREAPPROVED', 'approved'],
]);

/** `reason: text` for every text of the map; maps inside it put their own name before that. */
function feedback(map: unknown, before: readonly string[] = []): string[] {
  if (typeof map === 'string') return [[...before, map].join(': ')];
  if (!isObject(map)) return [];
  return Object.entries(map).flatMap(([name, inner]) => feedback(inner, [...before, name]));
}

/** The level comes first: an ad also shows the trouble of its campaign. */
function issues(list: unknown): string[] {
  return (Array.isArray(list) ? list : []).flatMap((issue) => {
    const texts = ['level', 'error_summary', 'error_message']
      .map((name) => part(issue, name))
      .filter((text) => typeof text === 'string' && text !== '');
    return texts.length > 0 ? [texts.join(': ')] : [];
  });
}

/** Null for `"0"`, absent and unreadable: no budget here, or none we can tell. */
function budget(ctx: WireContext, amount: unknown): number | null {
  checkDigits(ctx);
  return fromMeta(amount, ctx.currency, ctx.currencyDigits) || null;
}

/** The last day in the account's zone. Meta may write "no end" as absent or as the time 0. */
function endDay(ctx: WireContext, end: unknown): string | null {
  if (end === undefined || end === 0 || end === '0') return null;
  if (typeof end !== 'string') throw new Error('the end is no time');
  return readInstant(end) === 0 ? null : localDay(end, ctx.timeZone);
}

/** Where the ad leads: its link, or that of the video's button. */
function linkOf(json: unknown): string | null {
  const story = part(json, 'creative', 'object_story_spec');
  const links = [
    part(story, 'link_data', 'link'),
    part(story, 'video_data', 'call_to_action', 'value', 'link'),
  ];
  const link = links.find((found) => typeof found === 'string' && found !== '');
  return typeof link === 'string' ? plainText(link) : null;
}

function readObject(ctx: WireContext, kind: WireObjectKind, json: unknown): WireObject {
  const { parent, end } = shapeOf(kind);
  const isAd = kind === 'ad';
  return {
    kind,
    id: readId(json, 'id'),
    parentId: parent === null ? null : readId(json, parent),
    name: readText(json, 'name'),
    status: STATUS.get(member(json, 'status')) ?? 'active',
    review: REVIEW.get(part(json, 'effective_status')) ?? 'unknown',
    reviewReasons: [
      ...feedback(part(json, 'ad_review_feedback', 'global')),
      ...feedback(part(json, 'ad_review_feedback', 'placement_specific')),
      ...issues(part(json, 'issues_info')),
    ].map(plainText),
    dailyMinor: isAd ? null : budget(ctx, part(json, 'daily_budget')),
    lifetimeMinor: isAd ? null : budget(ctx, part(json, 'lifetime_budget')),
    // At Meta no two campaigns share a budget.
    sharedBudgetId: null,
    endDay: end === null ? null : endDay(ctx, part(json, end)),
    finalUrl: isAd ? linkOf(json) : null,
  };
}

/** Campaigns and ad sets hold amounts, so for them the currency counts; an ad holds none. */
function checkAmounts(ctx: WireContext, kind: WireObjectKind): void {
  if (kind !== 'ad') checkDigits(ctx);
}

/** The members to ask for. */
function fieldsOf(ctx: WireContext, kind: WireObjectKind): string {
  const { fields } = shapeOf(kind);
  checkAmounts(ctx, kind);
  return fields;
}

/** A wrong currency is never the reason why an ad cannot be read. */
const judged = <T>(ctx: WireContext, kind: WireObjectKind, answer: WireAnswer<T>): WireAnswer<T> =>
  kind === 'ad' ? answer : unlessWrongCurrency(ctx, answer);

/** The address of a list: on the parent, else on the account. */
function listPath(ctx: WireContext, kind: WireObjectKind, parentId: string | null): string {
  const { edge, parent } = shapeOf(kind);
  if (parentId === null) return `${actPath(ctx.accountId)}/${edge}`;
  if (parent === null) throw new TypeError('a campaign has no parent');
  return `/${digits(parentId)}/${edge}`;
}

export const listObjects: WireOperations['listObjects'] = {
  effect: 'read',
  build: (ctx, input) =>
    getRequest(listPath(ctx, input.kind, input.parentId), {
      fields: fieldsOf(ctx, input.kind),
      ...pageQuery(input),
    }),
  parse: (ctx, { kind, cursor }, response) =>
    judged(
      ctx,
      kind,
      readAnswer(response, (json) => {
        checkAmounts(ctx, kind);
        const { items, nextCursor } = readPage(json, cursor);
        return { items: items.map((item) => readObject(ctx, kind, item)), nextCursor };
      }),
    ),
};

export const getObject: WireOperations['getObject'] = {
  effect: 'read',
  build: (ctx, { kind, id }) => getRequest(`/${digits(id)}`, { fields: fieldsOf(ctx, kind) }),
  parse: (ctx, { kind }, response) =>
    judged(
      ctx,
      kind,
      readOrAbsent(response, (json) => readObject(ctx, kind, json)),
    ),
};

/** An empty marker would stand in every name. */
export function checkMarker(marker: string): void {
  if (typeof marker !== 'string' || !/^\S+$/.test(marker)) {
    throw new TypeError('a marker must be text without spaces');
  }
}

/** Meta has no search by name: all objects come, archived ones too, and `parse` compares. */
export const findByMarker: WireOperations['findByMarker'] = {
  effect: 'read',
  build: (ctx, input) => {
    checkMarker(input.marker);
    return getRequest(listPath(ctx, input.kind, input.parentId), {
      fields: fieldsOf(ctx, input.kind),
      effective_status: ALL_STATES,
      ...pageQuery(input),
    });
  },
  parse: (ctx, { kind, marker, cursor }, response) =>
    judged(
      ctx,
      kind,
      readAnswer(response, (json) => {
        checkMarker(marker);
        checkAmounts(ctx, kind);
        const { items, nextCursor } = readPage(json, cursor);
        const found = items
          .map((item) => readObject(ctx, kind, item))
          .filter(({ name, finalUrl }) => name.includes(marker) || finalUrl?.includes(marker));
        return { items: found, nextCursor };
      }),
    ),
};
