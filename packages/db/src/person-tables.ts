// Where a person is (docs/design/part-12-t12i.md, section 6): what becomes of every tenant table,
// and of every place outside them, when a person is erased. `packages/db/test/person-tables.test.ts`
// reads the catalog of every tenant database and fails for a table without an entry and for an
// entry without a table, so no new table is silently left out of an erasure. A track that adds a
// tenant table adds its line here (docs/HOWTO.md, "Add a tenant table").
//
// Two persons are asked for: the subject is a record that stands for a person (a lead, a contact);
// the member is a user of the workspace. A text that names somebody in passing (a note on another
// record, a page of a website) is no reason for another rule: no code can find it.
import { TENANT_TABLES } from './tenant-tables.ts';

/**
 * What an erasure does with a table or a place:
 * - `none`: nobody is in it;
 * - `ids`: only an id, a code or a hash that names nobody once the record or the account is
 *   emptied; the rows stay. With text in the table `why` says what that text is;
 * - `follows`: the record itself and what is made from it. The record store takes it along
 *   (`eraseRecordValues`), the list of redactions does for the history and the audit log;
 * - `law`: kept although it names the person; `why` says by which duty;
 * - `expires:<days>`: code removes the rows when they are that many days old; `why` names it;
 * - `place:<key>`: a place of `packages/server/src/privacy/places/` empties it;
 * - `module:<key>`: an eraser a module registers does, or a function the erasure calls by name
 *   (`sites`: `eraseSitePerson`; `personal`: `forgetPersonal`; `members`: the removal of a member).
 */
export type PersonRule =
  | 'none'
  | 'ids'
  | 'follows'
  | 'law'
  | `expires:${number}`
  | `place:${string}`
  | `module:${string}`;

/**
 * Outside the tenant tables there is one more: `stays`. The place is out of reach of the workspace
 * or is never rewritten; `why` says who keeps it. The answer to an erasure names such places.
 */
export type PersonElsewhereRule = PersonRule | 'stays';

export interface PersonEntry<Rule extends string = PersonRule> {
  subject: Rule;
  member: Rule;
  why?: string;
}

/** Whom a rule is for. */
export type PersonSide = 'subject' | 'member';
/** A key somebody must serve, as it stands in the lists. */
export type PersonPlaceKey = `place:${string}` | `module:${string}`;

