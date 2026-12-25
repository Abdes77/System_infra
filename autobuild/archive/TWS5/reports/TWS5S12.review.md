# TWS5S12: review

One gap fixed in the measurement's child process and one wrong comment. No product code changed, so the speed was not measured again with 5,000 tenants; the recorded reading (17.2 ms, target 20 ms) stands.

## Found and changed

1. **Medium, `tools/kpi/knowledge/speed-child.ts`: the load could run in another database.** The brief allows dropping `knowledge_items_search_idx` in `erp_knowledge_kpi` only, but nothing checked it. The child's header documents its command, and started by hand with the URLs of `.env.test` or a developer's environment it would have dropped the index there and written thousands of tenants. Now `assertOwnDatabase` (`tws5-speed.mjs`) refuses unless every database URL names `erp_knowledge_kpi`. A new case in `tools/kpi/test/knowledge.test.ts` covers the function; that the child calls it was tried by hand only (the mode `measure` with the URLs of `.env.test`: refused, exit 1).
2. **Low, `tools/kpi/knowledge/tws5-speed.mjs`: the header said "about ten minutes"**; the report has about 100 s. Now "about two minutes".

## Checked

- **How the speed is measured.** The tenant is random for each call and the asks take turns; `readKnowledge` keeps no answer, only the 30 s memory of the features. An answer that is not whole stops the run. The plans of all statements are explained for all readers and asks of one large tenant, and the server's own count of scans of the shared index over the whole run is checked too.
- **What makes the reading look slightly better than it is**, all of it visible in the detail or the report: 177 of 2,000 calls were answered with nothing (setting `off`) and are in the percentiles; calls of a tenant read in the last 30 s are faster (without them the largest p95 is 18 ms); the database fits in memory.
- **`read.ts`.** The pages come from the same sub-select as their digest, so the order, the limit and `revision` are as before. With `off` they are read but not given out. The new counting of the path length equals the old regular expression on 216 made-up addresses of my own. `readImages` has the order and the limit the old statement had, and no other caller.
- **Ends of the run** (read, not tried again): dropped before and after, after an error, after the hard stop and on SIGINT and SIGTERM; children are killed before the drop.
- **Double code.** No second search, setting SQL or fact order found in the files read (`read`, `retrieve`, `profile`, `may-leave`, `extract-gate`, `restore`, the first part of `procedures/knowledge.ts`, the diffs of `extract`, `crawl-job` and `items`).
- **`Plan changes needed`.** The corrections for TWS5S13, TWS5S14 and TWS5S16 match the code; I found no further mismatch in the four briefs.
- No frozen contract file changed, no migration added (4544 unused), nothing copied from elsewhere, no secret in the diff.

## Run after the changes

- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: each `verify: ok`. The typecheck came wholly from its cache: no package's typecheck covers `tools/`, so the types of the changed files there are not checked by it.
- `pnpm test packages/server/test/knowledge packages/server/test/procedures/knowledge.test.ts tools/kpi/test/knowledge.test.ts`: 17 files, 478 tests passed.
- `KWS_STEP=TWS5S12 node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0, 0 and 0 (two rows added to `docs/KPI_LOG.md`).
- The measurement from load to drop with 100 tenants, to see that the new check lets it through: it ran to its end; nothing was recorded.
- `psql`: no database `erp_knowledge_kpi`.
- The full `pnpm verify` was not run again (rule of the common file for a reviewer who changes code).
