# TADMS29b · KAD22: money moved once and never too much

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1282`.
- Beside: one at a time of TADMS07, TADMS09b.

## Outcome

In a thousand histories of sixty days, with a second platform, refunds, lost answers and killed jobs, no more money leaves than was
paid in, none lies unseen, no account starves, and each of twelve planted faults is found.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1282, Q41.1240 to Q41.1243, and the row KAD22
- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-run.ts` (TADMS29a)
- `packages/server/test/advertising/managed/model/` (TADMS20b), `packages/server/test/advertising/managed/sim/`

## Owns

- `tools/kpi/ads-managed.mjs`, `tools/kpi/ads-managed-run.ts`, `tools/kpi/test/ads-managed.test.ts`
- `packages/server/test/advertising/managed/{histories.test.ts,histories/}`
- to mend a defect with its test: `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `docs/KPI_LOG.md`, `docs/HOWTO.md` ("Read a failing KAD22 history")

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `--only KAD22` with real database, jobs and claims on simulated days (scratch databases with the row of
  `platform.ads_test_clock`). Everything Q41.1282 lists occurs, with its share printed; a kind that never occurs fails the run.
- Every count of Q41.1282 is its own line; what a wrong answer of the simulated staff costs is counted apart.
- The twelve planted faults, each found within 100 histories, by wrappers in the runner.
- A failing history is shrunk, printed, kept in `histories/` and run by `pnpm test`; 40 seeded histories run in `pnpm test`, split
  so that no test passes 5 seconds; the six timelines run there through the real jobs.
- **The number of histories is not lowered to fit a time.** When 1,000 take longer than an hour: more children, or `--from` and
  `--runs` in parts whose sums the gate adds.

## Done when

- `proof KAD22` and `proof KAD22-planted` pass; the report has every count and share
- `histories.test.ts` with the six timelines and 40 histories passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/histories.test.ts tools/kpi/test/ads-managed.test.ts`, `node
  autobuild/steps/tadm-checks.mjs proof KAD22`, `node autobuild/steps/tadm-checks.mjs proof KAD22-planted`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS29b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS29b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Counts:`

## Out of scope

- Size (TADMS30a).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the list of Q41.1282 with the shares, one by one. Plant a
thirteenth fault of your own. A reviewer does not run the full `pnpm verify` (contract section 1).
