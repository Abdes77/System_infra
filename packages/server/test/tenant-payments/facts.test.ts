// What is true of a payment (steps TWS9S05 and TWS9S13; autobuild/SPEC.md Q45.905): looks at Stripe
// in every order and with repeats end the same, each move happens at most once, and a look that
// began earlier takes nothing back; its refunds (TWS9S07) count once each. No database.
import { describe, expect, it } from 'vitest';
import {
  type MergedFacts,
  mergeFacts,
  type PaymentFacts,
  type RefundFacts,
  stateOf,
} from '../../src/tenant-payments/facts.ts';
import type { PaymentAlarmCode } from '../../src/tenant-payments/rows.ts';
import type {
  DisputeState,
  PaymentSnapshot,
  PaymentState,
  ProviderDispute,
  ProviderRefund,
} from '../../src/tenant-payments/types.ts';

const ID = '0190f200-0000-7000-8000-00000000a001';
const OTHER = '0190f200-0000-7000-8000-00000000a002';
const row = (extra: Partial<PaymentFacts> = {}): PaymentFacts => ({
  id: ID,
  amountMinor: 24_950,
  currency: 'SEK',
  sessionId: 'cs_1',
  intentId: null,
  receivedMinor: 0,
  receivedCurrency: null,
  paid: false,
  waiting: false,
  expired: false,
  refundedMinor: 0,
  refunds: [],
  dispute: null,
  ...extra,
});
const look = (extra: Partial<PaymentSnapshot> = {}): PaymentSnapshot => ({
  sessionId: 'cs_1',
  paymentRef: ID,
  session: 'open',
  paid: false,
  failed: false,
  amountMinor: 24_950,
  currency: 'SEK',
  intentId: null,
  refunds: [],
  disputes: [],
  ...extra,
});
const PAID = { session: 'complete', paid: true, intentId: 'pi_1' } as const;
const DUE = new Date('2026-07-01T23:59:59Z');
const disputes = (...states: DisputeState[]): ProviderDispute[] =>
  states.map((state, i) => ({ id: `du_${i}`, state, dueBy: DUE }));
const disputed = (...states: DisputeState[]) => look({ ...PAID, disputes: disputes(...states) });
/** A look that began later than every one before it. */
const mergeLatest = (facts: PaymentFacts, l: PaymentSnapshot) => mergeFacts(facts, l, true);

/** What a look shows of the payment, and when it began. */
interface Known {
  name: string;
  at: number;
  look: PaymentSnapshot;
  came?: 'ours' | 'other';
  waits?: boolean;
  ended?: boolean;
  back?: number;
  dispute?: DisputeState;
  /** It is about something else: it never counts, wherever it stands and however late it began. */
  foreign?: boolean;
}
const back = (amountMinor: number): ProviderRefund[] => [
  { id: 're_1', refundRef: null, amountMinor, state: 'succeeded' },
];
const OPEN: Known = { name: 'open', at: 0, look: look() };
const WAITS: Known = {
  ...{ name: 'complete, unpaid', at: 1, waits: true },
  look: look({ session: 'complete', intentId: 'pi_1' }),
};
const FOREIGN: Known = {
  ...{ name: 'of another payment', at: 9, foreign: true },
  look: look({ ...PAID, paymentRef: OTHER, disputes: disputes('lost') }),
};

