// What a home of tests must be able to do, and what a story is. The stories are the specification of
// every home (memory, platform, tenant): each home connects itself through `StoryHome` and never
// edits a story. A refusal is an error with a `code`: `invalid`, `unknown_kind`, `no_guard`,
// `subject_busy`, `changed_since`, `wrong_state`, `no_apply` or `version_dropped`.
import type {
  Draw,
  Goal,
  Outcome,
  Scope,
  Stage,
  TestInput,
  TestState,
  TestVersion,
} from '@erp/experiments';

/** A test as its home keeps it. Times are ISO 8601 in UTC. */
export interface StoredTest {
  id: string;
  kind: string;
  subject: string;
  name: string;
  state: TestState;
  /** 1 for a new test; every move adds 1, a refused or lost call adds nothing. */
  rev: number;
  /** In the order `a` to `d`. */
  versions: readonly TestVersion[];
  /** In the order of their numbers. */
  stages: readonly Stage[];
  goals: readonly Goal[];
  minDays: number;
  maxDays: number;
  outcome: Outcome | null;
  outcomeCode: string | null;
  startedAt: string | null;
  intakeUntil: string | null;
  endedAt: string | null;
}

/**
 * Every `now` is the time the move is recorded with, exactly; a story also gives one that lies hours
 * or days back. The stories of one home run one after the other, so a switch that a member throws
 * "while `fn` runs" may be a switch of the whole adapter. `fn` never rejects: the story catches the
 * error of the move itself.
 */
export interface StoryHome {
  name: 'memory' | 'platform' | 'tenant';
  scope: Scope;
  /** The stand-in kind of this home, watched by the engine, which passes its own gate. */
  kind: string;
  /** A registered kind without a gate of its own: it can be created, not started. */
  kindWithoutGate: string;
  /** The stand-in kind that watches itself and passes its own gate. */
  kindWatchedByKind: string;
  /** The test id. */
  create(input: TestInput): Promise<string>;
  /** A draft, as a whole. */
  replace(id: string, rev: number, input: TestInput): Promise<void>;
  start(id: string, rev: number, now: Date): Promise<void>;
  /** The stage number. `shares` names every version of the test, a dropped one with 0. */
  setShares(id: string, shares: Stage['shares'], now: Date): Promise<number>;
  stop(id: string, why: { outcome: Outcome; code: string }, now: Date): Promise<void>;
  read(id: string): Promise<StoredTest | null>;
  /** Oldest first: in the order they were written, whatever `now` their moves were given. */
  events(id: string): Promise<readonly { event: string; origin: string }[]>;
  /**
   * While `fn` runs, the process dies after its first write: the second write statement fails and
   * the transaction is lost. A move that needs one statement only dies before its commit.
   */
  killedAfterFirstWrite(fn: () => Promise<unknown>): Promise<void>;
  /**
   * Straight at the stored row, past the store, in the app role a program would have (never the
   * owner). `refused` only when the database refused the change itself, never for a faulty statement.
   */
  tamper(
    id: string,
    what: 'kind' | 'subject' | 'goals' | 'ref' | 'content' | 'event_update' | 'event_delete',
  ): Promise<'refused' | 'changed'>;
  indexRow?(id: string): Promise<{ state: string; outcome: string | null; rev: number } | null>;
  /** While `fn` runs every write of the index row fails. */
  withoutIndex?(fn: () => Promise<unknown>): Promise<void>;
  /** Writes the index rows that are missing or behind. */
  repairIndex?(): Promise<void>;
  /** Writes the index row the way a move does; a lower rev than the row has changes nothing and is no error. */
  putIndexRow?(id: string, state: string, rev: number): Promise<void>;
  /**
   * Draws (newest stage, or `stage`) and notes; `draw` forces another drawn version. `before` is the
   * unit this one was until now (the visitor who became a person), `userId` the person this unit is.
   * Null: not open for new units.
   */
  note?(
    id: string,
    unit: string,
    o?: { stage?: number; draw?: Draw; before?: string; userId?: string },
  ): Promise<Draw | null>;
  unitRow?(
    id: string,
    unit: string,
  ): Promise<(Draw & { counted: boolean; userId: string | null }) | null>;
}

export interface Story {
  id: string;
  group: 'life' | 'index' | 'units';
  title: string;
  /** The homes that do not have this story. */
  not?: readonly StoryHome['name'][];
  run(home: StoryHome): Promise<void>;
}
