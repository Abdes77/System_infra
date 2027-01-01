// Unique fields (docs/design/part-03.md D10, sections 3.1, 4.2 and 4.6). The option `unique` of a
// field is a wish; `tenant.record_unique_fields` holds what is enforced: `building` while the job
// `records.unique.build` writes the keys of the existing records, `active` once it found no
// duplicate, `failed` (with the count and up to 20 record ids) when it did. While `building` and
// `active` every save writes the record's key of the field into `tenant.record_unique_keys`, whose
// primary key `(tenant_id, field_id, value_hash)` is the constraint that makes a value unique.
//
// A key holds the SHA-256 hash of the value's canonical form, never the value. A key whose holder
// no longer holds that value (left by a field that stopped being unique and became unique again
// before the job deleted its keys) is stale: the record that needs it takes it over, so a stale
// key never refuses a save and never counts as a duplicate.
//
// Concurrency. The constraint is the judge of two saves of one value: the second insert waits for
// the first transaction and then finds the key taken. A save takes the shared lock of its type
// (`typeLock`) before it reads the state rows; the first page of a build takes it exclusively, so
// a save that read the state before the field became `building` has committed before the build
// reads the records. Every change of one field's state or keys by a job or a reconcile takes the
// field's lock (`fieldLock`), so a page that deletes keys never runs beside one that builds them.
// A build page reads its records once and then tries their keys one by one, beside the saves of
// that time: before it counts a duplicate it reads the record again, so a record that changed or
// was deleted while the page ran, and whose value another record took, does not fail the field.
import { createHash } from 'node:crypto';
import {
  type Change,
  commitChange,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import type { FieldDef, FieldValue, RecordTypeDef, SchemaView, Values } from '../contract.ts';
import type { ErasedFields } from './after-write.ts';
import { rowColumns, tableOf, UUID } from './get.ts';
import type { SystemWriteContext } from './links.ts';

/** The field types that may carry `unique` (records.md §3.2). */
const UNIQUE_TYPES: ReadonlySet<string> = new Set([
  'text',
  'number',
  'date',
  'email',
  'phone',
  'url',
  'reference',
]);
/** The types compared without case. */
const CASELESS: ReadonlySet<string> = new Set(['text', 'email', 'phone', 'url']);

/** The name of the job that builds and deletes the keys of one field. */
export const UNIQUE_BUILD_JOB = 'records.unique.build';
/** The name of the job that numbers the existing records of one field (design D11). */
export const NUMBER_FILL_JOB = 'records.number.fill';
/** The most records one page of `buildUniqueKeys` reads. */
export const UNIQUE_PAGE_MAX = 500;
/** The most keys one page deletes once a field is no longer enforced. */
export const UNIQUE_DELETE_PAGE = 5000;
/** The most record ids kept in `sample` of a `failed` field. */
export const UNIQUE_SAMPLE_MAX = 20;
/** How often a key is tried again when its holder changed while it was looked at. */
const CLAIMS = 3;

export type UniqueState = 'building' | 'active' | 'failed';

type Changes = Record<string, [FieldValue | null, FieldValue | null]>;

/** A field whose `unique` asks for keys: the option set on a type that may carry it. */
export const wantsKeys = (field: FieldDef): boolean =>
  field.unique === true && UNIQUE_TYPES.has(field.type);

/**
 * The canonical form of a stored value of a unique field (design 4.2): `text`, `email`, `phone`
 * and `url` in Unicode NFC, lower-cased; `number` as `String(value)`; `date` and `reference` as
 * stored. Null for an empty value, which holds no key.
 */
export function uniqueCanonical(field: Pick<FieldDef, 'type'>, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (CASELESS.has(field.type)) {
    return typeof value === 'string' ? value.normalize('NFC').toLowerCase() : null;
  }
  if (field.type === 'number') {
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : null;
  }
  if (field.type === 'date' || field.type === 'reference') {
    return typeof value === 'string' ? value : null;
  }
  return null;
}

/** The key of a value: the SHA-256 hex of its canonical form; null for an empty value. */
export function uniqueHash(field: Pick<FieldDef, 'type'>, value: unknown): string | null {
  const canonical = uniqueCanonical(field, value);
  return canonical === null ? null : createHash('sha256').update(canonical).digest('hex');
}

/** A transaction-scoped advisory lock of `name` in this tenant. */
async function advisory(tx: TenantWriteTx, name: string, shared: boolean): Promise<void> {
  const fn = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await tx.query(`select ${fn}(hashtextextended($1::text, 0))`, [`${name}:${tx.tenantId}`]);
}
const typeLock = (tx: TenantWriteTx, typeId: string, shared: boolean) =>
  advisory(tx, `records.unique.type:${typeId}`, shared);
const fieldLock = (tx: TenantWriteTx, fieldId: string) =>
  advisory(tx, `records.unique.field:${fieldId}`, false);

/** True when record `id` of `type` is live and its value of `field` has the key `hash`. */
async function holds(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
  id: string,
  hash: string,
): Promise<boolean> {
  const [raw] = await tx.query<{ vals: Values | null }>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null
       and r.tenant_id = $3::uuid`,
    [type.id, id, tx.tenantId],
  );
  if (!raw) return false;
  return uniqueHash(field, raw.vals?.[field.id]) === hash;
}

/**
 * Gives record `id` of `type` the key `hash` of `field`: `{ ok: true }` when it holds it now,
 * `{ ok: false, holder }` when another live record of the type holds the same value. A key held by
 * a record that is deleted or no longer holds that value is taken over.
 */
async function claimKey(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
  id: string,
  hash: string,
): Promise<{ ok: true } | { ok: false; holder: string }> {
  let holder = '';
  for (let n = 0; n < CLAIMS; n++) {
    const inserted = await tx.query(
      `insert into tenant.record_unique_keys (tenant_id, field_id, value_hash, type_id, record_id)
       values ($1::uuid, $2::uuid, $3::text, $4::uuid, $5::uuid)
       on conflict do nothing
       returning 1`,
      [tx.tenantId, field.id, hash, type.id, id],
    );
    if (inserted.length > 0) return { ok: true };
    const [key] = await tx.query<{ record_id: string; type_id: string }>(
      `select record_id::text as record_id, type_id::text as type_id
       from tenant.record_unique_keys
       where tenant_id = $1::uuid and field_id = $2::uuid and value_hash = $3::text`,
      [tx.tenantId, field.id, hash],
    );
    // Freed since the insert: try again.
    if (!key) continue;
    if (key.record_id === id && key.type_id === type.id) return { ok: true };
    holder = key.record_id;
    if (key.type_id === type.id && (await holds(tx, type, field, key.record_id, hash))) {
      return { ok: false, holder };
    }
    // A stale key: taken over unless its holder changed meanwhile.
    const moved = await tx.query(
      `update tenant.record_unique_keys set record_id = $4::uuid, type_id = $5::uuid
       where tenant_id = $1::uuid and field_id = $2::uuid and value_hash = $3::text
         and record_id = $6::uuid and type_id = $7::uuid
       returning 1`,
      [tx.tenantId, field.id, hash, id, type.id, key.record_id, key.type_id],
    );
    if (moved.length > 0) return { ok: true };
  }
  return { ok: false, holder };
}

/** Those of the changed unique `fields` whose keys are kept now, under the shared lock of the type. */
async function enforcedAmong(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  fields: readonly FieldDef[],
): Promise<FieldDef[]> {
  await typeLock(tx, type.id, true);
  const rows = await tx.query<{ field_id: string }>(
    `select field_id::text as field_id from tenant.record_unique_fields
     where tenant_id = $1::uuid and type_id = $2::uuid and state in ('building', 'active')
       and field_id in (select jsonb_array_elements_text($3::jsonb)::uuid)`,
    [tx.tenantId, type.id, JSON.stringify(fields.map((f) => f.id))],
  );
  const enforced = new Set(rows.map((r) => r.field_id));
  return fields.filter((f) => enforced.has(f.id));
}

/**
 * Brings the unique keys of record `id` of `type` in line with the new values of `changes` (field
 * id to `[old, new]`, stored forms), for the changed fields with `unique` whose state row is
 * `building` or `active`. A save that changes no such field reads nothing; otherwise one query
 * reads the state rows. For each enforced field the record's old key is deleted and the key of
 * the new value inserted (none for an empty value). A value another live record of the type holds
 * is `ValidationError` with `{ path: <field id>, code: 'not_unique' }` for each such field: it
 * names no record and no value, and the write is rolled back.
 */
export async function syncUniqueKeys(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  changes: Changes,
): Promise<void> {
  const changed = type.fields.filter((f) => wantsKeys(f) && Object.hasOwn(changes, f.id));
  if (changed.length === 0) return;
  const issues: ValidationIssue[] = [];
  for (const field of await enforcedAmong(tx, type, changed)) {
    await tx.query(
      `delete from tenant.record_unique_keys
       where tenant_id = $1::uuid and record_id = $2::uuid and field_id = $3::uuid`,
      [tx.tenantId, id, field.id],
    );
    const hash = uniqueHash(field, (changes[field.id] as Changes[string])[1]);
    if (hash === null) continue;
    const claim = await claimKey(tx, type, field, id, hash);
    if (!claim.ok) issues.push({ path: field.id, code: 'not_unique' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

/**
 * `syncUniqueKeys` for several records of one type at once (distinct ids, their rows written). Two
 * statements for each such field; only a key that is taken is asked for alone (`claimKey`: a stale
 * one is taken over). Answers the first of `rows` that is refused with its issues, else null; the
 * caller refuses the write.
 */
export async function syncUniqueKeysMany(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  rows: readonly { id: string; changes: Changes }[],
): Promise<{ id: string; issues: ValidationIssue[] } | null> {
  const has = (field: FieldDef) => rows.filter((r) => Object.hasOwn(r.changes, field.id));
  const changed = type.fields.filter((f) => wantsKeys(f) && has(f).length > 0);
  if (changed.length === 0) return null;
  const issues = new Map<string, ValidationIssue[]>();
  for (const field of await enforcedAmong(tx, type, changed)) {
    const own = has(field);
    await tx.query(
      `delete from tenant.record_unique_keys
       where tenant_id = $1::uuid and record_id = any($2::uuid[]) and field_id = $3::uuid`,
      [tx.tenantId, own.map((r) => r.id), field.id],
    );
    const keys = own
      .map((r) => ({
        id: r.id,
        hash: uniqueHash(field, (r.changes[field.id] as Changes[string])[1]),
      }))
      .filter((k): k is { id: string; hash: string } => k.hash !== null);
    // In the order of the keys: two writes that take the same ones wait and never lock each other.
    const claimed = await tx.query<{ id: string }>(
      `insert into tenant.record_unique_keys (tenant_id, field_id, value_hash, type_id, record_id)
       select $1::uuid, $2::uuid, e.hash, $3::uuid, e.id
         from jsonb_to_recordset($4::jsonb) as e(id uuid, hash text)
        order by e.hash, e.id
       on conflict do nothing
       returning record_id::text as id`,
      [tx.tenantId, field.id, type.id, JSON.stringify(keys)],
    );
    const held = new Set(claimed.map((r) => r.id));
    for (const { id, hash } of keys) {
      if (held.has(id) || (await claimKey(tx, type, field, id, hash)).ok) continue;
      issues.set(id, [...(issues.get(id) ?? []), { path: field.id, code: 'not_unique' }]);
    }
  }
  const refused = rows.find((r) => issues.has(r.id));
  return refused ? { id: refused.id, issues: issues.get(refused.id) ?? [] } : null;
}

/**
 * Deletes the unique keys of record `id` of `type`, of every field: a deleted record holds no
 * value. A record id is unique within the table of its type only, so the type is part of the key.
 */
export async function freeUniqueKeys(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
): Promise<void> {
  await tx.query(
    `delete from tenant.record_unique_keys
     where tenant_id = $1::uuid and record_id = $2::uuid and type_id = $3::uuid`,
    [tx.tenantId, id, type.id],
  );
}

/**
 * Deletes the unique keys of `fields` of record `id` of `type`. It waits for a page that builds keys
 * of one of them, which may have read the value before it was emptied; the next page reads the row
 * as this transaction leaves it. So no key of an erased value is written afterwards.
 */
export async function freeKeysOf(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  fields: ErasedFields,
): Promise<void> {
  const built = type.fields.filter((f) => wantsKeys(f) && fields.ids.includes(f.id));
  for (const fieldId of built.map((f) => f.id).sort()) await fieldLock(tx, fieldId);
  await tx.query(
    `delete from tenant.record_unique_keys
     where tenant_id = $1::uuid and record_id = $2::uuid and type_id = $3::uuid
       and (field_id = any($4::uuid[]) or field_id <> all($5::uuid[]))`,
    [tx.tenantId, id, type.id, fields.ids, fields.known],
  );
}

// ---------- reconcile (design 4.2) ----------

/** A job to queue after a publish, for one field: `records.unique.build` or `records.number.fill`. */
export interface FieldSettingsJob {
  job: string;
  fieldId: string;
}

/** What `reconcileFieldSettings` works with: the context of the system writes. */
export type FieldSettingsContext = SystemWriteContext;

type StateRow = {
  field_id: string;
  type_id: string;
};
interface Plan {
  started: { fieldId: string; typeId: string }[];
  stopped: string[];
  /** The fields of the schema with `autoNumber`, each of which gets a `records.number.fill`. */
  numbered: string[];
}

/** The fields of `schema` with `autoNumber` (a `text` field), by field id. */
function numberedFields(schema: SchemaView): string[] {
  const out: string[] = [];
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (field.type === 'text' && field.autoNumber !== undefined) out.push(field.id);
    }
  }
  return out.sort();
}

/** The fields of `schema` that ask for keys, by field id, with their type id. */
function wantedFields(schema: SchemaView): Map<string, string> {
  const out = new Map<string, string>();
  for (const type of schema.types) {
    for (const field of type.fields) if (wantsKeys(field)) out.set(field.id, type.id);
  }
  return out;
}

function planOf(schema: SchemaView, rows: StateRow[]): Plan {
  const wanted = wantedFields(schema);
  const known = new Set(rows.map((r) => r.field_id));
  const started = [...wanted]
    .filter(([fieldId]) => !known.has(fieldId))
    .map(([fieldId, typeId]) => ({ fieldId, typeId }))
    .sort((a, b) => a.fieldId.localeCompare(b.fieldId));
  const stopped = rows
    .filter((r) => !wanted.has(r.field_id))
    .map((r) => r.field_id)
    .sort();
  return { started, stopped, numbered: numberedFields(schema) };
}

const stateRows = (tx: { query: TenantWriteTx['query']; tenantId: string }, lock: boolean) =>
  tx.query<StateRow>(
    `select field_id::text as field_id, type_id::text as type_id
     from tenant.record_unique_fields where tenant_id = $1::uuid
     order by field_id ${lock ? 'for update' : ''}`,
    [tx.tenantId],
  );

const systemActor = (ctx: { requestId?: string }) => ({
  userId: null,
  staffId: null,
  requestId: ctx.requestId ?? UNIQUE_BUILD_JOB,
});

/**
 * Compares the published `schema` with the state rows (design 4.2): a field that newly has
 * `unique` gets the state row `building` (`started_at` now), a state row whose field no longer has
 * it (or is gone) is deleted. Each yields `{ job: 'records.unique.build', fieldId }`: the job builds
 * the keys of the first and deletes the keys of the second, in pages. One `Change` through
 * `commit` (event `records.unique.reconciled`); when nothing differs nothing is committed and the
 * list is empty.
 *
 * Every field of `schema` with `autoNumber` also yields `{ job: 'records.number.fill', fieldId }`,
 * on every call and whatever the state rows say (design D11): the fill is idempotent and ends at
 * once when no record lacks a number, whereas "no counter row yet" would miss the old records
 * whenever a create ran between the publish and this reconcile. Such a schema always commits the
 * change (its event lists the `numbered` field ids), so the caller can queue the fills in it.
 */
export async function reconcileFieldSettings(
  ctx: FieldSettingsContext,
): Promise<FieldSettingsJob[]> {
  const { db, schema } = ctx;
  const first = planOf(schema, await db.read((tx) => stateRows(tx, false)));
  if (first.started.length === 0 && first.stopped.length === 0 && first.numbered.length === 0) {
    return [];
  }
  const commit = ctx.commit ?? ((change) => commitChange(db, change));
  const change: Change<Plan> = {
    actor: systemActor(ctx),
    action: 'records.unique.reconcile',
    object: { kind: 'unique_fields', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const fields = [...new Set([...first.started.map((s) => s.fieldId), ...first.stopped])];
      for (const fieldId of fields.sort()) await fieldLock(tx, fieldId);
      const plan = planOf(schema, await stateRows(tx, true));
      for (const { fieldId, typeId } of plan.started) {
        await tx.query(
          `insert into tenant.record_unique_fields (tenant_id, field_id, type_id, state)
           values ($1::uuid, $2::uuid, $3::uuid, 'building')
           on conflict do nothing`,
          [tx.tenantId, fieldId, typeId],
        );
      }
      if (plan.stopped.length > 0) {
        await tx.query(
          `delete from tenant.record_unique_fields
           where tenant_id = $1::uuid
             and field_id in (select jsonb_array_elements_text($2::jsonb)::uuid)`,
          [tx.tenantId, JSON.stringify(plan.stopped)],
        );
      }
      return plan;
    },
    audit: (plan) => ({
      started: plan.started.map((s) => s.fieldId),
      stopped: plan.stopped,
      numbered: plan.numbered,
    }),
    events: (plan) => [
      {
        topic: 'records.unique.reconciled',
        payload: {
          started: plan.started.map((s) => s.fieldId),
          stopped: plan.stopped,
          numbered: plan.numbered,
        },
      },
    ],
  };
  const plan = await commit(change);
  return [
    ...[...plan.started.map((s) => s.fieldId), ...plan.stopped].map((fieldId) => ({
      job: UNIQUE_BUILD_JOB,
      fieldId,
    })),
    ...plan.numbered.map((fieldId) => ({ job: NUMBER_FILL_JOB, fieldId })),
  ];
}

// ---------- the build (design 4.2, 4.6) ----------

export interface UniqueBuildInput {
  fieldId: string;
  /** Records per page: 1 to `UNIQUE_PAGE_MAX`. */
  limit: number;
}

export interface UniqueBuildResult {
  /** The field's state after this call; null without a state row. */
  state: UniqueState | null;
  /** True when there is more to do: call again. */
  more: boolean;
}

type StoredState = {
  state: UniqueState;
  type_id: string;
  duplicates: number;
  sample: string[];
  cursor: string | null;
};

/** What one call did, for its audit row and event. */
interface PageResult {
  state: UniqueState | null;
  /** Records read (build) or keys deleted (otherwise). */
  count: number;
  more: boolean;
}

/** The field of `fieldId` in `schema` with its type, when it still asks for keys. */
function uniqueFieldOf(
  schema: SchemaView,
  fieldId: string,
): { type: RecordTypeDef; field: FieldDef } | null {
  for (const type of schema.types) {
    const field = type.fields.find((f) => f.id === fieldId);
    if (field) return wantsKeys(field) ? { type, field } : null;
  }
  return null;
}

async function stateOf(
  tx: { query: TenantWriteTx['query']; tenantId: string },
  fieldId: string,
  lock: boolean,
): Promise<StoredState | null> {
  const [row] = await tx.query<StoredState>(
    `select state, type_id::text as type_id, duplicates, sample, cursor::text as cursor
     from tenant.record_unique_fields where tenant_id = $1::uuid and field_id = $2::uuid
     ${lock ? 'for update' : ''}`,
    [tx.tenantId, fieldId],
  );
  return row ?? null;
}

/** Whether the field's keys are to be deleted: no state row, or `failed`. */
const deletes = (state: StoredState | null): boolean => state === null || state.state === 'failed';

/** One page of the build: up to `limit` live records after the cursor get their keys. */
async function buildPage(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  field: FieldDef,
  stored: StoredState,
  limit: number,
  now: Date,
): Promise<PageResult> {
  // The first page waits for every save that read the state rows before the field was building.
  if (stored.cursor === null) await typeLock(tx, type.id, false);
  const rows = await tx.query<{ id: string; vals: Values | null }>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.deleted_at is null
       and ($2::uuid is null or r.id > $2::uuid)
     order by r.id
     limit $3::int`,
    [type.id, stored.cursor, limit],
  );
  let duplicates = Number(stored.duplicates);
  const sample = [...(Array.isArray(stored.sample) ? stored.sample : [])];
  const note = (id: string) => {
    if (sample.length < UNIQUE_SAMPLE_MAX && !sample.includes(id)) sample.push(id);
  };
  for (const row of rows) {
    const hash = uniqueHash(field, row.vals?.[field.id]);
    if (hash === null) continue;
    const claim = await claimKey(tx, type, field, row.id, hash);
    if (claim.ok) continue;
    // The page read its records before it tried their keys: a record that gave the value away
    // or was deleted since (its save or delete kept the keys itself) is no duplicate.
    if (!(await holds(tx, type, field, row.id, hash))) continue;
    duplicates++;
    if (claim.holder !== '') note(claim.holder);
    note(row.id);
  }
  const last = rows.at(-1)?.id ?? stored.cursor;
  const more = rows.length === limit;
  let state: UniqueState = 'building';
  if (!more) state = duplicates === 0 ? 'active' : 'failed';
  await tx.query(
    `update tenant.record_unique_fields
     set state = $3::text, duplicates = $4::int, sample = $5::jsonb, cursor = $6::uuid,
         finished_at = case when $3::text = 'building' then null else $7::timestamptz end
     where tenant_id = $1::uuid and field_id = $2::uuid`,
    [tx.tenantId, field.id, state, duplicates, JSON.stringify(sample), last, now.toISOString()],
  );
  // A failed field's keys are deleted by the next calls.
  return { state, count: rows.length, more: more || state === 'failed' };
}

