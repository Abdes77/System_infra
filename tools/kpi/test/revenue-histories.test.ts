// The generator of histories (tools/kpi/revenue-histories.ts) before it judges anything: its arithmetic
// answers the 40 stories worked out on paper, its histories hold every kind of thing they should, nothing of
// one touches another, and every planted fault shows. No database and no code of the product.
import { beforeAll, describe, expect, it } from 'vitest';
import { seeded } from '../../../packages/ads-signals/test/random.ts';
import { MONEY_STORIES } from '../../../packages/server/test/billing/revenue-stories/invoices.ts';
import type { MoneyStory } from '../../../packages/server/test/billing/revenue-stories/shapes.ts';
import { WINDOW_STORIES } from '../../../packages/server/test/billing/revenue-stories/windows.ts';
import {
  disputeOf,
  type Expected,
  expectedOf,
  expectedWith,
  FAULTS,
  type History,
  historyOf,
  invoicePaymentOf,
  OPEN_QUESTION,
  type Paid,
  RATES,
  refundOf,
  shares,
  WINDOW,
  worthOf,
} from '../revenue-histories.ts';

const SEEDS = 1000;
const LEAST = 50;
const DAY = 86_400_000;
const add = (numbers: readonly number[]) => numbers.reduce((sum, n) => sum + n, 0);
const ms = (time: string) => Date.parse(time);
const nameOf = (named: unknown) => (typeof named === 'string' ? named : '');

// ---------- the stories as histories ----------

/** One company that holds the invoice of the story and what came back; `turned` puts everything in reverse. */
function asHistory(story: MoneyStory, turned = false): History {
  const { invoice, lines } = story;
  const at = new Date(invoice.created * 1000).toISOString();
  const paid: Paid = {
    charge: `ch_${story.id}`,
    intent: turned ? null : `pi_${story.id}`,
    customer: 'cus_story',
    currency: invoice.currency,
  };
  const others = story.noRow ?? [];
  const named = (source: string) => story.returns.filter((r) => r.source === source);
  const refunds = [
    ...named('refund').map((r) => {
      const isFailed = named('refund_failed').some((f) => f.id === r.id);
      return { id: r.id, amount: r.amount, status: isFailed ? 'failed' : 'succeeded' };
    }),
    ...others.filter((o) => o.object === 'refund'),
  ].map((r) => refundOf(paid, { ...r, createdAt: at }));
  const disputes = [
    ...named('dispute').map((d) => {
      const isWon = named('dispute_won').some((w) => w.id === d.id);
      const status = isWon ? 'won' : 'lost';
      return { ...d, status, withdrawnAt: at, reinstatedAt: isWon ? at : null };
    }),
    ...others
      .filter((o) => o.object === 'dispute')
      .map((d) => ({ ...d, withdrawnAt: null, reinstatedAt: null })),
  ].map((d) => disputeOf(paid, { ...d, createdAt: at }));
  const invoicePayments = [
    invoicePaymentOf({
      id: `inpay_${story.id}`,
      invoice: invoice.id,
      charge: paid.charge,
      intent: paid.intent,
      amount: invoice.amount_paid,
      currency: invoice.currency,
      paidAt: at,
    }),
  ];
  return {
    seed: 0,
    companies: [
      {
        key: 'company',
        person: 'person',
        subscription: `sub_${story.id.toLowerCase()}`,
        signedUpAt: at,
        deletedAt: null,
      },
    ],
    stripe: {
      invoices: [invoice],
      lines: { [invoice.id]: lines },
      invoicePayments,
      charges: [],
      refunds: turned ? refunds.reverse() : refunds,
      disputes: turned ? disputes.reverse() : disputes,
      events: [],
    },
    deliveries: [{ company: 'company' }],
    units: [],
  };
}

const sorted = <T extends { source: string; sourceId: string; line: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) =>
    `${a.source} ${a.sourceId} ${a.line}` < `${b.source} ${b.sourceId} ${b.line}` ? -1 : 1,
  );

