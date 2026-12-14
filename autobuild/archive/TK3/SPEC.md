# Spec of track TK3: the K3 grouped total back within its target

A repair track of priority 1, part 0 (10 December 2026, approved by the owner's conversation).
It needs no other track. Step ids `TK3S01`…; requirement ids `QK3.<n>`.

## What is known

- With the readiness check repaired (`tools/kpi/k3-ready.mjs`, TFX2), TFX2 measured K3 after merging
  main: list p95 50.9 ms (met), grouped total 1,402.4 ms (MISSED). T03 had recorded 951.6 ms on its
  branch shortly before (merged 8f3c6e6). TFX2 changed nothing on the K3 path.
- First-parent main since T03: only TFX2 (22d72d2) merged after T03 (8f3c6e6); before T03: T15X (c7b9931), T08C (18191e2). T03 measured on its branch (containing c7b9931); TFX2 measured after merging main 8f3c6e6. So either TFX2 changed the K3 path after all (its queue lock or test-tenant setup), or the difference is the database state or noise: measure 22d72d2, 8f3c6e6 and c7b9931.
- The local test database accumulates closed test tenants (autobuild/FINDINGS.md, T02B and TFX2).

## Requirements

- **QK3.1 Find the cause by measurement.** Run K3 with `tools/kpi/k3-ready.mjs` on each first-parent
  main commit from T03's merge (8f3c6e6) and its parent to current main (bisect), at least 3 runs
  each on the same machine, same seed data and volume; record the table. Also measure with and
  without the accumulated closed test tenants. State whether the miss is a regression (which commit,
  which query), environment (database state), or measurement noise (spread across runs).
- **QK3.2 Repair by cause.** If a commit regressed the grouped query: fix the query, index or plan
  (with an EXPLAIN before/after). If the database state is the cause: make the K3 run use a clean,
  realistic database (same data volume and shape the target is defined on), and/or prune closed test
  tenants in the local test database setup. Never shrink the data the K3 target is defined on, never
  raise the target, never mark it "not measured".
- **QK3.3 Proof.** K3 grouped total within target on current main + the repair, 5 runs in a row,
  readings in the step report and `docs/BUILD_REPORT` K3 cell updated with the measured verdict.
- **QK3.4 Nothing else changes.**

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| K3 list p95, grouped total | as defined in docs (unchanged) | `tools/kpi/k3-ready.mjs` then the K3 suite |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TK3S01` (opus, high): measurement and bisect (QK3.1), report only.
2. `TK3S02` (opus, medium): repair by cause (QK3.2).
3. `TK3S03` (sonnet, medium): proof, acceptance, documents (QK3.3).