/** Every line of the table of Q45.905 for our sum, as it is seen from the outside. */
const OURS: Known[] = [
  OPEN,
  WAITS,
  {
    ...{ name: 'failed after waiting', at: 2, ended: true },
    look: look({ session: 'complete', failed: true, intentId: 'pi_1' }),
  },
  { name: 'expired', at: 2, ended: true, look: look({ session: 'expired' }) },
  { name: 'paid', at: 3, came: 'ours', look: look(PAID) },
  { name: 'dispute opened', at: 4, came: 'ours', dispute: 'open', look: disputed('open') },
  { name: 'dispute lost', at: 5, came: 'ours', dispute: 'lost', look: disputed('lost') },
  {
    ...{ name: 'dispute won, a part given back', at: 6, came: 'ours', dispute: 'won', back: 1_000 },
    look: look({ ...PAID, disputes: disputes('won'), refunds: back(1_000) }),
  },
  FOREIGN,
];
/** The same when another sum came in. */
const LESS = { ...PAID, amountMinor: 300 };
const OTHERS: Known[] = [
  OPEN,
  WAITS,
  { name: 'expired', at: 2, ended: true, look: look({ session: 'expired' }) },
  { name: 'another sum', at: 3, came: 'other', look: look(LESS) },
  {
    ...{ name: 'disputed', at: 4, came: 'other', dispute: 'open' },
    look: look({ ...LESS, disputes: disputes('open') }),
  },
  {
    ...{ name: 'won, a part given back', at: 5, came: 'other', dispute: 'won', back: 100 },
    look: look({ ...LESS, disputes: disputes('won'), refunds: back(100) }),
  },
  FOREIGN,
];

/** What has to be true after these looks, in whatever order they were stored. */
function endOf(looks: readonly Known[]) {
  const ours = looks.filter((l) => !l.foreign);
  const came = ours.find((l) => l.came)?.came;
  const refunded = Math.max(0, ...ours.map((l) => l.back ?? 0));
  const last = ours.reduce<Known>((late, l) => (l.at > late.at ? l : late), OPEN);
  let state: PaymentState = ours.some((l) => l.waits) ? 'waiting' : 'started';
  if (ours.some((l) => l.ended)) state = 'expired';
  if (came === 'other') state = 'differs';
  if (came === 'ours') state = refunded > 0 ? 'partly_refunded' : 'paid';
  const sum = { ours: 24_950, other: 300, none: 0 }[came ?? 'none'];
  return { state, sum, refunded, dispute: last.dispute ?? null };
}

describe('every sequence of up to five looks', () => {
  for (const [world, looks] of [
    ['our sum', OURS],
    ['another sum', OTHERS],
  ] as const) {
    for (const sessionId of ['cs_1', null]) {
      it(`${world}: ends the same in every order (${sessionId ? 'opened' : 'without a session'})`, () => {
        const wrong: string[] = [];
        let sequences = 0;
        const MOVES = ['paid', 'differs', 'waiting', 'expired'] as const;
        const walk = (facts: PaymentFacts, merged: number, done: string[], path: Known[]) => {
          const names = () => path.map((l) => l.name).join(', ');
          if (path.length > 0) {
            sequences += 1;
            const { receivedMinor: sum, refundedMinor: refunded, dispute } = facts;
            const got = JSON.stringify({ state: stateOf(facts), sum, refunded, dispute });
            const want = JSON.stringify(endOf(path));
            if (got !== want) wrong.push(`${names()}: ${got} and not ${want}`);
          }
          if (path.length === 5) return;
          for (const l of looks) {
            const latest = l.at > merged;
            const { facts: next, became, outcome } = mergeFacts(facts, l.look, latest);
            const after = [...path, l];
            const tell = (what: string) =>
              wrong.push(`${after.map((k) => k.name).join(', ')}: ${what}`);
            if ((l.foreign === true) !== (outcome === 'mismatch')) tell(outcome);
            const now = MOVES.filter((move) => became[move]);
            if (now.length > 1) tell(now.join(' and '));
            const [move] = now;
            if (move !== undefined && done.includes(move)) tell(`${move} again`);
            const over = done.some((d) => d === 'paid' || d === 'differs');
            if (over && (move === 'expired' || move === 'waiting')) tell(`${move} after money`);
            if (became.disputed !== (next.dispute !== facts.dispute)) tell('disputed?');
            if (!latest && became.disputed) tell('an earlier look changed the dispute');
            const at = latest && outcome !== 'mismatch' ? l.at : merged;
            walk(next, at, [...done, ...now], after);
          }
        };
        walk(row({ sessionId }), -1, [], []);
        const n = looks.length;
        expect(sequences).toBe(n + n ** 2 + n ** 3 + n ** 4 + n ** 5);
        expect(wrong.slice(0, 5)).toEqual([]);
      });
    }
  }
});