// One entry per line, so tracks that add tables merge cleanly.
// biome-ignore format: one entry per line
export const PERSON_TABLES: Readonly<Record<string, PersonEntry>> = {
  records: { subject: 'follows', member: 'ids', why: 'owner, creator and user fields are ids; a colleague named in a text of the record stays' },
  rt_sample: { subject: 'follows', member: 'ids', why: 'as records: the sample of a type with its own table' },
  record_versions: { subject: 'follows', member: 'ids', why: 'old and new values: redacted by the list of redactions; of the member the actor and user values, all ids' },
  record_links: { subject: 'follows', member: 'none' },
  record_unique_fields: { subject: 'ids', member: 'none', why: 'sample holds ids of records, state a code' },
  record_unique_keys: { subject: 'follows', member: 'none' },
  record_index: { subject: 'follows', member: 'ids', why: 'v_id of a user field is an id; v_text is the text of the record' },
  record_index_fields: { subject: 'none', member: 'none' },
  search_index: { subject: 'follows', member: 'none' },
  config_versions: { subject: 'ids', member: 'ids', why: 'the set-up of the workspace; a filter or a default can name a record or a user by its id' },
  config_state: { subject: 'ids', member: 'ids', why: 'the draft of the set-up, as config_versions' },
  config_draft_entries: { subject: 'ids', member: 'ids', why: 'one object of the draft, as config_versions' },
  config_object_revs: { subject: 'ids', member: 'ids', why: 'one object of the set-up, as config_versions' },
  files: { subject: 'none', member: 'none', why: 'the logo and the icon of the workspace' },
  file_objects: { subject: 'place:files', member: 'ids', why: 'uploaded_by is an id; the name of a file of their own (sound, a file for the assistant) goes with the place that names the file' },
  notifications: { subject: 'place:notices', member: 'place:notices' },
  notification_defaults: { subject: 'none', member: 'ids', why: 'kind and email are codes' },
  notification_prefs: { subject: 'none', member: 'place:notices' },
  notification_users: { subject: 'none', member: 'place:notices' },
  org_units: { subject: 'none', member: 'none' },
  org_unit_closure: { subject: 'none', member: 'none' },
  user_org_units: { subject: 'none', member: 'module:members' },
  user_groups: { subject: 'none', member: 'none' },
  user_group_members: { subject: 'none', member: 'module:members' },
  user_roles: { subject: 'none', member: 'module:members' },
  records_v2: { subject: 'follows', member: 'ids', why: 'as records' },
  record_index_v2: { subject: 'follows', member: 'ids', why: 'as record_index' },
  record_counts: { subject: 'none', member: 'none' },
  comments: { subject: 'place:comments', member: 'ids', why: 'author and mentions are ids; a comment of their own keeps its text and loses the name' },
  activity: { subject: 'ids', member: 'ids', why: 'data takes ids, counts and booleans only (checkData of server/src/activity/log.ts)' },
  print_outputs: { subject: 'place:prints', member: 'ids', why: 'user_id is an id; what was printed is data of the workspace, and its file goes after 7 days' },
  inbox_settings: { subject: 'none', member: 'ids', why: 'the set-up of the inbox; updated_by is an id' },
  inbox_threads: { subject: 'place:inbox', member: 'ids', why: 'ai_paused_by is an id' },
  inbox_lead_state: { subject: 'ids', member: 'ids' },
  inbox_lead_assessments: { subject: 'place:inbox', member: 'none' },
  inbox_merge_suggestions: { subject: 'ids', member: 'ids', why: 'reason, key_kind and state are codes; merge_cursor holds ids of fields, conversations and commands' },
  module_settings: { subject: 'none', member: 'ids', why: 'settings of the workspace; an address typed into one is the address of the workspace' },
  knowledge_sources: { subject: 'none', member: 'ids', why: 'addresses of websites and codes' },
  knowledge_items: { subject: 'none', member: 'ids', why: 'facts about the workspace, from its website or written for it' },
  knowledge_profile: { subject: 'none', member: 'ids', why: 'the profile of the workspace; who is named there stands on its website' },
  knowledge_images: { subject: 'none', member: 'ids', why: 'pictures of the workspace and where they came from' },
  knowledge_crawl_pages: { subject: 'none', member: 'none' },
  knowledge_playbook_overrides: { subject: 'none', member: 'ids', why: 'instructions of the workspace for the assistant' },
  workflow_definitions: { subject: 'none', member: 'ids', why: 'a published workflow of the workspace; a member in it is an id' },
  workflow_runs: { subject: 'place:workflows', member: 'ids', why: 'started_by and principal_user_id are ids; while a run acts as the member the erasure is refused' },
  workflow_step_runs: { subject: 'place:workflows', member: 'ids', why: 'the outputs belong to the record of the run; they name members by id' },
  workflow_approvals: { subject: 'place:workflows', member: 'none' },
  workflow_approval_assignees: { subject: 'place:workflows', member: 'ids', why: 'the decision of a member is kept as a comment is: the text stays, the name goes' },
  workflow_schedules: { subject: 'none', member: 'none' },
  import_schedules: { subject: 'none', member: 'ids', why: 'names and settings of an import; while it runs as the member the erasure is refused' },
  computed_fields: { subject: 'none', member: 'none', why: 'error is a code, never a value' },
  formula_links: { subject: 'follows', member: 'none' },
  schedule_settings: { subject: 'none', member: 'ids', why: 'the rules of meetings and the fields they write; updated_by is an id' },
  schedule_holds: { subject: 'place:calendar', member: 'ids', why: 'created_by is an id; the keys are of the customer who booked' },
  legal_entities: { subject: 'none', member: 'none', why: 'the workspace itself, also when it bears the name of its owner' },
  currencies: { subject: 'none', member: 'none' },
  exchange_rates: { subject: 'none', member: 'ids', why: 'note is about the rate' },
  country_pack_entities: { subject: 'none', member: 'ids', why: 'which pack of a country was applied' },
  tax_entity_settings: { subject: 'none', member: 'ids', why: 'codes of taxes' },
  tax_registrations: { subject: 'none', member: 'none', why: 'numbers of the workspace itself' },
  personal_users: { subject: 'none', member: 'module:personal' },
  personal_layouts: { subject: 'none', member: 'module:personal' },
  invoicing_settings: { subject: 'none', member: 'ids', why: 'accounts and footer of the workspace itself' },
  personal_pages: { subject: 'none', member: 'module:personal' },
  audit_log: { subject: 'follows', member: 'follows', why: 'redacted by the list of redactions: the record and its files, and for a member the rows with their address; the ids stay' },
  outbox: { subject: 'expires:14', member: 'expires:14', why: 'SWEEP_OUTBOX_DAYS in db/src/logs.ts, once an event is handled; mostly ids, an address in invitation.cancel' },
  audit_log_v2: { subject: 'follows', member: 'follows', why: 'as audit_log' },
  outbox_v2: { subject: 'expires:14', member: 'expires:14', why: 'keep_days of migration 1120; dropParts in db/src/dated-parts.ts drops a day that ended that long ago, once its events are handled' },
  jobs_done: { subject: 'none', member: 'none' },
  command_log: { subject: 'ids', member: 'ids', why: 'action, kind of object and ids; result is a type, an id and a version' },
  staff_access: { subject: 'none', member: 'ids', why: 'staff_name is staff of the platform, not a member' },
  email_messages: { subject: 'place:mail', member: 'place:mail' },
  email_suppressions: { subject: 'ids', member: 'ids', why: 'a hash of the address, kept: without it mail would go to the person again' },
  email_senders: { subject: 'none', member: 'place:mail' },
  email_settings: { subject: 'none', member: 'place:mail' },
  integration_connections: { subject: 'none', member: 'ids', why: 'connections of the workspace, their settings and sealed secrets' },
  integration_oauth: { subject: 'none', member: 'ids', why: 'scopes and codes of a connection of the workspace' },
  api_keys: { subject: 'none', member: 'ids', why: 'name, hash and last characters of a key of the workspace' },
  connector_calls: { subject: 'expires:90', member: 'expires:90', why: 'CONNECTOR_CALL_RETENTION_DAYS in server/src/jobs/workflows-cleanup.ts; a path may hold an id or an address' },
  push_subscriptions: { subject: 'none', member: 'place:notices' },
  device_settings: { subject: 'none', member: 'ids', why: 'mode is a code' },
  signin_policy: { subject: 'none', member: 'ids', why: 'codes; the person of break_glass_user_id is not erased before another is named' },
  network_policy: { subject: 'none', member: 'ids', why: 'networks the workspace allows' },
  ai_conversations: { subject: 'place:assistant', member: 'place:assistant' },
  ai_messages: { subject: 'place:assistant', member: 'place:assistant' },
  ai_proposals: { subject: 'place:assistant', member: 'place:assistant' },
  sso_domains: { subject: 'none', member: 'none' },
  sso_connections: { subject: 'none', member: 'none' },
  sso_identities: { subject: 'none', member: 'place:signin' },
  sso_link_codes: { subject: 'none', member: 'place:signin' },
  sso_replay: { subject: 'none', member: 'none', why: 'numbers of assertions, never whose' },
  scim_tokens: { subject: 'none', member: 'ids', why: 'name and hash of a token of the workspace' },
  directory_users: { subject: 'none', member: 'place:signin' },
  directory_groups: { subject: 'none', member: 'none' },
  directory_group_members: { subject: 'none', member: 'place:signin' },
  directory_group_map: { subject: 'none', member: 'none' },
  design_settings: { subject: 'none', member: 'ids', why: 'pack and mode are codes' },
  offline_settings: { subject: 'none', member: 'ids' },
  offline_working_sets: { subject: 'ids', member: 'ids', why: 'a filter of the set-up; it can name a record or a user by its id' },
  offline_devices: { subject: 'none', member: 'place:devices' },
  inbox_channels: { subject: 'none', member: 'ids', why: 'accounts of the workspace and sealed secrets; external_id is the address of a mailbox customers write to, kept while it is connected, also when it bears the name of a member' },
  inbox_identities: { subject: 'place:inbox', member: 'none' },
  inbox_identity_keys: { subject: 'place:inbox', member: 'none' },
  inbox_messages: { subject: 'place:inbox', member: 'none' },
  inbox_message_parts: { subject: 'place:inbox', member: 'none' },
  inbox_widget_sessions: { subject: 'place:inbox', member: 'none' },
  inbox_wa_templates: { subject: 'none', member: 'none' },
  script_invocations: { subject: 'place:workflows', member: 'ids', why: 'started_by is an id; outputs and logs belong to the record of the run' },
  inbox_ai_turns: { subject: 'ids', member: 'none', why: 'codes, a model and a version; the checks of migration 3621 let no text in' },
  inbox_identity_confirmations: { subject: 'ids', member: 'ids' },
  portal_settings: { subject: 'none', member: 'ids', why: 'the title of the portal' },
  portal_users: { subject: 'place:portal', member: 'ids', why: 'invited_by is an id; the address and the name are of the customer' },
  portal_codes: { subject: 'place:portal', member: 'none' },
  portal_sessions: { subject: 'place:portal', member: 'none' },
  portal_links: { subject: 'place:portal', member: 'ids', why: 'created_by is an id; note is about the customer' },
  workflow_hooks: { subject: 'none', member: 'ids', why: 'a sealed secret' },
  workflow_hook_receipts: { subject: 'none', member: 'none', why: 'the digest of a delivery' },
  workflow_usage: { subject: 'none', member: 'none' },
  change_log: { subject: 'ids', member: 'ids', why: 'subject and kind are codes of what changed, never a value' },
  change_feed_epoch: { subject: 'none', member: 'none' },
  schedule_calendly: { subject: 'none', member: 'none' },
  experiment_applies: { subject: 'none', member: 'ids', why: 'what a test put into use; reasons are about the test' },
  ads_funds: { subject: 'none', member: 'none', why: 'money of the workspace; note is about a booking' },
  ads_charges: { subject: 'none', member: 'none' },
  ads_funding: { subject: 'none', member: 'ids', why: 'a currency, a month and codes of alarms' },
  ads_refunds: { subject: 'none', member: 'none' },
  payments: { subject: 'place:payments', member: 'none', why: 'the address goes; amounts and references stay by the law on bookkeeping' },
  payment_events: { subject: 'law', member: 'none', why: 'bookkeeping: what happened to a payment, by its id' },
  payment_refunds: { subject: 'law', member: 'ids', why: 'bookkeeping: a repayment, by the id of its payment; created_by is an id' },
  experiments: { subject: 'none', member: 'ids', why: 'name, versions and goals of a test' },
  experiment_units: { subject: 'ids', member: 'place:experiments', why: 'unit is the id of a visitor or a case, never an address (checkUnit of server/src/experiments/unit-name.ts)' },
  experiment_events: { subject: 'none', member: 'none' },
  experiment_totals: { subject: 'none', member: 'none' },
  assistant_files: { subject: 'expires:1', member: 'place:assistant', why: 'expires_at is a day after the upload; server/src/jobs/assistant-files-sweep.ts deletes the rows' },
  schedule_calendars: { subject: 'none', member: 'place:calendar', why: 'calendar_id is an e-mail address at Google: of the member whose own calendar was connected; busy_cache holds times only (checks of migration 3730)' },
  schedule_offers: { subject: 'ids', member: 'ids', why: 'caller_key is the id of a conversation or a user, or the hash of a token (checks of migration 3732)' },
  webhook_endpoints: { subject: 'none', member: 'ids', why: 'addresses of systems of the workspace and a sealed secret' },
  webhook_deliveries: { subject: 'ids', member: 'none', why: 'topic, status and last_code are codes' },
  totals_rollups: { subject: 'none', member: 'none' },
  tax_vat_checks: { subject: 'law', member: 'ids', why: 'bookkeeping: the proof that the VAT number of a buyer was checked; checked_by is an id' },
  period_locks: { subject: 'none', member: 'ids', why: 'reason is about the period' },
  voice_recordings: { subject: 'expires:30', member: 'place:assistant', why: 'expires_at is 30 days after the recording (migration 4620); server/src/jobs/voice-recordings-sweep.ts removes sound and row' },
  assistant_settings: { subject: 'none', member: 'place:assistant' },
  shared_screens: { subject: 'place:assistant', member: 'place:assistant' },
  shared_screen_opens: { subject: 'none', member: 'place:assistant' },
  automation_units: { subject: 'ids', member: 'none', why: 'unit is the id of a page or a conversation; the rest are codes and figures (migration 4402)' },
  sites: { subject: 'none', member: 'ids', why: 'name and codes of a website' },
  site_versions: { subject: 'none', member: 'ids', why: 'the website of the workspace; who is named there is named in public' },
  site_approvals: { subject: 'none', member: 'ids', why: 'feedback is about the website' },
  site_outcomes: { subject: 'module:sites', member: 'none' },
  site_images: { subject: 'none', member: 'none' },
  site_flags: { subject: 'none', member: 'none' },
  imports: { subject: 'place:imports', member: 'expires:30', why: 'an error may quote a value of a row, also an address of a member; IMPORT_KEEP_DAYS in server/src/jobs/records-import-sweep.ts; the users are ids' },
  import_chunks: { subject: 'place:imports', member: 'expires:7', why: 'raw rows may name who looked after a customer; IMPORT_CHUNKS_KEEP_DAYS in server/src/jobs/records-import-sweep.ts' },
  intake_projects: { subject: 'none', member: 'place:imports', why: 'source_config.account.label is the address or the name of the account that was connected; the plan is columns and choices of the old system; while it runs as the member the erasure is refused' },
  intake_runs: { subject: 'none', member: 'none', why: 'the plan (columns and choices of the old system), vendor cursors, codes and counts, never a row (migration 4000)' },
  intake_sources: { subject: 'place:imports', member: 'place:imports', why: 'the uploaded file is a whole list of customers and who looked after them' },
  intake_links: { subject: 'place:imports', member: 'place:imports', why: 'source_key may be the address of the customer, source_owner that of a member' },
  intake_writes: { subject: 'place:imports', member: 'none', why: 'source_key may be an address' },
  intake_setup: { subject: 'none', member: 'none', why: 'fields and options an import proposes' },
  record_counters: { subject: 'none', member: 'none' },
  record_counter_scopes: { subject: 'ids', member: 'none', why: 'scope is the id of an option, a record or a legal entity, with the period' },
  storage_state: { subject: 'none', member: 'none' },
  record_type_placements: { subject: 'ids', member: 'none', why: 'last_error is a code with the id of a record and a field' },
  record_type_columns: { subject: 'none', member: 'none' },
  rt_invoice: { subject: 'law', member: 'ids', why: 'bookkeeping: a posted invoice keeps its buyer; a draft is emptied as a record; owner, creator and poster are ids' },
  rt_invoice_line: { subject: 'law', member: 'ids', why: 'bookkeeping: as rt_invoice' },
  rt_invoice_tax: { subject: 'law', member: 'ids', why: 'bookkeeping: as rt_invoice' },
  document_renders: { subject: 'law', member: 'ids', why: 'bookkeeping: the file of a posted invoice; rendered_by is an id' },
  invoicing_payments: { subject: 'law', member: 'ids', why: 'bookkeeping: reference and note of a payment of an invoice; the users are ids' },
  restore_stage: { subject: 'follows', member: 'follows', why: 'copies of rows during a restore, gone at its end; an erasure and a restore exclude each other' },
  records_copy_dirty: { subject: 'ids', member: 'none' },
  intake_objects: { subject: 'place:imports', member: 'place:imports', why: 'profiles holds example values of each column' },
  intake_rows: { subject: 'place:imports', member: 'place:imports', why: 'a raw row names its customer and who looked after them' },
  intake_keys: { subject: 'place:imports', member: 'none' },
  intake_source_info: { subject: 'place:imports', member: 'place:imports', why: 'items holds the users of the old system and ids of its rows' },
  record_type_move_dirty: { subject: 'ids', member: 'none' },
  totals_rollup_rows: { subject: 'follows', member: 'ids', why: 'a group is a value of the records; of a user field it is an id' },
  totals_rollup_members: { subject: 'follows', member: 'ids', why: 'as totals_rollup_rows' },
  assistant_turns: { subject: 'expires:1', member: 'place:assistant', why: 'TURN_DAYS in server/src/assistant/turns/store.ts; deleteExpired there deletes what is past it' },
  site_previews: { subject: 'none', member: 'ids', why: 'the hash of a link' },
  site_visitors: { subject: 'module:sites', member: 'none', why: 'the visitors the outcomes of the record lead to; who led to none is known by nobody, and goes after 400 days' },
  site_consents: { subject: 'ids', member: 'none', why: 'the proof of an answer: codes, a language, a country and the id of a visitor whose row is gone' },
  site_beacons: { subject: 'module:sites', member: 'none', why: 'goes with its visitor, and by itself within 25 hours' },
  site_visits: { subject: 'module:sites', member: 'none', why: 'goes with its visitor' },
  site_days: { subject: 'none', member: 'none', why: 'sums by day, page and section' },
  site_steps: { subject: 'module:sites', member: 'none', why: 'loses its visitor; subject_id is an id, the rest a code, an amount and a currency' },
};

