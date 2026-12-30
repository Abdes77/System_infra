// What an export of a workspace holds of the tables of schema `tenant`, by name. The file goes to
// the customer, so a table or a column is out until somebody names it here: at run time nothing that
// is not named is written, and `packages/server/test/export/export-secrets.test.ts` compares the
// lists with the database's catalog, so a migration that adds one turns it red until it is decided.
//
// A new column or table of a track: name it in TENANT_COLUMNS, or give it one line in
// COLUMNS_LEFT_OUT (table, column, reason). `manifest.json` of the archive names whatever was left
// out or replaced. The platform's own tables are `PLATFORM_TABLES` of `export.ts`.
//
// Left out are the means to act as somebody: secrets (sealed too), the hashes of tokens and codes,
// and addresses that are a secret themselves. What the customer wrote, and hashes of plain data (of
// an address, a page, a unique value), stay in.

/**
 * The number of the rule an archive was written by, in the cursor and the result of its operation.
 * Raise it whenever something that was in the archive is taken out: an export under way then starts
 * over, and a finished file of another rule is linked no more (`lifecycle.exportLink`).
 */
export const EXPORT_RULE = 1;

/** The columns of each table that an archive holds, separated by a space. One line a table. */
export const TENANT_COLUMNS: Readonly<Record<string, string>> = {
  activity: 'tenant_id id type_id record_id kind actor_user_id at data',
  ads_accounts:
    'tenant_id id origin connection_id platform external_id parent_external_id identity_id name currency time_zone status closed_at mode usable payable needs needs_who needs_from stopped_at stop_cause paused_until_fixed resume_plan cap_minor spent_archived_minor opened_at first_active_at structure_read_at figures_read_at figures_through booked_through access_error_at next_watch_at created_at updated_at',
  ads_assets:
    'tenant_id account_id kind asset_key platform_id label state country found_at created_at updated_at',
  ads_budget_days: 'tenant_id object_id day max_minor created_at updated_at',
  ads_changes:
    'tenant_id id account_id plan_id change_key action basis reason raising state wait_reason cancel_reason attempt unapplied first_sent_at sent_at read_back_at missing_reads next_at partial open_step joined_to guard before external_id error need need_who need_since holds_account approved_by approved_at decided_by_staff undo_of created_at updated_at',
  ads_charges:
    'tenant_id id purpose period through_month budget_minor media_minor fee_minor fee_bp tax_minor currency stripe_invoice_id state tries next_at lease_until synced_at error_code created_at updated_at paid_at',
  ads_figures:
    'tenant_id account_id day level external_id spend_minor impressions clicks platform_leads platform_value_minor read_at created_at updated_at',
  ads_funding:
    'tenant_id budget_minor wanted_minor currency next_budget_minor next_from renew refund_after stopped_at fee_bp_override agreed_at agreed_by agreed_fee_bp agreed_budget_minor created_at updated_at alarms',
  ads_funds:
    'tenant_id id source_key kind media_minor fee_minor tax_minor currency account_id day charge_id created_at updated_at',
  ads_limits:
    'tenant_id scope_id amount_minor currency set_by set_at peak_month peak_minor split_minor base_minor created_at updated_at',
  ads_months: 'tenant_id month currency rates created_at updated_at',
  ads_objects:
    'tenant_id id account_id kind external_id parent_id marker ours plan_id plan_key status review review_reasons daily_minor lifetime_minor shared_budget_id end_day plan_last_day budget_since budget_previous_max end_day_moved edits paused_by final_url content_hash data first_seen_at seen_at changed_at unconfirmed_since budget_alarm_on created_at updated_at',
  ads_plan_versions:
    'tenant_id plan_id version plan hash source problems facts by created_at updated_at',
  ads_plans: 'tenant_id id status current_version running_version created_at updated_at',
  ads_platform_fee_days:
    'tenant_id account_id day country spend_minor known currency customer_minor customer_rate_ppm read_at created_at updated_at',
  ads_reads:
    'tenant_id account_id kind day wanted_until lease_until complete_at failures last_error created_at updated_at',
  ads_refunds:
    'tenant_id id charge_id media_minor fee_minor tax_minor currency cause via refund_minor credit_minor state stripe_credit_note_id stripe_refund_id error_code next_at synced_at created_at updated_at',
  ads_settings:
    'tenant_id state only_platform terms_version terms_by terms_at country_fees_at percent_on_all_at mode budget_minor budget_currency ceiling_minor ceiling_currency stopped_at stopped_by stopped_by_staff stop_reason domains bindings run_role_id version created_at updated_at',
  ai_conversations:
    'tenant_id id user_id title access_digest closed_at closed_reason message_count tokens created_at updated_at expires_at',
  ai_messages:
    'tenant_id conversation_id seq id role parts stopped grounds grounds_overflow model tokens created_at',
  ai_proposals:
    'tenant_id id conversation_id message_seq user_id kind type_id record_id expected_version values workflow_id workflow_record_id command_id state result created_at decided_at expires_at',
  api_keys:
    'tenant_id id name role_id last4 status expires_at audited_until version created_at created_by revoked_at revoked_by',
  assistant_files:
    'tenant_id file_id user_id kind state code sha256 pages lines notices created_at expires_at',
  assistant_settings: 'tenant_id user_id ask_before_saving speak_answers updated_at',
  audit_log:
    'tenant_id id at actor_user_id actor_staff_id action object_kind object_id detail request_id',
  audit_log_v2:
    'tenant_id id at actor_user_id actor_staff_id action object_kind object_id detail request_id',
  automation_units:
    'tenant_id key unit number trial_id arm stage share began_at runs failures touches mosts quiet tokens figures last_run updated_at',
  change_feed_epoch: 'tenant_id epoch bumped_at',
  change_log: 'tenant_id slot id txid type_id record_id subject user_id kind version at',
  command_log:
    'tenant_id command_id actor_user_id actor_staff_id action object_kind object_id result created_at actor_principal',
  comments:
    'tenant_id id type_id record_id parent_id author_id body mentions created_at edited_at deleted_at',
  computed_fields:
    'tenant_id field_id type_id formula_hash state cursor done total error started_at finished_at',
  config_draft_entries: 'tenant_id object_id format entry',
  config_object_revs: 'tenant_id object_id from_version format entry',
  config_state:
    'tenant_id published_version draft draft_pins draft_base_version draft_rev draft_updated_by draft_updated_at storage',
  config_versions: 'tenant_id version doc pins source note created_by created_at',
  connector_calls:
    'tenant_id id connection_id source run_id step_run_id method host path status error_code duration_ms request_bytes response_bytes at',
  country_pack_entities:
    'tenant_id legal_entity_id pack_id pack_version parts applied_at applied_by version',
  currencies: 'tenant_id code position created_at',
  design_settings: 'tenant_id pack updated_at updated_by mode',
  device_settings: 'tenant_id mode updated_at updated_by',
  directory_group_map: 'tenant_id group_id target_kind target_id',
  directory_group_members: 'tenant_id group_id directory_user_id',
  directory_groups: 'tenant_id id external_id display_name version created_at updated_at',
  directory_users:
    'tenant_id id user_id external_id user_name active given_name family_name display_name version created_at updated_at deleted_at',
  document_renders:
    'tenant_id id type_id document_id kind file_id content_type bytes sha256 pdfa used_field_ids issues rendered_by created_at',
  email_messages:
    'tenant_id id idempotency_key kind audience ref_kind ref_id recipient recipient_hash sender via status status_at provider_id error_code attachments bytes created_at',
  email_senders:
    'tenant_id id local_part domain display_name reply_to is_default created_at created_by',
  email_settings: 'tenant_id reply_to alert_email last_daily_on version updated_at updated_by',
  email_suppressions: 'tenant_id address_hash reason message_id created_at',
  exchange_rates: 'tenant_id rate_type base quote day rate note created_by created_at updated_at',
  experiment_events: 'tenant_id id test_id event detail origin staff_id at',
  experiment_totals:
    'tenant_id test_id goal stage version source n sum squares hits seq updated_at',
  experiment_units: 'tenant_id test_id unit version stage share counted seen_at goals_done due_at',
  experiments:
    'tenant_id id key kind subject name delivery watched_by state versions stages goals forecast min_days max_days limits_rev waived waived_by waived_rev winner outcome outcome_code origin staff_id started_at intake_until watch_from watched_until ended_at rev created_at updated_at',
  file_objects:
    'tenant_id id kind name content_type size sha256 status scan_detail scanned_at uploaded_by type_id record_id field_id attached_at detached_at created_at deleted_at',
  files: 'tenant_id id kind content_type size created_at',
  formula_links: 'tenant_id field_id source_record_id target_record_id',
  import_chunks: 'tenant_id import_id seq first_row lines',
  import_schedules:
    'tenant_id id name connection_id connection_pin operation input rows mapping type_id match_field_id schedule owner_user_id status next_at outbox_id last_fired_at last_import_id last_code manual_from manual_count version created_at updated_at',
  imports:
    'tenant_id id type_id mode status header rows next_row created updated failed errors created_by created_at finished_at schedule_id match_field_id started_by_staff',
  inbox_ai_turns:
    'tenant_id id conversation_id seq task outcome tokens model prompt_version guard_codes message_id created_at',
  inbox_channels:
    'tenant_id id kind name status external_id connection_id settings secret_names cursor last_ok_at last_error_code version created_at updated_at created_by updated_by verify_sent_at verify_expires_at ai_mode',
  inbox_identities:
    'tenant_id id channel_id external_id display_name phone email opted_out_at blocked first_seen_at last_seen_at lead_id lead_type_id lead_command_id channel_kind',
  inbox_identity_keys: 'tenant_id kind value identity_id lead_id',
  inbox_lead_state:
    'tenant_id lead_id type_id unread_count last_inbound_at last_message_at last_read_at last_read_by updated_at',
  inbox_message_parts: 'tenant_id message_id part external_id state sent_at error_code',
  inbox_messages:
    'tenant_id message_id type_id conversation_id channel_id direction state external_id command_id conversation_command_id payload attempts error_code received_at queued_at sent_at delivered_at read_at failed_at created_at updated_at sender_proven automated seq',
  inbox_settings: 'tenant_id bindings version updated_at updated_by ai',
  inbox_threads:
    'tenant_id conversation_id type_id channel_id identity_id external_thread_id state message_seq last_inbound_at last_outbound_at last_message_at created_at updated_at last_human_reply_at ai_paused_until ai_paused_by ai_paused_reason reply_lease_until handled_through_seq',
  inbox_wa_templates:
    'tenant_id channel_id name language status category components external_id rejection_reason synced_at',
  inbox_widget_sessions:
    'tenant_id id channel_id visitor_id identity_id conversation_id origin ip_hash profile expires_at revoked_at last_seen_at last_message_at pending_files created_at',
  intake_links:
    'tenant_id project_id source_object source_key type_id record_id record_version content_hash source_owner source_changed_at run_id',
  intake_projects:
    'tenant_id id name owner_user_id source_kind connection_id source_config state options plan plan_open plan_to_ask version preview_run_id created_at touched_at plan_checks plan_settled',
  intake_runs:
    'tenant_id id project_id kind state phase cursor progress cancel_requested plan plan_version sets_off leave_out counts error_code batch_import_id undoes_run_id undone_by_run_id created_at started_at progress_at finished_at asked_at',
  intake_sources:
    'tenant_id id project_id file_id name size state error_code notices asked_scan_at created_at',
  intake_writes:
    'tenant_id command_id run_id seq import_id line object_no row_no pass type_id record_id source_object source_key state action written_version undo_command_id kept_reason',
  integration_connections:
    'tenant_id id key name connector host settings secret_names status version created_at updated_at created_by updated_by last_test_at last_test_ok last_test_code',
  integration_oauth:
    'tenant_id connection_id flow expires_at scopes connected_at connected_by refreshed_at refresh_failed_at refresh_failed_code refresh_lease_id refresh_lease_until refresh_retry_at refresh_tries refresh_refused_since refresh_refused_code refresh_away_since version updated_at',
  jobs_done: 'tenant_id outbox_id job done_at',
  knowledge_crawl_pages:
    'tenant_id source_id url_hash url state depth fetched_at content_hash error_code',
  knowledge_images:
    'tenant_id id source page_url object_key sha256 width height role alt hidden version created_at updated_at created_by updated_by',
  knowledge_items:
    'tenant_id id source_id origin category title content quote page_url key pinned archived_at edited_by position search version created_at updated_at created_by updated_by audience taken_at',
  knowledge_playbook_overrides:
    'tenant_id section content base_version version created_at updated_at updated_by',
  knowledge_profile: 'tenant_id fields version updated_at updated_by',
  knowledge_sources:
    'tenant_id id kind url host status crawl_started_at last_crawl_at last_error_code pages_found version created_at updated_at created_by updated_by',
  legal_entities:
    'tenant_id id code name legal_name country registration_number vat_number address base_currency rate_type fiscal_year_start_month time_zone is_default archived_at currency_locked_at version created_at updated_at',
  module_settings: 'tenant_id module key value cleared_at version updated_by updated_at',
  network_policy: 'tenant_id cidrs version updated_at updated_by',
  notification_defaults: 'tenant_id kind inbox email push locked updated_at updated_by',
  notification_prefs: 'tenant_id user_id kind inbox email push updated_at',
  notification_users: 'tenant_id user_id digest_hour time_zone locale last_digest_on',
  notifications:
    'tenant_id id user_id kind created_at actor_user_id type_id record_id subject text dedupe_key read_at archived_at inbox email_state push_state email_at',
  offline_devices:
    'tenant_id id user_id label created_at last_check_at revoked_at revoked_by revoked_reason',
  offline_settings:
    'tenant_id allowed max_days role_ids consent_at consent_by updated_at updated_by',
  offline_working_sets: 'tenant_id type_id filter max_rows updated_at updated_by',
  org_unit_closure: 'tenant_id ancestor_id descendant_id depth',
  org_units: 'tenant_id id parent_id kind code name archived_at version created_at updated_at',
  outbox: 'tenant_id id topic payload created_at available_at attempts processed_at',
  outbox_v2: 'tenant_id id topic payload created_at available_at attempts processed_at',
  payment_events: 'tenant_id event_id payment_id type outcome at created_at',
  payment_refunds:
    'tenant_id id payment_id command_id amount_minor state error_code provider_refund_id created_by created_at updated_at',
  payments:
    'tenant_id id purpose reference_id command_id amount_minor currency lines email automatic_tax success_url cancel_url account_id pay_until session_id intent_id paid_at expired_at waiting_at received_minor received_currency refunded_minor refund_pending refunds_listed refunds_failed refunded_at dispute state alarm_code merged_look_at looked_at look_at created_at updated_at',
  period_locks:
    'tenant_id legal_entity_id area locked_through reason version updated_at updated_by',
  portal_codes: 'tenant_id id portal_user_id created_at expires_at attempts used_at',
  portal_links:
    'tenant_id id record_type_id record_id role_id page_id param_name note expires_at revoked_at created_by created_at',
  portal_sessions: 'tenant_id id portal_user_id host remember user_agent created_at expires_at',
  portal_settings:
    'tenant_id enabled title session_hours remember_days version updated_at updated_by',
  portal_users:
    'tenant_id id email name status record_type_id record_id role_ids invited_by invited_at activated_at last_signin_at version updated_at',
  print_outputs:
    'tenant_id id user_id source format page_id type_id record_id lang time_zone vars perm_version state error file_id size notices created_at started_at finished_at expires_at attached_at',
  push_subscriptions: 'tenant_id id user_id created_at last_ok_at failures user_agent',
  record_counter_scopes: 'tenant_id field_id scope type_id next_value',
  record_counters: 'tenant_id field_id type_id next_value',
  record_counts: 'tenant_id type_id live_count counted_at',
  record_links: 'tenant_id from_type_id from_record_id field_id to_record_id created_at',
  record_type_columns:
    'tenant_id type_id field_id kind text_class state index_state index_attempts updated_at',
  record_type_placements:
    'tenant_id type_id state table_name plan rev progress failed_windows last_error flagged_at planned_at table_created_at copy_started_at ready_at switch_started_at moved_at cleaned_at updated_at',
  record_unique_fields:
    'tenant_id field_id type_id state duplicates sample cursor started_at finished_at',
  record_unique_keys: 'tenant_id field_id value_hash type_id record_id',
  record_versions:
    'tenant_id type_id record_id version action changes base_version cause actor_user_id actor_staff_id command_id at',
  records:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at data',
  records_v2:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at data data_long',
  rt_invoice:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at kind status number legal_entity_id customer_id credits_id issue_date delivery_date due_date currency buyer_reference order_reference note buyer_name buyer_vat_number buyer_registration_number buyer_country buyer_peppol_id buyer_address buyer_email seller_name seller_vat_number seller_registration_number seller_country seller_peppol_id payment_account payment_reference seller_address exchange_rate net_total net_total_currency tax_total tax_total_currency total total_currency net_total_base net_total_base_currency tax_total_base tax_total_base_currency total_base total_base_currency paid_amount paid_amount_currency credited_amount credited_amount_currency open_amount open_amount_currency payment_state render_state delivery_state posted_at posted_by extra',
  rt_invoice_line:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at invoice_id position product_id description quantity unit unit_price unit_price_currency discount_percent tax_code supply net_amount net_amount_currency net_base net_base_currency tax_category tax_rate extra posted_tax_code service_place',
  rt_invoice_tax:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at invoice_id tax_code category rate taxable taxable_currency tax tax_currency taxable_base taxable_base_currency tax_base tax_base_currency exemption_code exemption_text extra',
  rt_sample:
    'tenant_id id type_id owner_id created_at created_by updated_at updated_by version deleted_at c_text c_numeric c_money c_money_currency c_date c_timestamptz c_boolean c_jsonb c_uuid extra',
  schedule_calendars:
    'tenant_id connection_id provider calendar_id time_zone busy_cache busy_from busy_until synced_at error_code version created_at updated_at',
  schedule_calendly:
    'tenant_id connection_id subscription_uri synced_at error_code created_at updated_at',
  schedule_holds:
    'tenant_id booking_id type_id starts_at ends_at state source external_id calendar_event_id command_id created_by created_at updated_at caller_kind caller_key calendar_error_code',
  schedule_offers: 'tenant_id caller_kind caller_key slot_id expires_at created_at',
  schedule_settings: 'tenant_id bindings rules version updated_at updated_by',
  scim_tokens: 'tenant_id id name created_at created_by last_used_at revoked_at',
  script_invocations:
    'tenant_id id script_id version_id script_key number trigger trigger_ref started_by read_only status error_code error_detail token_expires_at started_at finished_at duration_ms cpu_ms api_calls connector_calls hosts input_bytes output_bytes output logs',
  search_index: 'tenant_id type_id record_id tsv',
  shared_screen_opens: 'tenant_id share_id user_id opened_on opened_at',
  shared_screens:
    'tenant_id id owner_id kind title note screen permissions_version lang time_zone state code recipients command_id created_at sent_at expires_at revoked_at',
  signin_policy:
    'tenant_id methods second_factor idle_minutes remember_idle_days absolute_hours version updated_at updated_by sso_required break_glass_user_id',
  sso_connections:
    'tenant_id id protocol name status oidc_issuer oidc_client_id oidc_company_only saml_entity_id saml_sso_url saml_certificates claim_map jit default_role_ids version created_at updated_at',
  sso_domains: 'tenant_id domain token verified_at last_checked_at created_at',
  sso_identities: 'tenant_id connection_id subject user_id email linked_at last_sign_in_at',
  sso_link_codes: 'tenant_id id connection_id subject user_id attempts expires_at',
  sso_replay: 'tenant_id assertion_id expires_at',
  staff_access: 'tenant_id id handoff_id staff_id staff_name user_id started_at expires_at',
  storage_state: 'tenant_id key value updated_at',
  tax_entity_settings:
    'tenant_id legal_entity_id pack_id offered_codes default_sales_code default_purchase_code exemption_options known_codes version updated_at updated_by',
  tax_registrations:
    'tenant_id id legal_entity_id country region scheme vat_number valid_from valid_to version created_at updated_at',
  tax_vat_checks:
    'tenant_id id country number status name address request_identifier requester source checked_at checked_by',
  totals_rollups:
    'tenant_id id type_id date_field grain dims measures def_hash source state reason epoch cursor_txid synced_at backfill_after row_count member_count unneeded_since checked_at check_after check_bucket check_kh created_at updated_at',
  user_group_members: 'tenant_id group_id user_id',
  user_groups: 'tenant_id id key name archived_at version created_at updated_at',
  user_org_units: 'tenant_id user_id org_unit_id is_primary include_below',
  user_roles: 'tenant_id user_id role_id',
  webhook_deliveries:
    'tenant_id id endpoint_id event_id topic type_id record_id status attempts next_at outbox_id last_status last_code last_ms payload_bytes created_at finished_at delivered_at',
  webhook_endpoints:
    'tenant_id id name url host events type_ids role_id previous_until status paused_reason consecutive_failures version url_since created_at updated_at created_by updated_by',
  workflow_approval_assignees: 'tenant_id approval_id user_id added_by decision comment decided_at',
  workflow_approvals:
    'tenant_id id run_id step_run_id workflow_id type_id record_id title mode state due_at escalated_at escalate_outbox_id created_at decided_at',
  workflow_definitions: 'tenant_id workflow_id hash body created_at',
  workflow_hook_receipts: 'tenant_id hook_id digest received_at run_id',
  workflow_hooks: 'tenant_id id workflow_id created_at created_by rotated_at disabled_at',
  workflow_runs:
    'tenant_id id workflow_id def_hash config_version trigger_kind trigger_key type_id record_id record_version event started_by principal_kind principal_user_id principal_role_id depth status error_code error_step_id vars input steps_done started_at updated_at finished_at started_by_staff',
  workflow_schedules: 'tenant_id workflow_id rev spec next_at outbox_id last_fired_at',
  workflow_step_runs:
    'tenant_id id run_id step_id seq status command_id outbox_id wake_at email_state output error_code error_detail started_at finished_at usage_reserved usage_reserved_on',
  workflow_usage: 'tenant_id day runs steps calls emails skipped_limit skipped_chain',
};