const NOTHING = {
  ...{ paid: false, differs: false, waiting: false, expired: false },
  ...{ disputed: false, refunded: [] },
};
/** The money of our own sum. */
const CAME_IN = { receivedMinor: 24_950, receivedCurrency: 'SEK', intentId: 'pi_1' } as const;
const refusedWith = (facts: PaymentFacts, alarm: PaymentAlarmCode): MergedFacts => ({
  facts,
  outcome: 'mismatch',
  alarms: [alarm],
  became: NOTHING,
  answerBy: null,
});

describe('a look that is not about this payment', () => {
  it.each<[string, Partial<PaymentFacts>, Partial<PaymentSnapshot>, PaymentAlarmCode]>([
    ['another payment', {}, { ...PAID, paymentRef: OTHER }, 'session_mismatch'],
    ['no payment', {}, { ...PAID, paymentRef: null }, 'session_mismatch'],
    ['no payment, none here', { sessionId: null }, { paymentRef: null }, 'session_mismatch'],
    ['another session', {}, { ...PAID, sessionId: 'cs_2' }, 'session_mismatch'],
    [
      'an open session of another amount, not opened here',
      { sessionId: null },
      { amountMinor: 50 },
      'session_mismatch',
    ],
    [
      'one of another amount whose money is still to come, not opened here',
      { sessionId: null },
      { session: 'complete', amountMinor: 50 },
      'session_mismatch',
    ],
    // It must not end a payment its payer can still pay either.
    [
      'an expired session of another amount, not opened here',
      { sessionId: null },
      { session: 'expired', amountMinor: 50 },
      'session_mismatch',
    ],
  ])('%s: nothing changes, and there is an alarm', (_name, facts, snapshot, alarm) => {
    for (const latest of [true, false]) {
      expect(mergeFacts(row(facts), look(snapshot), latest)).toEqual(
        refusedWith(row(facts), alarm),
      );
    }
  });

  it('one page is paid once: another sum later changes nothing of what was true before', () => {
    const before = row({ ...CAME_IN, paid: true, dispute: 'open' });
    for (const other of [{ amountMinor: 1 }, { currency: 'NOK' }]) {
      expect(mergeLatest(before, look({ ...PAID, ...other }))).toEqual(
        refusedWith(before, 'amount_mismatch'),
      );
    }
  });
});