/** One page of deletes: up to `UNIQUE_DELETE_PAGE` keys of a field that is not enforced. */
async function deletePage(tx: TenantWriteTx, fieldId: string): Promise<number> {
  const rows = await tx.query(
    `delete from tenant.record_unique_keys k
     using (select value_hash from tenant.record_unique_keys
            where tenant_id = $1::uuid and field_id = $2::uuid
            limit $3::int) d
     where k.tenant_id = $1::uuid and k.field_id = $2::uuid and k.value_hash = d.value_hash
     returning 1`,
    [tx.tenantId, fieldId, UNIQUE_DELETE_PAGE],
  );
  return rows.length;
}

/**
 * One call of the job `records.unique.build` for field `fieldId` (design 4.6), a system write
 * without a policy:
 *
 * - state `building` and the field still `unique` in `schema`: one page of up to `limit` live
 *   records of the field's type, ordered by id after the state row's `cursor`, gets its keys
 *   (`on conflict do nothing`); a key another live record holds counts one duplicate and adds
 *   both ids to `sample` (at most 20). The page and the new cursor are one `Change` (event
 *   `records.unique.progress`). After the last page: no duplicate, `active` and `finished_at`;
 *   duplicates, `failed` with `duplicates` and `sample`, and the keys go in the next calls.
 * - no state row, or `failed`: deletes up to 5,000 of the field's keys per call, one `Change`
 *   each; nothing is committed once none is left.
 * - `active`, or `building` for a field the schema no longer marks: nothing to do.
 */