describe('the arithmetic answers the stories worked out on paper', () => {
  it.each(MONEY_STORIES)('$id: $title', (story) => {
    const right = sorted(story.rows.map((row) => ({ ...row, company: 'company' })));
    for (const turned of [false, true]) {
      expect(sorted(expectedOf(asHistory(story, turned)).rows)).toEqual(right);
    }
  });

  it.each(WINDOW_STORIES)('$id: $title', (story) => {
    const unit = { ...story.unit, afterHours: story.afterHours, currency: story.currency };
    expect(worthOf(story.rows, unit, story.rates)).toBe(story.value);
  });

  it('shares out the same from any start below the exact shares, and as M5 words it', () => {
    const random = seeded(5);
    for (let n = 0; n < 2000; n += 1) {
      const weights = Array.from({ length: random.between(1, 12) }, () =>
        BigInt(random.between(-400, 1600)),
      );
      const total = BigInt(random.between(0, 5000));
      const each = shares(total, weights);
      expect(each.reduce((a, b) => a + b, 0n)).toBe(total);
      expect(shares(total, weights, 60n)).toEqual(each);

      // M5 in whole numbers: no share is a unit or more from the exact one, and of the lines with a
      // remainder those taken up are the ones with the largest, the earlier first.
      const sum = weights.reduce((a, b) => a + b, 0n);
      if (sum <= 0n) continue;
      const behind = weights.map((w, i) => total * w - (each[i] ?? 0n) * sum);
      for (const b of behind) expect(b > -sum && b < sum).toBe(true);
      const up = behind.flatMap((b, i) => (b < 0n ? [{ rest: b + sum, i }] : []));
      const down = behind.flatMap((b, i) => (b >= 0n ? [{ rest: b, i }] : []));
      for (const u of up) {
        for (const d of down)
          expect(u.rest > d.rest || (u.rest === d.rest && u.i < d.i)).toBe(true);
      }
    }
  });
});

// ---------- what a history holds ----------

type Arrival = { event: string; place: number };