describe('one look', () => {
  it('takes over the session and the intent of a payment that has none', () => {
    const merged = mergeLatest(row({ sessionId: null }), look(PAID));
    expect(merged.facts).toEqual(row({ ...CAME_IN, paid: true }));
    expect(merged).toMatchObject({ outcome: 'changed', became: { ...NOTHING, paid: true } });
  });

  it.each<[string, Partial<PaymentSnapshot>]>([
    ['less', { amountMinor: 24_949 }],
    ['more', { amountMinor: 24_951 }],
    ['our number in another currency', { currency: 'NOK' }],
  ])('money that is not our sum (%s) differs, also without a session here', (_name, other) => {
    const { amountMinor = 24_950, currency = 'SEK' } = other;
    for (const extra of [{}, { sessionId: null }, { expired: true }, { waiting: true }]) {
      const merged = mergeLatest(row(extra), look({ ...PAID, ...other }));
      expect(merged.facts).toEqual({
        ...row(extra),
        ...{ sessionId: 'cs_1', intentId: 'pi_1', paid: false },
        ...{ receivedMinor: amountMinor, receivedCurrency: currency },
      });
      expect(stateOf(merged.facts)).toBe('differs');
      expect(merged).toMatchObject({ outcome: 'changed', alarms: [] });
      expect(merged.became).toEqual({ ...NOTHING, differs: true });
      const again = mergeLatest(merged.facts, look({ ...PAID, ...other }));
      expect([again.outcome, again.became, again.alarms]).toEqual(['no_change', NOTHING, []]);
    }
  });

  it('a sum that differs and was accepted stays paid', () => {
    const { facts } = mergeLatest(row(), look(LESS));
    const accepted = { ...facts, paid: true };
    expect(stateOf(accepted)).toBe('paid');
    expect(mergeLatest(accepted, look(LESS))).toMatchObject({ outcome: 'no_change' });
  });

  it('of a finished session whose money is still on its way: waiting, once', () => {
    const waits = look({ session: 'complete', intentId: 'pi_1' });
    const merged = mergeLatest(row(), waits);
    expect(stateOf(merged.facts)).toBe('waiting');
    expect(merged).toMatchObject({ outcome: 'changed', became: { ...NOTHING, waiting: true } });
    expect(mergeLatest(merged.facts, waits)).toEqual({
      facts: merged.facts,
      outcome: 'no_change',
      alarms: [],
      became: NOTHING,
      answerBy: null,
    });
    // The money never comes, or it does, also when we had given up.
    const failed = mergeLatest(merged.facts, look({ session: 'complete', failed: true }));
    expect([stateOf(failed.facts), failed.became.expired]).toEqual(['expired', true]);
    const paid = mergeLatest(failed.facts, look(PAID));
    expect([stateOf(paid.facts), paid.became.paid]).toEqual(['paid', true]);
  });

  it('reports paid and disputed together when both are new', () => {
    const merged = mergeLatest(row(), disputed('open'));
    expect(merged.became).toEqual({ ...NOTHING, paid: true, disputed: true });
    expect([stateOf(merged.facts), merged.facts.dispute]).toEqual(['paid', 'open']);
  });
});

