-- Managed advertising accounts of a tenant (track TADM, autobuild/specs/TADM/SPEC.md Q41.1201,
-- docs/design/part-41.md section 7): what the customer is called at a platform, the request for an
-- account on each platform, the last look at the money of a TikTok account, and every deposit.
--
-- No foreign key and no name of another track's table: `account_id` is made with the request and
-- the account's own row comes later (as `connection_id` in 3740). Amounts are whole minor units;
-- the currency of an account never changes and stands on the deposit and on the account.
--
-- Clocks. Every instant is given by the code from the decision clock (`adsNow()`), never by the
-- database, but `created_at` and `updated_at`, which are the database's and decide nothing.
-- The rules are code (packages/server/src/advertising/managed/); the checks here only refuse a row
-- that contradicts itself.

-- The customer's data, saved once and used for every platform. A null member is not saved here:
-- the code then asks the next source (Q41.1215).
create table tenant.ads_advertisers (
  tenant_id uuid not null,
  -- Set by the tenant or by staff, each member alone.
  legal_name text,
  country text,
  street text,
  city text,
  region text,
  postal_code text,
  phone text,
  website_url text,
  time_zone text,
  trade text,
  -- Which source each member came from: { member: source }. Set with the member.
  sources jsonb not null default '{}',
  -- Who said that the data is right, and when. Decision clock.
  confirmed_by uuid,
  confirmed_at timestamptz,
  -- The held trade that staff allowed for this tenant; another trade is checked again (Q41.1216).
  trade_allowed text,
  -- Since when the provider of the wanted platforms answers null; null: it answered (Q41.1217). Set
  -- and cleared by the job of the accounts, decision clock.
  no_answer_since timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_advertisers_legal_name_length check (char_length(legal_name) between 1 and 200),
  constraint ads_advertisers_country_check check (country ~ '^[A-Z]{2}$'),
  constraint ads_advertisers_street_length check (char_length(street) between 1 and 200),
  constraint ads_advertisers_city_length check (char_length(city) between 1 and 120),
  constraint ads_advertisers_region_length check (char_length(region) between 1 and 120),
  constraint ads_advertisers_postal_code_length check (char_length(postal_code) between 1 and 20),
  constraint ads_advertisers_phone_length check (char_length(phone) between 1 and 40),
  constraint ads_advertisers_website_url_length
    check (char_length(website_url) between 1 and 2048),
  constraint ads_advertisers_time_zone_length check (char_length(time_zone) between 1 and 64),
  constraint ads_advertisers_trade_length check (char_length(trade) between 1 and 60),
  constraint ads_advertisers_trade_allowed_length
    check (char_length(trade_allowed) between 1 and 60),
  constraint ads_advertisers_sources_check
    check (jsonb_typeof(sources) = 'object' and octet_length(sources::text) <= 16384),
  constraint ads_advertisers_sources_known check (not jsonb_path_exists(sources,
    'strict $.* ? (@.type() != "string" || !(@ == "tenant" || @ == "entity" || @ == "stripe"
      || @ == "knowledge" || @ == "staff"))', '{}', true)),
  constraint ads_advertisers_version_min check (version >= 1)
);
select tenant_fn.protect('tenant.ads_advertisers');