/** The columns that no archive holds, with the reason. */
export const COLUMNS_LEFT_OUT: readonly { table: string; column: string; reason: string }[] = [
  {
    table: 'ads_accounts',
    column: 'cap_reading',
    reason: 'what our app noted of a counter at the platform, made for our app',
  },
  { table: 'ads_changes', column: 'error_message', reason: "the platform's words, for staff only" },
  {
    table: 'ads_changes',
    column: 'noted',
    reason: 'what the sending noted about the platform for staff',
  },
  {
    table: 'ads_changes',
    column: 'steps',
    reason: "a platform's raw answers, addresses that work by themselves among them",
  },
  { table: 'ads_charges', column: 'payment_url', reason: 'who knows it can open the payment page' },
  { table: 'ads_funds', column: 'note', reason: 'no secret: words of our staff for our own books' },
  {
    table: 'ads_platform_fee_days',
    column: 'fee_minor',
    reason: "what a platform's fee cost us; what the customer paid is customer_minor",
  },
  {
    table: 'ads_platform_fee_days',
    column: 'rate_ppm',
    reason: "the rate of a platform's fee to us",
  },
  { table: 'ads_reads', column: 'cursor', reason: 'page marks of a platform, made for our app' },
  {
    table: 'ads_reads',
    column: 'report_id',
    reason: 'a report under way at a platform, made for our app',
  },
  {
    table: 'ads_settings',
    column: 'port_owed',
    reason: 'what our app still has to tell its own payment part',
  },
  { table: 'api_keys', column: 'secret_hash', reason: 'hash of the secret of an API key' },
  { table: 'files', column: 'bytes', reason: 'no secret: the bytes are the entries files/<id>' },
  { table: 'inbox_channels', column: 'secret_box', reason: 'sealed secrets of a channel' },
  { table: 'inbox_channels', column: 'verify_hash', reason: 'hash of the proof sent to a mailbox' },
  {
    table: 'integration_connections',
    column: 'secret_box',
    reason: 'sealed secrets, OAuth tokens',
  },
  { table: 'payments', column: 'pay_token_hash', reason: 'hash of the token of a pay address' },
  { table: 'payments', column: 'session_url', reason: 'who knows it can open the payment page' },
  { table: 'portal_codes', column: 'code_hash', reason: 'hash of a one-time sign-in code' },
  { table: 'portal_links', column: 'token_hash', reason: 'hash of the token of a public link' },
  { table: 'portal_sessions', column: 'token_hash', reason: 'hash of the token of a session' },
  {
    table: 'push_subscriptions',
    column: 'endpoint',
    reason: 'who knows it can address the device',
  },
  { table: 'push_subscriptions', column: 'endpoint_hash', reason: 'hash of that address' },
  { table: 'schedule_calendly', column: 'route_key', reason: 'secret part of the webhook address' },
  { table: 'schedule_calendly', column: 'signing_box', reason: 'sealed signing key' },
  { table: 'scim_tokens', column: 'token_hash', reason: 'hash of a directory token' },
  { table: 'script_invocations', column: 'token_hash', reason: 'hash of the token of a run' },
  { table: 'sso_connections', column: 'oidc_client_secret', reason: 'sealed client secret' },
  { table: 'sso_link_codes', column: 'code_hash', reason: 'hash of a one-time code' },
  { table: 'webhook_endpoints', column: 'secret_box', reason: 'sealed signing secrets' },
  { table: 'workflow_hooks', column: 'secret_box', reason: 'sealed secret of an incoming hook' },
];