/**
 * The places outside the tenant tables. A key with a dot is a table, `<schema>.<table>`; `files:`
 * is the object store by the kind of the file, `service:` another company's system. What the
 * outbox, the mail log, the change log and the search hold stands in `PERSON_TABLES`.
 */
// biome-ignore format: one entry per line
export const PERSON_ELSEWHERE: Readonly<Record<string, PersonEntry<PersonElsewhereRule>>> = {
  // Sign-in. An account is the person's own and may belong to several workspaces.
  'auth.user': { subject: 'none', member: 'stays', why: 'the account belongs to the person, not to the workspace' },
  'auth.account': { subject: 'none', member: 'stays', why: 'goes with the account' },
  'auth.two_factor': { subject: 'none', member: 'stays', why: 'goes with the account' },
  'auth.passkey': { subject: 'none', member: 'stays', why: 'goes with the account' },
  'auth.verification': { subject: 'none', member: 'stays', why: 'a code of the sign-in of the account, valid for minutes; not of one workspace' },
  'auth.member': { subject: 'none', member: 'module:members' },
  'auth.session': { subject: 'none', member: 'module:members', why: 'the sessions in this workspace end with the membership' },
  'auth.invitation': { subject: 'none', member: 'module:members', why: 'a cancelled or accepted invitation keeps the address: it is emptied too, not only cancelled' },
  // The platform's own tables.
  'platform.signups': { subject: 'none', member: 'stays', why: 'who ordered the workspace: the contract with the platform' },
  'platform.tenant_billing': { subject: 'none', member: 'ids', why: 'billing_user_id is an id; the rest are codes' },
  'platform.trial_offers': { subject: 'none', member: 'stays', why: 'an offer of the platform to an address' },
  'platform.trial_uses': { subject: 'none', member: 'ids', why: 'hashes, kept so that a trial is given once' },
  'platform.handoffs': { subject: 'none', member: 'ids', why: 'staff_name is staff of the platform; the user is an id' },
  'platform.api_key_hours': { subject: 'none', member: 'expires:100', why: 'network addresses of calls; platform_api.api_key_usage_prune (migration 0901), called by server/src/jobs/api-keys-audit.ts' },
  'platform.email_sends': { subject: 'ids', member: 'ids', why: 'the number a provider gave a message, no address' },
  'platform.scripts': { subject: 'none', member: 'ids', why: 'written by staff of the platform' },
  'platform.script_versions': { subject: 'none', member: 'ids', why: 'author_name and approved_name are staff of the platform; member_id is an id' },
  'platform.experiment_units': { subject: 'none', member: 'ids', why: 'unit is an id, never an address (checkUnit)' },
  'platform.revenue_entries': { subject: 'none', member: 'ids', why: 'what a workspace paid; user_id is an id' },
  'platform.intake_profile_offers': { subject: 'none', member: 'ids', why: 'the columns of an import that a workspace shared, no rows' },
  'platform.inbox_routes': { subject: 'none', member: 'ids', why: 'external_id as in inbox_channels: the account of a channel, gone with it' },
  'platform.site_reports': { subject: 'stays', member: 'stays', why: 'what a visitor reported of a website to staff of the platform; the workspace is not told of it. The address goes after 90 days, the report after 24 months (server-admin/src/sites/part.ts)' },
  'platform.staff_audit': { subject: 'stays', member: 'stays', why: 'what staff did, kept by the platform; its detail may name somebody staff acted for' },
  'platform.tenant_operations': { subject: 'stays', member: 'stays', why: 'what was done with the workspace, kept by the platform: counts, ids and a reason staff wrote' },
  'platform.tenant_restore_runs': { subject: 'stays', member: 'stays', why: 'what was done with the workspace, kept by the platform: counts, ids and a reason staff wrote' },
  // The job queue.
  'pgboss.job': { subject: 'ids', member: 'ids', why: 'a pointer to an event: job, workspace and ids' },
  'jobs.due': { subject: 'ids', member: 'ids', why: 'a pointer to an event of the outbox' },
  'jobs.failures': { subject: 'expires:90', member: 'expires:90', why: 'FAILURE_DAYS in jobs/src/lane.ts; message is cleaned of addresses and numbers, a name may stand in it' },
  'feed.ticks': { subject: 'none', member: 'none' },
  // The object store, by the kind of the file.
  'files:attachment': { subject: 'place:files', member: 'place:assistant', why: 'a file on a record belongs to the record; of the member are those given to the assistant' },
  'files:print_output': { subject: 'place:prints', member: 'none' },
  'files:report_export': { subject: 'expires:7', member: 'expires:7', why: 'a list with many people, no link to one; OUTPUT_KEEP_DAYS in server/src/print/outputs.ts, removed by server/src/jobs/print-outputs-cleanup.ts' },
  'files:voice_recording': { subject: 'expires:30', member: 'place:assistant', why: 'as voice_recordings' },
  'files:intake_file': { subject: 'place:files', member: 'none', why: 'attached to its record by the import' },
  'files:intake_source': { subject: 'place:imports', member: 'place:imports', why: 'the whole list an import reads' },
  'files:site_image': { subject: 'none', member: 'none' },
  'files:document': { subject: 'law', member: 'none', why: 'bookkeeping: the file of a posted invoice' },
  'files:workspace_export': { subject: 'expires:7', member: 'expires:7', why: 'EXPORT_KEEP_DAYS in server-admin/src/lifecycle/export.ts' },
  'files:audit_archive': { subject: 'stays', member: 'stays', why: 'months of the audit log put away for the years of the workspace; a file is never rewritten' },
  // Copies.
  'copies:backups': { subject: 'stays', member: 'stays', why: 'a backup is never rewritten and ages out; after a restore the erasures are done again' },
  'copies:devices': { subject: 'follows', member: 'follows', why: 'a device drops the record when it next checks in, and everything when its user is no member any more' },
  'copies:process_memory': { subject: 'follows', member: 'follows', why: 'read again from the tables within a minute' },
  // Outside services: telling them is the duty of the company (GDPR article 19).
  'service:error_reports': { subject: 'stays', member: 'stays', why: 'addresses and numbers are cleaned before sending, a name is not recognised' },
  'service:webhooks': { subject: 'stays', member: 'stays', why: 'systems of the workspace that received events' },
  'service:calendars': { subject: 'stays', member: 'stays', why: 'events in a calendar outside' },
  'service:mail': { subject: 'stays', member: 'stays', why: 'the provider that delivered the mail, and the mailbox it went to' },
  'service:messaging': { subject: 'stays', member: 'stays', why: 'the channel the person wrote through' },
  'service:payments': { subject: 'stays', member: 'stays', why: 'the payment provider keeps what its law asks' },
  'service:ai': { subject: 'stays', member: 'stays', why: 'the provider of the model got the texts it answered' },
  'service:directory': { subject: 'none', member: 'stays', why: 'the directory of the workspace; if it still names the person, the next synchronisation makes them again' },
};

