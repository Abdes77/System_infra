// The state of one read of a connected source (docs/design/part-40-sources.md section 5;
// autobuild/SPEC.md Q40.337, Q40.338): what a run keeps in `intake_runs.progress` (what the person is
// told, and from where the next read asks) and in `intake_runs.cursor` (where the read goes on).
// Pure: no database and no clock.
//
// Both values come back from storage, and one wrong member would undo a limit: a count that is text
// is never too many. So they are read by `stateOf` alone, which takes nothing it cannot have written,
// and written by `jsonOf` alone, which writes nothing `stateOf` would not take. Both columns hold at
// most `RUN_STATE_MAX_BYTES`; the bounds here keep them below it (`largest:` in state.test.ts).
//
// The keys of objects are the vendor's words. The records by key have no prototype, so that no key,
// `__proto__` and `constructor` included, reaches one; an error names members, never a key.
import type { Json, JsonObject } from '@erp/config';
import { z } from 'zod';
import { cleanText, isoTime } from '../sources/cells.ts';
import { type ReadState, SOURCE_LIMITS, type SourceNotice } from '../sources/define.ts';

/** The bounds of a read; lists are counted in items and in pages. */
export const READ_MAX = {
  /** Objects of one project. */
  objects: 200,
  /** New starts of one object or list in a run. */
  restarts: 3,
  /** Times in a row that one page cannot be saved. */
  saveFailures: 3,
  /** Slices in a row without a page, a wait or a refusal. */
  idleSlices: 20,
  /** The longest sleep between two slices, shorter than the hour after which a run counts as stuck. */
  waitSeconds: 3_000,
  /** Bytes of all `since` of a run (`keepSince`). */
  marksBytes: 262_144,
  /** Ids kept as gone, for each object. */
  gone: 250_000,
  /** Codes of notices with a name for each object or list, beside `DECIDING_NOTICES`. */
  noticeCodes: 10,
  listItems: 250_000,
  listPages: { objects: 20_000, fields: 2_000, pipelines: 2_000, users: 2_000, files: 200_000 },
} as const;

/**
 * Codes a decision hangs on: what is kept for the next read, and who may be missing without being
 * gone. They keep their name, whatever else came.
 */
export const DECIDING_NOTICES = [
  'changes_not_kept',
  'too_many_folders',
  'default_folder_unknown',
  'list_may_be_short',
  'mark_not_kept',
  'deleted_not_kept',
  'folder_gone',
  'group_gone',
  'parent_cut',
  'parent_gone',
  'rows_gone',
  'rows_moved',
  'rows_not_compared',
  'row_without_id',
  'deleted_without_id',
  // Jobber: a list ended with fewer rows than it said; a row that came twice may stand in the place
  // of another one; changed rows may stand behind the page the read stopped at.
  'rows_fewer',
  'row_repeated',
  'order_unsure',
  // Google Sheets: rows that were added while the tab was read.
  'rows_added',
  // monday.com: subitems that did not come, or of which nobody can say whether all came.
  'subitems_not_given',
  'subitems_not_compared',
] as const;

/** From where the next read of an object asks for what changed. */
export interface Since {
  at: string;
  mark: string | null;
  account: string | null;
}

/**
 * The connection the rows of a read came through. `connectedAt`: `integration_oauth.connected_at`,
 * the last sign-in by a person; null for a pasted token.
 */
export interface Binding {
  connector: string;
  host: string;
  pin: string;
  account: string | null;
  connectedAt: string | null;
}

export interface ObjectProgress {
  state: 'waiting' | 'reading' | 'done' | 'left_out';
  rows: number;
  gone: number;
  restarts: number;
  notices: Record<string, number>;
  code?: string;
  since?: Since;
}

export type ListKind = 'objects' | 'pipelines' | 'users' | 'files';

/**
 * `intake_runs.progress`: what the person is told, and `since` for the next read. `objects` has one
 * member for each key of `order`, and no other.
 */
export interface ReadProgress {
  v: 1;
  order: string[];
  objects: Record<string, ObjectProgress>;
  lists: Partial<
    Record<
      ListKind,
      {
        state: ObjectProgress['state'];
        items: number;
        notices: Record<string, number>;
        code?: string;
      }
    >
  >;
}