/** The members of `counts` (a jsonb object) whose name does not start with `prefix`. */
const countsWithout = (counts: string, prefix: string) =>
  `(select coalesce(jsonb_object_agg(c.key, c.value), '{}'::jsonb)
      from jsonb_each(${counts}) c where not starts_with(c.key, '${prefix}'))`;
/** `value` with its member `name`, when that is an object, cut by `cut`. */
const withMember = (value: string, name: string, cut: (member: string) => string) =>
  `case when jsonb_typeof(${value}->'${name}') = 'object'
     then jsonb_build_object('${name}', ${cut(`(${value}->'${name}')`)}) else '{}'::jsonb end`;
/** An object `outbox` of a restore's row without `reopened` and without the topics `personal.*`. */
const outboxCut = (outbox: string) =>
  `(${outbox} - 'reopened'::text)
     || ${withMember(outbox, 'byTopic', (topics) => countsWithout(topics, 'personal.'))}
     || case when jsonb_typeof(${outbox}->'byTopic') = 'object'
          and jsonb_typeof(${outbox}->'setAside') = 'number'
        then jsonb_build_object('setAside', (${outbox}->>'setAside')::numeric - (
          select coalesce(sum((c.value #>> '{}')::numeric), 0)
            from jsonb_each((${outbox}->'byTopic')) c
           where starts_with(c.key, 'personal.') and jsonb_typeof(c.value) = 'number'))
        else '{}'::jsonb end`;
