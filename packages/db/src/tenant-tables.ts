// The restore manifest (design part 38, 2.4): every table of schema `tenant` has a restore kind.
// `packages/db/test/tenant-tables.test.ts` reads the catalog of every tenant database and fails
// for a table without an entry and for an entry without a table, so no table is silently left
// out of a tenant restore. A track that adds a tenant table adds its entry here
// (`autobuild/CHAIN.md`, "Tenant tables and the restore manifest"). Keep each entry on one line.

/**
 * What a tenant restore does with a table:
 * - `restore`: the tenant's rows are replaced by the snapshot's;
 * - `keep`: never rewound, the live rows stay as they are;
 * - `counter`: the snapshot's rows are loaded, then every column in `columns` is merged to the
 *   larger of live and snapshot;
 * - `guard`: as `restore`, but the run is refused when the live rows differ from the snapshot's; left
 *   as it is where `rule_of_restore` says so;
 * - `transient`: neither copied nor exported, and never emptied: the live rows stay where they are.
 *   The run's own working rows, rows derived from the records that are built again after the run,
 *   and working rows that can be read again from their source. A table of the last sort needs a
 *   replay hook that marks what no longer fits the restored rows. And working rows of a day that
 *   hold what a user typed, so they stay out of every export.
 */
export type RestoreKind = 'restore' | 'keep' | 'counter' | 'guard' | 'transient';

export interface TenantTableInfo {
  restore: RestoreKind;
  /** `counter`: the columns merged to the greater value. */
  columns?: readonly string[];
  /** Rows per stage page; 500 when not given. */
  pageRows?: number;
  /**
   * Writers of this tenant serialize on its rows; a restore swap locks them before it replaces
   * any row.
   */
  lockBeforeSwap?: true;
}

