// The move list (docs/design/part-30.md 2.18): every table with a `tenant_id` column has a policy
// that says how a move of one tenant to another database copies its rows.
// `packages/db/test/copy/policies.test.ts` reads the catalog of every tenant database and fails
// for a table without an entry, so a track that adds a tenant table adds its entry here. A policy
// makes the catch-up rounds short; the verification in the window finds and repairs what a policy
// misses (a deleted `append` row, a change its columns do not show).
import type { SqlRunner } from '../contract.ts';
import { GENERATED_TABLE_PATTERN, generatedTableName } from '../generated/plan.ts';

/** `<schema>.<table>`. */
export type TableName = `${string}.${string}`;

/** A `whole` table with more rows of the tenant than this refuses the move at preflight. */
export const WHOLE_MAX_ROWS = 50_000;

interface PolicyOptions {
  /** The column that takes its value from a sequence or an identity. */
  sequence?: string;
  /** Rows per batch, for a table with big rows. */
  batchRows?: number;
}

/** One way the rows of a table belong to a record the change log names by `(type_id, record_id)`. */
export interface RecordKey {
  /** The column that holds the record id. */
  id: string;
  /** The column that holds the type of that record, where the table has one. */
  type?: string;
  /**
   * The column to bind to the tenant's `field_id`s in `tenant.computed_fields`, where the only
   * index that finds `id` starts with it.
   */
  field?: string;
}

/** The rows of a set of record ids are copied again when the change log names those ids. */
export interface RecordPolicy extends PolicyOptions {
  policy: 'record';
  /** A link table has one key per end. */
  keys: readonly [RecordKey, ...RecordKey[]];
}

/** Rows are added all the time and may be many: a round copies the new and the changed ones. */
export type AppendPolicy = PolicyOptions & { policy: 'append' } & (
    | {
        /**
         * The columns that say when a row was made or last changed, each an id from `newId()` or a
         * `timestamptz` every writer sets. Empty only where no column says so; `open` is then set.
         */
        since: readonly string[];
        /**
         * An SQL condition on the table's own columns for the rows that still change. A round takes
         * the rows it holds for on either side: the change that closes a row may set no time, and
         * then only the target's older copy still matches.
         */
        open?: string;
        parent?: undefined;
      }
    | {
        /**
         * The table's rows are copied with the row of `table` they belong to: `column` holds that
         * row's primary key (the one column after `tenant_id`).
         */
        parent: { table: TableName; column: string };
        since?: undefined;
        open?: undefined;
      }
  );

/** A small table, copied in full every round; refused above `WHOLE_MAX_ROWS` rows of the tenant. */
export interface WholePolicy extends PolicyOptions {
  policy: 'whole';
  /** What keeps the table small. */
  bounded: string;
}

/** Not copied. */
export interface SkipPolicy extends PolicyOptions {
  policy: 'skip';
  reason: string;
}

export type MovePolicy = RecordPolicy | AppendPolicy | WholePolicy | SkipPolicy;

const whole = (bounded: string, options: PolicyOptions = {}): WholePolicy => ({
  policy: 'whole',
  bounded,
  ...options,
});