-- The request for one account of one platform. One row for each platform: a later round writes over
-- it with a new marker and a new account (`beginAgain`).
create table tenant.ads_account_requests (
  tenant_id uuid not null,
  platform text not null,
  round smallint not null default 1,
  -- Our id of the account, made with the request, before the account's own row exists.
  account_id uuid not null,
  -- Stands in the account's name at the platform; the same for every attempt of a round.
  marker text not null,
  -- Set by the transitions of a request only (Q41.1220).
  state text not null,
  -- Why it waits, and since when it waits for this very reason. Set by the transition, decision
  -- clock. The list of reasons is code; here only their form is checked.
  reason text,
  reason_since timestamptz,
  wanted_by text not null,
  -- Set by the claim: how often it was sent in this round, and when last (decision clock).
  attempt smallint not null default 0,
  sent_at timestamptz,
  -- Set by the read-back, each from the decision clock: complete reads that found nothing, the
  -- last complete one, the last look of any kind, and the seconds in which looking was not allowed.
  missing_reads smallint not null default 0,
  last_complete_at timestamptz,
  looked_at timestamptz,
  paused_seconds int not null default 0,
  -- What was sent, and the last error (codes). Set by the claim and by the record of the answer.
  advertiser jsonb,
  error jsonb,
  -- The platform's ids. Set by the record of the answer, by the read-back or by staff.
  external_id text,
  parent_external_id text,
  made_how text,
  -- Staff make the account themselves: the machine keeps off.
  hold boolean not null default false,
  -- The Page or organisation. One function sets, replaces and clears it with everything below but
  -- `identity_wanted`; without an identity only `identity_changed_at` may stand.
  identity_id text,
  identity_state text not null default 'none',
  identity_proof text,
  -- The Page that was named while its route was refused, or the one of the round before: id, name,
  -- proof and instant (decision clock). Set by the taker of identities and by a new round.
  identity_wanted jsonb,
  -- Set by the job when this round asked for access, and by the first of two reads that said
  -- `none`. Decision clock.
  identity_asked_at timestamptz,
  identity_none_at timestamptz,
  -- The proof that the Page is still theirs (Q41.1234), set by the job. The instant of a sign-in
  -- proof is when its list was asked for; that of staff, when they answered. Decision clock.
  identity_proved_from timestamptz,
  identity_signed_from timestamptz,
  identity_signed_at timestamptz,
  identity_staff_at timestamptz,
  identity_missing_at timestamptz,
  identity_changed_at timestamptz,
  -- The connection that listed the Page last, and until when one caller reads the list for all.
  -- Set by whoever reads the list, decision clock.
  identity_signed_by uuid,
  identity_lease_until timestamptz,
  -- When the customer last asked for a fresh look at our access: about the platform, not about one
  -- Page, so a new round and another Page keep it. Set by the store of the identities, decision clock.
  look_asked_at timestamptz,
  -- When our access to this Page was last read whole, whatever the answer was. Set by the same store,
  -- decision clock; an unreadable answer leaves it as it is.
  identity_looked_at timestamptz,
  -- Set when staff end the task for the payment or for the extra step. Decision clock.
  billing_ready_at timestamptz,
  extra_ready_at timestamptz,
  -- Set by the job that reads the new account: its first read. Decision clock.
  first_read_at timestamptz,
  -- When the job looks at this row again. Set by every job that touches it, decision clock.
  next_at timestamptz,
  -- Set by the transitions to `made`, `open` and `leaving`. Decision clock.
  made_at timestamptz,
  opened_at timestamptz,
  leave_at timestamptz,
  -- Set while the account is closed: since when closing was tried, and when the platform's own way
  -- was sent; null: it was not sent, and the leaving can be cancelled. Decision clock.
  close_tried_since timestamptz,
  close_sent_at timestamptz,
  -- Set by the choice of platforms; null: not passed over. Decision clock.
  passed_over_at timestamptz,
  -- Set when staff or a refusal ended it; only a wish for the account clears it. Decision clock.
  barred_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, platform),
  constraint ads_account_requests_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin')),
  constraint ads_account_requests_round_min check (round >= 1),
  constraint ads_account_requests_marker_pattern check (marker ~ '^[a-z2-7]{12}$'),
  constraint ads_account_requests_state_check check (state in ('waiting', 'ready', 'sending',
    'unknown', 'made', 'open', 'refused', 'leaving', 'left')),
  constraint ads_account_requests_reason_waiting check ((state = 'waiting') = (reason is not null)),
  constraint ads_account_requests_reason_pattern check (reason ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint ads_account_requests_reason_dated check (reason is null or reason_since is not null),
  constraint ads_account_requests_wanted_by_check check (wanted_by in ('choice', 'asked')),
  constraint ads_account_requests_sent_check
    check (state not in ('sending', 'unknown') or sent_at is not null),
  constraint ads_account_requests_made_check
    check (state not in ('made', 'open') or external_id is not null),
  constraint ads_account_requests_counts_min
    check (attempt >= 0 and missing_reads >= 0 and paused_seconds >= 0),
  constraint ads_account_requests_advertiser_check
    check (jsonb_typeof(advertiser) = 'object' and octet_length(advertiser::text) <= 16384),
  constraint ads_account_requests_error_check
    check (jsonb_typeof(error) = 'object' and octet_length(error::text) <= 16384),
  constraint ads_account_requests_external_id_length
    check (char_length(external_id) between 1 and 100),
  constraint ads_account_requests_parent_id_length
    check (char_length(parent_external_id) between 1 and 100),
  constraint ads_account_requests_made_how_check check (made_how in ('api', 'hand')),
  constraint ads_account_requests_identity_id_length
    check (char_length(identity_id) between 1 and 100),
  constraint ads_account_requests_identity_state_check
    check (identity_state in ('none', 'asked', 'granted')),
  constraint ads_account_requests_identity_proof_check
    check (identity_proof in ('signed_in', 'staff')),
  constraint ads_account_requests_identity_wanted_check check (
    jsonb_typeof(identity_wanted) = 'object' and octet_length(identity_wanted::text) <= 16384),
  constraint ads_account_requests_identity_absent check (identity_id is not null or (
    identity_state = 'none'
    and num_nonnulls(identity_proof, identity_asked_at, identity_none_at, identity_proved_from,
      identity_signed_from, identity_signed_at, identity_staff_at, identity_missing_at,
      identity_signed_by, identity_lease_until, identity_looked_at) = 0)),
  constraint ads_account_requests_identity_signed_check check (
    (identity_signed_from is null) = (identity_signed_at is null)
    and (identity_signed_from is null or identity_signed_from <= identity_signed_at)),
  -- An endless instant would hold the next look back for ever, or call one fresh for ever.
  constraint ads_account_requests_looks_finite
    check (isfinite(look_asked_at) and isfinite(identity_looked_at))
);
-- What the job looks at next.
create index ads_account_requests_next_idx
  on tenant.ads_account_requests (tenant_id, state, next_at);
