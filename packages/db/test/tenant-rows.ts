// Registry of the frozen isolation test (packages/db/test/contract/sql-isolation.test.ts): one
// row factory per table of schema `tenant`, keyed by table name. The test inserts the rows for
// two tenants and fails on any catalog table without an entry, so the step that adds a tenant
// table adds its factory here.
//
// A factory returns the column values of one new row of the given tenant: `tenant_id`, the
// whole primary key and every column without a default. Ids are fresh on every call. Values
// are JSON; PostgreSQL casts each by its column type (`jsonb_populate_record`), so a uuid or a
// timestamp is a string and a `bytea` is a string like '\\x0102'.
import { createHash } from 'node:crypto';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';

export interface TenantRows {
  row: JsonObject;
  /** Rows the row depends on (foreign keys), inserted before it in this order. */
  parents?: { table: string; row: JsonObject }[];
}
export type TenantRowFactory = (tenantId: string) => TenantRows;

/** A new portal user of `tenantId` (an `invited` person, tied to no record). */
function portalUserRow(tenantId: string): JsonObject & { id: string } {
  const id = newId();
  return { tenant_id: tenantId, id, email: `person-${id}@example.test`, name: 'Portal user' };
}

/** A new payment of `tenantId`, `started`, 10.00 EUR (TWS9, migration 4531). */
function paymentRow(tenantId: string): JsonObject & { id: string } {
  return {
    tenant_id: tenantId,
    id: newId(),
    purpose: 'test',
    reference_id: newId(),
    command_id: newId(),
    amount_minor: 1000,
    currency: 'EUR',
    lines: [{ name: 'A thing', quantity: 1, unitMinor: 1000 }],
    automatic_tax: false,
    success_url: 'https://shop.example.test/thanks',
    cancel_url: 'https://shop.example.test/cart',
    account_id: 'acct_test',
    pay_token_hash: createHash('sha256').update(newId()).digest('hex'),
    pay_until: '2030-01-07T22:00:00Z',
    state: 'started',
  };
}

/** A legal entity of `tenantId`, not the default one. */
function legalEntityRow(tenantId: string): JsonObject & { id: string } {
  return {
    tenant_id: tenantId,
    id: newId(),
    code: `E${newId().replace(/-/g, '').slice(-7).toUpperCase()}`,
    base_currency: 'USD',
    is_default: false,
  };
}

/** A new, already expired AI conversation of `tenantId` (an unclosed one of a random user). */
function aiConversationRow(tenantId: string): JsonObject & { id: string } {
  return {
    tenant_id: tenantId,
    id: newId(),
    user_id: newId(),
    access_digest: createHash('sha256').update(newId()).digest('hex'),
    expires_at: '2020-01-01T00:00:00Z',
  };
}

/**
 * A row of a table with a generated column in its primary key. PostgreSQL refuses an insert that
 * names such a column, yet the tests find the row again by its whole key: the generated values are
 * no column to insert (no own enumerable key) but are in the row's JSON, by which it is found.
 */
function withGenerated(row: JsonObject, generated: JsonObject): JsonObject {
  return Object.defineProperty({ ...row }, 'toJSON', {
    enumerable: false,
    value: () => ({ ...row, ...generated }),
  });
}

/**
 * Four dimension values of a stored total, and their `tenant.totals_key`: the SHA-256 of
 * PostgreSQL's text of them. All have a value, because a JSON `null` in a `jsonb` column does not
 * survive the JSON of a row (`jsonb_populate_record` reads it as SQL null).
 */
const TOTALS_KEYS: JsonObject = { k1: 'open', k2: 1, k3: true, k4: 'a' };
const TOTALS_KH = `\\x${createHash('sha256').update('["open", 1, true, "a"]').digest('hex')}`;
/** A new website of `tenantId`: status `new`, nothing approved. */
function siteRow(tenantId: string): JsonObject & { id: string } {
  return { tenant_id: tenantId, id: newId(), name: 'Example Plumbing' };
}

/** A new website of `tenantId` with its first version, a row each. */
function siteWithVersion(tenantId: string): {
  site: JsonObject & { id: string };
  version: JsonObject & { id: string };
} {
  const site = siteRow(tenantId);
  const doc = { format: 1, name: `Example Plumbing ${site.id}` };
  const version = {
    tenant_id: tenantId,
    id: newId(),
    site_id: site.id,
    number: 1,
    origin: 'person',
    doc,
    sha256: createHash('sha256').update(JSON.stringify(doc)).digest('hex'),
  };
  return { site, version };
}

/** A row of a table whose rows belong to a website, with its new website as the parent. */
function ofSite(tenantId: string, row: JsonObject): TenantRows {
  const site = siteRow(tenantId);
  return {
    parents: [{ table: 'sites', row: site }],
    row: { tenant_id: tenantId, site_id: site.id, ...row },
  };
}

/** A draft invoice of `tenantId`; its legal entity is an id, checked only when it is posted. */
function draftInvoiceRow(tenantId: string): JsonObject & { id: string } {
  return { tenant_id: tenantId, id: newId(), type_id: newId(), legal_entity_id: newId() };
}