const isPlaceKey = (rule: string): rule is PersonPlaceKey =>
  rule.startsWith('place:') || rule.startsWith('module:');
const SIDES: readonly PersonSide[] = ['subject', 'member'];

function keysOf(
  entries: Iterable<PersonEntry<PersonElsewhereRule>>,
  sides: readonly PersonSide[],
): PersonPlaceKey[] {
  const keys = new Set<PersonPlaceKey>();
  for (const entry of entries) {
    for (const side of sides) if (isPlaceKey(entry[side])) keys.add(entry[side]);
  }
  return [...keys].sort();
}

/**
 * Every key somebody must serve, as it stands in the two lists (`place:files`, `module:sites`),
 * sorted, each once; with `side` only those named for a subject or for a member.
 */
export function personPlaceKeys(side?: PersonSide): PersonPlaceKey[] {
  return keysOf(
    [...Object.values(PERSON_TABLES), ...Object.values(PERSON_ELSEWHERE)],
    side === undefined ? SIDES : [side],
  );
}

/**
 * The keys with a table whose rows a restore brings back (restore kind `restore`): what they
 * emptied must be emptied again after one.
 */
export function restoredPlaceKeys(): PersonPlaceKey[] {
  return keysOf(
    Object.entries(PERSON_TABLES)
      .filter(([name]) => TENANT_TABLES[name]?.restore === 'restore')
      .map(([, entry]) => entry),
    SIDES,
  );
}