/**
 * What a restore's row counts, without the members' own things (design part 47, section 9; TUP5S09):
 * the same cut as the workspace's log makes when it is read (`withoutPersonalCounts` of the server's
 * `procedures/audit.ts`): no table `personal_*` in `tables` and `versions`, no topic `personal.*`
 * in `outbox.byTopic`, their number off `outbox.setAside`, and no `outbox.reopened`. `value` is the
 * jsonb as it would be written, `restore` the condition that the row is a restore's.
 */
export const restoreCut = (value: string, restore: string): string =>
  `case when ${restore} and jsonb_typeof(${value}) = 'object' then (
     select d.v
       || ${withMember('d.v', 'tables', (counts) => countsWithout(counts, 'personal_'))}
       || ${withMember('d.v', 'versions', (counts) => countsWithout(counts, 'personal_'))}
       || ${withMember('d.v', 'outbox', outboxCut)}
     from (select ${value} as v) d)
   else ${value} end`;
/** A restore's row of the log (`RUN_OBJECT` of `restore/swap.ts`) and its event (`APPLIED_ACTION`). */
const RESTORE_ROW = `t."object_kind" = 'tenant_restore_run'`;
const RESTORE_EVENT = `t."topic" = 'tenant.restore.applied'`;
const EVENT_VALUES = [{ column: 'payload', sql: restoreCut('t."payload"', RESTORE_EVENT) }];

