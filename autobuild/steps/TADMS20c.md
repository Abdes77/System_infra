# TADMS20c · Doubt about money, and the list

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1242. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1242`.
- Beside: one at a time of TADMS07, TADMS09b.

## Outcome

A transfer without an answer is looked for and never repeated; every line of TikTok's list is given to a row or shown to staff; and
silence is never taken for proof.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1242
- `packages/server/src/advertising/managed/{deposit-match,look-times,deposit-store,deposit-job,find}.ts`
- `packages/server/src/advertising/sync/pages.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-find.ts`,
  `packages/server/src/advertising/managed/{deposit-job,deposit-store}.ts`
- `packages/server/test/advertising/managed/deposit-find.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The list is read with `readPages`; only a complete read is matched, all of it in one transaction with the rows locked;
  `transfers_read_at` is the instant the read began.
- `settleDeposit(tx, { depositId, was, note })` for the staff (TADMS27), with `failed_how` `staff`.
- An entry without a row: `outside`, `done`, the task with the external id as subject. The time without a permitted read goes to
  `paused_seconds`.

## Done when

- `deposit-find.test.ts`: the timelines 1, 2, 3 and 5 through database and simulator; a list that breaks off concludes nothing; an
  entry of another account in the list is not used and raises the alarm; two readers at once
- `attacks --step TADMS20c` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-find.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS20c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS20c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Losses (TADMS21).

## Review

By an agent that did not see the work, on Opus at high effort. Let the same money appear twice, late, taxed, and under another
account's id. A reviewer does not run the full `pnpm verify` (contract section 1).
