// Changing what runs (Q41.911): status, budget, end day and bid. The safety pause rests on this, so
// success is only what TikTok says of this very object: it answers `code` 0 also when it stopped
// nothing. Everything else is `unknown`, and the caller reads the object back or sends it again.
import { at, idAt, listAt, readAnswer, sameAsSent, textAt, wholeAt } from './answer.ts';
import { amountOf, bidFields, bidOf } from './bid.ts';
import { endOfDayUtc, runTimes } from './days.ts';
import { errorOf, missing } from './errors.ts';
import { operation } from './operation.ts';
import { checkDay, checkId, refuse } from './refuse.ts';
import { type Body, type Json, post } from './request.ts';
import { differs, isOther } from './same.ts';
import type {
  WireAnswer,
  WireBid,
  WireContext,
  WireError,
  WireObjectKind,
  WireOperations,
  WireResponse,
  WireStatus,
} from './wire.ts';

interface Change {
  /** Our account; TikTok may say whose object it changed. */
  account: string;
  /** The field that holds an object's id, and our id. */
  key: string;
  id: string;
  /** What the answer lists as changed; each entry has its id under `key`. */
  changed(data: unknown): readonly unknown[] | undefined;
  /** The answer must state these, with these values. */
  values?: Body;
  /** The answer may leave these out; one that it states must be among the values. */
  stated?: Readonly<Record<string, readonly Json[]>>;
}

/** Success only when the answer says that our object was changed, and to what was asked. */
function confirmChange(response: WireResponse, change: Change): WireAnswer<{ id: string }> {
  const answer = readAnswer(response);
  if (!answer.ok) return answer;
  const { account, key, id, values = {}, stated = {} } = change;
  const entries = change.changed(answer.data) ?? [];
  const ours = entries.filter((entry) => idAt(entry, key) === id);
  const failure = failureIn(answer.data, key, id);
  if (failure !== undefined) {
    // Named as changed and as failed, it is not certain that nothing was done.
    return { ok: false, error: ours.length > 0 ? { ...failure, outcome: 'unknown' } : failure };
  }
  if (ours.length === 0) return { ok: false, error: missing(key) };
  if (isOther(answer.data, 'advertiser_id', account))
    return differs(`${key} ${id}`, 'advertiser_id');
  for (const entry of ours) {
    for (const field of Object.keys(values)) {
      if (at(entry, field) === undefined) return { ok: false, error: missing(field) };
      if (!sameAsSent(values, entry, [field])) return differs(`${key} ${id}`, field);
    }
    for (const [field, allowed] of Object.entries(stated)) {
      const fits = allowed.some((value) => sameAsSent({ [field]: value }, entry, [field]));
      if (!fits) return differs(`${key} ${id}`, field);
    }
  }
  return { ok: true, value: { id } };
}

/** What `error_list` says against our change; undefined when it is empty, null or not there. */
function failureIn(data: unknown, key: string, id: string): WireError | undefined {
  const list = at(data, 'error_list') ?? [];
  if (!Array.isArray(list)) return errorOf('error_list', 'The error_list of TikTok is no list');
  if (list.length === 0) return undefined;
  const ours: unknown = list.find((entry) => idAt(entry, key) === id);
  if (ours === undefined) {
    const message = `TikTok reports a failure and does not name ${key} ${id} with it`;
    return errorOf('error_list', message);
  }
  // The pages name no code for an entry; its message is all there is.
  const number = wholeAt(ours, 'error_code') ?? wholeAt(ours, 'code') ?? -1;
  const code = number < 0 ? 'error_list' : String(number);
  return errorOf(code, textAt(ours, 'error_message') || `TikTok did not change ${key} ${id}`);
}

/** The paths that update an object return the object itself. */
const itself = (data: unknown): readonly unknown[] => [data];

// ---------- status ----------

const STATUSES: Readonly<Record<WireStatus, string>> = {
  active: 'ENABLE',
  paused: 'DISABLE',
  removed: 'DELETE',
};

interface StatusPath extends Pick<Change, 'key' | 'changed'> {
  path: string;
}
const STATUS_PATHS: Readonly<Partial<Record<WireObjectKind, StatusPath>>> = {
  campaign: {
    path: '/smart_plus/campaign/status/update/',
    key: 'campaign_id',
    changed: (data) => listAt(data, 'campaign_list'),
  },
  ad_group: {
    path: '/smart_plus/adgroup/status/update/',
    key: 'adgroup_id',
    changed: (data) => listAt(data, 'adgroup_list'),
  },
  ad: {
    path: '/smart_plus/ad/status/update/',
    key: 'smart_plus_ad_id',
    // Here TikTok lists bare ids and states one status for all of them.
    changed: (data) =>
      listAt(data, 'smart_plus_ad_ids')?.map((id) => ({
        smart_plus_ad_id: id,
        status: at(data, 'status'),
        operation_status: at(data, 'operation_status'),
      })),
  },
};

function statusPath(kind: WireObjectKind): StatusPath {
  const path = Object.hasOwn(STATUS_PATHS, kind) ? STATUS_PATHS[kind] : undefined;
  return path ?? refuse('not_supported', 'kind');
}

function statusWord(status: WireStatus): string {
  return Object.hasOwn(STATUSES, status) ? STATUSES[status] : refuse('not_supported', 'status');
}

