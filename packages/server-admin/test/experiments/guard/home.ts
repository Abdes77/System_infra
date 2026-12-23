// What a home of tests must be able to do so that the stories of the guard can be told to it (track TAB3, design
// part 43). A home is one place where tests live: the platform's rows, a tenant's rows, or plain maps in memory.
// The stories know this file and nothing of a home, so whoever connects a home fills these members and leaves the
// stories alone. Every member is a promise, also where a home could answer at once.
//
// A refusal is an error with a `code` (`Refusal`). A call that is refused changes nothing, unless its member says so.
import type {
  Facts,
  FactValue,
  GuardAnswer,
  Key,
  LimitSpec,
  Mode,
  Origin,
  Verdict,
} from '@erp/experiment-rules';

export type HomeName = 'memory' | 'platform' | 'tenant';
export type Family = 'plan' | 'price' | 'offer' | 'text' | 'site' | 'automation';
export type State = 'draft' | 'running' | 'waits' | 'watching' | 'ended';
/** A staff member by a name of the story; the home gives each name one id. */
export type Staff = string;

/** One version. Within one kind a `ref` always has the same facts, so a home may keep the facts by ref. */
export interface Version {
  ref: string;
  /** What the kind says of an act with this version; `'throws'`: the kind's code throws when it is asked. */
  facts: Facts | 'throws';
}
export type Versions = { a: Version; b: Version; c?: Version; d?: Version };
/** Parts of 10,000. */
export type Shares = Partial<Record<Key, number>>;
export type Values = Readonly<Record<string, FactValue>>;

export interface KindSpec {
  family: Family;
  /** Default `engine`: the engine watches the kind, not the kind itself. */
  watchedBy?: 'engine' | 'kind';
  /** Default false: a start with limits without a value needs staff who confirm the amounts. */
  confirmsMissing?: boolean;
  /** The key of the kind whose mode this one uses. */
  follows?: string;
  /** The currencies in use, asked anew each time: a story lets one come into use. Default none. */
  currencies?: () => readonly string[];
  /** The kind's own limits. The stories' limits are all for the act `use`. */
  limits: readonly LimitSpec[];
  /** What is in use, by subject. */
  inUse: Readonly<Record<string, Version>>;
  /**
   * True: the list is saved and confirmed with the suggested value of every limit of staff (per currency in use),
   * for a kind the engine watches also of `ENGINE_LIMITS`. Default false: nobody has saved a list, it is empty.
   */
  complete?: boolean;
}

export interface PlaceOptions {
  state: 'running' | 'waits' | 'watching';
  /** Needed for `waits` and `watching`. */
  winner?: Key;
  /** Default: 9,000 for the winner and 1,000 for `a` while `watching`, else the same for each version and the rest for `a`. */
  shares?: Shares;
  /** Whose test it is; default `staff`. */
  origin?: Origin;
  /** The watcher is silent from the beginning. */
  silent?: boolean;
  /** The codes that stand on the test as waived; default none. */
  waived?: readonly string[];
}

export interface TestRead {
  state: State;
  winner: Key | null;
  /** How it ended: `applied`, `returned`, `stopped`, `declined`, or another outcome of a test. Null while it is open. */
  outcome: string | null;
  code: string | null;
  /** The versions of the test; `dropped` is the code for which it was dropped, or null. */
  versions: Partial<Record<Key, { ref: string; dropped: string | null }>>;
  /** Oldest first. A version without a share is missing or has 0. */
  stages: readonly Shares[];
  /** The revision of the list the test was last checked against. */
  limitsRev: number;
  returnWanted: boolean;
  waived: readonly string[];
}

/** The stories count `dropped` (one per version) and `ended` (one per test); a home may have any others. */
export interface TestEvent {
  what: string;
  version: Key | null;
}

/** What a refused start of a kind with `confirmsMissing` shows, and what staff send back to start it. */
export interface Confirmation {
  codes: readonly string[];
  /** The revision of the draft that was shown: another one after `replace`. It is not the one of the list. */
  rev: number;
  /** For each version of the test the facts its limits look at, under the names of the facts. */
  amounts: Partial<Record<Key, Facts>>;
}

