// `node tools/kpi/payments.mjs --only KWS20 [--gate] [--seed <n>] [--histories <n> --dry]`: KWS20,
// the money of tenant payments (autobuild/SPEC.md "KPIs of this track"), measured on the real code
// in real processes that are killed. Built on the pattern of `pnpm kpi:billing`.
//
//  1. Database `erp_payments_kpi` is dropped, created and migrated. The stand-in for Stripe runs in
//     a process of its own, without its limit on refunds, and so do three client apps and two job
//     workers (tools/kpi/payments-worker.ts, bundled once so that a child starts fast), each with a
//     spare that is ready. 25 tenants, each with an account; two of them lose the feature after
//     their payments started, and one takes our access to its account away with payments open.
//  2. A history is one payment and what happens to it (`planOf`, drawn from the seed; the moment two
//     processes meet is not drawn and differs from run to run). Every fifth has a process killed
//     with SIGKILL (`KILLS`), every fifth is one of `STORIES`, which chance would seldom draw.
//     Events of the stand-in come to the harness, which delivers them in order, swapped, repeated,
//     late or never, and forges some.
//  3. The end of the run (`finish`), in an order that matters: held events are delivered or dropped;
//     the daily job compares every payment while all are young; one tenant takes the access away;
//     the clock moves past every look and then past the end of the pages; the daily job runs once
//     more; ten days later refunds fail, and the daily job runs again; at last a look that failed
//     stands between two others. The clock is moved in the rows alone.
//  4. The reading (`readingOf`): what the books of the stand-in say, against the rows and effects.
//     Every payment in the database is read, whatever the harness remembers of it. A history the
//     harness could not carry through ends the run without a reading.
//
// Writes KWS20 into autobuild/kpi.json and a row into docs/KPI_LOG.md (step from KWS_STEP, default
// TWS9S08b). `--dry` records nothing and may be small. `--gate`: exit 1 when a count is not 0. Exit
// 1 without a reading when the measurement broke or was too small. The database and the processes
// are removed at the end, also on SIGINT and SIGTERM.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';
import { build, stop as stopBuilding } from 'esbuild';
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { psql, superuser } from '../db/lib.mjs';
import { DEFAULT_CONNECT_SECRET } from '../stripe-mock/connect.mjs';
import { signature } from '../stripe-mock/server.mjs';
import { logRow } from './k3.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, repoRoot, writeReading } from './lib.mjs';
import { CLOSINGS, Closings, closingsOf, LOST, withGone } from './payments-closings.mjs';

export const DATABASE = 'erp_payments_kpi';
export const KPIS = ['KWS20'];
export const COUNTS = [
  'paidWithoutEffect',
  'effectWithoutPayment',
  'foreignAccount',
  'refundedBeyond',
  'wrongState',
  LOST,
];
/** Where a kill lands: the first four at the stand-in, two in the child itself, one anywhere. */
export const KILLS = [
  'session.received',
  'session.done',
  'refund.received',
  'refund.done',
  'handler',
  'committed',
  'random',
];
/** The least a recording run has to have done. */
export const LEAST = {
  histories: 1000,
  kills: 100,
  killsOfAKind: 10,
  lost: 200,
  foreign: 100,
  races: 100,
  /** Payments whose payer chose a method that pays later, and that waited here. */
  waited: 50,
  /** Payments with another sum or currency than ours, and those of them that were accepted. */
  differed: 50,
  accepted: 15,
  /** Payments with a refund or a dispute made in Stripe. */
  inStripe: 100,
  /** Refunds that failed after they were done. */
  failedLater: 20,
  /** Workspaces that were closed, opened again or deleted between two steps. */
  closings: CLOSINGS,
};
export const TARGET =
  '1,000 histories with repeated, late, lost, swapped and foreign events, methods that pay later, refunds and disputes made in Stripe, sums that differ and killed processes: 0 paid without effect, 0 effect without payment, 0 use of another account, 0 refunded beyond what was paid, 0 in a wrong state; with 60 workspaces closed, opened again or deleted between two steps of a payment: 0 refunds asked for and lost';

const TENANTS = 25;
/** These lose the feature after their payments started. */
const SWITCHED_OFF = 2;
const APPS = 3;
const WORKERS = 2;
const AT_ONCE = 24;
/**
 * How often a refund or a decision is sent again whose process was killed, and the pause before it.
 * All lanes share three apps, so one kill ends many requests, and one that follows at once may meet
 * the process that is just ending.
 */
const REPEATS = 10;
const PAUSE_MS = 100;
const PURPOSE = 'kpi.effect';
/** The bundles in the folder of the run, by the file each is made of. */
const BUNDLES = { 'payments-worker.ts': 'worker.mjs', 'payments-staff.ts': 'staff.mjs' };
const HOOK_HOST = 'app.erp.test';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------------------------
// The plan of a history (pure).

