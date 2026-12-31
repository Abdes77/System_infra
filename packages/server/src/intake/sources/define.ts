// What a source is (docs/design/part-40-sources.md section 4, with the lines V1 to V11 of
// part-40-sources-review.md): the code that reads one platform a customer connected. A source
// holds no tenant data, no connection id and no token (S1): its one ability is `ctx.call`, bound to
// one connection and to the read operations it names here. This module holds the types, the limits
// and the registry; `index.ts` registers the built-in sources.
import { FEATURE_KEYS, type FeatureKey, type Json, type JsonObject } from '@erp/config';
import type { SourceTable } from '@erp/intake';
import { getConnector } from '../../connectors/registry.ts';

/** Every number a source and its runner are held to. */
export const SOURCE_LIMITS = {
  /** Rows of one page; also the largest `pace.pageSize`. */
  pageRows: 1_000,
  /** Columns of a table. */
  columns: 500,
  /** Fields of an object (V11). */
  fields: 500,
  /** Characters of an object key (V11). */
  objectKeyChars: 200,
  /** Characters of a cursor and of a mark, each (V7). */
  cursorChars: 65_536,
  markChars: 65_536,
  /** Characters of a cell; a longer one is cut and counted. */
  cellChars: 100_000,
  /** Bytes of one answer of the vendor: the `policy.maxResponseBytes` of every read operation. */
  answerBytes: 4_194_304,
  /** Rows, and bytes of cells, of one object. */
  objectRows: 250_000,
  objectBytes: 524_288_000,
  /** The longest `waitMs` of a page: a day (V11). */
  waitMs: 86_400_000,
  /** The largest `pace.maxCalls`, `pace.minIntervalMs` and `pace.timeoutMs`. */
  maxCalls: 4,
  minIntervalMs: 60_000,
  timeoutMs: 15_000,
  /** The largest `pace.maxCalls` times `pace.timeoutMs`: the worst case of one page (V4). */
  pageMs: 12_000,
  /** The time of one slice, everything counted (V4). */
  sliceMs: 15_000,
} as const;

export type SourceErrorCode =
  | 'signed_out'
  | 'not_allowed'
  | 'not_found'
  | 'rate_limited'
  | 'quota_spent'
  | 'unavailable'
  | 'cursor_expired'
  | 'too_large'
  | 'bad_answer'
  | 'connection_off'
  | 'refused';

/**
 * A vendor's text never appears in a code, an error or a log. `waitMs`, from `askSource` alone: how
 * long the vendor asked to wait with its refusal, more than 0 and at most `SOURCE_LIMITS.waitMs`.
 */
export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; code: SourceErrorCode; waitMs?: number };

/**
 * The answer of `ctx.call` (V1): a failure keeps the vendor's HTTP status when there was one, so a
 * source can give it another code (a 400 on a used cursor is `cursor_expired`).
 */
export type CallOutcome =
  | { ok: true; value: Record<string, Json> }
  | { ok: false; code: SourceErrorCode; status?: number };

/** Something a person must add before the source can read, such as the links of sheets. */
export interface SourceParam {
  name: string;
  /** Catalog key (namespace `connectors`). */
  labelKey: string;
  type: 'text_list';
  required: boolean;
  max: number;
}

export interface SourceContext {
  /** Calls one of the source's `operations`; any other name is refused without a call. */
  call(operation: string, input: JsonObject): Promise<CallOutcome>;
  /** Which of the source's `connectors` is connected. */
  connector: string;
  now: Date;
}

export interface PageQuery {
  /** `null`: the first page. */
  cursor: string | null;
  params: Record<string, string[]>;
}

export interface ReadQuery extends PageQuery {
  object: string;
  /** The saved answer of `fields` (`joinFields`): the columns, in this order. */
  fields: readonly SourceField[];
  /** Rows wanted; the runner lowers it after `too_large`. */
  size: number;
  /** `null`: everything. */
  since: { at: string; mark?: string } | null;
}

/** Something left out or changed, counted (V8): codes and keys only, never a vendor's text. */
export interface SourceNotice {
  code: string;
  object?: string;
  column?: string;
  count: number;
}

