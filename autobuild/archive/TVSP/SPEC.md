# Spec of track TVSP: `pnpm verify` back under its limit

A repair track of priority 1, part 0 (14 December 2026, approved by the owner's conversation). It
starts at the weekly reset (Tue 15 December 16:00 UTC), first in line with the resumed tracks. It
needs no other track. Step ids `TVSPS01`…; requirement ids `QVSP.<n>`.

## What is known

- A full `pnpm verify` of main plus a track takes about 1,311 s on a 4-CPU container (T07D,
  14 December); the acceptance limit in `tools/accept/suites.json` is 1,000 s. Earlier readings:
  840–940 s (TDEP), 870 s (TINB), 13–15 min (TRST1).
- Under that load two of main's tests time out at 5 s: `custom-domains-safety` "email the
  admins…" and permissions `service.test` "union of several roles" (a property test).
- About 103 s of verify is the licence check (T02B).
- GitHub's runner is the merge gate; local containers vary.

## Requirements

- **QVSP.1 Measure first.** Per-phase and per-file wall times of `pnpm verify` (typecheck, lint,
  checks, selftest, licence check, vitest projects, deploy-build) on main, 3 runs, on the same
  machine and on GitHub's runner; the 20 slowest test files with their share. Recorded in the step
  report and `docs/KPI_LOG.md`.
- **QVSP.2 Repair by cause.** Speed up by structure: run independent phases in parallel; shard or
  split the vitest projects; share expensive setup (one database per worker, templates instead of
  migrating per file); cache the licence check by lockfile hash; make the slowest tests faster by
  their cause. Never drop, skip or loosen a test or a check; never lower a test's case count;
  never raise the 1,000 s acceptance limit.
- **QVSP.3 The two 5 s timeouts.** Find why each takes over 5 s under load (setup per case,
  shared-table contention, property-test size, waiting on a real timer) and fix the cause; the
  timeout stays 5 s and the property test keeps its number of runs.
- **QVSP.4 Target.** `pnpm verify` of main under 1,000 s on a 4-CPU container, 3 runs in a row,
  and not slower on GitHub's runner; the same total test count before and after (printed in the
  report).
- **QVSP.5 Nothing else changes.**

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| `pnpm verify` wall time on 4 CPUs | < 1,000 s, 3 runs | `time pnpm verify` |
| Test and check count | equal to before | vitest summary, `pnpm check` |
| The two named tests under full load | pass within 5 s, 20 runs | loop under `pnpm verify` load |

## Step outline

1. `TVSPS01` (opus, high): measure (QVSP.1), report only.
2. `TVSPS02` (opus, high): parallel phases, sharding, shared setup, licence-check cache (QVSP.2).
3. `TVSPS03` (opus, high): the two 5 s timeouts and the slowest test files by cause (QVSP.2, QVSP.3).
4. `TVSPS04` (sonnet, medium): acceptance and documents (QVSP.4).