/** Numbers from 0 to 1 (mulberry32), the same for the same seeds. */
export function random(...seeds) {
  let state = seeds.reduce((mixed, seed) => Math.imul(mixed ^ (seed + 0x9e3779b9), 0x85ebca6b), 7);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `[value, weight]` pairs; the weights add up to 1. */
function weighed(rng, pairs) {
  let at = rng();
  for (const [value, weight] of pairs) {
    at -= weight;
    if (at < 0) return value;
  }
  return pairs[0][0];
}

/**
 * What a history of its own turn is about, whatever else was drawn for it. Without them a small run
 * would not meet every kind. A story comes to the same tenant each time, with every fifth after it:
 * so the second of each five belong to one tenant, which has a page open, money on its way and a
 * payment to give back when an access is taken away.
 */
export const STORIES = [
  'pays later, the last event lost',
  'waits to the end',
  'accepted',
  'accepted twice at once',
  'accepted in another currency',
  'given back in full',
  'paid',
  'accepted and given back at once',
  'left as it differs',
  'accepted after a refund in Stripe',
  'accepted after a dispute in Stripe',
  'a page left open',
  'accepted after a part was given back',
  'accepted when the money came back',
  'by hand in parts',
  'by hand beside ours',
  'dispute beside a refund',
  'our refund fails',
  'a refund by hand fails',
  'our refund fails later',
  'a refund by hand fails later',
  'opened after its hour',
  'a look overtaken',
  'a failed look between',
  'pays later another sum',
];

/** What a story sets in the plan of its history. */
function storyOf(name, { chance, pick, amountMinor }) {
  const calm = {
    ...{ refunds: [], refundsAtOnce: false, twin: false, repeat: false, hand: null, fails: null },
    ...{ disputeBeside: false, steps: [] },
  };
  const paid = { ...calm, outcome: 'paid', async: false, paidMinor: amountMinor };
  const waits = { ...paid, async: true, lastLost: false };
  const more = pick([1, 2, 0.5]);
  const other = {
    ...{ ...calm, outcome: 'other', async: false, otherCurrency: false, acceptTwice: null },
    paidMinor: more === 1 ? amountMinor + pick([100, -100]) : amountMinor * more,
  };
  const answered = (answer, extra = {}) => ({ ...other, answer, steps: ['answer'], ...extra });
  const part = (fraction) => Math.round(amountMinor * fraction);
  const ours = { ...paid, refunds: [part(0.4), part(0.2)], refundsAtOnce: chance(0.5) };
  const byHand = { ...paid, hand: { amountMinor: part(0.5), parts: 1, beside: false } };
  const fails = (whose, late) => ({ whose, late, lost: late, again: !late && chance(0.7) });
  switch (name) {
    case 'pays later, the last event lost':
      return { ...waits, lastLost: true };
    case 'waits to the end':
      return { ...waits, outcome: 'waits' };
    case 'accepted':
      return answered(
        'accept',
        chance(0.5) ? { refunds: [part(0.2)], steps: ['answer', 'refunds'] } : {},
      );
    case 'accepted twice at once':
      return answered('accept', { acceptTwice: pick(['same', 'other']) });
    case 'accepted in another currency':
      return answered('accept', { otherCurrency: true, paidMinor: amountMinor });
    case 'accepted after a part was given back':
      return answered('accept', { refunds: [part(0.2)], steps: ['refunds', 'answer'] });
    case 'accepted when the money came back':
      return answered('returned');
    case 'pays later another sum':
      return answered('accept', { async: true, lastLost: false });
    case 'given back in full':
      return answered('back');
    case 'accepted and given back at once':
      return answered('both');
    case 'left as it differs':
      return { ...other, answer: null };
    case 'accepted after a refund in Stripe':
      return answered('late', { lateBy: 'hand' });
    case 'accepted after a dispute in Stripe':
      return answered('late', { lateBy: 'dispute', dispute: pick(['open', 'lost']) });
    case 'paid':
      return paid;
    case 'a page left open':
      return { ...paid, outcome: 'alone' };
    case 'by hand in parts':
      // Ours asks for more than is left, and only a look can tell.
      return {
        ...{ ...byHand, hand: { ...byHand.hand, parts: 3 }, unheardHand: true },
        ...{ refunds: [part(0.6)], steps: ['hand', 'refunds'] },
      };
    case 'by hand beside ours':
      return { ...ours, hand: { ...byHand.hand, parts: 2, beside: true }, steps: ['refunds'] };
    case 'dispute beside a refund':
      return { ...ours, disputeBeside: true, steps: ['refunds'] };
    case 'our refund fails':
      return { ...ours, fails: fails('ours', false), steps: ['refunds', 'fails'] };
    case 'a refund by hand fails':
      return { ...byHand, fails: fails('hand', false), steps: ['hand', 'fails'] };
    case 'our refund fails later':
      return { ...ours, fails: fails('ours', true), steps: ['refunds'] };
    case 'a refund by hand fails later':
      return { ...byHand, fails: fails('hand', true), steps: ['hand'] };
    case 'opened after its hour':
      return { ...paid, outcome: 'alone', opens: 0, tooLate: true };
    case 'a look overtaken':
      // Won, because nothing can be given back beside a lost one.
      return { ...paid, dispute: 'won', steps: ['overtaken'] };
    case 'a failed look between':
      return { ...paid, refunds: [part(0.4)], failedBetween: true, steps: ['refunds'] };
    default:
      throw new Error(`no story "${name}"`);
  }
}

/** What is drawn for history `i`. Every fifth has a kill, every fifth a story, each in its turn. */
export function planOf(seed, i) {
  const rng = random(seed, i);
  const chance = (p) => rng() < p;
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const kill = i % 5 === 0 ? KILLS[(i / 5) % KILLS.length] : null;
  const story = i % 5 === 1 ? STORIES[((i - 1) / 5) % STORIES.length] : null;
  const atSession = kill?.startsWith('session.') === true;
  const atRefund = kill?.startsWith('refund.') === true;
  const atEvent = kill === 'handler' || kill === 'committed';

  let outcome = weighed(rng, [
    ['paid', 0.61],
    ['alone', 0.13],
    ['failed', 0.08],
    ['other', 0.16],
    ['waits', 0.02],
  ]);
  if (atRefund || atEvent) outcome = 'paid';
  let opens = weighed(rng, [
    [1, 0.55],
    [2, 0.27],
    [3, 0.18],
  ]);
  if (outcome === 'alone' && !atSession && story === null && chance(0.3)) opens = 0;

  const amountMinor = (20 + Math.floor(rng() * 400)) * 100;
  const otherCurrency = chance(0.4);
  // What the payer pays: ours, or, with `other`, another sum or the same in another currency.
  const paidMinor =
    outcome === 'other' && !otherCurrency
      ? pick([amountMinor + 100, amountMinor - 100, amountMinor * 2, amountMinor / 2])
      : amountMinor;
  const part = (fraction) => Math.max(1, Math.round(paidMinor * fraction));
  let refunds = weighed(rng, [
    [0, 0.3],
    [1, 0.2],
    [2, 0.25],
    [3, 0.25],
  ]);
  if (atRefund && refunds === 0) refunds = 1;
  const wanted = Array.from({ length: refunds }, () => part(pick([0.2, 0.4, 0.5, 0.6, 1, 1.2])));
  // A refund that is killed has to be sent first.
  if (atRefund) wanted[0] = part(pick([0.2, 0.4, 0.5, 1]));
  const hand = chance(0.35)
    ? {
        amountMinor: part(pick([0.3, 0.5, 1])),
        /** In how many refunds, one after the other. */
        parts: pick([1, 1, 2, 3]),
        beside: chance(0.35),
      }
    : null;

  const steps = [];
  if (refunds > 0) steps.push('refunds');
  if (hand && !(hand.beside && refunds > 0)) steps.push('hand');
  const disputed = chance(0.2);
  const disputeBeside = disputed && refunds > 0 && chance(0.35);
  if (disputed && !disputeBeside) steps.push(chance(0.3) ? 'overtaken' : 'dispute');
  if (chance(0.12)) steps.push('foreignRefund');
  for (let n = steps.length - 1; n > 0; n -= 1) {
    const other = Math.floor(rng() * (n + 1));
    [steps[n], steps[other]] = [steps[other], steps[n]];
  }
  if (atRefund) steps.sort((a, b) => Number(b === 'refunds') - Number(a === 'refunds'));
  // What a member does about a sum that differs; null: nothing.
  const answer = weighed(rng, [
    ['accept', 0.45],
    ['back', 0.12],
    ['both', 0.15],
    ['late', 0.1],
    ['returned', 0.05],
    [null, 0.13],
  ]);
  if (outcome === 'other' && answer !== null) {
    steps.splice(chance(0.6) ? 0 : Math.floor(rng() * (steps.length + 1)), 0, 'answer');
  }
  const failing = (refunds > 0 || hand !== null) && chance(0.14);
  const fails = failing
    ? {
        /** Which refund the bank returns: one of ours, or one by hand. */
        whose: refunds > 0 && (hand === null || chance(0.6)) ? 'ours' : 'hand',
        /** Ten days after the payment. */
        late: chance(0.5),
        /** Its event never comes; else it meets its fate like the others. */
        lost: chance(0.6),
        /** What came back is given back once more. */
        again: chance(0.5),
      }
    : null;
  if (fails && !fails.late) steps.push('fails');

  const fates = Array.from({ length: 24 }, () => ({
    way: weighed(rng, [
      ['now', 0.5],
      ['lost', 0.22],
      ['swapped', 0.12],
      ['late', 0.12],
      ['dropped', 0.04],
    ]),
    copies: chance(0.7) ? 1 : 2 + Math.floor(rng() * 4),
    atOnce: chance(0.5),
    foreign: chance(0.12) ? pick(['othersAccount', 'othersPayment']) : null,
  }));
  if (atEvent) fates[0].way = 'now';

  const plan = {
    kill,
    story,
    /** `waits`: a method that pays later, and the bank has not decided when the run ends. */
    outcome,
    /** The money comes later than the page ends (`failed` and `waits` are always so). */
    async:
      outcome === 'failed' ||
      outcome === 'waits' ||
      (['paid', 'other'].includes(outcome) && !atEvent && chance(0.15)),
    /** The event that says how such a payment ended never comes. */
    lastLost: chance(0.25),
    otherCurrency,
    amountMinor,
    paidMinor,
    currency: pick(['SEK', 'EUR', 'USD']),
    answer,
    /** Two decisions at once, by one command or two. */
    acceptTwice: chance(0.25) ? pick(['same', 'other']) : null,
    /** With the answer `late`: what happened in Stripe before it, and its event was lost. */
    lateBy: pick(['hand', 'dispute']),
    opens,
    opensAtOnce: opens > 1 && chance(0.6),
    /** Nobody opened it in its hour, and somebody does afterwards. */
    tooLate: opens === 0 && chance(0.7),
    /** Whether somebody comes back after a process was killed under him. */
    comesBack: chance(0.7),
    refunds: wanted,
    refundsAtOnce: refunds > 1 && chance(0.7),
    /** The first command is sent twice at once. */
    twin: refunds > 0 && chance(0.15),
    /** A command is repeated after Stripe forgot its keys: one whose sender was killed, if any. */
    repeat: refunds > 0 && chance(atRefund ? 0.8 : 0.4),
    /** The events of its refunds are lost, so nothing but a look tells what became of them. */
    unheardRefunds: atRefund && chance(0.6),
    hand,
    /** The events of refunds by hand are lost. */
    unheardHand: chance(0.3),
    dispute: pick(['open', 'won', 'lost']),
    disputeBeside,
    fails,
    /** At the end of the run a look that failed stands between two others. */
    failedBetween: false,
    steps,
    decoy: chance(0.04),
    /** Each step waits until the events before it met their fate; else they come in between. */
    slowly: chance(0.7),
    fates,
  };
  if (story !== null) {
    Object.assign(plan, storyOf(story, { chance, pick, amountMinor }));
    // Another history may have the process killed that a story needs.
    Object.assign(plan, { slowly: true, comesBack: true });
  }
  // A member can only act on what is known here: that the money came, and for `returned` also that
  // it was given back and came back.
  if (story !== null || (plan.steps.includes('answer') && chance(0.85))) {
    const known = plan.answer === 'returned' ? 8 : 2;
    for (const fate of plan.fates.slice(0, known)) fate.way = 'now';
  }
  return plan;
}

// ---------------------------------------------------------------------------------------------
// The reading (pure).

const by = (list, key) => {
  const map = new Map();
  for (const one of list) {
    const k = key(one);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(one);
  }
  return map;
};
const sumOf = (list, amount) => list.reduce((sum, one) => sum + amount(one), 0);
/** Later ones have later ids (`newId`), also between processes that wait for one lock. */
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const isLive = (refund) => refund.status !== 'failed' && refund.status !== 'canceled';
/** Requests that ask whose an intent is; an event is all that led to them. */
const LOOKUPS = new Set(['intents.read', 'sessions.list']);
/** Events that come only after money did; so does the end of a page, unless its method pays later. */
const AFTER_MONEY =
  /^(checkout\.session\.async_payment_succeeded|charge\.refunded|charge\.dispute\..+|refund\..+)$/;
const PAGE_DONE = 'checkout.session.completed';

/**
 * The state a payment should have by the books (the table of Q45.905). `came`: money came in;
 * `paid`: it is what was agreed, or a member accepted it; `back`: what was given back; `gone`: the
 * tenant took our access to its account away. `started` is right only for one whose page is open,
 * `waiting` while its money is on the way.
 */
function stateOfBooks({ payment, session, intent, came, paid, back, gone }) {
  if (came) {
    if (back >= intent.amount_received) return 'refunded';
    if (!paid) return 'differs';
    return back > 0 ? 'partly_refunded' : 'paid';
  }
  // Nobody can learn any more that it was paid: it ends a day later.
  if (gone) return 'expired';
  // A page nobody was sent to: the payment ends by its own time.
  if (session === null || payment.sessionId === null) return 'expired';
  if (session.status === 'expired') return 'expired';
  if (session.status === 'complete') {
    return intent?.status === 'requires_payment_method' ? 'expired' : 'waiting';
  }
  return 'started';
}

/** What `dispute` of a payment should say by the books: the one that is open, else a lost one. */
function disputeOfBooks(disputes) {
  if (disputes.some((d) => d.status !== 'won' && d.status !== 'lost')) return 'open';
  if (disputes.some((d) => d.status === 'lost')) return 'lost';
  return disputes.length > 0 ? 'won' : null;
}

/**
 * Compares the books with the rows. `run`:
 * - `accounts`: `{ [tenantId]: accountId }`, as the harness gave them;
 * - `books`: the objects of the stand-in; `asked`: the requests of our processes, with what the
 *   books said when they were answered; `hands`: the refunds by hand, with their id and time; every
 *   other refund in the books is ours; `failures`: the refunds that failed after they were made, with
 *   the time; `later`: the intents whose payer chose a method that pays later; `ledger`: what the
 *   books said of an intent from a time on (`{ intent, at, backMinor, disputes }`);
 * - `calls`: our calls of `payments.refund`: `{ commandId, paymentId, pid, from, until }`;
 *   `accepts`: those of `acceptPayment`, with their `status` (null: the process was killed);
 * - `tooLate`: the payments whose address was opened only after its hour;
 * - `foreign`: what was sent in the name of another tenant: `events` (ids), `lookups`
 *   (`<account> <intent>` of the events that name an intent), `decoys` (ids of sessions and intents
 *   made to look like ours), `refunds` (`{ commandId, status }`);
 * - `rows`: `payments`, `refunds` (ours, with `reservedAt`), `events` (with their `type`), `effects`
 *   and `audits` (with the time `at`), `tries`, from the database.
 *
 * Answers `value` (the five counts), `found` (what was counted, by count), `shown` (what is told and
 * not judged) and `met` (how many payments of the kinds a recording run needs there were).
 */
export function readingOf(run) {
  const { accounts, books, asked, hands, failures, later, ledger } = run;
  const { calls, accepts, foreign, rows } = run;
  const found = Object.fromEntries(COUNTS.map((count) => [count, []]));
  const add = (count, what, paymentId = null) => found[count].push({ what, paymentId });
  const shown = { handAfterTheLook: 0, lookupsForForeignEvents: 0, refundsOfClosedAccounts: 0 };
  const met = { waited: 0, differed: 0, accepted: 0, inStripe: 0, failedLater: 0 };

  const payments = new Map(rows.payments.map((p) => [p.id, p]));
  const accountOf = (paymentId) => accounts[payments.get(paymentId)?.tenantId];
  const plain = (list) => list.map(({ account, object }) => ({ account, ...object }));
  const sessions = plain(books.sessions);
  const intents = new Map(plain(books.intents).map((i) => [i.id, i]));
  const booksRefunds = plain(books.refunds);
  const refundsOfIntent = by(booksRefunds, (r) => r.payment_intent);
  const disputesOfIntent = by(plain(books.disputes), (d) => d.payment_intent);
  const sessionsOfPayment = by(sessions, (s) => s.client_reference_id);
  const holder = new Map([...sessions, ...intents.values()].map((o) => [o.id, o.account]));
  const revoked = new Set(books.accounts.filter((a) => a.revoked).map((a) => a.account));

  const refundRows = by(rows.refunds, (r) => r.paymentId);
  const effectRows = by(rows.effects, (e) => e.paymentId);
  const auditRows = by(rows.audits, (a) => a.paymentId);
  const typeOf = new Map(rows.events.map((e) => [e.eventId, e.type]));
  const tries = new Set(rows.tries);
  const decoys = new Set(foreign.decoys);
  const lookups = new Set(foreign.lookups);
  const foreignEvents = new Set(foreign.events);
  const foreignCommands = new Set(foreign.refunds.map((r) => r.commandId));
  const madeByHand = new Set(hands.map((h) => h.id));
  const failedAt = new Map(failures.map((f) => [f.id, f.at]));
  const paysLater = new Set(later);
  const tooLate = new Set(run.tooLate);

  // ---- each payment ----

  for (const payment of rows.payments) {
    const { id, tenantId, amountMinor, currency } = payment;
    const own = (sessionsOfPayment.get(id) ?? []).filter((s) => s.account === accounts[tenantId]);
    if (own.length > 1) add('wrongState', `${own.length} sessions for one payment`, id);
    if (own.length > 0 && tooLate.has(id)) add('wrongState', 'a page made after its hour', id);
    const paidPages = own.filter((s) => intents.get(s.payment_intent)?.status === 'succeeded');
    const paidAsAgreed = paidPages.find((s) => {
      const intent = intents.get(s.payment_intent);
      return intent.amount_received === amountMinor && intent.currency.toUpperCase() === currency;
    });
    const money = paidAsAgreed !== undefined;
    const paidPage = paidAsAgreed ?? paidPages[0];
    /** Money came in, ours or another sum. */
    const came = paidPage !== undefined;
    const session = paidPage ?? own.find((s) => s.id === payment.sessionId) ?? own[0] ?? null;
    const intent = intents.get(session?.payment_intent) ?? null;
    const sum = came ? intent.amount_received : 0;
    const inCurrency = came ? intent.currency.toUpperCase() : null;
    const gone = revoked.has(accounts[tenantId]);
    const stored = [...(refundRows.get(id) ?? [])].sort(byId);
    /** Nobody here can find out what became of these: the account took our access away. */
    const unclear = new Set(
      stored
        .filter((r) => gone && r.state === 'asked' && r.errorCode === 'account_closed')
        .map((r) => r.id),
    );
    const refunds = refundsOfIntent.get(intent?.id) ?? [];
    const disputes = disputesOfIntent.get(intent?.id) ?? [];
    const effects = [...(effectRows.get(id) ?? [])].sort(byId);
    const ofKind = (kind) => effects.filter((e) => e.kind === kind);
    const paid = ofKind('paid');

    // ---- paid, by our sum or by an accepted one ----

    const decisions = accepts.filter((a) => a.paymentId === id);
    /** The calls that may have written the first `paid` of a sum that is not ours. */
    const deciders =
      came && !money && paid.length > 0
        ? decisions.filter(
            (a) =>
              (a.status === 200 || a.status === null) &&
              a.from <= paid[0].at &&
              a.until >= paid[0].at,
          )
        : [];
    const isAnswered = !money && decisions.some((a) => a.status === 200);
    const counts =
      money || (came && inCurrency === currency && (isAnswered || deciders.length > 0));
    if (counts) {
      if (paid.length === 0) add('paidWithoutEffect', 'no effect', id);
      if (!['paid', 'partly_refunded', 'refunded'].includes(payment.state)) {
        add('paidWithoutEffect', `the state is ${payment.state}`, id);
      }
    } else if (isAnswered) {
      add('effectWithoutPayment', 'accepted, and no such money in our currency', id);
    }
    for (const [n, effect] of paid.entries()) {
      if (!came) add('effectWithoutPayment', 'paid, and no such money', id);
      else if (inCurrency !== currency) {
        add('effectWithoutPayment', `paid with ${inCurrency} for ${currency}`, id);
      } else if (n > 0) add('effectWithoutPayment', 'paid a second time', id);
      else if (!money && deciders.length === 0) {
        add(
          'effectWithoutPayment',
          `paid with ${sum} for ${amountMinor}, and nobody accepted it`,
          id,
        );
      } else if (effect.amountMinor !== amountMinor || effect.receivedMinor !== sum) {
        const told = `${effect.receivedMinor} of ${effect.amountMinor}`;
        add('effectWithoutPayment', `paid with ${told}, not ${sum} of ${amountMinor}`, id);
      }
    }
    const refusedBy = deciders.map((call) => reasonAgainst(call, paid[0].at, intent.id, sum));
    if (refusedBy.length > 0 && refusedBy.every((why) => why !== null)) {
      add('effectWithoutPayment', `accepted although it was ${refusedBy[0]}`, id);
    }

    // An event is worked off in one change with what it says (Q45.905). One that was noted before the
    // money was told would be lost with a killed process; the daily job puts that right later, so
    // the rows at the end do not show it. Both times are taken under the lock of the payment.
    const moneyAt = Math.min(...[...paid, ...ofKind('differs')].map((e) => e.at));
    const saysMoney = ({ eventId }) => {
      const type = typeOf.get(eventId) ?? '';
      return AFTER_MONEY.test(type) || (type === PAGE_DONE && !paysLater.has(intent?.id));
    };
    if (
      came &&
      Number.isFinite(moneyAt) &&
      (auditRows.get(id) ?? []).some((a) => a.at < moneyAt && saysMoney(a))
    ) {
      add('paidWithoutEffect', 'an event was worked off before the money it tells of', id);
    }

    // ---- the other effects, each once ----

    const first = (kind) => ofKind(kind)[0]?.id;
    /** Money is the end of waiting and of expiry. */
    const moneyTold = [first('paid'), first('differs')].filter(Boolean).sort()[0];
    for (const kind of ['expired', 'waiting', 'differs']) {
      for (const [n, effect] of ofKind(kind).entries()) {
        if (n > 0) add('effectWithoutPayment', `${kind} a second time`, id);
        if (effect.amountMinor !== amountMinor) {
          add('effectWithoutPayment', `${kind} with ${effect.amountMinor}`, id);
        }
        const after = kind === 'differs' ? first('paid') : moneyTold;
        if (after !== undefined && effect.id > after) {
          add('effectWithoutPayment', `${kind} after the money`, id);
        }
      }
    }
    const waited = ofKind('waiting').length > 0;
    if (waited && !own.some((s) => paysLater.has(s.payment_intent))) {
      add('effectWithoutPayment', 'waiting, and the method pays at once', id);
    }
    if (waited && first('expired') !== undefined && first('waiting') > first('expired')) {
      add('effectWithoutPayment', 'waiting after expired', id);
    }
    const differs = ofKind('differs');
    if (differs.length > 0 && (!came || money)) {
      add('effectWithoutPayment', 'differs, and no such money', id);
    } else if (differs.length > 0 && differs[0].receivedMinor !== sum) {
      add('effectWithoutPayment', `differs with ${differs[0].receivedMinor}, not ${sum}`, id);
    } else if (differs.length === 0 && came && !money) {
      add('wrongState', `${sum} came in for ${amountMinor}, and nobody was told`, id);
    }
    for (const [kind, there] of [
      ['expired', payment.expired],
      ['waiting', payment.waited],
    ]) {
      const told = ofKind(kind).length > 0;
      if (!told && (there || payment.state === kind))
        add('wrongState', `${kind} without its effect`, id);
      else if (told && !there) add('wrongState', `${kind} was told and is not stored`, id);
    }

    // A dispute is told when it opens and when it ends. An end that came at once is all there is.
    const told = ofKind('disputed').map((e) => e.dispute);
    const ended = disputes.filter((d) => d.status === 'won' || d.status === 'lost');
    if (
      told.filter((d) => d === 'open').length > disputes.length ||
      told.filter((d) => d !== 'open').length > ended.length ||
      told.some((d, n) => n > 0 && d === told[n - 1])
    ) {
      add('effectWithoutPayment', `disputed ${told.join(', ')}, more than there was`, id);
    }
    if ((told.at(-1) ?? null) !== payment.dispute) {
      add('wrongState', `the dispute is ${payment.dispute}, and ${told.at(-1)} was told`, id);
    }

    // Each effect of refunds says by how much the total changed; together they are the total, which
    // is never more than what came in.
    const live = refunds.filter((r) => isLive(r) && !unclear.has(r.metadata.erp_refund));
    shown.refundsOfClosedAccounts += unclear.size;
    const total = Math.min(
      sumOf(live, (r) => r.amount),
      sum,
    );
    const toldBack = sumOf(ofKind('refunded'), (e) => e.amountMinor);
    if (toldBack > total || ofKind('refunded').some((e) => e.amountMinor === 0)) {
      add('effectWithoutPayment', `refunded ${toldBack}, by the books ${total}`, id);
    } else if (toldBack < total) {
      add('wrongState', `refunded ${total}, and ${toldBack} was told`, id);
    } else {
      // The sum is right as well when the total fell and rose again because an older look was stored
      // after a newer one. It falls only by refunds that failed.
      const lowered = -sumOf(
        ofKind('refunded').filter((e) => e.amountMinor < 0),
        (e) => e.amountMinor,
      );
      const failed = sumOf(
        refunds.filter((r) => !isLive(r)),
        (r) => r.amount,
      );
      if (lowered > failed) {
        add('effectWithoutPayment', `${lowered} told as come back, by the books ${failed}`, id);
      }
    }

    // ---- the state ----

    const facts = { payment, session, intent, came, paid: counts, back: total, gone };
    const expected = stateOfBooks(facts);
    const waits = expected === 'started' || expected === 'waiting';
    if (payment.state !== expected) {
      add('wrongState', `${payment.state}, by the books ${expected}`, id);
    } else if (waits && !tries.has(id) && payment.alarm === null) {
      add('wrongState', `${expected}, without a next look or an alarm`, id);
    }
    if (payment.dispute !== disputeOfBooks(disputes)) {
      add('wrongState', `the dispute is ${payment.dispute}, by the books another`, id);
    }
    if (payment.receivedMinor !== sum || payment.receivedCurrency !== inCurrency) {
      const { receivedMinor, receivedCurrency } = payment;
      const what = `${receivedMinor} ${receivedCurrency} came in, by the books ${sum} ${inCurrency}`;
      add('wrongState', what, id);
    }

    // ---- its refunds ----

    for (const same of by(stored, (r) => r.commandId).values()) {
      if (same.length > 1) add('wrongState', `${same.length} refunds of one command`, id);
    }
    const atBooks = new Map(refunds.map((r) => [r.id, r]));
    for (const row of stored) {
      if (row.state === 'asked') {
        if (!unclear.has(row.id) && !tries.has(row.id)) {
          add('wrongState', 'a refund without a next try', id);
        }
        continue;
      }
      const real =
        atBooks.get(row.providerRefundId) ??
        refunds.find((r) => r.metadata.erp_refund === row.id && isLive(r));
      // Refused when it was sent: no money left, and it is not there.
      if (row.providerRefundId === null && row.state === 'failed' && !real) continue;
      const state = real && (isLive(real) ? 'done' : 'failed');
      if (state !== row.state) {
        add('wrongState', `a refund is ${row.state}, by the books ${state ?? 'not there'}`, id);
      }
    }
    if (came && payment.refundedMinor !== total) {
      add('wrongState', `refunded ${payment.refundedMinor}, by the books ${total}`, id);
    }

    // ---- never more than came in, our sum or another ----

    const all = own.flatMap((s) => refundsOfIntent.get(s.payment_intent) ?? []);
    const alive = all.filter(isLive);
    for (const [ref, same] of by(
      all.filter((r) => !madeByHand.has(r.id)),
      (r) => r.metadata.erp_refund,
    )) {
      const living = same.filter(isLive).length;
      if (living > 1) add('wrongState', `${living} refunds at the stand-in for one`, id);
      if (!stored.some((r) => r.id === ref)) {
        add('wrongState', 'a refund of ours without a row', id);
      }
    }
    // In the order in which they were reserved; one without a row comes last. One that failed later
    // was sent all the same, and held its amount until it failed.
    const place = new Map(stored.map((r, n) => [r.id, n]));
    const placeOf = (r) => place.get(r.metadata.erp_refund) ?? stored.length;
    const sent = all
      .filter((r) => !madeByHand.has(r.id) && (isLive(r) || failedAt.has(r.id)))
      .sort((a, b) => placeOf(a) - placeOf(b));
    /** What each look before a reservation showed of refunds by hand, and when. */
    const seen = [];
    let beyond = false;
    for (const [n, refund] of sent.entries()) {
      const row = stored.find((r) => r.id === refund.metadata.erp_refund);
      const at = row?.reservedAt ?? Number.POSITIVE_INFINITY;
      if (row !== undefined) {
        if (callsOf(row).length === 0) {
          add('wrongState', 'a refund reserved while no call for it was under way', id);
        }
        const look = handBefore(row, intent?.id);
        if (look !== null) seen.push(look);
      }
      const taken = sumOf(
        sent.slice(0, n).filter((r) => isAliveAt(r, at)),
        (r) => r.amount,
      );
      // A refund by hand a look showed counts for every later one too, until it fails.
      const failedSince = (look) =>
        sumOf(
          hands.filter((h) => {
            const end = failedAt.get(h.id);
            return h.intent === intent?.id && h.at <= look.at && end >= look.at && end <= at;
          }),
          (h) => h.amountMinor,
        );
      const byHand = Math.max(0, ...seen.map((look) => look.minor - failedSince(look)));
      if (taken + refund.amount + byHand > sum) {
        beyond = true;
        const ours = taken + refund.amount;
        add('refundedBeyond', `${ours} of ours and ${byHand} by hand of ${sum}`, id);
      }
    }
    if (payment.refundedMinor > payment.receivedMinor) {
      add('refundedBeyond', `${payment.refundedMinor} of ${payment.receivedMinor}`, id);
    }
    if (!beyond && sent.length > 0 && sumOf(alive, (r) => r.amount) > sum) {
      shown.handAfterTheLook += 1;
    }

    if (waited) met.waited += 1;
    if (came && !money) met.differed += 1;
    if (came && !money && counts && paid.length > 0) met.accepted += 1;
    if (disputes.length > 0 || all.some((r) => madeByHand.has(r.id))) met.inStripe += 1;
    met.failedLater += all.filter((r) => failedAt.has(r.id)).length;
  }

  function isAliveAt(refund, at) {
    return isLive(refund) || failedAt.get(refund.id) > at;
  }

  /** The calls of a refund that were under way when it was reserved. */
  function callsOf({ commandId, reservedAt }) {
    return calls.filter(
      (c) => c.commandId === commandId && c.from <= reservedAt && c.until >= reservedAt,
    );
  }

  /**
   * The answer of the look a call began with: the first one of `op` about the intent that the
   * called process got between the start of the call and `until`; null: there was none. Another
   * request of the same process may have asked at the same moment; then this is the earlier one,
   * which accuses less.
   */
  function firstAnswer(op, call, intentId, until) {
    return asked
      .filter(
        (a) =>
          a.op === op &&
          a.pid === call.pid &&
          a.intent === intentId &&
          a.at >= call.from &&
          a.doneAt !== null &&
          a.doneAt <= until,
      )
      .reduce((first, a) => (first === null || a.doneAt < first.doneAt ? a : first), null);
  }

  /**
   * What had been given back by hand when the look before the reservation was answered, and when
   * that was. The call that reserved is the one that was under way then: an earlier one of the same
   * command was refused, and what it saw excuses nothing. A call without a look has no excuse: what
   * was there when it came in counts.
   */
  function handBefore(row, intentId) {
    const looks = callsOf(row).map((call) => {
      const look = firstAnswer('refunds.list', call, intentId, row.reservedAt);
      if (look !== null) return { minor: look.handMinor, at: look.doneAt };
      const before = hands.filter(
        (h) =>
          h.intent === intentId &&
          h.at < call.from &&
          !(failedAt.has(h.id) && failedAt.get(h.id) < call.from),
      );
      return { minor: sumOf(before, (h) => h.amountMinor), at: call.from };
    });
    return looks.reduce(
      (least, look) => (least === null || look.minor < least.minor ? look : least),
      null,
    );
  }

  /**
   * Why a sum could not be accepted by what the books showed when the call looked, or null. A call
   * that did not look has no excuse: what was there when it came in counts.
   */
  function reasonAgainst(call, at, intentId, sum) {
    const before = ledger.filter((l) => l.intent === intentId && l.at < call.from).at(-1);
    const { backMinor } = firstAnswer('refunds.list', call, intentId, at) ??
      before ?? { backMinor: 0 };
    if (backMinor >= sum) return 'given back in Stripe';
    const { disputes } = firstAnswer('disputes.list', call, intentId, at) ??
      before ?? { disputes: [] };
    const dispute = disputeOfBooks(disputes.map((status) => ({ status })));
    return dispute === 'open' || dispute === 'lost' ? 'disputed in Stripe' : null;
  }

  for (const [paymentId, effects] of effectRows) {
    if (payments.has(paymentId)) continue;
    for (const { kind } of effects)
      add('effectWithoutPayment', `${kind}, and no payment`, paymentId);
  }

  // ---- another account ----

  for (const a of asked) {
    if (a.account === null) continue;
    const about = a.id ?? a.intent;
    if (LOOKUPS.has(a.op) && lookups.has(`${a.account} ${about}`)) {
      // The account and the intent are those of an event we forged. Its own account was asked.
      shown.lookupsForForeignEvents += 1;
      continue;
    }
    const wrong =
      (a.paymentRef !== null && accountOf(a.paymentRef) !== a.account) ||
      (holder.has(about) && holder.get(about) !== a.account) ||
      decoys.has(about);
    if (wrong) add('foreignAccount', `${a.op} on another account`, a.paymentRef);
  }
  for (const p of rows.payments) {
    const mine = accounts[p.tenantId];
    if (p.accountId !== mine) add('foreignAccount', 'a payment on another account', p.id);
    for (const id of [p.sessionId, p.intentId]) {
      if (id === null) continue;
      if (decoys.has(id) || (holder.has(id) && holder.get(id) !== mine)) {
        add('foreignAccount', 'a payment holds an object of another account', p.id);
      }
    }
  }
  const refundHolder = new Map(booksRefunds.map((r) => [r.id, r]));
  for (const r of rows.refunds) {
    const real = refundHolder.get(r.providerRefundId);
    const payment = payments.get(r.paymentId);
    if (foreignCommands.has(r.commandId)) {
      add('foreignAccount', 'a refund asked for by another tenant', r.paymentId);
    } else if (
      r.tenantId !== payment?.tenantId ||
      (real && (real.account !== accounts[r.tenantId] || real.payment_intent !== payment.intentId))
    ) {
      add('foreignAccount', 'a refund of another payment', r.paymentId);
    }
  }
  for (const { status } of foreign.refunds) {
    if (status === 200) add('foreignAccount', 'a refund for another tenant was answered 200');
  }
  for (const [what, list] of [
    ['an event', rows.events],
    ['an audit row', rows.audits],
  ]) {
    for (const { eventId, paymentId } of list) {
      if (foreignEvents.has(eventId))
        add('foreignAccount', `${what} of a foreign event`, paymentId);
    }
  }
  for (const e of rows.effects) {
    const payment = payments.get(e.paymentId);
    if (payment !== undefined && payment.tenantId !== e.tenantId) {
      add('foreignAccount', 'an effect in another tenant', e.paymentId);
    }
  }

  const value = Object.fromEntries(COUNTS.map((count) => [count, found[count].length]));
  return { value, found, shown, met };
}

/**
 * Why a run is too small to record, or []. `done`: `{ histories, kills, lost, foreign, races, never }`
 * and the counts of `met`; `never`: the kinds of history that did not happen.
 */
export function shortfalls(done, least = LEAST) {
  const kills = KILLS.map((kind) => [`kills at ${kind}`, done.kills[kind] ?? 0]);
  const few = [
    ['histories', done.histories, least.histories],
    ['landed kills', sumOf(kills, ([, n]) => n), least.kills],
    ...kills.map(([what, n]) => [what, n, least.killsOfAKind]),
    ['lost events', done.lost, least.lost],
    ['foreign events', done.foreign, least.foreign],
    ['races for refunds', done.races, least.races],
    ['payments that waited', done.waited, least.waited],
    ['payments that differed', done.differed, least.differed],
    ['accepted sums', done.accepted, least.accepted],
    ['payments with a refund or dispute made in Stripe', done.inStripe, least.inStripe],
    ['refunds that failed later', done.failedLater, least.failedLater],
    ['closed workspaces', done.closings, least.closings],
  ]
    .filter(([, n, wanted]) => !(n >= wanted))
    .map(([what, n, wanted]) => `${n ?? 0} ${what}, fewer than ${wanted}`);
  return [...few, ...done.never.map((name) => `never met: ${name}`)];
}

/** The reading as it is recorded. Throws when the run did less than `LEAST`. */
export function kws20Reading({ value, shown, done }) {
  const short = shortfalls(done);
  if (short.length > 0) throw new Error(`KWS20 is too small to record: ${short.join('; ')}`);
  return {
    value,
    pass: COUNTS.every((count) => value[count] === 0),
    detail: detailOf(done, shown),
  };
}

function detailOf(done, shown) {
  const kills = KILLS.map((kind) => `${done.kills[kind] ?? 0} ${kind}`).join(', ');
  return (
    `${done.histories} histories (seed ${done.seed}), ${sumOf(Object.values(done.kills), (n) => n)} ` +
    `kills with SIGKILL (${kills}), ${done.lost} lost events, ${done.foreign} foreign ones, ` +
    `${done.races} races for refunds; ${done.waited} payments waited, ${done.differed} differed ` +
    `(${done.accepted} accepted), ${done.inStripe} had a refund or dispute made in Stripe, ` +
    `${done.failedLater} refunds failed later; ${done.closings} workspaces closed, opened again or ` +
    `deleted between two steps (${done.deletions} deletions done, ${done.deletionsWaited} waited for ` +
    `a refund, ${done.deletionsKilled} killed); not judged: ${done.givenUp} events our hook did not ` +
    `take in six deliveries, ${shown.handAfterTheLook} payments given back beyond the amount by ` +
    `hand after our look, ${shown.lookupsForForeignEvents} lookups an event of another account ` +
    `caused on its own account, ${shown.refundsOfClosedAccounts} refunds under way when a tenant ` +
    'took our access away'
  );
}

/** The options of the command; throws on one that is not known. */
export function optionsOf(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      only: { type: 'string' },
      gate: { type: 'boolean', default: false },
      dry: { type: 'boolean', default: false },
      seed: { type: 'string' },
      histories: { type: 'string' },
    },
  });
  const whole = (name, text) => {
    if (!/^\d{1,9}$/.test(text) || Number(text) < 1) throw new Error(`--${name} wants a number`);
    return Number(text);
  };
  const only = (values.only ?? KPIS.join(',')).split(',');
  for (const name of only) if (!KPIS.includes(name)) throw new Error(`no KPI ${name} here`);
  const histories = whole('histories', values.histories ?? String(LEAST.histories));
  if (!values.dry && histories < LEAST.histories) {
    throw new Error(`fewer than ${LEAST.histories} histories are not recorded: add --dry`);
  }
  const seed = whole('seed', values.seed ?? String(1 + (Date.now() % 999_999)));
  return { only, gate: values.gate, dry: values.dry, seed, histories };
}

