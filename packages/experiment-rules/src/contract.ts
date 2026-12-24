// The types of the contract of @erp/experiment-rules (design part 43, 7.2), with the additions [S1], [S2], [S3],
// [S22] and [S29] of the track's rules. Types only: this file holds no value. All inputs are read only.

export interface Total {
  n: number;
  sum: number;
  squares: number;
  hits: number;
}
/** `shares` are weights in any unit (0.5 or 5000): only their proportion counts, everywhere [S5]. */
export interface StageTotals {
  shares: Partial<Record<Key, number>>;
  totals: Partial<Record<Key, Total>>;
}
export type Key = 'a' | 'b' | 'c' | 'd';
export interface GoalRules {
  measure: 'share' | 'amount' | 'rate';
  better: 'more' | 'less';
  baseline: number;
  tolerance: number;
  uncutBaseline: number | null; // 'amount' only
}
export interface Lead {
  units: number;
  lead: number;
  low: number;
  high: number;
  enough: boolean;
  /** 'amount' only: the lead of the second total. Null without one: then no winner is named. */
  uncutLead: number | null;
}

export interface VerdictInput {
  goal: GoalRules;
  guards: readonly { goal: GoalRules; stages: readonly StageTotals[] }[];
  stages: readonly StageTotals[];
  /** The challengers not dropped yet [S4]. The number at the start, `c`, is the larger of this length and the number of
   *  keys other than `a` with a share above 0 in any of `stages`; while `watching` it is therefore 1. */
  challengers: readonly Key[];
  /** The second total of a winner goal of measure 'amount'. */
  uncut?: readonly StageTotals[];
  /** Counts of a stage at the moments its units reached 200, 400, 800 … */
  drawnCounts: readonly {
    shares: Partial<Record<Key, number>>;
    counts: Partial<Record<Key, number>>;
  }[];
  days: number;
  minDays: number;
  complete: boolean; // complete: no result is still to come
  /** The winner is in use and watched: the winner goal is judged with half the error [S1]. While `watching` the caller
   *  passes only the winner in `challengers`; `stages`, `uncut`, `guards[].stages` and `drawnCounts` hold only stages
   *  begun since the winner came into use; `days` counts from then. Older figures would hide a worse one. */
  watching: boolean;
}
export interface Verdict {
  state: 'too_early' | 'winner' | 'no_better' | 'no_difference' | 'undecided' | 'broken';
  winner: Key | null;
  /** Challengers shown worse, by the winner goal or a guard goal: to be dropped now. `goal` 0 is the winner goal,
   *  `i + 1` is `guards[i]`; a challenger is listed once, with the first goal that shows it worse [S6]. */
  drop: readonly { key: Key; goal: number }[];
  leads: Partial<Record<Key, Lead>>;
  /** The winner's two leads differ by more than the tolerance: `nextMove` then never answers `apply`. */
  leadsDiffer: boolean;
}

/** The input of `forecast` [S22]. */
export interface ForecastInput {
  goal: GoalRules;
  spread: number;
  /** The challenger's share of the units of the two versions compared, the `q` of the lead [S14]. */
  share: number;
  /** The units per day that get one of these two versions [S14]. */
  unitsPerDay: number;
  afterHours: number;
  /** Measure `amount`: share of the values that are not zero, above 0 and at most 1 [S2]. */
  hitShare?: number;
  /** How many challengers the test has, a whole number from 1, default 1 [S29]. */
  challengers?: number;
}

export type FactValue = string | number | boolean | readonly string[];
export type Facts = Readonly<Record<string, FactValue>>;
export interface LimitSpec {
  code: string;
  kind: 'never' | 'most';
  act: string;
  fact: string;
  op: 'is' | 'in' | 'none_of' | 'all_of' | 'below' | 'at_least' | 'at_most';
  value:
    | { fixed: FactValue }
    | {
        staff: true;
        type: 'number' | 'switch' | 'list';
        min?: number;
        max?: number;
        per?: 'currency';
        suggested?: FactValue;
      };
}
export interface StaffLimits {
  rev: number;
  values: Readonly<Record<string, FactValue>>;
  complete: boolean;
}
export type LimitAnswer =
  | { ok: true }
  | { ok: false; code: string; kind: 'never' | 'most' | 'fact_missing' | 'limit_missing' };

export interface GuardInput {
  open: null | {
    state: 'running' | 'waits' | 'watching';
    winner: Key | null;
    returnWanted: boolean;
    dropped: readonly Key[];
    watchedUntil: string;
    limitsRev: number;
  };
  now: string;
  readAt: string; // when test, switch and limits were read
  off: boolean;
  takesPart: boolean;
  limitsRev: number;
  /** Called only when 5.1 reaches a draw; null: intake is over and the unit has no row. */
  draw: () => Key | null;
  /** Asked at most twice: for the version that is due, and when that is refused for `a`, or for the watched winner in use
   *  when `a` was due. For a version in use without staff values, for a challenger with its waived codes. */
  check: (key: Key) => LimitAnswer;
}
export interface GuardAnswer {
  give: Key | 'none';
  /** The version the unit belongs to in the figures: the drawn one, also when another one was given for a refusal. Null: not counted. */
  counts: Key | null;
  why:
    | 'no_test'
    | 'off'
    | 'returning'
    | 'not_taking_part'
    | 'paused'
    | 'dropped'
    | 'refused'
    | 'drawn'
    | 'none_allowed';
  touch: { key: Key; code: string } | null;
}

/** The input of `nextMove` [S3]. */
export interface MoveInput {
  state: 'running' | 'waits' | 'watching';
  /** The newest verdict; null before the first one. */
  verdict: Verdict | null;
  /** The mode of the kind now. */
  mode: 'staff_first' | 'ai_applies';
  /** `limitsComplete` of the kind now. */
  limitsComplete: boolean;
  /** Which version was put into use, and by whom. Null unless `watching`. */
  applied: { by: 'ai' | 'kind' | 'staff'; winner: Key } | null;
  /** Versions dropped already. The stored verdict may be older than a drop. */
  dropped: readonly Key[];
  /** Set when a return is wanted: a `never` limit touched while `watching`, or an undo by staff. A `never` limit touched
   *  while `running` is not reported here: the call that reports the touch drops the version and the test goes on. */
  returnCode: string | null;
  /** Refusals of `most` limits. `acts`: how often that version acted or tried to; where acts are not counted, its units.
   *  Every code named here needs a row for `a` too, also when `a` was never refused (`refused: 0`). */
  refusals: readonly { code: string; key: Key; refused: number; acts: number }[];
  /** All tests, the kind or the tenant are switched off. */
  off: boolean;
  /** ISO times. `since`: when the present state began. */
  now: string;
  since: string;
  /** How long it was switched off since `since`, in milliseconds. That time does not count. */
  offMs: number;
}

/** 5.6. What the tick does with an open test: the answer of `nextMove` [S22]. */
export type Move =
  | { do: 'stay' }
  | { do: 'drop'; key: Key; code: string }
  | { do: 'wait_for_staff'; winner: Key }
  | { do: 'apply'; winner: Key }
  | { do: 'return'; code: string }
  | { do: 'warn'; code: string }
  | {
      do: 'end';
      as: 'applied' | 'no_better' | 'no_difference' | 'undecided' | 'broken' | 'declined';
    };

/** Whether a winner waits for staff or is put into use. */
export type Mode = 'staff_first' | 'ai_applies';
/** Who wants to put a version into use. */
export type Origin = 'ai' | 'kind' | 'staff' | 'watch';
