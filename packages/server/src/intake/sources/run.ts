// The runner of the sources (docs/design/part-40-sources.md section 4, with the lines V1 to V11 of
// part-40-sources-review.md): the only code between a source and `callConnector`. This file holds
// the contract the kit was written against (packages/server/test/intake/sources/kit.ts); the
// bodies are built in TIMPV1S04, and until then every function fails with one fixed text.
import type { Actor, TenantDb } from '@erp/db';
import type {
  IntakeSource,
  Outcome,
  Paged,
  PageQuery,
  ReadQuery,
  ReadState,
  SourceErrorCode,
  SourceField,
  SourceFile,
  SourceObject,
  SourcePage,
  SourcePipeline,
  SourceUser,
} from './define.ts';

export interface OpenSourceInput {
  connectionId: string;
  /** The source itself, not its key: the kit opens sources that are not registered. */
  source: IntakeSource;
  /** The tenant's feature keys that are on. */
  features: readonly string[];
}

/**
 * One source bound to one connection of one tenant. What the source is given for a question is
 * not part of this type: nobody but the runner can call the vendor through it.
 */
export interface OpenSource {
  /** The key of the source. */
  readonly source: string;
  /** Which of the source's connectors is connected. */
  readonly connector: string;
}

/** Everything a source can be asked but pages of rows: the question and the answer by name. */
export interface SourceQuestions {
  account: {
    query: Record<string, never>;
    answer: { id: string | null; label: string | null };
  };
  objects: { query: PageQuery; answer: Paged<SourceObject> };
  fields: { query: PageQuery & { object: string }; answer: Paged<SourceField> };
  pipelines: { query: PageQuery; answer: Paged<SourcePipeline> };
  users: { query: PageQuery; answer: Paged<SourceUser> };
  files: { query: PageQuery; answer: Paged<SourceFile> };
}

export interface ReadPage {
  /** The page after every check, its text cleaned. */
  page: SourcePage;
  /** Cells of this page cut at `SOURCE_LIMITS.cellChars`. */
  cutCells: number;
}

/** What one read of one object asks for, and where it stands. */
export interface SliceQuery extends Pick<ReadQuery, 'object' | 'fields' | 'params' | 'since'> {
  /** The state the caller saved with the last page; `null` starts the read. */
  state: ReadState | null;
}

/** The time a slice lives by. */
export interface SliceClock {
  now(): Date;
  sleep(ms: number): Promise<void>;
}

export interface SliceOptions {
  /** The time of the slice, everything counted (V4); default 15,000 ms. */
  budgetMs?: number;
  /** Rows and bytes of cells of one object; default `objectRows`, `objectBytes` of SOURCE_LIMITS. */
  limits?: Partial<{ rows: number; bytes: number }>;
  /**
   * Saves the rows of a page and the state after it, both or neither. It is called for a page
   * without rows too, since the state has moved. When it throws, the slice ends with `again` and
   * the state before that page: the same page is read again.
   */
  onPage(page: SourcePage, state: ReadState): Promise<void>;
  /** The real clock by default. */
  clock?: SliceClock;
}

export type SliceCode = SourceErrorCode | 'too_many_rows' | 'too_many_bytes';

/** How a slice ended; `read` is the state to save and to go on from. */
export type SliceResult =
  /** Everything was handed on; `mark` for an object whose changes are read by mark. */
  | { state: 'done'; read: ReadState; mark?: string }
  /** To be called again after this time; `code` when the vendor refused. */
  | { state: 'again'; read: ReadState; afterSeconds: number; code?: SliceCode }
  /** Trying again does not help; what was handed on stays. */
  | { state: 'stopped'; read: ReadState; code: SliceCode };

const notBuilt = (): never => {
  throw new Error('source runner: built in TIMPV1S04');
};

/**
 * Binds a source to a connection of the tenant of `db`. `connection_off` unless the connection
 * exists, is active, is of one of the source's connectors, and every feature it needs is on.
 */
export async function openSource(
  _db: TenantDb,
  _actor: Actor,
  _input: OpenSourceInput,
): Promise<Outcome<OpenSource>> {
  return notBuilt();
}

/**
 * Asks the source one question that is not a page of rows. `not_found` when the source has no such
 * member. The answer is checked and cleaned as a page is.
 */
export async function askSource<K extends keyof SourceQuestions>(
  _open: OpenSource,
  _what: K,
  _q: SourceQuestions[K]['query'],
): Promise<Outcome<SourceQuestions[K]['answer']>> {
  return notBuilt();
}

/**
 * One page of an object, checked against `SOURCE_LIMITS` and the fields given, its text cleaned
 * (V3). What does not hold is `bad_answer`, and so is everything the source throws (V2).
 */
export async function readPage(_open: OpenSource, _q: ReadQuery): Promise<Outcome<ReadPage>> {
  return notBuilt();
}

/**
 * Reads pages of one object and hands each to `onPage` until the object ends, the time is used, the
 * vendor refuses or a limit is reached.
 */
export async function readSlice(
  _open: OpenSource,
  _q: SliceQuery,
  _options: SliceOptions,
): Promise<SliceResult> {
  return notBuilt();
}