/** The kinds the brief names, read from the history itself and not told by the generator. */
function kindsOf(history: History): Set<string> {
  const kinds = new Set<string>();
  const { stripe, companies, units, deliveries } = history;
  const has = (kind: string, holds: boolean) => {
    if (holds) kinds.add(kind);
  };
  const isSubscribed = (id: string) => companies.some((c) => c.subscription === id);
  const customers = new Map<string, { currency: string }>();

  for (const invoice of stripe.invoices) {
    const lines = stripe.lines[invoice.id] ?? [];
    const taxes = lines.flatMap((l) => l.taxes ?? []);
    const days = lines.map((l) => (l.period.end - l.period.start) / 86_400);
    const subscription = nameOf(invoice.parent?.subscription_details?.subscription);
    if (!isSubscribed(subscription)) {
      has('an invoice without a subscription', invoice.parent === null);
      continue;
    }
    customers.set(nameOf(invoice.customer), { currency: invoice.currency });
    const off = invoice.amount_paid_off_stripe ?? 0;
    const byBalance = invoice.total - invoice.amount_paid - invoice.amount_remaining;
    has('monthly', invoice.billing_reason === 'subscription_cycle' && days.every((d) => d <= 31));
    has(
      'yearly',
      days.some((d) => d >= 365),
    );
    has(
      'seats changed in the middle',
      lines.some((l) => l.amount < 0),
    );
    has('a discount', (invoice.total_discount_amounts ?? []).length > 0);
    has(
      'tax inclusive',
      taxes.some((t) => t.tax_behavior === 'inclusive'),
    );
    has(
      'tax exclusive',
      taxes.some((t) => t.tax_behavior === 'exclusive'),
    );
    has('no tax', taxes.length === 0);
    has('the balance pays a part', invoice.total > 0 && byBalance > 0 && invoice.amount_paid > 0);
    has('a total below 0', invoice.total < 0);
    has("a trial's invoice of 0", invoice.total === 0 && lines.every((l) => l.amount === 0));
    has('paid outside Stripe', off > 0 && off === invoice.amount_paid);
    has('paid outside Stripe in part', off > 0 && off < invoice.amount_paid);
    has('more than ten lines', lines.length > 10 && invoice.lines.has_more);
    has('total_excluding_tax is null', invoice.total_excluding_tax === null && taxes.length > 0);
    has('left open', invoice.status === 'open');
    has('no paid_at', invoice.status === 'paid' && invoice.status_transitions.paid_at === null);
  }
  has('two currencies', new Set([...customers.values()].map((c) => c.currency)).size === 2);

  const arrivals: Arrival[] = deliveries.flatMap((d, place) =>
    'event' in d ? [{ event: d.event, place }] : [],
  );
  const firstPlace = (type: string, id: string): number => {
    const event = stripe.events.find(
      (e) => e.type === type && 'id' in e.data.object && e.data.object.id === id,
    );
    return arrivals.find((a) => a.event === event?.id)?.place ?? Number.NaN;
  };
  const invoiceOfCharge = new Map(
    stripe.invoicePayments.map((p) => [
      p.payment.type === 'charge' ? nameOf(p.payment.charge) : nameOf(p.payment.payment_intent),
      stripe.invoices.find((i) => i.id === p.invoice),
    ]),
  );
  for (const refund of stripe.refunds) {
    const charge = stripe.charges.find((c) => c.id === refund.charge);
    const states = stripe.events.flatMap((e) =>
      (e.type === 'refund.created' || e.type === 'refund.updated' || e.type === 'refund.failed') &&
      e.data.object.id === refund.id
        ? [e.data.object.status]
        : [],
    );
    const path = states.join(' ');
    has('a full refund', refund.status === 'succeeded' && refund.amount === charge?.amount);
    has('a part refund', refund.status === 'succeeded' && refund.amount < (charge?.amount ?? 0));
    has('a refund pending, then succeeded', path === 'pending succeeded');
    has('a refund pending, then failed', path === 'pending failed');
    has('a refund that failed after it succeeded', path === 'succeeded failed');
    has('a refund still pending', refund.status === 'pending');
    has('a refund canceled', refund.status === 'canceled');
    const invoice = invoiceOfCharge.get(nameOf(refund.payment_intent) || nameOf(refund.charge));
    has(
      'a refund arrives before its invoice',
      firstPlace('refund.created', refund.id) < firstPlace('invoice.paid', invoice?.id ?? ''),
    );
    const company = companies.find((c) => `cus_${c.subscription.slice(4)}` === refund.customer);
    if (company?.deletedAt) {
      const isBefore = ms(company.deletedAt) < refund.created * 1000;
      has(`a company deleted ${isBefore ? 'before' : 'after'} a refund`, true);
    }
  }
  for (const dispute of stripe.disputes) {
    has('a dispute lost', dispute.status === 'lost');
    has('a dispute won', dispute.status === 'won');
    has('a dispute without withdrawn funds', dispute.balance_transactions.length === 0);
    has(
      'a won dispute arrives before the lost one',
      firstPlace('charge.dispute.funds_reinstated', dispute.id) <
        firstPlace('charge.dispute.funds_withdrawn', dispute.id),
    );
  }
  const created = new Map(stripe.events.map((e) => [e.id, e.created * 1000]));
  for (const company of companies) {
    // Something of a day later, or a reading, stands between its first invoice and its being set up.
    const name = `in_${company.subscription.slice(4)}i1`;
    const paid = stripe.events.find((e) => e.type === 'invoice.paid' && e.data.object.id === name);
    const from = deliveries.findIndex((d) => 'event' in d && d.event === paid?.id);
    const to = deliveries.findIndex((d) => 'company' in d && d.company === company.key);
    const isLate = deliveries.slice(from, to).some((d) => {
      const at = 'event' in d ? created.get(d.event) : 'daily' in d ? ms(d.daily) : undefined;
      return at !== undefined && at > (created.get(paid?.id ?? '') ?? at) + DAY;
    });
    has('a company set up days after its first invoice', isLate);
  }
  for (const unit of units) {
    const own = companies.filter((c) => `user:${c.person}` === unit.unit);
    has(
      'a person with a company older than its unit',
      own.some((c) => ms(c.signedUpAt) < ms(unit.seenAt)),
    );
  }
  return kinds;
}

