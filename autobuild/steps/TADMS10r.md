# TADMS10r · Repairs after review 1

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1201, Q41.1202, Q41.1211. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1201 Q41.1202
  Q41.1211`.

## Outcome

Every finding of review 1 is mended at its cause and kept from coming back by its case, or it is written down why it is none.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6.1 8`
- autobuild/reports/TADMS10.md, `Findings:`
- `packages/server/test/advertising/managed/review-1.test.ts` and the cases with `step` `TADMS10r`
- the files the findings name

## Owns

- `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `packages/db/migrations/tenant/4120_ads_managed.sql`,
  `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks,4123_ads_daily_look,4125_ads_clock,4126_ads_closed_accounts}.sql`,
  `packages/db/test/`, `packages/db/src/`
- `packages/server/test/isolation/`, `packages/server/test/isolation-inputs/`
- `packages/server/src/advertising/transport/{accounts,managed,reach,own,index,connected}.ts` (what TADMS07b and 07c wrote there),
  `packages/server/test/advertising/transport/`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `packages/server/test/advertising/managed/review-1.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Each finding, MUST and SHOULD: mended with a test that fails without the repair, or refused with the reason from the spec in
  `docs/DECISIONS.md`. No finding: one line in `docs/DECISIONS.md` that says so; the step then only runs its checks.
- A mistake in one of our migrations: contract section 5. A function that needs TADS's clock check goes into `4125_ads_clock.sql`
  with `create or replace`.

## Done when

- the report lists each finding with what was done and its test
- `attacks --step TADMS10r` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `node autobuild/steps/tadm-checks.mjs attacks --step TADMS10r`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS10r`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS10r` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Mended:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Did a repair open
something else? A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS00: judge 4121, 4122 and 4123 in their new forms.
- TADMS00 (review): judge 4123 in its new form.
- TADMS11b: `platform_api.ads_tasks_of` does not answer `opened_at`, so `since` of `advertising.details.get` comes from the columns of the request and is null where they do not tell. When a function of ours is written anew here anyway, let it answer `opened_at`, and let `since` take it.
