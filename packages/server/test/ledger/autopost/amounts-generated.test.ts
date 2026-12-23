// @vitest-environment node
// Generated documents for the closing rule (design part 18, D18): one invoice with payments,
// credit notes, refunds and voids, posted in every kind of order, as the sources would do it.
import { isDeepStrictEqual } from 'node:util';
import { entryTotals } from '@erp/ledger';
import { currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import { int, pick, random } from '../../../../ledger/test/helpers/random.ts';
import {
  accountsFrom,
  type DocumentSource,
  paymentAmounts,
  receivableEffect,
  settlement,
} from '../../../src/ledger/sources/amounts.ts';

const SEED = 180_503;
const DOCUMENTS = 3000;
const CURRENCIES = ['SEK', 'EUR', 'USD', 'JPY'] as const;
const BASES = ['SEK', 'USD'] as const;
const ORDERS = ['in turn', 'reversed', 'shuffled', 'invoice last', 'void before payment'] as const;
// Base units per unit of the currency, in ten-thousandths.
const RATES: Record<string, number> = {
  'EUR/SEK': 114_000,
  'USD/SEK': 105_000,
  'JPY/SEK': 700,
  'SEK/USD': 950,
  'EUR/USD': 11_000,
  'JPY/USD': 67,
};
const MAP = accountsFrom({ receivables: 'a1510', fx_gain: 'a3960', fx_loss: 'a7960' }, []);

type Currency = (typeof CURRENCIES)[number];
type Base = (typeof BASES)[number];

interface Source {
  source: 'invoice' | 'credit_note' | 'payment' | 'payment_void';
  sourceId: string;
  /** Minor units of the document's currency; a refund is negative; a void has 0. */
  amount: number;
  rate: number;
  voided: boolean;
  state: DocumentSource['state'];
  issue: string;
  receivableBase: number;
  /** Its job never succeeds. */
  broken: boolean;
}

interface Document {
  id: number;
  currency: Currency;
  base: Base;
  rate: number;
  total: number;
  order: (typeof ORDERS)[number];
  /** The events after the invoice; a void names its payment. */
  events: Source[];
}

const rateText = (tenThousandths: number) =>
  `${Math.floor(tenThousandths / 10_000)}.${String(tenThousandths % 10_000).padStart(4, '0')}`;

/** The conversion by the test's own arithmetic: rounded half away from zero. */
function converted(amount: number, currency: Currency, base: Base, rate: number): number {
  const n = BigInt(Math.abs(amount)) * BigInt(rate) * 10n ** BigInt(currencyDigits(base));
  const d = 10_000n * 10n ** BigInt(currencyDigits(currency));
  const result = Number((2n * n + d) / (2n * d));
  return amount < 0 ? -result : result;
}

function source(
  kind: Source['source'],
  sourceId: string,
  amount: number,
  rate: number,
  broken = false,
): Source {
  return {
    source: kind,
    sourceId,
    amount,
    rate,
    voided: false,
    state: 'missing',
    issue: '',
    receivableBase: 0,
    broken,
  };
}

function generate(next: () => number, id: number): Document {
  const currency = pick(next, CURRENCIES);
  const base = pick(next, BASES);
  const rate = currency === base ? 10_000 : (RATES[`${currency}/${base}`] as number);
  const otherRate = () =>
    currency === base || next() < 0.2 ? rate : Math.max(1, Math.round(rate * (0.8 + 0.4 * next())));
  const tiny = next() < 0.15;
  const total = tiny ? int(next, 1, 8) : int(next, 100, 5_000_000);
  const sameRateCredits = next() < 0.5;
  const creditRate = () => (sameRateCredits ? rate : otherRate());
  const some = (max: number) => int(next, 1, tiny ? Math.min(max, 3) : max);
  const broken = () => next() < 0.02;

  const events: Source[] = [];
  let open = total;
  let count = 0;
  const live = () => events.filter((e) => e.source === 'payment' && !e.voided);
  const add = (kind: 'payment' | 'credit_note', amount: number) => {
    const at = kind === 'payment' ? otherRate() : creditRate();
    events.push(source(kind, `s${count++}`, amount, at, broken()));
    open -= amount;
  };
  const voidOne = (payment: Source) => {
    payment.voided = true;
    events.push(source('payment_void', payment.sourceId, 0, payment.rate, broken()));
    open += payment.amount;
  };
  const payments = () => events.filter((e) => e.source === 'payment').length;

  if (next() < 0.12) {
    // Paid, credited at another rate, the payment voided; every third payment is never posted.
    add('payment', total);
    (events[0] as Source).broken = next() < 1 / 3;
    add('credit_note', total);
    voidOne(live()[0] as Source);
  } else {
    for (let step = int(next, 0, 6); step > 0; step--) {
      const what = next();
      const paid = total - open;
      if (what < 0.5 && open > 0 && payments() < 5) add('payment', some(open));
      else if (what < 0.65 && open > 0) add('credit_note', some(open));
      else if (what < 0.75 && paid > 0 && payments() < 5) add('payment', -some(paid));
      else if (what < 0.9 && live().length > 0) voidOne(pick(next, live()));
      else if (payments() < 5) add('payment', some(total));
    }
    if (next() < 0.85 && open !== 0) add('payment', open);
  }
  return { id, currency, base, rate, total, order: pick(next, ORDERS), events };
}

/** The sources whose jobs run, in the order of `doc.order`. */
function queue(next: () => number, invoice: Source, events: Source[], order: Document['order']) {
  const all = [invoice, ...events];
  if (order === 'reversed') return all.reverse();
  if (order === 'invoice last') return [...events, invoice];
  if (order === 'shuffled' || order === 'void before payment') {
    for (let i = all.length - 1; i > 0; i--) {
      const j = int(next, 0, i);
      [all[i], all[j]] = [all[j] as Source, all[i] as Source];
    }
  }
  if (order === 'void before payment') {
    for (const v of all.filter((s) => s.source === 'payment_void')) {
      all.splice(all.indexOf(v), 1);
      all.splice(
        all.findIndex((s) => s.source === 'payment' && s.sourceId === v.sourceId),
        0,
        v,
      );
    }
  }
  return all;
}

const asSource = (s: Source): DocumentSource => ({
  source: s.source,
  sourceId: s.sourceId,
  voided: s.voided,
  state: s.state,
  issue: s.issue,
  receivableBase: s.receivableBase,
});

interface Tally {
  settled: number;
  closed: number;
  zeroLast: number;
  voidSettled: Set<string>;
}

/** Posts one document, checking every posting; returns the first thing that is wrong. */
function run(doc: Document, next: () => number, tally: Tally): string | null {
  const invoice = source('invoice', 'inv', doc.total, doc.rate, next() < 0.01);
  const events = doc.events.map((e) => ({ ...e }));
  // What is recorded so far: in turn, event by event; otherwise everything before any job runs.
  const recorded: Source[] = [invoice];
  const inTurn = doc.order === 'in turn';
  for (const e of events) if (e.source === 'payment') e.voided = false;
  const voidJobsRun = new Set<string>();
  const record = (e: Source) => {
    recorded.push(e);
    if (e.source !== 'payment_void') return;
    for (const p of recorded) {
      if (p.sourceId === e.sourceId && p.source === 'payment') p.voided = true;
    }
    e.voided = true;
  };
  if (!inTurn) for (const e of events) record(e);
  const jobs = inTurn ? [invoice, ...events] : queue(next, invoice, events, doc.order);

  const openNow = () =>
    recorded.reduce((open, s) => {
      if (s.source === 'invoice') return open + s.amount;
      if (s.source === 'payment_void' || (s.source === 'payment' && s.voided)) return open;
      return open - s.amount;
    }, 0);
  const find = (kind: string, sourceId: string) =>
    recorded.find((s) => s.source === kind && s.sourceId === sourceId);
  const everyAccounted = () =>
    recorded.every((s) => {
      const done = s.state === 'posted' || (s.state === 'skipped' && s.issue === 'zero_total');
      const paired = s.source === 'payment_void' || (s.source === 'payment' && s.voided);
      if (!paired) return done;
      const payment = find('payment', s.sourceId);
      return payment?.state !== 'posted' || find('payment_void', s.sourceId)?.state === 'posted';
    });
  const rows = () => recorded.reduce((sum, s) => sum + s.receivableBase, 0);

  /** A source's effect on the receivable before any closing line. */
  const effectOf = (s: Source): number | null => {
    if (s.source === 'payment_void') {
      const payment = find('payment', s.sourceId) as Source;
      return payment.state === 'posted' ? -payment.receivableBase : 0;
    }
    if (s.source !== 'payment') {
      const totalBase = converted(s.amount, doc.currency, doc.base, s.rate);
      return receivableEffect({ kind: s.source, totalBase });
    }
    const amounts = paymentAmounts({
      amount: s.amount,
      currency: doc.currency,
      base: doc.base,
      dayRate: rateText(s.rate),
      invoiceRate: rateText(doc.rate),
    });
    if (!amounts.ok) return null;
    return receivableEffect({ kind: 'payment', ...amounts });
  };
  /** Both sides of a payment round to nothing, or the document's total does. */
  const isZero = (s: Source) =>
    s.source !== 'payment_void' &&
    converted(s.amount, doc.currency, doc.base, doc.rate) === 0 &&
    (s.source !== 'payment' || converted(s.amount, doc.currency, doc.base, s.rate) === 0);

  for (const job of jobs) {
    if (inTurn && job !== invoice) record(job);
    if (job.broken) {
      job.state = 'failed';
      job.issue = 'no_rate';
      continue;
    }
    // A payment whose void already ran is never posted.
    if (job.source === 'payment' && voidJobsRun.has(job.sourceId)) {
      job.state = 'skipped';
      job.issue = 'nothing_posted';
      continue;
    }
    const effect = effectOf(job);
    if (effect === null) return `${job.sourceId}: no rate`;
    const input = Object.freeze({
      openAmount: openNow(),
      own: Object.freeze({ ...asSource(job), receivableBase: effect }),
      others: Object.freeze(
        recorded.filter((s) => s !== job).map((s) => Object.freeze(asSource(s))),
      ),
      customerId: 'c1',
    });
    const before = rows() - job.receivableBase + effect;
    const answer = settlement(input, MAP);
    if (!answer.ok) return `${job.sourceId}: ${answer.issue.code}`;
    if (!isDeepStrictEqual(settlement(input, MAP), answer)) return `${job.sourceId}: repeat`;
    if (entryTotals(answer.lines).difference !== 0) return `${job.sourceId}: unbalanced`;
    const booked = answer.lines
      .filter((l) => l.accountId === 'a1510')
      .reduce((sum, l) => sum + l.debit - l.credit, effect);
    if (booked !== answer.receivableBase) return `${job.sourceId}: lines give ${booked}`;

    const reverses =
      job.source === 'payment_void' && find('payment', job.sourceId)?.state === 'posted';
    if (answer.lines.length > 0 || reverses) job.state = 'posted';
    else if (job.source === 'payment_void') {
      job.state = 'skipped';
      job.issue = 'nothing_posted';
    } else if (isZero(job)) {
      job.state = 'skipped';
      job.issue = 'zero_total';
    } else job.state = 'posted';
    if (job.source === 'payment_void') voidJobsRun.add(job.sourceId);
    job.receivableBase = answer.receivableBase;

    const condition = openNow() === 0 && everyAccounted();
    if (!condition) {
      if (answer.lines.length > 0) return `${job.sourceId}: closed too early`;
      continue;
    }
    tally.settled += 1;
    if (rows() !== 0) return `${job.sourceId}: ${rows()} left after settling`;
    if (answer.lines.length > 0 !== (before !== 0)) return `${job.sourceId}: lines for ${before}`;
    if (answer.lines.length > 0) {
      tally.closed += 1;
      if (isZero(job)) tally.zeroLast += 1;
      if (job.source === 'payment_void') {
        const posted = find('payment', job.sourceId)?.state === 'posted';
        tally.voidSettled.add(posted ? 'posted' : 'never posted');
      }
    }

    // What the closing lines in force put on the receivable: the credit notes' exchange difference
    // with the other sign, and at most 1 of rounding per source.
    const live = recorded.filter(
      (s) => s.source !== 'payment_void' && !(s.source === 'payment' && s.voided),
    );
    const closing = live.reduce((sum, s) => sum - (effectOf(s) as number), rows());
    const exchange = live
      .filter((s) => s.source === 'credit_note')
      .reduce(
        (sum, s) =>
          sum +
          converted(s.amount, doc.currency, doc.base, doc.rate) -
          converted(s.amount, doc.currency, doc.base, s.rate),
        0,
      );
    if (Math.abs(closing + exchange) > live.length) {
      return `${job.sourceId}: closed ${closing} with exchange ${exchange}`;
    }
  }
  // Whatever ran last, nothing is left; only a void whose job failed settles later, at its retry.
  const voidFailed = recorded.some((s) => s.source === 'payment_void' && s.state === 'failed');
  if (openNow() === 0 && everyAccounted() && !voidFailed && rows() !== 0) {
    return `${rows()} left at the end`;
  }
  return null;
}

describe(`settlement over ${DOCUMENTS} generated documents (seed ${SEED})`, () => {
  it('closes each document exactly when everything is accounted for', { timeout: 60_000 }, () => {
    const next = random(SEED);
    const tally: Tally = {
      settled: 0,
      closed: 0,
      zeroLast: 0,
      voidSettled: new Set(),
    };
    const failures: string[] = [];
    const seen = new Set<string>();
    for (let id = 0; id < DOCUMENTS; id++) {
      const doc = generate(next, id);
      seen.add(`${doc.currency}/${doc.base}`).add(doc.order);
      const wrong = run(doc, next, tally);
      if (wrong !== null && failures.length < 20) {
        failures.push(`seed ${SEED}, document ${id} (${doc.order}): ${wrong}`);
      }
    }
    expect(failures).toEqual([]);
    expect(seen.size).toBe(CURRENCIES.length * BASES.length + ORDERS.length);
    expect(tally.settled).toBeGreaterThan(1000);
    expect(tally.closed).toBeGreaterThan(300);
    expect(tally.zeroLast).toBeGreaterThan(0);
    expect([...tally.voidSettled].sort()).toEqual(['never posted', 'posted']);
  });
});
