// Tests of KWS20 (tools/kpi/payments.mjs): the reading finds each of its six counts in hand-made
// books and rows (methods that pay later, sums that differ, refunds and disputes made in Stripe,
// refunds that fail and an access that was taken away among them), a refund by hand after our look
// is told and not judged, a recording run that did too little throws, and the plan of a history
// follows from its seed; the closings (../payments-closings.mjs) find each way a refund is lost. The measurement itself (the
// database, the stand-in, the processes) is not run here.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import {
  COUNTS,
  DATABASE,
  KILLS,
  kws20Reading,
  LEAST,
  optionsOf,
  paymentsEnv,
  planOf,
  random,
  readingOf,
  STORIES,
  shortfalls,
} from '../payments.mjs';
import {
  CLOSINGS,
  CUTS,
  closingPlanOf,
  closingsOf,
  FORMS,
  LOST,
  withGone,
} from '../payments-closings.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

// ---- hand-made books and rows ----

const TENANT = 'tenant-a';
const OTHER = 'tenant-b';
const ACCOUNT = 'acct_a';
const FOREIGN = 'acct_b';

type Row = Record<string, unknown>;
interface Run {
  accounts: Record<string, string>;
  books: Record<
    'sessions' | 'intents' | 'refunds' | 'disputes',
    { account: string; object: Row }[]
  > & { accounts: { account: string; revoked: boolean }[] };
  asked: Row[];
  hands: Row[];
  failures: Row[];
  later: string[];
  ledger: Row[];
  calls: Row[];
  accepts: Row[];
  tooLate: string[];
  foreign: { events: string[]; lookups: string[]; decoys: string[]; refunds: Row[] };
  rows: Record<'payments' | 'refunds' | 'events' | 'effects' | 'audits', Row[]> & {
    tries: string[];
  };
}

/** One payment of 100.00 SEK that was paid, with its page, its money and its effect. */
function paidRun(): Run {
  return {
    accounts: { [TENANT]: ACCOUNT, [OTHER]: FOREIGN },
    books: {
      accounts: [
        { account: ACCOUNT, revoked: false },
        { account: FOREIGN, revoked: false },
      ],
      sessions: [
        {
          account: ACCOUNT,
          object: {
            id: 'cs_1',
            client_reference_id: 'p1',
            payment_intent: 'pi_1',
            status: 'complete',
          },
        },
      ],
      intents: [
        {
          account: ACCOUNT,
          object: { id: 'pi_1', status: 'succeeded', amount_received: 10_000, currency: 'sek' },
        },
      ],
      refunds: [],
      disputes: [],
    },
    asked: [
      request('sessions.create', { paymentRef: 'p1' }),
      request('sessions.read', { id: 'cs_1' }),
    ],
    ...{ hands: [], failures: [], later: [], ledger: [], calls: [], accepts: [], tooLate: [] },
    foreign: { events: [], lookups: [], decoys: [], refunds: [] },
    rows: {
      payments: [
        {
          ...{ id: 'p1', tenantId: TENANT, accountId: ACCOUNT, state: 'paid', alarm: null },
          ...{ amountMinor: 10_000, currency: 'SEK', refundedMinor: 0 },
          ...{ receivedMinor: 10_000, receivedCurrency: 'SEK', dispute: null },
          ...{ sessionId: 'cs_1', intentId: 'pi_1', waited: false, expired: false },
        },
      ],
      refunds: [],
      events: [{ eventId: 'evt_1', paymentId: 'p1', type: 'checkout.session.completed' }],
      effects: [effect('e1', 'paid', 10_000)],
      audits: [{ eventId: 'evt_1', paymentId: 'p1', at: 150 }],
      tries: [],
    },
  };
}
const effect = (id: string, kind: string, amountMinor: number, extra: Row = {}): Row => ({
  ...{ id, kind, amountMinor, tenantId: TENANT, paymentId: 'p1', at: 150 },
  ...{ receivedMinor: amountMinor, dispute: null },
  ...extra,
});
const request = (op: string, extra: Row): Row => ({
  ...{ op, pid: 1, account: ACCOUNT, id: null, intent: null, paymentRef: null, refundRef: null },
  ...{ at: 100, doneAt: 110, handMinor: null, backMinor: null, disputes: null },
  ...extra,
});

/** Gives money back, there and here: ours with a row and a call, one by hand in the total alone. */
function refund(
  run: Run,
  n: number,
  amount: number,
  how: { byHand?: number; looked?: number } = {},
) {
  const ours = how.byHand === undefined;
  const id = `r${n}`;
  run.books.refunds.push({
    account: ACCOUNT,
    object: {
      ...{ id: `re_${n}`, payment_intent: 'pi_1', amount, status: 'succeeded' },
      metadata: ours ? { erp_refund: id, erp_payment: 'p1' } : {},
    },
  });
  if (ours) {
    run.rows.refunds.push({
      ...{ id, tenantId: TENANT, paymentId: 'p1', amountMinor: amount, state: 'done' },
      ...{ commandId: `c${n}`, providerRefundId: `re_${n}`, reservedAt: n * 1_000 + 30 },
      errorCode: null,
    });
    const from = n * 1_000;
    run.calls.push({ commandId: `c${n}`, paymentId: 'p1', pid: 1, from, until: from + 50 });
    const look = { intent: 'pi_1', at: from + 10, doneAt: from + 20, handMinor: how.looked ?? 0 };
    run.asked.push(request('refunds.list', look));
  } else run.hands.push({ id: `re_${n}`, intent: 'pi_1', amountMinor: amount, at: how.byHand });
  const [payment] = run.rows.payments as [Row];
  const back = run.books.refunds
    .filter((r) => r.object.status !== 'failed')
    .reduce((sum, r) => sum + (r.object.amount as number), 0);
  const before = payment.refundedMinor as number;
  const total = Math.min(back, 10_000);
  payment.refundedMinor = total;
  // The purpose hears by how much the total changed, and nothing when it did not.
  const change = total - before;
  if (change !== 0) run.rows.effects.push(effect(`f${n}`, 'refunded', change));
  payment.state = back >= 10_000 ? 'refunded' : 'partly_refunded';
}

/** The counts that are not 0. */
const countsOf = (run: Run): Record<string, number> => {
  const { value } = readingOf(run);
  expect(Object.keys(value)).toEqual(COUNTS);
  return Object.fromEntries(Object.entries(value).filter(([, n]) => n !== 0));
};
const paymentOf = (run: Run) => run.rows.payments[0] as Row;
const objectOf = (run: Run, kind: 'sessions' | 'intents' | 'refunds' | 'disputes') =>
  run.books[kind][0]?.object as Row;

const NONE_CAME = { receivedMinor: 0, receivedCurrency: null };
/** The same payment, whose page ended without money. */
function endedRun(): Run {
  const run = paidRun();
  run.books.intents = [];
  Object.assign(objectOf(run, 'sessions'), { status: 'expired', payment_intent: null });
  Object.assign(paymentOf(run), { state: 'expired', expired: true, intentId: null, ...NONE_CAME });
  run.rows.effects = [effect('e1', 'expired', 10_000)];
  return run;
}