export const MOVE_POLICIES: Record<TableName, MovePolicy> = {
  // ---------- record: written in the transaction of the record they are keyed by ----------
  'tenant.records': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  'tenant.records_v2': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  'tenant.rt_sample': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  // The invoicing tables: their writes go through the record store too, those of a posting included.
  'tenant.rt_invoice': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  'tenant.rt_invoice_line': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  'tenant.rt_invoice_tax': { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] },
  'tenant.record_versions': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
  'tenant.record_index': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
  'tenant.record_index_v2': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
  'tenant.search_index': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
  // A link is written with its `from` record and removed with either end; no column has the `to` type.
  'tenant.record_links': {
    policy: 'record',
    keys: [{ id: 'from_record_id', type: 'from_type_id' }, { id: 'to_record_id' }],
  },
  'tenant.record_unique_keys': { policy: 'record', keys: [{ id: 'record_id', type: 'type_id' }] },
  // A save of the source record moves its link; the index is (tenant_id, field_id, source_record_id).
  'tenant.formula_links': {
    policy: 'record',
    keys: [{ id: 'source_record_id', field: 'field_id' }],
  },

  // ---------- append: grows with use ----------
  // Never updated.
  'tenant.audit_log': { policy: 'append', since: ['id'] },
  'tenant.audit_log_v2': { policy: 'append', since: ['id'] },
  'tenant.activity': { policy: 'append', since: ['id'] },
  'tenant.connector_calls': { policy: 'append', since: ['id'] },
  // Evidence: no role of an app may change or remove a row.
  'tenant.tax_vat_checks': { policy: 'append', since: ['id'] },
  // Evidence of a posted document, never changed.
  'tenant.document_renders': { policy: 'append', since: ['id'] },
  // Never changed; a removed one is deleted, which a round misses.
  'tenant.voice_recordings': { policy: 'append', since: ['id'] },
  'tenant.staff_access': { policy: 'append', since: ['id'] },
  // The result is written in the transaction of the insert; the command id is the caller's own.
  'tenant.command_log': { policy: 'append', since: ['created_at'] },
  // Never updated; the outbox id is older than the row.
  'tenant.jobs_done': { policy: 'append', since: ['done_at'] },
  // Attempts and times change only until the row is processed.
  'tenant.outbox': { policy: 'append', since: ['id'], open: 'processed_at is null' },
  'tenant.outbox_v2': { policy: 'append', since: ['id'], open: 'processed_at is null' },
  // Never updated.
  'tenant.config_versions': { policy: 'append', since: ['created_at'] },
  // Written with their version, never updated; only online step 0400 adds rows of older versions.
  'tenant.config_object_revs': {
    policy: 'append',
    parent: { table: 'tenant.config_versions', column: 'from_version' },
  },
  // Set at the insert and at every status; the id can be a caller's older key.
  'tenant.email_messages': { policy: 'append', since: ['status_at'] },
  // One row per address that bounced or complained, never updated.
  'tenant.email_suppressions': { policy: 'append', since: ['created_at'] },
  // Each change sets one, but a push result (then no longer `queued`) and a row marked unread.
  'tenant.notifications': {
    policy: 'append',
    since: ['id', 'read_at', 'archived_at', 'email_at'],
    open: "push_state = 'queued'",
  },
  'tenant.comments': { policy: 'append', since: ['id', 'edited_at', 'deleted_at'] },
  // A made file's id is older than its row; an upload's end and an undone attach set no time. The
  // file of an import is dropped without one, and gets `deleted_at` once its bytes are gone.
  'tenant.file_objects': {
    policy: 'append',
    since: ['created_at', 'scanned_at', 'attached_at', 'detached_at', 'deleted_at'],
    open: "status in ('uploading', 'scanning') or (kind = 'attachment' and attached_at is null and deleted_at is null) or (kind = 'intake_source' and status in ('failed', 'infected') and deleted_at is null)",
  },
  // One row per pair and day a member types; every write sets it.
  'tenant.exchange_rates': { policy: 'append', since: ['updated_at'] },
  // One row per field, period and record it counts per, moved by a save, and no column says when.
  'tenant.record_counter_scopes': { policy: 'append', since: [], open: 'true' },
  // Revoked devices stay.
  'tenant.offline_devices': { policy: 'append', since: ['id', 'last_check_at', 'revoked_at'] },
  // Every write of these four sets it.
  'tenant.inbox_messages': { policy: 'append', since: ['updated_at'] },
  'tenant.inbox_threads': { policy: 'append', since: ['updated_at'] },
  'tenant.inbox_lead_state': { policy: 'append', since: ['updated_at'] },
  'tenant.knowledge_items': { policy: 'append', since: ['updated_at'] },
  // Every step of a run of the assessment sets it. A mark on a fact nobody proved is set and taken
  // away without it, by the ingest and a merge: a round reads every lead that has one on either side.
  'tenant.inbox_lead_assessments': {
    policy: 'append',
    since: ['updated_at'],
    open: "coalesce(unconfirmed -> 'fields', '[]') <> '[]'::jsonb",
  },
  // Every write sets it. A suggestion that is taken away, or goes on under a new id when its leads
  // were merged, leaves its row behind: the check in the window removes that.
  'tenant.inbox_merge_suggestions': { policy: 'append', since: ['updated_at'] },
  // Never updated; a decision made anew removes the rows of the one before, which a round misses.
  'tenant.inbox_identity_confirmations': { policy: 'append', since: ['confirmed_at'] },
  // The calendar sync sets no time: it notes the event of a coming meeting or why it failed, and
  // forgets the event of a cancelled one. Nor does the merge of two leads, which hands the holds of one
  // to the other: a round misses that.
  'tenant.schedule_holds': {
    policy: 'append',
    since: ['updated_at'],
    open: "(state = 'confirmed' and calendar_event_id is null and ends_at > now()) or (state = 'cancelled' and calendar_event_id is not null) or calendar_error_code is not null",
  },
  // Renewing an offer sets only `expires_at`, which lies ahead: a round reads every offer that holds.
  'tenant.schedule_offers': { policy: 'append', since: ['created_at', 'expires_at'] },
  // A failed part has no time of its own; each write of parts sets the message's `updated_at`.
  'tenant.inbox_message_parts': {
    policy: 'append',
    parent: { table: 'tenant.inbox_messages', column: 'message_id' },
  },
  // The lead and the opt-out are written by the ingest that sets `last_seen_at`; the merge of two leads
  // gives the people of one to the other without it, which a round misses.
  'tenant.inbox_identities': { policy: 'append', since: ['id', 'last_seen_at'] },
  // Written by the ingest that writes the identity. What the assessment of a lead finds in the texts, a
  // merge and the end of either come without it: a round misses those.
  'tenant.inbox_identity_keys': {
    policy: 'append',
    parent: { table: 'tenant.inbox_identities', column: 'identity_id' },
  },
  // A failed upload leaves `pending_files` without a time; every other change sets one. `profile` is
  // written at the start only, and nothing sets `identity_id` or `conversation_id` yet.
  'tenant.inbox_widget_sessions': {
    policy: 'append',
    since: ['id', 'last_seen_at', 'last_message_at', 'revoked_at'],
    open: 'cardinality(pending_files) > 0',
  },
  // Written once, an assessment of a lead too; only the repair of a lost message updates a turn.
  'tenant.inbox_ai_turns': { policy: 'append', since: ['id'] },
  // An answer sets `updated_at`; closing a conversation sets only `closed_at`.
  'tenant.ai_conversations': { policy: 'append', since: ['updated_at', 'closed_at'] },
  // Never updated; written with the conversation or with the change that sets its `updated_at`.
  'tenant.ai_messages': {
    policy: 'append',
    parent: { table: 'tenant.ai_conversations', column: 'conversation_id' },
  },
  // The first decision sets `decided_at`, a later one of the same proposal leaves it; until the last
  // one it is `proposed`.
  'tenant.ai_proposals': {
    policy: 'append',
    since: ['created_at', 'decided_at'],
    open: "state = 'proposed'",
  },
  // The reading of a file sets no time. The sweep then empties `lines` of a file that is gone, also
  // without one: a round misses that. A day's rows only.
  'tenant.assistant_files': { policy: 'append', since: ['created_at'], open: "state = 'waiting'" },
  // `created_at` is the time of the event, not of the row; every end sets `finished_at`.
  'tenant.webhook_deliveries': {
    policy: 'append',
    since: ['id', 'finished_at'],
    open: "status in ('queued', 'held')",
  },
  // The time the caller saw the unit, noted at once. The measuring then moves `goals_done` and
  // `due_at` on without a time of its own, but only of a counted unit whose `due_at` has come.
  'tenant.experiment_units': {
    policy: 'append',
    since: ['seen_at'],
    open: 'counted and due_at <= now()',
  },
  // Never updated.
  'tenant.experiment_events': { policy: 'append', since: ['id'] },
  // Every write of a payment and of a refund sets it.
  'tenant.payments': { policy: 'append', since: ['updated_at'] },
  'tenant.payment_refunds': { policy: 'append', since: ['updated_at'] },
  // Never updated.
  'tenant.payment_events': { policy: 'append', since: ['created_at'] },
  // Every writer of the project, of its files and of its staging moves `touched_at`; only the sweep
  // and an erasure forget its preview without it.
  'tenant.intake_projects': {
    policy: 'append',
    since: ['created_at', 'touched_at'],
    batchRows: 15,
  },
  // An active run changes all the time, and its end sets `finished_at`. The sweep shortens the
  // progress of an ended one without a time.
  'tenant.intake_runs': {
    policy: 'append',
    since: ['created_at', 'progress_at', 'finished_at'],
    open: 'finished_at is null',
    batchRows: 4,
  },
  // What a project reads and what it staged: no time of their own, but their writers touch the
  // project. The staged rows can be read again from their source, but nobody would know that they
  // have to be, so they are copied.
  'tenant.intake_sources': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  'tenant.intake_objects': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  'tenant.intake_source_info': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  'tenant.intake_rows': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  'tenant.intake_keys': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  // Which record a row became, and the ledger of what a run wrote.
  'tenant.intake_links': {
    policy: 'append',
    parent: { table: 'tenant.intake_projects', column: 'project_id' },
  },
  'tenant.intake_writes': {
    policy: 'append',
    parent: { table: 'tenant.intake_runs', column: 'run_id' },
  },
  // A mail to its addresses changes a share without a time of its own, and so does the sweep that
  // empties the addresses later: until then a round reads it. The end of the sending and taking it
  // back set one. A screen is at most 64 kB.
  'tenant.shared_screens': {
    policy: 'append',
    since: ['created_at', 'sent_at', 'revoked_at'],
    open: "state = 'queued' or recipients <> '[]'::jsonb",
    batchRows: 100,
  },
  // One row per share, person and day, never updated.
  'tenant.shared_screen_opens': { policy: 'append', since: ['opened_at'] },
  // A link is only ever revoked, which sets `revoked_at`; an ended one stays.
  'tenant.portal_links': { policy: 'append', since: ['created_at', 'revoked_at'] },
  // The ledger of the advertising money: no role of an app may change or remove a row.
  'tenant.ads_funds': { policy: 'append', since: ['id'] },
  // Every change of these two sets it, and the insert leaves its default. `created_at` of a charge is
  // the time of the code that made it, so it says nothing here.
  'tenant.ads_charges': { policy: 'append', since: ['updated_at'] },
  'tenant.ads_refunds': { policy: 'append', since: ['updated_at'] },
  // Every write of a unit sets it. The sweep removes one after 180 days, which a round misses.
  'tenant.automation_units': { policy: 'append', since: ['updated_at'] },
  // Every sign-in sets `last_sign_in_at`.
  'tenant.sso_identities': { policy: 'append', since: ['linked_at', 'last_sign_in_at'] },
  // Every write of these two sets it, a deletion of a user included.
  'tenant.directory_users': { policy: 'append', since: ['updated_at'] },
  'tenant.directory_groups': { policy: 'append', since: ['updated_at'] },
  // A change of the members sets the group's `updated_at`; the deletion of a user, who then leaves
  // every group, does not.
  'tenant.directory_group_members': {
    policy: 'append',
    parent: { table: 'tenant.directory_groups', column: 'group_id' },
  },
  // Every save of a page sets `updated_at`. Two changes set none, and the check in the window finds
  // them: a page put in another place moves those beside it, and a removed one is deleted.
  'tenant.personal_pages': { policy: 'append', since: ['id', 'updated_at'] },
  // Each change of a run sets `updated_at`.
  'tenant.workflow_runs': { policy: 'append', since: ['id', 'updated_at'], batchRows: 100 },
  // A retry makes a new row; a finished one stays as it is.
  'tenant.workflow_step_runs': { policy: 'append', since: ['id'], open: 'finished_at is null' },
  'tenant.workflow_approvals': {
    policy: 'append',
    since: ['id', 'decided_at'],
    open: "state = 'open'",
  },
  // A person decides only while the approval is open.
  'tenant.workflow_approval_assignees': {
    policy: 'append',
    parent: { table: 'tenant.workflow_approvals', column: 'approval_id' },
  },
  // The run id is written in the transaction of the insert.
  'tenant.workflow_hook_receipts': { policy: 'append', since: ['received_at'] },
  // Written at the start and the end of a run (no writer yet; migration 1910).
  'tenant.script_invocations': { policy: 'append', since: ['id'], open: 'finished_at is null' },
  // Later a done output is attached or expires and a failed one loses its file, without a time.
  'tenant.print_outputs': {
    policy: 'append',
    since: ['id'],
    open: "finished_at is null or (state = 'done' and attached_at is null) or (state = 'failed' and file_id is not null)",
  },
  'tenant.portal_users': { policy: 'append', since: ['id', 'updated_at'] },
  // A wrong try counts without a time; a used code never changes again.
  'tenant.portal_codes': { policy: 'append', since: ['id'], open: 'used_at is null' },
  // Only a change of the portal's session limits updates a session.
  'tenant.portal_sessions': { policy: 'append', since: ['id'] },

  // ---------- whole ----------
  'tenant.config_state': whole('one row per tenant'),
  'tenant.config_draft_entries': whole('one row per configuration object the open draft changes'),
  'tenant.files': whole('one picture of at most 512 kB per logo or app icon upload', {
    batchRows: 20,
  }),
  'tenant.storage_state': whole('one row per storage key'),
  'tenant.change_feed_epoch': whole('one row per tenant'),
  'tenant.design_settings': whole('one row per tenant'),
  'tenant.device_settings': whole('one row per tenant'),
  'tenant.signin_policy': whole('one row per tenant'),
  'tenant.network_policy': whole('one row per tenant'),
  'tenant.sso_domains': whole('at most 20 email domains'),
  'tenant.sso_connections': whole('one row per identity provider of the tenant'),
  'tenant.sso_link_codes': whole('one row per person who confirms a first sign-in; minutes valid'),
  // Copied, or an assertion used before the move would count again after it.
  'tenant.sso_replay': whole('one row per SAML sign-in of at most the last day'),
  'tenant.scim_tokens': whole('at most two active ones; a revoked one stays'),
  'tenant.directory_group_map': whole('at most 500 entries'),
  'tenant.module_settings': whole('one row per setting of a module'),
  'tenant.org_units': whole('one row per unit of the organisation'),
  'tenant.org_unit_closure': whole('one row per unit and unit above it'),
  'tenant.user_org_units': whole('one row per user and unit'),
  'tenant.user_groups': whole('one row per user group'),
  'tenant.user_group_members': whole('one row per user and group'),
  'tenant.user_roles': whole('one row per user and role'),
  'tenant.record_counts': whole('one row per record type'),
  'tenant.record_counters': whole('one row per numbered field'),
  'tenant.record_index_fields': whole('one row per indexed field'),
  'tenant.record_unique_fields': whole('one row per unique field'),
  'tenant.computed_fields': whole('one row per stored computed field'),
  'tenant.record_type_placements': whole('one row per very large record type'),
  'tenant.record_type_columns': whole('one row per field of a very large record type'),
  // While a type is copied into its own table the list is long: such a move is refused.
  'tenant.record_type_move_dirty': whole(
    'one row per record changed since the ready copy of its type was last compared',
    { sequence: 'seq' },
  ),
  'tenant.imports': whole(
    'one row per import of the last 30 days; a schedule makes one an hour at most, and six when a member starts it by hand',
  ),
  'tenant.import_chunks': whole(
    'one row per 500 lines of an unfinished import of the last 7 days; a schedule starts none while its last one runs',
  ),
  'tenant.import_schedules': whole(
    'one row per scheduled import, which the limit `imports.schedules` counts (10 by default)',
  ),
  'tenant.notification_defaults': whole('one row per notification kind'),
  'tenant.notification_prefs': whole('one row per user and notification kind'),
  'tenant.notification_users': whole('one row per user'),
  // Its marks change without a time of their own.
  'tenant.personal_users': whole('one row per user'),
  'tenant.push_subscriptions': whole('one row per browser of a user; dead ones are removed'),
  'tenant.api_keys': whole(
    'one row per API key; the limit `api.keys_max` counts the active ones (10 by default), a revoked one stays',
  ),
  'tenant.webhook_endpoints': whole('one row per address a member adds for outgoing webhooks'),
  // Only the platform starts a test, one open one per subject; an ended one stays.
  'tenant.experiments': whole('one row per test with real visitors or cases'),
  'tenant.experiment_totals': whole(
    'one row per goal, stage, version and source of the figures of a test',
  ),
  // The data of a rollup is not copied. The switch raises the epoch of the feed, so no answer comes
  // from the definitions as they are, and `totals.sync` builds each of them anew.
  'tenant.totals_rollups': whole('one row per definition of stored totals, at most 24 in use'),
  'tenant.ads_funding': whole('one row per tenant'),
  'tenant.tax_entity_settings': whole('one row per legal entity, which the plan limits'),
  'tenant.tax_registrations': whole('one row per legal entity and place it is registered in'),
  'tenant.period_locks': whole('one row per legal entity and area of the books'),
  'tenant.assistant_settings': whole('one row per user who changed one'),
  'tenant.country_pack_entities': whole('one row per legal entity, which the plan limits'),
  'tenant.legal_entities': whole('one row per legal entity, which the plan limits'),
  'tenant.currencies': whole('one row per enabled currency, at most 50'),
  'tenant.email_senders': whole('one row per sender address'),
  'tenant.email_settings': whole('one row per tenant'),
  'tenant.integration_connections': whole('one row per connection'),
  'tenant.integration_oauth': whole('one row per connection'),
  'tenant.inbox_settings': whole('one row per tenant'),
  'tenant.inbox_channels': whole('one row per channel'),
  'tenant.inbox_wa_templates': whole(
    'one row per name and language of the templates of a WhatsApp account, which Meta limits; a sync reads at most 20 pages',
    { batchRows: 100 },
  ),
  'tenant.knowledge_playbook_overrides': whole('at most nine sections of the one playbook'),
  'tenant.knowledge_profile': whole('one row per tenant'),
  'tenant.knowledge_images': whole('one row per picture of the business; nothing writes one yet'),
  'tenant.knowledge_sources': whole('one website per tenant'),
  'tenant.knowledge_crawl_pages': whole('at most 300 pages of the one website'),
  'tenant.schedule_settings': whole('one row per tenant'),
  'tenant.schedule_calendly': whole('one row per tenant'),
  'tenant.schedule_calendars': whole('one row per tenant'),
  'tenant.portal_settings': whole('one row per tenant'),
  'tenant.offline_settings': whole('one row per tenant'),
  'tenant.offline_working_sets': whole('one row per record type'),
  'tenant.workflow_definitions': whole(
    'one row per published body of a workflow; a body no run names is removed',
    { batchRows: 40 },
  ),
  'tenant.workflow_schedules': whole('one row per scheduled workflow'),
  'tenant.workflow_hooks': whole('one row per webhook address of a workflow'),
  'tenant.workflow_usage': whole('one row per day of the last 25 months'),

  // ---------- skip ----------
  'hosting.tenants': { policy: 'skip', reason: 'the move itself writes the row on both sides' },
  'meta.generated_migrations': {
    policy: 'skip',
    reason:
      'the ledger of the tables made in this database; the replay writes the rows of the target',
  },
  'tenant.change_log': { policy: 'skip', reason: 'the feed of the target starts empty' },
  'feed.ticks': { policy: 'skip', reason: 'the feed of the target starts empty' },
  'jobs.due': { policy: 'skip', reason: 'rebuilt from the outbox', sequence: 'seq' },
  'jobs.failures': { policy: 'skip', reason: 'evidence of the database it happened in' },
  'tenant.totals_rollup_rows': {
    policy: 'skip',
    reason: 'totals of the records; `totals.sync` builds them again on the target',
  },
  'tenant.totals_rollup_members': {
    policy: 'skip',
    reason: 'what the stored totals counted; `totals.sync` builds it again on the target',
  },
  'tenant.restore_stage': {
    policy: 'skip',
    reason: 'working rows of a restore; the preflight refuses a tenant in the middle of one',
  },
  'tenant.records_copy_dirty': {
    policy: 'skip',
    reason: 'working rows of the records split; the preflight refuses a tenant in the middle of it',
    sequence: 'seq',
  },
};

