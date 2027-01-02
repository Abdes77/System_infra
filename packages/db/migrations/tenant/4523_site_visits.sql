-- The visits of a website (track TWS3, autobuild/SPEC.md Q45.301, Q45.306), made of its page views by
-- the job `sites.visits`. `version_id` is the version of the first page, `landing_page` a path;
-- `landing`, the whole address, is there only with consent to advertising. `counted` is what this
-- visit has added to `tenant.site_days` already, emptied when it is a day old. `outcome` is what it
-- led to first.
create table tenant.site_visits (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  visitor_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  pages int not null default 0,
  first_page text not null,
  version_id uuid not null,
  landing_page text,
  landing text,
  counted jsonb not null default '{}',
  utm jsonb not null default '{}',
  platform text,
  channel text,
  referrer_host text,
  outcome text,
  primary key (tenant_id, id),
  constraint site_visits_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_visits_ended_check check (ended_at >= started_at),
  constraint site_visits_pages_check check (pages >= 0),
  constraint site_visits_first_page_len check (char_length(first_page) between 1 and 100),
  constraint site_visits_landing_page_len check (char_length(landing_page) <= 2000),
  constraint site_visits_landing_len check (char_length(landing) <= 2000),
  constraint site_visits_counted_check check (jsonb_typeof(counted) = 'object'),
  constraint site_visits_counted_size check (octet_length(counted::text) <= 65536),
  constraint site_visits_utm_check check (jsonb_typeof(utm) = 'object'),
  constraint site_visits_utm_size check (octet_length(utm::text) <= 6500),
  constraint site_visits_platform_len check (char_length(platform) between 1 and 40),
  constraint site_visits_channel_check
    check (channel in ('ads', 'campaign', 'search', 'link', 'direct')),
  constraint site_visits_referrer_host_len check (char_length(referrer_host) between 1 and 253),
  constraint site_visits_outcome_check check (outcome in (
    'lead', 'booking', 'sale', 'signup', 'first_use', 'payment', 'renewal', 'cancelled'))
);
create index site_visits_visitor_idx on tenant.site_visits (tenant_id, visitor_id, started_at);
create index site_visits_started_idx on tenant.site_visits (tenant_id, started_at);
select tenant_fn.protect('tenant.site_visits');