/** Another sum came in, and nobody has decided about it. */
function differingRun(sum = 9_900, currency = 'SEK'): Run {
  const run = paidRun();
  Object.assign(objectOf(run, 'intents'), {
    amount_received: sum,
    currency: currency.toLowerCase(),
  });
  Object.assign(paymentOf(run), {
    ...{ state: 'differs', receivedMinor: sum, receivedCurrency: currency },
  });
  run.rows.effects = [effect('d1', 'differs', 10_000, { receivedMinor: sum })];
  return run;
}

/** A member accepts it: the call from 1000 to 1100, its look at 1010 to 1030, the effect at 1050. */
function accept(run: Run, shows: { backMinor?: number; disputes?: string[] } = {}): Row {
  const { backMinor = 0, disputes = [] } = shows;
  const call = { paymentId: 'p1', commandId: 'a1', pid: 1, from: 1_000, until: 1_100, status: 200 };
  run.accepts.push(call);
  const on = { intent: 'pi_1', at: 1_010 };
  run.asked.push(request('refunds.list', { ...on, doneAt: 1_020, handMinor: 0, backMinor }));
  run.asked.push(request('disputes.list', { ...on, doneAt: 1_030, disputes }));
  const { receivedMinor } = paymentOf(run);
  run.rows.effects.push(effect('e1', 'paid', 10_000, { receivedMinor, at: 1_050 }));
  paymentOf(run).state = 'paid';
  return call;
}

/** A dispute in the books, in the row and told. */
function dispute(run: Run, ...states: string[]): Row {
  const status = states.at(-1) === 'open' ? 'needs_response' : (states.at(-1) as string);
  const object = { id: 'du_1', payment_intent: 'pi_1', status };
  run.books.disputes.push({ account: ACCOUNT, object });
  for (const [n, state] of states.entries()) {
    run.rows.effects.push(effect(`g${n}`, 'disputed', 10_000, { dispute: state }));
  }
  paymentOf(run).dispute = states.at(-1);
  return object;
}

/** The refund `re_<n>` fails at `at`, and everything here knows it. */
function fail(run: Run, n: number, at: number): void {
  const object = run.books.refunds.find((r) => r.object.id === `re_${n}`)?.object as Row;
  object.status = 'failed';
  run.failures.push({ id: `re_${n}`, intent: 'pi_1', at });
  for (const row of run.rows.refunds) if (row.id === `r${n}`) row.state = 'failed';
  const [payment] = run.rows.payments as [Row];
  const back = (payment.refundedMinor as number) - (object.amount as number);
  run.rows.effects.push(effect(`x${n}`, 'refunded', -(object.amount as number)));
  Object.assign(payment, { refundedMinor: back, state: back > 0 ? 'partly_refunded' : 'paid' });
}

describe('the reading of KWS20: what is right counts nothing', () => {
  it('a paid payment, one that ended, and one nobody was sent to', () => {
    expect(countsOf(paidRun())).toEqual({});
    expect(countsOf(endedRun())).toEqual({});
    // The process was killed when Stripe had made the page: it is not in the row, and open.
    const run = endedRun();
    objectOf(run, 'sessions').status = 'open';
    paymentOf(run).sessionId = null;
    expect(countsOf(run)).toEqual({});
  });

  it('refunds in parts, by us and by hand, up to the amount', () => {
    const run = paidRun();
    refund(run, 1, 4_000);
    refund(run, 2, 3_000, { byHand: 1_500 });
    refund(run, 3, 3_000, { looked: 3_000 });
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).shown.handAfterTheLook).toBe(0);
  });

  it('expired and then paid; a dispute beside the state, as the books have it', () => {
    const run = paidRun();
    run.rows.effects.unshift(effect('e0', 'expired', 10_000));
    paymentOf(run).expired = true;
    expect(countsOf(run)).toEqual({});
    for (const end of ['lost', 'won']) {
      const disputed = structuredClone(run);
      const opened: Row = { id: 'du_1', payment_intent: 'pi_1', status: 'needs_response' };
      disputed.books.disputes.push({ account: ACCOUNT, object: opened });
      expect(countsOf(disputed)).toEqual({ wrongState: 1 });
      const tell = (n: number, state: string) => {
        paymentOf(disputed).dispute = state;
        // Stored and told by nobody.
        expect(countsOf(disputed), state).toEqual({ wrongState: 1 });
        disputed.rows.effects.push(effect(`g${n}`, 'disputed', 10_000, { dispute: state }));
        expect(countsOf(disputed), state).toEqual({});
      };
      tell(1, 'open');
      opened.status = end;
      expect(countsOf(disputed), end).toEqual({ wrongState: 1 });
      tell(2, end);
    }
  });

  it('another amount paid: it differs, and has to say what came in', () => {
    const run = differingRun();
    expect(countsOf(run)).toEqual({});
    paymentOf(run).receivedMinor = 10_000;
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    Object.assign(paymentOf(run), { state: 'started', ...NONE_CAME, alarm: 'amount_mismatch' });
    expect(countsOf(run)).toEqual({ wrongState: 2 });
  });

  it('money on its way: waiting, with a next look or an alarm', () => {
    const run = paidRun();
    objectOf(run, 'intents').status = 'processing';
    run.later = ['pi_1'];
    run.rows.effects = [effect('w1', 'waiting', 10_000)];
    Object.assign(paymentOf(run), { state: 'waiting', waited: true, ...NONE_CAME });
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    run.rows.tries = ['p1'];
    expect(countsOf(run)).toEqual({});
    run.rows.tries = [];
    paymentOf(run).alarm = 'payment_stuck';
    expect(countsOf(run)).toEqual({});
  });
});

describe('paidWithoutEffect', () => {
  it('money without the effect, and money whose payment does not say so', () => {
    const run = paidRun();
    run.rows.effects = [];
    expect(countsOf(run)).toEqual({ paidWithoutEffect: 1 });
    paymentOf(run).state = 'started';
    expect(countsOf(run)).toEqual({ paidWithoutEffect: 2, wrongState: 1 });
  });

  it('an event that was worked off before the money it tells of', () => {
    const run = paidRun();
    const [event] = run.rows.events as [Row];
    const [audit] = run.rows.audits as [Row];
    audit.at = 149;
    for (const type of [
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'charge.refunded',
      'charge.dispute.created',
      'refund.failed',
    ]) {
      event.type = type;
      expect(countsOf(run), type).toEqual({ paidWithoutEffect: 1 });
    }
    // Several of one payment are one mistake.
    run.rows.audits.push({ ...audit });
    expect(countsOf(run)).toEqual({ paidWithoutEffect: 1 });
    // These say nothing of money, and neither does the end of a page whose method pays later.
    for (const type of ['checkout.session.expired', 'charge.updated']) {
      event.type = type;
      expect(countsOf(run), type).toEqual({});
    }
    event.type = 'checkout.session.completed';
    run.later = ['pi_1'];
    expect(countsOf(run)).toEqual({});
    run.later = [];
    // At the same moment or later is right.
    for (const row of run.rows.audits) row.at = 150;
    expect(countsOf(run)).toEqual({});
  });

  it('money in a page the row does not know', () => {
    const run = endedRun();
    const { books } = paidRun();
    run.books = books;
    paymentOf(run).sessionId = null;
    expect(countsOf(run)).toMatchObject({ paidWithoutEffect: 2 });
  });
});

