# Review D of TINB4S09: commit 7c6c7c0f58 and F-TINB4-S09a-1

Verdict: PASS. No defect of medium or higher. F-TINB4-S09a-1 (low) happens, was shown through the real runner, and is repaired.
No full `pnpm verify` was run for this review.

## Commit 7c6c7c0f58

- **`writeLeads`, which refusals end the fill.** Only a `ValidationError` of the store. A permission (`ForbiddenError`), a conflict after five
  tries (`ConflictError`), a tenant whose places are taken and a database fault are other classes: they are thrown and the queue tries again.
  In this write a `ValidationError` is a rule of the workspace (`rule_failed`, `rule_error`), a unique value or a value the type refuses, so not
  a passing state; `field_not_ready` comes from queries only. Read in the code; no test injects a database fault here.
- **Lost silently, low, repaired.** The values stay on the merged lead, which names the kept one, but nothing said that any were refused. The
  audit row of step 6 now names the fields (`notCarried`: ids, no value). `leads-merge-refused.test.ts` asserts it (red before).
  Limit: when a run dies between a partly refused fill and the end of step 6, the next run does not know the refused fields and names none.
- **Migration 3639.** Additive, `concurrently if not exists`, no-transaction header, in `schema/tenant.ts` and `inbox-tables.test.ts`. The number is
  free in every remote branch this clone knows (nothing was fetched); its neighbours are 3638 and 3700. It applies after higher numbers.
- **The limit in `unsent-meeting.test.ts`.** The counts of reads and pages make it stronger on work done. On time it is slightly looser: the
  quickest sweep counts, before it was the average. The counts had no lower end, so a sweep whose reads were not counted would have passed:
  now also more than 25 reads (60 measured). Reads of the record store go past the counter.

## F-TINB4-S09a-1, low: closed

Before: 20 rounds in ten minutes of a shut account, each with two audit rows and two events, for as long as the account was shut.
Now a merge looks again every 30 seconds only while the open write is younger than five minutes. Then it ends, and the sweep passes it by until
that write has ended (`waitsForWriteSql` of `leads/match.ts`). In a shut account neither writes anything. After it opened, one sweep has the write
ended and the next resumes the merge: at most about ten minutes, before it was half a minute.
Test: `packages/server/test/inbox/leads-merge-shut.test.ts` (real dispatcher, runner, sweep and billing stage), red on the old code.

F-TINB4-S09a-2 and F-TINB4-S09a-3 stay open and were not worked on.

## Checks

- `inbox/leads/`, `inbox/sweep`, both `leads-merge-*`: 461 passed.
- `unsent-meeting`, `dead-run`, `procedures/inbox-leads`, restore of the leads, `packages/db/test/inbox*`: 202 passed.
- `isolation/inbox`, `jobs/accounts`: 75 passed.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: ok. K1 and K2 were not run.

`SHARED WITH TEVL2:` none. Frozen contract files changed: none. Copied files: none.
