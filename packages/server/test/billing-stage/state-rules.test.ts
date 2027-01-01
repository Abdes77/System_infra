// The pure rules of the billing state (docs/design/part-06.md 4.3): what a trial and a read-only
// policy do to the features and limits of the request path, and the features of the lock-exempt
// procedures, computed from the contract's metas.
import { contract, contractToJson, type ProcedureMeta, procedure } from '@erp/api-contract';
import type { BillingState } from '@erp/db';
import { describe, expect, it, vi } from 'vitest';
import {
  applyReadOnly,
  applyTrial,
  LOCK_EXEMPT_FEATURES,
  lockExemptFeaturesOf,
} from '../../src/billing/index.ts';

const base = {
  features: ['ai.chat', 'core', 'domains.custom', 'records.csv'],
  limits: { seats: 5, 'ai.tokens_month': 1_000_000, 'rate.key': 600 },
};
const trial = (over: Partial<BillingState> = {}) => ({
  state: 'trialing' as const,
  trialFeaturesOff: ['domains.custom'],
  trialLimits: { 'ai.tokens_month': 200_000, 'email.external': 0 },
  ...over,
});

describe('applyTrial', () => {
  it('in state trialing removes the offer features and lays its limits over the limits', () => {
    expect(applyTrial(base, trial())).toEqual({
      features: ['ai.chat', 'core', 'records.csv'],
      limits: { seats: 5, 'ai.tokens_month': 200_000, 'rate.key': 600, 'email.external': 0 },
    });
  });

  it('lets a trial limit key win over the seats', () => {
    expect(applyTrial(base, trial({ trialLimits: { seats: 2 } })).limits.seats).toBe(2);
  });

  it('never gives more users than the seats bought, where there are any', () => {
    const offer = trial({ trialLimits: { seats: 4 } });
    const seatsWith = (bought?: number | null) => applyTrial(base, offer, bought).limits.seats;
    expect([seatsWith(2), seatsWith(4), seatsWith(9)]).toEqual([2, 4, 4]);
    // No subscription, or a caller that does not know: the number of the offer.
    expect([seatsWith(null), seatsWith()]).toEqual([4, 4]);
    // An offer without a number of users: what plan and seats gave before.
    expect(applyTrial(base, trial(), 2).limits.seats).toBe(base.limits.seats);
    expect(offer.trialLimits).toEqual({ seats: 4 });
  });

  it('keeps everything for a trial without an offer and in every other state', () => {
    expect(applyTrial(base, trial({ trialFeaturesOff: null, trialLimits: null }))).toEqual(base);
    // As `billing_state` answers them there: with no value of an offer.
    for (const state of ['active', 'past_due', 'restricted', 'shut', 'closed'] as const) {
      const none = { state, trialFeaturesOff: null, trialLimits: null };
      expect(applyTrial(base, trial(none))).toEqual(base);
    }
  });

  it('applies an offer without an end, whose state is `active`, as that of a trial', () => {
    expect(applyTrial(base, trial({ state: 'active' }))).toEqual(applyTrial(base, trial()));
    // A limit without a feature is an offer as well.
    const limit = { state: 'active', trialFeaturesOff: null, trialLimits: { seats: 2 } } as const;
    expect(applyTrial(base, limit)).toEqual({ ...base, limits: { ...base.limits, seats: 2 } });
  });

  it('takes stored limits that are no map for a fault, never for no limits: the guards hold', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const guards = {
      'email.external': 0,
      'ai.tokens_month': 200_000,
      'storage.bytes': 1_073_741_824,
      'rate.key': 60,
    };
    const limitsWith = (stored: unknown) =>
      applyTrial(base, trial({ trialLimits: stored as Record<string, number> })).limits;
    // As the staff API stored them before migration 5984: what staff set is over the guards.
    expect(limitsWith('{"email.external":25,"records.count":7}')).toEqual({
      ...base.limits,
      ...guards,
      'email.external': 25,
      'records.count': 7,
    });
    // A JSON `null` too: the offer is there, since its features are named.
    const damaged = ['', 'text', '[1]', [1], 7, null];
    for (const stored of damaged) {
      expect(limitsWith(stored)).toEqual({ ...base.limits, ...guards });
    }
    expect(log).toHaveBeenCalledTimes(1 + damaged.length);
    expect(log).toHaveBeenCalledWith('platform.not_a_map {"column":"trial_offers.limits"}');
    log.mockRestore();
  });

  it('does not change its input', () => {
    const copy = structuredClone(base);
    applyTrial(copy, trial());
    expect(copy).toEqual(base);
  });
});

describe('applyReadOnly', () => {
  const exempt = ['billing.self_service', 'core'];
  const features = ['ai.chat', 'billing.self_service', 'core', 'records.csv', 'records.search'];

  it('in stage restricted keeps the policy features and the lock-exempt ones', () => {
    const got = applyReadOnly(
      features,
      { stage: 'restricted', readonlyFeatures: ['records.csv'] },
      exempt,
    );
    expect(got).toEqual(['billing.self_service', 'core', 'records.csv']);
  });

  it('keeps core and billing.self_service under an empty list', () => {
    const got = applyReadOnly(features, { stage: 'restricted', readonlyFeatures: [] }, exempt);
    expect(got).toEqual(['billing.self_service', 'core']);
  });

  it('turns nothing on that the tenant does not have', () => {
    const got = applyReadOnly(['core'], { stage: 'restricted', readonlyFeatures: ['ai.chat'] });
    expect(got).toEqual(['core']);
  });

  it('keeps every feature without a list and in every other stage', () => {
    expect(
      applyReadOnly(features, { stage: 'restricted', readonlyFeatures: null }, exempt),
    ).toEqual(features);
    for (const stage of ['ok', 'past_due', 'shut'] as const) {
      expect(applyReadOnly(features, { stage, readonlyFeatures: ['core'] }, exempt)).toEqual(
        features,
      );
    }
  });
});

describe('the features of the lock-exempt procedures', () => {
  it('are those the contract names on a lockExempt procedure, core among them', () => {
    const want = new Set(
      contractToJson(contract)
        .procedures.map((p) => p.meta as unknown as ProcedureMeta)
        .filter((m) => m.lockExempt)
        .map((m) => m.feature),
    );
    expect(LOCK_EXEMPT_FEATURES).toEqual([...want].sort());
    expect(LOCK_EXEMPT_FEATURES).toContain('core');
  });

  it('follow the contract: a lockExempt procedure of another feature adds it', () => {
    const tenant = { scope: 'tenant' } as const;
    const router = {
      me: { get: procedure({ ...tenant, feature: 'core', lockExempt: true, effect: 'read' }) },
      billing: {
        change: procedure({
          ...tenant,
          feature: 'billing.self_service',
          lockExempt: true,
          effect: 'spend',
        }),
      },
      ai: { ask: procedure({ ...tenant, feature: 'ai.chat', effect: 'spend' }) },
    };
    expect(lockExemptFeaturesOf(router)).toEqual(['billing.self_service', 'core']);
  });
});