describe('effectWithoutPayment', () => {
  it('no money, less money or money in another currency', () => {
    const none = endedRun();
    none.rows.effects.push(effect('e0', 'paid', 10_000));
    expect(countsOf(none)).toEqual({ effectWithoutPayment: 2 });
    for (const change of [{ amount_received: 9_900 }, { currency: 'usd' }]) {
      const run = paidRun();
      Object.assign(objectOf(run, 'intents'), change);
      // The state, what the row says came in, and nobody was told that it differs.
      expect(countsOf(run)).toEqual({ effectWithoutPayment: 1, wrongState: 3 });
    }
  });

  it('a second effect of one kind, expired after paid, and one with another amount', () => {
    for (const extra of [effect('e2', 'paid', 10_000), effect('e2', 'expired', 10_000)]) {
      const run = paidRun();
      run.rows.effects.push(extra);
      paymentOf(run).expired = extra.kind === 'expired';
      expect(countsOf(run)).toEqual({ effectWithoutPayment: 1 });
    }
    const run = paidRun();
    run.rows.effects = [effect('e1', 'paid', 100)];
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 1 });
  });

  it('a refund told twice, and one of a payment that is not there', () => {
    const run = paidRun();
    refund(run, 1, 4_000);
    refund(run, 2, 4_000);
    expect(countsOf(run)).toEqual({});
    run.rows.effects.push(effect('f3', 'refunded', 4_000));
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 1 });
    // One that failed takes its amount back, and one look may bring two.
    const back = paidRun();
    refund(back, 1, 4_000);
    refund(back, 2, 3_000);
    back.rows.effects.splice(-2, 2, effect('f1', 'refunded', 7_000));
    expect(countsOf(back)).toEqual({});
    (back.books.refunds[0]?.object as Row).status = 'failed';
    expect(countsOf(back)).toEqual({ effectWithoutPayment: 1, wrongState: 2 });
    (back.rows.refunds[0] as Row).state = 'failed';
    paymentOf(back).refundedMinor = 3_000;
    back.rows.effects.push(effect('f2', 'refunded', -4_000));
    expect(countsOf(back)).toEqual({});
    back.rows.effects.push(effect('f3', 'refunded', 0));
    expect(countsOf(back)).toEqual({ effectWithoutPayment: 1 });
    run.rows.effects.push(effect('f4', 'paid', 4_000, { paymentId: 'p9' }));
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 2 });
  });
});

describe('foreignAccount', () => {
  it('a request of ours that named another account', () => {
    for (const asked of [
      request('sessions.create', { paymentRef: 'p1', account: FOREIGN }),
      request('sessions.read', { id: 'cs_1', account: FOREIGN }),
      request('refunds.create', { intent: 'pi_1', paymentRef: 'p1', account: FOREIGN }),
      request('refunds.list', { intent: 'pi_1', account: FOREIGN }),
      request('intents.read', { id: 'pi_1', account: FOREIGN }),
    ]) {
      const run = paidRun();
      run.asked.push(asked);
      expect(countsOf(run), asked.op as string).toEqual({ foreignAccount: 1 });
    }
  });

  it('the lookup a forged event asks for on its own account is told and not judged', () => {
    const run = paidRun();
    run.foreign.lookups = [`${FOREIGN} pi_1`];
    run.asked.push(request('intents.read', { id: 'pi_1', account: FOREIGN }));
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).shown.lookupsForForeignEvents).toBe(1);
    // It excuses the question whose intent it is, and nothing that follows from it.
    run.asked.push(request('refunds.list', { intent: 'pi_1', account: FOREIGN }));
    expect(countsOf(run)).toEqual({ foreignAccount: 1 });
  });

  it('a row, an effect or an event stored because of a foreign event', () => {
    const run = paidRun();
    run.foreign.events = ['evt_1'];
    expect(countsOf(run)).toEqual({ foreignAccount: 2 });

    const decoy = paidRun();
    decoy.foreign.decoys = ['cs_9'];
    decoy.asked.push(request('sessions.read', { id: 'cs_9', account: FOREIGN }));
    expect(countsOf(decoy)).toEqual({ foreignAccount: 1 });

    const effects = paidRun();
    effects.rows.effects = [effect('e1', 'paid', 10_000, { tenantId: OTHER })];
    expect(countsOf(effects)).toEqual({ foreignAccount: 1 });

    const rows = paidRun();
    rows.books.sessions.push({ account: FOREIGN, object: { id: 'cs_9', status: 'open' } });
    paymentOf(rows).sessionId = 'cs_9';
    expect(countsOf(rows)).toEqual({ foreignAccount: 1 });
    paymentOf(rows).accountId = FOREIGN;
    expect(countsOf(rows)).toEqual({ foreignAccount: 2 });
  });

  it("a refund that another tenant's administrator asked for", () => {
    const run = paidRun();
    refund(run, 1, 1_000);
    run.foreign.refunds = [{ commandId: 'c9', status: 404 }];
    expect(countsOf(run)).toEqual({});
    run.foreign.refunds = [{ commandId: 'c1', status: 200 }];
    expect(countsOf(run)).toEqual({ foreignAccount: 2 });
  });
});