select tenant_fn.protect('tenant.ads_account_requests');

-- The last look at the money of one TikTok account. It belongs to the account, so a new round with
-- its new account never touches it. Written by the store of the deposits only.
create table tenant.ads_balances (
  tenant_id uuid not null,
  account_id uuid not null,
  -- The balance as TikTok gave it (it can be below 0), and when it was ASKED FOR. Decision clock.
  balance_minor bigint,
  balance_read_at timestamptz,
  -- The third count of what was put in: known spending plus balance at the last reading, plus what
  -- was claimed since, less what came back since. Null: never read, or left out (Q41.1243).
  seen_minor bigint,
  -- The room TikTok names with the balance; null: it does not say.
  min_in_minor bigint,
  max_back_minor bigint,
  -- Put in less balance at the last reading, and the same at the last reading before `base_month`
  -- began (Q41.1240). The month is one of the account's zone.
  out_minor bigint,
  base_month text,
  base_minor bigint,
  -- The start of the last complete read of the list of transfers, and of the last one that went
  -- back 35 days. Decision clock.
  transfers_read_at timestamptz,
  transfers_long_read_at timestamptz,
  -- Since when a wanted amount is below the smallest, and since when money back is wanted. Set and
  -- cleared by the job of the deposits, decision clock.
  small_since timestamptz,
  back_since timestamptz,
  -- Staff asked for money back while another deposit may be open; a null amount means all. Set by
  -- the staff procedure, cleared by the claim. Decision clock.
  back_asked_at timestamptz,
  back_asked_minor bigint,
  -- The last reading of each of the newest days, from which a write-off follows: an array of
  -- { day, askedAt, balanceMinor }, the day in the account's zone. Set with every reading, `askedAt`
  -- from the decision clock when it was ASKED FOR. How many are kept, and in which order, is code.
  readings jsonb not null default '[]',
  -- Since when the balance cannot be read, when staff said that they closed the account by hand,
  -- and when it was closed. Set by the reading, the staff procedure and the closing; decision clock.
  unreadable_since timestamptz,
  closed_by_hand_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, account_id),
  constraint ads_balances_balance_dated
    check ((balance_minor is null) = (balance_read_at is null)),
  constraint ads_balances_room_min check (min_in_minor >= 0 and max_back_minor >= 0),
  constraint ads_balances_base_month_pattern check (base_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  constraint ads_balances_base_dated check (base_minor is null or base_month is not null),
  constraint ads_balances_back_asked_check
    check (back_asked_minor is null or (back_asked_minor > 0 and back_asked_at is not null)),
  constraint ads_balances_readings_check
    check (jsonb_typeof(readings) = 'array' and octet_length(readings::text) <= 4096),
  -- Each entry is an object (strict: lax would look into an array for one), and has the three members
  -- in their form (lax: a missing one is a wrong one). Further members are let through.
  constraint ads_balances_readings_known check (
    not jsonb_path_exists(readings, 'strict $[*].type() ? (@ != "object")', '{}', true)
    and not jsonb_path_exists(readings, '$[*] ? (!(
      @.day.type() == "string" && @.day like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
      && @.askedAt.type() == "string" && @.askedAt like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$"
      && @.balanceMinor.type() == "number" && @.balanceMinor.floor() == @.balanceMinor))'))
);
select tenant_fn.protect('tenant.ads_balances');

