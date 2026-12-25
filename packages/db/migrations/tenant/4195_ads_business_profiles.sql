-- The tenant's Google Business Profile (track TADQ, Q41.1542): one row, one profile per tenant.
-- `connection_id` is the integration connection of the `google_business` connector, which holds
-- the tokens; no foreign key, the reading job finds a removed connection. `location_id` is null
-- until one location is taken or picked; `candidates` is the list to pick from and, while listing,
-- the place to go on; `more` says that the list left something out. `facts` is what was read of the
-- one location. Google allows storing for at most 30 days: `candidates` go 28 days after
-- `listed_at`, `facts` 28 days after `read_at`, so neither is stored without its time. The last five
-- checks keep a half written state out: a change of `state` sets what belongs to it in one update.
-- `asked_at` is when somebody asked for a read, `tried_at` when the last try ended or first failed
-- (null: owed now; at most one try an hour), `missing_at` when Google first said that the location
-- is not there. `error_code` is a code, never a text of Google. A tenant restore keeps this row
-- (restore kind `keep`): it must not bring back a copy that is past its end.
create table tenant.ads_business_profiles (
  tenant_id uuid not null,
  connection_id uuid not null,
  location_id text,
  state text not null,
  candidates jsonb,
  more boolean not null default false,
  listed_at timestamptz,
  facts jsonb,
  read_at timestamptz,
  next_read_at timestamptz,
  asked_at timestamptz,
  tried_at timestamptz,
  missing_at timestamptz,
  error_code text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_business_profiles_location_id_check check (location_id ~ '^[0-9]{1,25}$'),
  constraint ads_business_profiles_state_check
    check (state in ('listing', 'choose', 'ready', 'not_verified', 'closed', 'lost', 'failed')),
  constraint ads_business_profiles_error_code_check check (error_code ~ '^[a-z0-9_]{1,64}$'),
  constraint ads_business_profiles_version_check check (version >= 1),
  -- PostgreSQL looks at the checks in the order of their names: the type (`object`) before the rest.
  constraint ads_business_profiles_candidates_object check (jsonb_typeof(candidates) = 'object'),
  constraint ads_business_profiles_candidates_size
    check (octet_length(candidates::text) <= 65536),
  constraint ads_business_profiles_candidates_state
    check (candidates is null or (listed_at is not null and state in ('listing', 'choose'))),
  constraint ads_business_profiles_facts_object check (jsonb_typeof(facts) = 'object'),
  constraint ads_business_profiles_facts_size check (octet_length(facts::text) <= 32768),
  constraint ads_business_profiles_facts_state
    check (facts is null or (read_at is not null and state in ('ready', 'failed'))),
  -- The list is there to find a location, the facts are those of one location.
  constraint ads_business_profiles_candidates_location
    check (candidates is null or location_id is null),
  constraint ads_business_profiles_facts_location
    check (facts is null or location_id is not null),
  -- A list to choose from is there and complete: no place to go on is left in it.
  constraint ads_business_profiles_choose_candidates check (state <> 'choose' or
    (candidates is not null and coalesce(candidates -> 'cursor', 'null') = 'null')),
  constraint ads_business_profiles_ready_facts check (state <> 'ready' or facts is not null),
  -- A closed location is read again after a week; a lost one is given up.
  constraint ads_business_profiles_state_location
    check (case state when 'closed' then location_id is not null
      when 'lost' then location_id is null else true end)
);
select tenant_fn.protect('tenant.ads_business_profiles');