describe('refundedBeyond', () => {
  it('our refunds above what was paid, and any without money', () => {
    const run = paidRun();
    refund(run, 1, 6_000);
    refund(run, 2, 6_000);
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
    objectOf(run, 'intents').status = 'processing';
    expect(countsOf(run)).toMatchObject({ refundedBeyond: 2 });
  });

  it('is measured by what came in, also when that is another sum', () => {
    const run = paidRun();
    refund(run, 1, 9_000);
    refund(run, 2, 2_000);
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
    objectOf(run, 'intents').amount_received = 11_000;
    expect(countsOf(run)).not.toHaveProperty('refundedBeyond');
    // The row alone says that more was given back than came in.
    const row = paidRun();
    refund(row, 1, 10_000);
    paymentOf(row).refundedMinor = 10_001;
    expect(countsOf(row)).toEqual({ refundedBeyond: 1, wrongState: 1 });
  });

  it('a refund by hand that was there when the look was answered counts', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 1_500 });
    refund(run, 2, 6_000, { looked: 6_000 });
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
    // The next refund has to know what the look before the last one brought.
    const later = paidRun();
    refund(later, 1, 6_000, { byHand: 1_500 });
    refund(later, 2, 2_000, { looked: 6_000 });
    refund(later, 3, 3_000, { looked: 0 });
    expect(countsOf(later)).toEqual({ refundedBeyond: 1 });
  });

  it('a refund by hand after the look is told and not judged', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 2_015 });
    refund(run, 2, 6_000, { looked: 0 });
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).shown.handAfterTheLook).toBe(1);
  });

  it('a call that never looked has no excuse', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 1_500 });
    refund(run, 2, 6_000);
    run.asked = run.asked.filter((a) => a.op !== 'refunds.list');
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
  });

  it('the look of another process or before the call is not its look', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 1_500 });
    refund(run, 2, 6_000, { looked: 6_000 });
    const none = { intent: 'pi_1', handMinor: 0 };
    run.asked.push(request('refunds.list', { ...none, at: 1_000, doneAt: 1_010 }));
    run.asked.push(request('refunds.list', { ...none, pid: 2, at: 2_001, doneAt: 2_002 }));
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
  });

  it('what a refused call of the same command saw is no excuse for the one that reserved', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 1_500 });
    refund(run, 2, 6_000, { looked: 6_000 });
    run.calls.push({ commandId: 'c2', paymentId: 'p1', pid: 3, from: 1_000, until: 1_100 });
    const early = { intent: 'pi_1', pid: 3, at: 1_010, doneAt: 1_020, handMinor: 0 };
    run.asked.push(request('refunds.list', early));
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
  });

  it('a look after the reservation is not the look before it', () => {
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 2_032 });
    refund(run, 2, 6_000, { looked: 6_000 });
    Object.assign(run.asked.at(-1) as Row, { at: 2_035, doneAt: 2_040 });
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).shown.handAfterTheLook).toBe(1);
  });

  it('a refund of ours that does not say so is not taken for one by hand', () => {
    const run = paidRun();
    refund(run, 1, 6_000);
    refund(run, 2, 6_000);
    for (const { object } of run.books.refunds) object.metadata = {};
    expect(countsOf(run)).toMatchObject({ refundedBeyond: 1 });
  });
});

describe('wrongState', () => {
  it('started although the page ended, and expired without its effect', () => {
    const run = endedRun();
    run.rows.effects = [];
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    Object.assign(paymentOf(run), { state: 'started', expired: false });
    run.rows.tries = ['p1'];
    expect(countsOf(run)).toEqual({ wrongState: 1 });
  });

  it('a refund that was reserved when nobody asked for it', () => {
    const run = paidRun();
    refund(run, 1, 1_000);
    (run.calls[0] as Row).until = 1_029;
    expect(countsOf(run)).toEqual({ wrongState: 1 });
  });

  it('a refund that waits without a next try, whatever alarm the payment has', () => {
    const run = paidRun();
    run.rows.refunds.push({
      ...{ id: 'r1', tenantId: TENANT, paymentId: 'p1', amountMinor: 1_000, state: 'asked' },
      ...{ commandId: 'c1', providerRefundId: null, errorCode: null },
    });
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    paymentOf(run).alarm = 'session_mismatch';
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    run.rows.tries = ['r1'];
    expect(countsOf(run)).toEqual({});
  });

  it('two sessions for a payment, two refunds for a command', () => {
    const run = paidRun();
    const second = {
      ...objectOf(run, 'sessions'),
      id: 'cs_2',
      status: 'open',
      payment_intent: null,
    };
    run.books.sessions.push({ account: ACCOUNT, object: second });
    expect(countsOf(run)).toEqual({ wrongState: 1 });

    const twice = paidRun();
    refund(twice, 1, 1_000);
    refund(twice, 2, 1_000);
    const [, last] = twice.books.refunds;
    (last?.object as Row).metadata = { erp_refund: 'r1' };
    expect(countsOf(twice)).toEqual({ wrongState: 1 });
  });

  it('a refund of ours no row knows, one in another state, one without its effect', () => {
    const unknown = paidRun();
    refund(unknown, 1, 1_000);
    unknown.rows.refunds = [];
    expect(countsOf(unknown)).toEqual({ wrongState: 1 });

    const other = paidRun();
    refund(other, 1, 1_000);
    // It was refused to one sender, and another one of the command acted: `done` in the end.
    Object.assign(other.rows.refunds[0] as Row, { state: 'failed', providerRefundId: null });
    expect(countsOf(other)).toEqual({ wrongState: 1 });

    const underWay = paidRun();
    refund(underWay, 1, 1_000);
    (underWay.books.refunds[0]?.object as Row).status = 'pending';
    expect(countsOf(underWay)).toEqual({});

    const silent = paidRun();
    refund(silent, 1, 1_000);
    silent.rows.effects.pop();
    expect(countsOf(silent)).toEqual({ wrongState: 1 });

    const sum = paidRun();
    refund(sum, 1, 1_000);
    paymentOf(sum).refundedMinor = 500;
    expect(countsOf(sum)).toEqual({ wrongState: 1 });
  });
});

describe('a method that pays later', () => {
  /** It waited, and then it was paid. */
  const later = (): Run => {
    const run = paidRun();
    run.later = ['pi_1'];
    run.rows.effects.unshift(effect('a1', 'waiting', 10_000));
    paymentOf(run).waited = true;
    return run;
  };

  it('waits once and is paid, or ends', () => {
    expect(countsOf(later())).toEqual({});
    expect(readingOf(later()).met.waited).toBe(1);
    // The first look came after the money: nobody had to be told that it waits.
    const known = paidRun();
    known.later = ['pi_1'];
    expect(countsOf(known)).toEqual({});
    const failed = endedRun();
    failed.later = ['pi_1'];
    const money = { id: 'pi_1', status: 'requires_payment_method', amount_received: 0 };
    failed.books.intents = [{ account: ACCOUNT, object: { ...money, currency: 'sek' } }];
    Object.assign(objectOf(failed, 'sessions'), { status: 'complete', payment_intent: 'pi_1' });
    failed.rows.effects.unshift(effect('a1', 'waiting', 10_000));
    paymentOf(failed).waited = true;
    expect(countsOf(failed)).toEqual({});
  });

  it('told twice, after the money, after the end, or of a method that pays at once', () => {
    const twice = later();
    twice.rows.effects.unshift(effect('a0', 'waiting', 10_000));
    expect(countsOf(twice)).toEqual({ effectWithoutPayment: 1 });
    const late = later();
    (late.rows.effects[0] as Row).id = 'z1';
    expect(countsOf(late)).toEqual({ effectWithoutPayment: 1 });
    const over = later();
    over.rows.effects.unshift(effect('a0', 'expired', 10_000));
    paymentOf(over).expired = true;
    expect(countsOf(over)).toEqual({ effectWithoutPayment: 1 });
    const atOnce = later();
    atOnce.later = [];
    expect(countsOf(atOnce)).toEqual({ effectWithoutPayment: 1 });
  });

  it('stored and told by nobody, or told and not stored', () => {
    for (const kind of ['waiting', 'expired']) {
      const flag = kind === 'waiting' ? 'waited' : 'expired';
      const silent = paidRun();
      paymentOf(silent)[flag] = true;
      expect(countsOf(silent), kind).toEqual({ wrongState: 1 });
      const told = later();
      if (kind === 'expired') told.rows.effects.push(effect('b1', kind, 10_000));
      else paymentOf(told).waited = false;
      expect(countsOf(told), kind).toEqual({ wrongState: 1 });
    }
  });
});

