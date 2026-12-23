// What is true of a payment (step TWS9S05; autobuild/SPEC.md Q45.905): looks at Stripe in every
// order and with repeats end in the state of the furthest one, and `paid` and `expired` become true
// at most once. No database.
import { describe, expect, it } from 'vitest';
import {
  type MergedFacts,
  mergeFacts,
  type PaymentFacts,
  stateOf,
} from '../../src/tenant-payments/facts.ts';
import type {
  PaymentSnapshot,
  PaymentState,
  ProviderDispute,
} from '../../src/tenant-payments/types.ts';

const ID = '0190f200-0000-7000-8000-00000000a001';
const OTHER = '0190f200-0000-7000-8000-00000000a002';
const row = (extra: Partial<PaymentFacts> = {}): PaymentFacts => ({
  id: ID,
  amountMinor: 24_950,
  currency: 'SEK',
  sessionId: 'cs_1',
  intentId: null,
  paid: false,
  expired: false,
  refundedMinor: 0,
  disputeCount: 0,
  disputeState: null,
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
const disputed = (...states: ProviderDispute['state'][]) =>
  look({ ...PAID, disputes: states.map((state, i) => ({ id: `du_${i}`, state })) });

/** The looks, each with how far it is and the state that is true at that point. */
const LOOKS: { name: string; at: number; state: PaymentState | null; look: PaymentSnapshot }[] = [
  { name: 'open', at: 0, state: 'started', look: look() },
  {
    name: 'failed',
    at: 1,
    state: 'expired',
    look: look({ session: 'complete', failed: true, intentId: 'pi_1' }),
  },
  { name: 'expired', at: 1, state: 'expired', look: look({ session: 'expired' }) },
  { name: 'paid', at: 2, state: 'paid', look: look(PAID) },
  { name: 'dispute opened', at: 3, state: 'disputed', look: disputed('open') },
  { name: 'dispute lost', at: 4, state: 'disputed', look: disputed('lost') },
  { name: 'dispute won', at: 5, state: 'paid', look: disputed('won') },
  // Never counts, wherever it stands.
  { name: 'other amount', at: -1, state: null, look: look({ ...PAID, amountMinor: 100 }) },
];

describe('every sequence of up to five looks', () => {
  for (const sessionId of ['cs_1', null]) {
    it(`ends in the state of the furthest one (${sessionId ? 'opened' : 'without a session'})`, () => {
      const wrong: string[] = [];
      let sequences = 0;
      const walk = (
        facts: PaymentFacts,
        furthest: { at: number; state: PaymentState },
        paid: number,
        expired: number,
        names: string[],
      ) => {
        if (names.length > 0) {
          sequences += 1;
          if (stateOf(facts) !== furthest.state) {
            wrong.push(`${names.join(', ')}: ${stateOf(facts)} and not ${furthest.state}`);
          }
        }
        if (names.length === 5) return;
        for (const l of LOOKS) {
          const { facts: next, became, outcome } = mergeFacts(facts, l.look);
          const path = [...names, l.name];
          const mismatch = l.state === null;
          if (mismatch !== (outcome === 'mismatch')) wrong.push(`${path.join(', ')}: ${outcome}`);
          if (became.paid && paid > 0) wrong.push(`${path.join(', ')}: paid again`);
          if (became.expired && expired > 0) wrong.push(`${path.join(', ')}: expired again`);
          if (became.expired && paid > 0) wrong.push(`${path.join(', ')}: expired after paid`);
          if (became.paid !== (next.paid && !facts.paid)) wrong.push(`${path.join(', ')}: paid?`);
          walk(
            next,
            l.state !== null && l.at > furthest.at ? { at: l.at, state: l.state } : furthest,
            paid + Number(became.paid),
            expired + Number(became.expired),
            path,
          );
        }
      };
      walk(row({ sessionId }), { at: 0, state: 'started' }, 0, 0, []);
      expect(sequences).toBe(8 + 8 ** 2 + 8 ** 3 + 8 ** 4 + 8 ** 5);
      expect(wrong.slice(0, 5)).toEqual([]);
    });
  }
});

const NOTHING = { paid: false, expired: false, disputed: false };
const refusedWith = (facts: PaymentFacts, alarm: MergedFacts['alarm']): MergedFacts => ({
  facts,
  outcome: 'mismatch',
  alarm,
  became: NOTHING,
});

describe('a look that is not about this payment', () => {
  it.each<[string, Partial<PaymentFacts>, Partial<PaymentSnapshot>, MergedFacts['alarm']]>([
    ['another payment', {}, { ...PAID, paymentRef: OTHER }, 'session_mismatch'],
    ['no payment', {}, { ...PAID, paymentRef: null }, 'session_mismatch'],
    ['no payment, none here', { sessionId: null }, { paymentRef: null }, 'session_mismatch'],
    ['another session', {}, { ...PAID, sessionId: 'cs_2' }, 'session_mismatch'],
    ['less money', {}, { ...PAID, amountMinor: 24_949 }, 'amount_mismatch'],
    ['more money', {}, { ...PAID, amountMinor: 24_951 }, 'amount_mismatch'],
    ['another currency', {}, { ...PAID, currency: 'NOK' }, 'amount_mismatch'],
    [
      'less money, not opened here',
      { sessionId: null },
      { ...PAID, amountMinor: 50 },
      'amount_mismatch',
    ],
    // It must not end a payment its payer can still pay either.
    [
      'an expired session of another amount, not opened here',
      { sessionId: null },
      { session: 'expired', amountMinor: 50 },
      'session_mismatch',
    ],
  ])('%s: nothing changes, and there is an alarm', (_name, facts, snapshot, alarm) => {
    expect(mergeFacts(row(facts), look(snapshot))).toEqual(refusedWith(row(facts), alarm));
  });

  it('changes nothing of what was true before', () => {
    const before = row({
      ...{ paid: true, intentId: 'pi_1' },
      disputeCount: 1,
      disputeState: 'open',
    });
    expect(mergeFacts(before, look({ ...PAID, amountMinor: 1 }))).toEqual(
      refusedWith(before, 'amount_mismatch'),
    );
  });
});

describe('one look', () => {
  it('takes over the session and the intent of a payment that has none', () => {
    const merged = mergeFacts(row({ sessionId: null }), look(PAID));
    expect(merged.facts).toEqual(row({ paid: true, intentId: 'pi_1' }));
    expect(merged).toMatchObject({ outcome: 'changed', became: { ...NOTHING, paid: true } });
  });

  it('of a finished session whose money is still on its way changes no state', () => {
    const merged = mergeFacts(row(), look({ session: 'complete', intentId: 'pi_1' }));
    expect(stateOf(merged.facts)).toBe('started');
    expect(merged).toMatchObject({ outcome: 'changed', became: NOTHING });
    expect(mergeFacts(merged.facts, look({ session: 'complete', intentId: 'pi_1' }))).toEqual({
      facts: merged.facts,
      outcome: 'no_change',
      alarm: null,
      became: NOTHING,
    });
  });

  it('reports paid and disputed together when both are new', () => {
    const merged = mergeFacts(row(), disputed('open'));
    expect(merged.became).toEqual({ paid: true, expired: false, disputed: true });
    expect(stateOf(merged.facts)).toBe('disputed');
  });

  it('leaves the refunds alone', () => {
    const before = row({ paid: true, intentId: 'pi_1', refundedMinor: 100 });
    const refunds = [
      { id: 're_1', refundRef: null, amountMinor: 24_950, state: 'succeeded' as const },
    ];
    expect(mergeFacts(before, look({ ...PAID, refunds }))).toMatchObject({
      facts: before,
      outcome: 'no_change',
    });
  });
});

describe('several disputes', () => {
  const after = (...looks: PaymentSnapshot[]) =>
    looks.reduce<MergedFacts>(
      (merged, l) => mergeFacts(merged.facts, l),
      mergeFacts(row(), look(PAID)),
    );

  it('hold the money until the last one is won', () => {
    expect(stateOf(after(disputed('won', 'open')).facts)).toBe('disputed');
    expect(stateOf(after(disputed('won', 'lost')).facts)).toBe('disputed');
    expect(stateOf(after(disputed('won', 'won')).facts)).toBe('paid');
  });

  it('a second one is new, and an older look with one takes nothing back', () => {
    const second = after(disputed('won'), disputed('open', 'won'));
    expect(second.became.disputed).toBe(true);
    expect(second.facts).toMatchObject({ disputeCount: 2, disputeState: 'open' });
    expect(mergeFacts(second.facts, disputed('won'))).toMatchObject({
      facts: second.facts,
      outcome: 'no_change',
      became: NOTHING,
    });
    expect(after(disputed('open'), disputed('open', 'open')).became.disputed).toBe(true);
    expect(after(disputed('open'), disputed('lost')).became.disputed).toBe(false);
  });
});
