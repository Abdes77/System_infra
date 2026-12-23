-- Kept voice recordings (track TAS3, autobuild/SPEC.md Q46.77): one row per recording a workspace
-- chose to keep (setting `voice.keep_recordings` of module `assistant`, off by default), with the
-- person who spoke and the file that holds the sound. No sound and no text heard in the row. A
-- recording ends 30 days after it was made. The default grants of 0001 apply, `DELETE` included:
-- the row of a removed recording goes. The table starts empty; nothing existing is altered.
create table tenant.voice_recordings (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  file_id uuid not null,
  seconds int not null,
  language text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  primary key (tenant_id, id),
  constraint voice_recordings_seconds_check check (seconds between 0 and 600),
  constraint voice_recordings_language_len check (char_length(language) <= 35)
);
-- The speaker's own list, newest first.
create index voice_recordings_user_idx
  on tenant.voice_recordings (tenant_id, user_id, created_at desc, id);
-- The sweep of what is past its day.
create index voice_recordings_expiry_idx
  on tenant.voice_recordings (tenant_id, expires_at);
select tenant_fn.protect('tenant.voice_recordings');