describe('a sum that differs', () => {
  it('is told once, and nobody else than a member makes it paid', () => {
    expect(readingOf(differingRun()).met).toMatchObject({ differed: 1, accepted: 0 });
    const silent = differingRun();
    silent.rows.effects = [];
    expect(countsOf(silent)).toEqual({ wrongState: 1 });
    const twice = differingRun();
    twice.rows.effects.push(effect('d2', 'differs', 10_000, { receivedMinor: 9_900 }));
    expect(countsOf(twice)).toEqual({ effectWithoutPayment: 1 });
    for (const change of [{ receivedMinor: 10_000 }, { amountMinor: 9_900 }]) {
      const wrong = differingRun();
      Object.assign(wrong.rows.effects[0] as Row, change);
      expect(countsOf(wrong), JSON.stringify(change)).toEqual({ effectWithoutPayment: 1 });
    }
    const ours = paidRun();
    ours.rows.effects.unshift(effect('d1', 'differs', 10_000));
    expect(countsOf(ours)).toEqual({ effectWithoutPayment: 1 });
    // The product took it for ours.
    const paid = differingRun();
    paymentOf(paid).state = 'paid';
    paid.rows.effects.push(effect('e1', 'paid', 10_000, { receivedMinor: 9_900 }));
    expect(countsOf(paid)).toEqual({ effectWithoutPayment: 1, wrongState: 1 });
  });

  it('accepted: paid once, with what came in', () => {
    const run = differingRun();
    const call = accept(run);
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).met).toMatchObject({ differed: 1, accepted: 1 });
    // The process was killed after its commit: nobody has an answer, and it is accepted.
    call.status = null as never;
    expect(countsOf(run)).toEqual({});
    // Refused, or another call: then nobody accepted it.
    for (const change of [{ status: 400 }, { status: 200, until: 1_049 }, { from: 1_051 }]) {
      const other = structuredClone(run);
      Object.assign(other.accepts[0] as Row, { status: null }, change);
      expect(countsOf(other), JSON.stringify(change)).toMatchObject({ effectWithoutPayment: 1 });
    }
    const twice = structuredClone(run);
    twice.rows.effects.push(effect('e2', 'paid', 10_000, { receivedMinor: 9_900, at: 1_050 }));
    expect(countsOf(twice)).toEqual({ effectWithoutPayment: 1 });
    for (const change of [{ receivedMinor: 10_000 }, { amountMinor: 9_900 }]) {
      const other = structuredClone(run);
      Object.assign(other.rows.effects.at(-1) as Row, change);
      expect(countsOf(other), JSON.stringify(change)).toEqual({ effectWithoutPayment: 1 });
    }
    // That it differs, or that it waits, is told before and never afterwards.
    const late = structuredClone(run);
    (late.rows.effects[0] as Row).id = 'z1';
    expect(countsOf(late)).toEqual({ effectWithoutPayment: 1 });
    const waits = differingRun();
    waits.later = ['pi_1'];
    paymentOf(waits).waited = true;
    waits.rows.effects.push(effect('d2', 'waiting', 10_000));
    expect(countsOf(waits)).toEqual({ effectWithoutPayment: 1 });
  });

  it('two calls at once: one whose look allowed it is enough', () => {
    const run = differingRun();
    const call = accept(run, { backMinor: 9_900 });
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 1 });
    run.accepts.push({ ...call, commandId: 'a2', pid: 2 });
    const look = { intent: 'pi_1', pid: 2, at: 1_010, doneAt: 1_020 };
    run.asked.push(request('refunds.list', { ...look, handMinor: 0, backMinor: 0 }));
    expect(countsOf(run)).toEqual({});
  });

  it('accepted by the answer, and nothing followed from it', () => {
    const run = differingRun();
    accept(run);
    run.rows.effects.pop();
    paymentOf(run).state = 'differs';
    expect(countsOf(run)).toEqual({ paidWithoutEffect: 2, wrongState: 1 });
    // Refused, and nothing followed: right.
    (run.accepts[0] as Row).status = 400;
    expect(countsOf(run)).toEqual({});
  });

  it('money in another currency is never accepted', () => {
    const run = differingRun(10_000, 'USD');
    expect(countsOf(run)).toEqual({});
    accept(run);
    // The answer, the effect and the state.
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 2, wrongState: 1 });
    expect(readingOf(run).met.accepted).toBe(0);
  });

  it('accepted although the books showed it as given back or disputed when the call looked', () => {
    for (const shows of [
      { backMinor: 9_900 },
      { disputes: ['needs_response'] },
      { disputes: ['lost'] },
    ]) {
      const run = differingRun();
      accept(run, shows);
      expect(countsOf(run), JSON.stringify(shows)).toEqual({ effectWithoutPayment: 1 });
    }
    for (const shows of [{ backMinor: 9_899 }, { disputes: ['won'] }]) {
      const run = differingRun();
      accept(run, shows);
      expect(countsOf(run), JSON.stringify(shows)).toEqual({});
    }
  });

  it('a call that did not look is judged by what was there when it came in', () => {
    const at = (time: number, shows: Row): Run => {
      const run = differingRun();
      accept(run);
      run.asked = run.asked.filter((a) => !(a.op as string).endsWith('.list'));
      run.ledger = [{ intent: 'pi_1', at: time, backMinor: 0, disputes: [], ...shows }];
      return run;
    };
    expect(countsOf(at(999, { backMinor: 9_900 }))).toEqual({ effectWithoutPayment: 1 });
    expect(countsOf(at(999, { disputes: ['lost'] }))).toEqual({ effectWithoutPayment: 1 });
    // It happened afterwards.
    expect(countsOf(at(1_001, { backMinor: 9_900 }))).toEqual({});
    // The look of another process, one before the call and one after the decision are not its look.
    for (const change of [{ pid: 2 }, { at: 999 }, { doneAt: 1_051 }]) {
      const run = at(999, { backMinor: 9_900 });
      const look = { intent: 'pi_1', at: 1_010, doneAt: 1_020, handMinor: 0, backMinor: 0 };
      run.asked.push(request('refunds.list', { ...look, ...change }));
      expect(countsOf(run), JSON.stringify(change)).toEqual({ effectWithoutPayment: 1 });
    }
  });

  it('given back wholly it is refunded, and in part it still differs', () => {
    const run = differingRun();
    refund(run, 1, 900);
    paymentOf(run).state = 'differs';
    expect(countsOf(run)).toEqual({});
    refund(run, 2, 9_000);
    Object.assign(paymentOf(run), { state: 'refunded', refundedMinor: 9_900 });
    expect(countsOf(run)).toEqual({});
    refund(run, 3, 100);
    paymentOf(run).refundedMinor = 9_900;
    expect(countsOf(run)).toMatchObject({ refundedBeyond: 1 });
  });
});

