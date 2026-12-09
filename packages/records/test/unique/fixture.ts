// What the tests of the unique keys share (step T03S08; design part 03, D10): the sample schema
// with `unique` on every field that may carry it, the tenant tables as their owner sees them, and
// the loops that run the build of the keys and the delete rules the way their jobs do.
import { type Actor, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  buildUniqueKeys,
  createRecordStore,
  type FieldDef,
  type RecordStore,
  type RecordTypeDef,
  reconcileFieldSettings,
  type SchemaView,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { sampleSchema } from '../../src/testing.ts';
import { asOwner } from '../links/delete-rules-fixture.ts';

export {
  asOwner,
  drainRules,
  STORAGES,
  type Storage,
  typeIn,
} from '../links/delete-rules-fixture.ts';

/** The sample fields that get `unique`. */
export const UNIQUE_KEYS = ['text', 'number', 'date', 'email', 'phone', 'url', 'reference'];

const base = sampleSchema();
/** The target of the sample field `reference` and of `owner`: the `json` sample type. */
export const TARGET_ID = (base.types.find((t) => t.storage === 'json') as RecordTypeDef).id;
const OWNER = { json: newId(), table: newId() };

/**
 * The sample schema with `unique` on the fields of `keys` of both types, and `owner` (`reference`
 * to the `json` type, `cascade`, not unique) on each.
 */
export function uniqueSchema(keys: readonly string[] = UNIQUE_KEYS): SchemaView {
  return {
    types: base.types.map((t) => {
      const owner: FieldDef = {
        id: OWNER[t.storage],
        key: 'owner',
        type: 'reference',
        targetTypeId: TARGET_ID,
        onDelete: 'cascade',
      };
      const fields = t.fields.map((f) => (keys.includes(f.key) ? { ...f, unique: true } : f));
      return { ...t, fields: [...fields, owner] };
    }),
  };
}

export const fieldOf = (t: RecordTypeDef, key: string): string => {
  const field = t.fields.find((x) => x.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
/** Values keyed by field key, as values keyed by field id. */
export const byId = (t: RecordTypeDef, values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [fieldOf(t, k), v])) as never;

/** A store of the system policy over `schema`. */
export const storeOf = (db: TenantDb, schema: SchemaView, actor: Partial<Actor> = {}) =>
  createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { userId: newId(), staffId: null, requestId: 'test.unique', ...actor },
  }) as RecordStore;

/** The error `fn` throws, or the text 'no error was thrown'. */
export const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

/** True when `e` is the refusal `not_unique` of exactly the fields `fieldIds`. */
export const isNotUnique = (e: unknown, fieldIds: string[]): boolean =>
  e instanceof ValidationError &&
  JSON.stringify(e.issues) ===
    JSON.stringify(fieldIds.map((path) => ({ path, code: 'not_unique' })));

/**
 * Reconciles `schema` with the state rows and runs every job it returns to the end, in pages of
 * `limit`, as the job `records.unique.build` does. Returns the field ids of the jobs.
 */
export async function publishUnique(
  db: TenantDb,
  schema: SchemaView,
  limit = 500,
): Promise<string[]> {
  const jobs = await reconcileFieldSettings({ db, schema });
  for (const { fieldId } of jobs) await drainBuild(db, schema, fieldId, limit);
  return jobs.map((j) => j.fieldId);
}

/** Calls `buildUniqueKeys` for `fieldId` until it has nothing more to do; the number of calls. */
export async function drainBuild(
  db: TenantDb,
  schema: SchemaView,
  fieldId: string,
  limit = 500,
): Promise<number> {
  for (let calls = 1; calls < 1000; calls++) {
    const { more } = await buildUniqueKeys({ db, schema }, { fieldId, limit });
    if (!more) return calls;
  }
  throw new Error('drainBuild: the build did not end');
}

export interface StateRow {
  state: string;
  duplicates: number;
  sample: string[];
  cursor: string | null;
  finished: boolean;
}

/** The state row of `fieldId`, or undefined. */
export const stateOf = async (tenant: TestTenant, fieldId: string) =>
  (
    await asOwner<StateRow>(
      tenant,
      `select state, duplicates, sample, cursor::text as cursor, finished_at is not null as finished
       from tenant.record_unique_fields where field_id = $1::uuid`,
      [fieldId],
    )
  )[0];

/** The keys of `fieldId`: record ids in order. */
export const keysOf = async (tenant: TestTenant, fieldId: string) =>
  (
    await asOwner<{ record_id: string }>(
      tenant,
      `select record_id::text as record_id from tenant.record_unique_keys
       where field_id = $1::uuid order by record_id`,
      [fieldId],
    )
  ).map((r) => r.record_id);
