// What is true of a payment (steps TWS9S05 and TWS9S13; autobuild/SPEC.md Q45.905): looks at Stripe
// in every order and with repeats end the same, each move happens at most once, and a look that
// began earlier takes nothing back; what was given back is Stripe's total from the list of refunds
// that says most (TWS9S17), and says what became of ours (TWS9S14; Q45.907). No database.
import { describe, expect, it } from 'vitest';
import {
  isRefundOf,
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
  refundPending: false,
  refundsListed: 0,
  refundsFailed: 0,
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
  const last = ours.reduce<Known>((late, l) => (l.at > late.at ? l : late), OPEN);
  let state: PaymentState = ours.some((l) => l.waits) ? 'waiting' : 'started';
  if (ours.some((l) => l.ended)) state = 'expired';
  const refunded = last.back ?? 0;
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
            if (!latest && became.refunded !== 0)
              tell('an earlier look changed what was given back');
            if (became.refunded !== next.refundedMinor - facts.refundedMinor) tell('refunded?');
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
  ...{ disputed: false, refunded: 0 },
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

describe('what was given back', () => {
  const own = (extra: Partial<RefundFacts> = {}): RefundFacts => ({
    ...{ id: 'r1', providerRefundId: null, amountMinor: 1_000, state: 'asked' },
    ...extra,
  });
  const seen = (extra: Partial<ProviderRefund> = {}): ProviderRefund => ({
    ...{ id: 're_1', refundRef: 'r1', amountMinor: 1_000, state: 'succeeded' },
    ...extra,
  });
  const byHand = (extra: Partial<ProviderRefund> = {}) => seen({ refundRef: null, ...extra });
  const paidRow = (refundedMinor: number, ...refunds: RefundFacts[]) =>
    row({ ...CAME_IN, paid: true, refunds, refundedMinor });
  const merge = (before: PaymentFacts, ...refunds: ProviderRefund[]) =>
    mergeLatest(before, look({ ...PAID, refunds }));
  const statesOf = (merged: MergedFacts) => merged.facts.refunds.map((r) => r.state);

  it('is the sum of all that did not fail, and the purpose hears the difference, once a look', () => {
    const one = merge(paidRow(0), byHand(), byHand({ id: 're_2', amountMinor: 500 }));
    expect(one.facts).toMatchObject({ refundedMinor: 1_500, refundPending: false, refunds: [] });
    expect(one).toMatchObject({ outcome: 'changed', alarms: [], became: { refunded: 1_500 } });
    expect(stateOf(one.facts)).toBe('partly_refunded');
    const same = merge(one.facts, byHand({ id: 're_2', amountMinor: 500 }), byHand());
    expect([same.outcome, same.became]).toEqual(['no_change', NOTHING]);
    const less = merge(
      one.facts,
      byHand({ state: 'failed' }),
      byHand({ id: 're_2', amountMinor: 500 }),
    );
    expect([less.facts.refundedMinor, less.became.refunded]).toEqual([500, -1_000]);
    const none = merge(paidRow(1_000), byHand({ state: 'failed' }));
    expect([stateOf(none.facts), none.became.refunded]).toEqual(['paid', -1_000]);
    // One came back and another of the same amount was made: nothing changed for the purpose.
    const swapped = merge(paidRow(1_000), byHand({ state: 'failed' }), byHand({ id: 're_2' }));
    expect(swapped.became).toEqual(NOTHING);
  });

  it('counts what a bank still works on, and says that something is under way', () => {
    const { facts, became } = merge(paidRow(0, own()), seen({ state: 'pending' }));
    expect(facts).toMatchObject({ refundedMinor: 1_000, refundPending: true });
    expect([facts.refunds[0]?.state, became.refunded]).toEqual(['done', 1_000]);
    const over = merge(facts, seen());
    expect(over.facts.refundPending).toBe(false);
    expect([over.outcome, over.became]).toEqual(['changed', NOTHING]);
    expect(merge(facts, seen({ state: 'failed' })).facts.refundPending).toBe(false);
  });

  it('comes from a list that says more, with the state of ours, whenever its look began', () => {
    for (const latest of [true, false]) {
      const merged = mergeFacts(paidRow(0, own()), look({ ...PAID, refunds: [seen()] }), latest);
      expect(merged.facts).toMatchObject({ refundedMinor: 1_000, refundsListed: 1 });
      expect([statesOf(merged), merged.became.refunded]).toEqual([['done'], 1_000]);
      const over = mergeFacts(
        merged.facts,
        look({ ...PAID, refunds: [seen({ state: 'failed' })] }),
        latest,
      );
      expect(over.facts).toMatchObject({ refundedMinor: 0, refundsListed: 1, refundsFailed: 1 });
      expect([statesOf(over), over.became.refunded]).toEqual([['failed'], -1_000]);
    }
  });

  it('of two lists that say as much, what a bank still works on is that of the latest look', () => {
    const { facts } = merge(paidRow(0), byHand({ state: 'pending' }));
    const same = look({ ...PAID, refunds: [byHand()] });
    expect(mergeFacts(facts, same, false)).toMatchObject({ facts, outcome: 'no_change' });
    expect(mergeFacts(facts, same, true).facts).toEqual({ ...facts, refundPending: false });
  });

  const failed = { state: 'failed' } as const;
  it.each<[string, RefundFacts[], ProviderRefund[], ProviderRefund[]]>([
    [
      'one by hand is missing',
      [],
      [byHand(), byHand({ id: 're_2', amountMinor: 500 })],
      [byHand()],
    ],
    [
      'one by hand is missing, and the sum is as large',
      [],
      [byHand(failed), byHand({ id: 're_2' })],
      [byHand()],
    ],
    ['one that failed by hand is alive', [], [byHand(failed)], [byHand()]],
    ['one of ours is missing', [own()], [seen(), byHand({ id: 're_2', ...failed })], [byHand()]],
    ['one of ours that failed is alive', [own()], [seen(failed)], [seen()]],
    // It would raise both alarms and say that something is under way.
    [
      'two for one of ours were alive, more than came in',
      [own()],
      [seen(failed), seen({ id: 're_2' }), byHand({ id: 're_3', amountMinor: 24_950, ...failed })],
      [seen(), seen({ id: 're_2' }), byHand({ id: 're_3', amountMinor: 24_950, state: 'pending' })],
    ],
  ])(
    'a list read before the stored one changes nothing, whenever its look began: %s',
    (_name, mine, stored, older) => {
      const before = merge(paidRow(0, ...mine), ...stored).facts;
      for (const latest of [true, false]) {
        const merged = mergeFacts(before, look({ ...PAID, refunds: older }), latest);
        expect(merged).toEqual({
          ...{ facts: before, outcome: 'no_change', alarms: [], became: NOTHING, answerBy: null },
        });
      }
    },
  );

  it('two lists of any history end as the later one has it, in every order of their looks', () => {
    // Each refund is not there yet, alive or failed, and only moves on from the first list to the
    // second; the amounts differ, so that a wrong list shows in the sum.
    const steps = [null, 'succeeded', 'failed'] as const;
    const moves = steps.flatMap((_, from) => steps.slice(from).map((_s, n) => [from, from + n]));
    const at = (states: (number | undefined)[]): ProviderRefund[] =>
      states.flatMap((n, i) => {
        const state = steps[n ?? 0];
        return state ? [byHand({ id: `re_${i}`, amountMinor: 1_000 + 2 ** i, state })] : [];
      });
    const wrong: string[] = [];
    let pairs = 0;
    for (const a of moves) {
      for (const b of moves) {
        for (const c of moves) {
          const [older, newer] = [at([a[0], b[0], c[0]]), at([a[1], b[1], c[1]])];
          const want = merge(paidRow(0), ...newer).facts;
          for (const [one, two] of [
            [older, newer],
            [newer, older],
          ] as const) {
            for (const latest of [true, false]) {
              pairs += 1;
              const first = mergeFacts(paidRow(0), look({ ...PAID, refunds: one }), true).facts;
              const { facts } = mergeFacts(first, look({ ...PAID, refunds: two }), latest);
              if (JSON.stringify(facts) !== JSON.stringify(want)) {
                wrong.push(JSON.stringify({ one, two, latest, facts }));
              }
            }
          }
        }
      }
    }
    expect(pairs).toBe(6 ** 3 * 4);
    expect(wrong.slice(0, 3)).toEqual([]);
  });

  it('settles the one of ours that it names with its amount', () => {
    const others = [own({ id: 'r2' }), own({ id: 'r3', amountMinor: 999 })];
    const list = [seen(), seen({ id: 're_2', refundRef: 'r3' }), byHand({ id: 're_3' })];
    const merged = merge(paidRow(0, own(), ...others), ...list);
    expect(merged.facts.refunds).toEqual([
      own({ providerRefundId: 're_1', state: 'done' }),
      ...others,
    ]);
    expect(merged).toMatchObject({ alarms: [], facts: { refundedMinor: 3_000 } });
    expect(isRefundOf(own(), seen())).toBe(true);
    for (const not of [seen({ amountMinor: 999 }), byHand(), seen({ refundRef: 'r2' })]) {
      expect(isRefundOf(own(), not)).toBe(false);
    }
  });

  it('in any order of the looks one of ours ends as Stripe has it', () => {
    const steps = ['pending', 'succeeded', 'failed'] as const;
    for (const one of steps) {
      for (const two of steps) {
        for (const three of steps) {
          let facts = paidRow(0, own());
          let told = 0;
          const path = [one, two, three];
          for (const state of path) {
            const merged = merge(facts, seen({ state }));
            facts = merged.facts;
            told += merged.became.refunded;
          }
          const failed = path.includes('failed');
          expect(facts.refunds[0]?.state, path.join()).toBe(failed ? 'failed' : 'done');
          expect([facts.refundedMinor, told], path.join()).toEqual(
            Array(2).fill(failed ? 0 : 1_000),
          );
        }
      }
    }
  });

  it('one that was refused here and is alive there is done after all, and one that failed there gets its id', () => {
    const refused = paidRow(0, own({ state: 'failed' }));
    const alive = merge(refused, seen());
    expect(alive.facts.refunds).toEqual([own({ providerRefundId: 're_1', state: 'done' })]);
    expect(alive).toMatchObject({ alarms: [], became: { refunded: 1_000 } });
    const over = merge(refused, seen({ state: 'failed' }));
    expect(over.facts.refunds).toEqual([own({ providerRefundId: 're_1', state: 'failed' })]);
    expect(over.became).toEqual(NOTHING);
  });

  it('a name that was written on the refund of another one of ours, or taken off it, changes nothing', () => {
    const done = own({ providerRefundId: 're_1', state: 'done' });
    const before = { ...paidRow(1_000, done, own({ id: 'r2' })), refundsListed: 1 };
    for (const refundRef of ['r2', null]) {
      expect(merge(before, seen({ refundRef }))).toMatchObject({ facts: before, alarms: [] });
    }
    const failed = merge(before, seen({ refundRef: null, state: 'failed' }));
    expect(statesOf(failed)).toEqual(['failed', 'asked']);
  });

  it.each<[string, RefundFacts, ProviderRefund[], boolean]>([
    ['two that live', own(), [seen({ id: 're_2' }), seen()], true],
    [
      'one beside the one it has',
      own({ providerRefundId: 're_1', state: 'done' }),
      [seen({ id: 're_2' }), seen()],
      true,
    ],
    [
      'one beside one that came back',
      own({ providerRefundId: 're_1', state: 'failed' }),
      [seen({ id: 're_2' }), seen({ state: 'failed' })],
      true,
    ],
    ['a second one that failed', own(), [seen({ id: 're_2', state: 'failed' }), seen()], false],
    ['another amount', own(), [seen({ id: 're_2', amountMinor: 999 }), seen()], false],
  ])(
    'several for one of ours (%s): the alarm only when money left beside it',
    (_name, mine, list, double) => {
      const stored = mine.state === 'done' ? 1_000 : 0;
      const merged = merge(paidRow(stored, mine), ...list);
      expect(merged.alarms).toEqual(double ? ['refund_double'] : []);
      const live = list.filter((r) => r.state !== 'failed');
      expect(merged.facts.refundedMinor).toBe(live.reduce((sum, r) => sum + r.amountMinor, 0));
      if (mine.providerRefundId === null) {
        expect(merged.facts.refunds[0]).toMatchObject({ state: 'done', providerRefundId: 're_1' });
      }
    },
  );

  it('is never more than came in, with an alarm', () => {
    const all = byHand({ amountMinor: 24_950 });
    const merged = merge(paidRow(0), all, byHand({ id: 're_2' }));
    expect(merged).toMatchObject({ alarms: ['refund_excess'], facts: { refundedMinor: 24_950 } });
    expect(merge(paidRow(0), all).alarms).toEqual([]);
  });

  it('is not read while nobody paid, nor from a look that is not about this payment', () => {
    const refunds = [byHand()];
    expect(mergeLatest(row(), look({ refunds })).facts.refundedMinor).toBe(0);
    const other = mergeLatest(paidRow(0, own()), look({ ...PAID, refunds, paymentRef: OTHER }));
    expect(other).toMatchObject({ outcome: 'mismatch', facts: { refundedMinor: 0 } });
    expect(statesOf(other)).toEqual(['asked']);
  });

  it('is told after a payment that is new', () => {
    const merged = mergeLatest(row(), look({ ...PAID, refunds: [byHand()] }));
    expect(merged.became).toMatchObject({ paid: true, refunded: 1_000 });
  });

  it('of a sum that differs: it differs until all of it was given back, by what came in', () => {
    const given = (amountMinor: number) =>
      mergeLatest(row(), look({ ...LESS, refunds: [byHand({ amountMinor })] }));
    expect([stateOf(given(299).facts), given(299).facts.refundedMinor]).toEqual(['differs', 299]);
    expect([stateOf(given(300).facts), given(300).facts.refundedMinor]).toEqual(['refunded', 300]);
    expect(given(300).became).toMatchObject({ paid: false, differs: true });
    expect(given(301).alarms).toEqual(['refund_excess']);
    expect(given(301).facts.refundedMinor).toBe(300);
    // It came back: nobody has decided yet.
    const again = mergeLatest(
      given(300).facts,
      look({ ...LESS, refunds: [byHand({ amountMinor: 300, state: 'failed' })] }),
    );
    expect([stateOf(again.facts), again.became.refunded]).toEqual(['differs', -300]);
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