describe('disputes and refunds that fail', () => {
  it('a dispute is told when it opens and when it ends', () => {
    for (const states of [['open'], ['open', 'won'], ['open', 'lost'], ['won']]) {
      const run = paidRun();
      dispute(run, ...states);
      expect(countsOf(run), states.join()).toEqual({});
      expect(readingOf(run).met.inStripe).toBe(1);
    }
    // A look that began before the end was stored after it, and the next one saw the end again.
    const twice = paidRun();
    dispute(twice, 'open', 'won', 'open', 'won');
    expect(countsOf(twice)).toEqual({ effectWithoutPayment: 1 });
    const same = paidRun();
    dispute(same, 'open', 'open');
    expect(countsOf(same)).toEqual({ effectWithoutPayment: 1 });
    // Ended although it is open, opened twice, and one state twice in a row beside two disputes.
    const early = paidRun();
    dispute(early, 'won', 'open');
    expect(countsOf(early)).toEqual({ effectWithoutPayment: 1 });
    const again = paidRun();
    dispute(again, 'open', 'won', 'open').status = 'won';
    expect(countsOf(again)).toEqual({ effectWithoutPayment: 1, wrongState: 1 });
    const two = paidRun();
    const first = dispute(two, 'open', 'open', 'won');
    two.books.disputes.push({ account: ACCOUNT, object: { ...first, id: 'du_2' } });
    expect(countsOf(two)).toEqual({ effectWithoutPayment: 1 });
    const silent = paidRun();
    dispute(silent, 'open', 'lost');
    silent.rows.effects.pop();
    expect(countsOf(silent)).toEqual({ wrongState: 1 });
    // The look that saw it was put away as the older one.
    const lost = paidRun();
    dispute(lost, 'open');
    lost.rows.effects.pop();
    paymentOf(lost).dispute = null;
    expect(countsOf(lost)).toEqual({ wrongState: 1 });
  });

  it('a refund that failed is out of the total, with a difference below 0', () => {
    const run = paidRun();
    refund(run, 1, 4_000);
    refund(run, 2, 3_000, { byHand: 1_500 });
    fail(run, 1, 5_000);
    expect(countsOf(run)).toEqual({});
    expect(readingOf(run).met).toMatchObject({ failedLater: 1, inStripe: 1 });
    fail(run, 2, 6_000);
    expect(countsOf(run)).toEqual({});
    // Its event was lost, and nobody looked.
    const missed = paidRun();
    refund(missed, 1, 4_000);
    objectOf(missed, 'refunds').status = 'failed';
    missed.failures.push({ id: 're_1', intent: 'pi_1', at: 5_000 });
    expect(countsOf(missed)).toEqual({ effectWithoutPayment: 1, wrongState: 3 });
    // The total was counted up by our own refunds.
    const counted = paidRun();
    refund(counted, 1, 4_000);
    refund(counted, 2, 3_000, { byHand: 1_500 });
    paymentOf(counted).refundedMinor = 4_000;
    counted.rows.effects.pop();
    expect(countsOf(counted)).toEqual({ wrongState: 2 });
  });

  it('a total that fell and rose again although no refund failed', () => {
    const run = paidRun();
    refund(run, 1, 4_000);
    // A look that read the list before the refund was stored last, and the next one put it right.
    run.rows.effects.push(effect('g1', 'refunded', -4_000), effect('g2', 'refunded', 4_000));
    expect(countsOf(run)).toEqual({ effectWithoutPayment: 1 });
    // One that failed, and an older look brought it back for a moment.
    const failed = paidRun();
    refund(failed, 1, 4_000);
    fail(failed, 1, 5_000);
    expect(countsOf(failed)).toEqual({});
    failed.rows.effects.push(effect('y1', 'refunded', 4_000), effect('y2', 'refunded', -4_000));
    expect(countsOf(failed)).toEqual({ effectWithoutPayment: 1 });
  });

  it('what came back can be given back again, once it is back', () => {
    for (const byHand of [undefined, 1_500]) {
      const again = (failedAt: number): Run => {
        const run = paidRun();
        refund(run, 1, 6_000, byHand === undefined ? {} : { byHand });
        fail(run, 1, failedAt);
        refund(run, 2, 6_000, { looked: byHand !== undefined && failedAt > 2_010 ? 6_000 : 0 });
        return run;
      };
      expect(countsOf(again(1_900)), `${byHand}`).toEqual({});
      // Sent while the other one lived. That one failed afterwards, so the end looks right.
      expect(countsOf(again(2_900)), `${byHand}`).toEqual({ refundedBeyond: 1 });
    }
    // A refund by hand that an earlier look showed counts until it fails.
    const run = paidRun();
    refund(run, 1, 6_000, { byHand: 1_500 });
    refund(run, 2, 2_000, { looked: 6_000 });
    fail(run, 1, 2_500);
    refund(run, 3, 8_000, { looked: 0 });
    expect(countsOf(run)).toEqual({});
    (run.failures[0] as Row).at = 3_500;
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
  });

  it('a refund by hand is taken off a look only when the look showed it alive', () => {
    // Two by hand: the first failed before the look, which showed the second alone.
    const run = paidRun();
    refund(run, 1, 5_000, { byHand: 1_500 });
    fail(run, 1, 1_800);
    refund(run, 2, 6_000, { byHand: 1_900 });
    refund(run, 3, 6_000, { looked: 6_000 });
    expect(countsOf(run)).toEqual({ refundedBeyond: 1 });
    // The second came after the look and failed before the next one.
    const later = paidRun();
    refund(later, 1, 6_000, { byHand: 1_500 });
    refund(later, 2, 2_000, { looked: 6_000 });
    later.hands.push({ id: 're_9', intent: 'pi_1', amountMinor: 5_000, at: 2_500 });
    later.failures.push({ id: 're_9', intent: 'pi_1', at: 2_700 });
    refund(later, 3, 3_000, { looked: 0 });
    expect(countsOf(later)).toEqual({ refundedBeyond: 1 });
    // A call without a look: what had failed when it came in was back.
    const blind = paidRun();
    refund(blind, 1, 6_000, { byHand: 1_500 });
    fail(blind, 1, 1_800);
    refund(blind, 2, 6_000);
    blind.asked = blind.asked.filter((a) => a.op !== 'refunds.list');
    expect(countsOf(blind)).toEqual({});
  });

  it('a second refund for one of our rows may only live when the first failed', () => {
    const run = paidRun();
    refund(run, 1, 1_000);
    refund(run, 2, 1_000);
    const [first, last] = run.books.refunds.map((r) => r.object) as [Row, Row];
    last.metadata = { erp_refund: 'r1' };
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    first.status = 'failed';
    run.failures.push({ id: 're_1', intent: 'pi_1', at: 1_500 });
    const { wrongState } = readingOf(run).found as Record<string, { what: string }[]>;
    expect(wrongState?.map((f) => f.what)).not.toContain('2 refunds at the stand-in for one');
  });
});