export const TENANT_TABLES: Record<string, TenantTableInfo> = {
  // restore: the tenant's business data, its configuration and what is derived from them.
  records: { restore: 'restore' },
  rt_sample: { restore: 'restore' },
  record_versions: { restore: 'restore' },
  record_links: { restore: 'restore' },
  record_unique_fields: { restore: 'restore' },
  record_unique_keys: { restore: 'restore' },
  record_index: { restore: 'restore' },
  record_index_fields: { restore: 'restore' },
  search_index: { restore: 'restore' },
  config_versions: { restore: 'restore' },
  config_state: { restore: 'restore' },
  config_draft_entries: { restore: 'restore' },
  config_object_revs: { restore: 'restore' },
  files: { restore: 'restore', pageRows: 20 },
  file_objects: { restore: 'restore' },
  notifications: { restore: 'restore' },
  notification_defaults: { restore: 'restore' },
  notification_prefs: { restore: 'restore' },
  notification_users: { restore: 'restore' },
  org_units: { restore: 'restore' },
  org_unit_closure: { restore: 'restore' },
  user_org_units: { restore: 'restore' },
  user_groups: { restore: 'restore' },
  user_group_members: { restore: 'restore' },
  user_roles: { restore: 'restore' },
  records_v2: { restore: 'restore' },
  record_index_v2: { restore: 'restore' },
  record_counts: { restore: 'restore' },
  comments: { restore: 'restore' },
  activity: { restore: 'restore' },
  print_outputs: { restore: 'restore' },
  inbox_settings: { restore: 'restore' },
  inbox_threads: { restore: 'restore' },
  inbox_lead_state: { restore: 'restore' },
  // TINB4 (3630): derived from the lead records, as `inbox_lead_state`.
  inbox_lead_assessments: { restore: 'restore' },
  inbox_merge_suggestions: { restore: 'restore' },
  module_settings: { restore: 'restore' },
  // TKNW: the knowledge sources and facts are the tenant's configuration and data; the crawl's
  // frontier is derived from them (a restored page with a stale hash is only read again).
  knowledge_sources: { restore: 'restore' },
  knowledge_items: { restore: 'restore' },
  // TWS5: the business profile and its pictures (their files are not in the database).
  knowledge_profile: { restore: 'restore' },
  knowledge_images: { restore: 'restore' },
  knowledge_crawl_pages: { restore: 'restore' },
  // TKNW2: the tenant's own sections of the industry playbook are its configuration.
  knowledge_playbook_overrides: { restore: 'restore' },
  // T08E: a workflow's published bodies, its runs and their approvals go back with the records and
  // the configuration they act on; schedules are armed from the configuration (`workflows.arm`
  // arms anew a row whose job is no longer pending). Pages of at most about 10 MB: a body is at
  // most 256 KiB, a run's `vars` and `input` at most 96 KiB.
  workflow_definitions: { restore: 'restore', pageRows: 40 },
  workflow_runs: { restore: 'restore', pageRows: 100 },
  workflow_step_runs: { restore: 'restore' },
  workflow_approvals: { restore: 'restore' },
  workflow_approval_assignees: { restore: 'restore' },
  workflow_schedules: { restore: 'restore' },
  // T09F: a scheduled import names record types and fields of the restored configuration, like
  // `workflow_schedules`; after a restore `importSchedules.arm` (T09FS08) arms it from now.
  import_schedules: { restore: 'restore' },
  // T07D: the state of each stored computed field and the record each source row of a stored
  // rollup last counted for, derived from the configuration and the records they go back with
  // (as `record_index_fields`); the republished configuration's `config.published` starts
  // `formula.reconcile`, which compares each field's formula hash anew.
  computed_fields: { restore: 'restore' },
  formula_links: { restore: 'restore' },
  // TSCH: the schedule's bindings and meeting rules (configuration, as inbox_settings), and the
  // holds of the booking records, restored with those records. Every writer of a hold locks the
  // settings row first (`writeHold`), so the swap does too: a hold written meanwhile is either
  // there when the holds are replaced or waits for the restored rows.
  schedule_settings: { restore: 'restore', lockBeforeSwap: true },
  schedule_holds: { restore: 'restore' },
  // T14E: the legal entities, the enabled currencies and the manual exchange rates are the
  // tenant's configuration and data; records name an entity id and amounts are converted with the
  // rates, so they go back together (the swap's owner functions write them, so the missing
  // `DELETE` of `legal_entities` for the app roles does not matter, as for `file_objects`).
  legal_entities: { restore: 'restore' },
  currencies: { restore: 'restore' },
  exchange_rates: { restore: 'restore' },
  // T14K: the country pack applied to each entity goes back with the entities it describes.
  country_pack_entities: { restore: 'restore' },
  // T15K: the tax setup and the tax registrations go back with the entities they describe.
  tax_entity_settings: { restore: 'restore' },
  tax_registrations: { restore: 'restore' },
  // TUP5: which users have a layer of their own; it goes back with the personal rows it speaks of.
  // Erasures are run again inside the swap (T12I's replay hook `privacy.erasures`, by
  // `forgetPersonalIn`), and the sweep takes away the rows of people who left.
  personal_users: { restore: 'restore' },
  // TUP1: how a user arranged the app, with the row that says they did.
  personal_layouts: { restore: 'restore' },
  // T15I: the invoicing settings of a legal entity (configuration, as `legal_entities`); the bank
  // accounts in it are the tenant's own.
  invoicing_settings: { restore: 'restore' },
  // TUP3: the pages users made for themselves. A restore gives each a version above every one it
  // had; erasures are run again and the sweep takes away what people who left had, as above.
  personal_pages: { restore: 'restore' },
  // keep: records of what was done outside, evidence, idempotency keys, credentials, devices and
  // security settings.
  audit_log: { restore: 'keep' },
  outbox: { restore: 'keep' },
  // T11A: the dated twins of the audit log and the outbox (docs/design/part-11.md 2.2).
  audit_log_v2: { restore: 'keep' },
  outbox_v2: { restore: 'keep' },
  jobs_done: { restore: 'keep' },
  command_log: { restore: 'keep' },
  staff_access: { restore: 'keep' },
  email_messages: { restore: 'keep' },
  email_suppressions: { restore: 'keep' },
  email_senders: { restore: 'keep' },
  email_settings: { restore: 'keep' },
  integration_connections: { restore: 'keep' },
  // TOAU: the OAuth token metadata of a connection, kept with the tokens in its secret box.
  integration_oauth: { restore: 'keep' },
  // T09A: an API key is a credential: a restore must never revive a revoked key or remove a live one.
  api_keys: { restore: 'keep' },
  connector_calls: { restore: 'keep' },
  push_subscriptions: { restore: 'keep' },
  device_settings: { restore: 'keep' },
  // T05: the sign-in policy, a security setting a restore must never weaken.
  signin_policy: { restore: 'keep' },
  // T12F: the network allow-list, a security setting a restore must never weaken.
  network_policy: { restore: 'keep' },
  // T13D: a tenant restore must not bring back a conversation a user deleted (or the daily job
  // expired); the ones that stay are closed or withheld again at read by the digest and the grounds.
  ai_conversations: { restore: 'keep' },
  ai_messages: { restore: 'keep' },
  // T13B: a restore must not bring back a proposal of a removed conversation, and a confirmed one
  // says what happened.
  ai_proposals: { restore: 'keep' },
  // T12E: sign-in by company and the directory feed. Connections, secrets, identity links, link
  // codes, replay protection, feed tokens and the directory's own copy are security settings and
  // personal data: a restore must neither weaken nor rewind them.
  sso_domains: { restore: 'keep' },
  sso_connections: { restore: 'keep' },
  sso_identities: { restore: 'keep' },
  sso_link_codes: { restore: 'keep' },
  sso_replay: { restore: 'keep' },
  scim_tokens: { restore: 'keep' },
  directory_users: { restore: 'keep' },
  directory_groups: { restore: 'keep' },
  directory_group_members: { restore: 'keep' },
  directory_group_map: { restore: 'keep' },
  // TDSN: the workspace's chosen design pack (appearance setting), kept like the device settings.
  design_settings: { restore: 'keep' },
  offline_settings: { restore: 'keep' },
  offline_working_sets: { restore: 'keep' },
  offline_devices: { restore: 'keep' },
  inbox_channels: { restore: 'keep' },
  inbox_identities: { restore: 'keep' },
  inbox_identity_keys: { restore: 'keep' },
  inbox_messages: { restore: 'keep' },
  inbox_message_parts: { restore: 'keep' },
  // TINB2: widget sessions are credentials, WhatsApp templates a mirror of the provider.
  inbox_widget_sessions: { restore: 'keep' },
  inbox_wa_templates: { restore: 'keep' },
  // T19A: a run records what was done outside the database and holds a run token hash; never
  // rewound.
  script_invocations: { restore: 'keep' },
  // Model calls already made and paid (TINB3, 3621): never rewound, like `inbox_messages`.
  inbox_ai_turns: { restore: 'keep' },
  // TINB4 (3632): it names identities, which stay live; a new decision replaces what a restore left.
  inbox_identity_confirmations: { restore: 'keep' },
  // T20A: the portal's settings (on/off, session limits: a security setting), its users (personal
  // data; a disabled or removed portal user must not come back), their codes and sessions.
  portal_settings: { restore: 'keep' },
  portal_users: { restore: 'keep' },
  portal_codes: { restore: 'keep' },
  portal_sessions: { restore: 'keep' },
  // T20D: a public link is a credential; a restore must not bring back a revoked one.
  portal_links: { restore: 'keep' },
  // T08E: hook signing secrets (credentials), the receipts that refuse a replayed call, and the
  // usage that the limits count (runs started, calls made and mails sent stay done).
  workflow_hooks: { restore: 'keep' },
  workflow_hook_receipts: { restore: 'keep' },
  workflow_usage: { restore: 'keep' },
  // T06A: the change log is evidence of what changed (and the feed's readers count on it moving
  // only forward); a feed epoch never goes back, or a cursor of the earlier numbers would pass.
  change_log: { restore: 'keep' },
  change_feed_epoch: { restore: 'keep' },
  // TSCH: the Calendly link holds a sealed signing key and the live webhook route; a rewind must
  // not undo them.
  schedule_calendly: { restore: 'keep' },
  // TAB3: what a test put into use, and its undo; a restore must not forget it.
  experiment_applies: { restore: 'keep' },
  // TADY: advertising money received, spent and paid back outside the database; never rewound.
  ads_funds: { restore: 'keep' },
  ads_charges: { restore: 'keep' },
  ads_funding: { restore: 'keep' },
  ads_refunds: { restore: 'keep' },
  // TWS9: money that moved at the provider, its events (a repeated one is not worked off again),
  // its refunds and the hashes of its pay addresses.
  payments: { restore: 'keep' },
  payment_events: { restore: 'keep' },
  payment_refunds: { restore: 'keep' },
  // TAB1: a test with real visitors or cases and who saw which version are a record of what
  // happened outside; rewound, a unit would be drawn anew and see another version.
  experiments: { restore: 'keep' },
  experiment_units: { restore: 'keep' },
  experiment_events: { restore: 'keep' },
  // TAB2: the figures of such a test are sums of what happened outside, never rewound.
  experiment_totals: { restore: 'keep' },
  // TAS9: what the assistant read from a user's file, kept for one day. It may hold personal data,
  // so it is never rewound; a row whose file is gone is reached by nobody and swept.
  assistant_files: { restore: 'keep' },
  // TSCH2: a link to a live connection and a cache of the outside calendar, which a rewind must
  // not undo.
  schedule_calendars: { restore: 'keep' },
  // TSCH2: short-lived; a booking checks that the slot is free anyway.
  schedule_offers: { restore: 'keep' },
  // T09E: an endpoint holds sealed signing secrets (a credential) and says where data goes; a
  // delivery is evidence of a call made outside the database. Never rewound.
  webhook_endpoints: { restore: 'keep' },
  webhook_deliveries: { restore: 'keep' },
  // TS9B: the definitions of stored totals and their state; a decision of staff is not rewound.
  totals_rollups: { restore: 'keep' },
  // T15K: the VAT checks, a record of what was asked outside.
  tax_vat_checks: { restore: 'keep' },
  // T15D: the closed periods of each legal entity; a restore must never open one again.
  period_locks: { restore: 'keep' },
  // TAS3: a recording its speaker removed must not come back with a restore, and one made after
  // the snapshot must stay listed, so that the sweep still removes its sound.
  voice_recordings: { restore: 'keep' },
  // TAS8: a user's own assistant settings; a restore must never switch a user's "ask before
  // saving" off again.
  assistant_settings: { restore: 'keep' },
  // TAS5: a share that was taken back, or a mail that was sent, must not come back with a restore.
  shared_screens: { restore: 'keep' },
  shared_screen_opens: { restore: 'keep' },
  // TSI1: what each version of an automation did, evidence that the totals of the platform are
  // computed from: a rewind would make a version look better or worse than it was.
  automation_units: { restore: 'keep' },
  // TWS1: a stop, a withdrawal, a flag or an outcome of a website is never rewound, and a kept
  // version keeps its approvals and pictures.
  sites: { restore: 'keep' },
  site_versions: { restore: 'keep' },
  site_approvals: { restore: 'keep' },
  site_outcomes: { restore: 'keep' },
  site_images: { restore: 'keep' },
  site_flags: { restore: 'keep' },
  // TWS3: who said yes, the answers as proof, the visits and what came of them. A restore must never
  // bring back what a person had taken back, nor count a day twice.
  site_visitors: { restore: 'keep' },
  site_consents: { restore: 'keep' },
  site_visits: { restore: 'keep' },
  site_days: { restore: 'keep' },
  site_steps: { restore: 'keep' },
  imports: { restore: 'restore' },
  import_chunks: { restore: 'restore' },
  // TIMPS1: a customer's move into the workspace. Projects, runs and uploaded files go back
  // together with the records; so do the links and the ledger, which say what an import wrote.
  // Pages of at most about 10 MB: a plan is at most 512 KiB, a run's `cursor` and `progress` at
  // most 1 MiB each.
  intake_projects: { restore: 'restore', pageRows: 15 },
  intake_runs: { restore: 'restore', pageRows: 4 },
  intake_sources: { restore: 'restore' },
  intake_links: { restore: 'restore' },
  intake_writes: { restore: 'restore' },
  // TIMPC: what the workspace lacked for a project and what settling made goes back with both. A row
  // is at most about 5.5 MiB (`wishes` 1, `items` and `made` 2 each, a plan 512 KiB): a page 16.5.
  intake_setup: { restore: 'restore', pageRows: 3 },
  // counter: sequences of issued numbers.
  record_counters: { restore: 'counter', columns: ['next_value'] },
  // T07D: the counters of number patterns, one per field and scope (period, `perFieldId` value).
  record_counter_scopes: { restore: 'counter', columns: ['next_value'] },
  // guard: a run is refused when the tenant's live rows differ from the snapshot's.
  storage_state: { restore: 'guard' },
  // TS10A: where a type's records live; a restore must not rewind it while generated tables keep
  // their rows.
  record_type_placements: { restore: 'guard' },
  record_type_columns: { restore: 'guard' },
  // T15D: invoices with their lines and tax rows, and the stored files of posted documents.
  rt_invoice: { restore: 'guard' },
  rt_invoice_line: { restore: 'guard' },
  rt_invoice_tax: { restore: 'guard' },
  document_renders: { restore: 'guard' },
  // T15I: the payments of invoices, voided but never changed or deleted.
  invoicing_payments: { restore: 'guard' },
  // transient: the run's own working rows, and working rows of another process that are no
  // tenant content, must not leave the database or can be read again from their source.
  restore_stage: { restore: 'transient' },
  records_copy_dirty: { restore: 'transient' },
  // TIMPS1: what an import staged, read again from the customer's files or the connected source.
  // The replay hook `intake.stop` (TIMPS1S10b) marks it stale after a restore.
  intake_objects: { restore: 'transient' },
  intake_rows: { restore: 'transient' },
  intake_keys: { restore: 'transient' },
  intake_source_info: { restore: 'transient' },
  record_type_move_dirty: { restore: 'transient' },
  // TS9B: the stored totals and the record versions they counted: derived copies of record data,
  // possibly millions of rows, built again from the restored records, so never copied nor exported.
  // The app roles may read them, unlike the two tables above.
  totals_rollup_rows: { restore: 'transient' },
  totals_rollup_members: { restore: 'transient' },
  // TAS1: a turn of the assistant, kept for one day; it holds what a user typed. Never in the
  // export of a tenant, never rewound; the conversation keeps the question and the answer. A backup
  // of the whole database holds the turns of its moment for as long as the backup is kept.
  assistant_turns: { restore: 'transient' },
  // TWS1: private links to a version of a website: a restore neither stages nor ends them, and the
  // sites and versions they open are kept, so a link shows what it showed until its seven days end.
  site_previews: { restore: 'transient' },
  // TWS3: page views that wait to be made visits of, at most 25 hours old.
  site_beacons: { restore: 'transient' },
};

