// Changes of what runs and what it costs (Q41.721 to Q41.724): status, budget, end day, bid, cap.
import { bidOf } from './bid.ts';
import { needSuccess, readAnswer } from './errors.ts';
import { toDecimalText, toMeta } from './money.ts';
import { actPath, digits, postRequest } from './request.ts';
import { futureEnd } from './time.ts';
import type { WireObjectKind, WireOperations, WireResponse, WireStatus } from './wire.ts';

/** Never `DELETED`: the figures of a deleted object vanish, those of an archived one stay. */
const STATUS: ReadonlyMap<WireStatus, string> = new Map([
  ['active', 'ACTIVE'],
  ['paused', 'PAUSED'],
  ['removed', 'ARCHIVED'],
]);

const WITH_STATUS: readonly WireObjectKind[] = ['campaign', 'ad_group', 'ad'];

/** Meta answers a change with `success` alone; the id is the one we asked for. */
const parseChanged = (response: WireResponse, idOf: () => string) =>
  readAnswer(response, (json) => {
    needSuccess(json);
    return { id: idOf() };
  });

export const setStatus: WireOperations['setStatus'] = {
  effect: 'change',
  build: (_ctx, { kind, id, status }) => {
    if (!WITH_STATUS.includes(kind)) throw new TypeError(`Meta has no status for a ${kind}`);
    const theirs = STATUS.get(status);
    if (!theirs) throw new TypeError(`Meta has no status ${status}`);
    return postRequest(`/${digits(id)}`, {}, { status: theirs });
  },
  parse: (_ctx, { id }, response) => parseChanged(response, () => id),
};

export const setBudget: WireOperations['setBudget'] = {
  effect: 'change',
  build: (ctx, { kind, id, dailyMinor }) => {
    if (kind !== 'campaign') throw new TypeError('the budget stands on the campaign');
    const budget = toMeta(dailyMinor, ctx.currency, ctx.currencyDigits);
    return postRequest(`/${digits(id)}`, {}, { daily_budget: budget });
  },
  parse: (_ctx, { id }, response) => parseChanged(response, () => id),
};

/** Meta keeps the end on each ad set and changes one in a request, so the caller sends one each. */
function onlyAdSet(adGroupIds: readonly string[]): string {
  const [id, ...others] = adGroupIds;
  if (id === undefined || others.length > 0) {
    throw new TypeError('Meta changes the end of one ad set at a time');
  }
  return digits(id);
}

export const setEndDay: WireOperations['setEndDay'] = {
  effect: 'change',
  build: (ctx, { adGroupIds, endDay }) =>
    postRequest(
      `/${onlyAdSet(adGroupIds)}`,
      {},
      // An absent end, or 0, would mean "no end" at Meta; `futureEnd` throws before that.
      { end_time: futureEnd(endDay, ctx.timeZone, ctx.now) },
    ),
  parse: (_ctx, { adGroupIds }, response) => parseChanged(response, () => onlyAdSet(adGroupIds)),
};

/**
 * A new amount on an ad set, or no cap any more on a campaign. The way back to a cap needs the
 * amounts of all its ad sets in one request, which the input does not have. What the amount counts
 * is said at `MetaBid`.
 */
export const setBid: WireOperations['setBid'] = {
  effect: 'change',
  build: (ctx, { kind, id, bid }) => {
    const { strategy, amount } = bidOf(ctx, bid);
    if (kind === 'ad_group' && amount !== null) {
      return postRequest(`/${digits(id)}`, {}, { bid_amount: amount });
    }
    if (kind === 'campaign' && amount === null) {
      return postRequest(`/${digits(id)}`, {}, { bid_strategy: strategy });
    }
    throw new TypeError('an ad set takes the amount of a bid, a campaign only its end');
  },
  parse: (_ctx, { id }, response) => parseChanged(response, () => id),
};

/**
 * What the account may cost in all: spent plus more, rounded down. `spend_cap` is read in Meta's
 * smallest unit but written in whole units of the currency. 0 would mean "no cap", so the smallest
 * amount stands in for it. A cap below what is already spent is refused by Meta, so `spentMinor`
 * must be fresh.
 */
function capText(spentMinor: number, moreMinor: number, currency: string, ours: number): string {
  // Each on its own first: a negative or broken part can hide in the sum.
  for (const part of [spentMinor, moreMinor]) toDecimalText(part, currency, ours);
  const cap = toDecimalText(spentMinor + moreMinor, currency, ours);
  return /[1-9]/.test(cap) ? cap : cap.replace(/0$/, '1');
}

export const setAccountCap: NonNullable<WireOperations['setAccountCap']> = {
  effect: 'change',
  build: (ctx, { moreMinor, spentMinor }) =>
    postRequest(
      actPath(ctx.accountId),
      {},
      { spend_cap: capText(spentMinor, moreMinor, ctx.currency, ctx.currencyDigits) },
    ),
  parse: (_ctx, _input, response) =>
    readAnswer(response, (json) => {
      needSuccess(json);
      return { ok: true };
    }),
};
