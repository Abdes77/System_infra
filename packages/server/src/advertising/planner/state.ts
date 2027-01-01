// What outlives a run of the campaign planner (autobuild/SPEC.md Q41.1401, Q41.1430): the one row
// a tenant has in `tenant.ads_planner_state`. A store only: every JSON column is opaque here.
//
// Two writers, each with its own columns. `saveStaffValues` alone writes what staff set (`values`,
// `media`, `set_by` and their `version`); `patchPlannerState` writes the others, inside the change
// of its caller, as a function of the old value read under the row's lock. The row is locked last
// of all rows, whoever takes it: a caller takes no other lock while it holds it.
//
// Every refusal (`ValidationError`, `TypeError`) names a column and a code, never a value: a check
// of the table that refuses would put the whole row, texts included, into the error's detail.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Json,
  type JsonObject,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';

/** The topic of every change of the planner; its payload is `{ id }` only. No job listens. */
export const PLANNER_CHANGED = 'advertising.planner.changed';

/** The limits of the table's checks, in bytes of `jsonb::text` or in entries. */
export const MAX_VALUES_BYTES = 32_768;
export const MAX_REFRESHED_BYTES = 32_768;
export const MAX_LAST_BYTES = 262_144;
export const MAX_CLAIMS_BYTES = 262_144;
export const MAX_MEDIA = 20;
export const MAX_PENDING = 50;
/** The table limits `media` and `pending` by count only, so the store limits each entry. */
export const MAX_ENTRY_BYTES = 2_048;

export interface PlannerState {
  /** What staff set, with its version: 0 as long as nobody saved. */
  values: JsonObject;
  media: Json[];
  version: number;
  /** The id of the staff member who saved last; never a user of the tenant. */
  setBy: string | null;
  pending: Json[];
  last: JsonObject;
  claims: JsonObject;
  refreshed: Json[];
  splitOpen: boolean;
  monthDone: string | null;
  /** A UTC instant in ISO form. */
  lookedAt: string | null;
}
/** The columns `patchPlannerState` writes. */
export type PlannerPatch = Partial<Omit<PlannerState, 'values' | 'media' | 'version' | 'setBy'>>;

// ---------- shared by the two stores ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
/** A given time as stored: whole milliseconds. Anything but a UTC instant in ISO form throws. */
export function instant(value: string, what = 'now'): string {
  const ms = typeof value === 'string' && INSTANT.test(value) ? Date.parse(value) : Number.NaN;
  if (Number.isNaN(ms)) throw new TypeError(`${what} is not a UTC instant`);
  return new Date(ms).toISOString();
}

/** Thrown inside a change that turns out to write nothing: it rolls back, audit row included. */
export class NothingWritten<T> extends Error {
  readonly answer: T;
  constructor(answer: T) {
    super('nothing written');
    this.answer = answer;
  }
}

export interface PlannerChange<T> {
  action: string;
  /** Read when the change is written, so `apply` may still set the id. */
  object: { kind: string; id: string };
  apply(tx: TenantWriteTx): Promise<T>;
  /** Ids, codes and counts only. */
  audit(result: T): JsonObject;
}

/**
 * One `commitChange` of the planner; answers what `apply` returned or, when that threw
 * `NothingWritten`, the answer in it (of type `N`).
 */
export async function plannerChange<T, N = T>(
  db: TenantDb,
  actor: Actor,
  change: PlannerChange<T>,
): Promise<T | N> {
  try {
    return await commitChange<T>(db, {
      actor,
      ...change,
      authorize: async () => {},
      validate: async () => {},
      events: () => [{ topic: PLANNER_CHANGED, payload: { id: change.object.id } }],
    });
  } catch (error) {
    if (error instanceof NothingWritten) return error.answer as N;
    throw error;
  }
}

const refuse = (path: string, code: string): never => {
  throw new ValidationError([{ path, code }]);
};

