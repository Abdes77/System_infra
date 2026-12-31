// The public contract of @erp/automations: the types of design part 44 section 7.1, letter for
// letter, and those the design leaves to track TSI0 (sections 5.4 and 5.5; spec Q44.101).

export type PartValue = string | number | boolean | readonly string[];
export type Content = Readonly<Record<string, PartValue>>;

export type PartDef = { key: string; purpose: string } & (
  | { kind: 'text'; maxChars: number; placeholders?: readonly string[] }
  | { kind: 'texts'; maxItems: number; maxChars: number }
  | { kind: 'number'; min: number; max: number; decimals: number }
  | { kind: 'choice'; of: readonly string[] }
  | { kind: 'switch' }
);

export interface LimitDef {
  /** 'price_not_listed' */
  code: string;
  kind: 'never' | 'output' | 'most';
  /** The act it is about: 'send_message'. */
  act: string;
  fact: string;
  op: 'is' | 'in' | 'below' | 'at_most';
  /** Demanded for 'never': how code computes the fact without what the model wrote, and why it cannot change during a run. */
  why?: string;
  /** Fixed in code, or taken from the staff's list by `code`. */
  value: { fixed: PartValue } | { staff: true };
}

export interface FigureDef {
  /** At most four per automation. */
  key: string;
  /** 'share': 0 to 1. 'ratio': against the tenant's own mean before, no currency. */
  type: 'share' | 'ratio' | 'grade';
  better: 'more' | 'less';
  /** Hours after the unit began at which it counts as finished. */
  after: number;
  /** Exactly one figure is the result that names a winner. */
  names?: 'winner';
  /** At least one: `after` at most 72, for tenants as units 720. */
  early?: true;
}

export interface AutomationDef {
  /** ^[a-z]+(\.[a-z_]+)+$ , at most 60 characters. */
  key: string;
  format: number;
  unit: 'case' | 'tenant';
  /** 1 to 24. */
  parts: readonly PartDef[];
  base: Content;
  upgrade?(content: Content, fromFormat: number): Content | null;
  acts: readonly string[];
  limits: readonly LimitDef[];
  /** Reasons for which a run ends quietly and that count against a version. At most two. */
  quietEnds?: readonly string[];
  /** The codes by which this automation says that a version failed: constants, never a value. */
  failureCodes?: readonly string[];
  figures: readonly FigureDef[];
  /** No real trial until staff release it, for the reason named: 'design 41, A21'. */
  needsRelease?: string;
  /** Names with an underscore a text part may mention: its tools, its categories (`service_area`). */
  toolNames?: readonly string[];
}

export interface ContentProblem {
  part: string;
  code: string;
}

export interface StaffLimits {
  rev: number;
  values: Readonly<Record<string, PartValue>>;
  complete: boolean;
}
export interface Act {
  name: string;
  facts: Readonly<Record<string, PartValue>>;
}
export type ActAnswer =
  | { ok: true }
  | { ok: false; code: string; kind: 'never' | 'output' | 'most' | 'fact_missing' | 'unknown_act' };

export interface VersionRow {
  number: number;
  origin: 'code' | 'improver' | 'staff';
  sha256: string;
  format: number;
  content: Content;
  state: VersionState;
  limitsRev: number;
}
export type VersionState =
  | 'written'
  | 'checking'
  | 'refused'
  | 'ready'
  | 'trial'
  | 'in_use'
  | 'kept'
  | 'returned'
  | 'no_better'
  | 'undecided'
  | 'waits_for_staff';
export interface AutomationState {
  inUse: VersionRow | null;
  previous: VersionRow | null;
  trial: null | {
    id: string;
    testId: string;
    stage: 1 | 2 | 3 | 4;
    candidate: VersionRow;
    against: VersionRow;
    watchedUntil: string;
    full: boolean;
    /** Tenants as units: this tenant's place in the order (null: not in it) and how many there are. */
    place: number | null;
    tenants: number | null;
  };
  freeze: boolean;
  base: boolean;
  /** Hashes of versions from code that are `returned`, `refused` or `set_aside`. */
  returnedBases: readonly string[];
  /** The clock of the platform database; no process compares with its own. */
  now: string;
}
export interface Choice {
  /** 0: the base of this process, not registered yet or used as the last resort. */
  number: number;
  content: Content;
  why:
    | 'in_use'
    | 'candidate'
    | 'old_in_trial'
    | 'previous'
    | 'base'
    | 'watch_silent'
    | 'unreadable';
  /** True when the unit was drawn and this is the version of its arm: its failures count for the split. */
  counted: boolean;
}
export interface ChooseInput {
  takesPart: boolean;
  limitsRev: number;
  /** Hash of this process's own base. */
  baseSha256: string;
  /** The arm this unit was drawn for; null when it was not drawn. */
  arm: 'new' | 'old' | null;
  /** Only when `state` is null because it could not be read: the last state read, at most 5 minutes old. */
  remembered: AutomationState | null;
}

