# TADMS31r · Repairs after review 4, and what is still to be connected

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1253, Q41.1266, Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1253 Q41.1266
  Q41.1282`.

## Outcome

Every finding of review 4 is mended at its cause and kept from coming back by its case, or it is written down why it is none; the
proofs hold on the final code.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 8`
- autobuild/reports/TADMS31.md
- `packages/server/test/advertising/managed/review-4.test.ts` and the cases with `step` `TADMS31r`
- the files the findings name

## Owns

- `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `packages/server-admin/src/procedures/tenants.ts`, `packages/server-admin/src/lifecycle/delete.ts`,
  `packages/server-admin/src/advertising/`, `packages/server-admin/src/procedures/advertising/`,
  `packages/server-admin/test/advertising/`, `packages/api-contract-admin/src/advertising/managed.ts`
- `packages/server/src/advertising/limits/guard-input.ts`
- the connecting: `packages/server/src/jobs/index.ts`
- `tools/kpi/ads-managed.mjs`, `tools/kpi/{ads-managed-run,ads-managed-size,ads-managed-switch}.ts`,
  `tools/kpi/test/ads-managed.test.ts`, `docs/KPI_LOG.md`

## Do not change

- `packages/server/test/advertising/managed/review-4.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `packages/server-admin/test/advertising/review-4.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with
  what is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Each finding, MUST and SHOULD: mended with a test that fails without the repair, or refused with the reason from the spec in
  `docs/DECISIONS.md`. No finding: one line in `docs/DECISIONS.md` that says so; the step then only runs its checks.
- **Look again what is in `main` now** (`git ls-tree origin/main packages/server/src/advertising/`; the track session has merged
  it): this is the last step that changes code and is reviewed. TADI is there: `registerPageProof`, `giveUpPage` and
  `page-proof-leads.test.ts` as the brief TADMS16b says. TADA is there: `registerWantedPlatforms` and `wanted-platforms.test.ts` as
  TADMS13c says. Not there: the lines in `docs/DECISIONS.md` are exact. `connects` proves it, and also that the last list of kinds
  of `ads_due` holds ours.
- **Chain F's form for jobs of unpaid accounts** (contract section 6, point 39): there now: `advertising.accounts` and
  `advertising.deposits` have `account: 'records'` at their `defineJob`, and the tests of point 39 pass through the new runner. Not
  there: a line in `docs/DECISIONS.md` for chain F that names both with that value.
- TADY, when it is there, changes nothing here: `setFundsAlarm` and the comparison are TADM2's, and the gate stays shut.
- A change of `deposit-*.ts`, `held.ts` or the guard's port after this review: the line `Needs Fable:` of your report tells the
  orchestrator, because nobody on Fable has read it.

## Done when

- the report lists each finding with what was done and its test, and `Needs Fable:`
- `attacks --all` and `connects` pass: no case is left unrun, nothing shared unconnected
- `proof KAD17`, `proof KAD22`, `proof KAD2`, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server-admin/test/advertising`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS31r`, `node
  autobuild/steps/tadm-checks.mjs attacks --all`, `node autobuild/steps/tadm-checks.mjs connects`, `pnpm kpi:k1 --gate`, `pnpm
  kpi:k2 --gate`, `node autobuild/steps/tadm-checks.mjs proof KAD17`, `node autobuild/steps/tadm-checks.mjs proof KAD22`, `node
  autobuild/steps/tadm-checks.mjs proof KAD2`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS31r`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS31r` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Mended:`, `TADI and TADA:`,
  `Needs Fable:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Did a repair open
something else? Read the connecting of TADI and TADA, if any, as a change to tenant isolation. A reviewer does not run the full
`pnpm verify` (contract section 1).