describe('the refunds of a look', () => {
  const paidRow = (...refunds: RefundFacts[]) =>
    row({ ...CAME_IN, paid: true, refunds, refundedMinor: sumOf(refunds) });
  const sumOf = (refunds: readonly RefundFacts[]) =>
    refunds.reduce((sum, r) => sum + (r.state === 'succeeded' ? r.amountMinor : 0), 0);
  const own = (extra: Partial<RefundFacts> = {}): RefundFacts => ({
    id: 'r1',
    source: 'own',
    providerRefundId: null,
    amountMinor: 1_000,
    state: 'requested',
    told: false,
    ...extra,
  });
  const seen = (extra: Partial<ProviderRefund> = {}): ProviderRefund => ({
    id: 're_1',
    refundRef: 'r1',
    amountMinor: 1_000,
    state: 'succeeded',
    ...extra,
  });
  const merge = (before: PaymentFacts, ...refunds: ProviderRefund[]) =>
    mergeLatest(before, look({ ...PAID, refunds }));
  const byHand = own({ id: null, source: 'provider', providerRefundId: 're_1' });

  it('settles the one its reference names, once', () => {
    const first = merge(paidRow(own()), seen());
    const settled = own({ providerRefundId: 're_1', state: 'succeeded', told: true });
    expect(first).toMatchObject({
      outcome: 'changed',
      alarms: [],
      became: { refunded: [settled] },
    });
    expect(first.facts).toMatchObject({ refunds: [settled], refundedMinor: 1_000 });
    expect(stateOf(first.facts)).toBe('partly_refunded');
    expect(merge(first.facts, seen())).toEqual({
      facts: first.facts,
      outcome: 'no_change',
      alarms: [],
      became: NOTHING,
      answerBy: null,
    });
  });

  it('goes only forward, in any order of the looks, and tells once', () => {
    const steps = ['pending', 'succeeded', 'failed'] as const;
    for (const one of steps) {
      for (const two of steps) {
        for (const three of steps) {
          let facts = paidRow(own());
          let told = 0;
          for (const state of [one, two, three]) {
            const merged = merge(facts, seen({ state }));
            facts = merged.facts;
            told += merged.became.refunded.length;
          }
          const path = [one, two, three];
          const furthest = steps[Math.max(...path.map((s) => steps.indexOf(s)))];
          expect(
            facts.refunds.map((r) => r.state),
            path.join(),
          ).toEqual([furthest]);
          expect(facts.refundedMinor).toBe(furthest === 'succeeded' ? 1_000 : 0);
          const [ok, bad] = [path.indexOf('succeeded'), path.indexOf('failed')];
          expect(told, path.join()).toBe(ok >= 0 && (bad < 0 || ok < bad) ? 1 : 0);
        }
      }
    }
  });

  it('one the look does not show stays', () => {
    const before = paidRow(own(), own({ id: 'r2', providerRefundId: 're_2', state: 'pending' }));
    expect(merge(before)).toMatchObject({ facts: before, outcome: 'no_change' });
  });

  it('one made by hand is a refund like any other', () => {
    const merged = merge(paidRow(), seen({ refundRef: null, amountMinor: 24_950 }));
    const row1 = { ...byHand, amountMinor: 24_950, state: 'succeeded', told: true };
    expect(merged).toMatchObject({ alarms: [], became: { refunded: [row1] } });
    expect(merged.facts.refunds).toEqual([row1]);
    expect(stateOf(merged.facts)).toBe('refunded');
  });

  it.each<[string, RefundFacts, Partial<ProviderRefund>, boolean]>([
    ['another amount', own(), { amountMinor: 999 }, false],
    ['no refund of this payment', own({ id: 'r2' }), {}, false],
    ['a refund by hand', own({ source: 'provider', providerRefundId: 're_9' }), {}, false],
    ['one that has its refund', own({ providerRefundId: 're_9', state: 'pending' }), {}, true],
    ['one that was given', own({ providerRefundId: 're_9', state: 'succeeded' }), {}, true],
    ['one that was refused', own({ state: 'failed' }), {}, true],
    [
      'one that has its refund; this failed',
      own({ providerRefundId: 're_9' }),
      { state: 'failed' },
      false,
    ],
  ])('a reference that names %s: a refund of its own', (_name, known, extra, double) => {
    const before = paidRow({ ...known, told: known.state === 'succeeded' });
    const merged = merge(before, seen(extra));
    expect(merged.facts.refunds[0]).toBe(before.refunds[0]);
    expect(merged.facts.refunds[1]).toMatchObject({
      id: null,
      source: 'provider',
      providerRefundId: 're_1',
    });
    expect(merged.alarms).toEqual(double ? ['refund_double'] : []);
  });

  it('two with one reference in one look: the second is a double', () => {
    const merged = merge(paidRow(own()), seen(), seen({ id: 're_2' }));
    expect(merged.facts.refunds).toHaveLength(2);
    expect(merged).toMatchObject({ alarms: ['refund_double'], facts: { refundedMinor: 2_000 } });
    expect(merge(merged.facts, seen({ id: 're_2' }), seen())).toMatchObject({ alarms: [] });
  });

  it('returned by the bank: the sum falls, with an alarm, and nothing is told', () => {
    const given = merge(paidRow(own()), seen()).facts;
    const merged = merge(given, seen({ state: 'failed' }));
    expect(merged).toMatchObject({ alarms: ['refund_returned'], became: NOTHING });
    expect(merged.facts.refundedMinor).toBe(0);
    expect(stateOf(merged.facts)).toBe('paid');
  });

  it('more than came in: at most that sum, and an alarm when it becomes more', () => {
    const all = seen({ refundRef: null, amountMinor: 24_950 });
    const more = seen({ id: 're_2', refundRef: null });
    const merged = merge(paidRow(), all, more);
    expect(merged).toMatchObject({ alarms: ['refund_excess'], facts: { refundedMinor: 24_950 } });
    expect(merge(merged.facts, all, more).alarms).toEqual([]);
  });

  it('are not read while nobody paid, nor from a look that is not about this payment', () => {
    const refunds = [seen({ refundRef: null })];
    expect(mergeLatest(row(), look({ refunds })).facts.refunds).toEqual([]);
    const other = mergeLatest(paidRow(), look({ ...PAID, refunds, paymentRef: OTHER }));
    expect(other).toMatchObject({ outcome: 'mismatch', facts: { refunds: [] } });
  });

  it('are told after a payment that is new', () => {
    const merged = mergeLatest(row(), look({ ...PAID, refunds: [seen({ refundRef: null })] }));
    expect(merged.became).toMatchObject({ paid: true, refunded: [{ providerRefundId: 're_1' }] });
  });

  it('of a sum that differs: it differs until all of it was given back, by what came in', () => {
    const given = (amountMinor: number) =>
      mergeLatest(row(), look({ ...LESS, refunds: [seen({ refundRef: null, amountMinor })] }));
    expect([stateOf(given(299).facts), given(299).facts.refundedMinor]).toEqual(['differs', 299]);
    expect([stateOf(given(300).facts), given(300).facts.refundedMinor]).toEqual(['refunded', 300]);
    expect(given(300).became).toMatchObject({ paid: false, differs: true });
    expect(given(301).alarms).toEqual(['refund_excess']);
    expect(given(301).facts.refundedMinor).toBe(300);
  });
});

