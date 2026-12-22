// What runs at TikTok (Q41.912): campaigns, ad groups and ads, made by us or by hand.
//
// TikTok has two families of paths, and the list reads both, in stages:
//
//   smart    `/smart_plus/…`: everything made in Smart+, ours among it
//   manual   the ordinary path, for what was made by hand; its Smart+ rows are dropped
//
// Whatever is read here decides how much may be spent. So what is unclear counts as running and
// without a known budget, never as paused, removed or cheap.
import { fromAmount } from './amount.ts';
import { at, idAt, listAt, textAt, wholeAt } from './answer.ts';
import { cursorOf, readCursor } from './cursor.ts';
import { dayInZone } from './days.ts';
import { missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkPage, readRows } from './paging.ts';
import { checkId, refuse } from './refuse.ts';
import { get } from './request.ts';
import { differs, isOther } from './same.ts';
import words from './vendor/words.json' with { type: 'json' };
import type {
  Page,
  Paged,
  WireContext,
  WireError,
  WireObject,
  WireObjectKind,
  WireRequest,
  WireResponse,
  WireReview,
  WireStatus,
} from './wire.ts';

/** Two hundred ad groups, or twenty ads with all their creatives, can pass the default. */
const MAX_RESPONSE_BYTES = 4_194_304;

/** Without it TikTok leaves removed objects out, and "removed" would look like "never made". */
const WITH_REMOVED = { primary_status: 'STATUS_ALL' } as const;

export type Stage = 'smart' | 'manual';

interface Names {
  /** The part of the path that names the kind. */
  path: string;
  /** The fields of a row; the filter by an id is the same name with an `s`. */
  id: Record<Stage, string>;
  name: string;
  parent: string | null;
  pageSize: number;
}
const same = (name: string): Record<Stage, string> => ({ smart: name, manual: name });
const KINDS: Readonly<Partial<Record<WireObjectKind, Names>>> = {
  campaign: {
    path: 'campaign',
    id: same('campaign_id'),
    name: 'campaign_name',
    parent: null,
    pageSize: 200,
  },
  ad_group: {
    path: 'adgroup',
    id: same('adgroup_id'),
    name: 'adgroup_name',
    parent: 'campaign_id',
    pageSize: 200,
  },
  ad: {
    path: 'ad',
    id: { smart: 'smart_plus_ad_id', manual: 'ad_id' },
    name: 'ad_name',
    parent: 'adgroup_id',
    pageSize: 20,
  },
};

function namesOf(kind: WireObjectKind): Names {
  const names = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
  return names ?? refuse('not_supported', 'kind');
}

const pathOf = (stage: Stage, { path }: Names): string =>
  stage === 'smart' ? `/smart_plus/${path}/get/` : `/${path}/get/`;

// ---------- one row ----------

/**
 * The secondary statuses of docs 1737174886619138 and 1843317378982914. A status says one thing at
 * a time: only what speaks of a review, or says that the object is in delivery, tells the review.
 */
const REVIEWS = new Map(Object.entries(words.reviewOfStatus)) as ReadonlyMap<string, WireReview>;

function statusOf(row: unknown): WireStatus {
  if (words.deletedStatuses.includes(textAt(row, 'secondary_status') ?? '')) return 'removed';
  const status = at(row, 'operation_status');
  if (status === 'DISABLE') return 'paused';
  return status === 'FROZEN' ? 'removed' : 'active';
}

type Budget = Pick<WireObject, 'dailyMinor' | 'lifetimeMinor'>;