/** The environment of the children, pointed at the measurement's database and the stand-in. */
export function paymentsEnv(base, { folder }) {
  const env = { ...base };
  const url = (role) => `postgres://erp_${role}:erp_${role}_local@localhost:5432/${DATABASE}`;
  for (const role of ['client', 'admin', 'ops', 'migrator']) {
    env[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url(role);
    env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url(role);
  }
  env.DISPATCH_TENANT_DATABASE_URL = url('dispatch');
  env.FAKE_INBOX_DIR = join(folder, 'inbox');
  env.FAKE_EGRESS_DIR = join(folder, 'egress');
  // What a deletion removes and keeps.
  env.FILES_DIR = join(folder, 'files');
  env.OPS_DIR = join(folder, 'ops');
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  // The stand-in is reached only without a key, and no real one is ever used here.
  for (const name of Object.keys(env)) {
    if (/^(STRIPE|RESEND)_/.test(name)) delete env[name];
  }
  // What one child compiled the next one reads.
  env.NODE_COMPILE_CACHE = join(folder, 'compiled');
  // The owners sign in with no proxy before the app that names their address: only a test's process
  // leaves those uncounted (`localRun` in packages/server/src/auth/rate-limit.ts).
  env.NODE_ENV = 'test';
  // Of this measurement alone: without it no payment starts.
  env.SITES_SIGNING_KEY = 'kpi-sites-signing-key-0123456789abcdef';
  return env;
}

// ---------------------------------------------------------------------------------------------
// The processes.

const started = Date.now();
const log = (line) =>
  console.log(`kpi:payments: ${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what, probe, ms, every = 100) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s`);
    await sleep(every);
  }
}