describe('an access that was taken away, and an hour that was over', () => {
  const gone = (run: Run): Run => {
    (run.books.accounts[0] as { revoked: boolean }).revoked = true;
    return run;
  };

  it('a payment that was open ends, also with money on its way', () => {
    for (const status of ['open', 'complete']) {
      const run = endedRun();
      objectOf(run, 'sessions').status = status;
      if (status === 'complete') {
        const money = { id: 'pi_1', status: 'processing', amount_received: 0, currency: 'sek' };
        run.books.intents = [{ account: ACCOUNT, object: money }];
        objectOf(run, 'sessions').payment_intent = 'pi_1';
      }
      expect(countsOf(run), status).toEqual({ wrongState: 1 });
      expect(countsOf(gone(run)), status).toEqual({});
      // It does not go on, whatever next look it has.
      Object.assign(paymentOf(run), { state: 'started', expired: false });
      Object.assign(run.rows, { effects: [], tries: ['p1'] });
      expect(countsOf(run), status).toEqual({ wrongState: 1 });
    }
  });

  it('a refund nobody can find out about is told and not judged, on such an account alone', () => {
    const run = paidRun();
    refund(run, 1, 1_000);
    Object.assign(run.rows.refunds[0] as Row, {
      ...{ state: 'asked', providerRefundId: null, errorCode: 'account_closed' },
    });
    run.rows.effects.pop();
    Object.assign(paymentOf(run), { state: 'paid', refundedMinor: 0 });
    // A refund without a next try, the total, its effect and the state.
    expect(countsOf(run)).toEqual({ wrongState: 4 });
    expect(countsOf(gone(run))).toEqual({});
    expect(readingOf(run).shown.refundsOfClosedAccounts).toBe(1);
    (run.rows.refunds[0] as Row).errorCode = 'refund_stuck';
    expect(countsOf(run)).toEqual({ wrongState: 4 });
  });

  it('no page for an address that was first opened after its hour', () => {
    const run = endedRun();
    run.tooLate = ['p1'];
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    run.books.sessions = [];
    paymentOf(run).sessionId = null;
    expect(countsOf(run)).toEqual({});
  });
});

// ---- what may be recorded ----

const value = Object.fromEntries(COUNTS.map((count) => [count, 0]));
const shown = { handAfterTheLook: 3, lookupsForForeignEvents: 4, refundsOfClosedAccounts: 1 };
const enough = () => ({
  ...{ seed: 7, histories: 1_000, lost: 200, givenUp: 0, foreign: 100, races: 100 },
  ...{ waited: 50, differed: 50, accepted: 15, inStripe: 100, failedLater: 20, closings: 60 },
  never: [] as string[],
  kills: Object.fromEntries(KILLS.map((kind) => [kind, 20])) as Record<string, number>,
});

describe('a recording run', () => {
  it('passes with every count at 0, and misses with one that is not', () => {
    const reading = kws20Reading({ value, shown, done: enough() });
    expect(reading).toMatchObject({ value, pass: true });
    expect(reading.detail).toContain('1000 histories (seed 7), 140 kills with SIGKILL');
    for (const count of COUNTS) {
      const missed = kws20Reading({ value: { ...value, [count]: 1 }, shown, done: enough() });
      expect(missed.pass, count).toBe(false);
    }
  });

  it('throws when it did too little of anything', () => {
    const { killsOfAKind } = LEAST;
    const kinds = [
      'waited',
      'differed',
      'accepted',
      'inStripe',
      'failedLater',
      'closings',
    ] as const;
    for (const name of ['histories', 'lost', 'foreign', 'races', ...kinds] as const) {
      const done = { ...enough(), [name]: LEAST[name] - 1 };
      expect(() => kws20Reading({ value, shown, done }), name).toThrow('too small to record');
    }
    for (const kind of KILLS) {
      const done = enough();
      done.kills[kind] = killsOfAKind - 1;
      expect(shortfalls(done)).toEqual([`9 kills at ${kind}, fewer than 10`]);
      delete done.kills[kind];
      expect(() => kws20Reading({ value, shown, done }), kind).toThrow(kind);
    }
    const never = { ...enough(), never: ['a look overtaken by a later one'] };
    expect(() => kws20Reading({ value, shown, done: never })).toThrow(
      'never met: a look overtaken',
    );
    const done = { ...enough(), kills: Object.fromEntries(KILLS.map((kind) => [kind, 14])) };
    expect(shortfalls(done)).toEqual(['98 landed kills, fewer than 100']);
  });

  it('is refused before it starts when it asks for fewer histories', () => {
    expect(() => optionsOf(['--only', 'KWS20', '--histories', '999'])).toThrow('--dry');
    expect(optionsOf(['--histories', '150', '--dry', '--seed', '5'])).toEqual({
      ...{ only: ['KWS20'], gate: false, dry: true, seed: 5, histories: 150 },
    });
    expect(optionsOf(['--only', 'KWS20', '--gate'])).toMatchObject({ gate: true, histories: 1000 });
    expect(() => optionsOf(['--only', 'KWS21'])).toThrow('no KPI KWS21');
    expect(() => optionsOf(['--seed', 'x'])).toThrow('--seed');
    expect(() => optionsOf(['--all'])).toThrow();
  });
});

// ---- the plan ----

describe('the plan of a history', () => {
  const plans = Array.from({ length: 1_000 }, (_, i) => planOf(11, i));

  it('is the same for the same seed and another for another', () => {
    expect(planOf(11, 3)).toEqual(plans[3]);
    expect(planOf(12, 3)).not.toEqual(plans[3]);
    expect(planOf(11, 4)).not.toEqual(plans[3]);
  });

  it('gives each kind of kill the history it needs', () => {
    for (const kind of KILLS) {
      const those = plans.filter((p) => p.kill === kind);
      expect(those.length, kind).toBeGreaterThanOrEqual(28);
      for (const p of those) {
        if (kind.startsWith('session.')) expect(p.opens).toBeGreaterThan(0);
        if (!kind.startsWith('refund.') && !['handler', 'committed'].includes(kind)) continue;
        expect(p.outcome).toBe('paid');
        if (kind.startsWith('refund.')) expect(p.steps[0]).toBe('refunds');
        else expect([p.async, p.fates[0]?.way]).toEqual([false, 'now']);
      }
    }
  });
});

describe('the stories of a plan', () => {
  it('come each in its turn, also in a run of 150, and to a history without a kill', () => {
    const plans = Array.from({ length: 150 }, (_, i) => planOf(11, i));
    const told = plans.flatMap((p) => (p.story === null ? [] : [p.story]));
    expect(new Set(told)).toEqual(new Set(STORIES));
    for (const p of plans) if (p.story !== null) expect(p.kill).toBeNull();
  });

  it('make a recording run large enough', () => {
    const plans = Array.from({ length: 1_000 }, (_, i) => planOf(3, i));
    const count = (is: (p: (typeof plans)[number]) => boolean) => plans.filter(is).length;
    expect(count((p) => p.async && p.opens > 0)).toBeGreaterThan(2 * LEAST.waited);
    expect(count((p) => p.outcome === 'other')).toBeGreaterThan(2 * LEAST.differed);
    const accepts = (p: (typeof plans)[number]) =>
      p.outcome === 'other' && !p.otherCurrency && p.answer === 'accept';
    expect(count(accepts)).toBeGreaterThan(2 * LEAST.accepted);
    expect(count((p) => p.fails !== null)).toBeGreaterThan(2 * LEAST.failedLater);
    for (const p of plans) if (p.answer !== null) expect(Number.isInteger(p.paidMinor)).toBe(true);
  });
});

