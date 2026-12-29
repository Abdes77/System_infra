-- Files given to the assistant (track TAS9): what the server read from one file, kept for one day.
-- `file_id` is the id of a `tenant.file_objects` row and `user_id` its uploader; no foreign key, a
-- row whose file is gone is reached by nobody and swept after `expires_at`. `lines` is compact, one
-- entry `[page, text]` per line (line number = index + 1): 200,000 characters in many short lines
-- would be megabytes as objects. `code` says why a file is unreadable; `notices` are codes for the
-- user about what was left out.
create table tenant.assistant_files (
  tenant_id uuid not null,
  file_id uuid not null,
  user_id uuid not null,
  kind text not null,
  state text not null default 'waiting',
  code text,
  sha256 text,
  pages int,
  lines jsonb,
  notices jsonb not null default '[]',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, file_id),
  constraint assistant_files_kind_check
    check (kind in ('picture', 'text', 'table', 'document', 'other')),
  constraint assistant_files_state_check check (state in ('waiting', 'ready', 'unreadable')),
  constraint assistant_files_code_len check (char_length(code) <= 64),
  constraint assistant_files_code_check check ((code is not null) = (state = 'unreadable')),
  constraint assistant_files_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint assistant_files_pages_check check (pages >= 0),
  constraint assistant_files_lines_check check (jsonb_typeof(lines) = 'array'),
  constraint assistant_files_lines_size check (octet_length(lines::text) <= 2000000),
  constraint assistant_files_notices_check check (jsonb_typeof(notices) = 'array'),
  constraint assistant_files_notices_size check (octet_length(notices::text) <= 2000)
);
create index assistant_files_expires_idx on tenant.assistant_files (tenant_id, expires_at);
create index assistant_files_user_idx on tenant.assistant_files (tenant_id, user_id, expires_at);
select tenant_fn.protect('tenant.assistant_files');
