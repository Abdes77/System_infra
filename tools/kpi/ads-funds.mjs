// `node tools/kpi/ads-funds.mjs --only KAD15 [--gate] [--sample] [--seed n] [--tenants n] [--periods n]`:
// the measure of track TADY (autobuild/SPEC.md "KPIs of this track"): tenants charged twice for one
// period, or credited without a paid invoice, while events are repeated, reordered and dropped and
// the worker is killed. Built on the pattern of `pnpm kpi:billing` (billing.mjs).
//
//  1. Database `erp_ads_funds_kpi` is dropped, created and migrated. The tenants are spread over
//     `LANES` lanes. A lane has a Stripe stand-in of its own (tools/stripe-mock/server.mjs, a
//     process), one worker process at a time (ads-funds-worker.ts) and one clock for both, so its
//     tenants go through the months together and the lanes do not wait for each other.
//  2. Every tenant has a history (`historyOf`), made from the seed and its number alone: per month
//     what its owner asks for, what the card does, what is spent. A month has five moments (`scheduleOf`).
//  3. The stand-in sends its events here, not to the worker. Each is delivered at once, later, after
//     newer ones of the same customer, twice, or never.
//  4. The worker is started with a `FundsPoint` to die at. When it stands there it says so and never
//     goes on; it gets SIGKILL, and what else it was doing dies with it. The next one goes on.
//  5. At the end `judgeTenant` compares three things: what the owner asked for and what was spent
//     (written down here), the stand-in's own state (`GET /mock/ledger`, its credit notes) and the
//     rows. Its arithmetic is written here from contract section 8 (autobuild/steps/
//     TADY-contract.md); it calls nothing of the product.
//
// What is a fault, per tenant and month:
// - `twice`: the paid invoices of a month hold more media than the budgets asked for in it cost by
//   the day, less what was carried in;
// - `no_payment`: the ledger has money of an invoice that nobody paid, or more than it holds;
// - `not_credited`: an invoice is paid and the ledger does not know it;
// - `fee`: a paid invoice has another fee than the media on it and the tenant's percentage give
//   (contract section 6, rounded half away from zero). The percentage is the one the measure set.
//
// Every alarm is counted, and by invoice: how many were told of, how often one at most, and how many
// had their cause in the history (`causesOf`).
//
// Writes KAD15 into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from KAD_STEP, default
// TADYS14b). Exits 0 once measured; with `--gate`, 1 when the target is missed. Exits 1 without a
// reading when the run was too small to say anything (`kad15Reading`) or broke. `--sample` runs small
// (`SAMPLE`), judges the same and writes nothing. It removes its database, folder and processes at
// the end, also on SIGINT and SIGTERM.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseEnv } from 'node:util';
import { literal, psql } from '../db/lib.mjs';
import { DEFAULT_WEBHOOK_SECRET, signature } from '../stripe-mock/server.mjs';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const DATABASE = 'erp_ads_funds_kpi';
export const SEED = 20_261_224;
export const TENANTS = 1_000;
export const PERIODS = 10;
/** So many tenants have each history of `NAMED`. */
export const NAMED_MIN = 50;
export const SAMPLE = { tenants: 40, periods: 4 };
/** The fee of every tenant, in hundredths of a per cent: 15%. */
export const FEE_BP = 1_500;
const LANES = 4;
/** Commands a worker does at the same time. */
const PARALLEL = 8;

/** Every `FundsPoint` of packages/server/src/advertising/funds/deps.ts (a test compares them). */
export const POINTS = [
  'claimed',
  'draft',
  'stored',
  'line_advertising',
  'line_fee',
  'finalized',
  'opened',
  'paid',
  'void_marked',
  'voided',
  'credit_restored',
  'refund_booked',
  'credit_note',
];
export const EVENT_KINDS = ['repeated', 'reordered', 'dropped'];
/** Histories that must be there, and those that at least `NAMED_MIN` tenants must have. */
export const COMMON = [
  'first',
  'raise',
  'lowering',
  'renewal',
  'declined',
  'void',
  'stop',
  'refund',
];
export const NAMED = [
  'asked twice while paying',
  'asked three times while paying',
  'lowered after an early renewal',
  'draft made anew',
  'credit short of the minimum',
];

export const TARGETS = {
  KAD15:
    '0 of 10,000 tenant months charged twice, credited without a payment, not credited or with a wrong fee (1,000 tenants, 10 periods, events repeated, reordered and dropped, kills at every point)',
};

// ---------------------------------------------------------------------------------------------
// Days and amounts, written from contract section 8; nothing of the product is imported.

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const FIRST_MONTH = '2027-01';

const monthOf = (at) => new Date(at).toISOString().slice(0, 7);
const dayOf = (at) => new Date(at).toISOString().slice(0, 10);
const startOf = (month, ahead = 0) => {
  const [year, number] = month.split('-').map(Number);
  return Date.UTC(year, number - 1 + ahead, 1);
};
const monthAfter = (month, ahead = 1) => monthOf(startOf(month, ahead));
const daysIn = (month) => (startOf(month, 1) - startOf(month)) / DAY_MS;
/** The days left of the month of `at`, that day included. */
const daysLeft = (at) => daysIn(monthOf(at)) - new Date(at).getUTCDate() + 1;
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;
const addDays = (day, days) => dayOf(Date.parse(day) + days * DAY_MS);
/** `minor` for `part` of `whole` days, rounded up; exact, since both numbers are small. */
const shareUp = (minor, part, whole) => Math.ceil((minor * part) / whole);
/** The fee on this media, rounded half away from zero; exact, since both numbers are small. */
const feeOn = (mediaMinor, feeBp) => Math.floor((mediaMinor * feeBp + 5_000) / 10_000);
const sum = (items, of) => items.reduce((total, item) => total + of(item), 0);

// ---------------------------------------------------------------------------------------------
// The histories: made of the seed and the number of the tenant alone.

