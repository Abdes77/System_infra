STATUS: DONE

# TS6DS08a · Sizes and the expected window of a move

Added `packages/db/src/copy/plan.ts` (`measureTenant`, `estimateWindow`, types `TenantSize`, `TableSize`,
`WindowEstimate`, `PlanOptions`, `EstimateWindowOptions`) and `packages/db/test/copy/plan.test.ts` (9 cases).

## Done when

- `pnpm test packages/db/test/copy/plan.test.ts`: `Test Files 1 passed (1)`, `Tests 9 passed (9)`, slowest case
  654 ms.
  - counts per table equal the planted rows and not the neighbour's: "counts the rows of the tenant in every
    copied table, and none of a neighbour"
  - bytes within a factor of two for known row sizes (12,000 records of 512 characters, so the scaling from
    10,000 is used): "weighs a sample of the rows and scales it to all of them"
  - arithmetic for given `t0`, `t1`, `B`, sizes over four lanes, injected clock: the three scripted-clock cases
  - an empty tenant gives 1 minute: "gives an empty tenant one minute"
  - nothing written: "measures and samples a tenant in read-only transactions only" (every `begin` is
    `begin read only`)
- typecheck, lint and check pass (inside `pnpm verify`; `Test Files 1506 passed | 26 skipped`, `Tests 57757
  passed | 48 skipped`)

Verify: exit 0
Verify time: 1734 s

## For TS6DS08b

- `measureTenant(...)` answers `{ tables: [{ table, policy, rows, bytes }], rows, bytes, refusals }`;
  `refusals` is a list of table names (`whole` tables above `WHOLE_MAX_ROWS`), not `Refusal` objects.
- `estimateWindow({ source, tenantId, tables, clock?, signal? })` takes `tables` of `measureTenant`;
  `seconds` includes the 30 s floor. It uses the first lane of the source only.

## Deviations

- The sample is 10 of the 1,024 buckets (1 %), not one bucket. 1,024 is what `verifyTable` reads with.
- Each of the two passes of a sample is timed three times in turn (`TIMED_PASSES`) and the quickest counts,
  after one untimed pass. The formula is the brief's. Without the untimed pass the first timed one pays alone
  for the disk reads; without the repeats the noise, multiplied by about 100, swamps the result.
- "The largest tables" are the 8 largest by measured bytes (`SAMPLED_TABLES`); the other tables with rows are
  reckoned by the sampled seconds per byte; empty tables count 0. Tables are ordered by the tenant's measured
  bytes, not by size on disk as `verifyTenant` does (which approximates the same thing).
- Both passes read `ctid`, so neither can be an index-only scan and they differ only in the hashing.
- `estimateWindow` also takes `signal`. `clock` of `measureTenant` is accepted and unused (nothing is timed).

## Findings

- The estimate is rough. On this machine, 300,000 records (189 MB as weighed) in one table: with a single timing
  of each pass, three estimates were 0.4, 1.0 and 6.2 s, and `verifyTenant` took 2.6 and 2.8 s. The repeats
  above reduce this scatter; the estimate with them was not measured against `verifyTenant`. A share of 1 %
  cannot be much steadier. TS6DS13b measures a real move and can correct it.
- A plan costs 7 passes per sampled table. For a very large tenant that is several times one verification pass.
- The sample is a single-table filter on the tenant, so it stays one pass over the rows whatever the statistics
  say.
- The estimate takes no account of rows read from disk, or of the target and source working at the same time.

DECISIONS: - TS6DS08a: the expected window samples 10 of 1,024 buckets of the 8 largest tables, takes the quickest of 3 timings of each pass, and reckons the other tables by their bytes; why: one timing is too noisy when multiplied by 100.