export interface Total {
  n: number;
  sum: number;
  squares: number;
}
/** `share`: of the draw; 0.5 for grades, which come in pairs. */
export interface StageTotals {
  share: number;
  new: Total;
  old: Total;
}

export type ReturnCause = 'limit' | 'failures' | 'burst' | 'figure' | 'staff';
export type NextStep =
  | { do: 'stay'; why: 'time' | 'figures' | 'limits_incomplete' | 'frozen' }
  | { do: 'forward'; to: 2 | 3 }
  | { do: 'replace' }
  | { do: 'finish' }
  | {
      do: 'end';
      as: 'no_better' | 'undecided' | 'waits_for_staff';
      why?: 'too_long' | 'too_few_figures';
    };

/** One stage of section 5.5. */
export interface StageRule {
  stage: 1 | 2 | 3 | 4;
  /** Share of new case units on the new version. */
  share: number;
  /** Most units on the new version; 'early': `stageMost`; null: no limit. */
  most: number | 'early' | null;
  /** Least time in hours: unit a case, unit a tenant. */
  hours: number;
  tenantHours: number;
}
/** The totals of one figure in one stage. `nonZero`: only for ratios, how many are not zero. */
export interface FigureStage extends StageTotals {
  stage: 1 | 2 | 3 | 4;
  nonZero?: { new: number; old: number };
}
/** A figure of the trial with its mean from before the trial and its totals, stage by stage. */
export interface FigureFacts extends FigureDef {
  mean: number;
  stages: readonly FigureStage[];
}
/** Tenants as units: a figure with the changes at the end of the present stage. Both lists are empty until the
 * stage's time has passed; then the caller stores them and never hands in later ones (compared three times only).
 * The arm of a tenant is `place < tenantsOnNew(stage, tenants)`, places from 0. A change is `(after - before) / before`.
 * Not handed in: a tenant whose `before` is zero, and tenant number one (placed, not drawn). A tenant that left counts
 * with the worst change (-1 for 'more', +1 for 'less') at the end of the stage in which it left, and has no arm later. */
export interface TenantFigure extends FigureDef {
  new: readonly number[];
  old: readonly number[];
}
/** Different counted case units (`Choice.counted`) of the present stage. */
export interface SplitCount {
  new: number;
  old: number;
}
/** What `shouldReturn` looks at: one version. While a trial is in stage 1 to 3 the caller asks twice: for the
 * candidate with its `stage`, and for the version in use with `stage: null`. In stage 4 it asks once, for the
 * version in use with stage 4; without a trial once, with null. */
export interface ReturnFacts {
  /** Stage of the trial in which this version is the new one; null: this version is on no trial ("later"). */
  stage: 1 | 2 | 3 | 4 | null;
  now: string;
  isBase: boolean; // the version in use is the base
  /** Different units of this version that touched a `never` limit: with a stage since the trial began, with
   * null in the last 24 hours. `code`: the limit touched last. */
  touches: { units: number; tenants: number; code: string } | null;
  /** The new version's share of the draw in this stage (tenants as units: the real one); null with `stage: null`. */
  share: number | null;
  failures: SplitCount;
  most: SplitCount;
  quietEnds: readonly ({ code: string } & SplitCount)[];
  /** Case units; empty when the units are tenants, and with `stage: null`. Empty lists judge nothing here. */
  figures: readonly FigureFacts[];
  /** Tenants as units: every figure of the trial, in every stage; empty when the units are cases. */
  tenantFigures: readonly TenantFigure[];
  /** Different failing units of the version in use in the last 10 minutes, without the tenant with the
   * most unless only one uses the automation; and `burstLeast` as stored. */
  burst: { units: number; least: number | null } | null;
  /** Set when a burst put the version in use there: the time of the last burst. */
  burstPutInUse: { lastBurstAt: string } | null;
  /** Tenants that got the switch `base` by itself for this version within 24 hours, and tenants that
   * used the automation in these 24 hours. */
  switched: { tenants: number; active: number } | null;
}
export interface StageFacts {
  unit: 'case' | 'tenant';
  stage: 1 | 2 | 3 | 4;
  now: string;
  trialSince: string;
  stageSince: string;
  readAt: string | null; // the tick's own clock mark of when it last read the totals
  frozen: boolean;
  /** The draw of this stage is closed because its most is reached: units on the new version, or, for a grade in
   * stage 1, 60 pairs that are there to be graded (the caller counts them; `stageMost` answers 360 for a grade). */
  full: boolean;
  /** Units of this stage that are not finished; graded units or pairs that still wait. */
  unitsOpen: number;
  gradesWaiting: number;
  paidOut: boolean; // the month's amount for AI is used up: no grades come
  limitsComplete: boolean;
  compares: boolean; // false: put in use by staff without a trial
  mode: 'apply' | 'show'; // the AI applies it, or staff see it first
  /** What the test of part 43 names the winner; 'none': no difference; null: not yet. */
  verdict: 'new' | 'old' | 'none' | null;
  figures: readonly FigureFacts[];
  tenantFigures: readonly TenantFigure[];
}
