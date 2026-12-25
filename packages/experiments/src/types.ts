// What a test with real visitors, companies or cases is (design part 43, 7.1). In code a test is an
// experiment, because "test" already means a software test.

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [k: string]: Json };

export type Scope = 'platform' | 'tenant';

/** `a` is always the version in use at the start. */
export type VersionKey = 'a' | 'b' | 'c' | 'd';

export interface TestVersion {
  key: VersionKey;
  /** The kind's own id of this version, at most 200 characters. */
  ref: string;
  /** At most 16 KB; never a secret or a person's data. */
  content: Json;
  droppedAt: string | null;
  dropCode: string | null;
}

/** A stretch of time with fixed shares, in parts of 10,000. */
export interface Stage {
  /** 1, 2, 3 … */
  no: number;
  /** ISO, UTC. */
  from: string;
  shares: Readonly<Partial<Record<VersionKey, number>>>;
}

export interface Goal {
  /** For example `revenue_60d`. */
  key: string;
  /** share: 0 or 1 per unit. amount: minor units. rate: tries and hits, delivery `outside` only. */
  measure: 'share' | 'amount' | 'rate';
  better: 'more' | 'less';
  /** Exactly one goal is `winner`; `guard` can only stop; `shown` is only shown. */
  role: 'winner' | 'guard' | 'shown';
  /** Hours after a unit was drawn at which its result is read. */
  afterHours: number;
  baseline: number;
  capMinor: number | null;
  /** Measure `amount` only. */
  uncutCapMinor: number | null;
  /** Measure `amount` only. */
  uncutBaseline: number | null;
  currency: string | null;
  /** For example 0.1. */
  tolerance: number;
}

export type TestState = 'draft' | 'running' | 'waits' | 'watching' | 'ended';

export type Outcome =
  | 'applied'
  | 'returned'
  | 'no_better'
  | 'no_difference'
  | 'undecided'
  | 'broken'
  | 'declined'
  | 'stopped';

export interface TestInput {
  kind: string;
  subject: string;
  name: string;
  /** Creating twice with one key gives the first test. */
  key?: string;
  /** 2 to 4; the first is the one in use. */
  versions: readonly { ref: string; content: Json }[];
  shares: Readonly<Partial<Record<VersionKey, number>>>;
  goals: readonly Goal[];
  minDays: number;
  maxDays: number;
}

export interface OpenTest {
  id: string;
  scope: Scope;
  kind: string;
  subject: string;
  state: 'running' | 'waits' | 'watching';
  delivery: 'drawn' | 'outside';
  watchedBy: 'engine' | 'kind';
  versions: readonly TestVersion[];
  stages: readonly Stage[];
  winner: VersionKey | null;
  intakeUntil: string;
  watchedUntil: string | null;
  limitsRev: number | null;
  returnWanted: string | null;
  rev: number;
  waived: readonly string[];
}

export interface Draw {
  version: VersionKey;
  stage: number;
  share: number;
}

export interface DueUnit {
  unit: string;
  seenAt: string;
  userId: string | null;
  version: VersionKey;
}

export type TestEvent = 'start' | 'decide' | 'apply' | 'decline' | 'finish' | 'return' | 'stop';
