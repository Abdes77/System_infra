-- Who said yes on a website, or was not asked because the law there does not want it (track TWS3,
-- autobuild/SPEC.md Q45.301): one row per browser, known by the hash of its token alone. Deleting the
-- row takes everything back: whoever writes something down about a visitor locks this row first and
-- writes nothing about one who is gone. So no table points at it with a foreign key.
-- `landed_at` is the time of the answer; `country` is where the law was looked up, never an address.
create table tenant.site_visitors (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  token_hash text not null,
  basis text not null,
  scripted boolean not null,                    -- answered by our script; without it no page view comes
  marketing boolean not null,
  landing text,
  referrer_host text,
  landed_at timestamptz not null default now(),
  country text,
  stage jsonb not null default '{}',            -- the stage reached, by the id of a test (TWS6)
  skipped jsonb not null default '[]',          -- TWS6
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint site_visitors_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_visitors_token_hash_key unique (tenant_id, site_id, token_hash),
  constraint site_visitors_token_hash_hex check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint site_visitors_basis_check check (basis in ('yes', 'yes_over_signal', 'not_asked')),
  constraint site_visitors_landing_len check (char_length(landing) <= 2000),
  constraint site_visitors_referrer_host_len check (char_length(referrer_host) between 1 and 253),
  constraint site_visitors_country_check check (country ~ '^[A-Z]{2}$'),
  constraint site_visitors_stage_check check (jsonb_typeof(stage) = 'object'),
  constraint site_visitors_stage_size check (octet_length(stage::text) <= 4000),
  constraint site_visitors_skipped_check check (jsonb_typeof(skipped) = 'array'),
  constraint site_visitors_skipped_size check (octet_length(skipped::text) <= 4000)
);
create index site_visitors_created_idx on tenant.site_visitors (tenant_id, created_at);
select tenant_fn.protect('tenant.site_visitors');
