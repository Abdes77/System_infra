STATUS: DONE

TAB4S03c, what earlier tests taught, and whether a test is worth starting. `P` is packages/server-admin/src/experiments/propose, `T` is packages/server-admin/test/experiments/propose. New: P/taught.ts, P/worth.ts, used in P/runner.ts.

Verify: exit 0 in 4439 s

## Done when

The gate's own command, `node autobuild/steps/tab4-checks.mjs tests --attacks '10,16' packages/server-admin/test/experiments packages/server/test/experiments` -> `tab4-checks: 1400 tests passed, with every story, attack and count asked for` (exit 0). The cases below are in it, on the real database.

- `TAB4 attack 10`: T/worth.test.ts, through `runProposalTick`: figures that throw, that never answer (5 s) and no history (`daysFor50: null`), each for the platform and a tenant: the row is `too_few` with `no_forecast`, its versions are kept, the failure is reported by a code, no test is open. The figures that throw or are silent stand in place of `baselineOf` / `tenantBaselineOf`; the null is a real one.
- `TAB4 attack 16`: T/taught.test.ts, through `runProposalTick`: 200 units a version, two sources that are tenants' ids, one paying company. The recorded request holds neither id, nor the test's id, name, staff id or year, nor a figure of the lead; it does hold the versions, the outcome and `units` 200 / 200. The subject holds the company, because the kind gave it: see "For later steps".
- A tenant's question: "of a tenant holds its own earlier results and none of another tenant or the platform", two tenants with the same kind and subject, asked both ways. It looks for the other tenant's words and figures; no test of the platform is planted in it.
- The border: "goes when it needs exactly the longest time of its kind, and not with one day more", both homes.
- Histories: "without an ended test of its kind has no forecast; with one, on another subject too, it has" (both homes, 2,000 units in `a`, the days compared with `forecast` of `@erp/experiment-rules`); "has a forecast from one paying company, without any ended test, and none without" (60 signups older than the goal's 7 days). With one payer in 60 the forecast has days, but more than the kind's 30, so the answer there is `too_few`, not `go`.
- Do the cases bite: six single changes of the source, each tried and put back: `<` for `<=` at the border, null as `go`, no check of payers, 49 for 50, payers of the watch counted, the watch's figures for those that decided. Two of them first showed assertions of mine that passed anyway (`toMatchObject` with an empty object); those are now `toEqual`, and each of the six turns at least one case red.
- docs/DECISIONS.md: `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'at least 50 units in each version' 'no forecast counts as too_few'` -> `docs/DECISIONS.md has 2 texts`.
- `node autobuild/steps/tab4-checks.mjs needs TAB2` -> `TAB2 merged`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each. Also `pnpm test packages/server-admin/test/tenant-access packages/server-admin/test/gate` -> 141 passed.
- The full `pnpm verify` was not run by me (TAB4-common.md: the track session runs it). `verified` and `report` of the gate read this file and were not run either.

Rule 14: nothing searched outside the repository, nothing added, nothing copied: the step is specific to this product. Reused: `draftForecast`, `baselineOf`, `tenantBaselineOf`, `platformResultInput`, `tenantResultInput`, `answerOf`, `reportFailure`.

Deviations:
- Existing tests changed: `pass` of T/runner.test.ts and T/tenants.test.ts now hands in an `afterWritten` that does nothing, through the seam that was there. Their kinds have no history, so the real `afterWritten` now makes `too_few` of rows that 15 cases expected as `written` (seen red first). No case and no assertion was changed; what `afterWritten` does is told in worth.test.ts.
- Outside "Owns": `ProposalHome` has a new member `endedTests(kind, subject, most)`, in P/home.ts, one query for both homes.
- New helper for tests: T/ended-tests.ts.

Skipped: none.

Settled details:
- "Fewer than 50 units in a version" counts every version of the test, dropped ones too. "Each compared version" for an amount is `a` and each version that has a lead. One of them too small hides the leads of all.
- A hidden figure is an empty object (`units` or `leads`), in the shape `EarlierTest` already had.
- The last ten are ordered by their end, then by id.
- A test whose figures the rules refuse (`invalid`) is told without figures and reported by a code. Any other fault is thrown, so the row is dropped before a dollar is reserved.
- `codes` is `too_few` when there are days but too many, `no_forecast` otherwise.
- The model reads "Not known." where the forecast has no days and little history; "not to be expected" would be a claim. With 50 values or more and no days it still reads "not to be expected".
- `afterWritten` throws `unknown_kind` for a kind nobody registered, so the runner tries it a day later.
- The runner's log line and `asked.state` still say `written` for a fresh answer that became `too_few` in the same pass: they tell what was saved of the question.

For later steps:
- TAB5: a proposer's `subjects` and `current` name plans by key, never by a company's name, and a plan made for one prospect is no subject. The engine shows both to the model as the kind gives them and cannot check it.
- TAB4S03d: `usualFigures(home, kind, subject, goal, now)` in P/worth.ts is the one place where the usual figures are read. The 5 seconds are around the whole forecast in `worthStarting`, so figures of the kind asked inside it share them.
- TAB4S04b: `worthStarting(home, kind, subject, share, now): Promise<Worth>`; `NEW_VERSION_SHARE` (2,000) is used twice in P/runner.ts, in `afterWritten` and in `forecastOf`. A row that may go is left `written` unchanged, without a forecast and without `enter_after`, so until that step it comes again every pass and takes one of the five places. A silent figure costs a pass 5 s for the question and 5 s for the answer.
- TAB4S04b, S05c, S08a: T/ended-tests.ts has `newKind(scope, over, subjects)`, `plantEnded(where, kind, over, totals)`, `endedBefore(now, days)`, `chose(version, n, hits)` for both homes.

Findings: none