export interface Paged<T> {
  items: T[];
  /** `null`: the last page. */
  cursor: string | null;
  notices?: SourceNotice[];
}

export interface SourceObject {
  /** At most `SOURCE_LIMITS.objectKeyChars` characters. */
  key: string;
  label: string;
  /** The key of the field that holds the vendor's id. */
  idField: string;
  /** When the vendor tells it cheaply. */
  count: number | null;
  /**
   * How `since` is answered. 'since': the vendor filters by time. 'mark': the vendor gives a token
   * at the end of a read; an expired one is `cursor_expired`. 'full': the vendor cannot filter, so
   * everything is read and the caller compares `changedAt`.
   */
  changes: 'since' | 'mark' | 'full';
}

export interface SourceField {
  key: string;
  /** Unique in the object (`joinFields`): the vendor's key, or the label of a custom field (S10). */
  column: string;
  label: string;
  custom: boolean;
  type:
    | 'text'
    | 'longText'
    | 'number'
    | 'money'
    | 'currency'
    | 'date'
    | 'dateTime'
    | 'boolean'
    | 'email'
    | 'phone'
    | 'url'
    | 'choice'
    | 'multiChoice'
    | 'reference'
    | 'user'
    | 'other';
  /** A `|` inside a label is written `/`, as in the cell (`choiceCell`). */
  options?: { value: string; label: string }[];
  /** An object key. */
  refersTo?: string;
}

export interface SourcePage {
  /** `name` is the object key, `columns` are the columns of the fields. */
  table: SourceTable;
  /** One per row, never empty. */
  ids: string[];
  /** One per row, ISO 8601 in UTC (`isoTime`). */
  changedAt: (string | null)[];
  /** Ids the vendor says are gone. A page may hold these only; it then still counts in `emptyInAll`. */
  deleted?: string[];
  /** `null`: the last page. */
  cursor: string | null;
  /** Last page only, for `changes: 'mark'`. */
  mark?: string;
  /**
   * How long to wait before the next page, at most `SOURCE_LIMITS.waitMs`. An operation that sees
   * little is left of a limit returns its rows with it, never an error in their place (V11).
   */
  waitMs?: number;
  notices?: SourceNotice[];
}

export interface SourcePipeline {
  id: string;
  label: string;
  /** The object and the field of it that hold the pipeline. */
  object: string;
  field: string;
  stages: {
    id: string;
    label: string;
    order: number;
    outcome: 'open' | 'won' | 'lost' | null;
  }[];
}

export interface SourceUser {
  id: string;
  name: string;
  email: string | null;
  active: boolean;
  role: string | null;
}

export interface SourceFile {
  id: string;
  name: string;
  size: number | null;
  object: string;
  recordId: string;
}

