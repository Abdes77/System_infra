// Registry of the frozen isolation test (packages/db/test/contract/sql-isolation.test.ts): one
// row factory per table of schema `tenant`, keyed by table name. The test inserts the rows for
// two tenants and fails on any catalog table without an entry, so the step that adds a tenant
// table adds its factory here.
//
// A factory returns the column values of one new row of the given tenant: `tenant_id`, the
// whole primary key and every column without a default. Ids are fresh on every call. Values
// are JSON; PostgreSQL casts each by its column type (`jsonb_populate_record`), so a uuid or a
// timestamp is a string and a `bytea` is a string like '\\x0102'.
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';

export interface TenantRows {
  row: JsonObject;
  /** Rows the row depends on (foreign keys), inserted before it in this order. */
  parents?: { table: string; row: JsonObject }[];
}
export type TenantRowFactory = (tenantId: string) => TenantRows;

export const tenantRows: Record<string, TenantRowFactory> = {
  audit_log: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      action: 'test.create',
      object_kind: 'test',
      object_id: newId(),
    },
  }),
  outbox: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), topic: 'test.created', payload: { n: 1 } },
  }),
  files: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      kind: 'test',
      content_type: 'application/octet-stream',
      size: 3,
      bytes: '\\x010203',
    },
  }),
  user_roles: (tenantId) => ({
    row: { tenant_id: tenantId, user_id: newId(), role_id: newId() },
  }),
  records: (tenantId) => ({ row: { tenant_id: tenantId, id: newId(), type_id: newId() } }),
  rt_sample: (tenantId) => ({ row: { tenant_id: tenantId, id: newId(), type_id: newId() } }),
  search_index: (tenantId) => ({
    row: { tenant_id: tenantId, type_id: newId(), record_id: newId(), tsv: "'test'" },
  }),
  record_index: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      type_id: newId(),
      record_id: newId(),
      field_id: newId(),
      v_num: 1,
    },
  }),
  record_index_fields: (tenantId) => ({
    row: { tenant_id: tenantId, type_id: newId(), field_id: newId() },
  }),
  config_versions: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      version: 1,
      doc: { schemaVersion: 1, objects: [] },
      pins: [],
      source: 'provision',
    },
  }),
  config_state: (tenantId) => ({ row: { tenant_id: tenantId, published_version: 1 } }),
  jobs_done: (tenantId) => ({
    row: { tenant_id: tenantId, outbox_id: newId(), job: 'test.job' },
  }),
  record_versions: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      type_id: newId(),
      record_id: newId(),
      version: 1,
      action: 'create',
    },
  }),
  record_links: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      from_type_id: newId(),
      from_record_id: newId(),
      field_id: newId(),
      to_record_id: newId(),
    },
  }),
  record_unique_fields: (tenantId) => ({
    row: { tenant_id: tenantId, field_id: newId(), type_id: newId(), state: 'building' },
  }),
  record_unique_keys: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      field_id: newId(),
      value_hash: newId(),
      type_id: newId(),
      record_id: newId(),
    },
  }),
  record_counters: (tenantId) => ({
    row: { tenant_id: tenantId, field_id: newId(), type_id: newId() },
  }),
  command_log: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      command_id: newId(),
      action: 'record.create',
      object_kind: 'record',
      object_id: newId(),
    },
  }),
  file_objects: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      kind: 'attachment',
      name: 'test.txt',
      content_type: 'text/plain',
      size: 3,
      status: 'uploading',
    },
  }),
};
