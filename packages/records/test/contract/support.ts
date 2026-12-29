// Shared by the frozen tests of this folder. Frozen with them.
import { ExprError, type RecordTypeDef, type Values } from '../../src/contract.ts';
import { sampleSchema, testRecordTable } from '../../src/testing.ts';

export const STORAGES = ['json', 'table'] as const;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The sample type of one storage setting (records.md §7.1). */
export function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = sampleSchema().types.find((t) => t.storage === storage);
  if (!type) throw new Error(`sampleSchema() has no ${storage} type`);
  return type;
}
/**
 * The table of a type, for SQL text: a `json` type's table follows the layout of the run
 * (`tenant.records_v2` unless `RECORDS_TEST_LAYOUT=legacy`). With `RECORDS_TEST_PLACEMENT=moved`
 * it is the generated table of the run, except for a tenant made with `placement: 'shared'`.
 */
export const tableOf = (type: RecordTypeDef, placement?: 'shared'): string =>
  type.storage === 'json'
    ? placement !== 'shared' && process.env.RECORDS_TEST_PLACEMENT === 'moved'
      ? testRecordTable(type.id)
      : process.env.RECORDS_TEST_LAYOUT === 'legacy'
        ? 'tenant.records'
        : 'tenant.records_v2'
    : `tenant.${type.table}`;

export function fieldId(type: RecordTypeDef, key: string): string {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`sample type ${type.key} has no field ${key}`);
  return field.id;
}
/** `$<key>` is the id of the sample field with that short key; any other name stays. */
export const ref = (type: RecordTypeDef, name: string): string =>
  name.startsWith('$') ? fieldId(type, name.slice(1)) : name;

/** A copy of a case (expression, sort, group, measure) with every `field: '$<key>'` as an id. */
export function withIds<T>(type: RecordTypeDef, x: T): T {
  if (Array.isArray(x)) return x.map((y) => withIds(type, y)) as T;
  if (typeof x !== 'object' || x === null) return x;
  const entries = Object.entries(x).map(([k, y]) => [
    k,
    k === 'field' && typeof y === 'string' ? ref(type, y) : withIds(type, y),
  ]);
  return Object.fromEntries(entries) as T;
}
/** Values written under short keys, as the values of a record: keyed by field id. */
export const valuesById = (type: RecordTypeDef, values: object): Values =>
  Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldId(type, key), v]));

/** Runs `fn` and answers the reason of the ExprError it throws; any other outcome is a failure. */
export async function reasonOf(fn: () => unknown): Promise<string> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ExprError) return e.reason;
    throw e;
  }
  return 'no error was thrown';
}