/** Null where there is no budget and where it could be more than the answer says. */
function budgetOf(ctx: WireContext, row: unknown, stage: Stage): Budget {
  const none: Budget = { dailyMinor: null, lifetimeMinor: null };
  const strategy = at(row, 'budget_auto_adjust_strategy') ?? null;
  if (strategy !== null && strategy !== 'UNSET') return none; // TikTok raises it by itself
  // It gives these two only for a budget that raises itself.
  if ((at(row, 'current_budget') ?? at(row, 'scale_budget_setting') ?? null) !== null) return none;
  const tomorrow = at(row, 'scheduled_budget') ?? 0;
  if (fromAmount(tomorrow, ctx, 'up') !== 0) return none; // another one from tomorrow on
  const amount = fromAmount(at(row, 'budget'), ctx, 'up');
  // No budget of TikTok is zero: that is how it writes "none here".
  if (amount === null || amount <= 0) return none;
  const mode = at(row, 'budget_mode');
  if (mode === 'BUDGET_MODE_TOTAL') return { ...none, lifetimeMinor: amount };
  if (mode !== 'BUDGET_MODE_DAY' && mode !== 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET') return none;
  // The ordinary path has no strategy at all. The Smart+ path has one for every daily budget, so
  // there its absence leaves open whether the budget raises itself.
  return stage === 'smart' && strategy === null ? none : { ...none, dailyMinor: amount };
}

/** An end is valid only with this type; TikTok may state one for an ad group without an end too. */
function endDayOf(ctx: WireContext, row: unknown): string | null {
  if (at(row, 'schedule_type') !== 'SCHEDULE_START_END') return null;
  return dayInZone(at(row, 'schedule_end_time'), ctx.timeZone);
}

function addressesOf(row: unknown, stage: Stage): string[] {
  const holders = stage === 'smart' ? (listAt(row, 'landing_page_url_list') ?? []) : [row];
  return holders.map((holder) => textAt(holder, 'landing_page_url') ?? '').filter(Boolean);
}

export interface ReadObject {
  object: WireObject;
  /** Every landing address of an ad; the object holds only the first. */
  addresses: string[];
}
type ReadRow = { ok: true; value: ReadObject } | { ok: false; error: WireError };

function readRow(ctx: WireContext, kind: WireObjectKind, stage: Stage, row: unknown): ReadRow {
  const names = namesOf(kind);
  const id = idAt(row, names.id[stage]);
  if (id === undefined) return { ok: false, error: missing(names.id[stage]) };
  const name = textAt(row, names.name);
  if (name === undefined) return { ok: false, error: missing(names.name) };
  const secondary = textAt(row, 'secondary_status') ?? '';
  const review = REVIEWS.get(secondary) ?? 'unknown';
  const addresses = kind === 'ad' ? addressesOf(row, stage) : [];
  const budget =
    kind === 'ad' ? { dailyMinor: null, lifetimeMinor: null } : budgetOf(ctx, row, stage);
  const object: WireObject = {
    kind,
    id,
    // The ordinary path gives only part of the fields for ads of the older Smart+ campaigns.
    parentId: names.parent === null ? null : (idAt(row, names.parent) ?? null),
    name,
    status: statusOf(row),
    review,
    reviewReasons: review === 'limited' || review === 'rejected' ? [secondary] : [],
    ...budget,
    sharedBudgetId: null,
    endDay: kind === 'ad_group' ? endDayOf(ctx, row) : null,
    finalUrl: addresses[0] ?? null,
  };
  return { ok: true, value: { object, addresses } };
}

// ---------- a page of rows ----------

interface Under {
  kind: WireObjectKind;
  parentId: string | null;
}

/** One page of a list; `filter` goes beside the parent and the removed objects. */
export function buildObjects(
  ctx: WireContext,
  stage: Stage,
  { kind, parentId }: Under,
  page: number,
  filter: Readonly<Record<string, string>> = {},
): WireRequest {
  const names = namesOf(kind);
  if (names.parent === null && parentId !== null) refuse('not_supported', 'parentId');
  const parent = parentId === null ? {} : { [`${names.parent}s`]: [checkId(parentId, 'parentId')] };
  return get(
    pathOf(stage, names),
    {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      filtering: { ...WITH_REMOVED, ...parent, ...filter },
      page,
      page_size: names.pageSize,
    },
    { maxResponseBytes: MAX_RESPONSE_BYTES },
  );
}

export type ObjectsPage =
  | { ok: true; rows: ReadObject[]; nextPage: number | null }
  | { ok: false; error: WireError };

/**
 * Whether TikTok ends the list here and yet counts more rows than it gave. What is missing would go
 * on spending unseen, and what we made would be made a second time. The page size is the one TikTok
 * states, should it give smaller pages than asked for.
 */
function endsEarly(rows: number, page: number, info: unknown, size: number): boolean {
  const stated = wholeAt(info, 'page_size') ?? size;
  const each = stated >= 1 && stated <= size ? stated : size;
  return (page - 1) * each + rows < (wholeAt(info, 'total_number') ?? 0);
}

/**
 * The rows of that page. On the ordinary path, those that the Smart+ path has too are dropped. A
 * row of another account or parent is an error: TikTok ignores without a word a filter that it
 * does not like, and then gives everything.
 */
export function readObjects(
  ctx: WireContext,
  stage: Stage,
  { kind, parentId }: Under,
  page: number,
  response: WireResponse,
): ObjectsPage {
  const { pageSize, parent } = namesOf(kind);
  const read = readRows(response, 'list', page, pageSize);
  if (!read.ok) return read;
  if (read.nextPage === null && endsEarly(read.rows.length, page, read.pageInfo, pageSize)) {
    return { ok: false, error: missing('list') };
  }
  const rows: ReadObject[] = [];
  for (const row of read.rows) {
    if (isOther(row, 'advertiser_id', ctx.accountId)) return differs('a list', 'advertiser_id');
    // Rows of the ordinary path can lack the parent, or have 0 there.
    if (parent !== null && parentId !== null && (idAt(row, parent) ?? parentId) !== parentId) {
      return differs('a list', parent);
    }
    const type = textAt(row, 'campaign_automation_type') ?? '';
    if (stage === 'manual' && words.smartPlusTypes.includes(type)) continue;
    const one = readRow(ctx, kind, stage, row);
    if (!one.ok) return one;
    rows.push(one.value);
  }
  return { ok: true, rows, nextPage: read.nextPage };
}

// ---------- the operations ----------

const STAGES = { smart: ['whole'], manual: ['whole'] } as const;

function placeOf(cursor: string | null): { stage: Stage; page: number } {
  if (cursor === null) return { stage: 'smart', page: 1 };
  const { stage, values } = readCursor(cursor, STAGES);
  return { stage, page: checkPage(values[0]) };
}

export const listObjects = operation<Page & Under, Paged<WireObject>>({
  effect: 'read',
  build(ctx, input) {
    const { stage, page } = placeOf(input.cursor);
    return buildObjects(ctx, stage, input, page);
  },
  parse(ctx, input, response) {
    const { stage, page } = placeOf(input.cursor);
    const read = readObjects(ctx, stage, input, page, response);
    if (!read.ok) return read;
    let nextCursor: string | null = null;
    if (read.nextPage !== null) nextCursor = cursorOf(stage, read.nextPage);
    else if (stage === 'smart') nextCursor = cursorOf('manual', 1);
    return { ok: true, value: { items: read.rows.map(({ object }) => object), nextCursor } };
  },
});

/** Reads the Smart+ path only, where everything of ours is: an object made by hand is null. */
export const getObject = operation<Under & { id: string }, WireObject | null>({
  effect: 'read',
  build(ctx, { kind, id }) {
    const names = namesOf(kind);
    return get(pathOf('smart', names), {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      filtering: { ...WITH_REMOVED, [`${names.id.smart}s`]: [checkId(id, 'id')] },
    });
  },
  parse(ctx, { kind, id }, response) {
    const read = readObjects(ctx, 'smart', { kind, parentId: null }, 1, response);
    if (!read.ok) return read;
    // "Not there" leads to making it again, so nothing but a plain empty list may say it.
    if (read.rows.length > 1 || read.nextPage !== null) {
      return { ok: false, error: missing('list') };
    }
    const object = read.rows[0]?.object ?? null;
    if (object !== null && object.id !== id) {
      return { ok: false, error: missing(namesOf(kind).id.smart) };
    }
    return { ok: true, value: object };
  },
});
