// `node tools/kpi/payments.mjs --only KWS20 [--gate] [--seed <n>] [--histories <n> --dry]`: KWS20,
// the money of tenant payments (autobuild/SPEC.md "KPIs of this track"), measured on the real code
// in real processes that are killed. Built on the pattern of `pnpm kpi:billing`.
//
//  1. Database `erp_payments_kpi` is dropped, created and migrated. The stand-in for Stripe runs in
//     a process of its own, without its limit on refunds, and so do three client apps and two job
//     workers (tools/kpi/payments-worker.ts), each with a spare that is ready. 25 tenants, each with
//     an account; two of them lose the feature after their payments started.
//  2. A history is one payment and what happens to it (`planOf`, drawn from the seed; the moment two
//     processes meet is not drawn and differs from run to run). Events of the stand-in come to the
//     harness, which delivers them in order, swapped, repeated, late or never, and forges some.
//     Some histories have a process killed with SIGKILL (`KILLS`).
//  3. The end of the run (`finish`), in an order that matters: held events are delivered or dropped;
//     the daily job compares every payment while all are young; the clock moves past every look and
//     then past the end of the pages; the daily job runs once more. The clock is moved in the rows
//     alone.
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
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';
import postgres from 'postgres';
import { psql, superuser } from '../db/lib.mjs';
import { DEFAULT_CONNECT_SECRET } from '../stripe-mock/connect.mjs';
import { signature } from '../stripe-mock/server.mjs';
import { logRow } from './k3.mjs';
import { AUDIT_ALL, isMain, OUTBOX_ALL, repoRoot, writeReading } from './lib.mjs';

export const DATABASE = 'erp_payments_kpi';
export const KPIS = ['KWS20'];
export const COUNTS = [
  'paidWithoutEffect',
  'effectWithoutPayment',
  'foreignAccount',
  'refundedBeyond',
  'wrongState',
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
};
export const TARGET =
  '1,000 histories with repeated, late, lost, swapped and foreign events and killed processes: 0 paid without effect, 0 effect without payment, 0 use of another account, 0 refunded beyond what was paid, 0 in a wrong state';

const TENANTS = 25;
/** These lose the feature after their payments started. */
const SWITCHED_OFF = 2;
const APPS = 3;
const WORKERS = 2;
const AT_ONCE = 12;
const PURPOSE = 'kpi.effect';
const WORKER_FILE = join(repoRoot, 'tools', 'kpi', 'payments-worker.ts');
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

