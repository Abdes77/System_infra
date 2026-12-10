# Plan review notes, track TK3

## Round 0 (planner)

- Warning "no step of kind harden": a three-step repair of one KPI that adds no surface,
  procedure or data access. If TK3S02 changes how read conditions or RLS are compiled, its
  opus-high review is the independent review (REQUIREMENTS section 12), K1/K2 run in its gate and
  a FABLE_OWED line is written.
- `autobuild/steps/tk3-check.mjs` holds the track's checks (modes listed in its header).
- Migration numbering: part 0's block (`0008` lowest free in both folders); one that needs a later
  part's table is numbered in that part's block with the reason in `docs/DECISIONS.md` (TK3S02
  brief), because migrations apply in name order.

## Round 1 (three opus-high critics), applied

- `models` is `["haiku","sonnet","opus"]`: owner's no-Fable rule (CHAIN.md, 9 Dec 2026); with
  fable listed, the retry ladder and the reviewer fallback would send attempts 3–4 and review
  try 3 to fable.
- TK3S02 runs at opus/high (open design: the same code read 808 to 1,573 ms).
- TK3S01 measures what can actually differ: the K3 timing code is identical c7b9931..HEAD (only
  `expr/check.ts` differs), T03 changed the data (migrations 0300–0305, online backfills), so
  c7b9931 and 22d72d2 are each timed on an `erp_perf` their own tree rebuilt; plus the states
  `as-found` (first), `post-gate`, `clean` → `accumulated` → `clean-again`, `after-fleet`
  (22d72d2 only where the extra states are not needed for all three commits). One background
  driver script, interleaved runs, autovacuum recorded per run; `bisect` enforces commits ×
  states, order, facts, a measured prototype and the restored count. The "noise" branch of
  TK3S02 is an interpretation of QK3.2 (recorded by TK3S02 in `docs/DECISIONS.md`).
- `guard` pins the K3 definition: `tools/perf/model.ts`, `k3-run.ts`, `k3-ready.mjs`
  byte-identical to fb7c1e3d; the generators of `tools/perf/seed.ts` (`arrayLiteral` to
  `stateRowsSql`; `main` stays free for a vacuum); `tools/kpi/k3.mjs` from the `k3-run.ts` call
  to the end; target constants and text; KPI_LOG only appended, no "not measured".
- Measurement never overlaps other work: every official run waits (up to 5 minutes) for no
  test/build/KPI/server process, no active backend or vacuum on the cluster and a 1-minute load
  below half the CPUs, records the load before the run, and a busy run counts as not ok.
- `cluster` (all three gates): `pg_db_role_setting` 0 rows, no `postgresql.auto.conf` settings,
  `log_min_duration_statement` -1, `postgresql.conf` SHA-256 as recorded at plan time (cluster
  started once by the planner on the fresh machine to read them, then stopped). `restored`
  (TK3S01) checks the closed-tenant count, the ready index and no leftover processes.
- Builder-side verify: TK3S01 skips verify (no code; `db:setup`/`db:migrate` in Done when);
  TK3S03 leaves it to the gate; TK3S02 runs it. `verify_timeout_s` 1000 as in
  `tools/accept/suites.json`.
- In the review phase `confirm` and `k4-if-migration` do not repeat a measurement when the
  reviewer changed no K3 or migration path since `current.built`.
- TK3S02's gate requires `proof TK3S02 5` and a `confirm`; `owned TK3S02` is an allow-list;
  repairs are bounded (parallel settings only for totals, at most 4 workers, a fairness line; no
  aggregates outside `tenant.records`). `k4-if-migration` triggers on any change to migration or
  online code; it is not in TK3S03 (owned forbids code there; TK3S03 cites TK3S02's K4).
- TK3S03 order: `pnpm test:e2e` before the series, so the proof sees what the suites leave; in
  its gate `confirm` follows `pnpm test:e2e`. Elsewhere `confirm` comes early. Attempts: an
  existing passing proof is reused; a failed series file is renamed `.attempt<n>.json`; `series`
  refuses to overwrite a series of the same tree and sets one of another tree aside.
- `docs` requires the K3 row to carry the highest list p95, the highest total and every total of
  the series as printed, only appended lines elsewhere, a "Supersedes" opening line, and the
  FINDINGS lines for the chain.
- After the main merge at closing: if `proof TK3S03 5` fails on the tree key because main
  touched a K3 path, the closing session reruns `series <tag> 5` and updates the K3 row; the
  series file moves to `autobuild/archive/TK3/reports/` with the run (TK3S03's closing line).