/** A generator of numbers from 0 to 1 (mulberry32) for these parts. */
export function rngOf(...parts) {
  let state = 0x9e3779b9;
  for (const part of parts) {
    state = Math.imul(state ^ (Number(part) + 0x7f4a7c15), 0x85ebca6b);
    state ^= state >>> 13;
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** A budget of so many of these is a whole amount for any number of days of 28, 30 or 31. */
const EXACT_UNIT = 28 * 15 * 31;
const UNITS = { least: 8, most: 60 };

/** Where a try stands while the job of every 15 minutes comes by. */
const JOB_BESIDE = [
  'claimed',
  'draft',
  'stored',
  'line_advertising',
  'finalized',
  'opened',
  'paid',
];

/** What the tenants with a number that ends in this digit do for certain. */
const FORCED = ['twice', 'thrice', 'lower', 'spoil', 'credit', 'late'];

/**
 * The history of tenant `i`: `months`, each with `act` (in the first half), `after` (once the
 * renewal for the next month is made), `renewal` (what the card does to it), `spend` (the share of
 * what is left) and `isJobFirst`. An action is `{ do: 'stop', refundNow }` or
 * `{ do: 'ask', budgets, hold, trouble, refusal, again, beside }`.
 */
export function historyOf(seed, i, periods) {
  const rng = rngOf(seed, i);
  const chance = (p) => rng() < p;
  const between = (from, to) => from + Math.floor(rng() * (to - from + 1));
  const pick = (list) => list[between(0, list.length - 1)];
  const isExact = i % 4 !== 3;
  const minorOf = (units) =>
    isExact ? units * EXACT_UNIT : units * EXACT_UNIT + between(1, 9_999);
  const force = FORCED[i % 10];
  const forcedMonth = Math.min(1 + (Math.floor(i / 10) % 4), Math.max(0, periods - 2));

  /** The units of the last budget asked for; null: collection has ended, or has not begun. */
  let asked = null;
  const refusalOf = (p) => {
    if (!chance(p)) return null;
    return pick([{ fail: 1 }, { fail: 1 }, { fail: 2 }, { confirm: true }]);
  };
  function ask({ count = 1, trouble = null, refusal = null, lower = false } = {}) {
    const from = asked ?? 0;
    const units = [];
    while (units.length < count) {
      const next = lower
        ? between(UNITS.least - 2, from - 2)
        : Math.max(UNITS.least, from) + between(2, 9);
      if (!units.includes(next)) units.push(next);
    }
    const last = units.at(-1);
    // Credit short of the minimum ends the collection that would begin with this charge.
    asked = trouble?.kind === 'credit' && asked === null ? null : last;
    return {
      do: 'ask',
      budgets: units.map(minorOf),
      hold: count > 1 ? (chance(0.7) ? 'paid' : 'opened') : null,
      trouble,
      refusal,
      /** After trouble or a kill: the owner asks again at once, or a while later. */
      again: chance(0.5) ? 'now' : 'later',
    };
  }
  const credit = () => ({ kind: 'credit', shortMinor: between(1, 49) });
  const spoil = () => ({ kind: chance(0.5) ? 'deleted' : 'line' });
  function stop() {
    asked = null;
    return { do: 'stop', refundNow: chance(0.7) };
  }
  const canRaise = () => asked < UNITS.most;
  const canLower = () => asked >= UNITS.least + 2;
  function change(isFree) {
    const at = rng();
    if (at < 0.16) return canRaise() ? ask({ refusal: refusalOf(0.25) }) : null;
    if (at < 0.28) return canLower() ? ask({ lower: true }) : null;
    if (!isFree) return null;
    if (at < 0.34) return canRaise() ? ask({ count: 2 }) : null;
    if (at < 0.38) return canRaise() ? ask({ count: 3 }) : null;
    if (at < 0.42) return canRaise() ? ask({ trouble: spoil() }) : null;
    if (at < 0.44) return canRaise() ? ask({ trouble: credit() }) : null;
    if (at < 0.52) return stop();
    return null;
  }
  const begin = () => {
    const at = rng();
    if (at < 0.1) return ask({ count: 2 });
    if (at < 0.16) return ask({ trouble: spoil() });
    return ask({ refusal: refusalOf(0.1) });
  };

  // Drawn apart, so that the rest of a history does not depend on it.
  const besides = rngOf(seed, 15_485_863, i);
  const withJob = (action) => {
    const isBeside = besides() < 0.3;
    const point = JOB_BESIDE[Math.floor(besides() * JOB_BESIDE.length)];
    return action?.do === 'ask' ? { ...action, beside: isBeside ? point : null } : action;
  };

  const months = [];
  for (let m = 0; m < periods; m += 1) {
    const isForced = m === forcedMonth;
    // Nothing may end the collection before the month of what this tenant does for certain.
    const isFree = force === undefined || force === 'late' || m > forcedMonth;
    const month = { act: null, after: null, renewal: null, spend: pick([0, 0.4, 0.8, 0.95, 1]) };
    month.isJobFirst = chance(0.4);
    if (asked === null) {
      if (m === 0 && force === 'late') month.after = begin();
      else if (m === 0 && force === 'credit' && i % 20 === 4)
        month.act = ask({ trouble: credit() });
      else if (m === 0) month.act = isFree ? begin() : ask();
      else if (force === 'credit' && m <= forcedMonth) month.act = ask();
      else if (chance(0.6)) month.act = begin();
    } else if (isForced && force === 'twice') month.act = ask({ count: 2 });
    else if (isForced && force === 'thrice') month.act = ask({ count: 3 });
    else if (isForced && force === 'spoil') month.act = ask({ trouble: spoil() });
    else if (isForced && force === 'credit') month.act = ask({ trouble: credit() });
    else month.act = change(isFree);
    if (asked !== null && m < periods - 1) {
      if (isForced && force === 'lower' && canLower()) month.after = ask({ lower: true });
      else {
        if (isFree) month.renewal = refusalOf(0.15);
        if (month.after === null && chance(0.6)) month.after = change(isFree);
      }
    }
    month.act = withJob(month.act);
    month.after = withJob(month.after);
    months.push(month);
  }
  return { seed, tenant: i, months };
}

/** A history in one line, for a tenant with a fault. */
export function historyText({ seed, tenant, months }) {
  const refusal = (r) => (r ? (r.fail ? ` declined x${r.fail}` : ' bank asks') : '');
  const text = (action) => {
    if (!action) return null;
    if (action.do === 'stop') return action.refundNow ? 'stop, refund now' : 'stop';
    const { budgets, hold, trouble, beside } = action;
    const job = beside ? ` (job at ${budgets.length > 1 ? hold : beside})` : '';
    const what = trouble ? ` ${trouble.kind}${trouble.shortMinor ?? ''}` : '';
    return `ask ${budgets.join(`>`)}${hold ? ` (at ${hold})` : ''}${job}${what}${refusal(action.refusal)}`;
  };
  const lines = months.map((month, m) => {
    const parts = [text(month.act), `spend ${month.spend}`];
    if (month.renewal) parts.push(`renewal${refusal(month.renewal)}`);
    if (month.after) parts.push(`after: ${text(month.after)}`);
    return `${monthAfter(FIRST_MONTH, m)} ${parts.filter(Boolean).join(', ')}`;
  });
  return `seed ${seed}, tenant ${tenant}: ${lines.join('; ')}`;
}

// ---------------------------------------------------------------------------------------------
// The verdict (pure).

const billed = ({ mediaMinor, feeMinor, taxMinor }) => mediaMinor + feeMinor + taxMinor;
/** Whether money came for an invoice of the stand-in's ledger: by card, or from customer credit. */
const isCovered = (invoice) =>
  invoice.status === 'paid' && invoice.paidMinor + invoice.creditUsedMinor >= billed(invoice);
/** Stripe marked it paid and left the rest, too small to charge, as a debt on the balance. */
const isShort = (invoice) => {
  const gap = billed(invoice) - invoice.creditUsedMinor;
  return invoice.status === 'paid' && invoice.paidMinor === 0 && gap > 0 && gap < 50;
};

const isRenewal = (charge) => charge.purpose === 'renewal';
/** Whether a renewal, or a first charge, that was not replaced is for this month. */
const covers = ({ purpose, state, period, throughMonth }, month) =>
  state !== 'void' &&
  (purpose === 'renewal'
    ? throughMonth === month
    : purpose === 'first' && period.slice(0, 7) <= month && month <= throughMonth);
const nothing = () => ({
  /** The budget in force; the one asked for last. Null: none. */
  held: null,
  asked: null,
  /** A renewed budget for a month ahead: `{ budget, month }`, an object of this state alone. */
  next: null,
  /** The months that are paid. */
  covered: new Set(),
});

/** A renewal that was paid: for a month ahead a higher budget holds only from then on. */
function renewed(state, at, { budgetMinor: budget, throughMonth: month }) {
  if (month > monthOf(at) && budget > (state.held ?? 0)) state.next = { budget, month };
  else {
    state.held = budget;
    state.next = null;
  }
  state.covered.add(month);
}

/**
 * What the budgets of one moment cost by the day, step by step, and what they leave in force. A
 * lower one holds at once. `wayOf(budget)`: `paid`, `free` when it was charged nothing (what was
 * left or already paid covered it), or null: then it costs nothing and holds nothing. `renewals`:
 * made in this moment, by the job that ran beside its first ask and before the next ones.
 */
function walk(state, { at, budgets }, wayOf, renewals) {
  const month = monthOf(at);
  const following = monthAfter(month);
  /** Still nothing in force: the first charge, from which is taken off what is left. */
  let isFirst = state.held === null;
  // With fewer than 10 days left a first charge pays for the next month too.
  const isShortRest = isFirst && daysLeft(at) < 10;
  const withNext = () => isShortRest || state.covered.has(following);
  let cost = 0;
  for (const [i, budget] of budgets.entries()) {
    if (i === 1) for (const charge of renewals) renewed(state, at, charge);
    state.asked = budget;
    const held = state.held ?? 0;
    const next = Math.min(state.next?.budget ?? held, budget);
    if (state.next) state.next.budget = next;
    const way = budget > held ? wayOf(budget) : null;
    if (budget <= held) state.held = budget;
    if (way === null) continue;
    if (way === 'free') isFirst = false;
    else {
      cost += shareUp(budget - held, daysLeft(at), daysIn(month));
      if (withNext()) cost += budget - next;
    }
    state.held = budget;
    state.next = null;
    state.covered.add(month);
    if (isShortRest) state.covered.add(following);
  }
  if (budgets.length === 1) for (const charge of renewals) renewed(state, at, charge);
  return { cost, isFirst };
}

/**
 * How the tenant stands at `until`, when `paid` are the charges that money came for: replayed from
 * the beginning. `groups`: every moment it asked at, with its cost.
 */
function replay(moments, paid, until) {
  const state = nothing();
  const groups = [];
  // One that was replaced before its money was known changed no budget; its money is in `left`.
  const renewals = paid.filter((charge) => isRenewal(charge) && charge.state !== 'void');
  const isBeside = ({ createdAt }) =>
    moments.some(({ at, budgets }) => at === createdAt && budgets !== null);
  const events = [
    ...moments.map((moment) => ({ at: moment.at, rank: 0, moment })),
    ...renewals
      .filter((charge) => !isBeside(charge))
      .map((charge) => ({ at: charge.createdAt, rank: 1, charge })),
  ]
    .filter(({ at }) => at <= until)
    .sort((a, b) => a.at - b.at || a.rank - b.rank);
  const begin = (month) => {
    if (!state.next || state.next.month > month) return;
    state.held = state.next.budget;
    state.next = null;
  };
  for (const [i, { at, moment, charge }] of events.entries()) {
    begin(monthOf(at));
    if (charge) renewed(state, at, charge);
    else if (moment.budgets === null) {
      Object.assign(state, nothing(), { covered: state.covered });
    } else {
      const later = events.slice(i + 1).find((event) => event.moment?.budgets)?.at ?? Infinity;
      const isMine = ({ createdAt }) => createdAt >= at && createdAt < later;
      const wayOf = (budget) => {
        const mine = paid.filter((one) => !isRenewal(one) && isMine(one));
        const ways = mine.filter(({ budgetMinor }) => budgetMinor === budget);
        if (ways.length === 0) return null;
        return ways.some(({ paidBy }) => paidBy) ? 'paid' : 'free';
      };
      const beside = renewals.filter(({ createdAt }) => createdAt === at);
      groups.push({ at, later, ...walk(state, moment, wayOf, beside) });
    }
  }
  if (Number.isFinite(until)) begin(monthOf(until));
  return { ...state, groups };
}

/** What a renewal may hold: the budget asked for, less what is left beyond the days before it. */
function renewalAllowed({ asked, held }, charge, { leftMinor, began, lastSpent }) {
  if (asked === null) return 0;
  const { createdAt: at, throughMonth: month } = charge;
  const today = dayOf(at);
  const isRunning = month === monthOf(at);
  const isLate = new Date(at).getUTCDate() > 2 || began?.slice(0, 7) === month;
  const [payDays, until] =
    isRunning && isLate
      ? [daysLeft(at), addDays(today, -1)]
      : [daysIn(month), addDays(`${month}-01`, -1)];
  // Spending is waited for since the last day that is known, at most 35 days.
  const settled = [addDays(today, -35), began && addDays(began, -1), lastSpent]
    .filter(Boolean)
    .sort()
    .at(-1);
  const openDays = Math.max(0, daysBetween(settled, until));
  const need = shareUp(held ?? 0, 1, daysIn(until.slice(0, 7))) * openDays;
  const carried = Math.max(0, leftMinor - need);
  return Math.max(0, shareUp(asked, payDays, daysIn(month)) - carried);
}

/**
 * The faults of one tenant, each `{ kind, month, text }`, which kinds of history it had, and `sums`:
 * for each renewal and each moment of asking what was paid less what was due (0: exactly that).
 * - `log`: what was done, in order: first `{ do: 'fee', feeBp }`, the tenant's fee, then `{ do: 'ask', at, budgets, held, cut }` (one entry per moment;
 *   `cut`: a kill came before the answer),
 *   `{ do: 'stop', at }`, `{ do: 'spend', at, day, spendMinor }`, `{ do: 'spoiled', chargeId, invoiceId }`,
 *   `{ do: 'declined' }`; times in ms;
 * - `invoices`: the rows of `GET /mock/ledger`, oldest first; `refunds`: the media that credit notes
 *   of the stand-in took off them, `{ at, invoiceId, mediaMinor }`, `at` when that was decided;
 * - `charges`: `{ id, purpose, period, throughMonth, budgetMinor, state, invoiceId, createdAt }`;
 *   `received`: the ledger rows of that kind, `{ chargeId, invoiceId, mediaMinor }`.
 */
export function judgeTenant(facts) {
  let best = null;
  for (const log of logsOf(facts)) {
    const verdict = judge({ ...facts, log });
    if (!best || verdict.faults.length < best.faults.length) best = verdict;
    if (best.faults.length === 0) break;
  }
  return best;
}

/**
 * What the owner may have asked for. Of several budgets that a kill cut off (`cut`), one before the
 * last that left no charge had no answer and may not have come through: a lowering leaves no trace.
 * So the log is taken with it and without it. The last budget was asked for again until it was
 * answered, and all that was answered or made a charge is certain.
 */
function logsOf({ log, charges }) {
  let logs = [log];
  for (const [i, { do: what, at, budgets, cut }] of log.entries()) {
    if (what !== 'ask' || !cut) continue;
    const isKnown = (budget) =>
      charges.some((one) => one.createdAt === at && one.budgetMinor === budget);
    for (const budget of budgets.slice(0, -1).filter((one) => !isKnown(one))) {
      const without = (one) =>
        one.with(i, { ...one[i], budgets: one[i].budgets.filter((other) => other !== budget) });
      logs = logs.flatMap((one) => [one, without(one)]);
    }
  }
  return logs;
}

function judge({ log, invoices, refunds, charges, received }) {
  const faults = [];
  const sums = [];
  const fault = (kind, month, text) => faults.push({ kind, month, text });
  const chargeById = new Map(charges.map((charge) => [charge.id, charge]));

  // ---- Credited for what was paid, and for nothing else ----
  const credited = new Map();
  for (const row of received) {
    credited.set(row.invoiceId, (credited.get(row.invoiceId) ?? 0) + row.mediaMinor);
  }
  for (const [invoiceId, mediaMinor] of credited) {
    const invoice = invoices.find(({ id }) => id === invoiceId);
    const paidMinor = invoice && isCovered(invoice) ? invoice.mediaMinor : 0;
    if (mediaMinor > paidMinor || !(invoice && isCovered(invoice))) {
      const { chargeId } = received.find((row) => row.invoiceId === invoiceId);
      const month = chargeById.get(chargeId)?.period.slice(0, 7) ?? null;
      fault('no_payment', month, `${invoiceId}: ${mediaMinor} credited, ${paidMinor} paid`);
    }
  }
  const { feeBp } = log.find((e) => e.do === 'fee') ?? {};
  // Without it every fee would pass.
  if (!Number.isSafeInteger(feeBp)) throw new Error('the log does not say what the fee is');
  const paid = [];
  for (const invoice of invoices.filter(isCovered)) {
    const charge = chargeById.get(invoice.chargeId);
    if (!charge) {
      fault('twice', null, `${invoice.id}: ${invoice.mediaMinor} paid for no charge`);
      continue;
    }
    paid.push({ ...charge, mediaMinor: invoice.mediaMinor, paidBy: invoice.id });
    const known = credited.get(invoice.id) ?? 0;
    if (!credited.has(invoice.id) || known < invoice.mediaMinor) {
      const text = `${invoice.id}: ${invoice.mediaMinor} paid, ${known} credited`;
      fault('not_credited', charge.period.slice(0, 7), text);
    }
    const due = feeOn(invoice.mediaMinor, feeBp);
    if (invoice.feeMinor !== due) {
      const text = `${invoice.id}: a fee of ${invoice.feeMinor} on ${invoice.mediaMinor}, ${due} due`;
      fault('fee', charge.period.slice(0, 7), text);
    }
  }
  // A charge of nothing holds without an invoice; it stands where it was made.
  for (const charge of charges) {
    if (charge.state !== 'paid' || charge.invoiceId !== null) continue;
    if (paid.some(({ id }) => id === charge.id)) continue;
    const before = paid.findIndex(({ createdAt, id }) =>
      createdAt === charge.createdAt ? id > charge.id : createdAt > charge.createdAt,
    );
    paid.splice(before < 0 ? paid.length : before, 0, { ...charge, mediaMinor: 0, paidBy: null });
  }

  // ---- Not charged more than was asked for ----
  // Collection also ends with a first charge or a renewal that Stripe counted as paid without money.
  const ends = invoices
    .filter(isShort)
    .map(({ chargeId }) => chargeById.get(chargeId))
    .filter((charge) => charge && charge.purpose !== 'raise');
  const moments = [
    ...log.filter((e) => e.do === 'ask').map(({ at, budgets }) => ({ at, budgets })),
    ...log.filter((e) => e.do === 'stop').map(({ at }) => ({ at, budgets: null })),
    ...ends.map(({ createdAt }) => ({ at: createdAt, budgets: null })),
  ];
  const spent = log.filter((e) => e.do === 'spend');
  /** What is left of these payments at that moment, by the stand-in and what was spent. */
  const leftAt = (before, at) =>
    sum(before, ({ mediaMinor }) => mediaMinor) -
    sum(
      spent.filter((e) => e.at <= at),
      ({ spendMinor }) => spendMinor,
    ) -
    sum(
      refunds.filter((e) => e.at <= at && before.some(({ paidBy }) => paidBy === e.invoiceId)),
      ({ mediaMinor }) => mediaMinor,
    );

  for (const [k, charge] of paid.entries()) {
    if (!isRenewal(charge) || charge.mediaMinor === 0) continue;
    const before = paid.slice(0, k);
    const at = charge.createdAt;
    const first = before.findLast(({ purpose }) => purpose === 'first');
    const lastSpent = spent
      .filter((e) => e.at <= at && e.day >= addDays(dayOf(at), -35))
      .map(({ day }) => day)
      .sort()
      .at(-1);
    // Made beside an ask it is for the first budget of that moment: the next ones came after it.
    const until = moments.map((moment) =>
      moment.at === at ? { at, budgets: moment.budgets?.slice(0, 1) ?? null } : moment,
    );
    // Nothing more is due for a month that is paid, also when its money is spent already.
    const allowed = before.some((one) => covers(one, charge.throughMonth))
      ? 0
      : renewalAllowed(replay(until, before, at), charge, {
          leftMinor: leftAt(before, at),
          began: first ? dayOf(first.createdAt) : null,
          lastSpent,
        });
    sums.push(charge.mediaMinor - allowed);
    if (charge.mediaMinor > allowed) {
      const text = `renewal ${charge.paidBy}: ${charge.mediaMinor} paid, at most ${allowed} due`;
      fault('twice', charge.throughMonth, text);
    }
  }

  const { groups } = replay(moments, paid, Number.POSITIVE_INFINITY);
  const asked = paid.filter((charge) => !isRenewal(charge) && charge.mediaMinor > 0);
  for (const charge of asked) {
    if (groups.some(({ at, later }) => charge.createdAt >= at && charge.createdAt < later))
      continue;
    const text = `${charge.paidBy}: ${charge.mediaMinor} paid before anything was asked for`;
    fault('twice', charge.period.slice(0, 7), text);
  }
  for (const { at, later } of groups) {
    const isMine = ({ createdAt }) => createdAt >= at && createdAt < later;
    const mine = asked.filter(isMine);
    if (mine.length === 0) continue;
    const from = paid.indexOf(mine[0]);
    const to = paid.indexOf(mine.at(-1));
    // By what was paid until then: a renewal that came later says nothing about this moment.
    const known = replay(moments, paid.slice(0, to + 1), at);
    const { cost, isFirst } = known.groups.find((group) => group.at === at);
    const allowed = isFirst
      ? Math.max(0, cost - Math.max(0, leftAt(paid.slice(0, from), at)))
      : cost;
    const total = sum(mine, ({ mediaMinor }) => mediaMinor);
    sums.push(total - allowed);
    if (total > allowed) {
      const ids = mine.map(({ paidBy }) => paidBy).join(', ');
      fault(
        'twice',
        monthOf(at),
        `asked on ${dayOf(at)}, ${ids}: ${total} paid, at most ${allowed} due`,
      );
    }
  }
  return { faults, kinds: kindsOf({ log, invoices, charges, paid }), sums };
}

/**
 * The alarms the histories themselves ask for, as `<code> <invoice>`: an invoice Stripe marked paid
 * without money, and one that a history added a line to (`foreign`: their ids).
 */
const causesOf = ({ foreign, verdicts }) => [
  ...verdicts
    .flatMap(({ facts }) => facts.invoices.filter(isShort))
    .map(({ id }) => `paid_without_money ${id}`),
  ...foreign.map((id) => `invoice_mismatch ${id}`),
];

/** The kinds of history a tenant had, by what happened and not by what was planned. */
function kindsOf({ log, invoices, charges, paid }) {
  const kinds = new Set(paid.filter(({ paidBy }) => paidBy).map(({ purpose }) => purpose));
  const has = (kind, isThere) => isThere && kinds.add(kind);
  const asks = log.filter((e) => e.do === 'ask');
  const asLong = (n) => asks.some(({ held, budgets }) => held && budgets.length >= n);
  has(
    'declined',
    log.some((e) => e.do === 'declined'),
  );
  has(
    'stop',
    log.some((e) => e.do === 'stop'),
  );
  has(
    'void',
    invoices.some(({ status }) => status === 'void'),
  );
  has(
    'refund',
    invoices.some((invoice) => isCovered(invoice) && invoice.refundedMinor > 0),
  );
  has(
    'asked twice while paying',
    asks.some(({ held, budgets }) => held && budgets.length === 2),
  );
  has('asked three times while paying', asLong(3));
  has('credit short of the minimum', invoices.some(isShort));
  const isMadeAnew = ({ chargeId, invoiceId }) =>
    invoices.some((invoice) => invoice.chargeId === chargeId && invoice.id !== invoiceId);
  has(
    'draft made anew',
    log.some((e) => e.do === 'spoiled' && isMadeAnew(e)),
  );
  for (const [i, { at, budgets }] of asks.entries()) {
    const before = asks[i - 1]?.budgets.at(-1);
    if (before === undefined || budgets.at(-1) >= before) continue;
    if (log.some((e) => e.do === 'stop' && e.at > asks[i - 1].at && e.at <= at)) continue;
    kinds.add('lowering');
    const isAhead = ({ purpose, createdAt, throughMonth, paidBy }) =>
      purpose === 'renewal' && paidBy && createdAt < at && throughMonth > monthOf(at);
    // One the lowering itself replaced was not paid early.
    has(
      'lowered after an early renewal',
      paid.some((one) => isAhead(one) && charges.find(({ id }) => id === one.id).state === 'paid'),
    );
  }
  return kinds;
}

/**
 * KAD15. `kills`: `{ point, signal, wasWaiting }` per worker that stood at its point; `events`: how
 * many were `repeated`, `reordered`, `dropped`; `kinds`: tenants per kind of history; `faults`: per
 * fault `{ tenant, kind, month }`. Throws when the run says nothing.
 */
export function kad15Reading({ tenants, periods, seed, kills, events, kinds, faults, extra = '' }) {
  if (!(tenants >= TENANTS)) throw new Error(`${tenants} tenants, fewer than ${TENANTS}`);
  if (!(periods >= PERIODS)) throw new Error(`${periods} periods, fewer than ${PERIODS}`);
  const landed = Object.fromEntries(POINTS.map((point) => [point, 0]));
  for (const { point, signal, wasWaiting } of kills) {
    if (signal === 'SIGKILL' && wasWaiting && point in landed) landed[point] += 1;
  }
  const without = POINTS.filter((point) => landed[point] === 0);
  if (without.length > 0) throw new Error(`no kill landed at ${without.join(', ')}`);
  const missing = EVENT_KINDS.filter((kind) => !(events[kind] > 0));
  if (missing.length > 0) throw new Error(`no event was ${missing.join(' or ')}`);
  const absent = COMMON.filter((kind) => !(kinds[kind] > 0));
  if (absent.length > 0) throw new Error(`no history with: ${absent.join(', ')}`);
  const rare = NAMED.filter((kind) => !(kinds[kind] >= NAMED_MIN));
  if (rare.length > 0) {
    const counts = rare.map((kind) => `${kind} ${kinds[kind] ?? 0}`).join(', ');
    throw new Error(`fewer than ${NAMED_MIN} tenants with: ${counts}`);
  }
  const months = new Set(faults.map(({ tenant, month }) => `${tenant} ${month}`));
  const ofKind = (kind) => faults.filter((one) => one.kind === kind).length;
  const listed = (counts, names) => names.map((name) => `${name} ${counts[name]}`).join(', ');
  const value = months.size;
  const detail =
    `${value} of ${tenants * periods} tenant months (${tenants} tenants, ${periods} periods, seed ${seed}): ` +
    `${ofKind('twice')} charged twice, ${ofKind('no_payment')} credited without a payment, ` +
    `${ofKind('not_credited')} paid and not credited, ${ofKind('fee')} with a wrong fee; ` +
    `kills with SIGKILL by point: ${listed(landed, POINTS)}; events: ${listed(events, EVENT_KINDS)}; ` +
    `tenants by history: ${listed(kinds, [...COMMON, ...NAMED])}${extra}`;
  return { value, pass: value === 0, detail };
}

// ---------------------------------------------------------------------------------------------
// One lane: a stand-in, a worker, a clock and some tenants.

/** The command was under way when its worker died. */
export class Died extends Error {}

const POINTS_OF_A_TRY = POINTS.slice(0, POINTS.indexOf('void_marked'));
/** The lease of a try (10 minutes) is over after this time, and a synced invoice is read again. */
const LATER_MS = 20 * MINUTE_MS;

async function each(items, limit, work) {
  const waiting = [...items];
  const run = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, waiting.length) }, run));
}

