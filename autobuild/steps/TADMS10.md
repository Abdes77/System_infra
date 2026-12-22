# TADMS10 · Fable review 1: isolation

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1201, Q41.1202, Q41.1210, Q41.1211, Q41.1227. Print them in full: `node autobuild/steps/tadm-checks.mjs req
  Q41.1201 Q41.1202 Q41.1210 Q41.1211 Q41.1227`.
- Beside: one at a time of TADMS07, TADMS11b, TADMS12b, TADMS09b, TADMS18c.

## Outcome

Someone who did not see the work has tried to give one tenant another's account or place, or to learn of it, through the tables, the
functions and the door, and has written down what worked.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1201, Q41.1202, Q41.1210 to Q41.1212, Q41.1227
- `packages/db/migrations/tenant/4120_ads_managed.sql`, `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks}.sql` and
  their tests in `packages/db/test/`
- `packages/server/src/advertising/managed/{door,target}.ts` and their tests;
  `packages/server/test/advertising/managed/attacks/{swapped-ids,lying-platform,foreign-ids}.json`

## Owns

- `packages/server/test/advertising/managed/review-1.test.ts`
- `packages/server/test/advertising/managed/attacks/{swapped-ids,lying-platform,foreign-ids}.json` (added cases)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **You report; you change no product code.** Own cases first, before you read the builders' tests. A case that holds becomes a test
  in `review-1.test.ts`. A case that does not hold becomes an attack case with `step` `TADMS10r` and a finding in the report: where,
  what happens, how serious (MUST or SHOULD), what would mend it.
- Look at: a slot whose tenant is null; `ads_unknown_accounts` as an oracle; `ads_task_put` with a foreign tenant; `p_now` without a
  check (contract section 6, point 1: should 4115's clock check be added in a file 4124?); the state of a request that contradicts
  its columns; the identity columns; the order of locks; what `erp_admin` may do to `ads_slots`; every path to `sendManager`.

## Done when

- `review-1.test.ts` holds at least ten cases of your own and passes
- the report has `Findings:` (each with its severity, or none) and `Looked at:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS10`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS10` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Findings:`, `Looked at:`

## Out of scope

- Mending (TADMS10r). The rows of TADMS09b: review 3 or 4 reads them.

## Review

None of its own: this step is the review, by an agent on Fable that did not see the work. What it finds is mended and reviewed in
the next step.