const staffWord = (column: string) => `case when t."${column}" is not null then 'staff' end`;
/** The id of the staff member who wrote a row, wherever else the row holds it. */
const AUDIT_VALUES = [
  { column: 'actor_staff_id', sql: staffWord('actor_staff_id') },
  {
    column: 'object_id',
    sql: `case when t."object_id" = t."actor_staff_id"::text then 'staff' else t."object_id" end`,
  },
  {
    column: 'detail',
    sql: restoreCut(
      `(case when t."actor_staff_id" is null then t."detail"
        else replace(t."detail"::text, t."actor_staff_id"::text, 'staff')::jsonb end)`,
      RESTORE_ROW,
    ),
  },
];

/** The key of a caller who is a visitor is the hash of the visitor's token. */
const CALLER_KEY = {
  column: 'caller_key',
  sql: `case when t."caller_kind" <> 'website_visitor' then t."caller_key" end`,
};

/**
 * The columns written as something else than they are, as SQL over the row `t`: `staff` for the id
 * of a staff member (null stays null), nothing for the hash of a token.
 */
export const REPLACED_VALUES: readonly { table: string; column: string; sql: string }[] = [
  {
    // Above an account that we opened stands our own manager account (`accounts/managed.ts`).
    table: 'ads_accounts',
    column: 'parent_external_id',
    sql: `case when t."origin" <> 'managed' then t."parent_external_id" end`,
  },
  // Only staff approve and decide (Q41.1159).
  { table: 'ads_changes', column: 'approved_by', sql: staffWord('approved_by') },
  { table: 'ads_changes', column: 'decided_by_staff', sql: staffWord('decided_by_staff') },
  {
    table: 'ads_plan_versions',
    column: 'by',
    sql: `case when t."source" = 'staff' and t."by" is not null then 'staff' else t."by"::text end`,
  },
  {
    // What staff wrote about their own stop is for staff.
    table: 'ads_settings',
    column: 'stop_reason',
    sql: `case when not t."stopped_by_staff" then t."stop_reason" end`,
  },
  {
    table: 'ads_settings',
    column: 'stopped_by',
    sql: `case when t."stopped_by_staff" and t."stopped_by" is not null then 'staff'
      else t."stopped_by"::text end`,
  },
  ...AUDIT_VALUES.map((v) => ({ table: 'audit_log', ...v })),
  ...AUDIT_VALUES.map((v) => ({ table: 'audit_log_v2', ...v })),
  { table: 'command_log', column: 'actor_staff_id', sql: staffWord('actor_staff_id') },
  { table: 'experiment_events', column: 'staff_id', sql: staffWord('staff_id') },
  { table: 'experiments', column: 'staff_id', sql: staffWord('staff_id') },
  { table: 'experiments', column: 'waived_by', sql: staffWord('waived_by') },
  { table: 'imports', column: 'started_by_staff', sql: staffWord('started_by_staff') },
  {
    // `staff.read_tests:<staff id>:<day>` (`commitStaffRead`).
    table: 'notifications',
    column: 'dedupe_key',
    sql: `case when t."kind" = 'staff.read_tests'
      then regexp_replace(t."dedupe_key", ':[0-9a-f-]{36}:', ':staff:') else t."dedupe_key" end`,
  },
  ...EVENT_VALUES.map((v) => ({ table: 'outbox', ...v })),
  ...EVENT_VALUES.map((v) => ({ table: 'outbox_v2', ...v })),
  { table: 'record_versions', column: 'actor_staff_id', sql: staffWord('actor_staff_id') },
  { table: 'schedule_holds', ...CALLER_KEY },
  { table: 'schedule_offers', ...CALLER_KEY },
  { table: 'staff_access', column: 'staff_id', sql: staffWord('staff_id') },
  { table: 'workflow_runs', column: 'started_by_staff', sql: staffWord('started_by_staff') },
];