// The table of its own of a very large record type (docs/design/part-33.md 2.3): made in one
// tenant's database by a generated migration, so no entry can name it.
const GENERATED: MovePolicy = { policy: 'record', keys: [{ id: 'id', type: 'type_id' }] };

/** True for the name of a generated table, of any tenant. */
export const isGenerated = (name: TableName): boolean =>
  name.startsWith('tenant.') && GENERATED_TABLE_PATTERN.test(name.slice('tenant.'.length));

/** The policy of a table: its entry, or for a generated table the one they all have. */
export function policyOf(
  name: TableName,
  policies: Record<TableName, MovePolicy> = MOVE_POLICIES,
): MovePolicy | undefined {
  if (Object.hasOwn(policies, name)) return policies[name];
  return isGenerated(name) ? GENERATED : undefined;
}

export interface CatalogColumn {
  name: string;
  /** As `format_type` prints it. */
  type: string;
  /** A generated column (`generated always as (…) stored`): never written. */
  generated: boolean;
}

export interface CatalogUniqueIndex {
  name: string;
  /** The key parts in order, as SQL: a column (quoted where needed) or an expression. */
  keys: string[];
  /** The condition of a partial index, as SQL. */
  where: string | null;
  nullsNotDistinct: boolean;
}

/** One table or partitioned table with a `tenant_id` column, as the catalog has it. */
export interface CatalogTable {
  name: TableName;
  /** In name order. */
  columns: CatalogColumn[];
  /** In key order; empty when the table has no primary key. */
  primaryKey: string[];
  /** The unique indexes besides the primary key, in name order. */
  uniqueIndexes: CatalogUniqueIndex[];
  /** The identity columns and those whose default is a sequence, in name order. */
  sequences: string[];
}