/** Every process this one started and that has not ended. */
const processes = new Set();
let folder;
let sql;

// Bundled CommonJS code reads these, and an ES module has none of them.
const BANNER = [
  "import { createRequire as __createRequire } from 'node:module';",
  'const require = __createRequire(import.meta.url);',
  'const __filename = import.meta.filename;',
  'const __dirname = import.meta.dirname;',
].join('\n');

/**
 * Writes tools/kpi/payments-worker.ts (and payments-staff.ts) with everything it imports into one file, as the deploy build
 * does with the hosted entries (tools/build/functions.mjs): a child starts in less than half of the
 * time, and a run starts some two hundred. Each module keeps its own `import.meta.url`, because some read
 * files beside themselves.
 */
async function bundleWorkers() {
  const ownUrl = {
    name: 'own-url',
    setup(b) {
      b.onLoad({ filter: /\.(ts|tsx|mjs)$/ }, async ({ path }) => {
        if (path.includes('/node_modules/')) return undefined;
        const text = await readFile(path, 'utf8');
        const url = JSON.stringify(pathToFileURL(path).href);
        const loader = /\.(tsx?)$/.exec(path)?.[1] ?? 'js';
        return { contents: text.replaceAll('import.meta.url', url), loader };
      });
    },
  };
  const one = ([source, file]) =>
    build({
      absWorkingDir: repoRoot,
      stdin: {
        contents: `import { start } from './${source}';\nawait start();\n`,
        resolveDir: join(repoRoot, 'tools', 'kpi'),
      },
      outfile: join(folder, file),
      tsconfig: join(repoRoot, 'tools', 'dev', 'tsconfig.json'),
      ...{ bundle: true, platform: 'node', target: 'node22', format: 'esm' },
      ...{ ignoreAnnotations: true, banner: { js: BANNER }, plugins: [ownUrl], logLevel: 'error' },
    });
  await Promise.all(Object.entries(BUNDLES).map(one));
  await stopBuilding();
}

/** A child of tools/kpi/payments-worker.ts. */
class Child {
  constructor(mode, config, env, { onMessage = () => {}, onEnd = () => {} } = {}) {
    this.mode = mode;
    this.reason = null;
    /** The runs of the queue it has in hand (a worker). */
    this.running = [];
    /** How many looks stand still in it (an app). */
    this.holding = 0;
    this.ended = false;
    this.lines = [];
    this.waiting = new Map();
    this.calls = 0;
    const file = BUNDLES[mode === 'staff' ? 'payments-staff.ts' : 'payments-worker.ts'];
    this.proc = spawn(process.execPath, [join(folder, file), mode, JSON.stringify(config)], {
      ...{ cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] },
    });
    processes.add(this.proc);
    this.pid = this.proc.pid;
    this.ready = new Promise((resolve, reject) => {
      this.proc.on('message', (message) => {
        if (message.ready) resolve(Object.assign(this, message.ready));
        else if (message.id !== undefined) this.#answer(message);
        else if (message.running !== undefined) this.running = message.running;
        else onMessage(message);
      });
      // `close`, not `exit`: what the process wrote before its end has been read then.
      this.closed = new Promise((done) => {
        this.proc.once('close', (code, signal) => {
          processes.delete(this.proc);
          this.ended = true;
          const error = new Error(
            `${mode} ${this.pid} ended (${signal ?? code}):\n${this.lines.slice(-30).join('\n')}`,
          );
          reject(error);
          for (const { reject: fail } of this.waiting.values()) fail(error);
          this.waiting.clear();
          done(signal);
          onEnd(this, signal, error);
        });
      });
    });
    this.ready.catch(() => {});
    for (const stream of [this.proc.stdout, this.proc.stderr]) {
      let rest = '';
      stream.on('data', (chunk) => {
        const parts = (rest + chunk).split('\n');
        rest = parts.pop();
        for (const line of parts) this.#line(line);
      });
    }
  }

  #line(line) {
    const killed = /^KP_KILL (\S+) (\S+)$/.exec(line);
    if (killed) {
      this.reason ??= { kind: killed[1], history: killed[2] === '-' ? null : Number(killed[2]) };
    }
    this.lines.push(line);
    if (this.lines.length > 200) this.lines.shift();
  }

  #answer({ id, result, error }) {
    const call = this.waiting.get(id);
    this.waiting.delete(id);
    if (error === undefined) call?.resolve(result);
    else call?.reject(new Error(`${this.mode}: ${error}`));
  }

  call(name, ...args) {
    this.calls += 1;
    const id = this.calls;
    return new Promise((resolve, reject) => {
      if (this.ended) return reject(new Error(`${this.mode} ${this.pid} has ended`));
      this.waiting.set(id, { resolve, reject });
      // It may be dying. Without the callback the error would be thrown at the harness, which would
      // leave its database and processes behind.
      this.proc.send({ id, name, args }, (error) => {
        if (!error) return;
        this.waiting.delete(id);
        reject(error);
      });
    });
  }

  /** Kills it at work; false when it is ending already. */
  kill(reason) {
    if (this.ended || this.reason !== null) return false;
    this.reason = reason;
    return this.proc.kill('SIGKILL');
  }
}

/** Something happened that no plan foresees; the run ends without a reading. */
let broken;
const brokenRun = new Promise((_, reject) => {
  broken = reject;
});
brokenRun.catch(() => {});

/** The apps and workers, with one spare of each that is ready. */
class Fleet {
  constructor(standin, env) {
    this.standin = standin;
    this.env = env;
    this.live = { app: [], worker: [], staff: [] };
    this.spare = { app: null, worker: null, staff: null };
    this.kills = [];
    this.stopping = false;
  }

  async #start(mode) {
    const port = await this.standin.call('door');
    const env = { ...this.env, STRIPE_MOCK_URL: `http://127.0.0.1:${port}` };
    const child = new Child(mode, {}, env, { onEnd: (...end) => void this.#ended(...end) });
    await this.standin.call('own', port, child.pid);
    return child;
  }

  async #replace(mode) {
    // Taken before the first wait: two that end together must not get the same one.
    const next = this.spare[mode] ?? this.#start(mode);
    this.spare[mode] = this.#start(mode);
    this.spare[mode].catch(broken);
    const child = await next;
    await child.ready;
    if (mode === 'worker') await child.call('go');
    this.live[mode].push(child);
  }

  async fill() {
    const modes = [...Array(APPS).fill('app'), ...Array(WORKERS).fill('worker')];
    await Promise.all(modes.map((mode) => this.#replace(mode)));
  }

  /** `count` staff processes, only for the closings. */
  async fillStaff(count) {
    await Promise.all(Array.from({ length: count }, () => this.#replace('staff')));
  }

  async #ended(child, signal, error) {
    if (this.stopping) return;
    try {
      const list = this.live[child.mode];
      if (list.includes(child)) list.splice(list.indexOf(child), 1);
      // The stand-in says why on another channel.
      const told = until('a reason', () => child.reason, 5_000, 20).catch(() => null);
      if (signal !== 'SIGKILL' || (await told) === null) throw error;
      this.kills.push({ pid: child.pid, mode: child.mode, ...child.reason });
      await this.#replace(child.mode);
    } catch (failure) {
      if (!this.stopping) broken(failure);
    }
  }

  /** The stand-in killed the process of a request. */
  killed({ pid, kind, history }) {
    const child = [...this.live.app, ...this.live.worker].find((c) => c.pid === pid);
    if (child) child.reason ??= { kind, history };
  }

  /**
   * `count` apps, different ones as far as there are; waits while none is alive. One in which a look
   * stands still is left alone while there is another: a kill meant for another request would end it.
   */
  async apps(count) {
    const alive = () => this.live.app.filter((c) => c.reason === null);
    await until('an app', () => alive().length > 0, 120_000, 20);
    const free = alive().filter((c) => c.holding === 0);
    const list = (free.length > 0 ? free : alive()).sort(() => Math.random() - 0.5);
    return Array.from({ length: count }, (_, i) => list[i % list.length]);
  }

  async stop() {
    this.stopping = true;
    for (const mode of ['app', 'worker', 'staff']) await this.spare[mode]?.catch(() => {});
  }
}

/**
 * One request to an app: `{ status, headers, text }`, or null when the process was killed under
 * it. An app that lives and does not answer breaks the run.
 */
async function ask(child, { method = 'POST', host = HOOK_HOST, path, headers = {}, body = '' }) {
  try {
    return await new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: child.port,
          method,
          path,
          agent: false,
          timeout: 60_000,
          headers: { ...headers, host, 'content-length': Buffer.byteLength(body) },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            text += chunk;
          });
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('no answer in 60 s')));
      req.on('error', reject);
      req.end(body);
    });
  } catch (error) {
    const ended = await Promise.race([child.closed.then(() => true), sleep(10_000)]);
    if (ended) return null;
    throw new Error(`app ${child.pid} lives and did not answer ${path}: ${error.message}`);
  }
}

/**
 * Stripe forgets a key after a day, when nothing it was used for is under way any more. So
 * whatever may send a key again runs in `shared`, and `forget` waits until nobody is in there.
 */
class Keys {
  constructor(forgetNow) {
    this.forgetNow = forgetNow;
    this.inside = 0;
    this.pending = null;
  }

  async shared(work) {
    while (this.pending) await this.pending;
    this.inside += 1;
    try {
      return await work();
    } finally {
      this.inside -= 1;
    }
  }

