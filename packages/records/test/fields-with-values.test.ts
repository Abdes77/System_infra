// `fieldsWithValues` (review G of chain F, G9): which fields that are not live still have values in
// some record of the type, wherever the layout keeps them, deleted records included.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createRecordStore,
  type FieldDef,
  type FieldValue,
  fieldsWithValues,
  type RecordTypeDef,
} from '../src/index.ts';
import { insertRawRecord, sampleSchema } from '../src/testing.ts';

const allow = { allow: true } as const;
const tenants: string[] = [];
let db: TenantDb;
let other: TenantDb;

beforeAll(async () => {
  for (let n = 0; n < 2; n++) tenants.push((await createTestTenant()).tenantId);
  [db, other] = tenants.map((id) => getTenantDb(id)) as [TenantDb, TenantDb];
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe.each(['json', 'table'] as const)('%s storage', (storage) => {
  const sample = sampleSchema().types.find((t) => t.storage === storage) as RecordTypeDef;
  const custom = (key: string, type: 'text' | 'longText'): FieldDef => {
    const { column: _column, ...like } = sample.fields.find((f) => f.type === type) as FieldDef;
    return { ...like, id: newId(), key };
  };
  const [text, long, onlyDeleted, onlyNull, onlyOther, never] = [
    custom('was_text', 'text'),
    custom('was_long', 'longText'),
    custom('was_deleted', 'text'),
    custom('was_null', 'text'),
    custom('was_other', 'text'),
    custom('was_never', 'text'),
  ];
  const old = [text, long, onlyDeleted, onlyNull, onlyOther, never];
  const schema = { types: [{ ...sample, fields: [...sample.fields, ...old] }] };
  const storeOf = (on: TenantDb) =>
    createRecordStore({
      db: on,
      schema,
      policy: {
        types: {},
        all: { read: allow, create: allow, update: allow, delete: allow, hidden: [], readonly: [] },
      },
      actor: { userId: null, staffId: null, requestId: 'fields-with-values' },
    });
  const make = (on: TenantDb, values: Record<string, FieldValue | null>) =>
    storeOf(on).create(sample.id, { values });

  it('finds values in every place, of deleted records too, and nothing else', async () => {
    await make(db, { [text.id]: 'a' });
    await make(db, { [long.id]: 'a long text' });
    const gone = await make(db, { [onlyDeleted.id]: 'b' });
    await storeOf(db).remove(sample.id, gone.id, { expectedVersion: gone.version });
    await insertRawRecord(db, sample.id, { [onlyNull.id]: null } as never, { schema });
    await make(other, { [onlyOther.id]: 'c' });
    const ids = old.map((f) => f.id);
    // The type as it is now: none of the asked fields is live.
    expect(await db.read((tx) => fieldsWithValues(tx, sample, ids))).toEqual(
      [text.id, long.id, onlyDeleted.id].sort(),
    );
    expect(await db.read((tx) => fieldsWithValues(tx, sample, []))).toEqual([]);
  });
});