// The size as the tables' checks measure it: `jsonb::text` has a space after every colon and comma
// and writes numbers out, so `JSON.stringify` says too little.
const MEASURE = `select octet_length(j::text) as bytes, jsonb_typeof(j) as type,
    case when jsonb_typeof(j) = 'array' then jsonb_array_length(j) end as entries,
    (select max(octet_length(e::text)) from jsonb_array_elements(
       case when jsonb_typeof(j) = 'array' then j else '[]' end) e) as widest
  from (select $1::jsonb as j) as given`;

export interface JsonLimit {
  type: 'object' | 'array';
  bytes?: number;
  entries?: number;
  entryBytes?: number;
}

/** The JSON text of `value` for a column, once the database measured that it is inside `limit`. */
export async function jsonFor(
  tx: TenantWriteTx,
  path: string,
  value: Json,
  limit: JsonLimit,
): Promise<string> {
  const text = JSON.stringify(value) ?? refuse(path, 'wrong_type');
  type Measured = { bytes: number; type: string; entries: number | null; widest: number | null };
  const [size] = await tx.query<Measured>(MEASURE, [text]).catch((error: { code?: unknown }) => {
    // Class 22, for example a NUL character, which jsonb cannot hold: the error quotes the text.
    if (String(error?.code).startsWith('22')) return refuse(path, 'not_storable');
    throw error;
  });
  if (size?.type !== limit.type) return refuse(path, 'wrong_type');
  if (limit.bytes !== undefined && size.bytes > limit.bytes) refuse(path, 'too_large');
  if (limit.entries !== undefined && (size.entries ?? 0) > limit.entries) refuse(path, 'too_many');
  if (limit.entryBytes !== undefined && (size.widest ?? 0) > limit.entryBytes) {
    refuse(path, 'entry_too_large');
  }
  return text;
}

/** Column → its SQL type and its value. Names and types are written in this folder's code only. */
export type Columns = Record<string, [type: string, value: unknown]>;

/** `"a" = $n::type, …, updated_at = now()` with the parameters from `$from` on. */
export function assign(columns: Columns, from: number): { sql: string; params: unknown[] } {
  const entries = Object.entries(columns);
  const sets = entries.map(([name, [type]], i) => `"${name}" = $${from + i}::${type}`);
  return {
    sql: [...sets, 'updated_at = now()'].join(', '),
    params: entries.map(([, [, value]]) => value),
  };
}

// ---------- the row ----------

const COLUMNS = `"values", media, version, set_by::text, pending, last, claims, refreshed,
  split_open, month_done, looked_at`;

type StateSqlRow = {
  values: JsonObject;
  media: Json[];
  version: number;
  set_by: string | null;
  pending: Json[];
  last: JsonObject;
  claims: JsonObject;
  refreshed: Json[];
  split_open: boolean;
  month_done: string | null;
  looked_at: Date | null;
};

const toState = (r: StateSqlRow | undefined): PlannerState => ({
  values: r?.values ?? {},
  media: r?.media ?? [],
  version: r?.version ?? 0,
  setBy: r?.set_by ?? null,
  pending: r?.pending ?? [],
  last: r?.last ?? {},
  claims: r?.claims ?? {},
  refreshed: r?.refreshed ?? [],
  splitOpen: r?.split_open ?? false,
  monthDone: r?.month_done ?? null,
  lookedAt: r?.looked_at?.toISOString() ?? null,
});

async function select(tx: TenantReadTx | TenantWriteTx, lock = ''): Promise<PlannerState> {
  const [row] = await tx.query<StateSqlRow>(
    `select ${COLUMNS} from tenant.ads_planner_state where tenant_id = $1::uuid ${lock}`,
    [tx.tenantId],
  );
  return toState(row);
}

/** The tenant's row, locked; made with version 0 when there is none, so it still reads as unsaved. */
async function lockState(tx: TenantWriteTx): Promise<PlannerState> {
  await tx.query(
    `insert into tenant.ads_planner_state (tenant_id, version) values ($1::uuid, 0)
     on conflict (tenant_id) do nothing`,
    [tx.tenantId],
  );
  return select(tx, 'for update');
}

