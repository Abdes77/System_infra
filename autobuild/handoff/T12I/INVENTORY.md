# T12I inventory: where the data of one person stays (main = 5a021f0f7)

Read-only research, nothing was run. Paths are shortened: `X` without a package means `packages/server/src/X`; `records/src`, `db/src`, `permissions/src`, `server-admin/src` are packages.
"subject" = a record (type_id, record_id). "member" = user_id. "app" = role erp_client. "guess" marks what was not read in code.
Classes are PROPOSALS. "keep: id only" means: the row stays, the id in it names nobody once the account/record is emptied.

## 1. All tenant tables

181 keys of TENANT_TABLES on main (checked by script: none missing, none extra), then 7 tables that exist only on branches.

| table | restore | member user id columns | subject data or link | removed today by | proposed class |
|---|---|---|---|---|---|
| records | restore | owner_id created_by updated_by; user fields inside data | data (all fields); row = the record | none (store.remove is soft, write.ts:766; store.update clears live rows only) | empty columns (subject); keep: id only (member) |
| rt_sample | restore | owner_id created_by updated_by | c_text c_jsonb c_uuid extra | none (as records) | empty columns (sample type, not a product table: guess) |
| record_versions | restore | actor_user_id; user values in changes | type_id record_id changes(old+new values) cause | none | empty columns (redact changes; needs a role with more rights than the app) |
| record_links | restore | - | from_record_id to_record_id | store: field cleared / record removed (after-write.ts) | derived, follows the record |
| record_unique_fields | restore | - | sample (record ids) | none (rebuilt by its job) | keep: id only |
| record_unique_keys | restore | - | value_hash record_id | store: value cleared / record removed | derived, follows the record |
| record_index | restore | v_id (user field) | record_id v_text v_num v_date | store | derived, follows the record |
| record_index_fields | restore | - | - | none | none |
| search_index | restore | - | record_id tsv | store | derived, follows the record |
| config_versions | restore | created_by | doc free text, note (only if someone typed it in) | none | keep: id only |
| config_state | restore | draft_updated_by | draft (only if someone typed it in) | none | keep: id only |
| config_draft_entries | restore | - | entry (only if someone typed it in) | none | keep: id only |
| config_object_revs | restore | - | entry (only if someone typed it in) | none | keep: id only |
| files | restore | - | bytes (logo, app icon) | none | none |
| file_objects | restore | uploaded_by | name type_id record_id field_id scan_detail (bytes in the object store) | files.sweep removes BYTES 30 d after detach (jobs/file-jobs.ts:354); name stays | empty columns (name) + remove the bytes at once; keep: id only (member) |
| notifications | restore | user_id actor_user_id | type_id record_id text subject dedupe_key | jobs/notifications-cleanup.ts:72 (former members daily; all after 180 d) | delete rows of the member; empty columns (text, subject) |
| notification_defaults | restore | updated_by | - | none | keep: id only |
| notification_prefs | restore | user_id | - | jobs/notifications-cleanup.ts | delete rows of the member |
| notification_users | restore | user_id (time_zone locale) | - | jobs/notifications-cleanup.ts | delete rows of the member |
| org_units | restore | - | - | none | none |
| org_unit_closure | restore | - | - | none | none |
| user_org_units | restore | user_id | - | permissions/src/server/org.ts:857 removeOrgMember | delete rows of the member |
| user_groups | restore | - | - | none | none |
| user_group_members | restore | user_id | - | permissions/src/server/org.ts:857 removeOrgMember | delete rows of the member |
| user_roles | restore | user_id | - | permissions/src/server/index.ts:181 (assignRoles []); auth/left-roles.ts | delete rows of the member |
| records_v2 | restore | owner_id created_by updated_by; user fields inside data, data_long | data data_long; row = the record | none (as records) | empty columns / keep: id only |
| record_index_v2 | restore | v_id (user field) | record_id v_text v_num v_date | store | derived, follows the record |
| record_counts | restore | - | - | none | none |
| comments | restore | author_id mentions[] | type_id record_id body | comments/store.ts:654 deleteComment (body emptied :749-768) (one, by author/admin; empties body, mentions) | empty columns (body on the subject's record; what of a member's own comments: decide) |
| activity | restore | actor_user_id | type_id record_id data(ids, counts) | none | keep: id only |
| print_outputs | restore | user_id | type_id record_id vars error notices (file = a copy of the data) | jobs/print-outputs-cleanup.ts removes the file at expires_at (7 d); row, vars stay; app may not delete rows (1000) | empty columns (vars) + file; keep: id only |
| inbox_settings | restore | updated_by; people inside leads/ai (assignment; guess) | - | none | keep: id only |
| inbox_threads | restore | ai_paused_by | conversation_id identity_id external_thread_id | none | empty columns (external_thread_id) |
| inbox_lead_state | restore | last_read_by | lead_id | ingest.ts:1219 (one case) | keep: id only |
| inbox_lead_assessments | restore | - | lead_id pending_values written_values assessment_hash unconfirmed | leads/merge.ts:1019 (merged lead only) | delete rows of the subject |
| inbox_merge_suggestions | restore | decided_by | lead_id other_lead_id keep_lead_id merge_cursor | none | keep: id only |
| module_settings | restore | updated_by; a user id or e-mail inside value is possible | - | none | keep: id only |
| knowledge_sources | restore | created_by updated_by | - | none | keep: id only |
| knowledge_items | restore | created_by updated_by edited_by | title content quote search (only if the text names a person) | none | keep: id only |
| knowledge_profile | restore | updated_by | fields (names of staff possible) | none | keep: id only |
| knowledge_images | restore | created_by updated_by | alt | none | keep: id only |
| knowledge_crawl_pages | restore | - | - | none | none |
| knowledge_playbook_overrides | restore | updated_by | - | none | keep: id only |
| workflow_definitions | restore | user ids inside body | - | none | keep: id only |
| workflow_runs | restore | started_by principal_user_id | type_id record_id vars input | jobs/workflows-cleanup.ts (400 d) | empty columns (vars, input); keep: id only |
| workflow_step_runs | restore | - | output error_detail | jobs/workflows-cleanup.ts (90 d) | empty columns |
| workflow_approvals | restore | - | type_id record_id title | jobs/workflows-cleanup.ts (90 d) | empty columns (title) |
| workflow_approval_assignees | restore | user_id added_by comment | comment | auth/left-roles.ts:92 (open tasks); workflows-cleanup.ts:147 (90 d) | empty columns (comment); keep: id only |
| workflow_schedules | restore | - | - | none | none |
| import_schedules | restore | owner_user_id | input rows (query settings) | explicit delete only | keep: id only (runs as the owner: pause or hand over) |
| computed_fields | restore | - | error | none | none |
| formula_links | restore | - | source_record_id target_record_id | store | derived, follows the record |
| schedule_settings | restore | updated_by; people inside rules/bindings (guess) | - | none | keep: id only |
| schedule_holds | restore | created_by | booking_id caller_key visitor_keys[] external_id calendar_event_id | schedule/sweep.ts:219,:226 (held / past cancelled only) | empty columns (caller_key, visitor_keys) |
| legal_entities | restore | - | name legal_name address (a sole trader's own) | none | none |
| currencies | restore | - | - | none | none |
| exchange_rates | restore | created_by | note | none | keep: id only |
| country_pack_entities | restore | applied_by | - | none | keep: id only |
| tax_entity_settings | restore | updated_by | - | none | keep: id only |
| tax_registrations | restore | - | vat_number (own) | none | none |
| personal_users | restore | user_id | - | personal/forget.ts:111 forgetPersonal, :130 forgetPersonalIn | delete rows of the member |
| personal_layouts | restore | user_id layout previous | - | personal/forget.ts:111 forgetPersonal, :130 forgetPersonalIn | delete rows of the member |
| invoicing_settings | restore | updated_by | accounts footer (own) | none | keep: id only |
| personal_pages | restore | user_id title screen | screen may hold a typed name | personal/forget.ts:111 forgetPersonal, :130 forgetPersonalIn | delete rows of the member |
| audit_log | keep | actor_user_id object_id detail | object_id detail (changes old+new; invitation e-mails; file names) | none (app: no update/delete) | empty columns (redact detail; needs erp_ops); keep: id only |
| outbox | keep | payload (user ids) | payload (ids; e-mail in invitation.cancel) | db/src/logs.ts:350 (14 d) | derived, expires (14 d) |
| audit_log_v2 | keep | actor_user_id object_id detail | object_id detail | archive after 13 months (server-admin/src/lifecycle/archive.ts) | empty columns (redact detail; needs erp_ops); keep: id only |
| outbox_v2 | keep | payload (user ids) | payload (ids; e-mail in invitation.cancel; file names in inbox.media.fetch) | partition dropped after about 14 d (db/src/logs.ts) | derived, expires (14 d) |
| jobs_done | keep | - | - | db/src/logs.ts (15 d) | none |
| command_log | keep | actor_user_id object_id | object_id result (ids) | db/src/command-log.ts:164 (14 d) | keep: id only |
| staff_access | keep | user_id staff_name | - | none; app may not update or delete (0110) | keep: id only |
| email_messages | keep | recipient recipient_hash | recipient recipient_hash ref_kind ref_id | email/daily.ts:198 (90 d) | empty columns (recipient, recipient_hash) |
| email_suppressions | keep | address_hash | address_hash | email/log.ts:233 (manual lift) | keep: hash only (stops new mail to the person) |
| email_senders | keep | created_by local_part display_name | - | none | keep: id only; empty columns if the sender is the member |
| email_settings | keep | updated_by reply_to alert_email | - | none | keep: id only; empty columns if the address is the member's |
| integration_connections | keep | created_by updated_by | settings | none | keep: id only |
| integration_oauth | keep | connected_by | - | none | keep: id only (the grant may be the member's own account) |
| api_keys | keep | created_by revoked_by | - | none | keep: id only |
| connector_calls | keep | - | path (may hold an id or e-mail in the URL; guess) | workflows-cleanup.ts (90 d) | derived, expires (90 d) |
| push_subscriptions | keep | user_id endpoint user_agent | - | jobs/notifications-cleanup.ts | delete rows of the member |
| device_settings | keep | updated_by | - | none | keep: id only |
| signin_policy | keep | updated_by break_glass_user_id | - | none | keep: id only (refuse or clear break_glass_user_id) |
| network_policy | keep | updated_by | - | none | keep: id only |
| ai_conversations | keep | user_id title | title | ai/conversations.ts:401 (owner), :453 (expiry, 90 d default) | delete rows of the member; subject: empty columns |
| ai_messages | keep | (through the conversation) parts grounds | parts grounds(record ids) | cascade of ai_conversations | delete rows of the member; subject: empty columns where grounds name the record |
| ai_proposals | keep | user_id decided_by | record_id values result input | assistant/turns/store.ts:1150 | delete rows of the member; subject: empty columns |
| sso_domains | keep | - | - | none | none |
| sso_connections | keep | - | - | none | none |
| sso_identities | keep | user_id subject email | - | sso/connections.ts:439 (only with the whole connection) | delete rows of the member |
| sso_link_codes | keep | user_id subject | - | sso/identity.ts (used / expired) | delete rows of the member |
| sso_replay | keep | - | - | sso (expiry) | none |
| scim_tokens | keep | created_by | - | none | keep: id only |
| directory_users | keep | user_id external_id user_name given_name family_name display_name | - | none (scim/users.ts DELETE: tombstone, names stay) | delete rows of the member or empty columns (else the directory sync makes the person again) |
| directory_groups | keep | - | - | none | none |
| directory_group_members | keep | directory_user_id | - | scim/users.ts:728 | delete rows of the member |
| directory_group_map | keep | - | - | none | none |
| design_settings | keep | updated_by | - | none | keep: id only |
| offline_settings | keep | consent_by updated_by | - | none | keep: id only |
| offline_working_sets | keep | updated_by | filter | none | keep: id only |
| offline_devices | keep | user_id label revoked_by | - | none (revoke only, offline/devices.ts:235; app may not delete, 2100) | empty columns (label) after revoking; keep: id only |
| inbox_channels | keep | created_by updated_by | external_id name (the workspace's own account) | none | keep: id only |
| inbox_identities | keep | - | external_id display_name phone email lead_id lead_type_id first_seen_at last_seen_at | none | empty columns (must stay unable to rebuild the lead; external_id is the key) |
| inbox_identity_keys | keep | - | value identity_id lead_id | leads/merge.ts:1438, leads/job.ts:640 (moves only) | delete rows of the subject |
| inbox_messages | keep | - | payload(null once stored) conversation_id external_id names_bookings[] names_cancelled[] | only never-sent rows (sweep) | empty columns (payload, external_id) |
| inbox_message_parts | keep | - | external_id message_id | none | empty columns (external_id) |
| inbox_widget_sessions | keep | - | profile ip_hash origin visitor_id identity_id conversation_id pending_files[] | none (expires_at only ends its use) | empty columns or delete rows of the subject |
| inbox_wa_templates | keep | - | - | none | none |
| script_invocations | keep | started_by | output logs error_detail trigger_ref | none | empty columns (output, logs) |
| inbox_ai_turns | keep | - | conversation_id message_id | none | keep: id only |
| inbox_identity_confirmations | keep | confirmed_by | identity_id from_lead_id | none | keep: id only |
| portal_settings | keep | updated_by | - | none | keep: id only |
| portal_users | keep | invited_by | email name record_type_id record_id last_signin_at | procedures/portal-users.ts:620 (remove) | delete rows of the subject |
| portal_codes | keep | - | portal_user_id code_hash | cascade of portal_users | delete rows of the subject |
| portal_sessions | keep | - | portal_user_id user_agent host | cascade of portal_users | delete rows of the subject |
| portal_links | keep | created_by | record_id note | none (revoke only; left-roles.ts revokes the leaver's) | delete rows of the subject; keep: id only |
| workflow_hooks | keep | created_by | - | none | keep: id only |
| workflow_hook_receipts | keep | - | digest (hash) | workflows-cleanup.ts (1 d) | none |
| workflow_usage | keep | - | - | none | none |
| change_log | keep | user_id | record_id | feed.expire() 14-15 d (0600) | keep: id only |
| change_feed_epoch | keep | - | - | none | none |
| schedule_calendly | keep | - | - | none | none |
| experiment_applies | keep | by undone_by | reason | none | keep: id only |
| ads_funds | keep | - | note | none; app may not update/delete (4105) | kept by law |
| ads_charges | keep | - | - | none | kept by law |
| ads_funding | keep | agreed_by | - | none | keep: id only |
| ads_refunds | keep | - | - | none | kept by law |
| payments | keep | - | purpose reference_id email lines success_url cancel_url session_url | tenant-payments/prepare.ts:311 forgetPayer (email only; no caller) | empty columns (email; lines if they name a person); rest kept by law |
| payment_events | keep | - | payment_id | none | kept by law |
| payment_refunds | keep | created_by | payment_id | none | kept by law; keep: id only |
| experiments | keep | waived_by | - | none | keep: id only |
| experiment_units | keep | unit (user:<id>; guess) | unit (visitor:<id>) | experiments/steps/purge-units.ts:45 (30 d after the end) | delete rows of the member (by unit name) |
| experiment_events | keep | - | detail | none | none |
| experiment_totals | keep | - | - | none | none |
| assistant_files | keep | user_id | lines notices sha256 (file = bytes) | jobs/assistant-files-sweep.ts:34; assistant/files/store.ts:369 (1 d) | delete rows of the member |
| schedule_calendars | keep | - | busy_cache (times; no names seen) | none (overwritten by sync) | none |
| schedule_offers | keep | - | caller_key | schedule/offers.ts:37 (expiry) | derived, expires |
| webhook_endpoints | keep | created_by updated_by | - | none | keep: id only |
| webhook_deliveries | keep | - | record_id | jobs/webhooks-cleanup.ts:75 (90 d) | keep: id only |
| totals_rollups | keep | - | - | none | none |
| tax_vat_checks | keep | checked_by | number name address | none; app may not update or delete (1502) | kept by law (proof of a VAT check; guess, decide) |
| period_locks | keep | updated_by | reason | none | kept by law; keep: id only |
| voice_recordings | keep | user_id file_id | file = sound that may name the subject | voice/recordings.ts:288 dropRecordingRows (owner; expiry 30 d) | delete rows of the member |
| assistant_settings | keep | user_id | - | none | delete rows of the member |
| shared_screens | keep | owner_id | screen title note recipients | share/store.ts:1169 (expiry), :1183/:880 recipients | delete rows of the member; subject: empty columns (screen, recipients) |
| shared_screen_opens | keep | user_id | - | share/store.ts:1063,:1176 | delete rows of the member |
| automation_units | keep | - | unit (may be a conversation or record id; guess) | automations/retention.ts:36 (180 d) | keep: id only |
| sites | keep | created_by updated_by | - | none | keep: id only |
| site_versions | keep | created_by | doc (only if a page names a person) | sites/jobs.ts:84 (old drafts) | keep: id only |
| site_approvals | keep | user_id | feedback | none | keep: id only |
| site_outcomes | keep | - | type_id record_id lead_type_id lead_record_id visitor_id landing source_id | sites/outcomes.ts eraseOutcomePerson (via sites/erase.ts:21, no caller); forgetOutcomeRecord on record.deleted (not visitor, landing) | empty columns |
| site_images | keep | - | source_url | none | none |
| site_flags | keep | - | - | none | none |
| imports | restore | created_by | header errors (may quote a value) | jobs/records-import-sweep.ts:90 (30 d) | empty columns (errors); keep: id only |
| import_chunks | restore | - | lines (raw rows) | jobs/records-import-sweep.ts:83 (7 d) | delete rows of finished imports |
| intake_projects | restore | owner_user_id | options plan source_config | none (explicit removal) | keep: id only |
| intake_runs | restore | - | progress error_code | none (with the project) | none |
| intake_sources | restore | - | name (file = raw customer list) | intake-sweep.ts:402,:602 | remove the file (whole customer list); guess: by age |
| intake_links | restore | source_owner (the old system's owner) | source_key record_id content_hash | none | empty columns (source_key may be an e-mail; else a second import makes the person again) |
| intake_writes | restore | - | source_key record_id | intake-sweep.ts (30 d after the run) | keep: id only |
| intake_setup | restore | - | wishes items made (settings) | none | none |
| record_counters | counter | - | - | none | none |
| record_counter_scopes | counter | - | scope (a field value or record id may be the scope) | none | keep: id only (check perFieldId on a personal field) |
| storage_state | guard | - | - | none | none |
| record_type_placements | guard | - | last_error | none | none |
| record_type_columns | guard | - | - | none | none |
| rt_invoice | guard | owner_id created_by updated_by posted_by | customer_id buyer_name buyer_vat_number buyer_registration_number buyer_address buyer_email buyer_reference buyer_peppol_id note order_reference extra | none (draft: store.update; posted: refused, trigger 1512) | kept by law when posted; empty columns when draft |
| rt_invoice_line | guard | owner_id created_by updated_by | description extra | none (as rt_invoice) | kept by law when posted; empty columns when draft |
| rt_invoice_tax | guard | owner_id created_by updated_by | extra | none | kept by law |
| document_renders | guard | rendered_by | document_id (file = the invoice) | none; app may not update or delete (1513) | kept by law |
| invoicing_payments | guard | created_by voided_by | reference note void_reason | none (void only; trigger 1520) | kept by law |
| restore_stage | transient | rows (copies of whole rows) | rows (copies of whole rows) | end of the restore run | derived; refuse or wait while a restore runs |
| records_copy_dirty | transient | - | id | none (working rows) | keep: id only |
| intake_objects | transient | - | profiles columns (sample values; guess) | intake/store.ts:771 (30 d untouched) | derived: mark stale (markStagingStale store.ts:709) or delete |
| intake_rows | transient | - | cells places record_id issues | intake/store.ts:771 (30 d untouched) | delete rows of the subject |
| intake_keys | transient | - | key_hash | intake/store.ts:771 | delete rows of the subject |
| intake_source_info | transient | - | items | intake/store.ts:771 | derived: mark stale or delete |
| record_type_move_dirty | transient | - | id | none (working rows) | keep: id only |
| totals_rollup_rows | transient | k1..k4 when grouped by a user field | k1..k4 (group values, may be a personal text) v | totals.sync after the change log | derived, follows the record |
| totals_rollup_members | transient | k1..k4 | record_id k1..k4 v | totals.sync after the change log | derived, follows the record |
| assistant_turns | transient | user_id text parts | text typed place calls parts grounds | assistant/turns/store.ts:1139 (1 d) | delete rows of the member; subject: expires (1 d) |
| site_previews | transient | created_by | - | sites/jobs.ts:93 | keep: id only |

Only on branches:

| table | branch | restore | member | subject | removed by (on the branch) | proposed class |
|---|---|---|---|---|---|---|
| site_entries | tws8-f | keep | - | answers person_keys[] visitor_id landing reference type_id record_id | sites/entries/erase.ts eraseEntryPerson; clean-job.ts (lead gone) | empty columns |
| site_visitors | tws3 | keep | - | id token_hash landing referrer_host country | consent/back.ts takeBack (all: true) | delete rows of the visitor |
| site_consents | tws3 | keep | - | visitor_id language country | none for 25 months (guard trigger 4521) | keep: id only (the proof) |
| site_visits | tws3 | keep | - | visitor_id landing landing_page utm referrer_host | consent/back.ts takeBack | delete rows of the visitor |
| site_days | tws3 | keep | - | (counters) | none | none |
| site_steps | tws3 | keep | - | visitor_id visit_id source_id subject_id amount_minor | none (the migration says visitor and visit are emptied when consent is taken back; no code on the branch names the table yet) | empty columns |
| site_beacons | tws3 | transient | - | visitor_id source events | consent/back.ts takeBack | delete rows of the visitor |

t12h-e adds no tenant table (its TENANT_TABLES diff only shows that it is older than main). It adds role `erp_ops`, schema `staff_reach`, and takes update/delete from the staff role on invoice, payment, ads and render tables (4534, 4535, 4580-4585). `staff_reach.staff_role()` says which role a migration grants to.

Tables where the app role may not update or delete (so T12I needs a definer function or erp_ops): record_versions (insert+select, 0300:77), audit_log (insert, 0002:18), audit_log_v2 (insert, 1121:129), activity (insert+select, 0721:99), change_log, staff_access, document_renders, tax_vat_checks, payment_events, experiment_events, ads_funds (revoke update, delete). No delete only: file_objects, print_outputs, offline_devices, payments, payment_refunds, invoicing_payments, rt_invoice*, experiments, legal_entities, period_locks.

Copies of the subject in OTHER records (CRM template, `templates/crm/objects/*.json`), all ordinary record data that a clear of the subject's own record does not touch:
- inbox_conversation: customer_name, customer_email, customer_phone, subject, last_message_preview
- inbox_message: author, body, preview, email_subject, template_params, attachments
- schedule_booking: title, customer_name, customer_email, customer_phone, location, notes
- lead: also last_message_preview, address, reasons, missing; a merged twin keeps everything (`merged_into`)
- interaction: subject, body. note: body. task: title. deal: name, description. quote: notes
- invoice: buyer_* (see section 4)

## 2. Outside the tenant tables

| place | personal data | kept |
|---|---|---|
| auth.user | name email image stripe_customer_id (global account, may be in other workspaces) | no code deletes the global account |
| auth.session | ip_address user_agent user_id tenant_id | until sign-out / expiry |
| auth.account, two_factor, passkey | user_id, tokens, passkey name | with the user |
| auth.verification | identifier (= e-mail) | expiry |
| auth.member | user_id | members.remove |
| auth.invitation | email inviter_id | cancelled: row state only |
| platform.signups | email user_id company_name tenant_id | no remover seen |
| platform.tenant_billing | billing_user_id | - |
| platform.handoffs | user_id staff_name tenant_id | no retention checked |
| platform.trial_offers / trial_uses | email / email_hash ip_hash | no remover seen |
| platform.api_key_hours | addresses[] (IP) | 100 days (0901:98-112); jobs/api-keys-audit.ts also writes the IPs to the audit log |
| platform.email_sends | tenant_id message_id (no address) | 30 d (0910:176) |
| platform.script_versions | author_id author_name member_id approved_name (stored copies of names) | none |
| platform.experiment_units, revenue_entries | unit user_id | - |
| platform.staff_audit, tenant_operations, tenant_restore_runs | detail / reason / report | none seen |
| platform.intake_profile_offers | offered_by | - |
| platform.inbox_routes | external_id (the workspace's own channel account) | - |
| platform.staff_tenant_tasks (t12h-e, 1207) | input, result of a staff task | input cleared at its end, result after 10 min |
| pgboss.job.data | pointer only: v, job, tenantId, ref, n (jobs/src/schedules.ts:275) | pg-boss retention |
| jobs.failures | message (cleaned, max 500 characters) | 90 d (jobs/src/lane.ts:75) |
| outbox / outbox_v2 | mostly ids. E-mail address in `invitation.cancel` (auth/changes.ts:74, scim/provision.ts:98, procedures/members.ts:483); attachment file names in `inbox.media.fetch` (inbox/media.ts:125); reply_to/display_name in e-mail settings events | 14 d (db/src/logs.ts:350-389) |
| command_log | ids only | 14 d (db/src/command-log.ts:164) |
| change feed | change_log: record_id, user_id, no values; feed.ticks: no ids of persons | 14-15 d / 2-3 h (feed.expire, 0600) |
| object store | `t/<tenant>/<file id>` (adapters/object-store.ts:171); kinds attachment, print_output, report_export, voice_recording, site_image, document, intake_file, intake_source. The key holds no name | detached: 30 d, then `files.sweep`; the `file_objects.name` stays for good |
| exports | `exports/<tenant>/` whole workspace | 7 d (server-admin/src/lifecycle/export.ts:112) |
| retained archives | `retained/<tenant>/audit/<YYYY-MM>-archive.jsonl.gz` = audit rows with old/new values, after 13 months (server-admin/src/lifecycle/archive.ts); rows in platform.retained_archives | years (tenant_retention); nothing rewrites one |
| search index | only Postgres `search_index` and `knowledge_items.search`; no outside search engine found | follows the record |
| memory of the processes | people list 30 s (notifications/people.ts:25, clearPeopleCache :38 this process only); totals max 60 s; sign-in policy 30 s; on tws3 visitors by site (consent/visitors.ts:47 forgetVisitor) | seconds |
| mail log | tenant.email_messages (recipient in plain) | 90 d (email/daily.ts:198) |
| error reports | Sentry envelope: error type, message, stack, requestId (middleware/report.ts); text goes through adapters/scrub.ts patterns (e-mail, phone, tokens), names are NOT recognised | outside |
| devices | offline copies on the member's device | until the device next checks in |
| database backups | everything | age out (about 4 months according to the spec; not read in code) |
| outside services | webhook receivers, calendar events (Google, Calendly), Stripe customer, mail provider, messaging providers | outside our reach |

## 3. Existing forget functions

| function | transaction | locks | refuses / limits | called by |
|---|---|---|---|---|
| `eraseSitePerson(tx, typeId, recordId)` sites/erase.ts:21; lines added by `onSitePersonErased(key, erase)` :13, run in key order | caller's | of its lines | needs `registerSites()` first (empty list throws) | nobody but tests |
| `eraseOutcomePerson(tx, typeId, recordId)` sites/outcomes.ts:~336 | caller's | site_outcomes in id order | nothing | line `outcomes` |
| `forgetOutcomeRecord(tx, typeId, recordId)` sites/outcomes.ts:~366 | caller's | same | leaves visitor_id and landing | job `sites.forget` on `record.deleted` (sites/jobs.ts) |
| `forgetPersonal(tenantId, userId, options)` personal/forget.ts:111 | own, several short changes | personal_users row | - | no product caller |
| `forgetPersonalIn(tx, {tenantId, userId}, ...)` :130 | caller's | personal_users row for update FIRST, then the parts | throws for another tenant; parts layout and pages are real, fields and share are stubs | nobody yet; the daily sweep (personal/sweep.ts) uses `forgetBatches` 30 d after leaving |
| `forgetPayer(tx, {purpose, referenceId})` tenant-payments/prepare.ts:311 | caller's | the payment row it updates | sets payments.email null only; needs the ORDER's id, not the person's | nobody |
| `removeConversation` ai/conversations.ts:~380-401 | own | - | owner only | the chat |
| `dropRecordingRows(tx, ids, fileIds)` voice/recordings.ts:288 | caller's | - | bytes are removed apart from it | owner's remove, daily sweep |
| portal user remove, procedures/portal-users.ts:620 | own | - | codes and sessions cascade | admin screen |
| `deleteComment` comments/store.ts:654 | own | - | author or admin; row stays, body emptied | screen |
| `removeOrgMember(db, actor, userId)` permissions/src/server/org.ts:857 | own | lockOrg | - | members.remove |
| `clearLeftRoles` auth/left-roles.ts | own / job workflows.leave | - | roles, revoke portal links, close open approval tasks | members.remove |
| notifications cleanup jobs/notifications-cleanup.ts:72-118 | own, daily | - | does nothing if the member list is empty or unreadable | schedule |
| `removeObjects(store, tenantId, fileIds)` jobs/file-jobs.ts | none (object store) | - | - | sweeps |
| `markStagingStale(tx)` intake/store.ts:709 | caller's | - | all projects; docs/design/part-40-core-review.md:160 says an erasure must call it | nobody but tests |
| db/src/purge.ts `purgeTenantBatch/Data` | own | - | WHOLE tenant only, refuses unless closed for deletion | deletion of a tenant |
| TWS8 `eraseEntryPerson(tx, typeId, recordId)` tws8-f sites/entries/erase.ts:147 | caller's | record for update (CALLER) -> entries by id -> outcomes by id; never a visitor row | throws `EntriesMovedError` (`entries_moved`): nothing changed, run the whole change again. ONE record per change. Call BEFORE the record is emptied (reads its e-mail and phone). Call once more after commit | line `entries` (sites/register.ts:24) |
| TWS3 `takeBack(tx, {siteId, visitorId, all})` tws3 sites/consent/back.ts | caller's | the visitor row FIRST, then the rest | false when the visitor is gone. By VISITOR, not by person | consent procedure |
| TWS3 `forgetVisitorsOf(tx, typeId, recordId)` | planned | - | DOES NOT EXIST on the branch: only in autobuild/steps/TWS3S11.md:26 and TWS3S12.md:31 | - |

Lock conflict to plan for: TWS3 takes visitor -> entries/outcomes; TWS8 takes record -> entries -> outcomes and never a visitor. An erasure that also wants `takeBack` must do it in a separate change, and read the visitor ids before `eraseOutcomePerson` empties them.

Nothing exists for: one person's sso identity, directory user, offline device row, experiment unit, inbox identity / widget session / assessment, e-mail log line, shared screens by subject, AI messages by subject, workflow vars, staff_access. The planned registry `packages/server/src/privacy/erasers.ts` (docs/design/part-50.md:133) does not exist; nor `erasePersonalOnRecord`, `personalOnRecord` (part-47 review).

Deleting a record: `remove` records/src/store/write.ts:766 is a SOFT delete (`deleted_at`), the data stays in data/data_long for good. No hard delete and no undelete in the product. Event `record.deleted {typeId, id, version}` (write.ts:813, links.ts:540); listeners: sites.forget, record jobs, formula recompute, workflow triggers, webhooks. There is no retention of deleted records.
Merge of leads: inbox/leads/merge.ts moves identities, keys, bookings, conversations; the losing lead stays as a record with all its values.

Member removal today: `members.remove` procedures/members.ts:448-515. Refuses self and `last_admin`, and needs cover for the roles. Order: roles emptied under the role lock -> their open invitation cancelled -> `removeMember` (auth/members.ts:475) -> `clearLeftRoles` -> `removeOrgMember` -> invitations they made cleared. Directory path: scim/provision.ts with `removeOrganizationMember` (auth/members.ts:498), which removes even the only owner.
Left after removal: sso_identities, directory_users (names), offline_devices, ai_* (until expiry), voice_recordings (30 d), assistant_settings, comments, shared_screens, print_outputs, staff_access, import_schedules.owner_user_id, intake_projects.owner_user_id, personal_* (30 d + sweep), notifications (until the daily job), email_messages (90 d), audit and history, every user field in records.

## 4. The tag `personal`, kept types, refusals

- Defined: `BUILT_IN_TAGS = ['personal','financial','secret']` records/src/contract.ts:223; `FieldDef.tags?: string[]`; config schema config/src/format/schema.ts:185. Computed fields inherit: records/src/formula/classify.ts:311-364 (use the EFFECTIVE tags). Read by permissions/src/tags.ts and device/digest.ts:34. Feature key `access.tags`.
- No helper lists them. `type.fields.filter(f => f.tags?.includes('personal'))` on the effective schema.
- NO FIELD IS TAGGED `personal` in templates/crm (only `financial`: 17 fields of invoice, invoice_line, invoice_tax, product), and none found in packages/industry-packs. An erasure by tag alone erases nothing today.
- db/src/personal.ts is another thing (the personal layer), not this tag.
- `retainOnErasure`: in the docs only, nowhere in code.
- Posted/locked: registry TYPED_TABLES records/src/model/typed-tables.ts with `document` (rt_invoice: model/typed-tables/invoicing.ts). `documentStatus(tx, typeId, id)` store/document-state.ts -> draft/posted/reversed; `hasPostedDocument`, `countPostedDocuments`, `anyPostedDocuments`; `notFixed`, `canBeFixed`, `lockWithParents` store/document-locks.ts. Database triggers `tenant_fn.document_guard`, `document_line_guard`, `period_guard` (1510, 1515), `invoicing_payment_change` (1520) hold for every role.
- Buyer data on rt_invoice: customer_id, buyer_name, buyer_vat_number, buyer_registration_number, buyer_address, buyer_email, buyer_reference, buyer_peppol_id, order_reference, note; and the PDF behind document_renders.
- `update` (write.ts:604) sees only rows with `deleted_at is null`. Refuses: required field emptied, version conflict, broken rules, system rows, posted document (`document_posted`), line of one (`document_parent`). Silently drops computed, numbered, system and read-only fields: a clear can succeed and leave a value behind, so compare afterwards.

## 5. From user id to name: NO single resolver, but two roots

1. `membersOf` inside notifications/people.ts, behind `listPeople` (:99) and `findPeople` (:120). Members only; an id that left is simply missing. 30 s cache. Used by `people.list` (procedures/people.ts:13, procedures/views/people.ts:13), comments/timeline (procedures/comments.ts:46), approvals (:119), shared screens (procedures/screens-shared.ts:203), notifications (notifications/render.ts:273, jobs/notifications-deliver.ts:165), workflow texts (workflows/render.ts:74), print and report exports (print/load.ts:856), assistant (assistant/names.ts:246,:271; resolve.ts:188,:192).
2. `userNames` auth/members.ts:205. Reads auth.user for ANY id, member or not, and falls back to the E-MAIL ADDRESS. Used by API keys (procedures/api-keys.ts:95) and staff access (procedures/staff-access.ts:51). Here a former member's name or e-mail still shows today.

Others: `listMembers` :133 and `listTenantMembers` :163 (members only), access-viewers.ts:92, tenant-admins.ts:51, notifications/recipient.ts:44, inbox/ai/reply/handoff.ts:93, procedures/publishing.ts:498, server-admin/src/procedures/tenants.ts:281; staff names by `auditStaffNames` (@erp/db). Stored copies of names: platform.script_versions, staff_access.staff_name.

Client: almost everything asks `people.list` through `usePeopleNames` / `usePeopleNamesState` (packages/blocks/src/hooks.ts:1317,:1325; runtime data/RuntimeDataProvider.tsx), print runtime/src/print/printPage.ts:116, audit screen screens/settings.audit-log.tsx:258 and views/access/AuditDetail.tsx:79. The word for a missing person is chosen by each screen: `page.formerMember` (notifications/line.tsx:35), `links.formerMember` (settings/portal-links.tsx:140), `approvals.someone` (views/workflows/parts.tsx:50), `user.unknown` (blocks/chart/names.ts), `reports:notAvailable`, or empty text on the server.
Proposal: let `listPeople({ids})` also answer erased ids (from `erased_users`) with a mark, and `userNames` the same; the words then come from one catalog key. Searches by text must not return them.

## 6. Traps

1. Clearing a field through `store.update` WRITES the old value again into record_versions.changes and the audit detail. Redaction must run after the clear, in the same transaction or a job that cannot be skipped.
2. Deleted records and merged twins: the data is there, and `store.update` cannot reach a deleted one. A person deleted last year is not erasable through the store.
3. The inbox makes the person again: inbox_identities keeps phone, e-mail, name; the next message makes a new lead. Same for directory sync (directory_users), a second import (intake_links), and calendar sync.
4. Waiting jobs write later: inbox ingest and `inbox.media.fetch`, lead assessment (pending_values), imports, intake runs, workflow runs in a wait step (vars), website entries, notification and mail delivery, print and export files. Erase, then look again after commit.
5. Stored computed fields of OTHER records can hold a copy of the name (formula_links), with their own history rows. Recompute writes old values into history once more.
6. Redacting only audit rows with object_kind 'record' misses: invitation e-mails, file names (kind `file`, files/system-file.ts:134), IPs of API keys (jobs/api-keys-audit.ts:99), share domains (share/addresses.ts:42), tenant settings.
7. Audit months older than 13 months are in archive files, not in the table.
8. A restore brings erased data back. server-admin/src/restore/replay.ts:126: once a table `erasures` exists, every restore is REFUSED until a hook `privacy.erasures` is registered: ship both in one step. `registerRestoreExcludedUsers` must name erased members. Tables marked `keep` are not rewound, those marked `restore` are: the hook must cover exactly these.
9. Files: detaching leaves the bytes 30 days and the file name for good. Print, export, voice and intake files are separate kinds with no link from the subject's record (print_outputs has type_id, record_id; report exports and intake files do not).
10. Free text names people: comments, notes, tasks, other records, portal_links.note, approval titles and comments, AI messages, shared screens, knowledge. No code can find all of it; a search for name, e-mail and phone can only propose places.
11. E-mail of a person is a key in several places without a record link: email_messages.recipient, email_suppressions (hash), shared_screens.recipients, payments.email, portal_users.email, site_entries.person_keys. Collect e-mail and phone BEFORE the record is emptied.
12. Removing email_suppressions would let mail go to the person again: keep the hash.
13. A member may also be a subject (a contact with the same e-mail) and a member of other workspaces: auth.user is global, a workspace may not erase it.
14. import_schedules run as owner_user_id, workflow_runs as principal_user_id, integration_oauth may be the member's own grant, signin_policy.break_glass_user_id may be the member: hand over or stop these first.
15. Posted invoices keep the buyer: the erasure must say so in its answer. Draft invoices must be cleared.
16. In-memory lists answer old names up to 30 s in other processes (clearPeopleCache clears only its own).
17. totals rows grouped by a personal text field keep the value until totals.sync has followed the change log.
18. Person EXPORT: the same list is the source, but it must go through the record store with the access rule, and file_objects, comments, conversations, bookings, e-mail log and portal data hang on the person by different keys (record id, e-mail, identity id, visitor id).
