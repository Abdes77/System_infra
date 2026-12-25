# TADMS29b · KAD22: money moved once and never too much

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1282`.

## Outcome

In a thousand histories of sixty days, with a second platform, refunds, lost answers and killed jobs, no more money leaves than was
paid in, none lies unseen, no account starves, and each of twelve planted faults is found.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.23 6.24 6.25
  8`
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
- **Closed accounts** (contract section 6, points 23 to 25), in the histories with a forced closing, a deletion or a closing by
  billing, at both platforms: a campaign is switched on or made at the platform afterwards. Two more counts: new spending that
  `ads_closed_accounts()` and an open task do not show 2 days after its figures are there 0; readings that failed and are shown as
  whole 0. One more planted fault: `closed_not_watched`.
- **Tax** (contract section 6, point 31): taken from the balance by day and on top of transfers, as the model of TADMS20e has it;
  both bounds of point 36 have a count of their own, each 0, and our cost is printed. The runs register the stand-in comparison;
  one run in twenty begins without it, and no money goes in until it comes. Three more planted faults: `gate_removed`,
  `write_off_on_yesterday`, `tax_as_spending`. An account is released and paused again on one day in some histories (point 32).
- The twelve planted faults of Q41.1282 and that one, each found within 100 histories, by wrappers in the runner.
- A failing history is shrunk, printed, kept in `histories/` and run by `pnpm test`; 40 seeded histories run in `pnpm test`, split
  so that no test passes 5 seconds; the six timelines run there through the real jobs.
- **The number of histories is not lowered to fit a time.** When 1,000 take longer than an hour: more children, or `--from` and
  `--runs` in parts whose sums the gate adds.
- No suite is added to `tools/accept/suites.json` (contract section 4): the command stands alone, and the report says "not in the
  acceptance run yet".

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

## From steps that were built before

- TADMS20a (review): two transfers back that stand in exactly the ratio of the tax (-100 and -119) can be matched to the wrong row, so "put in" may be up to the tax too low. Look at it, and let KAD22 draw such pairs.
- TADMS20b: an entry that TikTok lists 5 days late can stay unseen for up to about 12 days after the money moved, because `readListFrom` looks 48 hours back and 35 days once a week (Q41.1242), while Q41.1282 counts 8 days. The model counts the 8 days from the listing. Count the same way, or as TADMS24 left it. `autobuild/reports/TADMS20b.md` lists nine wrong variants that the model's four counts do not find, among them a month's base that is too high: KAD22 should find them.
- TADMS20b: in this repository's fast-check (5.0.1) `fc.assert` returns a promise: every property test awaits it.
- TADMS20b (review): take over `over_month`, let staff also answer too early, and count "nobody could know" only for money we did not ask for.
- TADMS20b (review): `Account.claim(limitMinor, send)` has a new first argument; `Entry` has `askedMinor` and `shown`; `wrongs` has `over_month`; `faults` has nine members.
- TADMS20e: random histories find `entry_astray`, `loss_behind_doubt` and `blind_loss_stands` too rarely: run them as the named histories of `model.test.ts`. The list is read from 35 days back before every write-off. A suspended account is written off by staff only.
- TADMS20e (review), TADMS20d: the simulated staff go by the entry they see on TikTok's page and answer through `deposits.settle`; its refusals (`listedFrom`) are part of the histories, and `failed_by_amount` is a planted fault.
