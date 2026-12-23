-- The staff side of advertising (track TADO, Q41.1901): seven platform tables. Additive. Its
-- foreign keys go to platform.tenants alone, so it stands whether or not 4100 to 4122 are applied.
-- erp_admin gets its verbs from the default privileges of 0001; erp_client gets nothing.
--   ads_overview            one row per tenant: the summary the staff pass rewrites.
--   ads_overview_platforms  the same per platform and origin of the account.
--   ads_change_index        codes, times and ids of a tenant's changes, for one list over all.
--   ads_quota_slots         requests per platform and 10 minutes.
--   ads_platform_facts      what staff know of a platform: version end, daily limit.
--   ads_overview_state      one row: the switch of the pass and when a walk last began.
--   ads_stop_checks         what the last reading saw that matters for a stop.
-- The four that name a tenant go with it (on delete cascade).
-- Null is "not known" and never 0. No name, text, platform message or credential stands here
-- (Q41.1904): every text column is a closed list or a code, but for the reason and the note that
-- staff write about a platform. Codes of other tracks are checked to their form only.

create table platform.ads_overview (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  refreshed_at timestamptz,
  state text check (state in ('off', 'starting', 'on', 'stopping')),
  stopped_by text check (stopped_by in ('tenant', 'staff')),
  mode text check (mode ~ '^[a-z][a-z0-9_]{0,59}$'),
  currency char(3) check (currency ~ '^[A-Z]{3}$'),
  budget_minor bigint check (budget_minor >= 0),
  ceiling_minor bigint check (ceiling_minor >= 0),
  ceiling_default boolean,
  spent_minor bigint check (spent_minor >= 0),
  unlisted_minor bigint check (unlisted_minor >= 0),
  funds_left_minor bigint check (funds_left_minor >= 0),
  share_minor bigint check (share_minor >= 0),
  budget_usd_cents bigint check (budget_usd_cents >= 0),
  spent_usd_cents bigint check (spent_usd_cents >= 0),
  worst_usd_cents bigint check (worst_usd_cents >= 0),
  managed int check (managed >= 0),
  connected int check (connected >= 0),
  campaigns int check (campaigns >= 0),
  proposed int check (proposed >= 0),
  in_doubt int check (in_doubt >= 0),
  failed_day int check (failed_day >= 0),
  open_tasks int check (open_tasks >= 0),
  tests_running int check (tests_running >= 0),
  figures_through date,
  health text check (health in ('ok', 'watch', 'bad')),
  -- The order of the sort "health": worst first, a tenant that does not advertise last.
  health_rank smallint generated always as (
    case health when 'bad' then 0 when 'watch' then 1 when 'ok' then 2 else 3 end
  ) stored,
  -- An array of codes and nothing else: "strict" keeps a nested array from being looked into, the
  -- last argument makes a value that is no array a plain refusal.
  reasons jsonb not null default '[]' check (
    jsonb_typeof(reasons) = 'array'
    and not jsonb_path_exists(
      reasons,
      'strict $[*] ? (!(@.type() == "string" && @ like_regex "^[a-z][a-z0-9_]{0,59}$"))',
      '{}', true)
  ),
  index_at timestamptz,
  index_id uuid,
  off_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Sorts and cursors use the same expressions, so a null stands at the end and pages compare as rows.
create index ads_overview_worst_idx
  on platform.ads_overview (coalesce(worst_usd_cents, -1) desc, tenant_id desc);
create index ads_overview_spent_idx
  on platform.ads_overview (coalesce(spent_usd_cents, -1) desc, tenant_id desc);
create index ads_overview_health_idx on platform.ads_overview (health_rank, tenant_id);

create table platform.ads_overview_platforms (
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  platform text not null
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  origin text not null check (origin in ('managed', 'connected')),
  accounts int not null check (accounts >= 0),
  paused int not null check (paused >= 0),
  campaigns int not null check (campaigns >= 0),
  spent_usd_cents bigint check (spent_usd_cents >= 0),
  figures_through date,
  stop_causes jsonb not null default '[]' check (
    jsonb_typeof(stop_causes) = 'array'
    and not jsonb_path_exists(
      stop_causes,
      'strict $[*] ? (!(@.type() == "string" && @ like_regex "^[a-z][a-z0-9_]{0,59}$"))',
      '{}', true)
  ),
  read_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, platform, origin)
);
create index ads_overview_platforms_platform_idx
  on platform.ads_overview_platforms (platform, tenant_id);