const isRace = ({ budgets }) => budgets.length > 1;

/** The points that what the owners do in a step can reach. */
function pointsOf(actions) {
  const asks = actions.filter((action) => action?.do === 'ask');
  const isStopping = actions.some((action) => action?.do === 'stop');
  return [
    ...(asks.length > 0 ? POINTS_OF_A_TRY : []),
    ...(isStopping || asks.some(isRace) ? ['void_marked'] : []),
    ...(asks.some((ask) => isRace(ask) && ask.hold === 'opened') ? ['voided'] : []),
    ...(asks.some(({ trouble }) => trouble?.kind === 'credit') ? ['credit_restored'] : []),
  ];
}

/**
 * The steps of a lane, `{ at, kind, m, points, tries }`, in the order of time; `m` is the number of
 * the month, `tries` about how many charges are made. In each: `act` (a day from the 6th to the 16th), `spend` (6 days before the next month),
 * `renew` (5), `after` (4) and `retry` (2). The last month ends after its spending.
 */
export function scheduleOf(histories, periods, rng) {
  const steps = [];
  const reached = (actions) => [
    pointsOf(actions),
    actions.filter((action) => action?.do === 'ask').length,
  ];
  for (let m = 0; m < periods; m += 1) {
    const month = monthAfter(FIRST_MONTH, m);
    const noon = (days) => startOf(month) + days * DAY_MS + DAY_MS / 2;
    const add = (kind, at, points = [], tries = 0) => steps.push({ at, kind, m, points, tries });
    const plans = histories.map(({ months }) => months[m]);
    add('act', noon(5 + Math.floor(rng() * 11)), ...reached(plans.map(({ act }) => act)));
    add('spend', noon(daysIn(month) - 6));
    if (m === periods - 1) break;
    add('renew', noon(daysIn(month) - 5), [...POINTS_OF_A_TRY], Math.ceil(histories.length / 3));
    add('after', noon(daysIn(month) - 4), ...reached(plans.map(({ after }) => after)));
    add('retry', noon(daysIn(month) - 2));
  }
  // Money goes back in the first step after a stop whose job finds the day come.
  for (const { months } of histories) {
    let due = null;
    for (const step of steps.filter(
      ({ kind }) => kind === 'act' || kind === 'renew' || kind === 'after',
    )) {
      const action = step.kind === 'renew' ? null : months[step.m][step.kind];
      if (action) {
        due = action.do === 'stop' ? step.at + (action.refundNow ? 7 : 30) * DAY_MS : null;
      } else if (due !== null && step.at >= due && step.kind !== 'after') {
        due = null;
        for (const point of ['refund_booked', 'credit_note']) {
          if (!step.points.includes(point)) step.points.push(point);
        }
      }
    }
  }
  return steps;
}

