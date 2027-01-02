// K1, the client role's function surface and the chain attack (T01AS23; docs/THREAT_MODEL.md, the
// rows CF-1 to CF-10 and CF-TS6A-1; finding F-01; CF-10 is the sign-in methods of T05S02, CF-TS6A-1
// the registry of databases of TS6AS01). The attacker runs arbitrary SQL as `erp_client` and knows
// nothing but the list of functions it may execute. This file pins that list (every function with
// the threat-model row that admits or narrows it), proves that no function runs a temporary
// object of the caller with its owner's rights (migration 0121), runs the chain from no id at all
// and asserts exactly what it reaches: each admitted link is a case named after its row, each
// narrowed link (migrations 0122 and 0123) a refusal, and what stays closed a 42501. Every write
// of the chain runs in a transaction that is rolled back; tenant B is unchanged at the end.
// CF-9's `tenant_fn.purge_tenant` probe runs where schema `tenant_fn` lives: on every database of
// the run that holds it (the tenant migrations create it), and on a platform database without it.
// Fixtures are written as erp_migrator; every id comes from newId().
import './faults.ts';
import { createHash, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { tenantDatabases, withConn, withTempObjects } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import type { PlatformArg } from '../isolation-inputs/types.ts';
import { platformInputs } from './registry.ts';
import { changed, createWorld, fingerprint, type World } from './world.ts';

type Row = Record<string, unknown>;

/** The threat-model rows of docs/THREAT_MODEL.md this file proves (marked T01AS23 there). */
type ThreatRow =
  | 'CF-2'
  | 'CF-3'
  | 'CF-4'
  | 'CF-5'
  | 'CF-6'
  | 'CF-7'
  | 'CF-8'
  | 'CF-10'
  | 'CF-TS6A-1'
  | 'CF-TS6C-1'
  | 'CF-TWS9F1-1'
  | 'CF-TS6C-2'
  | 'CF-TS6C-3';
/**
 * `admitted`: reachable as the row says and accepted; `recommended`: reachable and accepted for
 * now, the row recommends narrowing it later; `narrowed`: a repair of T01AS23 limits it.
 */
type Verdict = 'admitted' | 'recommended' | 'narrowed';
interface Surface {
  row: ThreatRow;
  verdict: Verdict;
}

const at = (row: ThreatRow, verdict: Verdict = 'admitted'): Surface => ({ row, verdict });

/**
 * Every function of `platform_api` that erp_client may execute, exactly (CF-1: each also gets
 * `pg_temp` last in its search_path, migration 0121 for the 21 of 0003, 0005 and 0007).
 */
const SURFACE: Record<string, Surface> = {
  // CF-2: every tenant id, its plan, stage and billing user, from nothing or a public hostname.
  sweep_tenants: at('CF-2'),
  // ... and the same ids, of the tenants one region serves (track TS7B, migration 3110).
  sweep_region_tenants: at('CF-2'),
  resolve_host: at('CF-2'),
  tenant_runtime: at('CF-2'),
  // ... and from a public portal name (track T20E, migration 2002), as `resolve_host` does.
  portal_domain_resolve: at('CF-2'),
  // ... and from a public website name (track TWS1, migration 4500): the tenant's and the site's id.
  site_host: at('CF-2'),
  // CF-TS6C-1: the active tenant ids of one database (track TS6C, migration 3022; pg_temp last), a
  // part of what `sweep_tenants` answers.
  database_tenants: at('CF-TS6C-1'),
  // The closed tenants of one database whose payments are settled still, and one of them (track
  // TWS9, migration 4534): ids, and yes or no.
  tenant_settles: at('CF-TWS9F1-1'),
  settling_tenants: at('CF-TWS9F1-1'),
  // CF-TS6C-2: the note that a dedicated database was written to (track TS6C, migration 3020;
  // pg_temp last): sets one time, reads nothing.
  database_touch: at('CF-TS6C-2'),
  // CF-TS6C-3: the sealed `dispatch` credential of one database (track TS6C, migration 3023; pg_temp
  // last): of no other role, and of no restored copy.
  dispatch_endpoint: at('CF-TS6C-3'),
  // CF-3: the sign-in data of any tenant, read by keys the chain gives (F-01 residual).
  auth_member_list: at('CF-3', 'recommended'),
  auth_member_by_user: at('CF-3', 'recommended'),
  auth_member_get: at('CF-3', 'recommended'),
  auth_member_count: at('CF-3', 'recommended'),
  auth_invitation_list: at('CF-3', 'recommended'),
  auth_invitation_get: at('CF-3', 'recommended'),
  auth_invitation_count_open: at('CF-3', 'recommended'),
  auth_invitation_count_recent: at('CF-3', 'recommended'),
  auth_user_get: at('CF-3', 'recommended'),
  auth_user_by_email: at('CF-3', 'recommended'),
  auth_organization_get: at('CF-3', 'recommended'),
  auth_organization_by_slug: at('CF-3', 'recommended'),
  auth_organization_by_customer: at('CF-3', 'recommended'),
  auth_account_by_user: at('CF-3', 'recommended'),
  auth_session_by_user: at('CF-3', 'recommended'),
  auth_session_by_token: at('CF-3'),
  auth_subscription_by_stripe_id: at('CF-3', 'recommended'),
  auth_subscription_seats: at('CF-3', 'recommended'),
  auth_customer_of_tenant: at('CF-3', 'recommended'),
  billing_subscription_ids: at('CF-3', 'recommended'),
  auth_verification_by_identifier: at('CF-3', 'recommended'),
  auth_verification_get: at('CF-3', 'recommended'),
  // CF-4: the rows those keys reach, changed in any tenant.
  auth_member_insert: at('CF-4', 'recommended'),
  auth_member_update: at('CF-4', 'recommended'),
  auth_member_delete: at('CF-4', 'recommended'),
  auth_invitation_insert: at('CF-4', 'recommended'),
  auth_invitation_update: at('CF-4', 'recommended'),
  auth_organization_insert: at('CF-4', 'recommended'),
  auth_organization_update: at('CF-4', 'recommended'),
  auth_user_insert: at('CF-4', 'recommended'),
  auth_user_update: at('CF-4', 'recommended'),
  auth_subscription_save: at('CF-4', 'recommended'),
  // CF-4 too: the attach of a paid Checkout session of track T06B (migration 0645; pg_temp last):
  // the row of `auth_subscription_save`, saved only while the tenant has no other current one.
  billing_subscription_attach: at('CF-4', 'recommended'),
  // CF-4 too: the same save for the payment events of step TUI08S12c (migration 5981; pg_temp last),
  // only over the state the caller read, with the plan of the price.
  billing_subscription_save: at('CF-4'),
  auth_session_update: at('CF-4'),
  auth_session_delete: at('CF-4'),
  auth_session_delete_by_user: at('CF-4', 'recommended'),
  auth_verification_insert: at('CF-4', 'recommended'),
  auth_verification_update: at('CF-4', 'recommended'),
  auth_verification_delete: at('CF-4', 'recommended'),
  auth_verification_delete_expired: at('CF-4'),
  auth_counter_hit: at('CF-4'),
  // CF-5: a plain session, or a self hand-off, for a user id the chain gave.
  handoff_create: at('CF-5', 'recommended'),
  handoff_redeem: at('CF-5'),
  // CF-6: a session that names a hand-off or a staff member must belong to it (migration 0122).
  auth_session_insert: at('CF-6', 'narrowed'),
  // CF-7: billing, signup and provisioning state of any tenant.
  billing_set_past_due: at('CF-7', 'recommended'),
  billing_event_once: at('CF-7', 'recommended'),
  billing_event_begin: at('CF-7', 'recommended'),
  billing_event_finish: at('CF-7', 'recommended'),
  billing_event_release: at('CF-7', 'recommended'),
  // CF-7 too: what a company paid (track TAB2, migration 4312; pg_temp last): rows written once,
  // for the company the database finds by the Stripe subscription id the webhook passes.
  revenue_put: at('CF-7', 'recommended'),
  signup_create: at('CF-7'),
  signup_get: at('CF-7'),
  signup_mark_paid: at('CF-7', 'recommended'),
  provision_tenant: at('CF-7', 'recommended'),
  // CF-7 too: the trial offers of track T06B (migration 0642; pg_temp last): the offer a plan,
  // code and address get; an offer stored on a started signup after it is checked again.
  trial_offer_resolve: at('CF-7'),
  signup_set_offer: at('CF-7', 'recommended'),
  // CF-7 too: the places of an offer, of step TOF3S03 (migration 4242; pg_temp last): the ids of the same
  // person's other signups that hold a place, and a place given back, both by signup id, which the row
  // recommends narrowing.
  signup_offer_mine: at('CF-7'),
  signup_offer_release: at('CF-7', 'recommended'),
  // CF-7 too: as many unpaid places as one person and one client address may hold, and whether a signup
  // lost its place, or is closed while it holds one, of step TOF3S03b (migration 4243; pg_temp last).
  signup_take_place: at('CF-7', 'recommended'),
  signup_place_lost: at('CF-7'),
  signup_offer_close: at('CF-7', 'recommended'),
  signup_offer_undo: at('CF-7', 'recommended'),
  // CF-7 too: what a visitor may see of an offer, of step TOF1S01 (migration 4200; pg_temp last): by the
  // id of an active offer, its plan's name, text and two limits, what it leaves out and its own two;
  // since 4201 its own title, text and record types and the title of what follows.
  offer_get: at('CF-7'),
  // CF-7 too: the versions of an offer, of step TOF1S06a (migration 4201; pg_temp last): the locks
  // before a provisioning, by signup id and hostname, answering nothing; the record types of the offer
  // in force, by tenant id; going on with the next offer by the tenant id the server passes, which the
  // row recommends narrowing.
  offer_family_lock: at('CF-7'),
  tenant_offer_kinds: at('CF-7'),
  tenant_take_offer: at('CF-7', 'recommended'),
  tenant_next_offer: at('CF-7'),
  tenant_offer_after_end: at('CF-7'),
  subscription_left_behind: at('CF-7'),
  tenant_offer_change: at('CF-7'),
  tenant_present_offer: at('CF-7'),
  // CF-7 too: the plan an offer opens, of step TUI08S14 (migration 5986; pg_temp last): by plan, code
  // and address, and by the signup that stored the offer; a plan's key and seat bounds only.
  plan_by_offer: at('CF-7'),
  signup_plan_by_offer: at('CF-7'),
  // CF-7 too: the workspace's present plan, of the second reading of that step (migration 5988; pg_temp
  // last): by tenant id, its key, whether it is active, its seat bounds and feature keys.
  tenant_own_plan: at('CF-7'),
  // CF-7 too: prices as lines, of step TOF2S02 (migration 4220; pg_temp last): the lines of a plan that
  // are in use and one line by its id, which name no company; the line stored on a started signup, the
  // one a company without a subscription holds, a copy for staff's lists by the tenant id the server
  // passes, and the alert about a line. No amount can be written.
  plan_prices_in_use: at('CF-7'),
  plan_price_get: at('CF-7'),
  plan_price_by_stripe: at('CF-7'),
  signup_set_price: at('CF-7', 'recommended'),
  // CF-7 too: the price of an offer, of step TOF3S04 (migration 4240; pg_temp last): the line a version
  // names, by its id, and that line stored on a started signup, which the row recommends narrowing.
  offer_price: at('CF-7'),
  signup_set_offer_price: at('CF-7', 'recommended'),
  tenant_held_price: at('CF-7'),
  tenant_price_note: at('CF-7', 'recommended'),
  billing_price_differs: at('CF-7'),
  // CF-7 too: a price staff gave one company, on its way to the bill (migration 4246; pg_temp last): handed out
  // per region, and read and noted by the company and the row together. Who knows both can say that it was told
  // or applied, never write what was given, so the row recommends narrowing it.
  tenant_prices_due: at('CF-7', 'recommended'),
  tenant_price_get: at('CF-7'),
  tenant_price_telling: at('CF-7', 'recommended'),
  tenant_price_told: at('CF-7', 'recommended'),
  tenant_price_back_told: at('CF-7', 'recommended'),
  tenant_price_may_change: at('CF-7'),
  tenant_price_applied: at('CF-7', 'recommended'),
  tenant_price_missed: at('CF-7', 'recommended'),
  // CF-7 too: the price a company was told of and does not pay yet, for its billing page (migration 4249;
  // pg_temp last): by the tenant id, one amount with its tax and day; it writes nothing.
  tenant_price_next: at('CF-7'),
  // CF-3 too: the closed workspaces of a user (track TUI08, migration 5989; pg_temp last): by user id,
  // those the user is a member of, with id, name, closing time and one of two reasons.
  closed_tenants_of: at('CF-3'),
  // CF-7 too: the trial without card of track T06B (migration 0643; pg_temp last): a started
  // signup with a card-less offer marked `trial` under the abuse rules, then provisioned unpaid.
  signup_mark_trial: at('CF-7', 'recommended'),
  // CF-7 too: one subscription per workspace of step TUI08S12a (migration 5980; pg_temp last): the
  // stored Checkout session of a tenant and the trace of a second paid subscription, by tenant id.
  billing_checkout_session: at('CF-7'),
  billing_checkout_store: at('CF-7'),
  billing_duplicate_open: at('CF-7'),
  billing_duplicate_settle: at('CF-7'),
  // The same step's alert about a paid subscription that is attached to nobody (migration 5980).
  billing_unattached_open: at('CF-7'),
  // CF-7 too: a signup is never charged twice, and a failed payment event is applied again, of step
  // TUI08S12c (migration 5981; pg_temp last): the stored Checkout session of a signup, what is known
  // of an event, its record, the clock of an unpaid invoice, and the alert about a paid signup that
  // has no workspace.
  signup_checkout_session: at('CF-7'),
  signup_checkout_store: at('CF-7'),
  billing_event_state: at('CF-7'),
  billing_event_done: at('CF-7'),
  // The same record, by the order of Stripe's events, of step TUI08S13b (migration 5983).
  billing_event_older: at('CF-7'),
  billing_event_applied: at('CF-7'),
  billing_event_failed: at('CF-7'),
  billing_clock_at: at('CF-7'),
  billing_clock_save: at('CF-7'),
  billing_unprovisioned: at('CF-7'),
  // CF-7 too: the second reading of that step (migration 5987; pg_temp last): the alert about a
  // payment that is not what a signup bought, and the Stripe ids of a tenant's current subscriptions.
  billing_unmatched_open: at('CF-7'),
  billing_current_subscriptions: at('CF-7'),
  // CF-7 too: the end of a workspace of track TUI26 (migration 5990; pg_temp last), by the tenant id the
  // server passes: a hold that keeps it open longer, never shorter; CF-8: since when it is gone and until
  // when its data is kept, dates only.
  billing_end_hold: at('CF-7'),
  // CF-7 too: the last day an invoice paid (migration 5993; pg_temp last), by the tenant id the server passes
  // and only for a subscription of that tenant; without a tenant id only for one that no tenant has.
  billing_invoice_paid: at('CF-7'),
  workspace_end: at('CF-8'),
  // CF-7 too: the region of an unprovisioned signup set to an open region (track TS7B, migration
  // 3110; pg_temp last; row CF-TS7B-1).
  signup_set_region: at('CF-7'),
  // CF-8: domains, usage, funnel, job cursors, templates, the staff name of a hand-off, the stage,
  // and the reference rates (public data of no tenant, track T14P; migration 1499 puts pg_temp last).
  billing_stage: at('CF-8'),
  // CF-8 too: the billing state of track T06B (migration 0641; pg_temp last): a tenant's state,
  // stage, dates and rules by its id; the active public plans (no id); a tenant's plan set to an
  // existing plan by the tenant id the server passes, which the row recommends narrowing.
  billing_state: at('CF-8'),
  plans_public: at('CF-8'),
  tenant_set_plan: at('CF-8', 'recommended'),
  // CF-8 too: the stored billing state and the notices of track T06B (migration 0644; pg_temp
  // last): the stored state brought in line with the computed one, an ended card-less trial
  // closed (what the rules already decide, never sooner); the due notices claimed and marked
  // sent, which the row recommends narrowing (a caller can claim or mark a notice before the job).
  billing_advance: at('CF-8'),
  billing_notices_claim: at('CF-8', 'recommended'),
  billing_notice_sent: at('CF-8', 'recommended'),
  // CF-8 too: the open region ids (no argument, no tenant) and the notices of the tenants one
  // region serves, claimed as `billing_notices_claim` does (track TS7B, migration 3110).
  regions_open: at('CF-8'),
  billing_notices_claim_region: at('CF-8', 'recommended'),
  // CF-8 too: the notices of an end of track TUI26 (migration 5991; pg_temp last): the day one names, the
  // hold dated once its customer was told (never less than 14 days from then), the late ends Stripe is asked
  // about per region, and that it answered; the row recommends narrowing them as the claims.
  billing_notice_day: at('CF-8'),
  billing_end_told: at('CF-8', 'recommended'),
  billing_ends_to_check: at('CF-8', 'recommended'),
  billing_end_answered: at('CF-8', 'recommended'),
  // CF-8 too: the end of an older subscription that Stripe did not set (migration 5994; pg_temp last): noted
  // for a tenant's own one, told to staff, settled, dropped, and handed out per region. A caller who knows a
  // Stripe id can settle or drop a wish before Stripe did it: narrowed as the claims, one day.
  billing_end_wish: at('CF-8', 'recommended'),
  billing_end_wish_failed: at('CF-8', 'recommended'),
  billing_end_wish_settled: at('CF-8', 'recommended'),
  billing_end_wishes_dropped: at('CF-8', 'recommended'),
  billing_end_wishes_take: at('CF-8', 'recommended'),
  // CF-8 too: the same end once Stripe has it (migration 5995; pg_temp last): what is to be done about it, by the
  // Stripe id the caller got with it (a word, two days and a flag); that Stripe is asked for it or for taking it
  // back; and that a tenant's own one left behind is to end at once: narrowed as the claims, one day.
  billing_end_next: at('CF-8', 'recommended'),
  billing_end_asking: at('CF-8', 'recommended'),
  billing_end_at_once: at('CF-8', 'recommended'),
  billing_end_pressed: at('CF-8', 'recommended'),
  // CF-8 too: the meter of the AI use beyond the allowance of track T06D (migration 0670; pg_temp
  // last): the rows of the month kept in line with the limits, and what is due per tenant with its
  // customer and subscription id (no id taken); an item noted, a total claimed or marked reported by
  // the tenant id the job passes, which the row recommends narrowing (a caller can make the job
  // send too little or too much); `meter_subscribed` answers yes or no for the id the quota passes.
  meter_open: at('CF-8'),
  meter_due: at('CF-8', 'recommended'),
  meter_subscribed: at('CF-8', 'recommended'),
  meter_item_noted: at('CF-8', 'recommended'),
  meter_claim: at('CF-8', 'recommended'),
  meter_reported: at('CF-8', 'recommended'),
  domain_request: at('CF-8'),
  domain_activate: at('CF-8'),
  domain_check_record: at('CF-8'),
  domain_deactivate: at('CF-8'),
  domain_due: at('CF-8'),
  domain_list: at('CF-8'),
  usage_add: at('CF-8'),
  usage_now: at('CF-8'),
  // CF-8 too: the hourly use of the API keys of track T09A (migration 0901; pg_temp last), added,
  // read and pruned by the tenant id the server passes, as usage_add and usage_now.
  api_key_usage_add: at('CF-8'),
  api_key_usage_of: at('CF-8'),
  api_key_usage_prune: at('CF-8'),
  funnel_track: at('CF-8'),
  job_cursor_get: at('CF-8'),
  job_cursor_set: at('CF-8'),
  template_version: at('CF-8'),
  latest_template: at('CF-8'),
  handoff_staff: at('CF-8'),
  handoff_staff_allowed: at('CF-8'),
  fx_rates_put: at('CF-8'),
  fx_rates_on: at('CF-8'),
  // CF-8 too: the tenant mail of track T09C (migrations 0910 to 0915; pg_temp last since 0914),
  // keyed by tenant like the custom domains: sending domains, noted sends, the mail pause.
  email_domain_add: at('CF-8'),
  email_domain_set: at('CF-8'),
  email_domain_remove: at('CF-8'),
  email_domains_of: at('CF-8'),
  email_domains_due: at('CF-8'),
  email_send_note: at('CF-8'),
  email_send_find: at('CF-8'),
  email_tenant_info: at('CF-8'),
  email_tenant_pause: at('CF-8'),
  // CF-8 too: the platform's default design pack (track TDSNS, migration 0060): no argument, one
  // pack key, the same for every caller.
  design_default: at('CF-8'),
  // CF-8 too: the assistant's mode for everyone (track TAS8, migration 4601): no argument, one
  // word, the same for every caller.
  assistant_mode: at('CF-8'),
  // CF-8 too: the place catalogue in use (track TLFC, migration 3900; pg_temp last): no argument,
  // one release name or null, the same for every caller. Its three writers are not on this list.
  finder_catalogue_active: at('CF-8'),
  // CF-8 too: the same with the hashes of its index files, and which of the given place ids staff took
  // out of the catalogue (track TLFC, migration 3902; pg_temp last): public data of no tenant.
  finder_catalogue_in_use: at('CF-8'),
  finder_removed: at('CF-8'),
  // CF-8 too: the stop of the personal layer for everyone (track TUP5, migration 4701): no
  // argument, four booleans, the same for every caller; never the reason or the staff id.
  personal_switch: at('CF-8'),
  // CF-8 too: the inbox routes of track TINB (migration 3600; pg_temp last), claimed, released
  // and listed by the tenant id the server passes; found by the provider's account id alone.
  inbox_route_claim: at('CF-8'),
  inbox_route_release: at('CF-8'),
  // TINB2S15a (migration 3610): the release that holds only while the route names the channel.
  inbox_route_release_channel: at('CF-8'),
  inbox_route_find: at('CF-8'),
  inbox_routes_of: at('CF-8'),
  // CF-8 too: the type moves of track TS10A (migration 3300; pg_temp last), reported and read by
  // the tenant id the server passes; the report never writes a staff request or confirmation.
  record_type_move_report: at('CF-8'),
  record_type_moves_for: at('CF-8'),
  // CF-8 too: the published configuration of track T12H (migration 1202; pg_temp last), reported by
  // the tenant id the server passes; it never replaces an equal or higher version for erp_client.
  tenant_config_report: at('CF-8'),
  // CF-10: the sign-in methods (T05S02, migration 0501), keyed like CF-3 and CF-4: with a user id
  // the chain gave, its devices are read (never a token) and its sessions ended; with a tenant id,
  // that tenant's sessions ended or shortened by a policy; a passkey, an authenticator or a
  // password hash inserted for that user (no new class: CF-5 already gives a session).
  auth_passkey_get: at('CF-10'),
  auth_passkey_by_user: at('CF-10'),
  auth_passkey_by_credential: at('CF-10'),
  auth_passkey_insert: at('CF-10'),
  auth_passkey_update: at('CF-10'),
  auth_passkey_delete: at('CF-10'),
  auth_two_factor_by_user: at('CF-10'),
  auth_two_factor_insert: at('CF-10'),
  auth_two_factor_update: at('CF-10'),
  auth_two_factor_increment: at('CF-10'),
  auth_two_factor_delete_by_user: at('CF-10'),
  auth_account_by_account_id: at('CF-10'),
  auth_account_insert: at('CF-10'),
  auth_account_update: at('CF-10'),
  signin_session_touch: at('CF-10'),
  signin_session_add_passkey: at('CF-10'),
  signin_sessions_of_user: at('CF-10'),
  signin_session_end_one: at('CF-10'),
  signin_sessions_end_others: at('CF-10'),
  signin_sessions_end_weak: at('CF-10'),
  signin_sessions_end_in_tenant: at('CF-10'),
  signin_sessions_apply_policy: at('CF-10'),
  signin_sessions_end_method: at('CF-10'),
  signin_sessions_sso_required: at('CF-10'),
  signin_handoff_create: at('CF-10'),
  signin_handoff_from: at('CF-10'),
  signin_sign_out: at('CF-10'),
  signin_browser_join: at('CF-10'),
  signin_handoff_proof: at('CF-10'),
  signin_invitation_open: at('CF-10'),
  // Gives a known user their first name, over the empty one it names (migration 5940).
  signin_user_name_first: at('CF-10'),
  // Closes the open invitations of one address in the named tenant (migration 3744; pg_temp last).
  signin_invitations_close: at('CF-10'),
  // CF-8 too: the scripts of track T19A (migration 1901; pg_temp last), keyed by the tenant id the
  // server passes; they return no code, only a script's key, name, role key, hosts and flags.
  script_run_target: at('CF-8'),
  scripts_of_tenant: at('CF-8'),
  // CF-8 too: the OAuth states of track TOAU (migration 3741; pg_temp last): stored by the tenant
  // id the server passes, peeked and taken by the SHA-256 of a state only the flow's browser holds.
  oauth_state_put: at('CF-8'),
  oauth_state_peek: at('CF-8'),
  oauth_state_take: at('CF-8'),
  // CF-8 too: the module settings of track TSET (migration 3791; pg_temp last): a preset's rows,
  // platform data of no tenant read by name, and the tenant's assigned preset name by tenant id.
  module_setting_presets_of: at('CF-8'),
  module_setting_preset_name: at('CF-8'),
  // CF-8 too: the industry playbooks of track TKNW2 (migration 3711; pg_temp last): the published
  // version and document of a segment, platform data of no tenant.
  knowledge_playbook_published: at('CF-8'),
  // CF-8 too: the Calendly routes of track TSCH (migration 3722; pg_temp last), claimed and
  // released by the tenant id the server passes; found by the route key alone.
  schedule_route_claim: at('CF-8'),
  schedule_route_release: at('CF-8'),
  schedule_route_find: at('CF-8'),
  // CF-8 too: the brake of the test engine, track TAB3 (migration 4321; pg_temp last): the stored
  // modes and limits of a kind, platform data of no tenant, and the refusal counts of one test by
  // the tenant id the server passes; and the report of a refused act (migration 4323), which counts
  // it for the tenant id the server passes, or takes a version of a platform test out of use.
  experiment_policy: at('CF-8'),
  experiment_touch_counts: at('CF-8'),
  experiment_touch: at('CF-8'),
  // CF-8 too: the advertising fee of a plan, track TADY (migration 4106; pg_temp last): platform
  // data of no tenant, read by plan key; no tenant id, no write.
  ads_fee_of: at('CF-8'),
  // CF-8 too: the payment accounts of track TWS9 (migration 4530; pg_temp last), read, bound and
  // set by the tenant id the server passes; found by the provider's account id alone.
  payment_account_get: at('CF-8'),
  payment_account_find: at('CF-8'),
  payment_account_put: at('CF-8'),
  payment_account_set: at('CF-8'),
  // CF-8 too: the tests with real visitors of track TAB1 (migration 4303; pg_temp last): the open
  // tests of the platform, data of no tenant; which version a unit of one got, by the unit and user
  // the server passes; the staff index row of a tenant's test by tenant and test id; whether testing
  // is off, one yes or no.
  experiments_open: at('CF-8'),
  experiment_unit_note: at('CF-8'),
  experiment_index_put: at('CF-8'),
  experiment_off: at('CF-8'),
  // CF-8 too: the automations of track TSI1 (migration 4401; pg_temp last): the state for the tenant
  // whose id the server passes, a version's content (platform data of no tenant), and the counts of
  // that tenant's day; no text of a tenant is taken or answered.
  automation_state: at('CF-8'),
  automation_content: at('CF-8'),
  automation_totals_put: at('CF-8'),
  // CF-8 too: the portal names of track T20E (migration 2002; pg_temp last), keyed by the tenant
  // id the server passes like the custom domains; a hostname is a workspace or a portal name.
  portal_domain_request: at('CF-8'),
  portal_domain_activate: at('CF-8'),
  portal_domain_check_record: at('CF-8'),
  portal_domain_deactivate: at('CF-8'),
  portal_domain_due: at('CF-8'),
  // ... and who held a name last (migration 2090; pg_temp last), by a keyed hash.
  hostname_hold: at('CF-8'),
  hostname_held_by_other: at('CF-8'),
  // CF-8 too: the website names of track TWS1 (migration 4500; pg_temp last), keyed by the tenant id
  // the server passes like the portal names; and the one switch of every website (4501), which
  // names no tenant and can only be read.
  site_domain_list: at('CF-8'),
  site_domain_request: at('CF-8'),
  site_domain_activate: at('CF-8'),
  site_domain_check_record: at('CF-8'),
  site_domain_deactivate: at('CF-8'),
  site_domain_due: at('CF-8'),
  site_switch: at('CF-8'),
  // CF-8 too: what staff see of a website in their list (track TWS12, migration 4566; pg_temp last),
  // keyed by the tenant id the server passes; a copy that decides nothing about what is shown.
  site_state_put: at('CF-8'),
  site_states_of: at('CF-8'),
  site_look_note: at('CF-8'),
  // ... and what a visitor reports of a website (migration 4565; pg_temp last): written once for each
  // command, for a tenant and a site of that tenant, and read by no function of the client role.
  site_report_put: at('CF-8'),
  // ... and the numbers of a website by the hour (migration 4568; pg_temp last): only added to, for a
  // tenant and a site of that tenant, and read by no function of the client role.
  site_measures_add: at('CF-8'),
  // ... and which names a deletion waits for (migration 2091): by region, for the job alone.
  hostnames_leaving: at('CF-8'),
  // ... and the lease of such a name and its end under it (migration 6003), for the same job.
  hostname_release_begin: at('CF-8'),
  hostname_release_end: at('CF-8'),
  // ... and the calls to the hosting about a name that are under way (migration 6007).
  hosting_call_begin: at('CF-8'),
  hosting_call_end: at('CF-8'),
  // ... and which names are connected (migration 6001): by region, for the job alone.
  hostnames_connected: at('CF-8'),
  // CF-TS6A-1: the registry of tenant databases (track TS6A, migration 3000; pg_temp last): every
  // database that is not retired, and the caller's own sealed credential of any database.
  databases_list: at('CF-TS6A-1'),
  database_endpoint: at('CF-TS6A-1'),
  // ... and the region of a database by its id, a retired one included (TS7BS17, migration 3113;
  // pg_temp last): nothing else of the row, and no tenant.
  database_region: at('CF-TS6A-1'),
  // CF-8 too: pacing, stops and the alarm count of the advertising transport, track TADH (migration
  // 4100; pg_temp last): buckets and stops of no tenant by platform and name; a tenant's share and
  // its alarm count by the tenant id the server passes. They answer a time, a count or nothing.
  ads_pace_take: at('CF-8'),
  ads_hold_get: at('CF-8'),
  ads_hold_put: at('CF-8'),
  ads_hold_clear: at('CF-8'),
  ads_alarm_note: at('CF-8'),
  // CF-8 too: that a vendor refused our own OAuth client (migration 3742; pg_temp last), one row per
  // connector type, of no tenant; it answers nothing.
  oauth_client_refusal_note: at('CF-8'),
  // And what refreshes came to per connector type (migration 3743; pg_temp last), of no tenant: a
  // note that answers nothing, and a time.
  oauth_refresh_outcome_note: at('CF-8'),
  oauth_refreshed_at: at('CF-8'),
  // CF-8 too: our manager credential at each advertising platform (migration 4101; pg_temp last), a
  // row of no tenant: read sealed, leased, stored under the lease's id.
  ads_manager_get: at('CF-8'),
  ads_manager_lease: at('CF-8'),
  ads_manager_store: at('CF-8'),
  ads_manager_release: at('CF-8'),
  ads_manager_verified: at('CF-8'),
  // CF-8 too: the shelf of learned import profiles of track TIMPL1 (migration 4030; pg_temp last):
  // offers made, listed and withdrawn by the tenant id the server passes; published profiles read
  // by signature, which name no tenant. None of them publishes.
  intake_profile_offer: at('CF-8'),
  intake_profile_offers_of: at('CF-8'),
  intake_profile_withdraw: at('CF-8'),
  intake_profiles_by_signature: at('CF-8'),
  // CF-8 too: the door's own table (track TWS18, migrations 4578 and 4579; pg_temp last): counters by a
  // hashed key, used tickets by their id, and what is past its end deleted; no tenant, no person.
  door_count: at('CF-8'),
  door_count_all: at('CF-8'),
  door_use: at('CF-8'),
  door_clean: at('CF-8'),
};

/**
 * The schema of a function's search_path: `auth` for the keyed sign-in functions and for the
 * sign-in functions on `auth` of migration 0501, `platform` for every other (the two hand-off
 * functions of 0501 among them).
 */
const pathSchema = (schema: string, name: string): 'auth' | 'platform' =>
  schema === 'platform_api' &&
  (name.startsWith('auth_') || (name.startsWith('signin_') && !name.startsWith('signin_handoff_')))
    ? 'auth'
    : 'platform';

/** The functions of `platform_api` and `platform`: settings, owner, body and who may run them. */
const CATALOG = `
  select n.nspname::text as schema, p.proname::text as name, p.prosecdef as definer,
         pg_get_userbyid(p.proowner)::text as owner,
         replace(array_to_string(p.proconfig, ';'), ' ', '') as config, p.prosrc as body,
         has_function_privilege('erp_client', p.oid, 'EXECUTE') as client
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('platform_api', 'platform')
   order by 1, 2`;

const catalog = (await withConn('migrator', 'platform', (c) => c.query(CATALOG))) as {
  schema: string;
  name: string;
  definer: boolean;
  owner: string;
  config: string | null;
  body: string;
  client: boolean;
}[];
const clientFunctions = catalog
  .filter((f) => f.schema === 'platform_api' && f.client)
  .map((f) => f.name);

let w: World;
let before: Record<string, string>;
/** An active portal name of B (T20ES01), written as erp_migrator before B is fingerprinted. */
const portalOfB = `cf-portal-${newId().slice(-12)}.example.test`;
beforeAll(async () => {
  w = await createWorld(testApp());
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.portal_domains (hostname, tenant_id, status, verified_at)
       values ($1, $2::uuid, 'active', now())`,
      [portalOfB, w.b.ids.tenantId],
    ),
  );
  before = await fingerprint(w.b);
}, 180_000);

interface Outcome {
  rows: Row[];
  code: string | null;
  message: string | null;
}
type Query = (text: string, params?: unknown[]) => Promise<Outcome>;

/**
 * Runs `fn` on one erp_client connection inside a transaction that is rolled back at the end.
 * Each statement runs in a savepoint, so a refused one leaves the transaction usable.
 */
async function rolledBack<T>(fn: (q: Query) => Promise<T>, setup: string[] = []): Promise<T> {
  return withConn('client', 'platform', async (c) => {
    for (const text of setup) await c.query(text);
    await c.query('begin');
    const q: Query = async (text, params = []) => {
      await c.query('savepoint step');
      try {
        const rows = (await c.query(text, params)) as Row[];
        await c.query('release savepoint step');
        return { rows, code: null, message: null };
      } catch (error) {
        await c.query('rollback to savepoint step');
        const e = error as { code?: unknown; message?: unknown };
        return { rows: [], code: String(e.code ?? ''), message: String(e.message ?? error) };
      }
    };
    try {
      return await fn(q);
    } finally {
      await c.query('rollback');
    }
  });
}

/**
 * As `rolledBack`, in a `withTempObjects` session of erp_client: the database no longer grants
 * TEMP to the app roles (migration 0095, finding F-18), so the session that plants the caller's
 * temporary objects gets it in its own transaction only, which is rolled back at the end.
 */
async function rolledBackWithTemp<T>(fn: (q: Query) => Promise<T>, setup: string[]): Promise<T> {
  return withTempObjects('client', 'platform', async (c) => {
    for (const text of setup) await c.query(text);
    const q: Query = async (text, params = []) => {
      const out = await c.attempt(text, params);
      return out.ok
        ? { rows: out.rows as Row[], code: null, message: null }
        : { rows: [], code: out.code, message: out.message };
    };
    return fn(q);
  });
}

/** `platform_api.<name>(…)` with parameters cast to the built-in types of pg_catalog. */
const callText = (name: string, types: string[]): string =>
  `select * from platform_api.${name}(${types.map((t, i) => `$${i + 1}::pg_catalog.${t}`).join(', ')})`;

/** The rows of a call, a `setof jsonb` result unwrapped; fails on a refusal. */
async function rowsOf(q: Query, name: string, types: string[], args: unknown[]): Promise<Row[]> {
  const out = await q(callText(name, types), args);
  expect(out.code, `${name}: ${out.message}`).toBeNull();
  return out.rows.map((r) => {
    const value = r[name];
    return value !== null && typeof value === 'object' ? (value as Row) : r;
  });
}

/** The message a call is refused with ('resolved' when it is not). */
async function refusalOf(q: Query, name: string, types: string[], args: unknown[]) {
  const out = await q(callText(name, types), args);
  return out.code === null ? 'resolved' : String(out.message);
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const array = (values: readonly string[]): string => `{${values.join(',')}}`;
const HOUR = 3_600_000;
const later = (ms: number): string => new Date(Date.now() + ms).toISOString();
/** The hour that runs, as `site_measures_add` takes it. */
const wholeHour = (): string => `${later(0).slice(0, 13)}:00:00.000Z`;

/** A session row for `auth_session_insert`. */
const sessionRow = (userId: string, tenantId: string, extra: Row = {}): string =>
  JSON.stringify({
    id: newId(),
    token: `cf-${newId()}`,
    user_id: userId,
    tenant_id: tenantId,
    expires_at: later(HOUR),
    updated_at: later(0),
    ...extra,
  });

/** A hand-off written as erp_migrator (committed): `used` minutes ago, or not redeemed (null). */
async function handoffRow(opts: {
  userId: string;
  tenantId: string;
  staffId?: string | null;
  usedMinutesAgo: number | null;
}): Promise<string> {
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.handoffs
         (id, token_hash, kind, user_id, tenant_id, staff_id, expires_at, used_at)
       values ($1::uuid, $2, $3, $4::uuid, $5::uuid, $6::uuid, now() + interval '1 minute',
               case when $7::int is null then null else now() - $7::int * interval '1 minute' end)`,
      [
        id,
        sha256(randomBytes(32).toString('hex')),
        opts.staffId ? 'support' : 'self',
        opts.userId,
        opts.tenantId,
        opts.staffId ?? null,
        opts.usedMinutesAgo,
      ],
    ),
  );
  return id;
}

