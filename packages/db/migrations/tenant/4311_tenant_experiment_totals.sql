-- The figures of the tests with real visitors, companies or cases (track TAB2, docs/design/part-43.md):
-- the tests about a tenant's own things. The same table as in schema `platform` (4310), where its
-- columns are explained, with `tenant_id` first in the key. Both app roles hold the four verbs of
-- the default privileges of 0001. No foreign key: a row names its test by id only.
create table tenant.experiment_totals (
  tenant_id uuid not null,
  test_id uuid not null,
  -- The goal's key, or `<key>:uncut` or `<key>:missing`.
  goal text not null,
  stage int not null,
  version text not null,
  source text not null,
  n bigint not null,
  sum numeric not null,
  squares numeric not null,
  hits bigint not null,
  seq bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, test_id, goal, stage, version, source),
  constraint experiment_totals_goal_len check (char_length(goal) between 1 and 80),
  constraint experiment_totals_stage_check check (stage >= 1),
  constraint experiment_totals_version_check check (version in ('a', 'b', 'c', 'd')),
  constraint experiment_totals_source_len check (char_length(source) between 1 and 60),
  constraint experiment_totals_n_check check (n >= 0),
  -- `hits between 0 and n`; an `n` below 0 is refused by its own check alone.
  constraint experiment_totals_hits_check check (hits between 0 and greatest(n, 0)),
  constraint experiment_totals_sum_check check (sum >= 0),
  constraint experiment_totals_squares_check check (squares >= 0),
  -- PostgreSQL sorts NaN above Infinity, so this refuses both.
  constraint experiment_totals_sum_finite check (sum < 'Infinity'::numeric),
  constraint experiment_totals_squares_finite check (squares < 'Infinity'::numeric),
  constraint experiment_totals_seq_check check (seq >= 0)
);
select tenant_fn.protect('tenant.experiment_totals');