/** Where the reading of a list stands: `askPage` of ask.ts makes and reads it. */
export interface Asking {
  /** The cursor of the next page; `null` before the first one. */
  cursor: string | null;
  /** An earlier cursor, against which the later ones are held. */
  kept: string | null;
  /** Pages that came. */
  pages: number;
  /** Refusals since the last page that came, and when the first of them was. */
  tries: number;
  firstRefusedAt: string | null;
  notBefore: string | null;
}

/**
 * `staged`: the rows the table held after our last commit, as `stagePage` answered; another number
 * later means that somebody else wrote.
 */
export interface ObjectPlace {
  object: string;
  part: 'fields' | 'begin' | 'rows' | 'end';
  startedAt: string;
  from: Since | null;
  asking: Asking;
  read: ReadState | null;
  size: number | null;
  staged: number;
  failures: number;
  seq: number;
}

export interface ListPlace {
  list: ListKind;
  asking: Asking;
  restarts: number;
  failures: number;
  seq: number;
}

/**
 * `intake_runs.cursor`. `rev` goes up with every save; `waits`: refused turns in a row; `found`: keys
 * of the list `objects` that will be read, while nobody chose.
 */
export interface ReadPlace {
  v: 1;
  rev: number;
  binding: Binding | null;
  checkedAt: string | null;
  claimedAt: string | null;
  waits: number;
  paused: boolean;
  idle: number;
  notBefore: string | null;
  found: string[];
  now: ObjectPlace | ListPlace | null;
}

/** A saved state `stateOf` cannot have written. `at` names the member; never a key or a value. */
export class ReadStateError extends Error {
  constructor(readonly at: string) {
    super(`intake: the state of a read is damaged at ${at}`);
    this.name = 'ReadStateError';
  }
}

// ---------- the shapes ----------

/** The most characters of the vendor's id of an account, as the runner takes one. */
const ACCOUNT_CHARS = 500;
/** The most characters of a connector's key, a host and a pin. */
const SHORT_CHARS = 255;
/** The form of a notice's code, as the runner takes one (`NOTICE_CODE` of sources/run.ts). */
const CODE = /^[a-z][a-z0-9_]{0,39}$/;
/** Under this name stand the notices that have none of their own. */
const OTHER = 'other';
const deciding: ReadonlySet<string> = new Set(DECIDING_NOTICES);

/** Text that `jsonb` gives back as it was. */
const text = (most: number) =>
  z
    .string()
    .min(1)
    .max(most)
    .refine((value) => cleanText(value) === value);
/** A time as `toISOString` writes it, so that two of them compare as text. */
const time = z.string().refine((value) => value.length === 24 && isoTime(value) === value);
const count = z.int().min(0);
const code = z.string().regex(CODE);
const objectKey = text(SOURCE_LIMITS.objectKeyChars);
const cursor = text(SOURCE_LIMITS.cursorChars);
const mark = text(SOURCE_LIMITS.markChars);
const account = text(ACCOUNT_CHARS);
const keys = z
  .array(objectKey)
  .max(READ_MAX.objects)
  .refine((list) => new Set(list).size === list.length);

/** A record without a prototype. */
const bare = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** A record by keys that come from outside. `z.record` leaves `__proto__` out without a word. */
const byKey = <T>(key: z.ZodType<string>, value: z.ZodType<T>) =>
  z.unknown().transform((given, ctx): Record<string, T> => {
    const out = bare<T>();
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      ctx.addIssue({ code: 'custom' });
      return out;
    }
    for (const [name, one] of Object.entries(given)) {
      const read = value.safeParse(one);
      if (!read.success || !key.safeParse(name).success) {
        // The place without the key.
        ctx.addIssue({ code: 'custom', path: [...(read.error?.issues[0]?.path ?? [])] });
        return out;
      }
      out[name] = read.data;
    }
    return out;
  });

const isNamed = (name: string): boolean => name !== OTHER && !deciding.has(name);
const notices = byKey(code, z.int().min(1)).refine(
  (all) => Object.keys(all).filter(isNamed).length <= READ_MAX.noticeCodes,
);