// The platform's schemas are named because locally they share the database. A temporary table is
// in a schema `pg_temp_<n>`, which `pg_` covers.
const CATALOG = `
  select n.nspname || '.' || c.relname as name,
         (select json_agg(json_build_object(
                   'name', a.attname,
                   'type', format_type(a.atttypid, a.atttypmod),
                   'generated', a.attgenerated <> '') order by a.attname)
            from pg_attribute a
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
         coalesce((select json_agg(a.attname order by k.at)
            from pg_index i
            cross join lateral unnest(i.indkey::int2[]) with ordinality as k(attnum, at)
            join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
           where i.indrelid = c.oid and i.indisprimary and k.at <= i.indnkeyatts),
           '[]'::json) as "primaryKey",
         coalesce((select json_agg(json_build_object(
                   'name', x.relname,
                   'keys', (select json_agg(pg_get_indexdef(i.indexrelid, k, true) order by k)
                              from generate_series(1, i.indnkeyatts) k),
                   'where', pg_get_expr(i.indpred, i.indrelid),
                   'nullsNotDistinct', i.indnullsnotdistinct) order by x.relname)
            from pg_index i join pg_class x on x.oid = i.indexrelid
           where i.indrelid = c.oid and i.indisunique and not i.indisprimary),
           '[]'::json) as "uniqueIndexes",
         coalesce((select json_agg(a.attname order by a.attname)
            from pg_attribute a
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
             and (a.attidentity <> ''
                  or pg_get_expr(d.adbin, d.adrelid) ~ '\\mnextval\\(')),
           '[]'::json) as sequences
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname not in ('platform', 'platform_api', 'auth', 'staff', 'information_schema')
     and left(n.nspname, 3) <> 'pg_'
     and exists (select 1 from pg_attribute a
                  where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped)
   order by 1`;

