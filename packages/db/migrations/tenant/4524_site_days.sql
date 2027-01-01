-- The sums of a day (UTC) of a website (track TWS3, autobuild/SPEC.md Q45.301): one narrow row per
-- version, page, kind and `ref` (a channel, a section, a depth, a link, the way of an outcome; empty
-- for none), so a new kind of event needs a wider check and no new column. No person is in it.
create table tenant.site_days (
  tenant_id uuid not null,
  site_id uuid not null,
  day date not null,
  version_id uuid not null,
  page_key text not null,
  kind text not null,
  ref text not null default '',
  n bigint not null default 0,
  primary key (tenant_id, site_id, day, version_id, page_key, kind, ref),
  constraint site_days_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_days_page_key_len check (char_length(page_key) between 1 and 100),
  constraint site_days_kind_check check (kind in (
    'visit', 'arrival', 'view', 'seen', 'depth', 'click', 'form', 'sent', 'outcome')),
  constraint site_days_ref_len check (char_length(ref) <= 100),
  constraint site_days_n_check check (n >= 0)
);
select tenant_fn.protect('tenant.site_days');