const since = z.strictObject({ at: time, mark: mark.nullable(), account: account.nullable() });
const state = z.enum(['waiting', 'reading', 'done', 'left_out']);
const list = z.strictObject({ state, items: count, notices, code: code.optional() }).optional();

/** The bytes a `since` takes in the column, but for a few spaces. */
const bytesOf = (one: Since): number => Buffer.byteLength(JSON.stringify(one));
const marksOf = (objects: Record<string, { since?: Since | undefined }>): number =>
  Object.values(objects).reduce((sum, one) => sum + (one.since ? bytesOf(one.since) : 0), 0);

const progressShape = z
  .strictObject({
    v: z.literal(1),
    order: keys,
    objects: byKey(
      objectKey,
      z.strictObject({
        state,
        rows: count,
        gone: count,
        restarts: count,
        notices,
        code: code.optional(),
        since: since.optional(),
      }),
    ).refine((objects) => marksOf(objects) <= READ_MAX.marksBytes),
    lists: z.strictObject({ objects: list, pipelines: list, users: list, files: list }),
  })
  .refine(
    ({ order, objects }) =>
      Object.keys(objects).length === order.length &&
      order.every((key) => Object.hasOwn(objects, key)),
    { path: ['order'] },
  );

const asking = z
  .strictObject({
    cursor: cursor.nullable(),
    kept: cursor.nullable(),
    pages: count,
    tries: count,
    firstRefusedAt: time.nullable(),
    notBefore: time.nullable(),
  })
  // A place without its pages would never have too many, nor a refusal without its first time.
  .refine((at) => (at.cursor === null) === (at.pages === 0))
  .refine((at) => (at.kept === null) === (at.pages === 0))
  .refine((at) => (at.firstRefusedAt === null) === (at.tries === 0));

/** As the runner writes it (`isState` of sources/run.ts, which also holds its times against now). */
const readState = z
  .strictObject({
    cursor: cursor.nullable(),
    done: z.boolean(),
    mark: mark.nullable(),
    notBefore: time.nullable(),
    size: z.int().min(1),
    rows: count,
    bytes: count,
    cutCells: count,
    emptyPages: count,
    emptyInAll: count.optional(),
    refusals: z
      .strictObject({ tries: z.int().min(1), firstRefusedAt: time, timeouts: count })
      .nullable(),
    waitedMs: count.optional(),
    // A member the runner gets later has to be named here, or every saved place would be refused.
  } satisfies Record<keyof ReadState, z.ZodType>)
  .refine((read) => (read.done ? read.cursor : read.mark) === null);

const objectPlace = z.strictObject({
  object: objectKey,
  part: z.enum(['fields', 'begin', 'rows', 'end']),
  startedAt: time,
  from: since.nullable(),
  asking,
  read: readState.nullable(),
  size: z.int().min(1).max(SOURCE_LIMITS.pageRows).nullable(),
  staged: count,
  failures: count,
  seq: count,
});
const listPlace = z.strictObject({
  list: z.enum(['objects', 'pipelines', 'users', 'files']),
  asking,
  restarts: count,
  failures: count,
  seq: count,
});

const placeShape = z.strictObject({
  v: z.literal(1),
  rev: count,
  binding: z
    .strictObject({
      connector: text(SHORT_CHARS),
      host: text(SHORT_CHARS),
      pin: text(SHORT_CHARS),
      account: account.nullable(),
      connectedAt: time.nullable(),
    })
    .nullable(),
  checkedAt: time.nullable(),
  claimedAt: time.nullable(),
  waits: count,
  paused: z.boolean(),
  idle: count,
  notBefore: time.nullable(),
  found: keys,
  now: z.union([objectPlace, listPlace]).nullable(),
});

function checked<T>(name: string, shape: z.ZodType<T>, value: unknown): T {
  const read = shape.safeParse(value);
  if (read.success) return read.data;
  throw new ReadStateError([name, ...(read.error.issues[0]?.path ?? [])].join('.'));
}

// ---------- reading and writing ----------

export interface ReadStateOfRun {
  progress: ReadProgress;
  place: ReadPlace;
}

