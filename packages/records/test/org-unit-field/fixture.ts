// What the tests of the field type `orgUnit` share (step T12CS03): the sample schema with three
// `orgUnit` fields on each type, and org units and memberships written with SQL as the table
// owner would (`@erp/records` must not import `@erp/permissions`, which owns these tables). On
// table storage the field `unit` is kept in the typed column `c_uuid` (the sample's `reference`
// field gives it up), the two others in the JSON column, so both ways a table type stores a
// value are covered.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import type { FieldDef, RecordTypeDef, SchemaView } from '../../src/index.ts';
import { sampleSchema } from '../../src/testing.ts';
import { asOwner } from '../links/delete-rules-fixture.ts';

export { asOwner };
export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

/** Fixed per storage for the run: `unit` (indexed), `home` and `home2` (default `creator`). */
export const ADDED = {
  json: { unit: newId(), home: newId(), home2: newId() },
  table: { unit: newId(), home: newId(), home2: newId() },
};

/** The typed column of `unit` on table storage: the one `uuid` column of the sample table. */
export const UNIT_COLUMN = 'c_uuid';

/** The sample schema, without `indexed` flags, plus the three `orgUnit` fields on each type. */
export function unitSchema(): SchemaView {
  return {
    types: sampleSchema().types.map((t) => {
      const ids = ADDED[t.storage];
      const typed = t.storage === 'table' ? { column: UNIT_COLUMN } : {};
      const extra: FieldDef[] = [
        { id: ids.unit, key: 'unit', type: 'orgUnit', indexed: true, ...typed },
        { id: ids.home, key: 'home', type: 'orgUnit', orgUnitDefault: 'creator' },
        { id: ids.home2, key: 'home2', type: 'orgUnit', orgUnitDefault: 'creator' },
      ];
      // The column moves to `unit`: the field that had it keeps its values in the JSON column.
      const plain = t.fields.map(({ indexed: _indexed, column, ...f }) =>
        column === undefined || column === UNIT_COLUMN ? f : { ...f, column },
      );
      return { ...t, fields: [...plain, ...extra] };
    }),
  };
}

export const typeIn = (schema: SchemaView, storage: Storage): RecordTypeDef => {
  const found = schema.types.find((t) => t.storage === storage);
  if (!found) throw new Error(`no ${storage} sample type`);
  return found;
};
export const fieldId = (type: RecordTypeDef, key: string): string => {
  const f = type.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${key}`);
  return f.id;
};

/** A new org unit of `tenant`, archived when asked; its id. */
export async function unitIn(tenant: TestTenant, archived = false): Promise<string> {
  const id = newId();
  await asOwner(
    tenant,
    `insert into tenant.org_units (tenant_id, id, parent_id, kind, name, archived_at)
     values ($1::uuid, $2::uuid, null, 'branch', '{"en":"Unit"}'::jsonb,
             case when $3 then now() end)`,
    [tenant.tenantId, id, archived],
  );
  return id;
}

/** Archives unit `id` of `tenant`. */
export const archive = (tenant: TestTenant, id: string) =>
  asOwner(tenant, 'update tenant.org_units set archived_at = now() where id = $1::uuid', [id]);

/** Makes `unit` the primary unit of `userId` in `tenant`. */
export const primaryUnit = (tenant: TestTenant, userId: string, unit: string) =>
  asOwner(
    tenant,
    `insert into tenant.user_org_units (tenant_id, user_id, org_unit_id, is_primary)
     values ($1::uuid, $2::uuid, $3::uuid, true)`,
    [tenant.tenantId, userId, unit],
  );

/** The error `fn` throws, or the text 'no error was thrown'. */
export const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
