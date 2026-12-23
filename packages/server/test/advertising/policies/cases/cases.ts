// The cases of the advertising rules: their types and their reader. The cases were worked out by hand
// from the spec before there was any code; the code satisfies them, and nobody changes a case to fit it.
// No import from a test runner: the KPI tools read the same files. The amounts of the pace are typed here
// member by member (Q41.1302, TADP-types.md section 2), so that a case holds for whatever the code exports.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  PolicyKey,
  RuleProblem,
  SumEntry,
} from '../../../../src/advertising/policies/types.ts';

export interface BaseCase {
  /** Unique in all files. */
  id: string;
  title: string;
  /** The arithmetic, in numbers. */
  why: string;
  expect: unknown;
}

export interface CaseItem {
  id: string;
  active: boolean;
  dailyMinor: number;
  lastRaiseAt: string | null;
}
export interface CasePace {
  now: string;
  fullDailyMinor: number;
  firstActiveAt: string | null;
  items: CaseItem[];
  sumAgoMinor: number;
  idle: boolean;
}

/** `args` are the arguments of `fn` in their order. */
interface Call<Fn extends string, Args extends unknown[], Answer> extends BaseCase {
  fn: Fn;
  args: Args;
  expect: Answer;
}
type PaceCall =
  | Call<'fullDaily', [{ platform: 'google'; limitMinor: number; today: string }], number>
  | Call<'slowStartUntil', [CasePace], string | null>
  | Call<'mostAccount', [CasePace], number>
  | Call<'mostDaily', [CasePace, id: string], number>
  | Call<'mayRun', [CasePace, { id: string; dailyMinor: number }], boolean>
  | Call<
      'splitLimits',
      [
        {
          totalMinor: number;
          accounts: {
            id: string;
            share: number;
            floorMinor: number;
            lockedMinor: number | null;
          }[];
        },
      ],
      Record<string, number> | null
    >;
/** `step`: the first step that can run it. */
export type PaceCase = PaceCall & { step: 'TADPS04a' | 'TADPS05b' };

export interface PaceStateCase extends BaseCase {
  rows: {
    now: string;
    today: string;
    fullDailyMinor: number;
    firstActiveAt: string | null;
    /** In the order of their ids, and so are the items of the answer. */
    campaigns: {
      id: string;
      ours: boolean;
      active: boolean;
      heldBySafety: boolean;
      dailyMinor: number | null;
      endDay: string | null;
    }[];
    changes: {
      campaignId: string;
      to: { active: boolean } | { dailyMinor: number } | { endDay: string | null };
      state: 'in_flight' | 'applied';
      sentAt: string;
      raise: boolean;
    }[];
    sums: SumEntry[];
  };
  expect: { known: boolean; pace: CasePace; settled: CaseItem[]; runningMinor: number };
}

export type PaceSumsCase =
  | Call<'sumAgo', [SumEntry[], now: string], { sumAgoMinor: number; idle: boolean }>
  | Call<'withSum', [SumEntry[], next: SumEntry, now: string], SumEntry[]>
  | Call<'paceAt', [CasePace, SumEntry[], at: string], CasePace>;

export interface PaceVerdictCase extends BaseCase {
  question: {
    action:
      | { kind: 'budget'; campaignId: string; toMinor: number }
      | { kind: 'start'; campaignId: string }
      | { kind: 'end_day'; campaignId: string; wasPast: boolean }
      | { kind: 'other' };
    basis: 'plan' | 'policy' | 'staff' | 'undo' | 'test' | 'runner' | 'safety';
    presentMinor: number;
    pace: CasePace;
    settled: CaseItem[];
    sums: SumEntry[];
    overtaken: boolean;
    rule: {
      on: boolean;
      ageDays: number;
      set: { decided: number; inForce: number };
      tenantRule: { decided: number | null; inForce: number | null };
    } | null;
  };
  expect:
    | { answer: 'go_on' }
    | { answer: 'waiting'; until: string }
    | { answer: 'refused'; pace: 'raise_too_large' | 'start_too_large'; largestMinor: number }
    | {
        answer: 'cancelled';
        reason: 'rules_off' | 'rules_changed' | 'stale_decision' | 'overtaken';
      };
}

export interface PaceLaunchCase extends BaseCase {
  launch: { pace: CasePace; sums: SumEntry[]; after: { id: string; dailyMinor: number }[] };
  expect: {
    code: 'pace_too_large';
    /** One for each of `after`, in its order. */
    campaigns: { id: string; wantedMinor: number; largestMinor: number }[];
    until: string | null;
  } | null;
}

/** `rule-sets.json` (TADPS02c). `tenant: true` goes to `checkRule`, with `key`. */
export interface RuleSetCase extends BaseCase {
  value: unknown;
  cleared: boolean;
  tenant: boolean;
  key?: PolicyKey;
  expect: RuleProblem[];
}
/** `attacks.json` (TADPS02c). `step`: the step that runs it. */
export interface AttackCase {
  id: string;
  title: string;
  given: string;
  attempt: string;
  expect: string;
  step: string;
}

export interface CaseFiles {
  pace: PaceCase;
  'pace-state': PaceStateCase;
  'pace-sums': PaceSumsCase;
  'pace-verdict': PaceVerdictCase;
  'pace-launch': PaceLaunchCase;
  'rule-sets': RuleSetCase;
  attacks: AttackCase;
}

/** The cases of `<name>.json` in this folder, a fresh copy at each call. An unknown name throws. */
export function cases<Name extends keyof CaseFiles>(name: Name): CaseFiles[Name][];
export function cases<Case extends { id: string }>(name: string): Case[];
export function cases(name: string): unknown[] {
  const file = join(import.meta.dirname, `${name}.json`);
  if (!/^[a-z]+(-[a-z]+)*$/.test(name) || !existsSync(file)) {
    throw new Error(`there is no case file "${name}"`);
  }
  return (JSON.parse(readFileSync(file, 'utf8')) as { cases: unknown[] }).cases;
}

/** One attack by its id. An unknown id throws. */
export function attackCase(id: string): AttackCase {
  const found = cases('attacks').find((c) => c.id === id);
  if (!found) throw new Error(`there is no attack case "${id}"`);
  return found;
}
