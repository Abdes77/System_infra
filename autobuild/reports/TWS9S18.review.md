# Review of TWS9S18 "The track on today's main"

Covers the step's diff (22443240c..b8629ad02) and the merge commit 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9, which had no reviewer yet. One product defect of the merge was found and repaired, and three gaps in the tests were closed. Nothing of the step's own changes had to be changed.

## Problems found and what was changed

1. **SHOULD, repaired (the merge): `/api/pay/:token` never wrote the line `db.mismatch`.**
   The merge made the pay route answer a moving tenant and a lost database "as everywhere". The third hosting error of main, `DatabaseMismatchError`, was missed: the route throws its errors under a name of its own (`namedError`), so `app.onError` could not recognise the class, and the line `db.mismatch {"routed":"<id>","own":"<id>"}` that docs/RUNBOOK.md ("What TENANT_MOVING and db.mismatch mean") tells the operators to look for was not written for this route. Main tests that line for the client app, the portal app and the staff app.
   Change: `packages/server/src/routes/payments-pay.ts` calls `logDatabaseMismatch(error)` before it throws; the answer stays 500 and reported, and the app writes no second line. Test: `packages/server/test/tenant-payments/open.test.ts`, "or the database is not the one it was routed to" (failed before the change with `expected [] to deeply equal [ 'db.mismatch ...' ]`). One line `- TWS9S18: (review) ...` at the end of docs/DECISIONS.md. The hook swallows its errors as the inbox hooks of main do and is left so.

2. **SHOULD, test added (the merge): the move was tested in the state `moved` only, where Stripe is never asked.**
   The brief's question "can a page at Stripe be left open twice?" is decided in the state `read_only`: the row is read, Stripe makes the page, and only the storing is refused. New case "or the tenant may only be read for its move": two visits answer 503 with `Retry-After: 30`, nothing is stored, no audit row and no event; after the move the address leads to the one page Stripe made, three requests to Stripe carried the same body (one idempotency key), one page exists, and nothing of the move is logged. It passed without a change to the code: a page is not left open twice.

3. **SHOULD, test strengthened (the merge): the report of a lost database was not looked at.**
   "or the database cannot be reached" checked the answer only. It now also takes what goes to the operators: one report, with `code` and `syscall` of the failure, the route by its pattern, and no token.

4. **SHOULD, test strengthened (the step): the audit rule named its three kinds by hand.**
   `audit.list` gives `{}` for the kinds `payment`, `payments` and `payment_account` to a reader without `customize`. The new case now also reads `packages/server/src/tenant-payments/` and fails when the code writes a row of a kind that is not among them, so a later kind cannot leak past the rule unseen (15 objects of 3 kinds today).

## Checked and found right

