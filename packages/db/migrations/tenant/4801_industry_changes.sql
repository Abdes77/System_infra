-- What was done to the layers of a workspace (track TIP8, docs/design/part-48.md 3.3, Q48.807): one
-- row per command that adds modules or packs, or makes a pack the active one. It says how far the
-- command got, so that the same command can go on after a stop and answers the same when it is given
-- twice: `planned` (asked, no version yet), `written` (the version is live, roles may be missing),
-- `done`, `undone` (nothing is left to do; `reason` says why).
--   `command_id`   given by the caller: a person's is a UUID, that of a repair `repair:<version>`;
--   `asked`        the whole input but the command's id;
--   `answer`       the whole answer; of a refused command its issues;
--   `roles`        which roles for admins the version brings, and whose roles are settled already;
--   `pack_before`, `pack_after`  the template of the active pack;
--   `overrides`, `offered_before`  for what staff add and for an undo.
-- `by_user` and `by_staff` are both null for the system. A tenant restore keeps the rows: they hold
-- the ids of commands that were carried out. Existing tenants get an empty table; the default grants
-- of 0001 apply; only the server reads the table.
create table tenant.industry_changes (
  tenant_id uuid not null,
  id uuid not null,
  at timestamptz not null default now(),
  by_user uuid,
  by_staff uuid,
  kind text not null,
  from_version int,
  to_version int,
  pack_before uuid,
  pack_after uuid,
  modules_added text[] not null default '{}',
  overrides jsonb,
  roles jsonb not null default '{}',
  offered_before uuid[],
  state text not null default 'planned',
  command_id text not null,
  asked jsonb not null,
  answer jsonb,
  reason text,
  primary key (tenant_id, id),
  constraint industry_changes_command_key unique (tenant_id, command_id),
  constraint industry_changes_command_length check (char_length(command_id) between 1 and 100),
  constraint industry_changes_kind_check
    check (kind in ('apply', 'change', 'add_modules', 'undo', 'repair')),
  constraint industry_changes_state_check
    check (state in ('planned', 'written', 'done', 'undone'))
);
select tenant_fn.protect('tenant.industry_changes');