/** A tenant table of the catalog and those of its columns that can hold text. */
export interface PersonCatalogTable {
  name: string;
  textColumns: readonly string[];
}

const RULE_FORM =
  /^(?:none|ids|follows|law|expires:[1-9]\d{0,4}|(?:place|module):[a-z][a-z0-9_]*)$/;
const RULES_IN_WORDS =
  'none (nobody is in it), ids (only ids that name nobody afterwards), follows (made from the ' +
  'record), law (kept by a duty), expires:<days> (code removes the rows), place:<key> (a place of ' +
  'packages/server/src/privacy/places empties it), module:<key> (an eraser your module registers)';

/** One message per rule with a wrong form and per rule whose `why` is missing. */
export function personEntryIssues(
  name: string,
  entry: PersonEntry<string>,
  options: { textColumns?: readonly string[]; stays?: boolean } = {},
): string[] {
  const issues: string[] = [];
  const text = options.textColumns ?? [];
  const reasons = new Set<string>();
  for (const side of SIDES) {
    const rule = entry[side];
    if (!(RULE_FORM.test(rule) || (options.stays === true && rule === 'stays'))) {
      issues.push(
        `${name}: unknown rule "${String(rule)}" for the ${side}; the rules: ${RULES_IN_WORDS}`,
      );
    }
    if (rule === 'law') reasons.add('law: by which duty the rows are kept');
    if (rule === 'stays') reasons.add('stays: who keeps it');
    if (rule.startsWith('expires:')) reasons.add('expires: which code removes the rows');
    if (rule === 'ids' && text.length > 0) {
      reasons.add(`ids: why the text in ${text.join(', ')} names nobody`);
    }
  }
  if (reasons.size > 0 && !entry.why?.trim()) {
    issues.push(`${name}: add a \`why\` to its entry (${[...reasons].join('; ')})`);
  }
  return issues;
}

