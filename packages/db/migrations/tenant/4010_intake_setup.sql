-- Moving a customer's data in, the set-up of the workspace (track TIMPC, step TIMPCS02;
-- docs/design/part-40-settings.md section 3 with autobuild/steps/DIFFERENCES.md): one row a project
-- with what the workspace lacks for its plan and what the person chose. No foreign key: the server
-- writes the row under the project's lock, and the sweep deletes it in the commit that deletes the
-- project. The default grants of 0001 apply.

-- `revision` is the lock of a save: a new id with every write, and a save names the one it read. It
-- is no number called `version` on purpose. A tenant restore finds a whole-number column of that
-- name and raises it (docs/DECISIONS.md KR3-1); this table has a fixed key and its rows are deleted
-- for good, so it would need an empty form and a removal that names the last version. An id never
-- comes back with other content, so a restore has nothing to raise here.
--
-- `wishes` is what the plan and the old system ask for, `items` the proposal for each wish, `chosen`
-- the keys of the items the person set, `counts` `{ more, passedOver }`. `plan_version` is the
-- `intake_projects.version` the proposal was made for. The last settled round leaves `plan_before`,
-- the plan before it, and `made`, what it made: `{ item, objectId?, options?, look? }` for each item,
-- `options` a list of ids, `look` `{ appName?, logoFileId? }`. `base_version` and `published_version`
-- are versions of the configuration: the one before that round, and the one found at settling. A size
-- is measured as `octet_length(<column>::text)`, here and in the server alike.
create table tenant.intake_setup (
  tenant_id uuid not null,
  project_id uuid not null,
  revision uuid not null,
  state text not null,
  wishes jsonb not null,
  items jsonb not null,
  chosen jsonb not null default '[]',
  counts jsonb not null default '{}',
  plan_version int not null,
  plan_before jsonb,
  made jsonb not null default '[]',
  base_version int,
  published_version int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, project_id),
  constraint intake_setup_state_check check (state in ('proposed', 'settled')),
  constraint intake_setup_wishes_check
    check (jsonb_typeof(wishes) = 'object' and octet_length(wishes::text) <= 1048576),
  constraint intake_setup_items_check check (
    case when jsonb_typeof(items) = 'array'
      then jsonb_array_length(items) <= 500 and octet_length(items::text) <= 2097152
      else false end
  ),
  constraint intake_setup_chosen_check check (jsonb_typeof(chosen) = 'array'),
  constraint intake_setup_counts_check check (jsonb_typeof(counts) = 'object'),
  constraint intake_setup_made_check
    check (jsonb_typeof(made) = 'array' and octet_length(made::text) <= 2097152)
);
comment on column tenant.intake_setup.wishes is
  'Personal data possible: names of columns and options, which come from the customer''s file.';
comment on column tenant.intake_setup.items is
  'Personal data possible: labels of fields and options, which come from the customer''s file.';
comment on column tenant.intake_setup.plan_before is
  'Personal data possible: the maps of choice columns hold values of the source.';
comment on column tenant.intake_setup.made is
  'Personal data possible: the keys of its items name columns of the customer''s file.';
select tenant_fn.protect('tenant.intake_setup');
