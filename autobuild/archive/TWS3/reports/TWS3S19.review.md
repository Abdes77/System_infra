# Review of TWS3S19 · The documents

Nothing outside `autobuild/` and `docs/` was changed. No frozen contract file was changed by the step or by this review.

## Found and repaired

1. **Serious. `docs/RUNBOOK.md`, restore of a whole database: answers given after the list was written were lost unseen.** The database that is replaced can go on serving between step 1 and the switch. New step 4: do steps 1 and 3 once more right after the switch.
2. **Serious together with 1. The SQL could switch advertising on.** `set marketing = t.marketing` wrote the newest answer of the list over the restored row, so a second run on a database that serves already could undo a refusal given there. It is now `v.marketing and t.marketing`: the file only takes away.
3. **Medium. Step 1 could say "nobody answered" when it had not looked.** Through a pooled address `set app.tenant_id` and the question can land on two connections; the row rule then gives no row, without an error. Now one transaction (`psql -1`, `set local`), and the text asks for the direct address. What to do at a line `NOT READ` was missing and is added.
4. **Medium. Two other ways back to an older state did not lead to the section**: the nightly copy at another host, and the switch to a standby that was behind. Both have a line now, and the section says which moment counts for each.
5. **Medium. `docs/HOWTO.md`, "Keep a visitor's trace", step 4, named the wrong pattern.** `clearStepVisitor` does nothing when advertising alone ends; who copied it for a table with an address would have kept the address. Now `clearOutcomeVisitor`.
6. **Medium. `docs/HUMAN_TODO.md` 12.TWS3-2 could not be carried out as written**: on a website without `sites.tracking` the answer is always `nothing`. It now names a test company of our own with the feature.
7. **Asked for by the orchestrator during the review:** "TWS3-F6 is settled before `sites.tracking` is given to any company" stands in the `Deploy:` line of `TWS3S19.md` and of `docs/BUILD_REPORT.md`, in `docs/RUNBOOK.md` and in 12.TWS3-1, and in the spec of TWS3B.
8. Low. 12.TWS3-1 had its "Confirm" line twice. `docs/BUILD_REPORT.md` and the spec of TWS3B named the findings F1 to F5; there are six. Waiting page views go within 25 hours, not "a day".
9. Low. `docs/BUILD_REPORT.md` and TWS3-F1 said the slower reading of KWS12 "points to the machine". Now only: the cause is not proven. NOT MET stands.

Two lines were added at the end of `docs/DECISIONS.md` (points 2 and 7).

## The SQL, statement by statement

Read against `takeBack`, `forgetVisitorsOf`, `clearOutcomeVisitor`, `clearStepVisitor`, `giveAnswer` and migrations 4520 to 4525 and 3818.

- **Wrong person:** every statement joins on website and visitor; ids are made anew for each visitor, so somebody who refused and said yes again is another visitor.
- **Another company:** the tables have forced row security and `erp_migrator` may not pass it; the proofs are compared with the company by name too. The statements that delete everything rest on row security alone, so they must be run as `erp_migrator`, as the text says.
- **Halfway:** each company is one transaction; a missing or broken list is an error and the loop prints `NOT DONE`.
- **Left as it is:** it deletes a little more than a refusal on the website; the text says so.

Tried once, small, as `erp_migrator` in `erp_e2e`, in a transaction that was rolled back: six visitors of two companies, among them one with the same ids in both. The one who refused was deleted, three lost their advertising data, a restored "no" stayed "no", the untouched one and the other company were as before, and a second run gave 0, 0, 0. The list had no website behind it there, so putting the proofs back was not tried again; that statement is unchanged. The `psql -1` form was tried with a setting, not with the loop.

## Read and found true

- Commit `e7a26f6740`, the line in `e2e/README.md`: workspace `gallery`, one browser context and one proxy for each visitor, header `x-test-country`.
- Forgetting a person: the steps, button texts and refusals against `ForgetDrawer.tsx`, the catalog, `site-visitors.ts` and `onlyThePerson`. The page finds nobody today, and the text says so.
- `docs/ARCHITECTURE.md` and `docs/HOWTO.md`: the names, paths, cookies, times, jobs, lists and tables I looked up exist as written. The commands of the recipes were not run again.
- `docs/BUILD_REPORT.md` against `docs/KPI_LOG.md` and `autobuild/kpi.json`: KWS11, KWS12, K1, K2, K4 agree.
- `Deploy:`: 3818 and 4520 to 4525 are the only migrations of the track, `CLIENT_COUNTRY_HEADER` its only new variable.
- TWS3B: the briefs of S20 and S21 agree with the code that is there (lists, `seedOutcome`, `--part` of KWS11, free numbers 4526 to 4529). What they say of TADI cannot be checked before TADI is in `main`.
- Public repository: I found no step-by-step account of an unrepaired weakness. `docs/THREAT_MODEL.md`, "What remains", gives sizes of accepted limits on load, older than this step; left as it is.

## Run

`owner-docs.mjs`, `report.mjs --extras`, `runbook.mjs`, `frozen.mjs --reviewed`: exit 0 on the files as they are now, before this report was written. Not run, because of the measurement on this machine: typecheck, lint, check and every test suite; the gate runs the first three.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `e2e/README.md`
