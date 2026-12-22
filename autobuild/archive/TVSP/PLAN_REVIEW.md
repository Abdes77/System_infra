# Plan review of track TVSP

15 December 2026. Three read-only critics, in parallel, on Opus at high (the completeness critic
would be Fable; Fable is paused by the owner, so it ran on Opus — `autobuild/CHAIN.md`):
completeness and architecture (15 findings), step design (15), model, effort and cost (15).
One round; every MUST was applied by the planning agent, which re-validated the plan
(`node autobuild/ab.mjs validate`: valid, 0 errors).

## Applied

- Order: the two 5 s tests (now TVSPS02) come right after the measurement, before the steps
  that add load; under-load 20-run checks also on the parallel-phases and layout steps, last.
- `plan.models` without `fable` (paused); the retry ladder tops out at opus/high. `max_attempts`
  stays 4 (CHAIN.md).
- Cheap checks first, long runs last, in every step.
- TVSPS06: the three acceptance verify runs are one check (a rerun cannot fake "3 in a row"),
  the first one cold; `skip_verify`; an `Owed reviews:` check against the sensitive-file lines.
- No full `pnpm verify` above 1,000 s as an early check: the runner gets `--only <phase>` (same
  code path) and the early gates run phases; `verify-selftest.mjs` is gated from TVSPS05.
- TVSPS01 reviewed; the count tool compares full test names (multiset), with mutation checks;
  baseline fallback order; CPU seconds, test:split/test:legacy/check:selftest, database size and
  tenant count measured.
- Loosening check per file (skip markers, timeout keys and arguments, numRuns, loop bounds,
  helpers, vitest configs, CLI flags) and guards that hold for reviewers too, in planner-owned
  scripts under `autobuild/checks/` (archived with the run).
- Protect lists widened (verify runner, checks, configs, global setup, sensitive product
  sources); any `packages/*/src` change runs K1 and K2 gates.
- KVSP3 load is the real verify phases; harness timeouts 3,600 s.
- Layout step: unconditional K1/K2 gate, isolation/permission suites stay isolated, nothing
  detached outlives a run, advisory locks, one database per worker only on evidence.
- Licence check cold and warm; `check:selftest` at its 60 s limit.
- Slowest-files step bounded (batches, at most 8 full runs / 12 files; last two runs ≤ 900 s,
  matched against their logs).
- QVSP.4's GitHub half is "partly" until the pull request's verify job is read.

## Not applied

- A full `pnpm verify` as a check with a 1,500 s timeout in the early steps (two critics): the
  track runs verify in pieces until it fits under 1,000 s; a phase-only run proves the layout.
- `max_attempts` 3 (cost critic): CHAIN.md fixes 4.
- The licence check as a step of its own: kept in the parallel-phases step to avoid another long
  gate.

## Validator warning

No harden step: the track changes only the verify runner, test tooling and test files, with no
product surface, sign-in, tenant data path or secret. The remaining risk is a weakened test or
check, covered by the count compare, `loosening.mjs`, `guards.mjs` and an Opus review on every
code step.