const isEmpty = (value: JsonObject): boolean => Object.keys(value).length === 0;

const newState = (): ReadStateOfRun => ({
  progress: { v: 1, order: [], objects: bare(), lists: {} },
  place: {
    v: 1,
    rev: 0,
    binding: null,
    checkedAt: null,
    claimedAt: null,
    waits: 0,
    paused: false,
    idle: 0,
    notBefore: null,
    found: [],
    now: null,
  },
});

/**
 * The two values of a run as saved. Both empty: a new read. Anything else that `jsonOf` cannot have
 * written throws `ReadStateError`, a state the sweep cut down included: who may meet one asks
 * `isSwept` first or uses `sinceOf`.
 */
export function stateOf(progress: JsonObject, cursor: JsonObject): ReadStateOfRun {
  if (isEmpty(progress) && isEmpty(cursor)) return newState();
  // The members are those of the interfaces; only `undefined` stands beside the optional ones.
  const read = checked('progress', progressShape, progress) as ReadProgress;
  const place = checked('cursor', placeShape, cursor) as ReadPlace;
  const { now } = place;
  if (now !== null && 'object' in now && !Object.hasOwn(read.objects, now.object)) {
    throw new ReadStateError('cursor.now.object');
  }
  return { progress: read, place };
}

/**
 * The two values to save, copied. A state `stateOf` would not read back throws `ReadStateError`
 * here, where the last good one still stands.
 */
export function jsonOf({ progress, place }: ReadStateOfRun): {
  progress: JsonObject;
  cursor: JsonObject;
} {
  const copy = JSON.parse(JSON.stringify({ progress, cursor: place })) as {
    progress: JsonObject;
    cursor: JsonObject;
  };
  stateOf(copy.progress, copy.cursor);
  return copy;
}

/**
 * Whether the sweep cut this run down to its marks (`cutProgress` of jobs/intake-sweep.ts):
 * `progress` without `v` while it or `cursor` holds something.
 */
export function isSwept(progress: JsonObject, cursor: JsonObject): boolean {
  return !Object.hasOwn(progress, 'v') && !(isEmpty(progress) && isEmpty(cursor));
}

const memberOf = (value: Json | undefined, name: string): Json | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.hasOwn(value, name)
    ? value[name]
    : undefined;

/**
 * From where the next read of `object` asks, of a whole and of a swept state; null when nothing was
 * kept, or nothing that can be used: then everything is read.
 */
export function sinceOf(progress: JsonObject, object: string): Since | null {
  const kept = memberOf(memberOf(memberOf(progress, 'objects'), object), 'since');
  return since.safeParse(kept).data ?? null;
}

/**
 * The counts with `notices` added. A deciding code keeps its name; of the others the first
 * `READ_MAX.noticeCodes` do, and the rest, like a code that is none, is added up as `other`.
 */
export function noticed(
  into: Record<string, number>,
  notices: readonly SourceNotice[] | undefined,
): Record<string, number> {
  const out = bare<number>();
  let named = 0;
  const add = (given: string, n: number): void => {
    if (!(n >= 1)) return;
    let name = CODE.test(given) ? given : OTHER;
    if (isNamed(name) && !Object.hasOwn(out, name)) {
      if (named < READ_MAX.noticeCodes) named += 1;
      else name = OTHER;
    }
    out[name] = Math.min((out[name] ?? 0) + n, Number.MAX_SAFE_INTEGER);
  };
  for (const [name, n] of Object.entries(into)) add(name, n);
  for (const notice of notices ?? []) add(notice.code, notice.count);
  return out;
}

/**
 * Keeps in `progress` from where the next read of `object` asks. False when all that is kept would
 * then be over `READ_MAX.marksBytes`: nothing is kept for the object, an earlier `since` of it
 * neither, and its next read is whole.
 */
export function keepSince(progress: ReadProgress, object: string, since: Since): boolean {
  const one = Object.hasOwn(progress.objects, object) ? progress.objects[object] : undefined;
  if (one === undefined) throw new ReadStateError('progress.objects');
  delete one.since;
  if (marksOf(progress.objects) + bytesOf(since) > READ_MAX.marksBytes) return false;
  one.since = { ...since };
  return true;
}
