# TWS5S12 · 5,000 tenants: speed, the index if it is needed, and the early part together

## Outcome

An answer of `readKnowledge` takes at most 20 ms p95 with 500 facts a tenant and 5,000 tenants, with at most three queries (Q45.508), measured by
`KWS_STEP=TWS5S12 node tools/kpi/knowledge.mjs --only TWS5-SPEED`. The gate asks for a fresh reading, not for a met target; a miss is said in the first lines of your report. This step also closes the part that could be built without track TKNW2: it runs everything together and says
which later briefs no longer match.

1. **The measurement**, `tools/kpi/knowledge/tws5-speed.mjs` with its child `tools/kpi/knowledge/speed-child.ts` (the pattern of `tools/kpi/limits.mjs` and `limits-child.ts`), on a database of its own,
   `erp_knowledge_kpi`. A leftover database of that name is dropped first; it is dropped at the end, also after an error. Less than 15 GB free where PostgreSQL keeps its data: refused before anything is made,
   `value: null` with that reason. The whole command stops hard after 30 minutes (children killed, database dropped, `value: null`).
   - The smallest load that still answers the question: 5,000 active tenants whose plan or override holds `knowledge.core`, each with 500 active facts (short texts of the shape of `manyFacts()` in `retrieve.test.ts`, 100 of them
     internal) and 10 archived ones, one source with 5 pages, a profile; a third with a row of `ai.sends`. That is 2.5 million facts, because their number decides what an index costs. Every tenth tenant also has
     200 pages and 100 pictures (the most an answer holds). Written with `INSERT … SELECT … FROM generate_series`, one transaction per tenant (row
     security binds the migrator to one tenant), ids as `tools/perf/seed.ts` makes them. The GIN index may be dropped before loading and made again after it, in this database only;
     `analyze` afterwards. Aim: loaded in 10 minutes.
   - After 50 calls for warming up: 2,000 calls, each for a random tenant (so most miss the 30 s memory of the features), readers and settings mixed, five asks evenly: `{}`,
     core, a search, two categories, everything at once (of the tenants with 200 pages). One after another.
   - Value: the largest p95 of the five asks; target at most 20 ms. Also p50 and p95 of each, the most queries of one call (more than 3 fails), rows and size of the database. The detail begins `step <KWS_STEP> at <ISO time>;`: the gates of this step and of TWS5S15 read it.
   - `explain (analyze, buffers)` of each statement for one tenant goes into the detail as the names of the indexes used. **No plan may walk `knowledge_items_search_idx`**: that index is shared by all
     tenants, so its cost would grow with the platform. Seen: the measurement fails.
2. **The index.** Decided for now: none. `knowledge_items_category_idx (tenant_id, category, position) where archived_at is null` already leads to a tenant's active facts, at most 500, and every
   statement of `read.ts` starts there. Only when the target is missed, and after the statement itself was looked at: `4544_<name>.sql`, first line `-- erp:no-transaction`, one `create index concurrently` (pattern
   `packages/db/migrations/platform/1100_fleet_tenants_created_idx.sql`), its Drizzle line, and the readings before and after. A missed target after one such round is reported, not hidden: with the reading, the statement that costs most and what would help.
   Otherwise 4544 stays unused; write that in the report.
3. **Together.** Run the suites of all earlier steps, both KPIs of TWS5S11 and K1. Read `git diff origin/main...HEAD` once for double code (two copies of the search, of the setting's SQL, of the order of
   facts) and repair it. Compare the briefs TWS5S13 to TWS5S16 with the code as it is.
4. The report has the section `Plan changes needed:` with the briefs that no longer match and the correction of each, or `none`, and the line
   `Pause and push, then wait for TKNW2.`

## Read

- `autobuild/steps/TWS5-common.md`, the briefs `TWS5S13.md` to `TWS5S16.md`
- `packages/server/src/knowledge/{read,retrieve}.ts`; `packages/server/test/knowledge/retrieve.test.ts` lines 70 to 95 and 356 to 392
- `tools/kpi/limits.mjs`, `tools/kpi/limits-child.ts` lines 1 to 120 (own database); `tools/perf/seed.ts` lines 1 to 60; `tools/perf/fleet-seed.ts` lines 1 to 60 (tenants and plans)

## Owns

- the measurement and its child, cases for its reading in `tools/kpi/test/knowledge.test.ts`, readings; migration 4544 only by item 2; small repairs of the track's own code by item 3

## Do not change

- The recorded answers, `kws14.test.ts`, `kws15.test.ts`, applied migrations, other KPIs.

## Rule 14 (`autobuild/RULES.md`)

Percentiles, free disk space (`statfsSync` of `node:fs`), seeded random numbers and the run in a child process exist in `tools/kpi` and `tools/perf`: use those, no new package.

## Done when

- `Verify: exit 0` (common file) is in the report
- the speed was measured with the command above (in the background: it takes longer than one call may); `autobuild/kpi.json` holds its reading, not null, with this step's name; the report says met or missed
- `node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate` exits 0
- `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts tools/kpi/test/knowledge.test.ts` passes
- `psql` shows no database `erp_knowledge_kpi` afterwards
- the report has the two items of 4

## For the reviewer

Do not measure the speed again unless you change `read.ts` or an index; then do, once. Read how it is measured instead: the tenants chosen at random, no answer kept between calls, the plans checked.

## Out of scope

- K3 to K7 (TWS5S15); anything of TKNW2.