export interface IntakeSource {
  /** `^[a-z][a-z0-9_]{0,39}$` */
  key: string;
  /** `intake.<key>` */
  feature: FeatureKey;
  /** Connector keys it can read through; a connector belongs to one source only (V11). */
  connectors: readonly string[];
  kind: 'crm' | 'field_service' | 'address_book' | 'sheet';
  /** The `import_*` operations it may call; each of its connectors has them all. */
  operations: readonly string[];
  params: readonly SourceParam[];
  pace: {
    /** The smallest time between two calls. */
    minIntervalMs: number;
    /** Rows asked for in a page, before any lowering. */
    pageSize: number;
    /** Calls one question may take. */
    maxCalls: number;
    /** The largest `policy.timeoutMs` the `build` of any of its operations returns. */
    timeoutMs: number;
  };
  /** Which account at the vendor the connection reads (V6); `null` where the vendor has none. */
  account(ctx: SourceContext): Promise<Outcome<{ id: string | null; label: string | null }>>;
  objects(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceObject>>>;
  fields(
    ctx: SourceContext,
    q: PageQuery & { object: string },
  ): Promise<Outcome<Paged<SourceField>>>;
  read(ctx: SourceContext, q: ReadQuery): Promise<Outcome<SourcePage>>;
  pipelines?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourcePipeline>>>;
  users?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceUser>>>;
  files?(ctx: SourceContext, q: PageQuery): Promise<Outcome<Paged<SourceFile>>>;
  /** The bytes of one file (TIMPF). */
  file?(ctx: SourceContext, q: { id: string }): Promise<Outcome<{ bytes: Uint8Array }>>;
}

/** Where the read of one object stands: plain JSON the caller stores between two slices. */
export interface ReadState {
  /** The cursor of the next page; `null` before the first page and after the last. */
  cursor: string | null;
  /** The last page was handed on: nothing is left to read. */
  done: boolean;
  /** The mark of the last page. */
  mark: string | null;
  /** No call before this time (ISO, UTC). */
  notBefore: string | null;
  /** Rows to ask for: `pace.pageSize`, lowered after `too_large`. */
  size: number;
  /** What was handed on so far, held against `objectRows` and `objectBytes`. */
  rows: number;
  bytes: number;
  /** Cells cut at `cellChars`. */
  cutCells: number;
  /** Pages in a row with neither rows nor deleted ids. */
  emptyPages: number;
  /**
   * Pages without rows in the whole read, those with deleted ids only among them; not there before
   * the first one.
   */
  emptyInAll?: number;
  /** The refusals since the last page that worked (`nextWait`); `timeouts` counts those in a row. */
  refusals: { tries: number; firstRefusedAt: string; timeouts: number } | null;
  /**
   * What the vendor made this read wait so far (`waitMs`, and after refusals), in milliseconds; not
   * there before the first such wait, nor once the read has stopped.
   */
  waitedMs?: number;
}

const registry = new Map<string, IntakeSource>();

const KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** The operations a source may call (S11); the runner lets no other through either. */
export const READ_OPERATION = /^import_[a-z0-9_]+$/;

const within = (value: unknown, min: number, max: number): boolean =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** Registers a source at module load; its connectors must be registered before. */
export function defineIntakeSource(source: IntakeSource): IntakeSource {
  const refuse = (why: string): never => {
    throw new TypeError(`defineIntakeSource: ${String(source.key)} ${why}`);
  };
  if (typeof source.key !== 'string' || !KEY.test(source.key)) refuse('is not a valid key');
  if (registry.has(source.key)) refuse('is a repeated key');
  if (!(FEATURE_KEYS as readonly string[]).includes(source.feature)) {
    refuse(`names an unknown feature key ${source.feature}`);
  }
  for (const operation of source.operations) {
    if (!READ_OPERATION.test(operation)) refuse(`lists ${operation}, which is not import_*`);
  }
  if (source.connectors.length === 0) refuse('names no connector');
  for (const key of source.connectors) {
    const connector = getConnector(key);
    if (connector === undefined) {
      refuse(`names an unknown connector ${key}`);
      continue;
    }
    // A project finds its source through the connector of its connection.
    const owner = [...registry.values()].find((s) => s.connectors.includes(key));
    if (owner !== undefined) refuse(`names the connector ${key} of the source ${owner.key}`);
    for (const operation of source.operations) {
      if (!connector.operations.some((op) => op.key === operation)) {
        refuse(`lists ${operation}, which the connector ${key} lacks`);
      }
    }
  }
  const { pageSize, maxCalls, minIntervalMs, timeoutMs } = source.pace;
  const L = SOURCE_LIMITS;
  if (!within(pageSize, 1, L.pageRows)) refuse(`pace.pageSize is not 1 to ${L.pageRows}`);
  if (!within(maxCalls, 1, L.maxCalls)) refuse(`pace.maxCalls is not 1 to ${L.maxCalls}`);
  if (!within(minIntervalMs, 0, L.minIntervalMs)) {
    refuse(`pace.minIntervalMs is not 0 to ${L.minIntervalMs}`);
  }
  if (!within(timeoutMs, 1, L.timeoutMs)) refuse(`pace.timeoutMs is not 1 to ${L.timeoutMs}`);
  if (maxCalls * timeoutMs > L.pageMs) {
    refuse(`pace.maxCalls times pace.timeoutMs is above ${L.pageMs}`);
  }
  registry.set(source.key, source);
  return source;
}

/** The registered sources, in registration order. */
export function intakeSources(): readonly IntakeSource[] {
  return [...registry.values()];
}

export function getIntakeSource(key: string): IntakeSource | undefined {
  return registry.get(key);
}