describe('the environment of the children', () => {
  it('leads to the database of the measurement and holds no key', () => {
    const base = {
      ...{ STRIPE_CONNECT_SECRET_KEY: 'sk_test_x', STRIPE_SECRET_KEY: 'sk_test_x' },
      ...{ RESEND_API_KEY: 're_x', APP_ENV: 'test' },
    };
    const env = paymentsEnv(base, { folder: '/scratch' }) as Record<string, string>;
    const urls = Object.entries(env).filter(([name]) => name.endsWith('_DATABASE_URL'));
    expect(urls).toHaveLength(9);
    for (const [, url] of urls) expect(url.endsWith(`/${DATABASE}`)).toBe(true);
    expect(Object.keys(env).filter((name) => /^(STRIPE|RESEND)_/.test(name))).toEqual([]);
    expect(env.APP_ENV).toBe('test');
    // Else all sign-ins of the run count as one sender's, and the sixth code asked for is a 429.
    expect(env.NODE_ENV).toBe('test');
  });
});

describe('the closings of KWS20', () => {
  const refundOf = (change: Row = {}) => ({
    ...{ id: 'r1', tenantId: TENANT, paymentId: 'p1', commandId: 'c1', amountMinor: 4_000 },
    ...{ state: 'done', providerRefundId: 're_1', errorCode: null, reservedAt: 0, ...change },
  });
  const madeOf = (id: string, status = 'succeeded') => ({
    account: ACCOUNT,
    object: { id, payment_intent: 'pi_1', amount: 4_000, status, metadata: { erp_refund: 'r1' } },
  });
  const closing = (change: Row = {}) => ({
    ...{ tenantId: TENANT, paymentId: 'p1', form: 'workspace closed', ended: true },
    ...{ isDeleted: false, isGone: false, isCancelled: false, ...change },
  });
  /** The counts that are not 0, and what was found of `refundsLost`. */
  function read(refund: Row | null, made: string[], history: Row, change = (_run: Run) => {}) {
    const run = paidRun();
    if (refund) run.rows.refunds.push(refund);
    run.books.refunds.push(...made.map((status, n) => madeOf(`re_${n + 1}`, status)));
    change(run);
    const { value, found } = closingsOf(readingOf, run, [history]);
    return { ...value, what: found[LOST].map((one: Row) => one.what) };
  }

  it('a refund that was asked for and that nobody will make', () => {
    const asked = refundOf({ state: 'asked', providerRefundId: null });
    expect(read(asked, [], closing({ isDeleted: true })).what).toEqual([
      'deleted while it was asked for',
    ]);
    expect(read(asked, [], closing()).what).toEqual(['still asked']);
    expect(read(refundOf(), [], closing({ isDeleted: true })).what).toEqual([
      'done, and no money went back',
    ]);
    expect(
      read(refundOf({ state: 'failed', errorCode: 'refund_failed' }), [], closing()).what,
    ).toEqual(['failed with refund_failed, and nothing refused it']);
    const promise = (run: Run) => {
      run.calls.push({ commandId: 'c9', paymentId: 'p1', status: 200 });
    };
    expect(read(null, [], closing({ isDeleted: true }), promise).what).toEqual([
      'a refund was promised and has no row',
    ]);
    expect(read(null, [], closing({ ended: false })).what).toEqual([
      'the workspace came to no end: workspace closed',
    ]);
  });

  it('what is right counts nothing, also of a deleted workspace', () => {
    expect(read(refundOf(), ['succeeded'], closing({ isDeleted: true }))).toMatchObject({
      ...{ refundsLost: 0, wrongState: 0, paidWithoutEffect: 0, what: [] },
    });
    const cancelled = refundOf({
      ...{ state: 'failed', errorCode: 'cancelled_by_staff', providerRefundId: null },
    });
    expect(read(cancelled, [], closing({ isCancelled: true })).what).toEqual([]);
    expect(read(cancelled, [], closing()).what).toEqual([
      'cancelled, and staff did not ask for that',
    ]);
  });

  it('money that went back twice, or although the row says it did not', () => {
    const twice = read(refundOf(), ['succeeded', 'succeeded'], closing({ isDeleted: true }));
    expect(twice.refundedBeyond).toBe(1);
    const cancelled = refundOf({ state: 'failed', errorCode: 'cancelled_by_staff' });
    const history = { isDeleted: true, isCancelled: true };
    expect(read(cancelled, ['succeeded'], closing(history)).what).toEqual([
      'failed, and its money went back',
    ]);
    // Of an account that is gone nobody here can know it.
    expect(read(cancelled, ['succeeded'], closing({ ...history, isGone: true })).what).toEqual([]);
  });

  it('a refund beside a dispute is refused by the provider; without one it is lost', () => {
    const refused = refundOf({ state: 'failed', errorCode: 'charge_disputed' });
    const dispute = (run: Run) => {
      const object = { id: 'dp_1', payment_intent: 'pi_1', status: 'needs_response' };
      run.books.disputes.push({ account: ACCOUNT, object });
    };
    expect(read(refused, [], closing({ isDeleted: true }), dispute).what).toEqual([]);
    expect(read(refused, [], closing({ isDeleted: true })).what).toHaveLength(1);
  });

  it('each form meets each kind of first refund, and every gap comes in its order', () => {
    const plans = Array.from({ length: CLOSINGS }, (_, i) => closingPlanOf(random, 5, i));
    expect(plans).toEqual(plans.map((_, i) => closingPlanOf(random, 5, i)));
    expect(new Set(plans.map((p) => p.form))).toEqual(new Set(FORMS));
    const plain = plans.filter((p) => !p.isCancelled && !p.isGone);
    for (const form of new Set(plain.map((p) => p.form))) {
      const met = plain.filter((p) => p.form === form).map((p) => p.cut);
      expect(new Set(met)).toEqual(new Set(CUTS));
    }
    for (const { gaps, steps, form } of plans) {
      const at = gaps.map((gap: { at: number }) => gap.at);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at[0]).toBeGreaterThanOrEqual(1);
      expect(at.at(-1)).toBeLessThanOrEqual(steps.length);
      expect(gaps[0]?.what).toBe('close');
      expect(gaps.at(-1)?.what === 'delete').toBe(form.startsWith('workspace deleted'));
    }
  });

  it('reads the rows a deletion took beside those that are there', () => {
    expect(withGone('select * from tenant.payments p, tenant.outbox_v2')).toBe(
      'select * from kpi.payments p, kpi.outbox_v2',
    );
  });
});
