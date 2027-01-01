// Stand-in kinds of test: per home one with a limit for each of its acts, which every version keeps,
// one with no limit at all, so that no gate lets it through, and one that watches itself.
import type { LimitSpec } from '@erp/experiment-rules';
import type { Goal, Json, Scope } from '@erp/experiments';
import { version } from '../../../server-admin/test/experiments/stories/input.ts';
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

type InUse = { ref: string; content: Json };
/** What a test file put into use, by subject. */
const inUse = new Map<string, InUse>();

/** Version `a` of `testInput` is in use for every subject, until a test file says another one is. */
export const standInUses = (subject: string, now: InUse): void => void inUse.set(subject, now);

/** Every version keeps it: `facts` says which act was asked for. */
const holds = (act: string): LimitSpec => ({
  code: `${act}_act`,
  kind: 'never',
  act,
  fact: 'act',
  op: 'is',
  value: { fixed: act },
});
const ACTS = ['show', 'use'];

function standIn(
  key: string,
  scope: Scope,
  watchedBy: TestKind['watchedBy'],
  limits: readonly LimitSpec[] = ACTS.map(holds),
): TestKind {
  return {
    key,
    family: 'text',
    scope,
    delivery: 'drawn',
    watchedBy,
    confirmsMissing: false,
    acts: ACTS,
    limits,
    goals: () => [
      goal({ key: 'chosen_1d', role: 'winner', better: 'more' }),
      goal({ key: 'complaint_1d', role: 'guard', better: 'less' }),
    ],
    minDays: 1,
    maxDays: 30,
    current: async (_read, subject) => inUse.get(subject) ?? version('first'),
    facts: async (_read, { ref }, act) => ({ ref, act }),
  };
}

const platform = standIn('standin.platform', 'platform', 'engine');
const tenant = standIn('standin.tenant', 'tenant', 'engine');
const noGatePlatform = standIn('standin.platform.no_gate', 'platform', 'engine', []);
const noGateTenant = standIn('standin.tenant.no_gate', 'tenant', 'engine', []);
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
 * Defines the stand-ins; answers the undo. Many files plant tests of these kinds in one database: a file that runs
 * the step `verdicts` or `due-units` defines a platform kind of its own instead, because the steps work on every open
 * test of a kind their process knows.
 */
export function useStandInKinds(): () => void {
  const all = Object.values(standIns());
  for (const kind of all) if (!testKind(kind.key)) defineTestKind(kind);
  users += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    users -= 1;
    if (users === 0) for (const kind of all) removeTestKindForTests(kind.key);
  };
}
