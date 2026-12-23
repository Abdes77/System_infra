-- Unified inbox, Meta and widget channels (track TINB2, docs/design/part-36.md 4.3): one row per
-- website-chat visitor session of a widget channel. A session is a credential (the visitor's
-- token resolves to it), so it is never restored. `profile` holds the name, email and phone a
-- visitor gives at the start; `pending_files` the system files a visitor started uploading and has
-- not sent yet (at most 3). No foreign key, as every inbox table.
create table tenant.inbox_widget_sessions (
  tenant_id uuid not null,
  id uuid not null,
  channel_id uuid not null,
  visitor_id text not null,
  identity_id uuid,
  conversation_id uuid,
  origin text not null,
  ip_hash text,
  profile jsonb not null default '{}',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_seen_at timestamptz,
  last_message_at timestamptz,
  pending_files uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint inbox_widget_sessions_visitor_id_len
    check (char_length(visitor_id) between 1 and 100),
  constraint inbox_widget_sessions_origin_len check (char_length(origin) between 1 and 300),
  constraint inbox_widget_sessions_profile_object check (jsonb_typeof(profile) = 'object'),
  constraint inbox_widget_sessions_profile_size check (octet_length(profile::text) <= 1024),
  constraint inbox_widget_sessions_pending_files_max check (cardinality(pending_files) <= 3)
);
create unique index inbox_widget_sessions_visitor_idx on tenant.inbox_widget_sessions
  (tenant_id, channel_id, visitor_id);
create index inbox_widget_sessions_channel_idx on tenant.inbox_widget_sessions
  (tenant_id, channel_id, revoked_at);
select tenant_fn.protect('tenant.inbox_widget_sessions');