/** The table of a record type that moved to its own (`packages/db/src/generated/`). */
const GENERATED_TABLE = /^rt_m_[0-9a-f]{40}$/;
/** Its column of one field; the others are those of `records_v2`, and `extra` for the json ones. */
const FIELD_COLUMN = /^f_[0-9a-f]{32}(_currency)?$/;

const NAMED: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(TENANT_COLUMNS).map(([table, names]) => [table, new Set(names.split(' '))]),
);

/** Whether an archive may hold the table `tenant.<table>`. */
export const isNamedTable = (table: string): boolean =>
  NAMED.has(table) || GENERATED_TABLE.test(table);

/** Whether an archive may hold the column of `tenant.<table>`. */
export function isNamedColumn(table: string, column: string): boolean {
  const named = NAMED.get(table);
  if (named) return named.has(column);
  if (!GENERATED_TABLE.test(table)) return false;
  return (
    column === 'extra' || FIELD_COLUMN.test(column) || NAMED.get('records_v2')?.has(column) === true
  );
}

const REPLACED: ReadonlyMap<string, string> = new Map(
  REPLACED_VALUES.map(({ table, column, sql }) => [`${table}.${column}`, sql]),
);

/** What is selected for a named column: the column of the row `t`, or what stands for it. */
export const columnSql = (table: string, column: string): string =>
  REPLACED.get(`${table}.${column}`) ?? `t."${column.replaceAll('"', '""')}"`;
