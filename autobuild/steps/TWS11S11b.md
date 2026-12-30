# TWS11S11b · Acceptance and documents

## Outcome

The track meets "A track is finished when" of `autobuild/CHAIN.md` on this branch with the current `main` in it; the readings and the documents are written. Run each long command once, in the background, one at a time: the full verify about 2,400 s, `test:e2e` up to 2,116 of its 2,400 s, so nothing runs beside them. Your `Verify:` line must be the one with `exit 0`: `CHAIN.md` asks for it.

1. Cheap ones first: `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/findings.mjs --schema`; `git diff --stat origin/main...HEAD -- e2e` names only the spec files S10c to S10f added cases to; `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing; a review report that is not empty for every step with a review.
2. `KWS_STEP=TWS11S11b node tools/kpi/knowledge.mjs --only KWS14,KWS15,KWS19 --gate`, then `… --only KWS16` without `--gate`: a miss is reported as a miss. In your report and `BUILD_REPORT.md` the verdict on KWS16 is S11a's first reading of the holdout; the tuned reading and S10a's first one stand beside it.
3. While no test runs: `vacuumdb --full --analyze -d erp_test` (as the superuser the local commands use; why: `autobuild/FINDINGS.md`, TS7A-F4). Then `pnpm kpi:k1 --gate` by itself: 0 leaks with the new table, procedures and jobs. Not through `accept:run`, whose suite stops at 240 s and has taken 146 to 254 s; the limit stays, the time goes into the report.
4. `K4_STEP=TWS11S11b pnpm accept:run --only check:selftest,kpi:k2,kpi:k4 --strict` (K2 100 %; K4 0 failed requests with 4545 to 4549 held back and applied under load), then `pnpm accept:run --only test:e2e --strict`. **You run these once.** The gate does not repeat them: it reads `docs/acceptance/suites.json` for results younger than S11a's commit. Keep the logs' paths in the report for the reviewer.
5. Each of Q45.1101 to Q45.1114: one line naming the test that proves it. Each reading a row in `docs/KPI_LOG.md`. A missed target is reported, not hidden; a failure of this track's code is not repaired here.
6. **Documents**, short, true to the code (open it):
   - `docs/ARCHITECTURE.md`, the knowledge base: the ways in, `found.ts` → `merge.ts` → `saveProfile`, the order of origins, whose website, public pages and the list of networks, pictures, questions, the 30 days, own sites, the new tables and columns.
   - `docs/RUNBOOK.md`: what an operator sees (`own_site`, `ai_off`, `picture_unavailable`, `no_store`, `knowledge_network_refused`), that switching `knowledge.profile` on or off takes effect within a minute (features are kept 30 s in each process; TWS11-S05c-3, (1)), how to switch the feature off, and the **rollback behind this track**, in this order: `knowledge.profile` off for all, wait until no `knowledge.crawl` job is queued, `tools/knowledge/drop-public-pages.ts --apply` (an older build fails on such rows, S07 6b), then the older app. 4545 to 4549 stay; with no `public_page` row the older app works on them.
   - `docs/HOWTO.md`: "Read the knowledge base" gets three lines at its end: asking the tenant (`askTenant`, adding a key), adding a field to the readers, adding a recorded website.
   - `docs/BUILD_REPORT.md`: the track's section with the readings, the three readings of KWS16.
   - `docs/HUMAN_TODO.md`: the search provider, if S07 did not write it; `SITES_DOMAIN` (TWS1 asks for it; until then nothing is missed).
   - `autobuild/FABLE_OWED.md`: the row the session began when S05a closed is made complete: `| TWS11 | TWS11S05a to TWS11S09c, TWS11S11a (reviews) | second look at the new permissions (knowledge.publicPages.*, knowledge.questions.*) and tenant tables, done on Opus at high | <all commits> |`. No row there: write it.
7. **`Screens built:`** in the report: each screen of S10c to S10f with its procedures and the test that proves it; then `Screens owed:` with what a report of S05a to S11a names and none of the four built. A line that is not `none` there is a gap for the chain session: the track is not ready. No row in `autobuild/UI_DEFERRED.md`.
8. Under `For the chain session:` in the report: `Deploy:` what the merge **will** do to the hosted deployment. GitHub's `migrate` and `deploy` jobs deploy nothing: claim nothing from them, and say that nothing of this track has been migrated or deployed. It holds: tenant migrations 4545 to 4549 (4546 and 4547 build an index concurrently, outside a transaction); no variable needed to start (`SITES_DOMAIN` optional); the feature `knowledge.profile` off; two new jobs, one hourly schedule. The line `Fable review owed before the merge: TWS11S05a to S09c, S11a`. Lines for TWS1 (`isOwnSite`), TWS4 (`askTenant`, own sites), TWS16 (`FactSource`, a reader of its own for internal files), TWS5 (public facts after website facts in `read.ts` and `rank.ts`, S05a item 5, if still open), TSI1 (what must stay in `extract.ts`: origin and audience, revived facts, `personalFact`).

## Read

- `autobuild/steps/TWS11-common.md`; `autobuild/CHAIN.md` "A track is finished when"; `autobuild/SPEC.md` "Requirements"; the sections of the documents named (by `grep -n '^## '`); the reports' first 40 lines

## Owns

- the documents and readings named; no code

## Do not change

- Code, tests, migrations, tools, limits. No suite is added to `tools/accept/suites.json`, so no time budget changes.

## Done when

- `Verify: exit 0` (common file) is in the report
- the commands of items 1 to 4 exit 0 (KWS16 has a reading of this step that is not null); `docs/acceptance/suites.json` has `pass` of this run for `check:selftest`, `kpi:k2`, `kpi:k4`, `test:e2e`
- the report has the 14 lines of item 5, `Screens built:`, `Screens owed:` and the `Deploy:` line, which starts its line
- `node tools/verify.mjs --only check` exits 0 (documents are checked too)

## For the reviewer

Compare the logs of items 3 and 4 with the report and `suites.json` (do not run the browser suites again). Compare readings, targets and claims of the documents with the code and the logs. Is any sentence true only when the feature is on, without saying so?

## Out of scope

- Repairs, merging `main`, the archive (the closing of the session).
