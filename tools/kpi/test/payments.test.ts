// Tests of KWS20 (tools/kpi/payments.mjs): the reading finds each of its five counts in hand-made
// books and rows, a refund by hand after our look is told and not judged, a recording run that did
// too little throws, and the plan of a history follows from its seed. The measurement itself (the
// database, the stand-in, the processes) is not run here.
import { describe, expect, it } from 'vitest';
import {
  COUNTS,
  DATABASE,
  KILLS,
  kws20Reading,
  LEAST,
  optionsOf,
  paymentsEnv,
  planOf,
  readingOf,
  shortfalls,
} from '../payments.mjs';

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
  >;
  asked: Row[];
  hands: Row[];
  calls: Row[];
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
    hands: [],
    calls: [],
    foreign: { events: [], lookups: [], decoys: [], refunds: [] },
    rows: {
      payments: [
        {
          ...{ id: 'p1', tenantId: TENANT, accountId: ACCOUNT, state: 'paid', alarm: null },
          ...{ amountMinor: 10_000, currency: 'SEK', refundedMinor: 0 },
          ...{ receivedMinor: 10_000, receivedCurrency: 'SEK', dispute: null },
          ...{ sessionId: 'cs_1', intentId: 'pi_1' },
        },
      ],
      refunds: [],
      events: [{ eventId: 'evt_1', paymentId: 'p1' }],
      effects: [effect('e1', 'paid', 10_000)],
      audits: [{ eventId: 'evt_1', paymentId: 'p1' }],
      tries: [],
    },
  };
}
const effect = (id: string, kind: string, amountMinor: number, extra: Row = {}): Row => ({
  ...{ id, kind, amountMinor, tenantId: TENANT, paymentId: 'p1' },
  ...extra,
});
const request = (op: string, extra: Row): Row => ({
  ...{ op, pid: 1, account: ACCOUNT, id: null, intent: null, paymentRef: null, refundRef: null },
  ...{ at: 100, doneAt: 110, handMinor: null },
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
    });
    const from = n * 1_000;
    run.calls.push({ commandId: `c${n}`, paymentId: 'p1', pid: 1, from, until: from + 50 });
    const look = { intent: 'pi_1', at: from + 10, doneAt: from + 20, handMinor: how.looked ?? 0 };
    run.asked.push(request('refunds.list', look));
  } else run.hands.push({ id: `re_${n}`, intent: 'pi_1', amountMinor: amount, at: how.byHand });
  const [payment] = run.rows.payments as [Row];
  const back = run.books.refunds.reduce((sum, r) => sum + (r.object.amount as number), 0);
  const before = payment.refundedMinor as number;
  payment.refundedMinor = Math.min(back, 10_000);
  // The purpose hears by how much the total changed, and nothing when it did not.
  const change = payment.refundedMinor - before;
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
const objectOf = (run: Run, kind: keyof Run['books']) => run.books[kind][0]?.object as Row;

const NONE_CAME = { receivedMinor: 0, receivedCurrency: null };
/** The same payment, whose page ended without money. */
function endedRun(): Run {
  const run = paidRun();
  run.books.intents = [];
  Object.assign(objectOf(run, 'sessions'), { status: 'expired', payment_intent: null });
  Object.assign(paymentOf(run), { state: 'expired', intentId: null, ...NONE_CAME });
  run.rows.effects = [effect('e1', 'expired', 10_000)];
  return run;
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
    expect(countsOf(run)).toEqual({});
    const dispute: Row = { id: 'du_1', payment_intent: 'pi_1', status: 'needs_response' };
    run.books.disputes.push({ account: ACCOUNT, object: dispute });
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    paymentOf(run).dispute = 'open';
    expect(countsOf(run)).toEqual({});
    for (const end of ['lost', 'won']) {
      dispute.status = end;
      expect(countsOf(run), end).toEqual({ wrongState: 1 });
      paymentOf(run).dispute = end;
      expect(countsOf(run), end).toEqual({});
    }
  });

  it('another amount paid: it differs, and has to say what came in', () => {
    const run = paidRun();
    objectOf(run, 'intents').amount_received = 9_900;
    run.rows.effects = [];
    Object.assign(paymentOf(run), { state: 'differs', receivedMinor: 9_900 });
    expect(countsOf(run)).toEqual({});
    paymentOf(run).receivedMinor = 10_000;
    expect(countsOf(run)).toEqual({ wrongState: 1 });
    Object.assign(paymentOf(run), { state: 'started', ...NONE_CAME, alarm: 'amount_mismatch' });
    expect(countsOf(run)).toEqual({ wrongState: 2 });
  });

  it('money on its way: waiting, with a next look or an alarm', () => {
    const run = paidRun();
    objectOf(run, 'intents').status = 'processing';
    run.rows.effects = [];
    Object.assign(paymentOf(run), { state: 'waiting', ...NONE_CAME });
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
      // The state, and what the row says came in.
      expect(countsOf(run)).toEqual({ effectWithoutPayment: 1, wrongState: 2 });
    }
  });

  it('a second effect of one kind, expired after paid, and one with another amount', () => {
    for (const extra of [effect('e2', 'paid', 10_000), effect('e2', 'expired', 10_000)]) {
      const run = paidRun();
      run.rows.effects.push(extra);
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
    paymentOf(run).state = 'started';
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
      ...{ commandId: 'c1', providerRefundId: null },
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

// ---- what may be recorded ----

const value = Object.fromEntries(COUNTS.map((count) => [count, 0]));
const shown = { handAfterTheLook: 3, lookupsForForeignEvents: 4 };
const enough = () => ({
  ...{ seed: 7, histories: 1_000, lost: 200, givenUp: 0, foreign: 100, races: 100 },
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
    for (const name of ['histories', 'lost', 'foreign', 'races'] as const) {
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

describe('the environment of the children', () => {
  it('leads to the database of the measurement and holds no key', () => {
    const base = {
      ...{ STRIPE_CONNECT_SECRET_KEY: 'sk_test_x', STRIPE_SECRET_KEY: 'sk_test_x' },
      ...{ RESEND_API_KEY: 're_x', APP_ENV: 'test' },
    };
    const env = paymentsEnv(base, { folder: '/scratch' }) as Record<string, string>;
    const urls = Object.entries(env).filter(([name]) => name.endsWith('_DATABASE_URL'));
    expect(urls).toHaveLength(7);
    for (const [, url] of urls) expect(url.endsWith(`/${DATABASE}`)).toBe(true);
    expect(Object.keys(env).filter((name) => /^(STRIPE|RESEND)_/.test(name))).toEqual([]);
    expect(env.APP_ENV).toBe('test');
  });
});
