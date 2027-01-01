-- The pages users made for themselves (track TUP3, docs/design/part-47.md section 4): one row per
-- page, which only its owner's code path reaches. Row security separates tenants; the wall between
-- two users of one tenant is code (`packages/db/src/personal.ts`), and `tools/checks/personal-tables.mjs`
-- holds every statement to it. `title` is the person's own text, `screen` the page itself: blocks,
-- their settings and references, no record data. `position` is the order in the owner's menu,
-- `version` the save counter, `command_id` makes a repeated creation answer the first one.
-- `user_id` has no foreign key: users stand in the platform database.
create table tenant.personal_pages (
  tenant_id uuid not null,
  id uuid not null,
  user_id uuid not null,
  title text not null,
  screen jsonb not null,
  position int not null,
  version int not null default 1,
  command_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint personal_pages_title_len check (char_length(title) between 1 and 120),
  constraint personal_pages_position_check check (position >= 0),
  -- The limit people meet is `PERSONAL_LIMITS.pageBytes` (32,768 bytes of JSON); as text `jsonb`
  -- has a space behind each colon and comma, so the same page is longer here.
  constraint personal_pages_screen_size check (octet_length(screen::text) <= 65536)
);
create unique index personal_pages_command_idx
  on tenant.personal_pages (tenant_id, user_id, command_id);
create index personal_pages_user_idx on tenant.personal_pages (tenant_id, user_id, position);
select tenant_fn.protect('tenant.personal_pages');