export interface Refusal extends Error, Partial<Confirmation> {
  code: string;
  /** With `in_use_breaks`: each thing in use, or to be used again, that the new list breaks, once. */
  breaks?: readonly { subject: string; ref: string }[];
}

export interface ListGroup {
  /**
   * Saves `values` as the whole list and confirms it. `rev` is the one of `read`, which staff looked at. Tests are not
   * checked against the new list by this call: `recheck` does that.
   */
  save(kind: string, values: Values, by: { rev: number; reason: string }): Promise<void>;
  /** The newest list. `rev` is what `save` compares, whether or not it is also the number a test keeps. */
  read(
    kind: string,
  ): Promise<{ rev: number; values: Values; complete: boolean; missing: readonly string[] }>;
  /** The mode in force. */
  mode(kind: string): Promise<Mode>;
  /** Stores a mode for a kind, or for a family as `family:<family>`. Without `rev`: whatever the newest one is. */
  setMode(kindOrFamily: string, mode: Mode, rev?: number): Promise<void>;
  /** Every saved list, in any order. */
  history(kind: string): Promise<readonly { values: Values; reason: string }[]>;
  /** The ref of what is in use. */
  inUse(kind: string, subject: string): Promise<string>;
  /** Staff change what is in use outside a test. Nothing refuses it, also not an open test. */
  putInUse(kind: string, subject: string, version: Version): Promise<void>;
  /** The code of this process no longer has the kind; its rows stay. */
  unregister(kind: string): Promise<void>;
}

export interface StartGroup {
  /** Answers the id of the test. */
  draft(
    kind: string,
    subject: string,
    versions: Versions,
    shares: Shares,
    origin: Origin,
  ): Promise<string>;
  /** Other versions for a draft. */
  replace(id: string, versions: Versions): Promise<void>;
  start(id: string, by: Origin, confirm?: Confirmation): Promise<void>;
  /** Begins a new stage. */
  shares(id: string, shares: Shares, by: Origin): Promise<void>;
}

export interface Ask {
  kind: string;
  subject: string;
  /** Null: nobody is known for whom the act is done. */
  unit: string | null;
  act: string;
  /** Read now, not up to 10 seconds ago. Only for a home with `hasFresh`. */
  fresh?: boolean;
  /** False: the company does not have the feature. */
  feature?: boolean;
}
/** `a` stands for the version in use also when no test is open. */
export type Answer = Pick<GuardAnswer, 'give' | 'counts' | 'why'>;

export type SwitchScope = 'all' | 'tenant' | { kind: string };

export interface ArmGroup {
  ask(ask: Ask): Promise<Answer>;
  /** The same asks by as many processes, which have all read the test before one of them reports anything. */
  askTogether(asks: readonly Ask[]): Promise<readonly Answer[]>;
  /** A new unit that will be drawn into that version while the test keeps its present stage. In a later one, until it is noted, anywhere. */
  unitFor(id: string, version: Key): Promise<string>;
  /** The version of each row that notes the unit in this test: none, or one. */
  noted(id: string, unit: string): Promise<readonly Key[]>;
  /** `tenant` is asked of no platform home. `all` must not reach the homes that other files are told to. */
  switchOff(scope: SwitchScope, off: boolean): Promise<void>;
  /** The last day of intake is over. */
  endIntake(id: string): Promise<void>;
  /** While `fn` runs, nothing can be read: no test, no list, no switch. What `fn` throws is thrown, else a story passes unseen. */
  unreadable(fn: () => Promise<void>): Promise<void>;
  /** One row for each version and code, summed over the days. */
  touches(id: string): Promise<readonly { version: Key; code: string; count: number }[]>;
  /** While `fn` runs, a touch cannot be reported. What `fn` throws is thrown. */
  reportFails(fn: () => Promise<void>): Promise<void>;
}