/** The tables of kind `transient`: neither restored nor exported. */
export const TRANSIENT_TABLES: readonly string[] = Object.entries(TENANT_TABLES)
  .filter(([, info]) => info.restore === 'transient')
  .map(([name]) => name);

/**
 * The personal tables (part 47) no export of a workspace holds. `personal_users` says who has a
 * layer of their own and of which parts, and whoever gets the file must not learn that of a
 * colleague; `personal_layouts` says how they arranged their app, which is theirs alone (TUP1).
 * `personal_pages` holds the pages people made for themselves: whoever gets the file must not learn
 * of a colleague's pages either, and a page holds a layout and the person's own texts, no data of
 * the company (docs/OPEN_QUESTIONS.md C47-7, a default). The file's manifest names the tables as
 * left out, the same for every workspace, which tells of nobody. A later table `personal_*` is
 * decided by the track that makes it: a member's own fields belong in the full export by default
 * (docs/REQUIREMENTS.md section 21; docs/OPEN_QUESTIONS.md C47-4).
 */
export const UNEXPORTED_PERSONAL_TABLES: readonly string[] = [
  'personal_users',
  'personal_layouts',
  'personal_pages',
];

const KINDS: readonly RestoreKind[] = ['restore', 'keep', 'counter', 'guard', 'transient'];

