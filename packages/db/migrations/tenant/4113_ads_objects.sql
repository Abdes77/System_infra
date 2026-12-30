-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1111 and
-- Q41.1115): our copy of what exists at a platform (`ads_objects`), the highest budget each object
-- had on each day (`ads_budget_days`), and what was found or uploaded there (`ads_assets`). Money
-- is whole minor units of the account's currency. No foreign key (Q41.1111): ids inside the tenant
-- are checked in code under the tenant's lock. `updated_at` is set by the writer.
create table tenant.ads_objects (
  tenant_id uuid not null,
  id uuid not null,
  -- The platform is the account's: it is not stored a second time here.
  account_id uuid not null,
  kind text not null,
  external_id text not null,
  parent_id uuid,
  -- Not unique: a copy a person made carries our marker, too.
  marker text,
  -- Made by us. Always given by the writer: forgotten, a stop would pass our own campaign by.
  ours boolean not null,
  plan_id uuid,
  -- The whole path: `c1`, `c1/g1`, `c1/g1/a1`, for a keyword `c1/g1/<match>:<text>`.
  plan_key text,
  status text not null,
  review text not null default 'unknown',
  review_reasons jsonb not null default '[]',
  -- Null: no budget of that kind here, or one nobody could read.
  daily_minor bigint,
  lifetime_minor bigint,
  shared_budget_id text,
  -- The last day at the platform, and the last day of the launched plan (set by launch and record).
  end_day date,
  plan_last_day date,
  -- The last change of the budget or the status, the highest budget before it, and whether it
  -- moved the end day: from `itemAfter` of the kernel only.
  budget_since date,
  budget_previous_max bigint,
  end_day_moved boolean not null default false,
  -- The instants of the budget edits of the last 24 hours.
  edits jsonb not null default '[]',
  -- Who paused it last; null: nobody, or it was started since.
  paused_by text,
  final_url text,
  content_hash text,
  data jsonb not null default '{}',
  first_seen_at timestamptz not null,
  -- Null: in no list yet.
  seen_at timestamptz,
  -- When a change of ours was last recorded.
  changed_at timestamptz,
  -- Set: we cannot vouch that it is paused, so it counts as active.
  unconfirmed_since timestamptz,
  -- The day of the last alarm about a budget nobody can read.
  budget_alarm_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_objects_external_key unique (tenant_id, account_id, kind, external_id),
  constraint ads_objects_kind_check
    check (kind in ('campaign', 'ad_group', 'ad', 'keyword', 'lead_form', 'conversion')),
  constraint ads_objects_external_id_length check (char_length(external_id) between 1 and 200),
  constraint ads_objects_marker_check check (marker ~ '^[a-z2-7]{12}$'),
  constraint ads_objects_plan_key_length check (char_length(plan_key) between 1 and 300),
  constraint ads_objects_status_check check (status in ('active', 'paused', 'removed', 'ready')),
  constraint ads_objects_ready_kind check (status <> 'ready' or kind = 'conversion'),
  constraint ads_objects_review_check
    check (review in ('pending', 'approved', 'limited', 'rejected', 'unknown')),
  constraint ads_objects_review_reasons_check
    check (jsonb_typeof(review_reasons) = 'array' and octet_length(review_reasons::text) <= 65536),
  constraint ads_objects_daily_min check (daily_minor >= 0),
  constraint ads_objects_lifetime_min check (lifetime_minor >= 0),
  constraint ads_objects_shared_budget_id_length
    check (char_length(shared_budget_id) between 1 and 200),
  constraint ads_objects_budget_since_together
    check (num_nulls(budget_since, budget_previous_max) in (0, 2)),
  constraint ads_objects_budget_previous_max_min check (budget_previous_max >= 0),
  constraint ads_objects_end_day_moved_since check (not end_day_moved or budget_since is not null),
  constraint ads_objects_edits_check
    check (jsonb_typeof(edits) = 'array' and octet_length(edits::text) <= 65536),
  constraint ads_objects_paused_by_check
    check (paused_by in ('plan', 'policy', 'staff', 'safety', 'platform')),
  constraint ads_objects_final_url_length check (char_length(final_url) between 1 and 8192),
  constraint ads_objects_content_hash_check check (content_hash ~ '^[0-9a-f]{64}$'),
  constraint ads_objects_data_check
    check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 65536)
);
create index ads_objects_parent_idx on tenant.ads_objects (tenant_id, account_id, parent_id);
create index ads_objects_marker_idx on tenant.ads_objects (tenant_id, account_id, marker);
select tenant_fn.protect('tenant.ads_objects');

create table tenant.ads_budget_days (
  tenant_id uuid not null,
  object_id uuid not null,
  -- In the account's zone. A missing day had no budget in force.
  day date not null,
  max_minor bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, object_id, day),
  constraint ads_budget_days_max_min check (max_minor >= 0)
);
select tenant_fn.protect('tenant.ads_budget_days');

create table tenant.ads_assets (
  tenant_id uuid not null,
  account_id uuid not null,
  kind text not null,
  -- The kind and a hash of what was looked for, or a key of another part: `results:<...>`.
  asset_key text not null,
  platform_id text,
  label text not null default '',
  state text not null,
  found_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, account_id, kind, asset_key),
  constraint ads_assets_kind_check
    check (kind in ('place', 'target', 'image', 'video', 'dataset', 'lead')),
  constraint ads_assets_asset_key_length check (char_length(asset_key) between 1 and 200),
  constraint ads_assets_platform_id_length check (char_length(platform_id) between 1 and 200),
  constraint ads_assets_label_length check (char_length(label) <= 500),
  constraint ads_assets_state_check check (state in ('ready', 'running', 'none')),
  -- An id in this table may be named in a request, so a forgotten asset keeps none.
  constraint ads_assets_platform_id_state
    check (case state when 'ready' then platform_id is not null
                      when 'none' then platform_id is null
                      else true end)
);
select tenant_fn.protect('tenant.ads_assets');

-- Nobody deletes a row: an object that is gone is `removed`, a budget day is what the guard counts,
-- and a forgotten asset is `none`. A deleted tenant's rows go with `tenant_fn.purge_tenant`.
revoke delete on tenant.ads_objects, tenant.ads_budget_days, tenant.ads_assets
  from erp_client, erp_admin;
