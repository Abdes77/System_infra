# TADMS17r · Repairs after review 2

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1220, Q41.1234. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1220 Q41.1234`.

## Outcome

Every finding of review 2 is mended at its cause and kept from coming back by its case, or it is written down why it is none.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6.17 6.18 8`
- autobuild/reports/TADMS17.md
- `packages/server/test/advertising/managed/review-2.test.ts` and the cases with `step` `TADMS17r`
- the files the findings name

## Owns

- `packages/server/src/advertising/managed/`, `packages/server/test/advertising/managed/`
- `packages/server/src/advertising/accounts/{identity,routes}.ts`, `packages/server/src/advertising/core/needs.ts`
- `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/test/`, `packages/db/src/schema/tenant.ts`
- `packages/server/src/procedures/advertising/`, `packages/api-contract/src/contract/advertising/managed.ts`,
  `packages/server/test/{isolation,isolation-inputs,isolation-jobs}/`

## Do not change

- `packages/server/test/advertising/managed/expected`: protected in this step. When it is wrong, report `STATUS: BLOCKED` with what
  is wrong.
- `packages/server/test/advertising/managed/review-2.test.ts`: protected in this step. When it is wrong, report `STATUS: BLOCKED`
  with what is wrong.
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Each finding, MUST and SHOULD: mended with a test that fails without the repair, or refused with the reason from the spec in
  `docs/DECISIONS.md`. No finding: one line in `docs/DECISIONS.md` that says so; the step then only runs its checks.
- A finding on the text of Q41.1234: `autobuild/SPEC.md` is not edited. Build the stricter reading, write it into
  `docs/DECISIONS.md`, and put it under `For the chain session:`, because TADI's Q41.1615 is the same text.

## Done when

- the report lists each finding with what was done and its test
- `attacks --step TADMS17r`, `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `node autobuild/steps/tadm-checks.mjs attacks --step TADMS17r`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS17r`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS17r` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Mended:`, `For the chain
  session:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Did a repair open
something else? A reviewer does not run the full `pnpm verify` (contract section 1).