/** What is drawn for history `i`. Every fifth has a kill, each kind in its turn. */
export function planOf(seed, i) {
  const rng = random(seed, i);
  const chance = (p) => rng() < p;
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const kill = i % 5 === 0 ? KILLS[(i / 5) % KILLS.length] : null;
  const atSession = kill?.startsWith('session.') === true;
  const atRefund = kill?.startsWith('refund.') === true;
  const atEvent = kill === 'handler' || kill === 'committed';

  let outcome = weighed(rng, [
    ['paid', 0.66],
    ['alone', 0.16],
    ['failed', 0.09],
    ['other', 0.09],
  ]);
  if (atRefund || atEvent) outcome = 'paid';
  let opens = weighed(rng, [
    [1, 0.55],
    [2, 0.27],
    [3, 0.18],
  ]);
  if (outcome === 'alone' && !atSession && chance(0.3)) opens = 0;

  const amountMinor = (20 + Math.floor(rng() * 400)) * 100;
  const part = (fraction) => Math.max(1, Math.round(amountMinor * fraction));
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
    ? { amountMinor: part(pick([0.3, 0.5, 1])), beside: chance(0.35) }
    : null;

  const steps = [];
  if (refunds > 0) steps.push('refunds');
  if (hand && !(hand.beside && refunds > 0)) steps.push('hand');
  if (chance(0.2)) steps.push('dispute');
  if (chance(0.12)) steps.push('foreignRefund');
  for (let n = steps.length - 1; n > 0; n -= 1) {
    const other = Math.floor(rng() * (n + 1));
    [steps[n], steps[other]] = [steps[other], steps[n]];
  }
  if (atRefund) steps.sort((a, b) => Number(b === 'refunds') - Number(a === 'refunds'));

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

  return {
    kill,
    outcome,
    /** The money comes later than the page ends (`failed` is always so). */
    async: outcome === 'failed' || (outcome === 'paid' && !atEvent && chance(0.15)),
    /** With `other`: another amount, or the same in another currency. */
    otherCurrency: chance(0.5),
    amountMinor,
    currency: pick(['SEK', 'EUR', 'USD']),
    opens,
    opensAtOnce: opens > 1 && chance(0.6),
    /** Whether somebody comes back after a process was killed under him. */
    comesBack: chance(0.7),
    refunds: wanted,
    refundsAtOnce: refunds > 1 && chance(0.7),
    /** The first command is sent twice at once. */
    twin: refunds > 0 && chance(0.15),
    /** A command is repeated after Stripe forgot its keys. */
    repeat: refunds > 0 && chance(0.4),
    hand,
    dispute: pick(['open', 'won', 'lost']),
    steps,
    decoy: chance(0.04),
    /** Each step waits until the events before it met their fate; else they come in between. */
    slowly: chance(0.7),
    fates,
  };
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

/**
 * The state a payment should have by the books. `came`: money came in; `money`: it is what was
 * agreed. `started` is right only for one whose page is open, `waiting` while its money is on the
 * way.
 */
function stateOfBooks({ payment, session, intent, came, money, refunds }) {
  if (came) {
    const back = sumOf(
      refunds.filter((r) => r.status === 'succeeded'),
      (r) => r.amount,
    );
    if (back >= intent.amount_received) return 'refunded';
    if (!money) return 'differs';
    return back > 0 ? 'partly_refunded' : 'paid';
  }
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
 * - `books`: the objects of the stand-in; `asked`: the requests of our processes; `hands`: the
 *   refunds by hand, with their id and time; every other refund in the books is ours;
 * - `calls`: our calls of `payments.refund`: `{ commandId, paymentId, pid, from, until }`;
 * - `foreign`: what was sent in the name of another tenant: `events` (ids), `lookups`
 *   (`<account> <intent>` of the events that name an intent), `decoys` (ids of sessions and intents
 *   made to look like ours), `refunds` (`{ commandId, status }`);
 * - `rows`: `payments`, `refunds` (with `reservedAt`), `events`, `effects`, `audits`, `tries`, from
 *   the database.
 *
 * Answers `value` (the five counts), `found` (what was counted, by count) and `shown` (what is
 * told and not judged).
 */
export function readingOf(run) {
  const { accounts, books, asked, hands, calls, foreign, rows } = run;
  const found = Object.fromEntries(COUNTS.map((count) => [count, []]));
  const add = (count, what, paymentId = null) => found[count].push({ what, paymentId });
  const shown = { handAfterTheLook: 0, lookupsForForeignEvents: 0 };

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

  const refundRows = by(rows.refunds, (r) => r.paymentId);
  const effectRows = by(rows.effects, (e) => e.paymentId);
  const tries = new Set(rows.tries);
  const decoys = new Set(foreign.decoys);
  const lookups = new Set(foreign.lookups);
  const foreignEvents = new Set(foreign.events);
  const foreignCommands = new Set(foreign.refunds.map((r) => r.commandId));
  const madeByHand = new Set(hands.map((h) => h.id));

  // ---- each payment ----

  for (const payment of rows.payments) {
    const { id, tenantId, amountMinor, currency } = payment;
    const own = (sessionsOfPayment.get(id) ?? []).filter((s) => s.account === accounts[tenantId]);
    if (own.length > 1) add('wrongState', `${own.length} sessions for one payment`, id);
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
    const refunds = refundsOfIntent.get(intent?.id) ?? [];
    const disputes = disputesOfIntent.get(intent?.id) ?? [];
    const effects = [...(effectRows.get(id) ?? [])].sort(byId);
    const ofKind = (kind) => effects.filter((e) => e.kind === kind);
    const paid = ofKind('paid');

    if (money) {
      if (paid.length === 0) add('paidWithoutEffect', 'no effect', id);
      if (!['paid', 'partly_refunded', 'refunded'].includes(payment.state)) {
        add('paidWithoutEffect', `the state is ${payment.state}`, id);
      }
    }
    for (const [n, effect] of paid.entries()) {
      if (!money) add('effectWithoutPayment', 'paid, and no such money', id);
      else if (n > 0) add('effectWithoutPayment', 'paid a second time', id);
      else if (effect.amountMinor !== amountMinor) {
        add('effectWithoutPayment', `paid with ${effect.amountMinor} for ${amountMinor}`, id);
      }
    }
    for (const [n, effect] of ofKind('expired').entries()) {
      if (n > 0) add('effectWithoutPayment', 'expired a second time', id);
      if (paid.length > 0 && effect.id > paid[0].id) {
        add('effectWithoutPayment', 'expired after paid', id);
      }
    }
    // An effect of a refund says its amount and not its id, so equal amounts are counted.
    const left = refunds.filter((r) => came && r.status === 'succeeded').map((r) => r.amount);
    for (const effect of ofKind('refunded')) {
      const at = left.indexOf(effect.amountMinor);
      if (at < 0) add('effectWithoutPayment', `refunded ${effect.amountMinor}, no such refund`, id);
      else left.splice(at, 1);
    }
    for (const amount of left) add('wrongState', `a refund of ${amount} without its effect`, id);

    // ---- the state ----

    const expected = stateOfBooks({ payment, session, intent, came, money, refunds });
    const waits = expected === 'started' || expected === 'waiting';
    if (payment.state !== expected) {
      add('wrongState', `${payment.state}, by the books ${expected}`, id);
    } else if (waits && !tries.has(id) && payment.alarm === null) {
      add('wrongState', `${expected}, without a next look or an alarm`, id);
    }
    if (payment.dispute !== disputeOfBooks(disputes)) {
      add('wrongState', `the dispute is ${payment.dispute}, by the books another`, id);
    }
    const sum = came ? intent.amount_received : 0;
    const inCurrency = came ? intent.currency.toUpperCase() : null;
    if (payment.receivedMinor !== sum || payment.receivedCurrency !== inCurrency) {
      const { receivedMinor, receivedCurrency } = payment;
      const what = `${receivedMinor} ${receivedCurrency} came in, by the books ${sum} ${inCurrency}`;
      add('wrongState', what, id);
    }
    if (payment.state === 'expired' && ofKind('expired').length === 0) {
      add('wrongState', 'expired without its effect', id);
    }

    // ---- its refunds ----

    const stored = [...(refundRows.get(id) ?? [])].sort(byId);
    const commands = by(
      stored.filter((r) => r.commandId !== null),
      (r) => r.commandId,
    );
    for (const same of commands.values()) {
      if (same.length > 1) add('wrongState', `${same.length} refunds of one command`, id);
    }
    const atBooks = new Map(refunds.map((r) => [r.id, r]));
    const known = new Set(stored.map((r) => r.providerRefundId));
    for (const row of stored) {
      if (row.state === 'requested') {
        if (!tries.has(row.id) && payment.alarm === null) {
          add('wrongState', 'a refund without a next try or an alarm', id);
        }
        continue;
      }
      const real = atBooks.get(row.providerRefundId);
      // Refused when it was sent: no money left, and it has no id there.
      if (row.providerRefundId === null && row.state === 'failed') continue;
      const state = real && (isLive(real) ? real.status : 'failed');
      if (state !== row.state) {
        add('wrongState', `a refund is ${row.state}, by the books ${state ?? 'not there'}`, id);
      }
    }
    if (came) {
      for (const real of refunds) {
        const asked = stored.some(
          (r) => r.state === 'requested' && r.id === real.metadata.erp_refund,
        );
        if (!known.has(real.id) && !asked) add('wrongState', 'a refund that no row knows', id);
      }
      const back = sumOf(
        refunds.filter((r) => r.status === 'succeeded'),
        (r) => r.amount,
      );
      if (payment.refundedMinor !== Math.min(back, sum)) {
        add('wrongState', `refunded ${payment.refundedMinor}, by the books ${back}`, id);
      }
    }

    // ---- never more than was paid ----

    const all = own.flatMap((s) => refundsOfIntent.get(s.payment_intent) ?? []).filter(isLive);
    const ours = all.filter((r) => !madeByHand.has(r.id));
    for (const [ref, same] of by(ours, (r) => r.metadata.erp_refund)) {
      if (same.length > 1) add('wrongState', `${same.length} refunds at the stand-in for one`, id);
      if (!stored.some((r) => r.id === ref))
        add('wrongState', 'a refund of ours without a row', id);
    }
    // In the order in which they were reserved; one without a row comes last.
    const place = new Map(stored.map((r, n) => [r.id, n]));
    const placeOf = (r) => place.get(r.metadata.erp_refund) ?? stored.length;
    let taken = 0;
    let byHand = 0;
    let beyond = false;
    for (const refund of [...ours].sort((a, b) => placeOf(a) - placeOf(b))) {
      taken += refund.amount;
      const row = stored.find((r) => r.id === refund.metadata.erp_refund);
      if (row !== undefined && callsOf(row).length === 0) {
        add('wrongState', 'a refund reserved while no call for it was under way', id);
      }
      byHand = Math.max(byHand, handBefore(row, intent?.id));
      if (taken + byHand > (money ? amountMinor : 0)) {
        beyond = true;
        add('refundedBeyond', `${taken} of ours and ${byHand} by hand of ${amountMinor}`, id);
      }
    }
    if (!beyond && ours.length > 0 && sumOf(all, (r) => r.amount) > amountMinor) {
      shown.handAfterTheLook += 1;
    }
  }

  /** The calls of a refund that were under way when it was reserved. */
  function callsOf({ commandId, reservedAt }) {
    return calls.filter(
      (c) => c.commandId === commandId && c.from <= reservedAt && c.until >= reservedAt,
    );
  }

  /**
   * What had been given back by hand when the look before the reservation was answered. The call
   * that reserved is the one that was under way then: an earlier one of the same command was
   * refused, and what it saw excuses nothing. Its look is the first answer the called process got
   * between the start of the call and the reservation. Another request of the same process may have
   * asked at the same moment; then this is the earlier one, which counts less by hand. A call
   * without a look has no excuse: what was there when it came in counts.
   */
  function handBefore(row, intentId) {
    if (row === undefined) return 0;
    const { reservedAt } = row;
    const amounts = callsOf(row).map((c) => {
      const looks = asked.filter(
        (a) =>
          a.op === 'refunds.list' &&
          a.pid === c.pid &&
          a.intent === intentId &&
          a.at >= c.from &&
          a.doneAt !== null &&
          a.doneAt <= reservedAt,
      );
      if (looks.length === 0) {
        const before = hands.filter((h) => h.intent === intentId && h.at < c.from);
        return sumOf(before, (h) => h.amountMinor);
      }
      return looks.reduce((first, a) => (a.doneAt < first.doneAt ? a : first)).handMinor;
    });
    return amounts.length === 0 ? 0 : Math.min(...amounts);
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
  return { value, found, shown };
}

/** Why a run is too small to record, or [] . `done`: `{ histories, kills, lost, foreign, races }`. */
export function shortfalls(done, least = LEAST) {
  const kills = KILLS.map((kind) => [`kills at ${kind}`, done.kills[kind] ?? 0]);
  return [
    ['histories', done.histories, least.histories],
    ['landed kills', sumOf(kills, ([, n]) => n), least.kills],
    ...kills.map(([what, n]) => [what, n, least.killsOfAKind]),
    ['lost events', done.lost, least.lost],
    ['foreign events', done.foreign, least.foreign],
    ['races for refunds', done.races, least.races],
  ]
    .filter(([, n, wanted]) => !(n >= wanted))
    .map(([what, n, wanted]) => `${n ?? 0} ${what}, fewer than ${wanted}`);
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
    `${done.races} races for refunds; not judged: ${done.givenUp} events our hook did not take in ` +
    `six deliveries, ${shown.handAfterTheLook} payments given back ` +
    `beyond the amount by hand after our look, ${shown.lookupsForForeignEvents} lookups an event of ` +
    'another account caused on its own account'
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
  for (const role of ['client', 'admin', 'migrator']) {
    env[`${role.toUpperCase()}_PLATFORM_DATABASE_URL`] = url(role);
    env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] = url(role);
  }
  env.DISPATCH_TENANT_DATABASE_URL = url('dispatch');
  env.FAKE_INBOX_DIR = join(folder, 'inbox');
  env.FAKE_EGRESS_DIR = join(folder, 'egress');
  env.TSX_TSCONFIG_PATH = join(repoRoot, 'tools/dev/tsconfig.json');
  // The stand-in is reached only without a key, and no real one is ever used here.
  for (const name of Object.keys(env)) {
    if (/^(STRIPE|RESEND)_/.test(name)) delete env[name];
  }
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

/** A child of tools/kpi/payments-worker.ts. */
class Child {
  constructor(mode, config, env, { onMessage = () => {}, onEnd = () => {} } = {}) {
    this.mode = mode;
    this.reason = null;
    this.busy = 0;
    this.ended = false;
    this.lines = [];
    this.waiting = new Map();
    this.calls = 0;
    this.proc = spawn(
      process.execPath,
      ['--import', 'tsx', WORKER_FILE, mode, JSON.stringify(config)],
      { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] },
    );
    processes.add(this.proc);
    this.pid = this.proc.pid;
    this.ready = new Promise((resolve, reject) => {
      this.proc.on('message', (message) => {
        if (message.ready) resolve(Object.assign(this, message.ready));
        else if (message.id !== undefined) this.#answer(message);
        else if (message.busy !== undefined) this.busy = message.busy;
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
    this.live = { app: [], worker: [] };
    this.spare = { app: null, worker: null };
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
    const child = await (this.spare[mode] ?? this.#start(mode));
    this.spare[mode] = this.#start(mode);
    this.spare[mode].catch(broken);
    await child.ready;
    if (mode === 'worker') await child.call('go');
    this.live[mode].push(child);
  }

  async fill() {
    for (const [mode, count] of [
      ['app', APPS],
      ['worker', WORKERS],
    ]) {
      while (this.live[mode].length < count) await this.#replace(mode);
    }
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

  /** `count` apps, different ones as far as there are; waits while none is alive. */
  async apps(count) {
    const alive = () => this.live.app.filter((c) => c.reason === null);
    await until('an app', () => alive().length > 0, 120_000, 20);
    const list = alive().sort(() => Math.random() - 0.5);
    return Array.from({ length: count }, (_, i) => list[i % list.length]);
  }

  async stop() {
    this.stopping = true;
    for (const mode of ['app', 'worker']) await this.spare[mode]?.catch(() => {});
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

/** What can happen, so that a run shows what it never met. */
const HAPPENINGS = [
  'never opened',
  'opened once',
  'opened again',
  'opened at once',
  'paid',
  'paid later',
  'failed',
  'left alone',
  'paid with another amount',
  'paid in another currency',
  'dispute opened',
  'dispute won',
  'dispute lost',
  'refund',
  'refunds at once',
  'refund beyond the amount',
  'refund command twice at once',
  'refund command after forgetKeys',
  'refund by hand',
  'refund by hand at once with ours',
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
    if (h.session !== null && plan.outcome !== 'alone') {
      await this.pay(h);
      if (plan.outcome !== 'failed') {
        for (const step of plan.steps) {
          if (plan.slowly) await h.chain;
          await this[step](h);
        }
      }
      if (plan.repeat && plan.outcome !== 'failed') await this.repeat(h);
    } else this.see('left alone');
  }

  async pay(h) {
    const { plan } = h;
    const { outcome, amountMinor, currency } = plan;
    const how = { async: plan.async };
    if (outcome === 'other') {
      if (plan.otherCurrency) how.currency = currency === 'EUR' ? 'usd' : 'eur';
      else how.amount = amountMinor + (h.index % 2 === 0 ? 100 : -100);
      this.see(plan.otherCurrency ? 'paid in another currency' : 'paid with another amount');
    }
    const session = await this.standin.call('paySession', h.session, how);
    h.intent = session.payment_intent;
    this.byIntent.set(h.intent, h);
    if (plan.async) {
      await sleep(Math.random() * 200);
      await this.standin.call('settleAsync', h.session, outcome === 'failed' ? 'failed' : 'paid');
    }
    if (outcome === 'failed') this.see('failed');
    if (outcome === 'paid') this.see(plan.async ? 'paid later' : 'paid');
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
      if (amountMinor > plan.amountMinor) this.see('refund beyond the amount');
      return { paymentId, amountMinor, commandId: crypto.randomUUID() };
    });
    h.commands = [...wanted];
    if (plan.twin) {
      wanted.splice(1, 0, wanted[0]);
      this.see('refund command twice at once');
    }
    await this.cookie(h);
    await this.keys.shared(async () => {
      if (plan.kill?.startsWith('refund.')) {
        const phase = plan.kill.split('.')[1];
        const arm = { kind: plan.kill, op: 'refunds.create', phase, history: h.index };
        await this.standin.call('arm', { ...arm, paymentId });
      }
      const together = plan.refundsAtOnce ? wanted : plan.twin ? wanted.slice(0, 2) : [];
      const alone = wanted.slice(together.length);
      const beside = plan.hand?.beside ? [this.hand(h, Math.random() * 60)] : [];
      if (beside.length > 0) this.see('refund by hand at once with ours');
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
      }
      for (const input of alone) {
        const [child] = await this.fleet.apps(1);
        this.calls.push(await this.callRefund(h, child, input));
      }
      await Promise.all(beside);
    });
  }

  async repeat(h) {
    if (h.commands === undefined) return;
    await this.keys.forget();
    await this.keys.shared(async () => {
      const [child] = await this.fleet.apps(1);
      const command = h.commands[h.index % h.commands.length];
      this.calls.push(await this.callRefund(h, child, command));
    });
    this.see('refund command after forgetKeys');
  }

  async hand(h, afterMs = 0) {
    await sleep(afterMs);
    try {
      await this.standin.call('hand', h.intent, h.plan.hand.amountMinor);
      this.see('refund by hand');
    } catch (error) {
      // As Stripe: nothing can be given back while a bank decides about it.
      if (!/charged back/.test(error.message)) throw error;
    }
  }

  async dispute(h) {
    const dispute = await this.standin.call('openDispute', h.intent);
    this.see('dispute opened');
    const { dispute: end } = h.plan;
    if (end === 'open') return;
    await sleep(Math.random() * 200);
    await this.standin.call('closeDispute', dispute.id, end);
    this.see(`dispute ${end}`);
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
    if (event.type.startsWith('account.')) return;
    const h =
      this.byPayment.get(object.client_reference_id) ?? this.byIntent.get(object.payment_intent);
    if (h === undefined) return broken(new Error(`${event.type} of no history`));
    if (event.account !== h.tenant.accountId) {
      // Of a decoy: a true event of another account that names our payment.
      h.chain = h.chain.then(() => this.sendForeign(event)).catch(broken);
      return;
    }
    const fate = h.plan.fates[h.arrived] ?? { way: 'now', copies: 1, foreign: null };
    h.arrived += 1;
    h.last = event;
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
    const body = JSON.stringify(event);
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'stripe-signature': signature(body, DEFAULT_CONNECT_SECRET),
    };
    const answer = await this.ask(h, child, { path: '/api/hooks/payments', headers, body }, kills);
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
    const pool = async (list, atOnce, work) => {
      const queue = [...list];
      const lane = async () => {
        for (let h = queue.shift(); h !== undefined; h = queue.shift()) await work(h);
      };
      await Promise.all(Array.from({ length: atOnce }, lane));
    };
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
    await this.settled();
  }

  /** What was held back comes now, or never. */
  async release() {
    this.ending = true;
    for (const h of this.all) {
      if (h.aside !== null) this.held.push({ h, event: h.aside, drop: false });
      h.aside = null;
    }
    const lanes = Array.from({ length: 8 }, async () => {
      for (let one = this.held.shift(); one !== undefined; one = this.held.shift()) {
        const { h, event, drop } = one;
        if (drop) this.lose();
        else {
          await this.deliver(h, event);
          this.see('event late');
        }
      }
    });
    await Promise.all(lanes);
    await this.settled();
  }
}

// ---------------------------------------------------------------------------------------------
// The end of a run.

/** Runs of payments' jobs that are due, wait for a repeat or are under way, and pointers to them. */
const underWay = async () => {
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

/** Waits until no job of payments is due any more. A run that was killed comes back in 30 s. */
async function idle(what) {
  let quiet = 0;
  await until(
    `${what}: the end of the jobs`,
    async () => {
      quiet = (await underWay()) === 0 ? quiet + 1 : 0;
      return quiet >= 4;
    },
    900_000,
    1_000,
  );
}

/** The clock moves by `ms`: every time a payment, a refund or a queued job holds is that much older. */
const moveClock = (ms) =>
  sql.begin(async (tx) => {
    const by = tx`make_interval(secs => ${ms / 1000}::float8)`;
    await tx`update tenant.payments
                set created_at = created_at - ${by}, pay_until = pay_until - ${by},
                    look_at = look_at - ${by}, looked_at = looked_at - ${by},
                    merged_look_at = merged_look_at - ${by}`;
    await tx`update tenant.payment_refunds set updated_at = updated_at - ${by}`;
    for (const table of ['tenant.outbox', 'tenant.outbox_v2']) {
      await tx`update ${tx(table)} set available_at = available_at - ${by}
                where topic like 'job.payments.%' and processed_at is null`;
    }
    await tx`update jobs.due set run_at = run_at - ${by} where topic like 'job.payments.%'`;
  });

/** Midnight passes, and the daily job of every tenant runs until none asks for another run. */
async function daily(tenantCount) {
  await sql`update tenant.payments set looked_at = looked_at - interval '1 day'`;
  const [{ since }] = await sql`select clock_timestamp() as since`;
  for (let round = 0; ; round += 1) {
    const [{ n }] = await sql`
      select count(distinct data->>'tenantId')::int as n from pgboss.job
       where data->>'job' = 'payments.daily' and state = 'completed' and created_on >= ${since}`;
    if (n >= tenantCount) return;
    // A worker that was killed after it had claimed the schedule leaves some tenants out.
    if (round === 5) throw new Error(`the daily job ran for ${n} of ${tenantCount} tenants`);
    await sql`update jobs.schedules set next_run_at = now() where name = 'payments.daily'`;
    await until(
      'the schedule',
      async () =>
        (
          await sql`select 1 from jobs.schedules
                    where name = 'payments.daily' and next_run_at > now()`
        ).length > 0,
      120_000,
      200,
    );
    await idle('the daily job');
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
      const worker = fleet.live.worker.find((w) => w.busy > 0 && !armed.has(w));
      await sleep(worker ? Math.random() * 30 : 2);
      if (worker?.busy > 0 && worker.kill({ kind: 'random', history: null })) n += 1;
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
 * The order matters. A lost event about a refund or a dispute is found only by the daily job, and
 * only for three days: without step 2 before the clock moves far, the reading would blame the
 * product for a measurement that waited too long.
 */
async function finish({ histories, standin, fleet, tenants }) {
  const rounds = Math.ceil(histories.all.length / 500);
  log(`${histories.held.length} events were held back; they come or are dropped`);
  await histories.release();

  log('the daily job, while all payments are young');
  await harassed(fleet, rounds, () => daily(tenants.length));

  log('the clock moves past the looks');
  await harassed(fleet, rounds, async () => {
    await moveClock(3 * HOUR);
    await idle('the looks');
  });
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
    await idle('the looks');
  }
  await histories.settled();

  log('the daily job once more');
  await daily(tenants.length);
  await histories.settled();
  await idle('the last jobs');
}

/** What the database holds, for `readingOf`. */
async function rowsOf() {
  const [payments, refunds, events, effects, audits, tries] = await Promise.all([
    sql`select id, tenant_id as "tenantId", account_id as "accountId", state,
               amount_minor::float8 as "amountMinor", currency, session_id as "sessionId",
               intent_id as "intentId", refunded_minor::float8 as "refundedMinor",
               received_minor::float8 as "receivedMinor", dispute, alarm_code as alarm,
               received_currency as "receivedCurrency"
          from tenant.payments order by id`,
    sql`select id, tenant_id as "tenantId", payment_id as "paymentId", source,
               command_id as "commandId", amount_minor::float8 as "amountMinor", state,
               provider_refund_id as "providerRefundId"
          from tenant.payment_refunds order by id`,
    sql`select event_id as "eventId", payment_id as "paymentId" from tenant.payment_events`,
    sql`select o.id, o.tenant_id as "tenantId", o.payload->>'paymentId' as "paymentId",
               o.payload->>'kind' as kind, (o.payload->>'amountMinor')::float8 as "amountMinor"
          from ${sql.unsafe(OUTBOX_ALL)} o where o.topic = ${PURPOSE}`,
    sql`select a.detail->>'eventId' as "eventId", a.object_id as "paymentId"
          from ${sql.unsafe(AUDIT_ALL)} a
         where a.action = 'payments.event' and a.detail->>'eventId' is not null`,
    // A job that will really run: its event is open, and a pointer or a queued run leads to it.
    sql`select coalesce(o.payload->>'refundId', o.payload->>'paymentId') as id
          from ${sql.unsafe(OUTBOX_ALL)} o
         where o.topic in ('job.payments.look', 'job.payments.refund.send')
           and o.processed_at is null
           and (exists (select from jobs.due d where d.outbox_id = o.id)
                or exists (select from pgboss.job j
                            where j.data->>'ref' = o.id::text
                              and j.state in ('created', 'retry', 'active')))`,
  ]);
  // `newId` begins with the time in milliseconds, and it is made under the lock of the payment.
  for (const r of refunds) r.reservedAt = Number.parseInt(r.id.replace('-', '').slice(0, 12), 16);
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
  });
}

async function measure({ seed, histories: count }) {
  const env = childEnv();
  log(`building ${DATABASE}`);
  await buildDatabase(env);

  let fleet;
  let histories;
  const standin = new Child('standin', {}, env, {
    onMessage: ({ event, killed }) => {
      if (event !== undefined) histories?.arrives(event);
      if (killed !== undefined) fleet.killed(killed);
    },
    onEnd: (_child, _signal, error) => broken(error),
  });
  await standin.ready;
  const url = `http://127.0.0.1:${standin.port}`;
  const setup = new Child('tenants', { count: TENANTS }, { ...env, STRIPE_MOCK_URL: url });
  const { tenants } = await setup.ready;
  setup.proc.kill('SIGTERM');
  for (const tenant of tenants.slice(0, SWITCHED_OFF)) tenant.off = true;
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
  const { books, asked, hands } = await standin.call('report');
  const missing = histories.all.filter((h) => !rows.payments.some((p) => p.id === h.paymentId));
  if (missing.length > 0 || rows.payments.length !== count) {
    throw new Error(`${rows.payments.length} payments for ${count} histories`);
  }
  await fleet.stop();
  const accounts = Object.fromEntries(tenants.map((t) => [t.tenantId, t.accountId]));
  const { calls, foreign, seen, lost, givenUp, races } = histories;
  const reading = readingOf({ accounts, books, asked, hands, calls, foreign, rows });
  const kills = Object.fromEntries(
    KILLS.map((kind) => [kind, fleet.kills.filter((k) => k.kind === kind).length]),
  );
  const index = new Map(histories.all.map((h) => [h.paymentId, h.index]));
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
  const never = [
    ...Object.entries(seen).filter(([, n]) => n === 0),
    ...Object.entries(done.kills).filter(([, n]) => n === 0),
  ].map(([name]) => name);
  console.log(`never met: ${never.length === 0 ? 'nothing' : never.join(', ')}`);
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