describe('disputes', () => {
  const after = (...looks: PaymentSnapshot[]) =>
    looks.reduce<MergedFacts>(
      (merged, l) => mergeLatest(merged.facts, l),
      mergeLatest(row(), look(PAID)),
    );

  it('several count as the one that is open, else a lost one, else won', () => {
    expect(after(disputed('won', 'open')).facts.dispute).toBe('open');
    expect(after(disputed('lost', 'open')).facts.dispute).toBe('open');
    expect(after(disputed('won', 'lost')).facts.dispute).toBe('lost');
    expect(after(disputed('won', 'won')).facts.dispute).toBe('won');
  });

  it('can go back in a later look, and never changes the state', () => {
    const way: DisputeState[] = ['open', 'lost', 'won', 'open', 'won', 'lost'];
    let { facts } = after();
    for (const state of way) {
      const merged = mergeLatest(facts, disputed(state));
      expect(merged.became, state).toEqual({ ...NOTHING, disputed: true });
      expect(mergeLatest(merged.facts, disputed(state)).became).toEqual(NOTHING);
      facts = merged.facts;
      expect([stateOf(facts), facts.dispute]).toEqual(['paid', state]);
    }
  });

  it('a look that began earlier changes nothing of it', () => {
    const { facts } = after(disputed('won', 'open'));
    for (const old of [look(PAID), disputed('won'), disputed('lost'), disputed('lost', 'lost')]) {
      expect(mergeFacts(facts, old, false)).toMatchObject({
        facts,
        outcome: 'no_change',
        became: NOTHING,
      });
    }
  });

  it('a look without any does not take it away', () => {
    const { facts } = after(disputed('lost'));
    expect(mergeLatest(facts, look(PAID))).toMatchObject({ facts, outcome: 'no_change' });
  });

  it('the time to answer is the earliest of those that are open, or none', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 6, day));
    const answerBy = (...of: [DisputeState, Date | null][]) =>
      after(
        look({
          ...PAID,
          disputes: of.map(([state, dueBy], i) => ({ id: `du_${i}`, state, dueBy })),
        }),
      ).answerBy;
    expect(answerBy(['open', at(9)], ['open', at(7)], ['won', at(2)])).toEqual(at(7));
    expect(answerBy(['open', null], ['open', at(8)])).toEqual(at(8));
    expect(answerBy(['open', null])).toBeNull();
    expect(answerBy(['lost', at(1)])).toBeNull();
  });
});