const KINDS = [
  'monthly',
  'yearly',
  'seats changed in the middle',
  'a discount',
  'tax inclusive',
  'tax exclusive',
  'no tax',
  'the balance pays a part',
  'a total below 0',
  "a trial's invoice of 0",
  'paid outside Stripe',
  'paid outside Stripe in part',
  'more than ten lines',
  'total_excluding_tax is null',
  'left open',
  'no paid_at',
  'an invoice without a subscription',
  'two currencies',
  'a full refund',
  'a part refund',
  'a refund pending, then succeeded',
  'a refund pending, then failed',
  'a refund that failed after it succeeded',
  'a refund still pending',
  'a refund canceled',
  'a refund arrives before its invoice',
  'a dispute lost',
  'a dispute won',
  'a dispute without withdrawn funds',
  'a won dispute arrives before the lost one',
  'a company deleted before a refund',
  'a company deleted after a refund',
  'a company set up days after its first invoice',
  'a person with a company older than its unit',
  'a value of null',
  'a value above 0',
];

/** Every id of a history. */
function idsOf({ companies, stripe }: History): string[] {
  const objects = [
    ...stripe.invoices,
    ...Object.values(stripe.lines).flat(),
    ...stripe.invoicePayments,
    ...stripe.charges,
    ...stripe.refunds,
    ...stripe.disputes,
    ...stripe.events,
  ];
  return [
    ...companies.flatMap((c) => [c.key, c.subscription]),
    ...new Set(companies.map((c) => c.person)),
    ...objects.map((o) => o.id),
  ];
}

/** Every moment at which something happens. The end of a paid period is none: a year may end later. */
function momentsOf({ companies, stripe, deliveries, units }: History): number[] {
  return [
    ...companies.flatMap((c) => [ms(c.signedUpAt), ...(c.deletedAt ? [ms(c.deletedAt)] : [])]),
    ...stripe.invoices.flatMap((i) => [
      i.created * 1000,
      (i.status_transitions.paid_at ?? i.created) * 1000,
    ]),
    ...Object.values(stripe.lines).flatMap((lines) => lines.map((l) => l.period.start * 1000)),
    ...[...stripe.invoicePayments, ...stripe.charges, ...stripe.refunds].map(
      (o) => o.created * 1000,
    ),
    ...stripe.disputes.flatMap((d) =>
      [d.created, ...d.balance_transactions.map((t) => t.created)].map((s) => s * 1000),
    ),
    ...stripe.events.map((e) => e.created * 1000),
    ...deliveries.flatMap((d) => ('daily' in d ? [ms(d.daily)] : [])),
    // The last hour of the goal, too: it is asked for in the window.
    ...units.flatMap((u) => [ms(u.seenAt), ms(u.seenAt) + u.afterHours * 3_600_000 - 1000]),
  ];
}

