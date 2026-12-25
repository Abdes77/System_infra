// What a home of proposals must be able to do, and what a story is. The stories are the specification of
// every home (memory, platform, tenant): each home connects itself through `ProposalStoryHome` and never
// edits a story. Each story gets a home of its own, empty and with testing switched on.
import type { Json, Scope, TestState, VersionKey } from '@erp/experiments';
import type { StandIn } from './kinds.ts';

export type ProposalState =
  | 'due'
  | 'asking'
  | 'written'
  | 'refused'
  | 'too_few'
  | 'waits'
  | 'started'
  | 'declined';

/**
 * Where the process of a pass dies. `before_ask`: the proposal says `asking`, no request went out.
 * `after_answer`: the model answered, nothing of it is saved. `after_save`: the proposal is `written`.
 * `after_prepare`: the kind made the version, its ref is not saved. `after_create`: the draft is
 * saved. `after_start`: the start is saved.
 */
export const KILL_POINTS = [
  'before_ask',
  'after_answer',
  'after_save',
  'after_prepare',
  'after_create',
  'after_start',
] as const;
export type KillPoint = (typeof KILL_POINTS)[number];

/** One answer to one request. */
export interface ScriptedAnswer {
  /** What the model hands in, letter by letter: the JSON of `{ content, reason }`, or what it wrote instead. */
  raw: string;
  /**
   * `known`: usage and price are known, together less than a dollar. `no_usage`: nobody says what was
   * used. `no_price`: the usage of a model whose price nobody knows. Default `known`.
   */
  cost?: 'known' | 'no_usage' | 'no_price';
}

/** What a company pays with a version, per seat and month. */
export interface Amount {
  lowMinor: number;
  highMinor: number;
  currency: string;
}
export type Amounts = Readonly<Partial<Record<VersionKey, Amount>>>;

/** A staff member's word: exactly what was shown. */
export interface Confirmation {
  codes: readonly string[];
  /** Of the draft. */
  rev: number;
  amounts: Amounts;
}

export interface ProposalView {
  id: string;
  subject: string;
  state: ProposalState;
  codes: readonly string[];
  /** The AI's own words. */
  reason: string | null;
  testId: string | null;
  /** What staff have to confirm, in `waits`; else null. */
  amounts: Amounts | null;
}

export interface TestView {
  id: string;
  subject: string;
  key: string | null;
  origin: 'ai' | 'staff';
  state: TestState;
  rev: number;
  /** In parts of 10,000, of the newest stage. */
  shares: Readonly<Partial<Record<VersionKey, number>>>;
  versions: readonly { key: VersionKey; ref: string; content: Json }[];
  waived: readonly string[];
}

/** One question to the model about one subject. */
export interface QuestionView {
  subject: string;
  /** Requests that went out: 2 when it was asked again. */
  requests: number;
  /** What it was told of its first answer when it was asked again; else empty. */
  told: string;
}

/**
 * Every `now` is given, whole days on from the one before wherever a tenant's next turn is expected.
 * The reads of a kind are oldest first.
 */
export interface ProposalStoryHome {
  scope: Scope;

  /** Registers the kind in this home under a key of its own, with the staff's list and the figures it names. */
  define(kind: StandIn): Promise<string>;
  /** What the kind wants proposals for, from now on. */
  setSubjects(kind: string, subjects: readonly string[]): Promise<void>;
  /** Puts a version in use. Before that, `inUse` of the stand-in is. */
  use(kind: string, subject: string, version: { ref: string; content: Json }): Promise<void>;
  /**
   * A test that is there already: version `a` in use, `b` with this content. `running` since `at`, or
   * ended `at` it with that outcome.
   */
  plantTest(
    kind: string,
    subject: string,
    test: {
      content: Json;
      origin: 'ai' | 'staff';
      state: 'running' | 'returned' | 'stopped';
      at: Date;
    },
  ): Promise<void>;
  /**
   * What the model answers to the next requests about the subject, one after the other, after what was
   * scripted before. A request without a scripted answer gets a text that is no version.
   */
  script(kind: string, subject: string, answers: readonly ScriptedAnswer[]): Promise<void>;
  /** Switches testing on or off, for all or for one kind; not the AI's own switch. */
  setTesting(on: boolean, kind?: string): Promise<void>;
  /** The most of a month from now on, and what other kinds of the platform cost in the month of `now`. */
  setMonth(month: { most: number; spentByOthers: number }, now: Date): Promise<void>;

  /**
   * One whole pass of the runner: tidying, entering, the daily choice, one question and what follows.
   * A real home calls `runProposalTick`, never a function inside it. `killed`: it died at the point.
   */
  pass(now: Date): Promise<'done' | 'killed'>;
  /** The next pass that comes to `point` dies there; the one after it finds what was saved until then. */
  kill(point: KillPoint): void;

  /** A staff member starts a proposal that waits. A refusal is an error. */
  decide(
    proposalId: string,
    decision: { decision: 'start'; confirm: Confirmation },
    now: Date,
  ): Promise<void>;
  /** A staff member starts the test itself, as any draft. A refusal is an error with a `code`. */
  startTest(testId: string, confirm: Confirmation, now: Date): Promise<void>;

  proposals(kind: string): Promise<readonly ProposalView[]>;
  tests(kind: string): Promise<readonly TestView[]>;
  /** Only questions of which a request went out. */
  questions(kind: string): Promise<readonly QuestionView[]>;
  /** The id of the proposal of every call of `prepare`, in order. */
  prepared(kind: string): Promise<readonly string[]>;
  /** In millionths of a dollar: what the month of `now` cost, all kinds together. */
  monthCost(now: Date): Promise<number>;
  /** The codes of the alerts that are open at `now`. */
  alerts(now: Date): Promise<readonly string[]>;
  close(): Promise<void>;
}

export interface Story {
  id: string;
  title: string;
  /** The homes that do not have this story. */
  not?: readonly Scope[];
  run(home: ProposalStoryHome): Promise<void>;
}