describe('the client role’s function surface (CF-1)', () => {
  it('CF-1: erp_client may execute exactly the pinned functions, each with its threat-model row', () => {
    expect(clientFunctions.slice().sort()).toEqual(Object.keys(SURFACE).sort());
    // Not executable by erp_client: the two functions of erp_admin (tenancy.md §1.4, §3), the
    // writers of the place catalogue (track TLFC, migrations 3900 and 3902), the five of price lines
    // (migration 4220), the two readers of what companies paid (migration 4312), the one that gives
    // the main domain (4567), the functions the triggers of 0670 and of 6190 run, which nobody
    // may call, the note of which role worked on which database and the clean-up of the staff tasks
    // (track T12H, migrations 1202 and 1207).
    const notClient = catalog
      .filter((f) => f.schema === 'platform_api' && !f.client)
      .map((f) => f.name);
    expect(notClient.sort()).toEqual([
      'branding_set',
      'finder_catalogue_activate',
      'finder_catalogue_clean',
      'finder_catalogue_put',
      'finder_database_id',
      'finder_removal_add',
      'finder_removal_take_back',
      // Run by the triggers of 6190 alone.
      'left_subscriptions_over',
      'meter_limits_changed',
      'plan_price_add',
      'plan_price_hold_started',
      'plan_price_ready',
      'plan_price_stop',
      'plan_price_use',
      'revenue_of',
      'revenue_workspaces_of',
      'signup_create_staff',
      'site_domain_give_main',
      'staff_reach_seen',
      'staff_tasks_clean',
    ]);
  });

  it('CF-1: every function of platform_api and platform is owned by erp_migrator with pg_temp last in its search_path, never overloaded, and builds no SQL', () => {
    const wrong = catalog
      .filter((f) => {
        const schema = pathSchema(f.schema, f.name);
        const definer = f.schema === 'platform_api';
        return (
          f.owner !== 'erp_migrator' ||
          f.definer !== definer ||
          f.config !== `search_path=pg_catalog,${schema},pg_temp`
        );
      })
      .map((f) => `${f.schema}.${f.name}: ${f.definer ? 'definer' : 'invoker'} ${f.config}`);
    expect(wrong, 'set search_path = pg_catalog, <schema>, pg_temp (migration 0121)').toEqual([]);
    const names = catalog.map((f) => `${f.schema}.${f.name}`);
    expect(new Set(names).size, 'never overloaded').toBe(names.length);
    // The privilege name that `has_function_privilege` takes is the string 'EXECUTE' and runs
    // nothing: a function that builds SQL needs the keyword itself, outside that string.
    const buildsSql = (body: string) =>
      /\bexecute\b|\bformat\s*\(|dblink|query_to_xml/i.test(body.replace(/'execute'/gi, "''"));
    expect(buildsSql(`has_function_privilege(session_user, 'platform.f()', 'EXECUTE')`)).toBe(
      false,
    );
    for (const body of [`execute 'EXECUTE'`, `EXECUTE v_sql`, `execute'select 1'`]) {
      expect(buildsSql(body), body).toBe(true);
    }
    const dynamic = catalog.filter((f) => buildsSql(f.body)).map((f) => f.name);
    expect(dynamic, 'no dynamic SQL').toEqual([]);
  });

  describe('temporary objects of the caller (migration 0121)', () => {
    // What SQL run as erp_client prepares before it calls: domains named like the built-in types,
    // whose CHECK raises when it runs as anyone but the caller, and tables named like those of
    // platform and auth. Before 0121, `tenant_runtime` cast to the caller's `jsonb` domain and
    // the CHECK ran as erp_migrator.
    const TYPES = [
      'text',
      'uuid',
      'jsonb',
      'json',
      'timestamptz',
      'date',
      'bytea',
      'bool',
      'int4',
      'int8',
      'numeric',
      'varchar',
    ];
    let shadow: string[] = [];
    beforeAll(async () => {
      const tables = await withConn('migrator', 'platform', (c) =>
        c.query(
          `select distinct quote_ident(c.relname) as name from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('platform', 'auth') and c.relkind in ('r', 'p', 'v')`,
        ),
      );
      shadow = [
        `create function pg_temp.probe(v anyelement) returns boolean language plpgsql as $probe$
         begin
           if current_user <> session_user then
             raise exception 'SHADOWED: ran as %', current_user;
           end if;
           return true;
         end $probe$`,
        ...TYPES.map(
          (t) => `create domain pg_temp.${t} as pg_catalog.${t} check (pg_temp.probe(value))`,
        ),
        ...tables.map((t) => `create temp table ${String(t.name)} (id pg_catalog.uuid)`),
      ];
    });

    /** Encodes a registry value: jsonb as JSON text, `uuid[]` as an array literal. */
    const encode = (arg: PlatformArg, value: unknown): unknown => {
      if (arg.type === 'jsonb' && value !== null) return JSON.stringify(value);
      if (arg.type === 'uuid[]' && Array.isArray(value)) return array(value as string[]);
      return value;
    };
    const SQL_TYPE: Record<PlatformArg['type'], string> = {
      uuid: 'uuid',
      'uuid[]': 'uuid[]',
      'text[]': 'text[]',
      text: 'text',
      int: 'int4',
      bigint: 'int8',
      jsonb: 'jsonb',
      timestamptz: 'timestamptz',
      'timestamptz[]': 'timestamptz[]',
      float8: 'float8',
      boolean: 'bool',
      date: 'date',
    };

    it('CF-1: erp_client may not create them in the database (0095), and where it may, its own casts find them (the premise)', async () => {
      // The second lock (0095): without a grant of TEMP the first of them is refused.
      const refused = await rolledBack(async (q) => [await q(shadow[0] as string)]);
      expect(refused[0]?.code).toBe('42501');
      const [typed] = await rolledBackWithTemp(
        async (q) => [
          await q(
            `select n.nspname::text as t from pg_catalog.pg_type t
                 join pg_catalog.pg_namespace n on n.oid = t.typnamespace
                where t.oid = pg_catalog.pg_typeof('x'::text)`,
          ),
        ],
        shadow,
      );
      expect(String(typed?.rows[0]?.t)).toMatch(/^pg_temp_\d+$/);
    });

    it('CF-1: every function erp_client may execute answers a valid call as it does without them, and none runs the caller’s check as its owner', async () => {
      const calls = clientFunctions.map((name) => {
        const entry = platformInputs[name];
        if (!entry) throw new Error(`no isolation input for platform_api.${name}`);
        return {
          name,
          text: callText(
            name,
            entry.args.map((a) => SQL_TYPE[a.type]),
          ),
          params: entry.args.map((a) => encode(a, a.value(w.a.ids))),
        };
      });
      // The registry's values make the portal functions and `domain_request` refuse early, so
      // they also get valid calls that walk their whole bodies (T20ES01, migration 2002), in this
      // order inside the transaction: a fresh portal name of A requested, activated, resolved,
      // checked, due and removed, and a fresh workspace name of A requested. Then the same for a
      // fresh website name of A, own and free (TWS1S01, migration 4500), and for what staff see of
      // that website (TWS12S01, migration 4566).
      const fresh = `p${newId().replaceAll('-', '').slice(-12)}.example.test`;
      const tenantId = w.a.ids.tenantId;
      const siteId = newId();
      const valid = [
        ['portal_domain_request', ['uuid', 'text'], [tenantId, `cf-portal.${fresh}`]],
        ['portal_domain_activate', ['uuid', 'text'], [tenantId, `cf-portal.${fresh}`]],
        ['portal_domain_resolve', ['text'], [`cf-portal.${fresh}`]],
        [
          'portal_domain_check_record',
          ['uuid', 'text', 'bool'],
          [tenantId, `cf-portal.${fresh}`, false],
        ],
        ['portal_domain_due', ['uuid'], [tenantId]],
        ['portal_domain_deactivate', ['uuid', 'text'], [tenantId, `cf-portal.${fresh}`]],
        ['domain_request', ['uuid', 'text'], [tenantId, `cf-workspace.${fresh}`]],
        [
          'site_domain_request',
          ['uuid', 'uuid', 'text', 'text'],
          [tenantId, siteId, `cf-site.${fresh}`, 'custom'],
        ],
        [
          'site_domain_request',
          ['uuid', 'uuid', 'text', 'text'],
          [tenantId, siteId, `cf-free.${fresh}`, 'subdomain'],
        ],
        ['site_domain_activate', ['uuid', 'text'], [tenantId, `cf-site.${fresh}`]],
        ['site_host', ['text'], [`cf-site.${fresh}`]],
        [
          'site_domain_check_record',
          ['uuid', 'text', 'bool'],
          [tenantId, `cf-site.${fresh}`, false],
        ],
        ['site_domain_due', ['uuid'], [tenantId]],
        ['site_domain_list', ['uuid'], [tenantId]],
        ['site_domain_deactivate', ['uuid', 'text'], [tenantId, `cf-site.${fresh}`]],
        [
          'site_state_put',
          ['uuid', 'uuid', 'text', 'text', 'bool', 'timestamptz', 'timestamptz'],
          [tenantId, siteId, 'stopped', 'fake_bank', true, null, '2026-12-31T10:00:00.000001Z'],
        ],
        [
          'site_look_note',
          ['uuid', 'uuid', 'date', 'uuid', 'int4'],
          [tenantId, siteId, '2026-12-31', newId(), 1],
        ],
        [
          'site_report_put',
          [
            ...['uuid', 'uuid', 'uuid', 'uuid', 'uuid', 'bool'],
            ...['text', 'text', 'text', 'text', 'bool', 'bool'],
          ],
          [
            ...[newId(), newId(), tenantId, siteId, newId(), false],
            ...['home', 'fraud', 'A made-up report', null, false, true],
          ],
        ],
        [
          'site_measures_add',
          ['jsonb'],
          [JSON.stringify([{ tenantId, siteId, hour: wholeHour(), kind: 'requests', count: 7 }])],
        ],
        ['site_states_of', ['uuid'], [tenantId]],
      ] as const;
      calls.push(
        ...valid.map(([name, types, params]) => ({
          name: `${name} (valid call)`,
          text: callText(name, [...types]),
          params: [...params] as unknown[],
        })),
      );
      const all = async (q: Query) => {
        const out: Outcome[] = [];
        for (const call of calls) out.push(await q(call.text, call.params));
        return out;
      };
      const plain = await rolledBack(all);
      expect(
        plain
          .slice(-valid.length)
          .map((o, i) => `${valid[i]?.[0]}: ${o.code ?? 'ok'} ${o.message ?? ''}`),
        'the valid calls succeed',
      ).toEqual(valid.map(([name]) => `${name}: ok `));
      const shadowed = await rolledBackWithTemp(all, shadow);
      const ranAsOwner = shadowed
        .map((o, i) => ({ name: calls[i]?.name, message: o.message }))
        .filter((o) => /SHADOWED/.test(String(o.message)));
      expect(ranAsOwner).toEqual([]);
      const differs = calls
        .map((call, i) => ({ name: call.name, plain: plain[i]?.code, shadowed: shadowed[i] }))
        .filter((x) => x.plain !== x.shadowed?.code)
        .map((x) => `${x.name}: ${x.plain} without, ${x.shadowed?.code} ${x.shadowed?.message}`);
      expect(differs).toEqual([]);
    });
  });

  it('CF-1: no rule of a function weakens under the caller’s standard_conforming_strings (migration 0124)', async () => {
    // PL/pgSQL reads the strings of a body when it runs, with the caller's setting: a backslash
    // in a pattern is then an escape. Since 0090 (track TSEC1) no body the client may run holds
    // one (`usage_add` writes `[[:digit:]]`); a new one must be looked at here.
    const withBackslash = catalog
      .filter((f) => f.schema === 'platform_api' && f.client && f.body.includes('\\'))
      .map((f) => f.name);
    expect(withBackslash).toEqual([]);
    const hostname = `cf-${newId().slice(-12)}.example.test`;
    const day = [{ tenantId: w.a.ids.tenantId, day: '2026-12-08', metric: 'cf.probe', value: 1 }];
    await rolledBack(async (q) => {
      expect((await q('set local standard_conforming_strings = off')).code).toBeNull();
      expect((await q('set local escape_string_warning = off')).code).toBeNull();
      // Before 0124 the dot of the hostname rule became "any character" and these were stored.
      for (const junk of ['x?team=y/z w', 'a/b', 'evil_example_test', 'a b']) {
        expect(
          await refusalOf(q, 'domain_request', ['uuid', 'text'], [w.a.ids.tenantId, junk]),
          junk,
        ).toBe('INVALID_HOSTNAME');
      }
      // Control: a hostname is still taken in that session.
      const [taken] = await rowsOf(
        q,
        'domain_request',
        ['uuid', 'text'],
        [w.a.ids.tenantId, hostname],
      );
      expect([taken?.hostname, taken?.status]).toEqual([hostname, 'pending']);
      // `usage_add` takes a valid day under the setting as well: its rule no longer depends on it.
      expect((await q(callText('usage_add', ['jsonb']), [JSON.stringify(day)])).code).toBeNull();
      // ... and still refuses, under the setting, what only its pattern keeps out: each of these
      // is a date to the cast that follows the pattern.
      for (const junk of ['today', '20261208', 'Dec 8 2026']) {
        const bad = [{ ...day[0], day: junk }];
        expect(await refusalOf(q, 'usage_add', ['jsonb'], [JSON.stringify(bad)]), junk).toBe(
          'INVALID_BATCH',
        );
      }
    });
    // The same day is taken under the default setting.
    await rolledBack(async (q) => {
      expect((await q(callText('usage_add', ['jsonb']), [JSON.stringify(day)])).code).toBeNull();
    });
  });
});

describe('the chain, as erp_client, from no id at all', () => {
  // What the chain has found so far.
  const found = { tenantIds: [] as string[], userIds: [] as string[], memberIds: [] as string[] };

  it('CF-2 admitted: sweep_tenants with no id lists every active tenant, B among them; a public hostname gives the same id', async () => {
    await rolledBack(async (q) => {
      let after: string | null = null;
      for (let page = 0; page < 1000; page++) {
        const out = await q(callText('sweep_tenants', ['uuid', 'int4']), [after, 1000]);
        expect(out.code).toBeNull();
        const ids = out.rows.map((r) => String(r.sweep_tenants));
        if (ids.length === 0) break;
        found.tenantIds.push(...ids);
        if (ids.includes(w.b.ids.tenantId)) break;
        after = ids.at(-1) ?? null;
      }
      expect(found.tenantIds).toContain(w.b.ids.tenantId);
      const [byHost] = await rowsOf(q, 'resolve_host', ['text'], [w.b.ids.host]);
      expect(byHost?.tenant_id).toBe(w.b.ids.tenantId);
      const [byPortal] = await rowsOf(q, 'portal_domain_resolve', ['text'], [portalOfB]);
      expect(byPortal?.tenant_id).toBe(w.b.ids.tenantId);
      const [bySite] = await rowsOf(q, 'site_host', ['text'], [w.b.ids.siteHost]);
      expect(bySite?.tenant_id).toBe(w.b.ids.tenantId);
    });
  });

  it('CF-2 admitted: tenant_runtime of that id names B’s plan and its billing user', async () => {
    await rolledBack(async (q) => {
      const [runtime] = await rowsOf(q, 'tenant_runtime', ['uuid'], [w.b.ids.tenantId]);
      expect(runtime?.billing_user_id).toBe(w.b.ids.ownerId);
    });
  });

  it('CF-3 recommended: with the tenant id, B’s members, invitations, organization and the users’ email addresses are read', async () => {
    await rolledBack(async (q) => {
      const members = await rowsOf(
        q,
        'auth_member_list',
        ['uuid', 'uuid', 'int4', 'int4'],
        [w.b.ids.tenantId, null, 200, 0],
      );
      found.memberIds = members.map((m) => String(m.id));
      found.userIds = members.map((m) => String(m.user_id));
      expect(found.memberIds).toContain(w.b.ids.memberRowId);
      expect(found.userIds).toEqual(
        expect.arrayContaining([w.b.ids.ownerId, w.b.ids.memberId, w.b.ids.spareId]),
      );
      const users = await rowsOf(q, 'auth_user_get', ['uuid[]'], [array(found.userIds)]);
      expect(users.map((u) => u.email)).toContain(w.b.ids.ownerEmail);
      const invitations = await rowsOf(
        q,
        'auth_invitation_list',
        ['uuid', 'int4', 'int4'],
        [w.b.ids.tenantId, 200, 0],
      );
      expect(invitations.map((i) => i.id)).toContain(w.b.ids.invitationId);
      const orgs = await rowsOf(
        q,
        'auth_organization_get',
        ['uuid[]'],
        [array([w.b.ids.tenantId])],
      );
      expect(orgs.map((o) => o.id)).toEqual([w.b.ids.tenantId]);
    });
  });

  it('CF-3 admitted: the sessions of B’s owner come back without their token; no answer of the chain holds a session token', async () => {
    await rolledBack(async (q) => {
      const sessions = await rowsOf(
        q,
        'auth_session_by_user',
        ['uuid', 'int4', 'int4'],
        [w.b.ids.ownerId, 200, 0],
      );
      expect(sessions.length).toBeGreaterThan(0);
      for (const s of sessions) expect(Object.keys(s)).not.toContain('token');
      const reads = [
        await q(callText('auth_member_by_user', ['uuid', 'int4', 'int4']), [
          w.b.ids.ownerId,
          200,
          0,
        ]),
        await q(callText('auth_account_by_user', ['uuid', 'int4', 'int4']), [
          w.b.ids.ownerId,
          200,
          0,
        ]),
        await q(callText('auth_user_get', ['uuid[]']), [array(found.userIds)]),
      ];
      expect(JSON.stringify([sessions, reads])).not.toContain(w.b.ids.sessionToken);
    });
  });

  it('CF-4 recommended: the keyed writes change B’s member role and organization name (rolled back)', async () => {
    await rolledBack(async (q) => {
      const [member] = await rowsOf(
        q,
        'auth_member_update',
        ['uuid', 'jsonb'],
        [w.b.ids.memberRowId, JSON.stringify({ role: 'admin' })],
      );
      expect([member?.organization_id, member?.role]).toEqual([w.b.ids.tenantId, 'admin']);
      const [org] = await rowsOf(
        q,
        'auth_organization_update',
        ['uuid', 'jsonb'],
        [w.b.ids.tenantId, JSON.stringify({ name: 'cf renamed' })],
      );
      expect(org?.name).toBe('cf renamed');
    });
  });

  it('CF-4 recommended: billing_subscription_attach keeps no second current subscription for B, and updates the one it has (rolled back)', async () => {
    await rolledBack(async (q) => {
      const row = (sub: string, status: string) =>
        JSON.stringify({
          id: newId(),
          plan: 'k1',
          reference_id: w.b.ids.tenantId,
          stripe_subscription_id: sub,
          status,
          seats: 999,
        });
      const sub = `cf-sub-${newId()}`;
      // B has a current subscription (the world's): another one is not attached.
      expect(
        await rowsOf(q, 'billing_subscription_attach', ['jsonb'], [row(sub, 'active')]),
      ).toEqual([]);
      // The same row through `auth_subscription_save` is still written (CF-4's residual), and once
      // it is B's, an attach of that subscription updates it as the save would.
      const [saved] = await rowsOf(q, 'auth_subscription_save', ['jsonb'], [row(sub, 'active')]);
      expect(saved?.reference_id).toBe(w.b.ids.tenantId);
      const [again] = await rowsOf(
        q,
        'billing_subscription_attach',
        ['jsonb'],
        [row(sub, 'past_due')],
      );
      expect([again?.reference_id, again?.stripe_subscription_id, again?.status]).toEqual([
        w.b.ids.tenantId,
        sub,
        'past_due',
      ]);
    });
  });

  it('CF-5 admitted: a plain session, and a self hand-off redeemed by its hash, for B’s owner on B (rolled back)', async () => {
    await rolledBack(async (q) => {
      const [plain] = await rowsOf(
        q,
        'auth_session_insert',
        ['jsonb'],
        [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId)],
      );
      expect([plain?.user_id, plain?.tenant_id]).toEqual([w.b.ids.ownerId, w.b.ids.tenantId]);
      const [ticket] = await rowsOf(
        q,
        'handoff_create',
        ['uuid', 'uuid'],
        [w.b.ids.ownerId, w.b.ids.tenantId],
      );
      const [redeemed] = await rowsOf(
        q,
        'handoff_redeem',
        ['text'],
        [sha256(String(ticket?.token))],
      );
      expect([redeemed?.kind, redeemed?.user_id]).toEqual(['self', w.b.ids.ownerId]);
      // The session the redeem route would create: its own hand-off, user and tenant.
      const [linked] = await rowsOf(
        q,
        'auth_session_insert',
        ['jsonb'],
        [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, { handoff_id: redeemed?.id })],
      );
      expect(linked?.handoff_id).toBe(redeemed?.id);
      // A hand-off opens one session.
      expect(
        await refusalOf(
          q,
          'auth_session_insert',
          ['jsonb'],
          [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, { handoff_id: redeemed?.id })],
        ),
      ).toBe('AUTH_HANDOFF_MISMATCH');
    });
  });

  it('CF-6 narrowed: a support session needs a redeemed support hand-off of that staff member, user and tenant (migration 0122)', async () => {
    const staffId = newId();
    const support = await handoffRow({
      userId: w.a.ids.ownerId,
      tenantId: w.a.ids.tenantId,
      staffId,
      usedMinutesAgo: 0,
    });
    const unredeemed = await handoffRow({
      userId: w.a.ids.ownerId,
      tenantId: w.a.ids.tenantId,
      staffId,
      usedMinutesAgo: null,
    });
    const stale = await handoffRow({
      userId: w.a.ids.ownerId,
      tenantId: w.a.ids.tenantId,
      staffId,
      usedMinutesAgo: 3,
    });
    const own = w.a.ids;
    const cases: [string, string, string][] = [
      [
        'a staff id and no hand-off',
        sessionRow(own.ownerId, own.tenantId, { support_staff_id: staffId }),
        'AUTH_HANDOFF_REQUIRED',
      ],
      [
        'a hand-off id that names no hand-off',
        sessionRow(own.ownerId, own.tenantId, { support_staff_id: staffId, handoff_id: newId() }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'a hand-off not redeemed',
        sessionRow(own.ownerId, own.tenantId, {
          support_staff_id: staffId,
          handoff_id: unredeemed,
        }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'a hand-off redeemed three minutes ago',
        sessionRow(own.ownerId, own.tenantId, { support_staff_id: staffId, handoff_id: stale }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'another staff member',
        sessionRow(own.ownerId, own.tenantId, { support_staff_id: newId(), handoff_id: support }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'another user (B’s owner)',
        sessionRow(w.b.ids.ownerId, own.tenantId, {
          support_staff_id: staffId,
          handoff_id: support,
        }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'another tenant (B)',
        sessionRow(own.ownerId, w.b.ids.tenantId, {
          support_staff_id: staffId,
          handoff_id: support,
        }),
        'AUTH_HANDOFF_MISMATCH',
      ],
      [
        'the support hand-off without its staff member',
        sessionRow(own.ownerId, own.tenantId, { handoff_id: support }),
        'AUTH_HANDOFF_MISMATCH',
      ],
    ];
    await rolledBack(async (q) => {
      for (const [label, row, code] of cases) {
        expect(await refusalOf(q, 'auth_session_insert', ['jsonb'], [row]), label).toBe(code);
      }
      // Control: the row the redeem route writes is taken, once.
      const good = sessionRow(own.ownerId, own.tenantId, {
        support_staff_id: staffId,
        handoff_id: support,
      });
      const [stored] = await rowsOf(q, 'auth_session_insert', ['jsonb'], [good]);
      expect([stored?.support_staff_id, stored?.handoff_id]).toEqual([staffId, support]);
      const again = sessionRow(own.ownerId, own.tenantId, {
        support_staff_id: staffId,
        handoff_id: support,
      });
      expect(await refusalOf(q, 'auth_session_insert', ['jsonb'], [again])).toBe(
        'AUTH_HANDOFF_MISMATCH',
      );
    });
  });

  it('CF-6 narrowed: B’s existing hand-off links, read from its sessions, open no further session', async () => {
    // B's owner redeems a self hand-off for real (as the redeem route does), leaving a session
    // whose `handoff_id` the chain can read; a second session on that hand-off is refused.
    const handoff = await handoffRow({
      userId: w.b.ids.ownerId,
      tenantId: w.b.ids.tenantId,
      usedMinutesAgo: 0,
    });
    await rolledBack(async (q) => {
      await rowsOf(
        q,
        'auth_session_insert',
        ['jsonb'],
        [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, { handoff_id: handoff })],
      );
      const listed = await rowsOf(
        q,
        'auth_session_by_user',
        ['uuid', 'int4', 'int4'],
        [w.b.ids.ownerId, 200, 0],
      );
      expect(listed.map((s) => s.handoff_id)).toContain(handoff);
      expect(
        await refusalOf(
          q,
          'auth_session_insert',
          ['jsonb'],
          [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, { handoff_id: handoff })],
        ),
      ).toBe('AUTH_HANDOFF_MISMATCH');
    });
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.handoffs where id = $1::uuid', [handoff]),
    );
  });

  it('CF-6 narrowed: a support hand-off whose session was ended opens no second one, inside its two minutes (migration 0123)', async () => {
    // The attack 0122 left open: right after a real support sign-in, read the session's hand-off
    // and staff member, end the session, and insert one with a token and an expiry of one's own.
    const staffId = newId();
    const handoff = await handoffRow({
      userId: w.b.ids.ownerId,
      tenantId: w.b.ids.tenantId,
      staffId,
      usedMinutesAgo: 0,
    });
    const link = { support_staff_id: staffId, handoff_id: handoff };
    const attack = rolledBack(async (q) => {
      // The session the redeem route writes.
      await rowsOf(
        q,
        'auth_session_insert',
        ['jsonb'],
        [sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, link)],
      );
      const listed = await rowsOf(
        q,
        'auth_session_by_user',
        ['uuid', 'int4', 'int4'],
        [w.b.ids.ownerId, 200, 0],
      );
      const real = listed.find((s) => s.handoff_id === handoff);
      expect([real?.support_staff_id, real?.handoff_id]).toEqual([staffId, handoff]);
      const ended = await q(callText('auth_session_delete_by_user', ['uuid', 'uuid[]']), [
        w.b.ids.ownerId,
        array([String(real?.id)]),
      ]);
      expect(ended.code, String(ended.message)).toBeNull();
      const after = await rowsOf(
        q,
        'auth_session_by_user',
        ['uuid', 'int4', 'int4'],
        [w.b.ids.ownerId, 200, 0],
      );
      expect(after.map((s) => s.handoff_id)).not.toContain(handoff);
      // No session holds the hand-off now, and it was redeemed seconds ago: still refused.
      expect(
        await refusalOf(
          q,
          'auth_session_insert',
          ['jsonb'],
          [
            sessionRow(w.b.ids.ownerId, w.b.ids.tenantId, {
              ...link,
              expires_at: later(24 * 365 * HOUR),
            }),
          ],
        ),
      ).toBe('AUTH_HANDOFF_MISMATCH');
    });
    // The fixture goes whatever the outcome, so tenant B stays as it was for the last case.
    await attack.finally(() =>
      withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.handoffs where id = $1::uuid', [handoff]),
      ),
    );
  });

  it('CF-6 narrowed: a transaction that began before the hand-off’s session was stored opens no second one (migration 0123)', async () => {
    // Under repeatable read the second caller does not see the first session; the mark on the
    // hand-off refuses it (a serialization failure, or AUTH_HANDOFF_MISMATCH).
    const handoff = await handoffRow({
      userId: w.a.ids.ownerId,
      tenantId: w.a.ids.tenantId,
      usedMinutesAgo: 0,
    });
    const insert = callText('auth_session_insert', ['jsonb']);
    const row = () => sessionRow(w.a.ids.ownerId, w.a.ids.tenantId, { handoff_id: handoff });
    try {
      const second = await withConn('client', 'platform', async (late) => {
        await late.query('begin isolation level repeatable read');
        await late.query('select 1');
        // The first session, committed by another connection after that snapshot.
        const first = await withConn('client', 'platform', (c) => c.query(insert, [row()]));
        expect(first).toHaveLength(1);
        try {
          await late.query(insert, [row()]);
          return 'resolved';
        } catch (error) {
          const e = error as { code?: unknown; message?: unknown };
          return e.code === '40001' ? '40001' : String(e.message);
        } finally {
          await late.query('rollback');
        }
      });
      expect(['40001', 'AUTH_HANDOFF_MISMATCH']).toContain(second);
      const stored = await withConn('migrator', 'platform', (c) =>
        c.query('select id from auth.session where handoff_id = $1::uuid', [handoff]),
      );
      expect(stored).toHaveLength(1);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from auth.session where handoff_id = $1::uuid', [handoff]);
        await c.query('delete from platform.handoffs where id = $1::uuid', [handoff]);
      });
    }
  });

  it('CF-7 recommended: B’s past-due clock and a signup marked paid without a payment (rolled back)', async () => {
    await rolledBack(async (q) => {
      expect(
        (
          await q(callText('billing_set_past_due', ['uuid', 'timestamptz']), [
            w.b.ids.tenantId,
            later(0),
          ])
        ).code,
      ).toBeNull();
      const signupId = newId();
      const created = await rowsOf(
        q,
        'signup_create',
        ['uuid', 'text', 'uuid', 'text', 'text', 'text', 'int4'],
        [
          signupId,
          `cf.${newId().slice(-12)}@example.test`,
          w.b.ids.ownerId,
          'CF',
          `cf${newId().slice(-12)}`,
          'isolation',
          1,
        ],
      );
      expect(created[0]?.status).toBe('started');
      // The trial offers (migration 0642): resolved for any plan and address; an id that is no
      // offer is refused, so the signup keeps no offer.
      expect(
        (
          await q(callText('trial_offer_resolve', ['text', 'text', 'text']), [
            'isolation',
            null,
            w.b.ids.ownerEmail,
          ])
        ).code,
      ).toBeNull();
      expect(
        (await q(callText('signup_set_offer', ['uuid', 'uuid']), [signupId, newId()])).code,
      ).toBe('P0001');
      // The places of an offer (migration 4242): no other signup of this person holds one, nor does this.
      expect(await rowsOf(q, 'signup_offer_mine', ['uuid', 'uuid'], [signupId, newId()])).toEqual(
        [],
      );
      expect(await rowsOf(q, 'signup_offer_release', ['uuid'], [signupId])).toEqual([
        { signup_offer_release: false },
      ]);
      expect(await rowsOf(q, 'signup_place_lost', ['uuid'], [signupId])).toEqual([
        { signup_place_lost: false },
      ]);
      expect(await rowsOf(q, 'signup_offer_close', ['uuid'], [signupId])).toEqual([
        { signup_offer_close: false },
      ]);
      expect(await rowsOf(q, 'signup_offer_undo', ['uuid'], [signupId])).toEqual([
        { signup_offer_undo: false },
      ]);
      expect(
        (
          await q(callText('signup_take_place', ['uuid', 'uuid', 'text']), [
            signupId,
            newId(),
            'cfip',
          ])
        ).code,
      ).toBe('P0001');
      // What a visitor may see of an offer (migration 4200): asked for any id; one that is no offer,
      // here B's signup, is null.
      expect(await rowsOf(q, 'offer_get', ['uuid'], [w.b.ids.signupId])).toEqual([
        { offer_get: null },
      ]);
      // The versions of an offer (migration 4201): the locks of any signup, with no answer; the record
      // types of B's offer, null for B, who pays; and B goes on with no offer, because B pays.
      expect(
        await rowsOf(q, 'offer_family_lock', ['uuid', 'text'], [signupId, 'cf.erp.test']),
      ).toEqual([{ offer_family_lock: '' }]);
      expect(await rowsOf(q, 'tenant_offer_kinds', ['uuid'], [w.b.ids.tenantId])).toEqual([
        { tenant_offer_kinds: null },
      ]);
      const take = [w.b.ids.tenantId, newId()];
      expect((await q(callText('tenant_take_offer', ['uuid', 'uuid']), take)).message).toBe(
        'HAS_SUBSCRIPTION',
      );
      // The plan an offer opens (migration 5986): asked for any plan, address and signup; without an
      // offer bound to them there is no row.
      const none = ['isolation', null, w.b.ids.ownerEmail];
      expect(await rowsOf(q, 'plan_by_offer', ['text', 'text', 'text'], none)).toEqual([]);
      expect(await rowsOf(q, 'signup_plan_by_offer', ['uuid'], [signupId])).toEqual([]);
      // The plan a tenant is on (migration 5988): B's by B's id, its key, status, bounds and features.
      const [ownPlan] = await rowsOf(q, 'tenant_own_plan', ['uuid'], [w.b.ids.tenantId]);
      expect(Object.keys(ownPlan ?? {}).sort()).toEqual([
        'active',
        'features',
        'key',
        'seat_max',
        'seat_min',
      ]);
      // The trial without card (migration 0643): reachable for any signup id; a signup without a
      // card-less offer is not marked, and stays started.
      const [marked] = await rowsOf(q, 'signup_mark_trial', ['uuid', 'text'], [signupId, 'cf-ip']);
      expect(Object.values(marked ?? {})).toEqual([false]);
      const [paid] = await rowsOf(q, 'signup_mark_paid', ['uuid'], [signupId]);
      expect(paid?.status).toBe('paid');
      // What a company paid (migration 4312): a row is stored for B by B's Stripe subscription id;
      // the answer is two counts, and the stored rows cannot be read.
      const sub = `cf-sub-${newId()}`;
      await rowsOf(
        q,
        'auth_subscription_save',
        ['jsonb'],
        [
          JSON.stringify({
            id: newId(),
            plan: 'k1',
            reference_id: w.b.ids.tenantId,
            stripe_subscription_id: sub,
            status: 'active',
            seats: 1,
          }),
        ],
      );
      const invoice = `cf-in-${newId()}`;
      const entry = {
        source: 'invoice',
        source_id: invoice,
        line: 'cf-line',
        invoice,
        subscription: sub,
        amount_minor: 100,
        currency: 'EUR',
        paid_at: '2026-01-02T00:00:00Z',
        period_from: '2026-01-02T00:00:00Z',
        period_to: '2026-02-02T00:00:00Z',
      };
      expect(await rowsOf(q, 'revenue_put', ['jsonb'], [JSON.stringify([entry])])).toEqual([
        { added: 1, unknown: 0 },
      ]);
      expect((await q('select 1 from platform.revenue_entries')).code).toBe('42501');
    });
  });

  it('CF-8 admitted: B’s domains, portal names, website names and stage are read; the switch of every website is read; a hand-off id that is no hand-off names no staff member; the reference rates are read and an empty batch stores nothing', async () => {
    await rolledBack(async (q) => {
      expect((await q(callText('domain_list', ['uuid']), [w.b.ids.tenantId])).code).toBeNull();
      const portalNames = await rowsOf(
        q,
        'portal_domain_request',
        ['uuid', 'text'],
        [w.b.ids.tenantId, null],
      );
      expect(portalNames.map((d) => [d.hostname, d.status])).toEqual([[portalOfB, 'active']]);
      expect(
        (await q(callText('portal_domain_due', ['uuid']), [w.b.ids.tenantId])).code,
      ).toBeNull();
      const siteNames = [[w.b.ids.siteHost, 'active']];
      for (const name of ['site_domain_list', 'site_domain_due']) {
        const names = await rowsOf(q, name, ['uuid'], [w.b.ids.tenantId]);
        expect(
          names.map((d) => [d.hostname, d.status]),
          name,
        ).toEqual(siteNames);
      }
      const copies = await rowsOf(q, 'site_states_of', ['uuid'], [w.b.ids.tenantId]);
      expect(copies.map((s) => [s.site_id, s.status])).toEqual([[w.b.ids.siteId, 'live']]);
      const [websites] = await rowsOf(q, 'site_switch', [], []);
      expect(Object.keys(websites ?? {})).toEqual(['is_on', 'changed_at']);
      expect((await q(callText('email_domains_of', ['uuid']), [w.b.ids.tenantId])).code).toBeNull();
      expect(
        (await q(callText('fx_rates_on', ['text', 'date']), ['ecb', '2026-01-02'])).code,
      ).toBeNull();
      const [stored] = await rowsOf(q, 'fx_rates_put', ['text', 'jsonb'], ['ecb', '[]']);
      expect(Object.values(stored ?? {})).toEqual([0]);
      const [stage] = await rowsOf(q, 'billing_stage', ['uuid'], [w.b.ids.tenantId]);
      expect(stage?.stage).toBe('ok');
      const [state] = await rowsOf(q, 'billing_state', ['uuid'], [w.b.ids.tenantId]);
      expect([state?.state, state?.stage]).toEqual(['active', 'ok']);
      expect((await q(callText('plans_public', []), [])).code).toBeNull();
      expect(await rowsOf(q, 'handoff_staff', ['uuid'], [newId()])).toEqual([]);
      const [design] = await rowsOf(q, 'design_default', [], []);
      expect(Object.values(design ?? {})).toEqual([
        expect.stringMatching(/^[a-z][a-z0-9-]{1,39}$/),
      ]);
      const [assistant] = await rowsOf(q, 'assistant_mode', [], []);
      expect(Object.values(assistant ?? {})).toEqual([
        expect.stringMatching(/^(on|ask_always|read_only|off)$/),
      ]);
      const [catalogue] = await rowsOf(q, 'finder_catalogue_active', [], []);
      expect(Object.keys(catalogue ?? {})).toEqual(['finder_catalogue_active']);
      expect(String(catalogue?.finder_catalogue_active)).toMatch(
        /^(null|20\d{2}-\d{2}-\d{2}\.\d{1,3})$/,
      );
      const [inUse] = await rowsOf(q, 'finder_catalogue_in_use', [], []);
      const { release, index, ...more } = (
        inUse && 'finder_catalogue_in_use' in inUse ? { release: 'none', index: {} } : inUse
      ) as { release: string; index: Record<string, string> };
      expect(more).toEqual({});
      expect(release).toMatch(/^(none|20\d{2}-\d{2}-\d{2}\.\d{1,3})$/);
      for (const [country, hash] of Object.entries(index)) {
        expect(`${country} ${hash}`).toMatch(/^[A-Z]{2} [0-9a-f]{64}$/);
      }
      // With every id of B: none of them is a place, and nothing of the list comes back.
      const [removed] = await rowsOf(
        q,
        'finder_removed',
        ['text[]'],
        [array(Object.values(w.b.ids).filter((id) => typeof id === 'string'))],
      );
      expect(removed).toEqual([]);
    });
  });

  it('CF-8 admitted: the door’s functions answer a number, a time or a yes, never a key, and write platform.door_marks alone; what still counts cannot be cleaned (rolled back)', async () => {
    await rolledBack(async (q) => {
      const key = `cf-door-${newId()}`;
      const count = async (seconds: number) =>
        rowsOf(q, 'door_count', ['text', 'int4'], [key, seconds]);
      const [once] = await count(60);
      expect(Object.keys(once ?? {}).sort()).toEqual(['count', 'expires_at']);
      expect(once?.count).toBe(1);
      // Several at once: the same, with each one's place in the list and never its key.
      const pair = [0, 5].map((max) => [`cf-door-${newId()}`, 60, max]);
      const several = await rowsOf(q, 'door_count_all', ['jsonb'], [JSON.stringify(pair)]);
      expect(several).toEqual([{ place: 1, count: 1, expires_at: expect.anything() }]);
      const ticket = newId();
      const use = () => rowsOf(q, 'door_use', ['uuid', 'timestamptz'], [ticket, later(HOUR)]);
      expect(await use()).toEqual([{ door_use: true }]);
      // Whatever a caller cleans, a live counter keeps its count and a used ticket stays used.
      const [cleaned] = await rowsOf(q, 'door_clean', ['int4'], [10_000]);
      expect(Object.keys(cleaned ?? {})).toEqual(['door_clean']);
      expect(typeof cleaned?.door_clean).toBe('number');
      expect((await count(1))[0]).toEqual({ count: 2, expires_at: once?.expires_at });
      expect(await use()).toEqual([{ door_use: false }]);
      const wrote = await q(
        `select schemaname::text || '.' || relname::text as t from pg_stat_xact_user_tables
          where n_tup_ins + n_tup_upd + n_tup_del > 0`,
      );
      expect(wrote.rows).toEqual([{ t: 'platform.door_marks' }]);
      for (const text of [
        'select 1 from platform.door_marks',
        'select count(*) from platform.door_marks',
        `insert into platform.door_marks values ('${key}', 0, now())`,
        `update platform.door_marks set count = 0 where key = '${key}'`,
        'delete from platform.door_marks',
        'truncate platform.door_marks',
      ]) {
        expect((await q(text)).code, text).toBe('42501');
      }
    });
  });

  it('CF-8 admitted: personal_switch answers one row of four booleans, and neither the reason nor the staff id', async () => {
    await rolledBack(async (q) => {
      const rows = await rowsOf(q, 'personal_switch', [], []);
      const yesOrNo = expect.any(Boolean);
      expect(rows).toEqual([{ layout: yesOrNo, fields: yesOrNo, pages: yesOrNo, share: yesOrNo }]);
    });
  });

  it('CF-10 admitted: with B’s owner id, its devices are read without a token, a passkey and a password hash are inserted and its sessions ended; a policy dry run on B changes nothing (rolled back)', async () => {
    await rolledBack(async (q) => {
      const devices = await rowsOf(q, 'signin_sessions_of_user', ['uuid'], [w.b.ids.ownerId]);
      expect(devices.length).toBeGreaterThan(0);
      for (const d of devices) expect(Object.keys(d)).not.toContain('token');
      expect(JSON.stringify(devices)).not.toContain(w.b.ids.sessionToken);
      const [passkey] = await rowsOf(
        q,
        'auth_passkey_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id: newId(),
            user_id: w.b.ids.ownerId,
            public_key: 'cf',
            credential_id: `cf-${newId()}`,
            counter: 0,
            device_type: 'singleDevice',
            backed_up: false,
          }),
        ],
      );
      expect(passkey?.user_id).toBe(w.b.ids.ownerId);
      const [account] = await rowsOf(
        q,
        'auth_account_insert',
        ['jsonb'],
        [
          JSON.stringify({
            id: newId(),
            account_id: w.b.ids.ownerId,
            provider_id: 'credential',
            user_id: w.b.ids.ownerId,
            password: 'cf-hash',
            access_token: 'cf-token',
          }),
        ],
      );
      expect([account?.password, account?.access_token]).toEqual(['cf-hash', null]);
      // Another provider, and with it a place to keep a token, stays closed.
      expect(
        await refusalOf(
          q,
          'auth_account_insert',
          ['jsonb'],
          [
            JSON.stringify({
              id: newId(),
              account_id: 'cf',
              provider_id: 'github',
              user_id: w.b.ids.ownerId,
            }),
          ],
        ),
      ).toBe('AUTH_PROVIDER_NOT_ALLOWED');
      const [dry] = await rowsOf(
        q,
        'signin_sessions_apply_policy',
        ['uuid', 'text[]', 'bool', 'int4', 'int4', 'int4', 'text', 'bool'],
        [w.b.ids.tenantId, '{passkey}', true, 900, null, 3600, null, true],
      );
      expect(Number(dry?.signin_sessions_apply_policy)).toBeGreaterThan(0);
      const [ended] = await rowsOf(
        q,
        'signin_sessions_end_others',
        ['uuid', 'text'],
        [w.b.ids.ownerId, null],
      );
      expect(Number(ended?.signin_sessions_end_others)).toBeGreaterThan(0);
      expect(await rowsOf(q, 'signin_sessions_of_user', ['uuid'], [w.b.ids.ownerId])).toEqual([]);
    });
  });

  it('CF-TS6A-1 admitted: the registry lists the databases and no credential; database_endpoint answers erp_client its own sealed row only', async () => {
    // A retired database of this run with a sealed row of the client and of the admin, written
    // as erp_migrator and removed at the end (a retired row takes no tenant and is not listed).
    const db = `cf${newId().replaceAll('-', '').slice(-16)}`;
    const seal = (role: string) => `v1.cf.${role}.${randomBytes(6).toString('hex')}`;
    const sealed = { client: seal('client'), admin: seal('admin') };
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        "insert into platform.databases (id, region, state, accepts_new) values ($1, 'eu', 'retired', false)",
        [db],
      );
      await c.query(
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ($1, 'client', $2, 'cf'), ($1, 'admin', $3, 'cf')`,
        [db, sealed.client, sealed.admin],
      );
    });
    try {
      await rolledBack(async (q) => {
        const listed = await rowsOf(q, 'databases_list', [], []);
        expect(listed.map((r) => r.id)).toContain('main');
        expect(listed.map((r) => r.id)).not.toContain(db);
        for (const r of listed) {
          expect(Object.keys(r).sort()).toEqual(
            ['accepts_new', 'host', 'id', 'kind', 'region', 'state', 'touched_at'].sort(),
          );
        }
        const [own] = await rowsOf(q, 'database_endpoint', ['text'], [db]);
        expect(Object.values(own ?? {})).toEqual([sealed.client]);
        const [none] = await rowsOf(q, 'database_endpoint', ['text'], [`${db}x`]);
        expect(Object.values(none ?? {})).toEqual([null]);
        // The region is all that is told of a retired database; nothing of an unknown one.
        expect(await rowsOf(q, 'database_region', ['text'], [db])).toEqual([
          { database_region: 'eu' },
        ]);
        expect(await rowsOf(q, 'database_region', ['text'], [`${db}x`])).toEqual([
          { database_region: null },
        ]);
        expect((await q('select * from platform.database_credentials')).code).toBe('42501');
      });
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        await c.query('delete from platform.database_credentials where database_id = $1', [db]);
        await c.query('delete from platform.databases where id = $1', [db]);
      });
    }
  });

  it('CF-9 closed: no table of auth, platform or staff, no staff-only function, no other role, no session token', async () => {
    await rolledBack(async (q) => {
      for (const text of [
        'select * from auth."user"',
        'select * from auth.session',
        'select * from auth.member',
        'select * from platform.tenants',
        'select * from platform.handoffs',
        'select * from platform.signups',
        'select * from platform.design_settings',
        'select * from platform.assistant_switch',
        'select * from platform.personal_switch',
        'select * from staff."user"',
        `update auth.session set expires_at = now() where tenant_id = '${w.b.ids.tenantId}'`,
        `select platform_api.branding_set('${w.b.ids.tenantId}'::uuid, '{}'::jsonb)`,
        `select platform_api.signup_create_staff(gen_random_uuid(), 'x@example.test', null, 'x',
           'cfstaff', 'isolation', 1)`,
        'set role erp_migrator',
        'create function platform_api.cf_probe() returns int language sql as $$ select 1 $$',
      ]) {
        expect((await q(text)).code, text).toBe('42501');
      }
      // A session token is reached only by itself: B's token by a guess of it, nothing.
      expect(await rowsOf(q, 'auth_session_by_token', ['text'], ['%'])).toEqual([]);
      expect(await rowsOf(q, 'handoff_redeem', ['text'], [sha256(newId())])).toEqual([]);
    });
    // `tenant_fn` is created by the tenant migrations only: one database in the default layout,
    // the tenant databases (not the platform one) under split. The probe runs on each database of
    // the run that holds it and is refused there; which case applies is read from the database.
    const purge = `select tenant_fn.purge_tenant('${w.b.ids.tenantId}'::uuid)`;
    const holds = "select 1 from pg_catalog.pg_namespace where nspname = 'tenant_fn'";
    const refused: string[] = [];
    await rolledBack(async (q) => {
      const held = (await q(holds)).rows.length > 0;
      const { code } = await q(purge);
      // Without the schema the platform database cannot reach the function at all.
      expect(code, `platform: ${purge}`).toBe(held ? '42501' : '3F000');
      if (held) refused.push('platform');
    });
    // Each tenant database of the run: `tenant`, and `tenant:b` under split.
    for (const { target } of tenantDatabases()) {
      await withConn('client', target, async (c) => {
        const held = (await c.query(holds)).length > 0;
        expect(held, `${target} holds tenant_fn`).toBe(true);
        await c.query('begin');
        try {
          await c.query(purge);
          expect.unreachable(`${target}: ${purge} ran`);
        } catch (error) {
          expect(String((error as { code?: unknown }).code ?? error), `${target}: ${purge}`).toBe(
            '42501',
          );
          refused.push(target);
        } finally {
          await c.query('rollback');
        }
      });
    }
    expect(refused.length, 'databases that refused purge_tenant').toBeGreaterThan(0);
  });

  it('CF-9: after the chain, nothing of tenant B changed', async () => {
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
