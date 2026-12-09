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
  email_settings: (tenantId) => ({ row: { tenant_id: tenantId } }),
  email_senders: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      local_part: 'info',
      domain: 'mail.example.test',
      display_name: 'Test sender',
    },
  }),
  email_messages: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        idempotency_key: id,
        kind: 'email.test',
        audience: 'member',
        recipient: 'person@example.test',
        recipient_hash: 'a'.repeat(64),
        status: 'sent',
      },
    };
  },
  email_suppressions: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      address_hash: newId().replaceAll('-', '') + newId().replaceAll('-', ''),
      reason: 'manual',
    },
  }),
  staff_access: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      handoff_id: newId(),
      staff_id: newId(),
      staff_name: 'Test staff',
      user_id: newId(),
      started_at: '2026-01-01T10:00:00Z',
      expires_at: '2026-01-01T11:00:00Z',
    },
  }),
  config_object_revs: (tenantId) => ({
    row: { tenant_id: tenantId, object_id: newId(), from_version: 1, format: 2, entry: { n: 1 } },
  }),
  config_draft_entries: (tenantId) => ({
    row: { tenant_id: tenantId, object_id: newId(), format: 2, entry: { n: 1 } },
  }),
  integration_connections: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      key: 'test_connection',
      name: 'Test connection',
      connector: 'http',
      host: 'api.example.com',
    },
  }),
  connector_calls: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      connection_id: newId(),
      source: 'test',
      method: 'GET',
      host: 'api.example.com',
      path: '/items',
      duration_ms: 12,
    },
  }),
  org_units: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), kind: 'team', name: { en: 'Test unit' } },
  }),
  org_unit_closure: (tenantId) => {
    const id = newId();
    return { row: { tenant_id: tenantId, ancestor_id: id, descendant_id: id, depth: 0 } };
  },
  user_org_units: (tenantId) => ({
    row: { tenant_id: tenantId, user_id: newId(), org_unit_id: newId() },
  }),
  user_groups: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      key: `g_${newId().replace(/-/g, '').slice(-12)}`,
      name: { en: 'Test group' },
    },
  }),
  user_group_members: (tenantId) => ({
    row: { tenant_id: tenantId, group_id: newId(), user_id: newId() },
  }),
  legal_entities: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      code: `E${newId().replace(/-/g, '').slice(-7).toUpperCase()}`,
      base_currency: 'USD',
      is_default: false,
    },
  }),
  currencies: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      code: [...newId().replace(/-/g, '').slice(-3)]
        .map((h) => String.fromCharCode(65 + Number.parseInt(h, 16)))
        .join(''),
    },
  }),
  exchange_rates: (tenantId) => {
    const hex = newId().replace(/-/g, '');
    const year = 2000 + (Number.parseInt(hex.slice(-6, -3), 16) % 100);
    const month = 1 + (Number.parseInt(hex.slice(-3, -2), 16) % 12);
    const day = 1 + (Number.parseInt(hex.slice(-2), 16) % 28);
    return {
      row: {
        tenant_id: tenantId,
        rate_type: 'spot',
        base: 'USD',
        quote: 'SEK',
        day: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        rate: '1.5',
      },
    };
  },
  jobs_done: (tenantId) => ({
    row: { tenant_id: tenantId, outbox_id: newId(), job: 'test.job' },
  }),
};