export interface ApplyGroup {
  /**
   * Puts a version into use: with `id` the version of that test by its key, else a version without a test. Answers the
   * id of the record. The caller cannot hand over a verdict.
   */
  apply(input: {
    id?: string;
    kind: string;
    subject: string;
    version: Key | Version;
    by: Origin;
  }): Promise<string>;
  /** An undo that is refused leaves a note for staff on the record, and nothing else. */
  undo(applyId: string, by: Origin): Promise<void>;
  /** Staff end an open test. */
  stop(id: string, staff: Staff): Promise<void>;
  /** What the server's own figures say of the test from now on. */
  verdict(id: string, verdict: Verdict): Promise<void>;
  /** Staff decide about a winner that waits: put this version into use, or keep the old one. Nobody else moves such a test. */
  decide(id: string, use: Key | 'keep', staff: Staff): Promise<void>;
  /**
   * What the kind was asked, oldest first; `ref` is what is in use after an `apply` or an `undo`. What a
   * killed transaction asked may be among them.
   */
  calls(
    kind: string,
  ): Promise<readonly { what: 'apply' | 'undo' | 'finish'; subject: string; ref: string }[]>;
  /** The records of what was put into use, in any order, those of placed tests included. */
  records(
    kind: string,
    subject: string,
  ): Promise<readonly { id: string; ref: string; by: Origin; undone: boolean }[]>;
  /**
   * The process dies in `fn` after its first write, before anything else is written. Resolves whether `fn` threw or
   * not, and throws when `fn` wrote nothing. That the watcher confirmed a test is not counted as a write.
   */
  killedAfterFirstWrite(fn: () => Promise<unknown>): Promise<void>;
  /** The same as `killedAfterFirstWrite`, but the first transaction in `fn` that wrote something was committed. */
  killedAfterFirstCommit(fn: () => Promise<unknown>): Promise<void>;
  /** What staff are warned about, read from the rows. */
  told(): Promise<readonly { what: 'undo_refused' | 'worse'; kind: string; subject: string }[]>;
}

export interface WatchGroup {
  /** One round of the clock over the open tests of this home's kinds, and over no others. It confirms them too. */
  tick(): Promise<void>;
  /** While `fn` runs, the figures of a test cannot be read. What `fn` throws is thrown. */
  figuresFail(fn: () => Promise<void>): Promise<void>;
  /** The tenant no longer has the feature. No story after it uses the same tenant: see `tellGuardStories`. */
  loseFeature(): Promise<void>;
}

/**
 * The groups have an order: `list`, `start`, `arm`, `touch`, `apply`, `watch`. A story uses the base members and those
 * of its own and of earlier groups, so a home can be connected group by group (`touch` needs no member of its own).
 */
export interface GuardHome {
  readonly name: HomeName;
  /** Whether a caller can ask for a read made now. */
  readonly hasFresh: boolean;
  /** The home's own clock, in milliseconds. */
  now(): number;
  /**
   * Lets time pass on it, without waiting. Nothing else happens: no tick. A confirmation of the watcher holds for at
   * least a minute.
   */
  pass(ms: number): Promise<void>;
  /** Registers a new kind and answers its key, which nothing else has. */
  kind(spec: KindSpec): Promise<string>;
  /**
   * Puts a test straight into the rows, past every gate and function, and answers its id. It is checked against the
   * newest revision and confirmed by the watcher (unless `silent`). While `watching` the winner is what is in use, and
   * the record that put it there (from `a`, by `origin`) is written too.
   */
  place(kind: string, subject: string, versions: Versions, options: PlaceOptions): Promise<string>;
  /** Ends an open test in the rows. What is in use stays. */
  endPlaced(id: string): Promise<void>;
  /** The open tests of this home's kinds are checked against the newest list. */
  recheck(): Promise<void>;
  /** The watcher confirmed the test now. */
  confirm(id: string): Promise<void>;
  /** The last confirmation has run out. */
  silence(id: string): Promise<void>;
  read(id: string): Promise<TestRead>;
  events(id: string): Promise<readonly TestEvent[]>;

  /**
   * `save` is there for every home. Of the others the stories after the group `list` use `read`, `setMode`, `inUse` and
   * `putInUse`.
   */
  list: Pick<ListGroup, 'save'> & Partial<ListGroup>;
  start?: StartGroup;
  arm?: ArmGroup;
  apply?: ApplyGroup;
  watch?: WatchGroup;
}