/**
 * Runs the histories and answers what happened: `{ members, kills, events, alarms, told, foreign,
 * besides }`; `told`: every alarm that was raised, `{ code, invoiceId }`; `foreign`: the invoices a
 * history added a line to.
 * - `standIn`: `{ url, onEvent }`; `onEvent(listener)` is called once, the listener with every payload;
 * - `startWorker({ arm, onDeath, onAlarm, onForeignLine })`: `{ call(command), stop() }`; `onDeath(kill)` is called
 *   before the calls under way reject with `Died`; `arm` null: it never dies;
 * - `mayDie(step)`: whether a worker may be killed in this step of `scheduleOf`.
 */
export async function runLane({
  histories,
  periods,
  seed,
  lane = 0,
  standIn,
  startWorker,
  mayDie = () => true,
  log = () => {},
}) {
  const rng = rngOf(seed, 7_919, lane);
  const members = [];
  const memberOf = new Map();
  const kills = [];
  const alarms = {};
  const told = [];
  const foreign = [];
  /** How often the job came by while a try was under way. */
  let besides = 0;
  const events = { made: 0, delivered: 0, repeated: 0, reordered: 0, dropped: 0 };
  const killed = Object.fromEntries(POINTS.map((point) => [point, 0]));
  let clock = startOf(FIRST_MONTH);
  let nextId = 1;
  const steps = scheduleOf(histories, periods, rng);
  let armedFrom = 0;

  async function control(path, body = {}) {
    const res = await fetch(`${standIn.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = `stand-in: ${path} answered ${res.status}: ${await res.text()}`;
    throw Object.assign(new Error(text), { status: res.status });
  }

  // ---- The worker ----

  /** The next step a worker may die in, with the point that saw the fewest kills so far. */
  function nextArm() {
    const step = steps.find((one, k) => k >= armedFrom && one.points.length > 0 && mayDie(one));
    if (!step) return null;
    const fewest = Math.min(...step.points.map((point) => killed[point]));
    const open = step.points.filter((point) => killed[point] === fewest);
    const point = open[Math.floor(rng() * open.length)];
    const isRare = !POINTS_OF_A_TRY.includes(point);
    return {
      point,
      after: isRare ? 0 : Math.floor(rng() * Math.min(5, step.tries)),
      from: step.at - LATER_MS,
    };
  }
  let worker = null;
  const start = (arm) => {
    worker = startWorker({
      arm,
      onDeath(kill) {
        kills.push(kill);
        killed[kill.point] += 1;
        log(`killed at ${kill.point}`);
        start(nextArm());
      },
      onAlarm(alarm) {
        alarms[alarm.code] = (alarms[alarm.code] ?? 0) + 1;
        told.push(alarm);
      },
      // Not from the answer of the ask: a kill can come before it.
      onForeignLine: (invoiceId) => foreign.push(invoiceId),
    });
    worker.arm = arm;
    // Whoever calls next hears of a worker that did not start.
    worker.ready?.catch(() => {});
  };
  /** Before step `k`: one worker dies in each, so whoever comes after it is armed for the next. */
  async function arm(k) {
    armedFrom = k;
    const step = steps[k];
    const canDie = step?.points.length > 0;
    const isFit =
      worker?.arm && step && (!canDie || (mayDie(step) && step.points.includes(worker.arm.point)));
    if (!isFit) {
      await worker?.stop();
      start(nextArm());
    }
    armedFrom = k + 1;
  }
  /** What the command answers, or `Died`. An error of the product ends the measure: no reading. */
  async function call(op, input) {
    const id = nextId;
    nextId += 1;
    try {
      return await worker.call({ id, op, now: clock, ...input });
    } catch (error) {
      if (error instanceof Died) return Died;
      const whose = histories[input.i] ? ` of ${historyText(histories[input.i])}` : '';
      throw new Error(`${op}${whose}: ${error.message}`);
    }
  }

  // ---- The events ----

  const queue = [];
  const loose = new Set();
  /** The newest event delivered so far, by whom it is about. */
  const newest = new Map();
  standIn.onEvent((payload) => {
    const { type, data } = JSON.parse(payload);
    const { customer, payment_intent: intent, id } = data.object;
    const member = memberOf.get(customer);
    events.made += 1;
    if (member && type === 'invoice.payment_failed') member.log.push({ do: 'declined', at: clock });
    if (member && type === 'invoice.payment_action_required') member.toPay = id;
    const draw = rngOf(seed, 104_729, lane, events.made)();
    const event = {
      payload,
      about: customer ?? intent ?? id,
      number: events.made,
      times: draw < 0.2 || (draw >= 0.5 && draw < 0.6) ? 2 : 1,
      sent: 0,
    };
    if (draw >= 0.85) events.dropped += 1;
    else if (draw < 0.5) {
      const sending = deliver(event).finally(() => loose.delete(sending));
      sending.catch(() => {});
      loose.add(sending);
    } else queue.push({ ...event, isLate: draw >= 0.7 });
  });

  /** Gives an event to the product, signed anew as Stripe does; one that was not taken comes again. */
  async function deliver(event) {
    while (event.sent < event.times) {
      const isOverdue = (newest.get(event.about) ?? 0) > event.number;
      const answer = await call('event', {
        payload: event.payload,
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signature(event.payload, DEFAULT_WEBHOOK_SECRET),
        },
      });
      if (answer === Died || answer.status >= 500) {
        event.refusals = (event.refusals ?? 0) + 1;
        if (event.refusals > 20) throw new Error('an event was refused 20 times');
        queue.push({ ...event, isLate: false });
        return;
      }
      if (answer.status !== 200) throw new Error(`an event was answered ${answer.status}`);
      event.sent += 1;
      events.delivered += 1;
      if (event.sent === 2) events.repeated += 1;
      if (event.sent === 1 && isOverdue) events.reordered += 1;
      newest.set(event.about, Math.max(newest.get(event.about) ?? 0, event.number));
    }
  }
  /** Delivers what waited, the newest of a customer first; `isLate` ones wait for the next step. */
  async function flush(isLast = false) {
    await Promise.all(loose);
    for (let rounds = 0; rounds < (isLast ? 5 : 1); rounds += 1) {
      const due = queue.filter((event) => isLast || !event.isLate);
      const later = queue.filter((event) => !due.includes(event));
      queue.splice(0, queue.length, ...later.map((event) => ({ ...event, isLate: false })));
      const byCustomer = Map.groupBy(due, ({ about }) => about);
      await each([...byCustomer.values()], PARALLEL, async (list) => {
        for (const event of list.sort((a, b) => b.number - a.number)) await deliver(event);
      });
      await Promise.all(loose);
      if (queue.length === 0) return;
    }
  }

  // ---- The steps ----

  async function setClock(at) {
    clock = at;
    await control('/mock/clock', { now: at / 1000 });
  }

  /** What the card does to the next payment, while the history says so. */
  async function planCard(member) {
    const { refusal } = member;
    if (!refusal) return;
    const wish = refusal.confirm ? { confirm: true } : { fail: 'card_declined' };
    await control(`/mock/customers/${member.customer}/next-payment`, wish);
    member.refusal = refusal.fail > 1 ? { fail: refusal.fail - 1 } : null;
  }

  /** The customer confirms on Stripe's page what the bank asked for some days ago. */
  async function payOnPage(member) {
    const invoiceId = member.toPay;
    if (!invoiceId) return;
    member.toPay = null;
    try {
      await control(`/mock/invoices/${invoiceId}/pay`);
    } catch (error) {
      if (error.status !== 400 && error.status !== 404) throw error; // replaced meanwhile
    }
  }

  const who = ({ i, tenantId, userId, customer }) => ({ i, tenantId, userId, customer });

  /** Does what the owner does. False: it did not end, or the owner saw that it did not work. */
  async function act(member, action) {
    // One entry per moment, however often the call is made.
    const isNew = !member.entry;
    if (action.do === 'stop') {
      const { refundNow } = action;
      member.entry ??= { do: 'stop', at: member.steppedAt };
      if (isNew) member.log.push(member.entry);
      return (await call('stop', { ...who(member), refundNow })) !== Died;
    }
    const { budgets, hold, trouble, beside } = action;
    member.entry ??= { do: 'ask', at: member.steppedAt, budgets, held: false, cut: false };
    const { entry } = member;
    if (isNew) member.log.push(entry);
    const answer = await call('ask', { ...who(member), budgets, hold, trouble, beside });
    if (answer === Died) {
      entry.cut = true;
      return false;
    }
    entry.held ||= answer.held;
    if (answer.beside) besides += 1;
    if (answer.spoiled) member.log.push({ do: 'spoiled', ...answer.spoiled });
    return !answer.spoiled || action.again === 'later';
  }
  /** The owner tries once more what did not end: only the last budget, and nothing goes wrong. */
  const onceMore = (action) =>
    action.do === 'stop'
      ? action
      : {
          ...action,
          budgets: action.budgets.slice(-1),
          hold: null,
          trouble: null,
          beside: null,
          again: 'later',
        };

  async function runJobs(list) {
    await each(list, PARALLEL, async (member) => {
      member.isUnfinished = (await call('job', who(member))) === Died;
    });
  }

  /**
   * One step: `actionOf(member)` is what its owner does, `isJob(member)` whether the job runs after.
   * What a kill cut off is done again: the owner's part at once or 20 minutes later, the job's part
   * 20 minutes later, when the lease of the try that died is over.
   */
  async function step(at, { actionOf = () => null, isJob = () => true, before } = {}) {
    const early = members.filter((member) => member.isJobFirst && actionOf(member));
    await setClock(at - LATER_MS);
    await runJobs(early);
    await setClock(at);
    const acting = [];
    await each(members, PARALLEL, async (member) => {
      member.steppedAt = at;
      member.entry = null;
      await payOnPage(member);
      const action = actionOf(member);
      if (action?.refusal) member.refusal = action.refusal;
      before?.(member);
      await planCard(member);
      if (action) acting.push([member, action]);
    });
    const later = [];
    await each(acting, PARALLEL, async ([member, action]) => {
      if (await act(member, action)) return;
      const again = onceMore(action);
      if (action.again === 'now' && (await act(member, again))) return;
      later.push([member, again]);
    });
    await setClock(at + LATER_MS);
    for (let open = later, rounds = 0; open.length > 0; rounds += 1) {
      if (rounds > 20) throw new Error('what an owner asked for never ended');
      const left = [];
      await each(open, PARALLEL, async ([member, action]) => {
        if (!(await act(member, action))) left.push([member, action]);
      });
      open = left;
    }
    await runJobs(members.filter((member) => member.isUnfinished || isJob(member)));
    const cut = members.filter(({ isUnfinished }) => isUnfinished);
    if (cut.length > 0) {
      await setClock(at + 2 * LATER_MS);
      await runJobs(cut);
    }
    await flush();
  }

  const doStep = {
    // The job for whoever has something to wait for, and for every second of the others.
    act: (at, planOf, m) =>
      step(at, {
        actionOf: (member) => planOf(member).act,
        isJob: (member) =>
          planOf(member).act !== null ||
          (member.i + m) % 2 === 0 ||
          Boolean(member.history.months[m - 1]?.renewal) ||
          member.log.findLast((e) => e.do === 'stop' || e.do === 'ask')?.do === 'stop',
      }),
    async spend(at, planOf) {
      await setClock(at);
      await each(members, PARALLEL, async (member) => {
        const input = { ...who(member), day: dayOf(at - DAY_MS), share: planOf(member).spend };
        const answer = await call('spend', input);
        if (answer === Died) throw new Error('a worker died where nothing is to be reached');
        member.log.push({ do: 'spend', at, day: input.day, spendMinor: answer.spendMinor });
      });
    },
    renew: (at, planOf) =>
      step(at, {
        before(member) {
          member.refusal = planOf(member).renewal ?? member.refusal;
        },
      }),
    after: (at, planOf) =>
      step(at, {
        actionOf: (member) => planOf(member).after,
        isJob: (member) => planOf(member).after !== null,
      }),
    // For the tries of three days and one day before the month, and for some others for nothing.
    retry: (at, planOf, m) =>
      step(at, { isJob: (member) => planOf(member).renewal !== null || member.i % 5 === m % 5 }),
  };

  await setClock(clock);
  await arm(0);
  await each([...histories.entries()], PARALLEL, async ([i, history]) => {
    const made = await call('setUp', { i, feeBp: FEE_BP });
    const member = { ...made, i, history, log: [{ do: 'fee', feeBp: FEE_BP }], toPay: null };
    members.push(member);
    memberOf.set(member.customer, member);
  });
  members.sort((a, b) => a.i - b.i);
  for (const [k, { at, kind, m }] of steps.entries()) {
    await arm(k);
    const planOf = (member) => member.history.months[m];
    for (const member of members) member.isJobFirst = planOf(member).isJobFirst;
    await doStep[kind](at, planOf, m);
    if (kind === 'retry') log(`month ${m + 1} done, ${kills.length} kills`);
  }

  // What is still on its way arrives, and the job runs for everybody: twice, some hours apart.
  await arm(steps.length);
  await flush(true);
  for (const hours of [2, 6]) {
    await setClock(steps.at(-1).at + hours * 3_600_000);
    await runJobs(members);
    await flush(true);
  }
  await worker.stop();
  return { members, kills, events, alarms, told, foreign, besides };
}

// ---------------------------------------------------------------------------------------------
// What is there at the end.

/** The rows of these tenants (ids as SQL literals), one JSON row per tenant. */
export const rowsQuery = (ids) => `select json_build_object('tenantId', t.id,
    'charges', coalesce((select json_agg(json_build_object('id', c.id, 'purpose', c.purpose,
        'period', c.period, 'throughMonth', c.through_month, 'budgetMinor', c.budget_minor,
        'state', c.state, 'invoiceId', c.stripe_invoice_id,
        'createdAt', (extract(epoch from c.created_at) * 1000)::bigint) order by c.id)
      from tenant.ads_charges c where c.tenant_id = t.id), '[]'),
    'refunds', coalesce((select json_agg(json_build_object('id', r.id,
        'createdAt', (extract(epoch from r.created_at) * 1000)::bigint))
      from tenant.ads_refunds r where r.tenant_id = t.id), '[]'),
    'received', coalesce((select json_agg(json_build_object('chargeId', f.charge_id,
        'invoiceId', regexp_replace(f.source_key, '^paid:', ''), 'mediaMinor', f.media_minor))
      from tenant.ads_funds f where f.tenant_id = t.id and f.kind = 'received'), '[]')) as "row"
  from unnest(array[${ids.join(', ')}]::uuid[]) as t(id)`;

/** The stand-in's own state of a customer, as `judgeTenant` takes it. */
export async function standInFacts(url, customer) {
  const get = async (path) => {
    const res = await fetch(`${url}${path}`, {
      headers: { authorization: 'Bearer sk_test_kpi_ads_funds' },
    });
    if (!res.ok) throw new Error(`stand-in: ${path} answered ${res.status}`);
    return res.json();
  };
  const { invoices } = await get(`/mock/ledger?customer=${customer}`);
  const refunds = [];
  for (const { id } of invoices.filter((one) => isCovered(one) && one.refundedMinor > 0)) {
    const invoice = await get(`/v1/invoices/${id}`);
    const media = invoice.lines.data.find((line) => line.metadata.part === 'advertising');
    const notes = await get(`/v1/credit_notes?invoice=${id}&limit=100`);
    for (const { created, lines, metadata } of notes.data) {
      const mine = lines.data.filter((line) => line.invoice_line_item === media.id);
      const mediaMinor = sum(mine, (line) => line.amount);
      refunds.push({ at: created * 1000, invoiceId: id, refundId: metadata.refundId, mediaMinor });
    }
  }
  return { invoices, refunds };
}

/**
 * The refunds the stand-in made, each from the moment the product took its money off the ledger
 * (`booked`: its rows): when a kill came in between, Stripe made it later. One that Stripe never made
 * is not among them, so its money still counts as the customer's.
 */
export const sinceBooked = (made, booked) =>
  made.map((refund) => {
    const row = booked.find(({ id }) => id === refund.refundId);
    return row ? { ...refund, at: Math.min(refund.at, row.createdAt) } : refund;
  });

/** Judges every member of a lane; `readRows(ids)` answers the objects of `rowsQuery`. */
export async function judgeLane({ members }, { url, readRows }) {
  const verdicts = [];
  for (let i = 0; i < members.length; i += 40) {
    const some = members.slice(i, i + 40);
    const rows = new Map((await readRows(some.map((m) => m.tenantId))).map((r) => [r.tenantId, r]));
    for (const member of some) {
      const { charges, received, refunds: booked } = rows.get(member.tenantId);
      const { invoices, refunds: made } = await standInFacts(url, member.customer);
      const refunds = sinceBooked(made, booked);
      const facts = { log: member.log, invoices, refunds, charges, received };
      verdicts.push({ member, facts, ...judgeTenant(facts) });
    }
  }
  return verdicts;
}

// ---------------------------------------------------------------------------------------------
// The run with real processes.

const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'ads-funds-worker.ts');
const STAND_IN_FILE = join(repoRoot, 'tools', 'stripe-mock', 'server.mjs');
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
const say = (line) => console.log(`kpi:ads-funds: ${line} (${since()})`);
const children = new Set();
const servers = new Set();
let folder = null;

/** The local test environment, pointed at the measure's database, its files in its own folder. */
export function childEnv(dir) {
  const env = { ...process.env, ...parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8')) };
  for (const name of Object.keys(env)) {
    if (/_DATABASE_URL$/.test(name) && /\/erp_test$/.test(env[name])) {
      env[name] = env[name].replace(/\/erp_test$/, `/${DATABASE}`);
    }
  }
  for (const name of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'RESEND_API_KEY']) {
    delete env[name];
  }
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  env.FAKE_INBOX_DIR = join(dir, 'inbox');
  env.FAKE_EGRESS_DIR = join(dir, 'egress');
  return env;
}

function startChild(args, options = {}) {
  const child = spawn(process.execPath, args, {
    cwd: repoRoot,
    env: childEnv(folder),
    stdio: ['pipe', 'pipe', 'inherit'],
    ...options,
  });
  children.add(child);
  const exited = new Promise((resolve) => {
    child.once('exit', (code, signal) => {
      children.delete(child);
      resolve({ code, signal });
    });
  });
  child.stdin?.on('error', () => {}); // it died; its exit says so
  return { child, exited };
}

async function command(what, cmd, args) {
  const child = spawn(cmd, args, { cwd: repoRoot, env: childEnv(folder), stdio: 'inherit' });
  children.add(child);
  const code = await new Promise((resolve) => child.once('exit', resolve));
  children.delete(child);
  if (code !== 0) throw new Error(`${what} failed`);
}

/** The stand-in of a lane, and the address its events come to. */
async function startStandIn() {
  let listener = () => {};
  const office = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      // Stripe does not wait for what an event does, so the call that made it goes on.
      res.writeHead(200).end();
      listener(Buffer.concat(chunks).toString('utf8'));
    });
  });
  servers.add(office);
  await new Promise((resolve) => office.listen(0, '127.0.0.1', resolve));
  const webhookUrl = `http://127.0.0.1:${office.address().port}/`;
  const { child } = startChild([STAND_IN_FILE, '--port', '0', '--webhook-url', webhookUrl]);
  const url = await new Promise((resolve, reject) => {
    child.once('exit', () => reject(new Error('the stand-in did not start')));
    createInterface({ input: child.stdout }).on('line', (line) => {
      const address = /listening on (\S+)/.exec(line)?.[1];
      if (address) resolve(address);
    });
  });
  return {
    url,
    onEvent(given) {
      listener = given;
    },
  };
}

/** One worker process. It is killed as soon as it says that it stands at its point. */
function startWorkerProcess(url, { arm, onDeath, onAlarm, onForeignLine }) {
  const { child, exited } = startChild([
    '--import',
    'tsx',
    WORKER_FILE,
    url,
    ...(arm ? ['--die-at', arm.point, '--after', arm.after, '--from', arm.from].map(String) : []),
  ]);
  const calls = new Map();
  let stands = null;
  let isReady = () => {};
  const ready = new Promise((resolve, reject) => {
    isReady = resolve;
    void exited.then(() => reject(new Error('the worker did not start')));
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (line === 'READY') isReady();
    else if (line.startsWith('ALARM ')) onAlarm(JSON.parse(line.slice(6)));
    else if (line.startsWith('FOREIGN ')) onForeignLine(line.slice(8));
    else if (line.startsWith('AT ') && stands === null) {
      const at = JSON.parse(line.slice(3));
      // The command it stands in has no answer. An event (id 0) has no tenant the product knows.
      stands = { point: at.point, wasWaiting: at.id === 0 ? calls.size > 0 : calls.has(at.id) };
      child.kill('SIGKILL');
    } else if (line.startsWith('ANSWER ')) {
      const { id, value, error } = JSON.parse(line.slice(7));
      const waiting = calls.get(id);
      calls.delete(id);
      if (error === undefined) waiting?.resolve(value);
      else waiting?.reject(new Error(error));
    }
  });
  void exited.then(({ code, signal }) => {
    const isKill = stands !== null && signal === 'SIGKILL';
    if (isKill) onDeath({ ...stands, signal, pid: child.pid });
    const error = isKill ? new Died() : new Error(`the worker ended by itself (${signal ?? code})`);
    for (const { reject } of calls.values()) reject(error);
    calls.clear();
  });
  return {
    ready,
    async call(given) {
      await ready;
      if (stands !== null || child.exitCode !== null || child.signalCode !== null) {
        await exited;
        throw stands ? new Died() : new Error('the worker has ended');
      }
      return new Promise((resolve, reject) => {
        calls.set(given.id, { resolve, reject });
        child.stdin.write(`${JSON.stringify(given)}\n`);
      });
    },
    async stop() {
      child.stdin.end();
      await exited;
    },
  };
}

function dropDatabase() {
  psql(`drop database if exists ${DATABASE} with (force)`);
}

/** Ends whatever this run started and takes away what it made; safe to repeat. */
async function cleanUp() {
  const running = [...children].filter((c) => c.exitCode === null && c.signalCode === null);
  const gone = running.map((child) => new Promise((resolve) => child.once('exit', resolve)));
  for (const child of running) child.kill('SIGKILL');
  await Promise.all(gone);
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  dropDatabase();
  if (folder) rmSync(folder, { recursive: true, force: true });
}

const readRows = async (ids) =>
  psql(rowsQuery(ids.map(literal)), { db: DATABASE })
    .split('\n')
    .map((line) => JSON.parse(line));

/** Runs the tenants in lanes and answers what `kad15Reading` takes, and the verdicts. */
async function measure({ tenants, periods, seed }) {
  await command('tools/db/ensure.mjs', process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')]);
  dropDatabase();
  psql(`create database ${DATABASE} owner erp_migrator`);
  await command(`the migration of ${DATABASE}`, 'pnpm', ['--silent', 'db:migrate']);
  say(`${DATABASE} is ready`);
  const lanes = Math.min(LANES, Math.ceil(tenants / 10));
  const results = await Promise.all(
    Array.from({ length: lanes }, async (_, lane) => {
      const histories = Array.from({ length: tenants }, (__, i) => i)
        .filter((i) => i % lanes === lane)
        .map((i) => historyOf(seed, i, periods));
      const standIn = await startStandIn();
      const result = await runLane({
        histories,
        periods,
        seed,
        lane,
        standIn,
        startWorker: (options) => startWorkerProcess(standIn.url, options),
        log: (line) => say(`lane ${lane}: ${line}`),
      });
      return { ...result, verdicts: await judgeLane(result, { url: standIn.url, readRows }) };
    }),
  );
  return summed(results, { tenants, periods, seed });
}

/** What the lanes found, as `kad15Reading` takes it. */
export function summed(results, size) {
  const verdicts = results.flatMap((result) => result.verdicts);
  const kinds = Object.fromEntries(
    [...COMMON, ...NAMED].map((kind) => [kind, verdicts.filter((v) => v.kinds.has(kind)).length]),
  );
  const events = Object.fromEntries(
    ['made', 'delivered', ...EVENT_KINDS].map((kind) => [
      kind,
      sum(results, (r) => r.events[kind]),
    ]),
  );
  const sums = verdicts.flatMap((verdict) => verdict.sums);
  const alarms = {};
  for (const [code, n] of results.flatMap((result) => Object.entries(result.alarms))) {
    alarms[code] = (alarms[code] ?? 0) + n;
  }
  const causes = new Set(results.flatMap(causesOf));
  const byInvoice = Object.groupBy(
    results.flatMap((result) => result.told),
    ({ code, invoiceId }) => `${code} ${invoiceId}`,
  );
  /** Per code: the invoices told of, the most alarms of one, and those with a cause in the history. */
  const alarmed = {};
  for (const [key, list] of Object.entries(byInvoice)) {
    const [{ code }] = list;
    alarmed[code] ??= { invoices: 0, most: 0, caused: 0 };
    alarmed[code].invoices += 1;
    alarmed[code].most = Math.max(alarmed[code].most, list.length);
    if (causes.has(key)) alarmed[code].caused += 1;
  }
  return {
    ...size,
    // Those that were judged, whatever was asked for: one that got lost is no tenant without a fault.
    tenants: verdicts.length,
    alarms,
    alarmed,
    besides: sum(results, (result) => result.besides),
    sums: { all: sums.length, exact: sums.filter((over) => over === 0).length },
    kills: results.flatMap((result) => result.kills),
    events,
    kinds,
    faults: verdicts.flatMap(({ member, facts, faults }) =>
      faults.map((fault) => ({ ...fault, tenant: member.history.tenant, member, facts })),
    ),
  };
}

function numberOf(name, fallback) {
  const at = process.argv.indexOf(name);
  if (at < 0) return fallback;
  const value = Number(process.argv[at + 1]);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} takes a whole number`);
  return value;
}

async function main() {
  const only = process.argv[process.argv.indexOf('--only') + 1];
  if (!process.argv.includes('--only') || only !== 'KAD15') {
    console.error(
      'usage: node tools/kpi/ads-funds.mjs --only KAD15 [--gate] [--sample] [--seed n]',
    );
    process.exit(2);
  }
  const isSample = process.argv.includes('--sample');
  const size = {
    tenants: numberOf('--tenants', isSample ? SAMPLE.tenants : TENANTS),
    periods: numberOf('--periods', isSample ? SAMPLE.periods : PERIODS),
    seed: numberOf('--seed', SEED),
  };
  if (!isSample && (size.tenants < TENANTS || size.periods < PERIODS)) {
    console.error(
      `kpi:ads-funds: below ${TENANTS} tenants or ${PERIODS} periods there is no reading; use --sample`,
    );
    process.exit(1);
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      console.error(`kpi:ads-funds: ${signal}; no reading recorded`);
      void cleanUp().finally(() => process.exit(1));
    });
  }
  folder = mkdtempSync(join(tmpdir(), 'kpi-ads-funds-'));
  say(`KAD15, seed ${size.seed}, ${size.tenants} tenants, ${size.periods} periods`);
  let found;
  try {
    found = await measure(size);
  } catch (error) {
    console.error(`kpi:ads-funds: ${error?.stack ?? error}; no reading recorded`);
    await cleanUp();
    process.exit(1);
  }
  await cleanUp();
  const told = new Set();
  for (const { tenant, kind, month, text, member, facts } of found.faults) {
    console.log(`FAULT ${kind} ${month}, tenant ${tenant}: ${text}`);
    if (!told.has(tenant)) {
      console.log(`  ${historyText(member.history)}`);
      console.log(`  what happened: ${JSON.stringify(facts)}`);
    }
    told.add(tenant);
  }
  const { events: sent, sums, alarms, alarmed, besides } = found;
  const extra =
    `; ${sent.made} events made, ${sent.delivered} delivered; ${sums.exact} of ${sums.all} sums ` +
    `are to the unit what was due, the others less; the job ran beside ${besides} tries under way; alarms: ${JSON.stringify(alarms)}, by invoice: ${JSON.stringify(alarmed)}; ${since()}`;
  if (isSample) {
    const { faults, kills, kinds, events } = found;
    const at = Object.entries(Object.groupBy(kills, (kill) => kill.point));
    console.log(`kills: ${at.map(([point, list]) => `${point} ${list.length}`).join(', ')}`);
    console.log(`histories: ${JSON.stringify(kinds)}`);
    console.log(`events: ${JSON.stringify(events)}`);
    console.log(`sample: ${faults.length} faults, no reading recorded${extra}`);
    process.exit(faults.length > 0 ? 1 : 0);
  }
  let reading;
  try {
    reading = kad15Reading({ ...found, extra });
  } catch (error) {
    console.error(`kpi:ads-funds: ${error.message}; no reading recorded`);
    process.exit(1);
  }
  const { exitCode } = record('KAD15', { ...reading, target: TARGETS.KAD15 });
  const date = new Date().toISOString().slice(0, 10);
  const verdict = reading.pass ? 'target met' : 'target missed';
  console.log(`KAD15: ${reading.value}; ${reading.detail}; ${verdict}`);
  logRow(
    repoRoot,
    `| ${date} | ${process.env.KAD_STEP || 'TADYS14b'} | KAD15 | ${reading.value} of ${size.tenants * size.periods} tenant months | ${verdict}; ${reading.detail} |`,
  );
  process.exit(exitCode);
}

if (isMain(import.meta.url)) await main();