/**
 * One message per catalog table without an entry, with the line to add, per entry without a table,
 * and those of `personEntryIssues`. Empty when the list matches the catalog.
 */
export function personTableIssues(
  catalog: Iterable<PersonCatalogTable>,
  entries: Readonly<Record<string, PersonEntry<string>>>,
): string[] {
  const tables = new Map([...catalog].map((t) => [t.name, t.textColumns] as const));
  const issues: string[] = [];
  for (const [name, textColumns] of [...tables].sort(([x], [y]) => x.localeCompare(y))) {
    if (Object.hasOwn(entries, name)) continue;
    const text =
      textColumns.length > 0 ? ` Columns that can hold text: ${textColumns.join(', ')}.` : '';
    issues.push(
      `tenant.${name}: no entry in PERSON_TABLES. Say what becomes of its rows when a person is ` +
        'erased: add to packages/db/src/person-tables.ts the line\n' +
        `  ${name}: { subject: 'none', member: 'none' },\n` +
        'with the right rule for the subject (the person a record stands for) and for the member ' +
        `(a user of the workspace). The rules: ${RULES_IN_WORDS}. With law, expires, or ids on a ` +
        `table with text, add \`why: '...'\`.${text} See docs/HOWTO.md, "Add a tenant table".`,
    );
  }
  for (const [name, entry] of Object.entries(entries).sort(([x], [y]) => x.localeCompare(y))) {
    const textColumns = tables.get(name);
    if (textColumns === undefined) {
      issues.push(
        `tenant.${name}: entry in PERSON_TABLES without a table; take its line out of ` +
          'packages/db/src/person-tables.ts',
      );
    }
    issues.push(...personEntryIssues(`tenant.${name}`, entry, { textColumns: textColumns ?? [] }));
  }
  return issues;
}