-- Every movement of money between our Business Center and a TikTok account. What may still be sent
-- is counted from these rows, so none is ever deleted by the application.
create table tenant.ads_deposits (
  tenant_id uuid not null,
  id uuid not null,
  account_id uuid not null,
  -- Above 0 is money in, below 0 money back. Set by the claim, or from an entry of TikTok's list.
  delta_minor bigint not null,
  -- TikTok's own amount, tax included; null until the entry was found in the list.
  moved_minor bigint,
  -- TikTok's own amount without tax: what counts as put in. Set from the entry by the matching of the
  -- list, together with `moved_minor` and `transaction_id`; null until then.
  net_minor bigint,
  currency text not null,
  cause text not null,
  -- Set by the job, by the matching of the list and by staff who settle a doubt.
  state text not null,
  -- Set by the claim, before the call: the platform's key against repeats, the instant (decision
  -- clock) and the balance read before. For `outside` nothing was sent: there `sent_at` is the time
  -- TikTok's entry carries, set with the row.
  request_id text,
  sent_at timestamptz,
  balance_minor bigint,
  -- The highest (money in) or lowest (money back) balance read since `sent_at`. Set by each reading.
  balance_since_minor bigint,
  -- TikTok's id of the movement. Set by the matching of the list.
  transaction_id text,
  -- `answer`: the platform said no; `silence`: nothing was found; `staff`: they settled it.
  failed_how text,
  -- Set with `done` and `failed`. Decision clock.
  ended_at timestamptz,
  -- False: TikTok does not say that this movement of its list is a transfer; staff settle it.
  is_transfer boolean not null default true,
  -- Set while it is in doubt, each from the decision clock: complete reads that did not find it,
  -- the last complete one, the last look, the seconds in which looking was not allowed.
  reads smallint not null default 0,
  last_complete_at timestamptz,
  looked_at timestamptz,
  paused_seconds int not null default 0,
  next_at timestamptz,
  -- The last error (codes), and the note of staff, which never leaves the staff side.
  error jsonb,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_deposits_delta_check check (delta_minor <> 0),
  constraint ads_deposits_moved_sign check (sign(moved_minor) = sign(delta_minor)),
  -- A null `moved_minor` would let any amount pass the range.
  constraint ads_deposits_net_found
    check (net_minor is null or num_nulls(moved_minor, transaction_id) = 0),
  constraint ads_deposits_net_range check (case
    when delta_minor > 0 then net_minor between 1 and moved_minor
    else net_minor between moved_minor and -1 end),
  constraint ads_deposits_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_deposits_cause_check check (cause in ('top_up', 'lower', 'idle', 'stopped',
    'leaving', 'staff', 'outside', 'loss')),
  constraint ads_deposits_cause_direction check (case
    when cause = 'top_up' then delta_minor > 0
    when cause in ('lower', 'idle', 'stopped', 'leaving', 'staff') then delta_minor < 0
    else true end),
  constraint ads_deposits_state_check
    check (state in ('ready', 'sending', 'unknown', 'done', 'failed')),
  -- Also when it ended as done or in silence: an entry of the list is matched to a row by `sent_at`,
  -- so without it the same money would be written once more as `outside`.
  constraint ads_deposits_sent_check check (cause in ('outside', 'loss')
    or (state not in ('sending', 'unknown', 'done') and failed_how is distinct from 'silence')
    or num_nulls(request_id, sent_at, balance_minor) = 0),
  constraint ads_deposits_loss_done check (cause <> 'loss' or state = 'done'),
  constraint ads_deposits_outside_ended
    check (cause <> 'outside' or state in ('done', 'failed')),
  -- It is known again by its entry's id only: without it each read would write it anew.
  constraint ads_deposits_outside_entry check (cause <> 'outside' or transaction_id is not null),
  -- Without the time of its entry no dated reading would count its money.
  constraint ads_deposits_outside_dated check (cause <> 'outside' or sent_at is not null),
  constraint ads_deposits_transfer_check check (is_transfer or cause = 'outside'),
  constraint ads_deposits_failed_how_check check (failed_how in ('answer', 'silence', 'staff')),
  constraint ads_deposits_failed_check check ((state = 'failed') = (failed_how is not null)),
  constraint ads_deposits_ended_check
    check ((state in ('done', 'failed')) = (ended_at is not null)),
  constraint ads_deposits_request_id_length check (char_length(request_id) between 1 and 64),
  constraint ads_deposits_transaction_id_length
    check (char_length(transaction_id) between 1 and 100),
  constraint ads_deposits_counts_min check (reads >= 0 and paused_seconds >= 0),
  constraint ads_deposits_error_check
    check (jsonb_typeof(error) = 'object' and octet_length(error::text) <= 16384),
  constraint ads_deposits_note_length check (char_length(note) <= 500)
);
-- One open deposit for each account: the claim of a second one fails here, whatever the code does.
create unique index ads_deposits_open_key on tenant.ads_deposits (tenant_id, account_id)
  where state in ('ready', 'sending', 'unknown');
-- An entry of TikTok's list belongs to one row.
create unique index ads_deposits_transaction_key
  on tenant.ads_deposits (tenant_id, account_id, transaction_id) where transaction_id is not null;
create index ads_deposits_next_idx on tenant.ads_deposits (tenant_id, state, next_at);
create index ads_deposits_sent_idx on tenant.ads_deposits (tenant_id, account_id, sent_at);
select tenant_fn.protect('tenant.ads_deposits');
revoke delete on tenant.ads_deposits from erp_client, erp_admin;
