// Helpers of the tests of the job `records.index.fill` (records-index-fill.test.ts and the volume
// case records-index-fill-volume.slow.test.ts): a tenant on plan `standard` (feature `core`) with
// one `json` record type of its own, records written by plain SQL as the migrator into the table
// of the run's layout, a publish that flags fields `indexed`, and the check that a field's index
// entries are exactly what `indexValueSql` (the write path's expression) gives for every live
// record.
import type { ConfigDoc, ConfigObject } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, publish } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { createRecordStore, type RecordStore, type SchemaView } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { indexColumnOf, indexValueSql } from '../../../records/src/store/index-entries.ts';
import { seedTenant } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { unique } from '../request-path/support.ts';

const actor = { userId: null, staffId: null, requestId: 'records-index-fill-test' };
const en = (text: string) => ({ en: text });

export interface FillTenant {
  tenantId: string;
  db: TenantDb;
  typeId: string;
  /** Field ids by key: `name` (text), `n1` and `n2` (number). */
  fields: { name: string; n1: string; n2: string };
}

const fieldObject = (
  id: string,
  key: string,
  typeId: string,
  type: 'text' | 'number',
  order: number,
  indexed: boolean,
): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, type, name: en(key), order, ...(indexed ? { indexed: true } : {}) },
  }) as ConfigObject;

/** A provisioned tenant with one `json` type and no field flagged. */
export async function fillTenant(): Promise<FillTenant> {
  const seeded = await seedTenant({
    subdomain: unique('rif'),
    plan: 'standard',
    users: [`${unique('own')}@example.test`],
  });
  const db = getTenantDb(seeded.tenantId);
  const typeId = newId();
  const fields = { name: newId(), n1: newId(), n2: newId() };
  const doc = {
    schemaVersion: 1,
    objects: [
      {
        id: typeId,
        kind: 'record_type',
        key: 'x_fill',
        rev: 1,
        body: {
          name: en('Fill'),
          pluralName: en('Fills'),
          storage: 'json',
          labelFieldId: fields.name,
        },
      } as ConfigObject,
      fieldObject(fields.name, 'x_name', typeId, 'text', 1, false),
      fieldObject(fields.n1, 'x_n1', typeId, 'number', 2, false),
      fieldObject(fields.n2, 'x_n2', typeId, 'number', 3, false),
    ],
  } as ConfigDoc;
  await commitVersion(db, actor, { source: 'provision', expectedVersion: null, pins: [], doc });
  return { tenantId: seeded.tenantId, db, typeId, fields };
}

/** Publishes a version in which the fields `ids` of the tenant's type are flagged `indexed`. */
export async function flagIndexed(t: FillTenant, ids: readonly string[]): Promise<number> {
  const draft = await getDraft(t.db);
  if (!draft) throw new Error('flagIndexed: the tenant is not provisioned');
  const ops = draft.doc.objects
    .filter((o) => o.kind === 'field' && ids.includes(o.id))
    .map((o) => ({ op: 'update' as const, id: o.id, body: { ...o.body, indexed: true } }));
  if (ops.length !== ids.length) throw new Error('flagIndexed: a field is not in the document');
  const after = await applyDraftOps(t.db, actor, { expectedRev: draft.rev, ops });
  const info = await publish(t.db, actor, {
    baseVersion: after.baseVersion,
    expectedRev: after.rev,
  });
  return info.version;
}

/** Plain SQL as `role` with the tenant set; committed. */
export function asRole<T>(
  role: 'migrator' | 'admin',
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withConn(role, 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/**
 * Writes `count` live records of the tenant's type by plain SQL as the migrator, into the table
 * of the run's layout, in chunks of 10,000: `n1` is `i` except every fifth record (no value),
 * `n2` is `2 * i`. Returns the ids in order.
 */
export async function insertRecords(t: FillTenant, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let start = 0; start < count; start += 10_000) {
    const chunk: string[] = [];
    const data: string[] = [];
    for (let i = start; i < Math.min(count, start + 10_000); i++) {
      chunk.push(newId());
      data.push(
        JSON.stringify({
          [t.fields.name]: `r${i}`,
          ...(i % 5 === 0 ? {} : { [t.fields.n1]: i }),
          [t.fields.n2]: 2 * i,
        }),
      );
    }
    await asRole(
      'migrator',
      t.tenantId,
      `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
       select $1::uuid, r.id, $2::uuid, r.d::jsonb from unnest($3::uuid[], $4::text[]) as r(id, d)`,
      [t.tenantId, t.typeId, chunk, data],
    );
    ids.push(...chunk);
  }
  return ids;
}

/** The record store of the tenant over its published schema, with every right. */
export async function storeOf(t: FillTenant): Promise<RecordStore> {
  return createRecordStore({
    db: t.db,
    schema: await defaultSchemaOf(t.tenantId),
    policy: systemPolicy(),
    actor,
  });
}

/** The state row of a field: `null` when it has none. */
export async function stateOf(
  t: FillTenant,
  fieldId: string,
): Promise<{ ready: boolean; fill_after: string | null } | null> {
  const [row] = await asRole<{ ready: boolean; fill_after: string | null }>(
    'admin',
    t.tenantId,
    `select ready, fill_after::text from tenant.record_index_fields
      where type_id = $1::uuid and field_id = $2::uuid`,
    [t.typeId, fieldId],
  );
  return row ?? null;
}

/**
 * The field's entries and what `indexValueSql` gives for every live record with a value, both as
 * `<record id>=<value>` in id order: equal when the index holds the field exactly.
 */
export async function entriesAndExpected(
  t: FillTenant,
  fieldId: string,
): Promise<{ entries: string[]; expected: string[] }> {
  const view: SchemaView = await defaultSchemaOf(t.tenantId);
  const type = view.types.find((x) => x.id === t.typeId);
  const field = type?.fields.find((f) => f.id === fieldId);
  if (!type || !field) throw new Error('entriesAndExpected: no such field');
  const value = indexValueSql(type, field);
  const column = indexColumnOf(field) as string;
  const expected = await asRole<{ e: string }>(
    'admin',
    t.tenantId,
    `select r.id::text || '=' || (${value})::text as e from ${testRecordTable()} r
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
        and (${value}) is not null
      order by r.id`,
    [t.tenantId, t.typeId],
  );
  const entries = await asRole<{ e: string }>(
    'admin',
    t.tenantId,
    `select i.record_id::text || '=' || i.${column}::text as e from ${testIndexTable()} i
      where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid
      order by i.record_id`,
    [t.tenantId, t.typeId, fieldId],
  );
  return { entries: entries.map((r) => r.e), expected: expected.map((r) => r.e) };
}

/** Removes the tenants and what the job queue keeps of them. */
export async function dropTenants(tenantIds: readonly string[]): Promise<void> {
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenantIds]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenantIds]);
  });
  for (const id of tenantIds) await purgeTenant(id);
}
