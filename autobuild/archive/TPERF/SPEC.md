# Spec of track TPERF: data-loss and speed repairs found by T12C

A repair track of priority 1, part 0 (11 December 2026, approved by the owner's conversation).
It needs no other track. Step ids `TPERFS01`…; requirement ids `QPERF.<n>`. Never loosen a target,
a test or a check.

## Findings (autobuild/FINDINGS.md, T12C closing; main 70afa92)

1. The API drops a field's `unique`, `onDelete` and `autoNumber` settings on a draft round trip
   (read a draft, write it back unchanged: those settings are lost). Pre-existing, data loss.
2. Scoped reads over an indexed `orgUnit` field ("my units", "my units and below") are not served by
   the index: p95 2.4 s at 10,000 units.
3. K4 p95 rose to 1.4 s on T12C's branch (main's recent readings 0.3–0.6 s), 0 failed.
4. `prune-test-tenants` closes test tenants but never deletes them, so the local test database
   grows (tens of thousands of closed tenants), slowing tests and some measurements.

## Requirements

- **QPERF.1 (first) No data lost on a draft round trip.** Find where the API/contract/builder drops
  `unique`, `onDelete`, `autoNumber` (and check every other field setting the same way) and fix it;
  a test round-trips every field type with every setting set and asserts equality.
- **QPERF.2 Scoped orgUnit reads use the index.** EXPLAIN before/after; the "my units" and "my units
  and below" reads at 10,000 units meet the scoped-read target of the design (or K3's list p95 if
  none); a test asserts the plan uses the index (or a bound on rows read). Permission semantics
  unchanged; independent Opus-high review (permissions, CLAUDE.md section 12).
- **QPERF.3 K4 p95 back to main's level.** Measure K4 on main 70afa92 (with T12C) and on 42269c6
  (before), 3+ runs each, same machine; find the cause (likely the role/condition compilation or
  the org-unit expansion per request) and fix it. K4 target unchanged.
- **QPERF.4 Test-tenant pruning deletes.** `prune-test-tenants` deletes closed test tenants (and
  their rows in every tenant table, through the existing tenant deletion path where possible),
  only in local/test databases (refuses on any hosted URL); a test proves it.
- **QPERF.5 Nothing else changes.**

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| Draft round trip | no setting lost | new test |
| Scoped orgUnit read at 10,000 units | design target | the read benchmark |
| K4 p95 | main's level (≤ 0.6 s on the same machine) | `pnpm kpi:k4` |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TPERFS01` (opus, high): draft round trip data loss (QPERF.1).
2. `TPERFS02` (opus, high): orgUnit scoped reads through the index (QPERF.2).
3. `TPERFS03` (opus, high): independent review of TPERFS02 (permissions).
4. `TPERFS04` (opus, high): K4 p95 cause and repair (QPERF.3).
5. `TPERFS05` (sonnet, medium): test-tenant pruning deletes (QPERF.4).
6. `TPERFS06` (sonnet, medium): acceptance and documents.
