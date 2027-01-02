-- What visitors report of a website with "Report this site" (docs/design/part-45.md section 13;
-- autobuild/SPEC.md Q45.1205; step TWS12S07a). It reaches the staff of the platform and nobody else:
-- not a change in the data of the company, which is not told of it. Of the sender nothing is kept but
-- what was typed: no address, no hash of one, no user agent; `new_sender` says only that the door's
-- counter had not counted the address at this site before that day.
--
-- erp_client holds no privilege on the table. It writes through the one function below and can read
-- no report; erp_admin gets the table verbs through the default privileges of 0001 (staff read and
-- work off reports, the deletion of a tenant deletes its rows).

create table platform.site_reports (
  id uuid primary key,
  -- The `command` of the door's ticket: what is sent twice is stored once.
  command_id uuid not null,
  tenant_id uuid not null references platform.tenants (id),
  -- The site and its version in the tenant's database; no foreign key reaches there.
  site_id uuid not null,
  version_id uuid not null,
  -- Made from a private link to that version.
  private boolean not null,
  -- The key of the page in the version's document, never an address.
  page text not null,
  reason text not null,
  text text not null,
  email text,
  -- The door let it through without trust.
  suspect boolean not null,
  new_sender boolean not null,
  state text not null default 'open',
  at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid,
  note text,
  constraint site_reports_command_key unique (command_id),
  constraint site_reports_page_check check (page ~ '^[A-Za-z0-9._-]{1,80}$'),
  constraint site_reports_reason_check check (reason in (
    'false_identity', 'asks_for_secrets', 'fraud', 'illegal', 'harmful', 'copied', 'other'
  )),
  constraint site_reports_text_check check (char_length(text) between 1 and 2000),
  constraint site_reports_email_check check (char_length(email) between 3 and 254),
  constraint site_reports_state_check check (state in ('open', 'done')),
  constraint site_reports_done_check check (
    (state = 'done') = (done_at is not null) and (done_at is null) = (done_by is null)
  ),
  constraint site_reports_note_check check (note is null or state = 'done')
);
-- The list of staff, the newest first: of everybody by state, and of one site.
create index site_reports_state_idx on platform.site_reports (state, at desc, id);
create index site_reports_site_idx on platform.site_reports (tenant_id, site_id, at desc, id);

-- Stores one report. True when it is new; false, and nothing written, when the command was stored
-- before, whatever else is given then. `SITE_NOT_FOUND` for a pair of tenant and site without a name
-- in `site_domains`, so a report never stands at a tenant the site does not belong to. It answers
-- nothing of any report.
create function platform_api.site_report_put(
  p_id pg_catalog.uuid, p_command_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid,
  p_site_id pg_catalog.uuid, p_version_id pg_catalog.uuid, p_private pg_catalog.bool,
  p_page pg_catalog.text, p_reason pg_catalog.text, p_text pg_catalog.text,
  p_email pg_catalog.text, p_suspect pg_catalog.bool, p_new_sender pg_catalog.bool
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- As in 4566: the deletion of the tenant, when one is under way, ends first.
  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found or not exists (
    select from platform.site_domains d where d.tenant_id = p_tenant_id and d.site_id = p_site_id
  ) then
    raise exception 'SITE_NOT_FOUND';
  end if;
  insert into platform.site_reports
    (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email, suspect,
     new_sender)
  values (p_id, p_command_id, p_tenant_id, p_site_id, p_version_id, p_private, p_page, p_reason,
          p_text, p_email, p_suspect, p_new_sender)
  on conflict (command_id) do nothing;
  return found;
end
$fn$;

revoke all on function platform_api.site_report_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.bool, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.bool, pg_catalog.bool
) from public;
grant execute on function platform_api.site_report_put(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid,
  pg_catalog.bool, pg_catalog.text, pg_catalog.text, pg_catalog.text, pg_catalog.text,
  pg_catalog.bool, pg_catalog.bool
) to erp_client, erp_admin;