/**
 * One message per catalog table without an entry, per entry without a table, per entry of an
 * unknown kind, per `counter` entry without columns and per `pageRows` that is not a positive
 * whole number. Empty when the manifest matches the catalog.
 */
export function tenantTableIssues(
  catalogNames: Iterable<string>,
  manifest: Record<string, TenantTableInfo>,
): string[] {
  const catalog = new Set(catalogNames);
  const issues: string[] = [];
  for (const name of [...catalog].sort()) {
    if (!Object.hasOwn(manifest, name)) {
      issues.push(`tenant.${name}: no entry in TENANT_TABLES (give it a restore kind)`);
    }
  }
  for (const [name, info] of Object.entries(manifest).sort(([x], [y]) => x.localeCompare(y))) {
    if (!catalog.has(name)) issues.push(`tenant.${name}: entry in TENANT_TABLES without a table`);
    if (!KINDS.includes(info.restore)) {
      issues.push(`tenant.${name}: unknown restore kind "${String(info.restore)}"`);
    }
    if (info.restore === 'counter' && !(info.columns && info.columns.length > 0)) {
      issues.push(`tenant.${name}: a counter entry names no columns`);
    }
    if (
      info.pageRows !== undefined &&
      !(Number.isSafeInteger(info.pageRows) && info.pageRows > 0)
    ) {
      issues.push(
        `tenant.${name}: pageRows ${String(info.pageRows)} is not a positive whole number`,
      );
    }
  }
  return issues;
}