/** What is wrong with the headers of the invoices, the charges and what was taken from them. */
function faultsOfStripe({ stripe }: History): string[] {
  const wrong: string[] = [];
  const check = (holds: boolean, what: string) => {
    if (!holds) wrong.push(what);
  };
  for (const invoice of stripe.invoices) {
    const lines = stripe.lines[invoice.id] ?? [];
    const taxes = lines.flatMap((l) => l.taxes ?? []);
    const onTop = add(taxes.filter((t) => t.tax_behavior === 'exclusive').map((t) => t.amount));
    const off = add(lines.flatMap((l) => (l.discount_amounts ?? []).map((d) => d.amount)));
    const net = invoice.total - add(taxes.map((t) => t.amount));
    check(add(lines.map((l) => l.amount)) - off + onTop === invoice.total, `${invoice.id} total`);
    check(add((invoice.total_taxes ?? []).map((t) => t.amount)) === invoice.total - net, 'tax');
    check([null, net].includes(invoice.total_excluding_tax), `${invoice.id} net`);
    const balance = (invoice.ending_balance ?? 0) - invoice.starting_balance;
    check(
      invoice.amount_paid + invoice.amount_remaining + balance === invoice.total,
      `${invoice.id} balance`,
    );
    const payments = stripe.invoicePayments.filter((p) => p.invoice === invoice.id);
    check(
      add(payments.map((p) => p.amount_paid ?? 0)) ===
        invoice.amount_paid - (invoice.amount_paid_off_stripe ?? 0),
      `${invoice.id} payments`,
    );
  }
  for (const charge of stripe.charges) {
    const taken = [
      ...stripe.refunds.filter((r) => r.status !== 'failed' && r.status !== 'canceled'),
      ...stripe.disputes,
    ].filter((r) => r.charge === charge.id);
    check(add(taken.map((r) => r.amount)) <= charge.amount, `${charge.id} taken back`);
    check(charge.disputed === stripe.disputes.some((d) => d.charge === charge.id), charge.id);
  }
  return wrong;
}

/** What is wrong with the order of the deliveries. */
function faultsOfDeliveries({ companies, stripe, deliveries }: History): string[] {
  const wrong: string[] = [];
  const check = (holds: boolean, what: string) => {
    if (!holds) wrong.push(what);
  };
  const created = new Map(stripe.events.map((e) => [e.id, e.created * 1000]));
  const readings = deliveries.flatMap((d, place) =>
    'daily' in d ? [{ at: ms(d.daily), place }] : [],
  );
  const begins = Math.min(...created.values());
  for (const [i, reading] of readings.entries()) {
    const before = readings[i - 1]?.at ?? begins;
    check(reading.at > before && reading.at - before <= 25 * DAY, 'readings 25 days apart');
    // The app reads once a UTC day: a second reading of a day would find nothing.
    check(i === 0 || reading.at - before >= DAY, 'two readings within a day');
  }
  check('daily' in (deliveries.at(-1) ?? {}), 'the last delivery is a reading');

  // Nothing arrives before it happens, as far as the readings tell the time.
  for (const [place, d] of deliveries.entries()) {
    const next = readings.find((r) => r.place > place)?.at ?? Number.POSITIVE_INFINITY;
    if ('event' in d) check((created.get(d.event) ?? Number.NaN) <= next, `${d.event} too early`);
    if ('delete' in d) {
      const at = companies.find((c) => c.key === d.delete)?.deletedAt ?? '';
      check(ms(at) <= next, `${d.delete} deleted too early`);
    }
  }
  for (const company of companies) {
    const setUp = deliveries.findIndex((d) => 'company' in d && d.company === company.key);
    const gone = deliveries.findIndex((d) => 'delete' in d && d.delete === company.key);
    check(setUp >= 0, `${company.key} is never set up`);
    check(gone < 0 === (company.deletedAt === null), `${company.key} deleted or not`);
    check(gone < 0 || gone > setUp, `${company.key} deleted before it is set up`);

    const own = stripe.invoices.filter(
      (i) => i.customer === `cus_${company.subscription.slice(4)}`,
    );
    const first = own[0];
    const event = stripe.events.find(
      (e) => e.type === 'invoice.paid' && e.data.object.id === first?.id,
    );
    const arrives = deliveries.findIndex((d) => 'event' in d && d.event === event?.id);
    check(arrives >= 0 && arrives < setUp, `${company.key} is set up before its first invoice`);
    check(ms(company.signedUpAt) < (first?.created ?? 0) * 1000, `${company.key} signed up late`);
    const last = Math.max(...own.map((i) => i.status_transitions.paid_at ?? i.created)) * 1000;
    check(company.deletedAt === null || last < ms(company.deletedAt), 'an invoice after deletion');

    // A reading finds each event of the company within the 30 days Stripe keeps it, once it is set up.
    const name = `_${company.subscription.slice(4)}`;
    for (const e of stripe.events) {
      if (!('id' in e.data.object) || !e.data.object.id?.includes(name)) continue;
      const at = e.created * 1000;
      const isFound = readings.some((r) => r.place > setUp && r.at >= at && r.at <= at + 30 * DAY);
      check(isFound, `${e.id} is lost`);
    }
  }
  for (const e of stripe.events) {
    const at = e.created * 1000;
    check(
      readings.some((r) => r.at >= at && r.at <= at + 30 * DAY),
      `${e.id} is lost`,
    );
  }
  return wrong;
}