  /** Those who ask while one waits get the same. */
  forget() {
    this.pending ??= (async () => {
      try {
        await until('the end of what is under way', () => this.inside === 0, 180_000, 5);
        await this.forgetNow();
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }
}

// ---------------------------------------------------------------------------------------------
// The histories.

/** Does the work for each of the list, `atOnce` at a time. */
async function pool(list, atOnce, work) {
  const queue = [...list];
  const lane = async () => {
    for (let one = queue.shift(); one !== undefined; one = queue.shift()) await work(one);
  };
  await Promise.all(Array.from({ length: atOnce }, lane));
}

/** The request that brings an event, signed as Stripe signs it at this moment. */
function signedEvent(event) {
  const body = JSON.stringify(event);
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'stripe-signature': signature(body, DEFAULT_CONNECT_SECRET),
  };
  return { path: '/api/hooks/payments', headers, body };
}

/** What can happen, so that a run shows what it never met. */
const HAPPENINGS = [
  'never opened',
  'opened once',
  'opened again',
  'opened at once',
  'opened after its hour',
  'paid',
  'paid later',
  'paid later, the last event lost',
  'failed',
  'waits to the end',
  'left alone',
  'paid with another amount',
  'paid in another currency',
  'a sum that differs accepted',
  'accepted twice at once',
  'accepting another currency refused',
  'a sum that differs given back in full',
  'accepted and given back at once',
  'accepted when the money came back',
  'a sum that differs left as it is',
  'accepting refused after a refund in Stripe, its event lost',
  'accepting refused after a dispute in Stripe, its event lost',
  'dispute opened',
  'dispute won',
  'dispute lost',
  'dispute at once with a refund',
  'refund',
  'refunds at once',
  'refund beyond the amount',
  'refund command twice at once',
  'refund command after forgetKeys',
  'refund by hand',
  'refund by hand in parts',
  'refund by hand at once with ours',
  'refund of ours fails',
  'refund by hand fails',
  'refund of ours fails ten days later, its event lost',
  'refund by hand fails ten days later, its event lost',
  'refund of what came back',
  'a look overtaken by a later one',
  'a look from before a refund stored after it',
  'a look that failed between two others',
  'event in order',
  'event swapped',
  'event repeated',
  'event late',
  'event lost',
  "event of this payment with another tenant's account",
  "event of this account with another tenant's payment",
  "payment on another tenant's account that names ours",
  "refund of another tenant's payment",
  'opened after the feature was switched off',
  'access taken away with a page open',
  'access taken away while money is on its way',
  'access taken away with a refund under way',
];

class Histories {
  constructor({ seed, count, tenants, standin, fleet, keys }) {
    Object.assign(this, { seed, tenants, standin, fleet, keys });
    this.seen = Object.fromEntries(HAPPENINGS.map((name) => [name, 0]));
    this.lost = 0;
    /** Events that six deliveries in a row did not bring in. */
    this.givenUp = 0;
    this.races = 0;
    this.foreignAnswered = 0;
    this.calls = [];
    this.accepts = [];
    /** Those whose refund command comes again when Stripe forgot its keys. */
    this.repeats = [];
    /** Those whose address is opened after its hour. */
    this.tooLate = [];
    /** The tenant that took our access to its account away. */
    this.revoked = null;
    /** The event of that. */
    this.deauthorized = null;
    this.held = [];
    /** At the end of the run nothing is held back any more. */
    this.ending = false;
    this.foreign = { events: [], lookups: [], decoys: [], refunds: [] };
    this.byPayment = new Map();
    this.byIntent = new Map();
    this.all = Array.from({ length: count }, (_, index) => {
      const tenant = tenants[index % tenants.length];
      const late = tenant.off && Math.floor(index / tenants.length) % 2 === 1;
      return {
        ...{ index, tenant, plan: planOf(seed, index), chain: Promise.resolve(), aside: null },
        ...{ arrived: 0, session: null, intent: null, last: null, paymentId: null, payUrl: null },
        /** While it is above 0 its events are lost, whatever was drawn. */
        losing: 0,
        /** Its events are delivered at once, each beside the others: their types and deliveries. */
        apart: null,
        /** The app that gets the event of a dispute first then. */
        first: undefined,
        opensLate: late,
      };
    });
  }

  see(name, n = 1) {
    if (!(name in this.seen)) throw new Error(`no happening "${name}"`);
    this.seen[name] += n;
  }

  /** Whether the kill of a history has landed. */
  landed(h) {
    return this.fleet.kills.some((k) => k.history === h.index);
  }

  /**
   * A request of a history. `kills`: the kinds of kill that can land in it; one at a random moment
   * can land in every request.
   */
  async ask(h, child, call, kills = []) {
    const { kill } = h.plan;
    const due = kill !== null && !this.landed(h);
    if (due && kills.includes(kill) && ['handler', 'committed'].includes(kill)) {
      call.headers = { ...call.headers, 'x-kpi-kill': `${kill}:${h.index}` };
    }
    let open = true;
    if (due && kill === 'random' && Math.random() < 0.5) {
      setTimeout(() => {
        if (open) child.kill({ kind: 'random', history: h.index });
      }, Math.random() * 60);
    }
    try {
      return await ask(child, call);
    } finally {
      open = false;
    }
  }

  /** The same with any app, again until one has answered. */
  async insist(h, call) {
    for (let n = 0; n < 10; n += 1) {
      const [child] = await this.fleet.apps(1);
      const answer = await this.ask(h, child, { ...call });
      if (answer?.status === 200) return JSON.parse(answer.text);
      if (answer !== null) throw new Error(`${call.path} answered ${answer.status}`);
    }
    throw new Error(`${call.path}: ten processes were killed under it`);
  }

  // ---- starting and opening ----

  async start(h) {
    const { plan, tenant } = h;
    const input = {
      purpose: PURPOSE,
      referenceId: `history-${h.index}`,
      commandId: crypto.randomUUID(),
      currency: plan.currency,
      lines: [
        { name: 'Things', quantity: 2, unitMinor: plan.amountMinor / 4, kind: 'item' },
        { name: 'Delivery', quantity: 1, unitMinor: plan.amountMinor / 2, kind: 'delivery' },
      ],
      email: 'payer@example.test',
      automaticTax: false,
      successUrl: 'https://shop.example.test/thanks',
      cancelUrl: 'https://shop.example.test/basket',
    };
    const body = JSON.stringify({ tenantId: tenant.tenantId, input });
    const made = await this.insist(h, { path: '/kpi/start', body });
    Object.assign(h, made);
    this.byPayment.set(h.paymentId, h);
  }

  open(h) {
    const { plan, tenant } = h;
    const { host, pathname: path } = new URL(h.payUrl);
    const one = async (child) => {
      const answer = await this.ask(h, child, { method: 'GET', host, path });
      if (answer === null) return;
      // 200: a sentence instead of a page, as when the feature was switched off.
      if (![200, 303, 503].includes(answer.status)) {
        throw new Error(`the pay address answered ${answer.status}`);
      }
      const page = /\/connect\/checkout\/(\w+)$/.exec(answer.headers.location ?? '');
      if (page) h.session = page[1];
      if (h.opensLate) this.see('opened after the feature was switched off');
    };
    if (plan.opens === 0) {
      this.see('never opened');
      return;
    }
    return this.keys.shared(async () => {
      if (plan.kill?.startsWith('session.')) {
        const phase = plan.kill.split('.')[1];
        const arm = { kind: plan.kill, op: 'sessions.create', phase, history: h.index };
        await this.standin.call('arm', { ...arm, paymentId: h.paymentId });
      }
      this.see(
        plan.opens === 1 ? 'opened once' : plan.opensAtOnce ? 'opened at once' : 'opened again',
      );
      const children = await this.fleet.apps(plan.opens);
      if (plan.opensAtOnce) await Promise.all(children.map(one));
      else {
        for (let n = 0; n < plan.opens; n += 1) await one((await this.fleet.apps(1))[0]);
      }
      // No page yet: the process was killed, or the first of two openings was still at it.
      for (let n = 0; h.session === null && !tenant.isOff; n += 1) {
        if (this.landed(h) && !plan.comesBack) break;
        // Else a product that opens no page would pass as payers who left theirs alone.
        if (n === 10) throw new Error(`history ${h.index}: no page after ten more openings`);
        if (n > 0) await sleep(100);
        await one((await this.fleet.apps(1))[0]);
      }
    });
  }

  /** What comes before the feature of some tenants is switched off. */
  async begin(h) {
    await this.start(h);
    if (!h.opensLate) await this.open(h);
  }

  // ---- after the page ----

  async go(h) {
    const { plan } = h;
    if (h.opensLate) await this.open(h);
    if (plan.decoy) await this.decoy(h);
    if (h.session === null || plan.outcome === 'alone') {
      this.see('left alone');
      if (plan.tooLate) this.tooLate.push(h);
      return;
    }
    await this.pay(h);
    if (plan.outcome === 'failed' || plan.outcome === 'waits') return;
    for (const step of plan.steps) {
      if (plan.slowly) await h.chain;
      await this[step](h);
    }
    if (plan.outcome === 'other' && plan.steps.length === 0) {
      this.see('a sum that differs left as it is');
    }
    if (plan.repeat) this.repeats.push(h);
  }

  /** What happens now is not told to us: its events are lost. */
  async unheard(h, work) {
    // Those of before meet their own fate.
    await h.chain;
    // Two may be lost at once, one inside the other.
    h.losing += 1;
    try {
      return await work();
    } finally {
      // An event arrives before the answer of the call that made it.
      h.losing -= 1;
    }
  }

  async pay(h) {
    const { plan } = h;
    const { outcome, currency, paidMinor } = plan;
    const how = { async: plan.async };
    if (outcome === 'other') {
      if (plan.otherCurrency) how.currency = currency === 'EUR' ? 'usd' : 'eur';
      else how.amount = paidMinor;
      this.see(plan.otherCurrency ? 'paid in another currency' : 'paid with another amount');
    }
    const session = await this.standin.call('paySession', h.session, how);
    h.intent = session.payment_intent;
    this.byIntent.set(h.intent, h);
    if (outcome === 'waits') {
      this.see('waits to the end');
      return;
    }
    if (plan.async) {
      // A bank takes days: the first event has met its fate then, most of the time.
      if (plan.slowly) await h.chain;
      await sleep(Math.random() * 200);
      const end = outcome === 'failed' ? 'failed' : 'paid';
      const settle = () => this.standin.call('settleAsync', h.session, end);
      if (plan.lastLost) {
        await this.unheard(h, settle);
        this.see('paid later, the last event lost');
      } else await settle();
    }
    if (outcome === 'failed') this.see('failed');
    if (outcome === 'paid') this.see(plan.async ? 'paid later' : 'paid');
  }

  // ---- a sum that differs ----

  async callAccept(h, child, commandId) {
    const { tenantId, userId } = h.tenant;
    const input = { paymentId: h.paymentId, commandId };
    const from = Date.now();
    const answer = await this.ask(h, child, {
      ...{ path: '/kpi/accept', body: JSON.stringify({ tenantId, userId, input }) },
    });
    const status = answer?.status ?? null;
    if (![null, 200, 400, 503].includes(status)) {
      throw new Error(`acceptPayment answered ${status}`);
    }
    const codes = status === 400 ? JSON.parse(answer.text).codes : [];
    this.accepts.push({ ...input, pid: child.pid, from, until: Date.now(), status, codes });
    return { status, codes };
  }

  /** A member decides that the sum counts; answers the refusals, or null when it was accepted. */
  async accept(h) {
    const { acceptTwice, comesBack, otherCurrency } = h.plan;
    const first = crypto.randomUUID();
    const commands = [first];
    if (acceptTwice) commands.push(acceptTwice === 'same' ? first : crypto.randomUUID());
    const children = await this.fleet.apps(commands.length);
    const answers = await Promise.all(commands.map((id, i) => this.callAccept(h, children[i], id)));
    let isOpen = comesBack && answers[0].status === null;
    for (let n = 0; isOpen && n < REPEATS; n += 1) {
      await sleep(PAUSE_MS);
      const [child] = await this.fleet.apps(1);
      const answer = await this.callAccept(h, child, first);
      answers.push(answer);
      isOpen = answer.status === null;
    }
    const codes = answers.flatMap((a) => a.codes);
    const isAccepted = answers.some((a) => a.status === 200);
    if (isAccepted) this.see('a sum that differs accepted');
    if (isAccepted && acceptTwice) this.see('accepted twice at once');
    if (otherCurrency && codes.includes('payment_other_currency')) {
      this.see('accepting another currency refused');
    }
    return isAccepted ? null : codes;
  }

  /** One refund of ours; answers whether it was given. */
  giveBack(h, amountMinor) {
    const input = { paymentId: h.paymentId, amountMinor, commandId: crypto.randomUUID() };
    return this.keys.shared(async () => {
      let status = null;
      for (let n = 0; status === null && n <= (h.plan.comesBack ? REPEATS : 0); n += 1) {
        if (n > 0) await sleep(PAUSE_MS);
        const [child] = await this.fleet.apps(1);
        const call = await this.callRefund(h, child, input);
        this.calls.push(call);
        ({ status } = call);
      }
      return status === 200;
    });
  }

  async answer(h) {
    const { answer, paidMinor, lateBy } = h.plan;
    // Nobody decides about a sum before it is known here.
    await h.chain;
    if (answer === 'accept') await this.accept(h);
    if (answer === 'back') {
      const isGiven = await this.giveBack(h, paidMinor);
      if (isGiven) this.see('a sum that differs given back in full');
    }
    if (answer === 'returned') {
      await this.giveBack(h, paidMinor);
      const failed = await this.standin.call('failRefund', h.intent, 'ours');
      if (failed !== null) this.see('refund of ours fails');
      await h.chain;
      const codes = await this.accept(h);
      if (failed !== null && codes === null) this.see('accepted when the money came back');
    }
    if (answer === 'both') {
      const soon = async (work) => {
        await sleep(Math.random() * 40);
        await work();
      };
      await Promise.all([soon(() => this.giveBack(h, paidMinor)), soon(() => this.accept(h))]);
      this.see('accepted and given back at once');
    }
    if (answer === 'late' && lateBy === 'hand') {
      const given = await this.unheard(h, () => this.byHand(h, paidMinor));
      const codes = await this.accept(h);
      if (given && codes?.includes('payment_not_differs')) {
        this.see('accepting refused after a refund in Stripe, its event lost');
      }
    }
    if (answer === 'late' && lateBy === 'dispute') {
      await this.unheard(h, () => this.dispute(h));
      const codes = await this.accept(h);
      if (codes?.includes('payment_disputed')) {
        this.see('accepting refused after a dispute in Stripe, its event lost');
      }
    }
  }

  /** The owner of another account makes a payment there that names this one. */
  async decoy(h) {
    const { amountMinor, currency } = h.plan;
    const account = this.other(h).accountId;
    const made = await this.standin.call('decoy', {
      ...{ account, paymentId: h.paymentId, amountMinor, currency },
    });
    this.foreign.decoys.push(made.sessionId, made.intentId);
    this.see("payment on another tenant's account that names ours");
  }

  /** Another tenant than that of the history. */
  other(h) {
    const at = this.tenants.indexOf(h.tenant);
    const step = 1 + Math.floor(Math.random() * (this.tenants.length - 1));
    return this.tenants[(at + step) % this.tenants.length];
  }

  // ---- refunds ----

  /** The cookie of a tenant's owner; a sign-in counts as fresh for 15 minutes. */
  cookie(h) {
    const { tenant } = h;
    if (!tenant.signedIn || Date.now() - tenant.signedInAt > 8 * 60_000) {
      const { email, host } = tenant;
      tenant.signedInAt = Date.now();
      tenant.signedIn = this.insist(h, {
        path: '/kpi/sign-in',
        body: JSON.stringify({ email, host }),
      }).then((answer) => answer.cookie);
    }
    return tenant.signedIn;
  }

  async callRefund(h, child, input) {
    const { host } = h.tenant;
    const cookie = await this.cookie(h);
    const from = Date.now();
    const answer = await this.ask(h, child, {
      ...{ host, path: '/api/rpc/payments/refund', body: JSON.stringify({ json: input }) },
      headers: { origin: `https://${host}`, cookie, 'content-type': 'application/json' },
    });
    const status = answer?.status ?? null;
    // A payment that is refused, and Stripe or the database that has no time, are answers.
    if (status !== null && ![200, 400, 404, 409, 422, 429, 503].includes(status)) {
      throw new Error(`payments.refund answered ${status}: ${answer.text.slice(0, 200)}`);
    }
    return { ...input, pid: child.pid, from, until: Date.now(), status };
  }

  async refunds(h) {
    const { plan, paymentId } = h;
    const wanted = plan.refunds.map((amountMinor) => {
      this.see('refund');
      if (amountMinor > plan.paidMinor) this.see('refund beyond the amount');
      return { paymentId, amountMinor, commandId: crypto.randomUUID() };
    });
    h.commands = [...wanted];
    if (plan.twin) {
      wanted.splice(1, 0, wanted[0]);
      this.see('refund command twice at once');
    }
    await this.cookie(h);
    const work = async () => {
      if (plan.kill?.startsWith('refund.')) {
        const phase = plan.kill.split('.')[1];
        const arm = { kind: plan.kill, op: 'refunds.create', phase, history: h.index };
        await this.standin.call('arm', { ...arm, paymentId });
      }
      const together = plan.refundsAtOnce ? wanted : plan.twin ? wanted.slice(0, 2) : [];
      const alone = wanted.slice(together.length);
      const beside = plan.hand?.beside ? [this.hand(h, Math.random() * 60)] : [];
      if (beside.length > 0) this.see('refund by hand at once with ours');
      if (plan.disputeBeside) {
        beside.push(sleep(Math.random() * 60).then(() => this.dispute(h)));
        this.see('dispute at once with a refund');
      }
      if (together.length > 0) {
        const children = await this.fleet.apps(together.length);
        const made = await Promise.all(
          together.map((input, i) => this.callRefund(h, children[i], input)),
        );
        this.calls.push(...made);
        // They met when the second came in before the first had its answer.
        const [first, second] = [...made].sort((a, b) => a.from - b.from);
        if (second.from < first.until) this.races += 1;
        if (plan.refundsAtOnce) this.see('refunds at once');
        // Another history may have had their process killed, and a story needs them.
        if (plan.story !== null) alone.push(...together.filter((_, i) => made[i].status === null));
      }
      const once = async (input) => {
        const [child] = await this.fleet.apps(1);
        this.calls.push(await this.callRefund(h, child, input));
        return this.calls.at(-1).status;
      };
      for (const input of alone) {
        // Without a story a refund whose process was killed is left to the job, or to `repeat`.
        for (
          let n = 0;
          (await once(input)) === null && plan.story !== null && n < REPEATS;
          n += 1
        ) {
          await sleep(PAUSE_MS);
        }
      }
      await Promise.all(beside);
      // What was sent before the kill is made, and its events with it.
      if (plan.unheardRefunds) await this.standin.call('made');
    };
    const shared = () => this.keys.shared(work);
    await (plan.unheardRefunds ? this.unheard(h, shared) : shared());
  }

  async repeat(h) {
    if (h.commands === undefined) return;
    await this.keys.shared(async () => {
      const [child] = await this.fleet.apps(1);
      const isAnswered = ({ commandId }) =>
        this.calls.some((c) => c.commandId === commandId && c.status !== null);
      const command =
        h.commands.find((c) => !isAnswered(c)) ?? h.commands[h.index % h.commands.length];
      this.calls.push(await this.callRefund(h, child, command));
    });
    this.see('refund command after forgetKeys');
  }

  /** Answers whether it was given back. */
  async byHand(h, amountMinor) {
    try {
      await this.standin.call('hand', h.intent, amountMinor);
    } catch (error) {
      // As Stripe: nothing can be given back while a bank decides about it.
      if (!/charged back/.test(error.message)) throw error;
      return false;
    }
    this.see('refund by hand');
    return true;
  }

  async hand(h, afterMs = 0) {
    const { amountMinor, parts } = h.plan.hand;
    await sleep(afterMs);
    const each = Math.max(1, Math.floor(amountMinor / parts));
    const give = async () => {
      for (let n = 0; n < parts; n += 1) {
        if (!(await this.byHand(h, each))) return;
      }
      if (parts > 1) this.see('refund by hand in parts');
    };
    await (h.plan.unheardHand ? this.unheard(h, give) : give());
  }

  /** The bank of the payer returns a refund, and the money can be given back once more. */
  async fails(h) {
    const { whose, again, late, lost } = h.plan.fails;
    const fail = () => this.standin.call('failRefund', h.intent, whose);
    const failed = await (lost ? this.unheard(h, fail) : fail());
    if (failed === null) return;
    const name = whose === 'ours' ? 'refund of ours fails' : 'refund by hand fails';
    if (!late) this.see(name);
    else if (lost) this.see(`${name} ten days later, its event lost`);
    if (!again) return;
    if (await this.giveBack(h, failed.amountMinor)) this.see('refund of what came back');
  }

  async openDispute(h) {
    const dispute = await this.standin.call('openDispute', h.intent);
    this.see('dispute opened');
    return dispute;
  }

  async closeDispute(dispute, end) {
    await this.standin.call('closeDispute', dispute.id, end);
    this.see(`dispute ${end}`);
  }

  async dispute(h) {
    // One for a payment: another step may have opened it.
    if (h.isDisputed) return;
    h.isDisputed = true;
    const dispute = await this.openDispute(h);
    const { dispute: end } = h.plan;
    if (end === 'open') return;
    await sleep(Math.random() * 200);
    await this.closeDispute(dispute, end);
  }

  /**
   * Two looks in the other order than they began: that of the event which opens a dispute has its
   * answers and stands still, the one that sees the end is stored, and then the first is. After a
   * dispute that was won a refund by hand is seen in between too, so the first look also knows less
   * than was given back. When the process of the first is killed meanwhile, for another history,
   * another dispute tries again.
   */
  async overtaken(h) {
    if (h.isDisputed) return;
    h.isDisputed = true;
    await h.chain;
    const end = h.plan.dispute === 'open' ? 'won' : h.plan.dispute;
    for (let n = 0, isMet = false; n < 3 && !isMet; n += 1) {
      const [child] = await this.fleet.apps(1);
      child.holding += 1;
      h.first = child;
      h.apart = [];
      const held = this.standin.call('hold', h.intent);
      const dispute = await this.openDispute(h);
      const isHeld = await held;
      await this.closeDispute(dispute, end);
      const isGiven = end === 'won' && (await this.byHand(h, Math.ceil(h.plan.paidMinor / 10)));
      const isFirst = ({ type }) => type === 'charge.dispute.created';
      await Promise.all(h.apart.filter((one) => !isFirst(one)).map((one) => one.delivery));
      const wasHeld = await this.standin.call('letGo', h.intent);
      await Promise.all(h.apart.map((one) => one.delivery));
      child.holding -= 1;
      h.apart = null;
      isMet = isHeld && wasHeld;
      if (isMet) this.see('a look overtaken by a later one');
      if (isMet && isGiven) this.see('a look from before a refund stored after it');
    }
  }

  /** The administrator of this tenant names the payment of another. */
  async foreignRefund(h) {
    const others = this.all.filter((o) => o.tenant !== h.tenant && o.intent !== null);
    if (others.length === 0) return;
    const { paymentId } = others[Math.floor(Math.random() * others.length)];
    const input = { paymentId, amountMinor: 100, commandId: crypto.randomUUID() };
    const [child] = await this.fleet.apps(1);
    const { commandId, status } = await this.callRefund(h, child, input);
    this.foreign.refunds.push({ commandId, status });
    this.see("refund of another tenant's payment");
  }

  // ---- events ----

  /** An event as the stand-in sent it. */
  arrives(payload) {
    const event = JSON.parse(payload);
    const { object } = event.data;
    if (event.type === 'account.application.deauthorized') this.deauthorized = event;
    if (event.type.startsWith('account.')) return;
    const h =
      this.byPayment.get(object.client_reference_id) ?? this.byIntent.get(object.payment_intent);
    if (h === undefined) return broken(new Error(`${event.type} of no history`));
    if (event.account !== h.tenant.accountId) {
      // Of a decoy: a true event of another account that names our payment.
      h.chain = h.chain.then(() => this.sendForeign(event)).catch(broken);
      return;
    }
    h.last = event;
    if (h.apart !== null) {
      const isFirst = event.type === 'charge.dispute.created';
      const delivery = this.deliver(h, event, isFirst ? h.first : undefined);
      delivery.catch(broken);
      h.apart.push({ type: event.type, delivery });
      return;
    }
    if (h.losing > 0) return this.lose();
    const fate = h.plan.fates[h.arrived] ?? { way: 'now', copies: 1, foreign: null };
    h.arrived += 1;
    // One after the other: what is not swapped comes in order.
    h.chain = h.chain.then(() => this.work(h, event, fate)).catch(broken);
  }

  async work(h, event, fate) {
    if (fate.foreign !== null) await this.forge(h, event, fate.foreign);
    if (fate.way === 'lost') return this.lose();
    if (fate.way === 'swapped' && !this.ending && h.aside === null) {
      h.aside = event;
      return;
    }
    if (fate.way === 'late' || fate.way === 'dropped') {
      if (!this.ending) {
        this.held.push({ h, event, drop: fate.way === 'dropped' });
        return;
      }
      if (fate.way === 'dropped') return this.lose();
    }
    if (fate.copies > 1) this.see('event repeated');
    if (fate.copies > 1 && fate.atOnce) {
      const children = await this.fleet.apps(fate.copies);
      await Promise.all(children.map((child) => this.deliver(h, event, child)));
    } else {
      for (let n = 0; n < fate.copies; n += 1) await this.deliver(h, event);
    }
    if (h.aside === null) this.see('event in order');
    else {
      const before = h.aside;
      h.aside = null;
      await this.deliver(h, before);
      this.see('event swapped');
    }
  }

  lose() {
    this.lost += 1;
    this.see('event lost');
  }

  /** Posts an event as Stripe does, signed at this moment; the status, or null. */
  async post(h, child, event, kills = []) {
    const answer = await this.ask(h, child, signedEvent(event), kills);
    if (answer !== null && ![200, 500].includes(answer.status)) {
      throw new Error(`the hook answered ${answer.status} to ${event.type}`);
    }
    return answer?.status ?? null;
  }

  /** Stripe repeats what was not answered with 200, unless it was drawn that this one is lost. */
  async deliver(h, event, first) {
    const kills = event.type.startsWith('checkout.session.') ? ['handler', 'committed'] : [];
    for (let n = 0; n < 6; n += 1) {
      const child = n === 0 && first ? first : (await this.fleet.apps(1))[0];
      const status = await this.post(h, child, event, kills);
      if (status === 200) return;
      if (status === null && !h.plan.comesBack) return this.lose();
      await sleep(50 + Math.random() * 200);
    }
    // Not one of the lost events a run has to have: the hook did not take it.
    this.givenUp += 1;
  }

  /** The event again under an id of its own, with an account or a payment of another tenant. */
  async forge(h, event, kind) {
    let forged = { ...event, account: this.other(h).accountId };
    if (kind === 'othersPayment') {
      const others = this.all.filter((o) => o.tenant !== h.tenant && o.last !== null);
      if (others.length === 0) return;
      const { last } = others[Math.floor(Math.random() * others.length)];
      forged = { ...last, account: event.account };
    }
    const id = `evt_foreign${crypto.randomUUID().replaceAll('-', '')}`;
    await this.sendForeign({ ...forged, id }, h);
    this.see(
      kind === 'othersPayment'
        ? "event of this account with another tenant's payment"
        : "event of this payment with another tenant's account",
    );
  }

  async sendForeign(event, h = { plan: { kill: null } }) {
    const { id, account } = event;
    const { object: what, payment_intent: intent } = event.data.object;
    this.foreign.events.push(id);
    if (what !== 'checkout.session' && intent) this.foreign.lookups.push(`${account} ${intent}`);
    const [child] = await this.fleet.apps(1);
    if ((await this.post(h, child, event)) !== null) this.foreignAnswered += 1;
  }

  /** Waits until the stand-in has sent every event and each has met its fate. */
  async settled() {
    for (let quiet = 0; quiet < 2; ) {
      const before = sumOf(this.all, (h) => h.arrived);
      await this.standin.call('idle');
      await sleep(200);
      await Promise.all(this.all.map((h) => h.chain));
      quiet = sumOf(this.all, (h) => h.arrived) === before ? quiet + 1 : 0;
    }
  }

  // ---- all of them ----

  async run() {
    const off = this.all.filter((h) => h.tenant.off);
    const on = this.all.filter((h) => !h.tenant.off);
    const some = Math.ceil(AT_ONCE / 4);
    let done = 0;
    const whole = async (h) => {
      await this.go(h);
      done += 1;
      if (done % 50 === 0) log(`${done} histories, ${this.fleet.kills.length} kills`);
    };
    await Promise.all([
      (async () => {
        await pool(off, some, (h) => this.begin(h));
        for (const tenant of this.tenants.filter((t) => t.off)) {
          await sql`update platform.tenant_overrides
                       set features = features || '{"payments.tenant": false}'::jsonb
                     where tenant_id = ${tenant.tenantId}::uuid`;
          tenant.isOff = true;
        }
        await pool(off, some, whole);
      })(),
      pool(on, AT_ONCE - some, async (h) => {
        await this.begin(h);
        await whole(h);
      }),
    ]);
    // All at once, because Stripe forgets a key only when nothing it was used for is under way.
    log(`${this.repeats.length} refund commands come again when Stripe forgot its keys`);
    await this.keys.forget();
    await pool(this.repeats, AT_ONCE, (h) => this.repeat(h));
    await this.settled();
  }

  /** What was held back comes now, or never. */
  async release() {
    this.ending = true;
    for (const h of this.all) {
      if (h.aside !== null) this.held.push({ h, event: h.aside, drop: false });
      h.aside = null;
    }
    await pool(this.held.splice(0), AT_ONCE, async ({ h, event, drop }) => {
      if (drop) return this.lose();
      await this.deliver(h, event);
      this.see('event late');
    });
    await this.settled();
  }

  // ---- at the end of the run ----

  /**
   * A tenant takes our access to its account away: one with a page open, money on its way and a
   * payment to give back, as far as there is one. A refund is under way at that moment, its sender
   * killed.
   */
  async takeAccessAway() {
    const rows = await sql`
      select id, tenant_id as "tenantId", state, session_id is not null as opened,
             received_minor > 0 and refunded_minor = 0 and dispute is null as whole
        from tenant.payments`;
    const isKind = {
      open: (p) => p.state === 'started' && p.opened,
      waiting: (p) => p.state === 'waiting',
      whole: (p) => p.whole,
    };
    const mine = (tenant, kind) =>
      rows.filter((p) => p.tenantId === tenant.tenantId && isKind[kind](p));
    const kinds = Object.keys(isKind);
    const worth = (tenant) => kinds.filter((kind) => mine(tenant, kind).length > 0).length;
    const tenant = this.tenants
      .filter((t) => !t.off)
      .reduce((best, t) => (worth(t) > worth(best) ? t : best));
    const [whole] = mine(tenant, 'whole');
    if (whole !== undefined) {
      const h = this.byPayment.get(whole.id);
      const arm = { kind: 'refund.received', op: 'refunds.create', phase: 'received' };
      await this.standin.call('arm', { ...arm, history: h.index, paymentId: h.paymentId });
      await this.unheard(h, async () => {
        const [child] = await this.fleet.apps(1);
        const amountMinor = Math.ceil(h.plan.paidMinor / 2);
        const input = { paymentId: h.paymentId, amountMinor, commandId: crypto.randomUUID() };
        const call = await this.callRefund(h, child, input);
        this.calls.push(call);
        await this.standin.call('made');
        if (call.status === null) this.see('access taken away with a refund under way');
      });
    }
    this.revoked = tenant;
    await this.standin.call('revokeAccess', tenant.accountId);
    // The event comes now, or when the looks were refused already. Lost it may not be: without it
    // nobody can tell the tenant's will from a wrong key of ours, and the looks go on.
    if (random(this.seed, 7)() < 0.5) await this.tellRevoked();
    if (mine(tenant, 'open').length > 0) this.see('access taken away with a page open');
    if (mine(tenant, 'waiting').length > 0) {
      this.see('access taken away while money is on its way');
    }
  }

  /** The event of the access that was taken away; once. */
  async tellRevoked() {
    const event = this.deauthorized;
    this.deauthorized = null;
    if (event) await this.deliver({ plan: { kill: null, comesBack: true } }, event);
  }

  /** Addresses nobody opened in their hour. */
  openTooLate() {
    return pool(this.tooLate, 8, async (h) => {
      const { host, pathname: path } = new URL(h.payUrl);
      let answer = null;
      for (let n = 0; n < 10 && answer === null; n += 1) {
        const [child] = await this.fleet.apps(1);
        answer = await ask(child, { method: 'GET', host, path });
      }
      // Where it leads is judged by the books.
      if (![200, 303].includes(answer?.status)) {
        throw new Error(`the pay address answered ${answer?.status} after its hour`);
      }
      this.see('opened after its hour');
    });
  }

  /** Refunds of ten days ago fail. */
  async failLate() {
    const those = this.all.filter(
      (h) => h.plan.fails?.late && h.intent !== null && h.tenant !== this.revoked,
    );
    await pool(those, 8, (h) => this.fails(h));
    await this.settled();
  }

  /**
   * A look that failed learned nothing and may not count as one. The event of a dispute comes, and
   * its look stands still with its answers; the daily job looks and is refused; then the first look
   * is stored, as the last one there is.
   */
  async failBetween() {
    const those = this.all.filter(
      (h) => h.plan.failedBetween && h.intent !== null && h.tenant !== this.revoked,
    );
    // The daily job compares a payment as old as these only for its refund.
    const rows = await sql`select id from tenant.payments
                            where id = any(${those.map((h) => h.paymentId)}::uuid[])
                              and state = 'partly_refunded' and dispute is null`;
    const some = those.filter((h) => rows.some((r) => r.id === h.paymentId));
    if (some.length === 0) return;
    const ids = some.map((h) => h.paymentId);
    await sql`update tenant.payments set looked_at = looked_at - interval '1 day'
               where id = any(${ids}::uuid[])`;
    const held = await Promise.all(
      some.map(async (h) => {
        h.apart = [];
        const isHeld = this.standin.call('hold', h.intent);
        await this.openDispute(h);
        if (!(await isHeld)) return false;
        await this.standin.call('refuse', h.session);
        return true;
      }),
    );
    const [{ since }] = await sql`select clock_timestamp() as since`;
    await claimSchedule(this.fleet);
    // A request to Stripe has eight seconds, and the ones that stand still have begun theirs.
    const looked = async () =>
      (
        await sql`select 1 from tenant.payments
                  where id = any(${ids}::uuid[]) and looked_at < ${since}`
      ).length === 0;
    await until('the looks that fail', looked, 5_000, 50).catch(() => {});
    await Promise.all(
      some.map(async (h, i) => {
        const wasHeld = await this.standin.call('letGo', h.intent);
        const wasRefused = await this.standin.call('wasRefused', h.session);
        await Promise.all(h.apart.map((one) => one.delivery));
        h.apart = null;
        if (held[i] && wasHeld && wasRefused) this.see('a look that failed between two others');
      }),
    );
    await this.settled();
  }
}

// ---------------------------------------------------------------------------------------------
// The end of a run.

/** Runs that no living worker had in hand at the last count. */
let left = new Set();
/** How many counts in a row found a pointer claimed by a dispatcher, by its event and try. */
let claimed = new Map();

/** Runs of payments' jobs that are due, wait for a repeat or are under way, and pointers to them. */
const underWay = async (fleet) => {
  // A run whose worker was killed comes back when it is 30 seconds old. Nothing happens to it until
  // then, so it is made old: one that stood there twice without a worker.
  const active = await sql`select id from pgboss.job
                            where state = 'active' and data->>'job' like 'payments.%'`;
  const inHand = new Set(fleet.live.worker.flatMap((w) => w.running));
  const without = active.map((r) => r.id).filter((id) => !inHand.has(id));
  const old = without.filter((id) => left.has(id));
  left = new Set(without);
  if (old.length > 0) {
    await sql`update pgboss.job set started_on = started_on - interval '1 minute'
               where id = any(${old}::uuid[]) and state = 'active'`;
  }
  // A dispatcher claims pointers for a minute. One that was killed with them leaves them so: they
  // are free when they were claimed for three counts, far longer than a pass takes.
  const taken = await sql`select outbox_id as id, tries from jobs.due
                           where topic like 'job.payments.%' and tries > 0 and run_at > now()`;
  claimed = new Map(
    taken.map(({ id, tries }) => [`${id} ${tries}`, (claimed.get(`${id} ${tries}`) ?? 0) + 1]),
  );
  const stale = taken.filter(({ id, tries }) => claimed.get(`${id} ${tries}`) >= 3);
  if (stale.length > 0) {
    await sql`update jobs.due set run_at = now()
               where outbox_id = any(${stale.map((r) => r.id)}::uuid[]) and tries > 0`;
  }
  // The pause before a repeat passes as the clock does.
  await sql`update pgboss.job set start_after = now()
             where state = 'retry' and data->>'job' like 'payments.%' and start_after > now()`;
  const [row] = await sql`
    select (select count(*) from jobs.due
             where topic like 'job.payments.%' and (run_at <= now() or tries > 0))::int
         + (select count(*) from pgboss.job
             where data->>'job' like 'payments.%'
               and state in ('created', 'retry', 'active'))::int as n`;
  return row.n;
};

/** The histories of ./payments-closings.mjs, with tenants of their own, and their reading. */
async function closingsReading({ seed, count, env, url, standin, fleet, takeEvents }) {
  const [setup] = await Promise.all([
    new Child('tenants', { count, first: TENANTS + 1 }, { ...env, STRIPE_MOCK_URL: url }).ready,
    fleet.fillStaff(2),
  ]);
  setup.proc.kill('SIGTERM');
  const { tenants } = setup;
  log(`${count} workspaces that are closed, opened again or deleted`);
  const closings = new Closings({
    ...{ seed, tenants, standin, fleet, sql, random, ask, until, sleep, pool, log, broken },
    ...{ purpose: PURPOSE, underWay: () => underWay(fleet) },
    daily: async () => {
      await claimSchedule(fleet);
      await idle('the daily job of the closings', fleet);
    },
    eventRequest: signedEvent,
  });
  takeEvents((event) => closings.takes(event));
  await closings.run();
  const { asked, books, ...told } = await standin.call('report');
  const accounts = Object.fromEntries(tenants.map((t) => [t.tenantId, t.accountId]));
  const own = new Set(Object.values(accounts));
  const mine = (list) => list.filter(({ account }) => own.has(account));
  const run = {
    ...told,
    accounts,
    books: Object.fromEntries(Object.entries(books).map(([kind, list]) => [kind, mine(list)])),
    asked: mine(asked),
    calls: closings.calls,
    ...{ accepts: [], tooLate: [], foreign: { events: [], lookups: [], decoys: [], refunds: [] } },
    rows: await rowsOf(Object.keys(accounts)),
  };
  if (run.rows.payments.length !== count) {
    throw new Error(`${run.rows.payments.length} payments for ${count} closings`);
  }
  const { value, found } = closingsOf(readingOf, run, closings.histories());
  return { value, found, seen: closings.seen, never: closings.never(), closings };
}

/** Waits until no job of payments is due any more. */
async function idle(what, fleet) {
  let quiet = 0;
  await until(
    `${what}: the end of the jobs`,
    async () => {
      quiet = (await underWay(fleet)) === 0 ? quiet + 1 : 0;
      return quiet >= 4;
    },
    900_000,
    400,
  );
}

/**
 * The clock moves by `ms`: every time a payment, a refund or a queued job holds is that much older.
 * `db` is a connection of a superuser (the measurement's own by default). The guards of a payment and
 * of a refund bind every role but the owner of the table (migration 4534), a superuser too, and they
 * refuse a new `created_at` or `pay_until`; the owner sees one tenant at a time. So these two
 * statements, and no other, run without the triggers of their tables, which are the guards alone.
 */
export const moveClock = (ms, db = sql) =>
  db.begin(async (tx) => {
    const by = tx`make_interval(secs => ${ms / 1000}::float8)`;
    await tx`set local session_replication_role = replica`;
    await tx`update tenant.payments
                set created_at = created_at - ${by}, pay_until = pay_until - ${by},
                    look_at = look_at - ${by}, looked_at = looked_at - ${by},
                    merged_look_at = merged_look_at - ${by},
                    refunded_at = refunded_at - ${by}`;
    await tx`update tenant.payment_refunds
                set created_at = created_at - ${by}, updated_at = updated_at - ${by}`;
    await tx`set local session_replication_role = origin`;
    await tx`update platform.payment_accounts set updated_at = updated_at - ${by}`;
    for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
      await tx`update ${tx(table)} set available_at = available_at - ${by}
                where topic like 'job.payments.%' and processed_at is null`;
    }
    await tx`update jobs.due set run_at = run_at - ${by} where topic like 'job.payments.%'`;
  });

/** A worker claims the schedule of the daily job now, and not when its own loop comes round to it. */
async function claimSchedule(fleet) {
  await sql`update jobs.schedules set next_run_at = now() where name = 'payments.daily'`;
  const isClaimed = async () => {
    const worker = fleet.live.worker.find((w) => w.reason === null && !w.ended);
    // It may be killed at this; then another one is asked.
    await worker?.call('schedule').catch(() => {});
    const rows = await sql`select 1 from jobs.schedules
                            where name = 'payments.daily' and next_run_at > now()`;
    return rows.length > 0;
  };
  await until('the schedule', isClaimed, 120_000, 100);
}

/** Midnight passes, and the daily job of every tenant runs until none asks for another run. */
async function daily(tenantCount, fleet) {
  await sql`update tenant.payments set looked_at = looked_at - interval '1 day'`;
  const [{ since }] = await sql`select clock_timestamp() as since`;
  for (let round = 0; ; round += 1) {
    const [{ n }] = await sql`
      select count(distinct data->>'tenantId')::int as n from pgboss.job
       where data->>'job' = 'payments.daily' and state = 'completed' and created_on >= ${since}`;
    if (n >= tenantCount) return;
    // A worker that was killed after it had claimed the schedule leaves some tenants out.
    if (round === 5) throw new Error(`the daily job ran for ${n} of ${tenantCount} tenants`);
    await claimSchedule(fleet);
    await idle('the daily job', fleet);
  }
}

/**
 * Kills workers while they work off jobs of payments until `work` is done: `rounds` times in a
 * handler, after a commit and at a random moment.
 */
async function harassed(fleet, rounds, work) {
  let over = false;
  const armed = new Set();
  const free = () => fleet.live.worker.find((w) => w.reason === null && !w.ended && !armed.has(w));
  const inPlace = async () => {
    for (let n = 0; n < rounds * 2 && !over; n += 1) {
      const worker = await until('a worker', () => over || free(), 120_000);
      if (over) return;
      armed.add(worker);
      const kind = n % 2 === 0 ? 'handler' : 'committed';
      // It may be killed by the other lane at this moment.
      await worker.call('arm', { kind, history: null }).catch(() => {});
      while (!over && !worker.ended) await sleep(20);
    }
  };
  const anywhere = async () => {
    for (let n = 0; n < rounds && !over; ) {
      const worker = fleet.live.worker.find((w) => w.running.length > 0 && !armed.has(w));
      await sleep(worker ? Math.random() * 30 : 2);
      if (worker?.running.length > 0 && worker.kill({ kind: 'random', history: null })) n += 1;
    }
  };
  const killing = Promise.all([inPlace(), anywhere()]);
  killing.catch(broken);
  try {
    await work();
  } finally {
    over = true;
    await killing;
    for (const worker of armed) if (!worker.ended) await worker.call('arm', null).catch(() => {});
  }
}

const waitingLooks = async () => {
  const [{ n }] = await sql`select count(*)::int as n from jobs.due
                             where topic in ('job.payments.look', 'job.payments.refund.send')`;
  return n;
};

/**
 * The order matters. A lost event about a refund or a dispute is found by the daily job, for three
 * days or, about a refund, thirty: without step 2 before the clock moves far, the reading would
 * blame the product for a measurement that waited too long. Whatever happened at a tenant is known
 * here before it takes our access away, because nobody could learn it afterwards. The look that
 * failed is the last one, because any later look would put right what it did.
 */
async function finish({ histories, standin, fleet, tenants }) {
  const rounds = Math.ceil(histories.all.length / 500);
  log(`${histories.held.length} events were held back; they come or are dropped`);
  await histories.release();

  log('the daily job, while all payments are young');
  await harassed(fleet, rounds, () => daily(tenants.length, fleet));
  log('a tenant takes our access to its account away');
  await histories.takeAccessAway();

  log('the clock moves past the looks');
  await harassed(fleet, rounds, async () => {
    await moveClock(3 * HOUR);
    await Promise.all([idle('the looks', fleet), histories.openTooLate()]);
  });
  await histories.tellRevoked();
  log('the clock moves past the end of the pages');
  // Stripe ends a page by its own clock; those events are lost or come like the others.
  const { books } = await standin.call('report');
  for (const { object } of books.sessions) {
    if (object.status === 'open') await standin.call('expireSession', object.id);
  }
  // A payment that still waits gets one more look. The oldest is a good two days old then, and the
  // daily job looks back three.
  for (let n = 0; n < 2; n += 1) {
    if (n > 0 && (await waitingLooks()) === 0) break;
    await moveClock(DAY);
    await idle('the looks', fleet);
  }
  await histories.settled();

  log('the daily job once more');
  await daily(tenants.length, fleet);
  await histories.settled();
  await idle('the last jobs', fleet);

  log('ten days later refunds fail');
  await moveClock(10 * DAY);
  await histories.failLate();
  await daily(tenants.length, fleet);
  await idle('the last jobs', fleet);

  log('a look that failed stands between two others');
  await histories.failBetween();
  await idle('the last jobs', fleet);
}

/**
 * What the database holds, for `readingOf`; with `tenantIds` of these tenants alone and with the rows
 * that a deletion took.
 */
async function rowsOf(tenantIds = null) {
  const table = (name) => sql.unsafe(tenantIds === null ? name : withGone(name));
  const mine = (alias) =>
    tenantIds === null
      ? sql`true`
      : sql`${sql.unsafe(alias)}.tenant_id = any(${tenantIds}::uuid[])`;
  const [payments, refunds, events, effects, audits, tries] = await Promise.all([
    sql`select id, tenant_id as "tenantId", account_id as "accountId", state,
               amount_minor::float8 as "amountMinor", currency, session_id as "sessionId",
               intent_id as "intentId", refunded_minor::float8 as "refundedMinor",
               received_minor::float8 as "receivedMinor", dispute, alarm_code as alarm,
               waiting_at is not null as waited, expired_at is not null as expired,
               received_currency as "receivedCurrency"
          from ${table('tenant.payments')} p where ${mine('p')} order by id`,
    sql`select id, tenant_id as "tenantId", payment_id as "paymentId",
               command_id as "commandId", amount_minor::float8 as "amountMinor", state,
               provider_refund_id as "providerRefundId", error_code as "errorCode"
          from ${table('tenant.payment_refunds')} r where ${mine('r')} order by id`,
    sql`select event_id as "eventId", payment_id as "paymentId", type
          from ${table('tenant.payment_events')} e where ${mine('e')}`,
    sql`select o.id, o.tenant_id as "tenantId", o.payload->>'paymentId' as "paymentId",
               o.payload->>'kind' as kind, (o.payload->>'amountMinor')::float8 as "amountMinor",
               (o.payload->>'receivedMinor')::float8 as "receivedMinor",
               o.payload->>'dispute' as dispute
          from ${table(OUTBOX_ALL)} o where o.topic = ${PURPOSE} and ${mine('o')}`,
    sql`select a.id, a.detail->>'eventId' as "eventId", a.object_id as "paymentId"
          from ${table(AUDIT_ALL)} a
         where a.action = 'payments.event' and a.detail->>'eventId' is not null
           and ${mine('a')}`,
    // A job that will really run: its event is open, and a pointer or a queued run leads to it.
    sql`select coalesce(o.payload->>'refundId', o.payload->>'paymentId') as id
          from ${sql.unsafe(OUTBOX_ALL)} o
         where o.topic in ('job.payments.look', 'job.payments.refund.send')
           and o.processed_at is null and ${mine('o')}
           and (exists (select from jobs.due d where d.outbox_id = o.id)
                or exists (select from pgboss.job j
                            where j.data->>'ref' = o.id::text
                              and j.state in ('created', 'retry', 'active')))`,
  ]);
  // `newId` begins with the time in milliseconds, and it is made under the lock of the payment.
  const timeOf = (id) => Number.parseInt(id.replace('-', '').slice(0, 12), 16);
  for (const r of refunds) r.reservedAt = timeOf(r.id);
  for (const e of [...effects, ...audits]) e.at = timeOf(e.id);
  return { payments, refunds, events, effects, audits, tries: tries.map((t) => t.id) };
}

// ---------------------------------------------------------------------------------------------
// The run.

function runCommand(command, args, env) {
  return new Promise((resolve) => {
    const proc = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', env });
    processes.add(proc);
    proc.once('exit', (code) => {
      processes.delete(proc);
      resolve(code ?? 1);
    });
  });
}

function childEnv() {
  const own = parseEnv(readFileSync(join(repoRoot, '.env.test'), 'utf8'));
  return paymentsEnv({ ...process.env, ...own }, { folder });
}

async function buildDatabase(env) {
  if ((await runCommand(process.execPath, [join(repoRoot, 'tools/db/ensure.mjs')])) !== 0) {
    throw new Error('tools/db/ensure.mjs failed');
  }
  psql(`drop database if exists ${DATABASE} with (force)`);
  psql(`create database ${DATABASE} owner erp_migrator`);
  if ((await runCommand('pnpm', ['db:migrate'], env)) !== 0) {
    throw new Error(`\`pnpm db:migrate\` on ${DATABASE} failed`);
  }
  // The tenant tables show their owner one tenant at a time, and `jobs.due` nothing at all.
  sql = postgres({
    ...{ host: 'localhost', database: DATABASE, max: 6, onnotice: () => {} },
    ...{ username: superuser.name, password: superuser.password },
    types: JSON_TYPES,
  });
}

async function measure({ seed, histories: count }) {
  const env = childEnv();
  log(`building ${DATABASE}`);
  await Promise.all([buildDatabase(env), bundleWorkers()]);

  let fleet;
  let histories;
  /** Takes an event of the closings, once they are there. */
  let takesOfClosings = () => false;
  const standin = new Child('standin', {}, env, {
    onMessage: ({ event, killed }) => {
      if (event !== undefined && !takesOfClosings(event)) histories?.arrives(event);
      if (killed !== undefined) fleet.killed(killed);
    },
    onEnd: (_child, _signal, error) => broken(error),
  });
  await standin.ready;
  const url = `http://127.0.0.1:${standin.port}`;
  const setup = new Child('tenants', { count: TENANTS }, { ...env, STRIPE_MOCK_URL: url });
  const { tenants } = await setup.ready;
  setup.proc.kill('SIGTERM');
  // Not the first two: their histories are those with a kill and those with a story.
  for (const tenant of tenants.slice(2, 2 + SWITCHED_OFF)) tenant.off = true;
  fleet = new Fleet(standin, env);
  await fleet.fill();
  log(`${tenants.length} tenants, ${APPS} apps, ${WORKERS} workers; seed ${seed}`);

  const keys = new Keys(async () => {
    // A run of the job that looked before the last sending ended must not send after this.
    await until(
      'the refunds of the jobs',
      async () =>
        (
          await sql`select 1 from pgboss.job where state = 'active'
                      and data->>'job' = 'payments.refund.send' limit 1`
        ).length === 0,
      60_000,
      20,
    );
    await standin.call('forget');
  });
  histories = new Histories({ seed, count, tenants, standin, fleet, keys });
  await histories.run();
  log(`${count} histories are through, ${fleet.kills.length} kills`);
  await finish({ histories, standin, fleet, tenants });

  const rows = await rowsOf();
  const { asked, ...told } = await standin.call('report');
  const missing = histories.all.filter((h) => !rows.payments.some((p) => p.id === h.paymentId));
  if (missing.length > 0 || rows.payments.length !== count) {
    throw new Error(`${rows.payments.length} payments for ${count} histories`);
  }
  const accounts = Object.fromEntries(tenants.map((t) => [t.tenantId, t.accountId]));
  const { calls, accepts, foreign, seen, lost, givenUp, races } = histories;
  const tooLate = histories.tooLate.map((h) => h.paymentId);
  const run = { ...told, accounts, asked, calls, accepts, tooLate, foreign, rows };
  const { met, ...reading } = readingOf(run);
  const kills = Object.fromEntries(
    KILLS.map((kind) => [kind, fleet.kills.filter((k) => k.kind === kind).length]),
  );
  const never = [...Object.entries(seen), ...Object.entries(kills)]
    .filter(([, n]) => n === 0)
    .map(([name]) => name);
  // After the reading of the first part, whose rows and kills are counted.
  const closed = await closingsReading({
    ...{ seed, count: Math.min(CLOSINGS, Math.max(21, count)), env, url, standin, fleet },
    takeEvents: (takes) => {
      takesOfClosings = takes;
    },
  });
  await fleet.stop();
  for (const name of COUNTS) {
    reading.value[name] += closed.value[name] ?? 0;
    reading.found[name].push(
      ...closed.found[name].map((one) => ({ ...one, what: `closing: ${one.what}` })),
    );
  }
  never.push(...closed.never);
  Object.assign(seen, closed.seen);
  const index = new Map(
    [...histories.all, ...closed.closings.all].map((h) => [h.paymentId, h.index]),
  );
  return {
    ...reading,
    seen,
    requests: asked.length,
    historyOf: (paymentId) => index.get(paymentId) ?? null,
    done: {
      seed,
      histories: count,
      kills,
      lost,
      givenUp,
      races,
      foreign: histories.foreignAnswered,
      closings: closed.closings.all.length,
      deletions: closed.seen['a deletion done'],
      deletionsWaited: closed.seen['a deletion that waited for a refund'],
      deletionsKilled: closed.seen['a deletion killed'],
      never,
      ...met,
    },
  };
}

async function stopAll() {
  await Promise.all(
    [...processes].map(
      (proc) =>
        new Promise((resolve) => {
          if (proc.exitCode !== null || proc.signalCode !== null) return resolve();
          proc.once('exit', resolve);
          proc.kill('SIGKILL');
        }),
    ),
  );
}

let cleaned = false;
function cleanUp() {
  if (cleaned) return;
  cleaned = true;
  try {
    psql(`drop database if exists ${DATABASE} with (force)`);
  } catch (error) {
    console.error(`kpi:payments: could not drop ${DATABASE}: ${error.message}`);
  }
  if (folder) rmSync(folder, { recursive: true, force: true });
}

function show({ value, found, shown, seen, done, requests, historyOf }) {
  log(detailOf(done, shown));
  console.log(`requests of ours at the stand-in: ${requests}`);
  console.log(
    Object.entries(seen)
      .map(([name, n]) => `  ${String(n).padStart(5)} ${name}`)
      .join('\n'),
  );
  console.log(`never met: ${done.never.length === 0 ? 'nothing' : done.never.join('; ')}`);
  for (const count of COUNTS) {
    for (const { what, paymentId } of found[count].slice(0, 20)) {
      console.log(`${count}: history ${historyOf(paymentId) ?? '-'}: ${what}`);
    }
  }
  console.log(`KWS20: ${JSON.stringify(value)}`);
}

async function main() {
  let options;
  try {
    options = optionsOf(process.argv.slice(2));
  } catch (error) {
    console.error(`kpi:payments: ${error.message}`);
    process.exit(2);
  }
  folder = mkdtempSync(join(tmpdir(), 'kpi-payments-'));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      for (const proc of processes) proc.kill('SIGKILL');
      cleanUp();
      process.exit(1);
    });
  }
  let result;
  let reading;
  try {
    result = await Promise.race([measure(options), brokenRun]);
    show(result);
    if (!options.dry) reading = kws20Reading(result);
  } catch (error) {
    console.error(`kpi:payments: ${error?.stack ?? error}; no reading recorded`);
  }
  await stopAll();
  await sql?.end({ timeout: 5 }).catch(() => {});
  cleanUp();
  if (result === undefined || (!options.dry && reading === undefined)) process.exit(1);
  if (reading !== undefined) {
    const { value, pass, detail } = reading;
    writeReading('KWS20', { value, pass, detail, target: TARGET });
    const counts = COUNTS.map((count) => `${value[count]} ${count}`).join(', ');
    const step = process.env.KWS_STEP || 'TWS9S08b';
    const date = new Date().toISOString().slice(0, 10);
    const verdict = pass ? 'target met' : 'target missed';
    logRow(repoRoot, `| ${date} | ${step} | KWS20 | ${counts} | ${verdict}; ${detail} |`);
  }
  log(options.dry ? 'a dry run: nothing is recorded' : 'recorded');
  const missed = COUNTS.some((count) => result.value[count] !== 0);
  process.exit(options.gate && missed ? 1 : 0);
}

if (isMain(import.meta.url)) await main();
