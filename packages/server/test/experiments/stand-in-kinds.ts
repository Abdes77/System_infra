// Stand-in kinds of test: per home one that passes its own gates, one without a gate and one that
// watches itself. No real kind passes a gate, so these let the tests run whole lives.
import type { Goal, Scope } from '@erp/experiments';
import { passGatesForTests } from '../../src/experiments/gates.ts';
import {
  defineTestKind,
  removeTestKindForTests,
  type TestKind,
  testKind,
} from '../../src/experiments/kinds.ts';

const goal = (over: Pick<Goal, 'key' | 'role' | 'better'>): Goal => ({
  measure: 'share',
  afterHours: 24,
  baseline: 0.1,
  capMinor: null,
  uncutCapMinor: null,
  uncutBaseline: null,
  currency: null,
  tolerance: 0.1,
  ...over,
});

function standIn(key: string, scope: Scope, watchedBy: TestKind['watchedBy']): TestKind {
  return {
    key,
    family: 'text',
    scope,
    delivery: 'drawn',
    watchedBy,
    confirmsMissing: false,
    acts: ['show'],
    limits: [],
    goals: () => [
      goal({ key: 'chosen_1d', role: 'winner', better: 'more' }),
      goal({ key: 'complaint_1d', role: 'guard', better: 'less' }),
    ],
    minDays: 1,
    maxDays: 30,
    current: async (_read, subject) => ({ ref: 'current', content: { words: subject } }),
    facts: async (_read, version, act) => ({ ref: version.ref, act }),
  };
}

const platform = standIn('standin.platform', 'platform', 'engine');
const tenant = standIn('standin.tenant', 'tenant', 'engine');
const noGatePlatform = standIn('standin.platform.no_gate', 'platform', 'engine');
const noGateTenant = standIn('standin.tenant.no_gate', 'tenant', 'engine');
const watchedByKindPlatform = standIn('standin.platform.by_kind', 'platform', 'kind');
const watchedByKindTenant = standIn('standin.tenant.by_kind', 'tenant', 'kind');

export function standIns() {
  return {
    platform,
    tenant,
    noGatePlatform,
    noGateTenant,
    watchedByKindPlatform,
    watchedByKindTenant,
  };
}

/** How many callers of this worker use the stand-ins now. */
let users = 0;

/**
 * Defines the stand-ins and opens the gates of those that have one; answers the undo. Many files plant tests of
 * these kinds in one database: a file that runs the step `verdicts` or `due-units` defines a platform kind of its own
 * instead, because the steps work on every open test of a kind their process knows.
 */
export function useStandInKinds(): () => void {
  const all = Object.values(standIns());
  for (const kind of all) if (!testKind(kind.key)) defineTestKind(kind);
  const closers = [platform, tenant, watchedByKindPlatform, watchedByKindTenant].map((kind) =>
    passGatesForTests(kind.key),
  );
  users += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const close of closers) close();
    users -= 1;
    if (users === 0) for (const kind of all) removeTestKindForTests(kind.key);
  };
}
