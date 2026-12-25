# Review of TAB4S05b · Questions about a tenant's own things

No changes needed.

No frozen contract file and no path the builder may not change was touched, by the step or by this review.

`runner.ts`, `tenant-store.ts`, `tenants.ts`, `home.ts`, `choose.ts` are in packages/server-admin/src/experiments/propose; the tests in packages/server-admin/test/experiments/propose.

## The questions of the brief

- **A value that outlives a tenant's turn: none found.** The home, its set of settled holders (tenant-store.ts line 61), the subject, the question and the route are made inside `askTenant` (runner.ts from line 390) and handed to nobody. `tenants.ts` keeps nothing. What the turns of one pass share are counts, the clock and the signal.
- **A write without the tenant in it: none found.** Every statement on `tenant.experiment_proposals` names `tenant_id` (tenant-store.ts lines 67, 117, 183, 283), beside the row protection of the table, and every write goes through `commitChange`. Reads put the `where` in brackets before the tenant is added, so an `or` in it cannot open it.
- **An error or log line with a word of the tenant: none found.** Audit row and event hold kind, state, codes, test id, rev and proposal id (lines 93 to 100), not the subject. Database errors pass `ownErrors`; the two that pass as they are (`TenantNotFoundError`, `ForbiddenError`) hold an id or nothing. Reports drop the message (`reportableError`, `fleetErrorCode`).

## What else was read

- **Order of `begin` and `finish`:** as the brief says. Room first, then the row, then the dollar; in `finish` the row is read, then the money, then the row with its holder and lease. `tried_before` does not settle twice.
- **The turn:** tidying and entering come before every question whether something new may be asked. The runtime is read again before `begin` (runner.ts line 413), after the answer (line 318) and before each `afterWritten` (line 203). The route of the request is the one of the second read.
- **`nextTenant`:** the second claim is needed and right; without a kind no query is made.
- **The new `exempt` entry in packages/server-admin/test/tenant-access/logged.test.ts**, which the builder asked to have looked at: right. It is one line of the staff worker, no staff request reaches it, and its writes log themselves.
- **store.ts, outside "Owns":** the reads moved to home.ts with the same SQL conditions; it avoids a second copy.
- **Tests:** they run on the real databases; the only stand-ins are the model, `fetch`, and the faults of tenant-faults.ts. Attack 14 leaves `modelHooks.languageModel` unset. Attack 2 takes its tables from the catalogue and proves that the search finds the mark where it belongs.

## Seen and left, all low

- Figures that are no JSON (a `bigint`) end as `not_asked`, at no cost, but the subject was then never asked and comes first again the next day. For the platform that takes one of five places; a tenant has one place, so its other subjects would wait until the kind is repaired. It needs a fault in the code of a kind, and cases of this step and of TAB4S05d fix the behaviour (tenants.test.ts line 269, runner.test.ts line 583). A check of the figures in `knownOf` (choose.ts), as for the version in use, would close it.
- When the call that settles fails, it is not tried again: the row says the true cost and the month keeps the dollar. This errs on the safe side and is in docs/DECISIONS.md.
- The seven days count from the moment of the question, not from the start of its pass. A tenant whose turn comes earlier in a later walk is asked on day 8 instead of 7. Never sooner than a week.
- With testing off for a tenant or kind, a paid answer is dropped, and an earlier `written` row waits. The brief names only the runtime there; the builder's wider reading is in docs/DECISIONS.md.

## What was run

- `tab4-checks.mjs tests --attacks '1,2,14,20' …`: 609 tests passed, with every attack.
- `pnpm test:split …/tenant-store.test.ts`: 21 passed.
- `tab4-checks.mjs names`, `verified` ("the full verify saw exactly this code") and `report`: passed.
- `verify.mjs --only typecheck`, `lint`, `check`: ok. The full verify was not run, as TAB4-common.md says for reviewers.
- The builder's trial of taking out five parts to see the tests go red was not repeated.