const roundHalfUp = (n: bigint, d: bigint) => (2n * n + d) / (2n * d);

/** The invoices whose rows do not add up to `round(net × paid / total)`. */
function badSums({ stripe }: History, { rows }: Expected): string[] {
  return stripe.invoices.flatMap((invoice) => {
    const own = rows.filter((r) => r.source === 'invoice' && r.sourceId === invoice.id);
    const paid = invoice.amount_paid - (invoice.amount_paid_off_stripe ?? 0);
    const counts =
      invoice.status === 'paid' && invoice.parent !== null && invoice.total > 0 && paid > 0;
    const tax = add((invoice.total_taxes ?? []).map((t) => t.amount));
    const right = counts
      ? roundHalfUp(BigInt(invoice.total - tax) * BigInt(paid), BigInt(invoice.total))
      : 0n;
    const sum = add(own.map((r) => r.amountMinor));
    return BigInt(sum) === right && (counts || own.length === 0) ? [] : [invoice.id];
  });
}

/** What makes two answers differ: the comparison of TAB2S10b does no less. */
const answerOf = ({ rows, values }: Expected) => JSON.stringify([sorted(rows), values]);

describe(`${SEEDS} histories`, () => {
  const kinds = new Map<string, number>();
  const seen = new Set<string>();
  const twice: string[] = [];
  const noSeed: string[] = [];
  const outside: string[] = [];
  const badStripe: string[] = [];
  const badDeliveries: string[] = [];
  const sums: string[] = [];
  const undecided: number[] = [];
  const sizes: string[] = [];
  const found = new Map<string, number>();
  const events = { all: 0, twice: 0, never: 0 };
  const ratesBefore = JSON.stringify(RATES);
  let making = 0;

  beforeAll(() => {
    const opens = ms(WINDOW.from);
    const closes = ms(WINDOW.to) + DAY;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const begun = performance.now();
      const history = historyOf(seed);
      const expected = expectedOf(history);
      making += performance.now() - begun;

      const held = kindsOf(history);
      const values = Object.values(expected.values);
      if (values.includes(null)) held.add('a value of null');
      if (values.some((v) => v !== null && v > 0)) held.add('a value above 0');
      for (const kind of held) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);

      for (const id of idsOf(history)) {
        if (seen.has(id)) twice.push(id);
        seen.add(id);
        const isOfSeed = id.includes(`h${seed}c`) || id.startsWith(`evt_h${seed}e`);
        if (!isOfSeed && !id.includes(`-${String(seed).padStart(8, '0')}`)) noSeed.push(id);
      }
      for (const at of momentsOf(history)) {
        if (at < opens || at >= closes) outside.push(`${seed}: ${new Date(at).toISOString()}`);
      }
      badStripe.push(...faultsOfStripe(history));
      badDeliveries.push(...faultsOfDeliveries(history));
      sums.push(...badSums(history, expected));

      const persons = new Set(history.companies.map((c) => c.person)).size;
      const { length } = history.companies;
      const units = new Set(history.units.map((u) => u.unit)).size;
      if (persons > 3 || length < 1 || length > 5 || units !== history.units.length) {
        sizes.push(`${seed}`);
      }

      const deliveries = new Map<string, number>();
      for (const d of history.deliveries) {
        if ('event' in d) deliveries.set(d.event, (deliveries.get(d.event) ?? 0) + 1);
      }
      events.all += history.stripe.events.length;
      events.never += history.stripe.events.length - deliveries.size;
      events.twice += [...deliveries.values()].filter((n) => n === 2).length;

      const right = answerOf(expected);
      if (answerOf(expectedWith(history, OPEN_QUESTION)) !== right) undecided.push(seed);
      for (const fault of FAULTS) {
        if (seed > 200 || found.has(fault)) continue;
        if (answerOf(expectedWith(history, fault)) !== right) found.set(fault, seed);
      }
    }
  }, 120_000);

  it(`hold each kind at least ${LEAST} times`, () => {
    const rare = KINDS.map((kind) => [kind, kinds.get(kind) ?? 0]).filter(
      ([, count]) => Number(count) < LEAST,
    );
    expect(rare).toEqual([]);
    expect([...kinds.keys()].filter((kind) => !KINDS.includes(kind))).toEqual([]);
  });

  it('touch nothing of each other: no id twice, the seed in every id, 1 to 5 companies', () => {
    expect(seen.size).toBeGreaterThan(100_000);
    expect(twice).toEqual([]);
    expect(noSeed).toEqual([]);
    expect(sizes).toEqual([]);
  });

  it('lie inside the window, and leave the rates as they are', () => {
    expect(outside).toEqual([]);
    expect(JSON.stringify(RATES)).toBe(ratesBefore);
    expect(Object.isFrozen(RATES)).toBe(true);
    expect(Object.values(RATES).every((day) => Object.isFrozen(day))).toBe(true);
  });

  it('are bodies Stripe could give: totals, taxes, balances, payments and returns agree', () => {
    expect(badStripe).toEqual([]);
  });

  it('are delivered out of order, a tenth twice and a tenth never, and nothing is lost', () => {
    expect(badDeliveries).toEqual([]);
    for (const part of [events.twice, events.never]) {
      expect(part / events.all).toBeGreaterThan(0.08);
      expect(part / events.all).toBeLessThan(0.12);
    }
  });

  it('have rows of each invoice that add up to round(net × paid / total)', () => {
    expect(sums).toEqual([]);
  });

  it('turn on no question the rules leave open', () => {
    expect(undecided).toEqual([]);
  });

  it.each(FAULTS)('show the fault "%s" within 200 histories', (fault) => {
    expect(found.get(fault)).toBeLessThanOrEqual(200);
  });

  it('are made with their answers in under 60 s', () => {
    expect(making).toBeLessThan(60_000);
  });
});