/** Every table and partitioned table (never a partition) with a `tenant_id` column. */
export function catalogTables(sql: SqlRunner): Promise<CatalogTable[]> {
  return sql.query<CatalogTable & Record<string, unknown>>(CATALOG);
}

/**
 * The catalog as one tenant's move sees it. A generated table belongs to one tenant and its name is
 * made of the tenant and the type; the tenant's own are those of the types in its rows of the
 * ledger `meta.generated_migrations` of this database. Every other one is in `others`: no move of
 * this tenant reads or writes it.
 */
export async function tenantTables(
  sql: SqlRunner,
  tenantId: string,
): Promise<{ tables: CatalogTable[]; others: TableName[] }> {
  const catalog = await catalogTables(sql);
  if (!catalog.some((table) => isGenerated(table.name))) return { tables: catalog, others: [] };
  const types = await sql.query<{ id: string }>(
    `select distinct type_id::text as id from meta.generated_migrations
      where tenant_id = $1::uuid and type_id is not null`,
    [tenantId],
  );
  const own = new Set<TableName>(
    types.map(({ id }): TableName => `tenant.${generatedTableName(tenantId.toLowerCase(), id)}`),
  );
  const isOther = ({ name }: CatalogTable): boolean => isGenerated(name) && !own.has(name);
  return {
    tables: catalog.filter((table) => !isOther(table)),
    others: catalog.filter(isOther).map((table) => table.name),
  };
}