- **The merge, entry by entry.** `git show --remerge-diff` for packages and tools, and a scan of all 41 files both sides changed: every line either side added is in the merged tree, except lines that were rewritten to hold both (test titles, counts 62 and 57 keep tables, one comment, two import lines, the hash of the frozen file). Of the files only one side changed, three differ from that side, exactly the three docs/DECISIONS.md names: `routes/payments-pay.ts`, `test/tenant-payments/open.test.ts`, `test/network/harden.test.ts`. Nothing lost or doubled in: the contract, the feature keys, `PlatformApi` and its implementation, `TENANT_TABLES`, the grants of `client-role.extras.json`, the isolation inputs and the surface list, the jobs and the cron list, `OPEN_ROUTE_LIMITS` (distinct prefixes, so the order decides nothing), `PRIVATE_PATHS`, the test plans, `ALONE_FILES`, the pins, the catalog of packages. `docs/contracts/tenancy.md`: no line of main removed, three of the track added, the hash equals the record line; `node tools/checks/frozen.mjs --reviewed` passes.
- **The pay route (the one product file that differs from both sides).** The token: the branch for a moving tenant writes no log line and answers the page without a way back; the branch for a lost database copies `code`, `syscall` and `severity` only, and the message still passes `withoutToken`; the reporter sends message, stack and request id, never an address; `privatePathStage` still covers an answer of `onError`. An error raised inside a started transaction is not copied as "unavailable" (the mark is on the original), so a half-done write still answers 500 (the case with `pg_terminate_backend`). A page twice: see 2.
- **The step's three repairs.** The audit rule (a permission rule, reviewed as one): `customize` is the grant of all four `payments.*` procedures; the rule sits after the counter and file rules and before the money rules; the list, the CSV and the JSON-lines export share `auditItems`; no other reader of audit rows or outbox events gives payments to a member (webhooks offer `record.*`, the change feed holds records). The hook: a hosting refusal answers 500 without an alarm, a lost database is still reported; a write is refused when the transaction is entered (`hosting.enter`), before `apply`, so `payment_account_put` and `payment_account_set` are never left without their audit row. The staff members: all three files remove theirs; no other payments test makes one.
- **Time limits.** Recomputed from `tools/accept/suites.json` of main, the track, the merge and now: no suite lost, none above main's limit, core 12,600 s, all 16,120 s. Each changed limit is at least 1.5 times its longest known time, from the recorded entries of all 190 versions of `docs/acceptance/suites.json` and the reports the builder cites: `signin:takeover` 40 (22.1), `signin:routes` 25 (13.5), `signin:existing-sessions` 25 (13.8), `signin:library-facts` 25 (14.2), `workflow-permissions` 55 (33.5), `logs:slow` 45 (27.8), `egress:attacks` 25 (16.6, 1.51 times), `regions-messages` 15 (1.8), `billing-stage:matrix` 35 (20.6), `rehearse:recovery` 45 (27.6).
- **Point 5 with my own eyes.** Deletion deletes `platform.payment_accounts` beside main's `api_key_hours`; the restore keeps the three tenant tables and lists the account as kept outside; the export takes tenant tables from the catalog and no platform table of any later track; no `payments.*` procedure has `publicApi` (ten record procedures and two of `publicApi` are all a key reaches) and a key has no sign-in time, which `assertMoneyActor` refuses; `connect` and `refund` use main's `assertFreshSignIn`; the migrations 4530 to 4533 are in separate platform and tenant folders and join nothing; payments code opens no connection of its own.
- **The report.** Its lines `Verify: exit 0 in 1980 s`, `Tests changed:`, `Met for the first time:` and `For the chain session:` stand at the start of a line. The log ends with `VERIFY-END exit 0`, 2,191 test files, 85,516 tests, none failed, started after the last change of the builder. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No frozen contract file was changed by the step.

## Commands run on the final code

- `bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'`: all three ok.
- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/payments.test.ts packages/server/test/network packages/server/test/request-path tools/kpi/test/payments.test.ts tools/accept/test packages/server/test/procedures/audit.test.ts packages/server/test/isolation/hosting.test.ts`: 41 files, 1,144 tests, all passed. Before the repair of 1 also `procedures/payments.test.ts`, the matrix `part-45-payments.test.ts` and `support/staff-member.test.ts`: passed.
- `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict`, nothing beside it: exit 0; `kpi:k1` 194.6 s of 240, `kpi:k2` 70.1 s of 100, `kpi:payments` 212.5 s of 280.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`: exit 0.
- The full verify was not run again, as the brief allows; the change to product code is three lines in one route, covered by the commands above.

## Files changed by this review

- `packages/server/src/routes/payments-pay.ts`
- `packages/server/test/tenant-payments/open.test.ts` (two new cases, one strengthened)
- `packages/server/test/procedures/audit.test.ts` (one case strengthened)
- `docs/DECISIONS.md` (one line at the end)
- written by `accept:run`: `docs/acceptance/suites.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md`

## For the chain session

- `kpi:payments` took 212.5 s here against its limit of 280 s (1.32 times); the earlier runs of today were 161.4, 180.6 and 183.9 s. The room is smaller than the 1.5 times the budget rule asks of a lowered limit.
- `records:slow`: the longest recorded pass is 73.1 s (10 December, 6f9621663), longer than the 65.9 s the step's report names; main's limit is 40 s.
- `packages/server/test/support/staff-member.test.ts` (track T12G) finds `supportSession(app` only; a file that passes `rig.app` is not seen. The three payment files are repaired, the pattern is main's and was not changed.
- The table of the step's report gives the builder's run of K1, K2 and KWS20 (204.5, 64.3, 183.9 s); the entries recorded now are those of this review's run.