export async function buildUniqueKeys(
  ctx: SystemWriteContext,
  input: UniqueBuildInput,
): Promise<UniqueBuildResult> {
  const { fieldId, limit } = input ?? ({} as UniqueBuildInput);
  if (!Number.isInteger(limit) || limit < 1 || limit > UNIQUE_PAGE_MAX) {
    throw new RangeError(`buildUniqueKeys: limit is a whole number, 1 to ${UNIQUE_PAGE_MAX}`);
  }
  if (typeof fieldId !== 'string' || !UUID.test(fieldId)) return { state: null, more: false };
  const { db, schema } = ctx;
  const target = uniqueFieldOf(schema, fieldId);
  const look = await db.read(async (tx) => {
    const state = await stateOf(tx, fieldId, false);
    if (!deletes(state)) return { state, keys: false };
    const keys = await tx.query(
      `select 1 from tenant.record_unique_keys
       where tenant_id = $1::uuid and field_id = $2::uuid limit 1`,
      [tx.tenantId, fieldId],
    );
    return { state, keys: keys.length > 0 };
  });
  const current = look.state?.state ?? null;
  if (deletes(look.state) && !look.keys) return { state: current, more: false };
  if (current === 'active') return { state: current, more: false };
  if (current === 'building' && (!target || target.type.id !== look.state?.type_id)) {
    // The next reconcile deletes the state row and starts the job again.
    return { state: current, more: false };
  }

  const now = (ctx.now ?? (() => new Date()))();
  const commit = ctx.commit ?? ((change) => commitChange(db, change));
  const change: Change<PageResult> = {
    actor: systemActor(ctx),
    action: 'records.unique.build',
    object: { kind: 'field', id: fieldId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await fieldLock(tx, fieldId);
      const stored = await stateOf(tx, fieldId, true);
      if (deletes(stored)) {
        const count = await deletePage(tx, fieldId);
        return { state: stored?.state ?? null, count, more: count === UNIQUE_DELETE_PAGE };
      }
      const s = stored as StoredState;
      if (s.state !== 'building' || !target || target.type.id !== s.type_id) {
        return { state: s.state, count: 0, more: false };
      }
      return buildPage(tx, target.type, target.field, s, limit, now);
    },
    audit: (r) => ({ fieldId, state: r.state, count: r.count }),
    events: (r) => [
      { topic: 'records.unique.progress', payload: { fieldId, state: r.state, more: r.more } },
    ],
  };
  const result = await commit(change);
  return { state: result.state, more: result.more };
}
