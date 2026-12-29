-- Shared screens (docs/design/part-46.md, track TAS5): one row per screen a member shared, as a
-- link that shows each viewer what that viewer may see or as a PDF copy by e-mail. `screen` holds
-- references, filters and the sender's own texts, never record data. `note` and `recipients` are
-- in the row because the job's payload carries only an id; both are emptied after sending.
create table tenant.shared_screens (
  tenant_id uuid not null,
  id uuid not null,
  owner_id uuid not null,
  kind text not null,
  title text,
  note text,
  screen jsonb not null,
  permissions_version int,
  lang text not null,
  time_zone text not null default 'UTC',
  state text not null,
  code text,
  recipients jsonb not null default '[]',
  command_id uuid not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  primary key (tenant_id, id),
  constraint shared_screens_kind_check check (kind in ('link', 'copy')),
  constraint shared_screens_title_len check (char_length(title) <= 120),
  constraint shared_screens_note_len check (char_length(note) <= 500),
  constraint shared_screens_screen_size check (octet_length(screen::text) <= 65536),
  constraint shared_screens_permissions_version_copy
    check (kind <> 'copy' or permissions_version is not null),
  constraint shared_screens_lang_len check (char_length(lang) <= 35),
  constraint shared_screens_time_zone_len check (char_length(time_zone) <= 64),
  constraint shared_screens_state_check
    check (state in ('ready', 'queued', 'done', 'rights_changed', 'failed')),
  constraint shared_screens_code_len check (char_length(code) <= 60),
  constraint shared_screens_recipients_array check (jsonb_typeof(recipients) = 'array'),
  constraint shared_screens_recipients_size check (octet_length(recipients::text) <= 8192)
);
create unique index shared_screens_command_idx on tenant.shared_screens (tenant_id, command_id);
create index shared_screens_owner_idx
  on tenant.shared_screens (tenant_id, owner_id, created_at desc, id);
create index shared_screens_expiry_idx on tenant.shared_screens (tenant_id, expires_at);
-- The job that finds copies stuck in the queue.
create index shared_screens_queued_idx on tenant.shared_screens (tenant_id, created_at)
  where state = 'queued';
-- The job that empties the addresses 30 days after sending.
create index shared_screens_recipients_idx on tenant.shared_screens (tenant_id, created_at)
  where recipients <> '[]'::jsonb;
select tenant_fn.protect('tenant.shared_screens');

-- One row per share, person and UTC day: the audit log says "opened" only when this row is new
-- (the app may insert into the audit log but not read it).
create table tenant.shared_screen_opens (
  tenant_id uuid not null,
  share_id uuid not null,
  user_id uuid not null,
  opened_on date not null,
  opened_at timestamptz not null default now(),
  primary key (tenant_id, share_id, user_id, opened_on)
);
select tenant_fn.protect('tenant.shared_screen_opens');