create table platform.ads_change_index (
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  change_id uuid not null,
  account_id uuid,
  platform text not null
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  kind text not null check (kind ~ '^[a-z][a-z0-9_]{0,59}$'),
  basis text check (basis ~ '^[a-z][a-z0-9_]{0,59}$'),
  reason text check (reason ~ '^[a-z][a-z0-9_]{0,59}$'),
  state text not null check (state ~ '^[a-z][a-z0-9_]{0,59}$'),
  wait_reason text check (wait_reason ~ '^[a-z][a-z0-9_]{0,59}$'),
  raising boolean not null,
  -- WireErrorClass of the wire packages, and `other` for what does not fit.
  error_class text check (error_class in (
    'auth', 'permission', 'rate', 'quota', 'policy', 'billing', 'invalid', 'notFound', 'conflict',
    'transient', 'unknown', 'other'
  )),
  -- The outer form only; the closed form per platform is code (Q41.1910).
  error_code text check (error_code ~ '^[A-Za-z0-9_.:/-]{1,100}$'),
  undo_of uuid,
  made_at timestamptz not null,
  moved_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, change_id)
);
create index ads_change_index_made_idx
  on platform.ads_change_index (made_at desc, tenant_id desc, change_id desc);
create index ads_change_index_platform_idx
  on platform.ads_change_index (platform, made_at desc, tenant_id desc, change_id desc);
create index ads_change_index_state_idx
  on platform.ads_change_index (state, made_at desc, tenant_id desc, change_id desc);
create index ads_change_index_platform_state_idx
  on platform.ads_change_index (platform, state, made_at desc, tenant_id desc, change_id desc);
-- The second reading of a tenant's open changes, the longest unread first (Q41.1910).
create index ads_change_index_open_idx on platform.ads_change_index (tenant_id, updated_at)
  where state in ('proposed', 'waiting', 'ready', 'sending', 'unknown');

create table platform.ads_quota_slots (
  platform text not null
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  slot timestamptz not null,
  used bigint not null check (used >= 0),
  peak int not null check (peak >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, slot)
);

create table platform.ads_platform_facts (
  platform text primary key
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  version_ends_on date,
  version_for text check (version_for ~ '^[A-Za-z0-9._-]{1,40}$'),
  version_checked_at timestamptz,
  daily_limit bigint check (daily_limit >= 0),
  set_by uuid,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- What a platform allows in 24 hours: Google's Basic access; the others name no number (Q41.1930).
insert into platform.ads_platform_facts (platform, daily_limit) values
  ('google', 15000),
  ('meta', null),
  ('microsoft', null),
  ('tiktok', null),
  ('linkedin', null);

create table platform.ads_overview_state (
  id smallint primary key check (id = 1),
  off_at timestamptz,
  off_by uuid,
  reason text check (char_length(reason) <= 500),
  on_since timestamptz,
  last_walk_began_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into platform.ads_overview_state (id) values (1);

create table platform.ads_stop_checks (
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  platform text not null
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  read_at timestamptz,
  structure_at timestamptz,
  open_accounts int check (open_accounts >= 0),
  campaigns int check (campaigns >= 0),
  in_flight int check (in_flight >= 0),
  quiet_since timestamptz,
  key_off boolean,
  problem text check (problem in ('unreadable', 'slow')),
  tried_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, platform)
);
create index ads_stop_checks_tried_idx on platform.ads_stop_checks (platform, tried_at);