async function update(tx: TenantWriteTx, columns: Columns): Promise<PlannerState> {
  const { sql, params } = assign(columns, 2);
  const [row] = await tx.query<StateSqlRow>(
    `update tenant.ads_planner_state set ${sql} where tenant_id = $1::uuid returning ${COLUMNS}`,
    [tx.tenantId, ...params],
  );
  return toState(row);
}

/** The tenant's row; without one the defaults, version 0. */
export const readPlannerState = (db: TenantDb): Promise<PlannerState> =>
  db.read((tx) => select(tx));

export interface StaffValues {
  values: JsonObject;
  media: Json[];
  /** The version the values were read with; 0 when nobody saved yet. */
  expectedVersion: number;
  now: string;
  /** Runs in the same commit after the row was written, under its lock: it takes no other lock. */
  also?: (tx: TenantWriteTx, state: PlannerState) => Promise<void>;
}

/**
 * Stores what staff set, when it is still what they saw; `set_by` is the staff id of the actor. An
 * actor without one is refused: an export of the tenant calls whoever stands there `staff`.
 */
export async function saveStaffValues(
  db: TenantDb,
  actor: Actor,
  input: StaffValues,
): Promise<{ version: number } | 'stale_version'> {
  const { staffId } = actor;
  if (!staffId) throw new ForbiddenError('only staff set the values of the planner');
  instant(input.now);
  return plannerChange<{ version: number }, 'stale_version'>(db, actor, {
    action: 'advertising.planner.values',
    object: { kind: 'ads_planner', id: db.tenantId },
    apply: async (tx) => {
      const old = await lockState(tx);
      if (old.version !== input.expectedVersion) throw new NothingWritten('stale_version');
      const values = await jsonFor(tx, 'values', input.values, {
        type: 'object',
        bytes: MAX_VALUES_BYTES,
      });
      const media = await jsonFor(tx, 'media', input.media, {
        type: 'array',
        entries: MAX_MEDIA,
        entryBytes: MAX_ENTRY_BYTES,
      });
      const state = await update(tx, {
        values: ['jsonb', values],
        media: ['jsonb', media],
        set_by: ['uuid', staffId],
        version: ['int', old.version + 1],
      });
      await input.also?.(tx, state);
      return { version: state.version };
    },
    audit: ({ version }) => ({ version }),
  });
}

const PATCHED = {
  pending: { type: 'array', entries: MAX_PENDING, entryBytes: MAX_ENTRY_BYTES },
  last: { type: 'object', bytes: MAX_LAST_BYTES },
  claims: { type: 'object', bytes: MAX_CLAIMS_BYTES },
  refreshed: { type: 'array', bytes: MAX_REFRESHED_BYTES },
} as const satisfies Record<string, JsonLimit>;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Changes the columns that are not staff's, inside the change of the caller, and answers the row
 * as it is then. `patch` gets the row as it is under the lock (a tenant without one: the defaults)
 * and answers the columns to write; a column of staff's in its answer is not written.
 */
export async function patchPlannerState(
  tx: TenantWriteTx,
  patch: (old: PlannerState) => PlannerPatch,
  now: string,
): Promise<PlannerState> {
  instant(now);
  const old = await lockState(tx);
  const next = patch(old);
  const columns: Columns = {};
  for (const name of Object.keys(PATCHED) as (keyof typeof PATCHED)[]) {
    const value = next[name];
    if (value === undefined) continue;
    columns[name] = ['jsonb', await jsonFor(tx, name, value, PATCHED[name])];
  }
  if (next.splitOpen !== undefined) columns.split_open = ['boolean', next.splitOpen];
  if (next.monthDone !== undefined) {
    if (next.monthDone !== null && !MONTH.test(next.monthDone)) refuse('monthDone', 'wrong_type');
    columns.month_done = ['text', next.monthDone];
  }
  if (next.lookedAt !== undefined) {
    const at = next.lookedAt === null ? null : instant(next.lookedAt, 'lookedAt');
    columns.looked_at = ['timestamptz', at];
  }
  return Object.keys(columns).length === 0 ? old : update(tx, columns);
}