/** `parentId` has no field at TikTok: the id alone names the object. */
export const setStatus: WireOperations['setStatus'] = operation({
  effect: 'change',
  build(ctx, { kind, id, status }) {
    const { path, key } = statusPath(kind);
    return post(path, {
      advertiser_id: checkId(ctx.accountId, 'accountId'),
      [`${key}s`]: [checkId(id, 'id')],
      operation_status: statusWord(status),
    });
  },
  parse(ctx, { kind, id, status }, response) {
    const { key, changed } = statusPath(kind);
    const wanted = [statusWord(status)];
    // The page says `status`; every other path of TikTok says `operation_status`.
    const stated = { status: wanted, operation_status: wanted };
    return confirmChange(response, { account: ctx.accountId, key, id, changed, stated });
  },
});

// ---------- budget ----------

/** With any other of these, `budget` is not what one day may cost at most. */
const FIXED_DAILY: Change['stated'] = {
  budget_mode: ['BUDGET_MODE_DYNAMIC_DAILY_BUDGET', 'BUDGET_MODE_DAY'],
  budget_auto_adjust_strategy: ['UNSET'],
  // Returned only for a budget that raises itself.
  current_budget: [null],
  scale_budget_setting: [null],
};

export const setBudget: WireOperations['setBudget'] = operation({
  effect: 'change',
  build(ctx, { kind, id, dailyMinor }) {
    if (kind !== 'campaign' && kind !== 'ad_group') refuse('not_supported', 'kind');
    const advertiser_id = checkId(ctx.accountId, 'accountId');
    const objectId = checkId(id, 'id');
    const budget = amountOf(dailyMinor, ctx, 'dailyMinor');
    return kind === 'campaign'
      ? post('/smart_plus/campaign/update/', { advertiser_id, campaign_id: objectId, budget })
      : post('/smart_plus/adgroup/budget/update/', {
          advertiser_id,
          budget: [{ adgroup_id: objectId, budget }],
        });
  },
  parse(ctx, { kind, id, dailyMinor }, response) {
    // This path answers an empty `data` and names nothing as changed, so it never confirms.
    if (kind !== 'campaign') {
      const nothing = { key: 'adgroup_id', id, changed: () => [] };
      return confirmChange(response, { account: ctx.accountId, ...nothing });
    }
    return confirmChange(response, {
      account: ctx.accountId,
      key: 'campaign_id',
      id,
      changed: itself,
      values: { budget: amountOf(dailyMinor, ctx, 'dailyMinor') },
      stated: FIXED_DAILY,
    });
  },
});

// ---------- the update of an ad group: end day and bid ----------

function updateAdGroup(ctx: WireContext, id: string, idField: string, values: Body) {
  return post('/smart_plus/adgroup/update/', {
    advertiser_id: checkId(ctx.accountId, 'accountId'),
    adgroup_id: checkId(id, idField),
    ...values,
  });
}

/** TikTok keeps the end on the ad group and changes one per request. */
function onlyAdGroup(ids: string[]): string {
  const [id] = ids;
  return id === undefined || ids.length !== 1 ? refuse('ad_group_count', 'adGroupIds') : id;
}

/** The id it gives back is the ad group's: that is what TikTok says it changed. */
export const setEndDay: WireOperations['setEndDay'] = operation({
  effect: 'change',
  build(ctx, { campaignId, adGroupIds, endDay }) {
    checkId(campaignId, 'campaignId');
    // A run from the start of its last day, or from now: refused when it would be over already.
    const { end } = runTimes(ctx, checkDay(endDay, 'endDay'), endDay);
    return updateAdGroup(ctx, onlyAdGroup(adGroupIds), 'adGroupIds', { schedule_end_time: end });
  },
  parse(ctx, { campaignId, adGroupIds, endDay }, response) {
    return confirmChange(response, {
      account: ctx.accountId,
      key: 'adgroup_id',
      id: onlyAdGroup(adGroupIds),
      changed: itself,
      values: {
        schedule_end_time: endOfDayUtc(endDay, ctx.timeZone),
        // With another type TikTok ignores the end.
        schedule_type: 'SCHEDULE_START_END',
      },
      stated: { campaign_id: [campaignId] },
    });
  },
});

/** The one amount that TikTok can change, under its name. */
function priceOf(ctx: WireContext, wanted: WireBid): Body {
  // The input has no goal. An amount that does not fit the ad group's is missing in the answer.
  const bid = bidOf('visits', wanted, ctx);
  if (bid.on === 'none') {
    // The way of bidding, an amount or none, stays what it was when the ad group was made.
    refuse('bid_not_supported', wanted.strategy === 'max_clicks' ? 'maxClickMinor' : 'strategy');
  }
  const { bid_type: _, ...price } = bidFields(bid);
  return price;
}

/** The goals each amount counts for; with another one TikTok has no use for it. */
const PRICE_GOALS: Readonly<Record<string, readonly Json[]>> = {
  bid_price: ['CLICK'],
  conversion_bid_price: [
    'CONVERT',
    'TRAFFIC_LANDING_PAGE_VIEW',
    'INSTALL',
    'IN_APP_EVENT',
    // Not named by the page of the update; our lead forms are created with it.
    'LEAD_GENERATION',
  ],
};

export const setBid: WireOperations['setBid'] = operation({
  effect: 'change',
  build(ctx, { kind, id, bid }) {
    if (kind !== 'ad_group') refuse('not_supported', 'kind');
    return updateAdGroup(ctx, id, 'id', priceOf(ctx, bid));
  },
  parse(ctx, { id, bid }, response) {
    const values = priceOf(ctx, bid);
    const [price = ''] = Object.keys(values);
    return confirmChange(response, {
      account: ctx.accountId,
      key: 'adgroup_id',
      id,
      changed: itself,
      values,
      // Without a bid of its own, or with another goal, the ad group does not use the amount.
      stated: { bid_type: ['BID_TYPE_CUSTOM'], optimization_goal: PRICE_GOALS[price] ?? [] },
    });
  },
});