/** The columns a policy names, but its sequence column; those inside `open` are not known here. */
function namedColumns(policy: MovePolicy): string[] {
  if (policy.policy === 'record') {
    return policy.keys.flatMap((k) => [k.id, k.type, k.field].filter((c) => c !== undefined));
  }
  if (policy.policy === 'append') return policy.parent ? [policy.parent.column] : [...policy.since];
  return [];
}

/**
 * One message per table without an entry, entry without a table, column an entry names and the
 * table lacks, sequence or identity column its entry does not declare, and table without a
 * primary key. A generated table needs no entry. Empty when the policies match the catalog.
 */
export function comparePolicies(
  catalog: readonly CatalogTable[],
  policies: Record<TableName, MovePolicy> = MOVE_POLICIES,
): string[] {
  const issues: string[] = [];
  for (const table of catalog) {
    if (table.primaryKey.length === 0) issues.push(`${table.name}: no primary key`);
    const policy = policyOf(table.name, policies);
    if (!policy) {
      issues.push(`${table.name}: no entry in MOVE_POLICIES (give it a move policy)`);
      continue;
    }
    const columns = new Set(table.columns.map((c) => c.name));
    const named = policy.sequence
      ? [...namedColumns(policy), policy.sequence]
      : namedColumns(policy);
    for (const column of new Set(named)) {
      if (!columns.has(column)) {
        issues.push(`${table.name}: the entry names column "${column}", which the table lacks`);
      }
    }
    for (const column of table.sequences) {
      if (column !== policy.sequence) {
        issues.push(`${table.name}: column "${column}" has a sequence the entry does not declare`);
      }
    }
  }
  const tables = new Set<string>(catalog.map((t) => t.name));
  for (const name of Object.keys(policies).sort()) {
    if (!tables.has(name)) issues.push(`${name}: entry in MOVE_POLICIES without a table`);
  }
  return issues;
}