describe('one history', () => {
  it('is the same for the same seed and another for another', () => {
    const text = (seed: number) => JSON.stringify(historyOf(seed));
    const one = text(4711);
    expect(text(4712)).not.toBe(one);
    expect(text(4711)).toBe(one);
    expect(answerOf(expectedOf(historyOf(4711)))).toBe(answerOf(expectedOf(historyOf(4711))));
    expect(() => historyOf(100_000_000)).toThrow('eight digits');
  });

  it('refuses a fault it does not know, and has the rates of every weekday but twelve days of one', () => {
    expect(FAULTS.length).toBeGreaterThanOrEqual(9);
    expect(() => expectedWith(historyOf(1), 'no such fault')).toThrow('no such fault');

    const days = Object.keys(RATES);
    expect(days[0]).toBe('2025-06-02');
    expect(days.at(-1)).toBe('2026-06-19');
    expect(days).toHaveLength(275);
    const missing: string[] = [];
    for (const [day, rates] of Object.entries(RATES)) {
      expect([0, 6]).not.toContain(new Date(day).getUTCDay());
      if (rates.SEK === undefined) missing.push(day);
      const others = Object.keys(rates).filter((c) => c !== 'SEK');
      expect(others).toEqual(['USD', 'JPY', 'KWD', 'HUF']);
      for (const rate of Object.values(rates)) expect(rate).toMatch(/^\d{1,12}\.\d{1,12}$/);
    }
    expect([missing[0], missing.at(-1), missing.length]).toEqual(['2025-11-03', '2025-11-14', 10]);
  });
});
