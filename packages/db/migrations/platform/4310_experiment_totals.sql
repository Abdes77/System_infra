-- The figures of the tests with real visitors, companies or cases (track TAB2, docs/design/part-43.md):
-- the tests about things of the platform. One row per test, goal, stage, version and source holds
-- `n` units, the `sum` and the sum of the `squares` of their values, and `hits`, the values that are
-- not zero. The source `units` is what the engine counts itself; any other source hands its totals
-- in, all its rows with one `seq`. The same table exists in schema `tenant` (4311).
--
-- `sum` and `squares` are `numeric`, not a float: money in minor units adds up exactly. No foreign
-- key: a row names its test by id only. No index beside the key: the rows of one test are few, and
-- the key begins with the test.
--
-- No column names a tenant. A `source` may be a tenant's id as text; such a row stays when that
-- tenant is deleted, on purpose: it is a sum, and the figures of a test must not change afterwards.
--
-- erp_client holds no right on this table; erp_admin gets the four verbs through the default
-- privileges of 0001.
create table platform.experiment_totals (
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
  primary key (test_id, goal, stage, version, source),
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
