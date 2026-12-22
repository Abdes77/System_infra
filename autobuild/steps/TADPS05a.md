# TADPS05a · [free] Pace: what runs, what ran, and the verdict, as pure functions [REVIEW ON FABLE, see PLAN_NOTES]
Mark: free. It needs nothing that is missing: the judgement of Q41.1304 and the list of Q41.1306 over plain values of our own.
Reading them from rows and calling the verdict in the claim are TADPS05b to TADPS05d.

**For the reviewer: look first at Q41.1304 and Q41.1306.** The pace of 20 % in 48 hours holds for each campaign and for the sum of
the daily budgets of the account. The last corrections of the spec there (end days that are past; an account held still by a start
that can never fit) were checked by its writer only.

Requirements: Q41.1301, Q41.1303, Q41.1304, Q41.1306. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1303
Q41.1304 Q41.1306`

Beside: TADPS06a (disjoint files).

## Outcome

From plain rows of an account comes what runs and what the pace is asked with. Given that, what ran 48 hours ago and one change,
the answer of the pace is one pure function: go on, wait until then, refuse with the largest budget that fits, or cancel. A whole
launch is judged the same way.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/steps/TADP-types.md sections 1, 2 and 5
- autobuild/SPEC.md, with `req`: Q41.1301 to Q41.1306; "Decisions taken by default" 1 to 4 and 13
- packages/server/src/advertising/pace.ts, packages/server/test/advertising/pace.test.ts
- packages/server/test/advertising/policies/cases/{pace-state,pace-sums,pace-verdict,pace-launch}.json and cases.ts

## Owns

- packages/server/src/advertising/policies/pace-state.ts, packages/server/src/advertising/policies/pace-sums.ts,
  packages/server/src/advertising/policies/pace-verdict.ts
- packages/server/test/advertising/policies/pace-state.test.ts, packages/server/test/advertising/policies/pace-sums.test.ts,
  packages/server/test/advertising/policies/pace-verdict.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/pace.ts, except for a defect that a case proves (say so in the report)
- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Signatures, order and meaning: section 2 of TADP-types.md. Only `pace.ts` decides amounts; these files never repeat its
  arithmetic.
- `paceState` alone decides what counts as running, what is settled and which sum is noted; TADPS05b only reads rows for it, and
  the KPI tool uses it too.
- `PaceAnswer` has no member that allows what another judge refused. TADPS05c calls `judgePace` only after the guard said
  `allowed`.
- The drop of entries in `withSum`: what is older than the last entry above 0 at or before `now` less 48 hours goes, that entry
  and all after it stay; above 200, of two neighbours the higher goes, never the last one and never the one `sumAgo` answers.
- A property test over 2,000 generated histories of 20 days (starts, raises, cuts, pauses, end days, swaps under new ids, gaps;
  each change ends `applied`, `failed` or late, so that what is in flight may never have run; the generator pattern of
  packages/ads-signals/test/random.ts): only what `judgePace` lets go on is applied; after each start or raise outside the slow
  start the running sum is at most 1.2 times the sum that ran 48 hours before, in the slow start at most the half; no campaign is
  raised twice in 48 hours or by more than 20 %; no `waiting` start waits longer than 9 days when nothing else changes. The test
  keeps its own record of the truth and does not use `sumAgo` for it.
- Three planted faults in the test itself (the swap not counted, the start in flight forgotten, the gap counted by days) are each
  found by that property, and so is a fourth: the sum noted with what is still in flight.

## Done when

- every case of `pace-state.json`, `pace-sums.json`, `pace-verdict.json` and `pace-launch.json` passes
- the property holds and finds the four planted faults
- equal questions with items and entries in another order give equal bytes
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pace-state.test.ts
  packages/server/test/advertising/policies/pace-sums.test.ts packages/server/test/advertising/policies/pace-verdict.test.ts
  packages/server/test/advertising/pace.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS05a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS05a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Rows, transactions, `first_active_at`, the journal, the launch itself.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code limits money. It
covers `pace.ts` of TADPS04a too. Look at: Q41.1304 and Q41.1306 as pure functions, and `pace.ts` of TADPS04a. Both report files
and the line `Reviewed on:`: contract section 2. A reviewer does not run the full `pnpm verify` (contract section 1).
