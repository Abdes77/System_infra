# TADAS06 · Platforms

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1409. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1409`

## Outcome

A rule without the AI says which one to three platforms a tenant uses, which it would use, and why each other is skipped.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-budget.md; packages/server/test/advertising/planner/cases/money.ts;
  packages/server/src/advertising/planner/{trades,forms,media,state}.ts
- packages/server/src/advertising/binding.ts, accounts/rows.ts; `ads_planner_settings` in packages/db/src/contract.ts
- docs/DECISIONS.md, "TADA: names that differ" (is `advertising/managed/` in `main`?); autobuild/specs/TADM/SPEC.md, Q41.1217
  and Q41.1222

## Owns

- packages/server/src/advertising/planner/platforms.ts
- packages/server/test/advertising/planner/platforms.test.ts, packages/server/test/advertising/planner/wanted.test.ts (only with
  TADM)

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `choosePlatforms` and `SkipReason` of Q41.1409 word for word, pure; `budgetUsdCents` is the budget as TADA-budget.md says.
  `PlatformOrder`: one list per `BusinessKind`; the default order is a constant here; `readOrder(settings)` takes staff's or the
  default and never lets a list without one of the five platforms, with one twice or with Amazon through.
- `accountsFor(db, …)` makes `accounts` from TADS's rows: `ready` when active, usable, payable, with an identity where the
  platform needs one and a binding; with TADM from `accountStates(db)`.
- **`use` alone is TADM's list** (NOTES section 8): `registerWantedPlatforms` gets a provider that calls `choosePlatforms` with
  the inputs of the last run and every platform that is not `not_possible` given as `ready`, an account that does not exist with
  an empty `id`; it answers `use`'s platforms in order, null before the first run, and never `use` plus `wanted`.
- TADM is not in `main`: export the provider as `wantedPlatforms(db)`, connect nothing, and write one line for TADM in
  docs/DECISIONS.md with the call it adds. TADM is there: connect it, with one test through both.

## Done when

- `platforms.test.ts` runs every case of `platforms.json`; 2,000 generated inputs: never more platforms than the budget allows,
  never Amazon, `only` honoured or none, every platform stands in `use`, `wanted` or `skipped`
- the provider's list is never longer than the number the budget allows
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/platforms.test.ts packages/server/test/advertising/planner/imports.test.ts`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS06` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `For TADM:`, `Size:`

## Out of scope

- Opening accounts (TADM). The order's procedure (TADAS13).

## Review

By an agent that did not see the work, on Opus at high effort. The call for TADM and the call for the plan side by side: can
either open or use a platform beyond the number? A reviewer does not run the full `pnpm verify`.