/** A row of a table whose rows belong to an invoice, with its draft invoice as the parent. */
function ofDraftInvoice(tenantId: string): TenantRows {
  const invoice = draftInvoiceRow(tenantId);
  return {
    row: { tenant_id: tenantId, id: newId(), type_id: newId(), invoice_id: invoice.id },
    parents: [{ table: 'rt_invoice', row: invoice }],
  };
}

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
  // T11A: the dated twins (packages/db/migrations/tenant/1121, 1122); an id of `newId()` lands
  // in the part of its millisecond, or in the default part when no part holds it yet.
  audit_log_v2: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      action: 'test.create',
      object_kind: 'test',
      object_id: newId(),
    },
  }),
  outbox_v2: (tenantId) => ({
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
  records_v2: (tenantId) => ({ row: { tenant_id: tenantId, id: newId(), type_id: newId() } }),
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
  record_index_v2: (tenantId) => ({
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
  integration_oauth: (tenantId) => ({
    row: { tenant_id: tenantId, connection_id: newId(), flow: 'code' },
  }),
  api_keys: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      name: 'Test key',
      role_id: newId(),
      secret_hash: createHash('sha256').update(newId()).digest('hex'),
      last4: 'a1b2',
      created_by: newId(),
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
  workflow_definitions: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      workflow_id: newId(),
      hash: createHash('sha256').update(newId()).digest('hex'),
      body: { steps: [] },
    },
  }),
  workflow_runs: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      workflow_id: newId(),
      def_hash: createHash('sha256').update(newId()).digest('hex'),
      config_version: 1,
      trigger_kind: 'button',
      trigger_key: newId(),
      principal_kind: 'user',
      principal_user_id: newId(),
      status: 'running',
    },
  }),
  workflow_step_runs: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      run_id: newId(),
      step_id: newId(),
      seq: 1,
      status: 'queued',
      command_id: newId(),
    },
  }),
  workflow_approvals: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      run_id: newId(),
      step_run_id: newId(),
      workflow_id: newId(),
      title: { en: 'Approve {record}' },
      mode: 'any',
    },
  }),
  workflow_approval_assignees: (tenantId) => ({
    row: { tenant_id: tenantId, approval_id: newId(), user_id: newId(), added_by: 'step' },
  }),
  workflow_schedules: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      workflow_id: newId(),
      rev: 1,
      spec: { kind: 'schedule', every: 'day' },
      next_at: '2026-12-11T08:00:00Z',
    },
  }),
  workflow_hooks: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), workflow_id: newId(), secret_box: { v: 1 } },
  }),
  workflow_hook_receipts: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      hook_id: newId(),
      digest: createHash('sha256').update(newId()).digest('hex'),
    },
  }),
  workflow_usage: (tenantId) => ({ row: { tenant_id: tenantId, day: '2026-12-10' } }),
  webhook_endpoints: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      name: 'Test endpoint',
      url: 'https://hooks.example.com/in',
      host: 'hooks.example.com',
      events: ['record.created'],
      role_id: newId(),
      secret_box: { v: 1 },
    },
  }),
  webhook_deliveries: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      endpoint_id: newId(),
      event_id: newId(),
      topic: 'record.created',
    },
  }),
  imports: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      type_id: newId(),
      mode: 'create',
      header: ['name'],
      rows: 1,
      created_by: newId(),
    },
  }),
  import_chunks: (tenantId) => ({
    row: { tenant_id: tenantId, import_id: newId(), seq: 0, first_row: 0, lines: [] },
  }),
  // The intake core (TIMPS1, migrations 4000 to 4003). Free text carries the tenant's id, so a
  // leaked row names its tenant. The restore's tests fill every `restore` table from these
  // factories and expect the live rows to equal the snapshot afterwards; the replay hook
  // `intake.stop` (TIMPS1S10b) stops active runs, clears `preview_run_id` and `plan_to_ask` and
  // sets a `staged` source back to `uploaded`. So the rows here are ones it leaves alone: a
  // project without a preview and with nothing left to ask, a run that is `done`, a source that
  // is `uploaded`. Do not change these to an active run or a staged source.
  intake_projects: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      name: `Move of ${tenantId}`,
      owner_user_id: newId(),
      source_kind: 'files',
      plan_to_ask: [],
      preview_run_id: null,
    },
  }),
  intake_runs: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      project_id: newId(),
      kind: 'collect',
      state: 'done',
      counts: { objects: { [`contacts ${tenantId}`]: { rows: 1 } } },
    },
  }),
  intake_sources: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      project_id: newId(),
      file_id: newId(),
      name: `contacts ${tenantId}.csv`,
      size: 3,
      state: 'uploaded',
    },
  }),
  intake_objects: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      object_no: 1,
      object_key: `contacts ${tenantId}`,
      name: `contacts ${tenantId}`,
      columns: ['Name'],
      signature: createHash('sha256').update('name').digest('hex'),
      rows: 1,
      profiles: [],
      state: 'ready',
    },
  }),
  intake_source_info: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      kind: 'users',
      object: '',
      seq: 0,
      items: [{ name: `Person of ${tenantId}` }],
      run_id: newId(),
    },
  }),
  intake_rows: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      object_no: 1,
      row_no: 1,
      cells: [`Person of ${tenantId}`, null],
    },
  }),
  intake_keys: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      object_no: 1,
      column_no: 0,
      key_hash: createHash('sha256').update(tenantId).digest('hex'),
      row_no: 1,
    },
  }),
  intake_links: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      source_object: `contacts ${tenantId}`,
      source_key: 'i:1',
      type_id: newId(),
      record_id: newId(),
      record_version: 1,
      run_id: newId(),
    },
  }),
  intake_writes: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      command_id: newId(),
      run_id: newId(),
      seq: 1,
      object_no: 1,
      row_no: 1,
      type_id: newId(),
      record_id: newId(),
      source_object: `contacts ${tenantId}`,
      source_key: 'i:1',
      state: 'written',
      action: 'create',
      written_version: 1,
    },
  }),
  // TIMPC (migration 4010): a proposal nobody settled, for a field the workspace lacks.
  intake_setup: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      project_id: newId(),
      revision: newId(),
      state: 'proposed',
      wishes: {
        language: 'en',
        types: [{ key: 't', label: `Visit ${tenantId}`, pluralLabel: `Visits ${tenantId}` }],
        fields: [],
        options: [],
      },
      items: [
        {
          key: 't',
          kind: 'type',
          label: `Visit ${tenantId}`,
          detail: '',
          objectId: newId(),
          choice: 'create',
          notes: [],
        },
      ],
      plan_version: 1,
    },
  }),
  import_schedules: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      name: 'Nightly import',
      connection_id: newId(),
      connection_pin: createHash('sha256').update(newId()).digest('hex'),
      operation: 'request',
      rows: { format: 'json', pointer: '' },
      mapping: [{ from: 'name', fieldId: newId() }],
      type_id: newId(),
      schedule: { every: 'day', hour: 8, minute: 0, timeZone: 'UTC' },
      owner_user_id: newId(),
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
  legal_entities: (tenantId) => ({ row: legalEntityRow(tenantId) }),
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
  country_pack_entities: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      legal_entity_id: newId(),
      pack_id: 'xa',
      pack_version: '2026-01-01',
    },
  }),
  tax_entity_settings: (tenantId) => ({
    row: { tenant_id: tenantId, legal_entity_id: newId(), pack_id: 'xa' },
  }),
  tax_registrations: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      legal_entity_id: newId(),
      country: 'SE',
      scheme: 'vat',
      valid_from: '2026-01-01',
    },
  }),
  tax_vat_checks: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      country: 'SE',
      number: '556000000001',
      status: 'valid',
      source: 'fixture',
      checked_at: '2026-12-22T10:00:00.000Z',
    },
  }),
  period_locks: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      legal_entity_id: newId(),
      area: 'sales',
      locked_through: '2026-01-31',
    },
  }),
  rt_invoice: (tenantId) => ({ row: draftInvoiceRow(tenantId) }),
  rt_invoice_line: ofDraftInvoice,
  // Its `invoice_id` is a system column: an app role needs the setting of 1510 to insert the row.
  rt_invoice_tax: ofDraftInvoice,
  document_renders: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      type_id: newId(),
      document_id: newId(),
      kind: 'pdf',
      file_id: newId(),
      content_type: 'application/pdf',
      bytes: 3,
      sha256: createHash('sha256').update(newId()).digest('hex'),
    },
  }),
  invoicing_settings: (tenantId) => ({
    row: { tenant_id: tenantId, legal_entity_id: newId() },
  }),
  // The period guard of 1510 asks for the legal entity; no lock is ever made for this new one.
  invoicing_payments: (tenantId) => {
    const entity = legalEntityRow(tenantId);
    return {
      row: {
        tenant_id: tenantId,
        id: newId(),
        document_id: newId(),
        legal_entity_id: entity.id,
        paid_on: '2026-03-15',
        amount: 12_500,
        currency: 'SEK',
        method: 'bank',
      },
      parents: [{ table: 'legal_entities', row: entity }],
    };
  },
  jobs_done: (tenantId) => ({
    row: { tenant_id: tenantId, outbox_id: newId(), job: 'test.job' },
  }),
  // Never the key `records`: a test tenant may have that row already (design part-02 2.15).
  storage_state: (tenantId) => ({
    row: { tenant_id: tenantId, key: `k1.${newId()}`, value: 'test' },
  }),
  // `seq` is part of the key, so the row names it; far above what the identity hands out.
  records_copy_dirty: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      seq: 1_000_000_000_000 + Math.floor(Math.random() * 1_000_000_000_000),
      id: newId(),
    },
  }),
  record_counts: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      type_id: newId(),
      live_count: 3,
      counted_at: '2026-12-09T10:00:00.000Z',
    },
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
  notifications: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), user_id: newId(), kind: 'system.test' },
  }),
  notification_prefs: (tenantId) => ({
    row: { tenant_id: tenantId, user_id: newId(), kind: 'system.test' },
  }),
  notification_defaults: (tenantId) => ({ row: { tenant_id: tenantId, kind: 'system.test' } }),
  notification_users: (tenantId) => ({ row: { tenant_id: tenantId, user_id: newId() } }),
  push_subscriptions: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        user_id: newId(),
        endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
        endpoint_hash: createHash('sha256').update(newId()).digest('hex'),
      },
    };
  },
  comments: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      type_id: newId(),
      record_id: newId(),
      author_id: newId(),
      body: 'x',
    },
  }),
  activity: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      type_id: newId(),
      record_id: newId(),
      kind: 'test.entry',
    },
  }),
  device_settings: (tenantId) => ({ row: { tenant_id: tenantId, mode: 'memory' } }),
  // The sign-in policy (T05S02, tenant migration 0500): one row per tenant.
  signin_policy: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      methods: ['email-code', 'passkey'],
      second_factor: 'required',
      idle_minutes: 720,
      remember_idle_days: 30,
      absolute_hours: 2160,
    },
  }),
  // The network allow-list (T12FS01, tenant migration 1215): one row per tenant.
  network_policy: (tenantId) => ({
    row: { tenant_id: tenantId, cidrs: ['203.0.113.0/24', '2001:db8::/32'] },
  }),
  // T13D (migration 1320): the conversation is already expired (`expires_at` in the past), so the
  // daily job's case finds one in each other tenant that one tenant's run must not touch.
  ai_conversations: (tenantId) => ({ row: aiConversationRow(tenantId) }),
  ai_messages: (tenantId) => {
    const conversation = aiConversationRow(tenantId);
    return {
      parents: [{ table: 'ai_conversations', row: conversation }],
      row: {
        tenant_id: tenantId,
        conversation_id: conversation.id,
        seq: 1,
        id: newId(),
        role: 'user',
        parts: [{ type: 'text', text: 'How many open orders?' }],
      },
    };
  },
  // T13B (migration 1330): a proposal to create a record, in a conversation of its own.
  ai_proposals: (tenantId) => {
    const conversation = aiConversationRow(tenantId);
    return {
      parents: [{ table: 'ai_conversations', row: conversation }],
      row: {
        tenant_id: tenantId,
        id: newId(),
        conversation_id: conversation.id,
        message_seq: 2,
        user_id: String(conversation.user_id),
        kind: 'create',
        type_id: newId(),
        record_id: newId(),
        values: { [newId()]: 'Proposed name' },
        command_id: newId(),
        expires_at: '2020-01-01T01:00:00Z',
      },
    };
  },
  design_settings: (tenantId) => ({ row: { tenant_id: tenantId, pack: 'compact-dark-topbar' } }),
  // Sign-in by company (T12E, tenant migration 1210): the connection, link and replay rows and
  // the directory feed. No foreign keys, so no parents.
  sso_domains: (tenantId) => ({
    row: { tenant_id: tenantId, domain: `d${newId()}.example.test`, token: 'k1' },
  }),
  sso_connections: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), protocol: 'oidc', name: 'Company' },
  }),
  sso_identities: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      connection_id: newId(),
      subject: `s-${newId()}`,
      user_id: newId(),
      email: 'person@example.test',
    },
  }),
  sso_link_codes: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      connection_id: newId(),
      subject: 's',
      user_id: newId(),
      code_hash: 'h',
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  sso_replay: (tenantId) => ({
    row: { tenant_id: tenantId, assertion_id: `a-${newId()}`, expires_at: '2030-01-01T00:00:00Z' },
  }),
  scim_tokens: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), name: 'Feed', token_hash: `h-${newId()}` },
  }),
  directory_users: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), user_id: newId(), user_name: 'person@example.test' },
  }),
  directory_groups: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), display_name: 'Everyone' },
  }),
  directory_group_members: (tenantId) => ({
    row: { tenant_id: tenantId, group_id: newId(), directory_user_id: newId() },
  }),
  directory_group_map: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      group_id: newId(),
      target_kind: 'role',
      target_id: newId(),
    },
  }),
  computed_fields: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      field_id: newId(),
      type_id: newId(),
      formula_hash: createHash('sha256').update('save:1').digest('hex'),
      state: 'filling',
    },
  }),
  formula_links: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      field_id: newId(),
      source_record_id: newId(),
      target_record_id: newId(),
    },
  }),
  record_counter_scopes: (tenantId) => ({
    row: { tenant_id: tenantId, field_id: newId(), scope: '2026|', type_id: newId() },
  }),
  // Offline use (T21B, migration 2100). `role_ids` and `filter` may be null.
  offline_settings: (tenantId) => ({
    row: { tenant_id: tenantId, allowed: true, max_days: 5, role_ids: [newId()] },
  }),
  offline_working_sets: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      type_id: newId(),
      filter: { v: 1, root: { op: 'true' } },
      max_rows: 100,
    },
  }),
  offline_devices: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), user_id: newId(), label: 'Chrome on Android' },
  }),
  // Unified inbox (TINB, migrations 3600 to 3606).
  inbox_settings: (tenantId) => ({ row: { tenant_id: tenantId } }),
  inbox_channels: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        kind: 'test',
        name: 'Test channel',
        external_id: `test-${id}`,
      },
    };
  },
  inbox_identities: (tenantId) => {
    const id = newId();
    return {
      row: { tenant_id: tenantId, id, channel_id: newId(), external_id: `visitor-${id}` },
    };
  },
  inbox_threads: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      conversation_id: newId(),
      type_id: newId(),
      channel_id: newId(),
      identity_id: newId(),
    },
  }),
  inbox_messages: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      message_id: newId(),
      type_id: newId(),
      conversation_id: newId(),
      channel_id: newId(),
      direction: 'in',
      state: 'stored',
      command_id: newId(),
    },
  }),
  inbox_message_parts: (tenantId) => ({
    row: { tenant_id: tenantId, message_id: newId(), part: 1, state: 'sent' },
  }),
  inbox_identity_keys: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        kind: 'email',
        value: `person-${id}@example.test`,
        identity_id: id,
        lead_id: newId(),
      },
    };
  },
  inbox_lead_state: (tenantId) => ({
    row: { tenant_id: tenantId, lead_id: newId(), type_id: newId() },
  }),
  // Meta and widget channels (TINB2, migrations 3610 and 3611).
  inbox_widget_sessions: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        channel_id: newId(),
        visitor_id: `visitor-${id}`,
        origin: 'https://shop.example.test',
        expires_at: '2030-01-01T00:00:00Z',
      },
    };
  },
  inbox_wa_templates: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      channel_id: newId(),
      name: `order_update_${newId().replaceAll('-', '')}`,
      language: 'en_US',
      status: 'approved',
    },
  }),
  // AI replies of the inbox (TINB3, migration 3621).
  inbox_ai_turns: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      conversation_id: newId(),
      seq: 1,
      task: 'inbox.reply',
      outcome: 'replied',
    },
  }),
  // Lead qualification and merging of the inbox (TINB4, migration 3630).
  inbox_lead_assessments: (tenantId) => ({
    row: { tenant_id: tenantId, lead_id: newId(), type_id: newId() },
  }),
  inbox_merge_suggestions: (tenantId) => {
    // The pair is stored ordered.
    const [lead, other] = [newId(), newId()].sort();
    return {
      row: {
        tenant_id: tenantId,
        id: newId(),
        type_id: newId(),
        lead_id: lead as string,
        other_lead_id: other as string,
        reason: 'shared_channel_key',
        key_kind: 'email',
      },
    };
  },
  inbox_identity_confirmations: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      suggestion_id: newId(),
      identity_id: newId(),
      from_lead_id: newId(),
      confirmed_by: newId(),
    },
  }),
  module_settings: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      module: 'test',
      key: `test.k${newId().replaceAll('-', '').slice(-12)}`,
      value: { n: 1 },
    },
  }),
  // Meeting scheduling (TSCH, migrations 3720, 3721 and 3724).
  schedule_settings: (tenantId) => ({ row: { tenant_id: tenantId } }),
  schedule_holds: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      booking_id: newId(),
      type_id: newId(),
      starts_at: '2030-01-07T09:00:00Z',
      ends_at: '2030-01-07T09:30:00Z',
      state: 'held',
      source: 'manual',
    },
  }),
  schedule_calendly: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      connection_id: newId(),
      route_key: 'k'.repeat(43),
      signing_box: { v: 1 },
    },
  }),
  // Advertising money (TADY, migration 4105). Neither app role may update or delete an
  // `ads_funds` row: those cases answer 42501.
  ads_funds: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      source_key: `paid:${newId()}`,
      kind: 'received',
      media_minor: 10000,
      fee_minor: 1500,
      tax_minor: 0,
      currency: 'USD',
    },
  }),
  ads_charges: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      purpose: 'first',
      period: '2030-01',
      through_month: '2030-01',
      budget_minor: 10000,
      media_minor: 10000,
      fee_minor: 1500,
      fee_bp: 1500,
      currency: 'USD',
    },
  }),
  // Collection ended long ago and the refund has arrived, so that a tenant with a row of every table
  // can be deleted: money that is not settled holds a deletion (Q41.522).
  ads_funding: (tenantId) => ({
    row: { tenant_id: tenantId, stopped_at: '2020-01-01T00:00:00Z' },
  }),
  ads_refunds: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      charge_id: newId(),
      media_minor: 4000,
      fee_minor: 600,
      tax_minor: 0,
      currency: 'USD',
      cause: 'stopped',
      via: 'credit_note',
      refund_minor: 4600,
      credit_minor: 0,
      state: 'done',
    },
  }),
  // Tenant payments (TWS9, migrations 4531 to 4533). A refund is stored by the owner only here:
  // the app's role is refused one of a payment without money, and a new payment has none.
  payments: (tenantId) => ({ row: paymentRow(tenantId) }),
  payment_events: (tenantId) => {
    const payment = paymentRow(tenantId);
    return {
      parents: [{ table: 'payments', row: payment }],
      row: {
        tenant_id: tenantId,
        event_id: `evt_${newId()}`,
        payment_id: payment.id,
        type: 'checkout.session.completed',
        outcome: 'changed',
        at: '2030-01-07T09:00:00Z',
      },
    };
  },
  payment_refunds: (tenantId) => {
    const payment = paymentRow(tenantId);
    return {
      parents: [{ table: 'payments', row: payment }],
      row: {
        tenant_id: tenantId,
        id: newId(),
        payment_id: payment.id,
        command_id: newId(),
        amount_minor: 100,
        state: 'asked',
      },
    };
  },
  // Tests with real visitors or cases (TAB1, migration 4301): a started test, one unit, one event.
  experiments: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      kind: 'test.kind',
      subject: newId(),
      name: 'Test',
      delivery: 'drawn',
      watched_by: 'engine',
      state: 'running',
      versions: [
        { key: 'a', ref: 'now', content: { text: 'A' }, droppedAt: null, dropCode: null },
        { key: 'b', ref: 'new', content: { text: 'B' }, droppedAt: null, dropCode: null },
      ],
      stages: [{ no: 1, from: '2026-01-01T10:00:00.000Z', shares: { a: 5000, b: 5000 } }],
      goals: [{ key: 'booked_14d', measure: 'share', role: 'winner', afterHours: 336 }],
      min_days: 14,
      max_days: 60,
      origin: 'staff',
      started_at: '2026-01-01T10:00:00Z',
      intake_until: '2026-03-02T10:00:00Z',
    },
  }),
  experiment_units: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      test_id: newId(),
      unit: `case:${newId()}`,
      version: 'a',
      stage: 1,
      share: 5000,
      seen_at: '2026-01-01T10:00:00Z',
    },
  }),
  experiment_events: (tenantId) => ({
    row: { tenant_id: tenantId, id: newId(), test_id: newId(), event: 'started', origin: 'staff' },
  }),
  // The figures of a test (TAB2, migration 4311).
  experiment_totals: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      test_id: newId(),
      goal: 'booked_14d',
      stage: 1,
      version: 'a',
      source: 'units',
      n: 10,
      sum: 4,
      squares: 4,
      hits: 4,
    },
  }),
  schedule_calendars: (tenantId) => ({
    row: { tenant_id: tenantId, connection_id: newId(), provider: 'google_calendar' },
  }),
  schedule_offers: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      caller_kind: 'inbox_lead',
      caller_key: newId(),
      slot_id: '2030-01-07T09:00Z',
      expires_at: '2030-01-08T09:00:00Z',
    },
  }),
  // Knowledge base (TKNW, migrations 3700 to 3702).
  knowledge_sources: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        url: `https://${id}.example.test/`,
        host: `${id}.example.test`,
      },
    };
  },
  knowledge_items: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      origin: 'manual',
      category: 'services',
      title: 'Boiler repair',
      content: 'We repair gas boilers of every brand.',
    },
  }),
  // The business profile and its pictures (TWS5, migrations 4541 and 4542).
  knowledge_profile: (tenantId) => ({ row: { tenant_id: tenantId } }),
  knowledge_images: (tenantId) => {
    const id = newId();
    return {
      row: {
        tenant_id: tenantId,
        id,
        source: 'website',
        page_url: 'https://example.test/',
        object_key: `knowledge/${id}`,
        sha256: createHash('sha256').update(id).digest('hex'),
        width: 400,
        height: 120,
        role: 'logo',
      },
    };
  },
  knowledge_crawl_pages: (tenantId) => {
    const url = `https://example.test/${newId()}`;
    return {
      row: {
        tenant_id: tenantId,
        source_id: newId(),
        url_hash: createHash('sha256').update(url).digest('hex'),
        url,
      },
    };
  },
  // Playbook overrides (TKNW2, migration 3710). One row per section: the factory's is `commonJobs`.
  knowledge_playbook_overrides: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      section: 'commonJobs',
      content: ['Boiler service'],
      base_version: 1,
    },
  }),
  // Customer portal (T20A, migration 2000). Codes and sessions name their portal user.
  portal_settings: (tenantId) => ({ row: { tenant_id: tenantId } }),
  portal_users: (tenantId) => ({ row: portalUserRow(tenantId) }),
  portal_codes: (tenantId) => {
    const user = portalUserRow(tenantId);
    return {
      parents: [{ table: 'portal_users', row: user }],
      row: {
        tenant_id: tenantId,
        id: newId(),
        portal_user_id: user.id,
        code_hash: createHash('sha256').update(newId()).digest('hex'),
        expires_at: '2030-01-01T00:00:00Z',
      },
    };
  },
  portal_sessions: (tenantId) => {
    const user = portalUserRow(tenantId);
    return {
      parents: [{ table: 'portal_users', row: user }],
      row: {
        tenant_id: tenantId,
        id: newId(),
        portal_user_id: user.id,
        token_hash: createHash('sha256').update(newId()).digest('hex'),
        host: 'acme.portal.example.test',
        expires_at: '2030-01-01T00:00:00Z',
      },
    };
  },
  // Public links (T20D, migration 2001). The record, role, page and creator are ids, no foreign key.
  portal_links: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      token_hash: createHash('sha256').update(newId()).digest('hex'),
      record_type_id: newId(),
      record_id: newId(),
      role_id: newId(),
      page_id: newId(),
      param_name: 'id',
      expires_at: '2030-01-01T00:00:00Z',
      created_by: newId(),
    },
  }),
  print_outputs: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      user_id: newId(),
      source: 'print',
      format: 'pdf',
      page_id: newId(),
      lang: 'en',
      perm_version: 1,
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  // Part 33 (migration 3301): a placement as an app role may insert it (`flagged`, no table), a
  // column row `requested`, and a noted id with its whole key (`seq` far above the identity).
  record_type_placements: (tenantId) => ({
    row: { tenant_id: tenantId, type_id: newId(), state: 'flagged' },
  }),
  record_type_columns: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      type_id: newId(),
      field_id: newId(),
      kind: 'text',
      state: 'requested',
    },
  }),
  record_type_move_dirty: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      seq: 1_000_000_000_000 + Math.floor(Math.random() * 1_000_000_000_000),
      type_id: newId(),
      id: newId(),
    },
  }),
  // TAS5 (migration 4640): a screen shared as a link, and one person's opening of a share on a day.
  shared_screens: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      owner_id: newId(),
      kind: 'link',
      screen: {
        format: 1,
        title: '',
        root: { id: newId(), type: 'text', v: 1, settings: { text: {} } },
      },
      lang: 'en',
      state: 'ready',
      command_id: newId(),
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  shared_screen_opens: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      share_id: newId(),
      user_id: newId(),
      opened_on: '2026-12-23',
    },
  }),
  script_invocations: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      script_id: newId(),
      version_id: newId(),
      script_key: 'sync_orders',
      number: 1,
      trigger: 'workflow',
    },
  }),
  // The change feed (T06A, migration 0600): a record row written by the inserting transaction
  // (the default `txid`), and a tenant's epoch. `slot` is part of the primary key, so it is given:
  // yesterday's slot (day number modulo 16), which is never one of the two slots ahead that
  // `feed.expire()` empties, whichever of this process's clock and the database's is read near
  // midnight. Neither app role may insert an epoch row: the client's insert cases answer 42501.
  change_log: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      slot: (Math.floor(Math.round(Date.now() / 1000) / 86400) + 15) % 16,
      id: newId(),
      type_id: newId(),
      record_id: newId(),
      kind: 'created',
    },
  }),
  change_feed_epoch: (tenantId) => ({ row: { tenant_id: tenantId } }),
  // Stored totals (track TS9B, migration 3200).
  totals_rollups: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      type_id: newId(),
      grain: 'none',
      def_hash: newId(),
      source: 'plan',
      cursor_txid: 1,
    },
  }),
  totals_rollup_rows: (tenantId) => ({
    row: withGenerated(
      {
        tenant_id: tenantId,
        rollup_id: newId(),
        bucket: '2026-12-22T00:00:00.000Z',
        ...TOTALS_KEYS,
        n: 1,
      },
      { kh: TOTALS_KH },
    ),
  }),
  totals_rollup_members: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      rollup_id: newId(),
      record_id: newId(),
      version: 1,
      bucket: '2026-12-22T00:00:00.000Z',
      ...TOTALS_KEYS,
    },
  }),
  // A kept voice recording (track TAS3, migration 4620).
  voice_recordings: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      user_id: newId(),
      file_id: newId(),
      seconds: 12,
      language: 'en',
    },
  }),
  // A user's assistant settings (TAS8, migration 4600): the key alone, every other column has a
  // default.
  assistant_settings: (tenantId) => ({ row: { tenant_id: tenantId, user_id: newId() } }),
  // One staged page of a restore run (part 38, migration 3810). Neither app role holds any
  // privilege on it: the client's cases answer 42501, the migrator's reach the rows.
  restore_stage: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      run_id: newId(),
      table_name: 'records',
      seq: 0,
      columns: ['tenant_id', 'id', 'type_id'],
      rows: [{ tenant_id: tenantId, id: newId(), type_id: newId() }],
    },
  }),
  // What a test put into use (TAB3, migration 4322): by the AI, not undone. Neither app role may
  // delete it: their delete cases answer 42501.
  experiment_applies: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      test_id: newId(),
      kind: 'test.kind',
      subject: 'subject-1',
      version: 'b',
      before: { ref: 'old' },
      after: { ref: 'new' },
      by: 'ai',
      reason: 'won',
    },
  }),
  // A turn of the assistant (TAS1, migration 4610), just begun: no call works on it yet.
  assistant_turns: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      user_id: newId(),
      state: 'working',
      text: 'Which deals close this week?',
      access_digest: 'a'.repeat(64),
      created_at: '2029-12-31T00:00:00Z',
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  // A file given to the assistant (TAS9, migration 4630), not read yet.
  assistant_files: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      file_id: newId(),
      user_id: newId(),
      kind: 'document',
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  // What a version of an automation did (TSI1, migration 4402), outside a trial.
  automation_units: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      key: 'k1.unit',
      unit: newId(),
      number: 1,
      trial_id: '00000000-0000-0000-0000-000000000000',
    },
  }),
  // A user with a layer of their own (TUP5, migration 4700); every mark has its default.
  personal_users: (tenantId) => ({ row: { tenant_id: tenantId, user_id: newId() } }),
  // How such a user arranged the menu (TUP1, migration 4710).
  personal_layouts: (tenantId) => ({
    row: { tenant_id: tenantId, user_id: newId(), target: 'navigation', layout: {} },
  }),
  // A page a user made for themselves (TUP3, migration 4730).
  personal_pages: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      id: newId(),
      user_id: newId(),
      title: 'My page',
      screen: { blocks: [] },
      position: 0,
      command_id: newId(),
    },
  }),
  // Websites (TWS1, migrations 4502 to 4508). The migrator inserts these past the triggers, so each
  // row is one the app could write too: a site without pointers, an approval that is a feedback.
  sites: (tenantId) => ({ row: siteRow(tenantId) }),
  site_versions: (tenantId) => {
    const { site, version } = siteWithVersion(tenantId);
    return { parents: [{ table: 'sites', row: site }], row: version };
  },
  site_approvals: (tenantId) => {
    const { site, version } = siteWithVersion(tenantId);
    return {
      parents: [
        { table: 'sites', row: site },
        { table: 'site_versions', row: version },
      ],
      row: {
        tenant_id: tenantId,
        id: newId(),
        site_id: site.id,
        version_id: version.id,
        decision: 'feedback',
        feedback: 'Please show the opening hours first.',
        user_id: newId(),
      },
    };
  },
  site_previews: (tenantId) => ({
    row: {
      tenant_id: tenantId,
      token_hash: createHash('sha256').update(newId()).digest('hex'),
      version_id: newId(),
      expires_at: '2030-01-01T00:00:00Z',
    },
  }),
  site_outcomes: (tenantId) => {
    const { site, version } = siteWithVersion(tenantId);
    return {
      parents: [
        { table: 'sites', row: site },
        { table: 'site_versions', row: version },
      ],
      row: {
        tenant_id: tenantId,
        id: newId(),
        site_id: site.id,
        version_id: version.id,
        page_key: 'home',
        section_id: 'contact',
        via: 'form',
        source_id: newId(),
        kind: 'lead',
        consent: 'unknown',
      },
    };
  },
  site_images: (tenantId) => {
    const site = siteRow(tenantId);
    return {
      parents: [{ table: 'sites', row: site }],
      row: {
        tenant_id: tenantId,
        id: newId(),
        site_id: site.id,
        sha256: createHash('sha256').update(newId()).digest('hex'),
        width: 1600,
        height: 900,
        sizes: [{ width: 800, fileId: newId(), bytes: 48_000 }],
        source: 'upload',
      },
    };
  },
  site_flags: (tenantId) => {
    const { site, version } = siteWithVersion(tenantId);
    return {
      parents: [
        { table: 'sites', row: site },
        { table: 'site_versions', row: version },
      ],
      row: {
        tenant_id: tenantId,
        id: newId(),
        site_id: site.id,
        version_id: version.id,
        codes: ['asks_card_number'],
        source: 'saved',
      },
    };
  },
  // Consent and visits of websites (TWS3, migrations 4520 to 4525). Only the site is a foreign key.
  site_visitors: (tenantId) =>
    ofSite(tenantId, {
      id: newId(),
      token_hash: createHash('sha256').update(newId()).digest('hex'),
      basis: 'yes',
      scripted: true,
      marketing: false,
    }),
  site_consents: (tenantId) =>
    ofSite(tenantId, {
      id: newId(),
      visitor_id: newId(),
      basis: 'yes',
      statistics: true,
      marketing: false,
      wording: 1,
      language: 'en',
    }),
  site_beacons: (tenantId) =>
    ofSite(tenantId, {
      id: newId(),
      visitor_id: newId(),
      version_id: newId(),
      page_key: 'home',
      events: ['view'],
    }),
  site_visits: (tenantId) =>
    ofSite(tenantId, {
      id: newId(),
      visitor_id: newId(),
      started_at: '2026-12-01T10:00:00Z',
      ended_at: '2026-12-01T10:05:00Z',
      first_page: 'home',
      version_id: newId(),
    }),
  site_days: (tenantId) =>
    ofSite(tenantId, {
      day: '2026-12-01',
      version_id: newId(),
      page_key: 'home',
      kind: 'view',
      ref: '',
      n: 1,
    }),
  site_steps: (tenantId) =>
    ofSite(tenantId, {
      id: newId(),
      kind: 'signup',
      source_id: newId(),
      subject_id: newId(),
    }),
};
