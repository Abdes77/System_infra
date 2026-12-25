# TADPS05d · [after TADS] A launch passes the pace whole, or is not begun [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS `plans/launch.ts` and the preview of a plan, whose answers this step extends.

**For the reviewer: look first at Q41.1304 and Q41.1306.** The pace of 20 % in 48 hours holds for each campaign and for the sum of
the daily budgets of the account. The last corrections of the spec there (end days that are past; an account held still by a start
that can never fit) were checked by its writer only.

Requirements: Q41.1304. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1304`

## Outcome

Before a plan version starts anything, the whole of it is held against the pace. If it does not fit, nothing is written, and the
answer names the largest budgets that pass now and when more will.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1304, Q41.1303
- autobuild/steps/TADP-types.md section 2
- packages/server/src/advertising/plans/ and its tests,
  packages/server/src/advertising/policies/{pace-rows,pace-verdict,pace-check}.ts
- autobuild/specs/TADA/SPEC.md, Q41.1412 (who reads `pace_too_large`)

## Owns

- packages/server/src/advertising/plans/launch.ts, the file of `previewPlan`, packages/server/test/advertising/plans/pace.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/pace-*.ts
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `after` of `judgeLaunch` holds **every** campaign of ours that runs in the account afterwards, also those of other plans; one left
  out is not counted in the sum and money would pass the pace (TADPS13a.md, "Plan changes needed"); a test with a second plan in the account.
- After the difference is computed and under the lock on `ads_settings`: no start and no raise in it, nothing is asked. Else, per
  account, `judgeLaunch` with the pauses of the difference done. Any account does not fit: nothing at all is written, for no
  account, and the answer is `{ code: 'pace_too_large', accounts: [{ accountId, campaigns, until }] }`.
- `previewPlan` gives the same list beside its answer and writes nothing.
- The claim still judges each change by itself.
- `launchPlan` already refuses for other reasons: those come first and keep their codes. TADA later adds `keepBudgets` to the same
  object: leave its input one object.

## Done when

- 1,000 swapped for 1,714 on the simulated platform: `pace_too_large`, no journal row, no paused campaign; for 1,200: launched,
  and the claim lets each change pass
- two accounts, one of which does not fit: nothing written
- a version that only pauses, lowers or changes a text is launched without a question to the pace
- a launch and a raise at the same time, both orders
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/plans/pace.test.ts
  packages/server/test/advertising/plans` passes, and so do `node autobuild/steps/tadp-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS05d` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS05d` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- What TADA does with the answer.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code limits money. Look
at: the last part of Q41.1304: `launchPlan` all or nothing. Both report files and the line `Reviewed on:`: contract section 2. A
reviewer does not run the full `pnpm verify` (contract section 1).
