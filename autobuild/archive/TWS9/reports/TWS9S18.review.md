# Review of TWS9S18 "The track on today's main"

Third round of the review, 24 to 25 December 2026 (UTC), all in one container with four CPUs. It covers the step's diff (22443240c..b8629ad02), the merge commit 4cc55fcb551cfec41f6e4ca790ce116c6efa80d9, the repairs of the first review (commit 729bacfda), read as work I did not see, and the change of the gates in commit be390b6c2, also read as a stranger.

This review changed no file of the product and no test. The repairs of the first review are right and are kept. The full verify ran on the final code and ended with exit 0; no product code changed since (`git diff 176dece6b..HEAD` for packages, apps, tools, templates, e2e and the package files is empty).

**K1: missed on time, complete run passed** (order 327 of the board). In the gate `kpi:k1` was stopped at 240.1 and at 240.2 s of its 240 s, with no failed case. Run directly to its end with nothing beside it (`pnpm kpi:k1 --gate`): exit 0 after 271.0 s, 0 leaks in 3,469 cases, 0 failed, tables 126 of 126, procedures 297 of 297, jobs 69 of 69. No limit was raised, no case and no suite timeout changed.

K2 and KWS20 passed inside their limits in every run.

## Problems found and what was changed

### In commit be390b6c2 (the gates of TWS9S18 and TWS9S10), not changed by me

1. **MUST, for the track session to repair: one statement is untrue, in both briefs.**
   `autobuild/steps/TWS9S18.md`, point 4: "K1 and K2 miss their 240 and 100 s in every build container, `main` alone too". `autobuild/steps/TWS9S10.md`: "both miss their 240 and 100 s in these containers, `main` alone too".
   This track's own readings say otherwise:
   - K2 was inside its 100 s in every run of the track: 64.3, 70.1, 88, 95.4, 88.5, 87.4 and 90.1 s through `accept:run`, 91.9 s directly.
   - K1 was inside its 240 s in six runs (204.5, 189.4, 194.6, 229.7, 232 and 235.2 s) and stopped at its limit in five (two on 24 December in the old container, one of mine, the two gates of 25 December).
   True is: K1 misses its 240 s in most runs in this container, and K2 is close to its 100 s; on `main` alone the board reads 252 to 387 s for K1 and 93 to 130 s for K2 (orders 327, 402, 545).
   No hole follows from the sentence: the gate of TWS9S10 still asks for a recorded pass or a recorded stop on time, and runs both suites to their end itself. But a builder who reads it may write "missed on time" for K2 without a stop.

2. **No hole found in either gate.** What I checked:
   - `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 1 on a failed case, a leak, a test file that did not run, too few cases, a table, procedure or job without a case, and when no reading could be taken (`tools/kpi/lib.mjs` `gateExit`, `tools/kpi/k1.mjs`, `tools/kpi/k2.mjs`). They are the commands `autobuild/SPEC.md` names for K1 and K2. Only the time is no longer judged, which is what order 327 rules.
   - Gate of TWS9S18: the same list as before, with K1 and K2 run directly and `kpi:payments` still through `accept:run --strict` with its 280 s. Nothing else left out.
   - Gate of TWS9S10, first check: for `kpi:k1` and `kpi:k2` alone an entry with `timedOut: true` is taken in place of `pass`; it must still be newer than the newest code commit, and every other suite of the list must still be `pass`. The gate then runs both directly, so a leak or a failed or missing case fails it.
   - Gate of TWS9S10, the verify: `pnpm verify` is the database check, typecheck, lint, check and the tests. The gate runs typecheck, lint and check, then `node tools/verify.mjs --only test --shard 1/3`, `2/3` and `3/3`; each `--only` runs the database check first. These are the three commands of `.github/workflows/ci.yml`, and Vitest gives every file to exactly one part. No part is left unrun.
   - docs/DECISIONS.md, the new line: every statement in it holds (the stops, the three direct readings 246.7, 260.0 and 267.9 s, 2,716 s for the whole verify against 2,400 s, no suite's limit, case or check changed: the commit touches nothing under tools or packages).

3. **Notes, nothing to repair.**
   - In the gate of TWS9S10, `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` comes before the direct runs. After a stop on time `autobuild/kpi.json` still holds the reading of the run before (seen here: my stopped run left K1's reading as it was), so that check proves nothing new then. The direct runs after it do.
   - The three test parts have 1,500 s each. The tests took 2,714 s as a whole here, about 905 s a part if they are even. No part was measured alone.
   - The gate of TWS9S18 no longer times K2 at all, although K2 never missed. Its 100 s are still judged wherever `accept:run` runs it (TWS9S10's own runs, GitHub).
   - Order 327 also says "GitHub's run decides at the head"; neither brief repeats it.

### By the second round of this review, no code changed

1. **The full verify had not seen the final code, and its log was not in this container.**
   The first review changed three lines of `packages/server/src/routes/payments-pay.ts` after the builder's full verify and did not run it again. The gate's command `node autobuild/steps/tws9-verified.mjs TWS9S18` reads `.tmp/tws9/verify-TWS9S18.log` and `.json`, which are not in git and were missing here.
   `bash autobuild/steps/tws9-verify.sh TWS9S18` ran twice, each with nothing beside it and nothing edited meanwhile:
   - first run: `VERIFY-END exit 1 in 2768 s`. One file of 2,191 failed to start, `packages/db/test/snapshot.test.ts` (its 11 tests did not run); 2,156 files and 85,440 tests passed, no test failed. The cause is a race in files of `main` that neither the track nor the merge touched (see "For the chain session"). The file alone: 11 of 11 passed.
   - second run (`--new`): `VERIFY-END exit 0 in 2716 s`; 2,157 files passed, 34 skipped; 85,451 tests passed, 67 skipped, none failed. `node autobuild/steps/tws9-verified.mjs TWS9S18` exits 0 on it. It was not repeated in the third round, as no product code changed.

2. **K1's time: looked at this track's own cases only, nothing to save, nothing changed.** See "K1's time".

### By the first review (commit 729bacfda), each checked here

1. **`/api/pay/:token` never wrote the line `db.mismatch`: the repair is right.**
   `packages/server/src/routes/payments-pay.ts` calls `logDatabaseMismatch(error)` before it throws its renamed error. The line holds the two database ids only (`middleware/hosting.ts`). `namedError` copies no `cause`, so `app.onError` cannot write a second line, and the test asks for exactly one. I took the call out: the test "or the database is not the one it was routed to" failed with `expected [] to deeply equal [ Array(1) ]`; put back, it passes. The answer stays 500 and reported.
2. **The move in the state `read_only`: the test is honest.** Two visits answer 503 with `Retry-After: 30` and store nothing; after the move the address leads to the one page Stripe made (one page for three requests with the same body). No code was needed for it.
3. **The report of a lost database: the strengthened test is honest.** One report, `code` and `syscall` of the failure, the route by its pattern, no token.
4. **The audit rule and the kinds the payments code writes: the test is honest.** I counted the places by hand: 15 audit objects in `packages/server/src/tenant-payments/` (11 of kind `payment`, 2 `payments`, 2 `payment_account`), all written as the test's pattern reads them (`object: { kind: '...'` and `const object = { kind: '...'`).
   The line `- TWS9S18: (review) ...` in docs/DECISIONS.md is there and says what was done.

## Checked and found right

- **The merge.** I read `git show --remerge-diff 4cc55fcb5` for packages and tools. In the merged tree both sides' entries are there once each: `OPEN_ROUTE_LIMITS` (eight rows, `/api/v1/*`, `/api/sso/*` and `/api/pay/*` with distinct prefixes), `PRIVATE_PATHS`, the feature keys left off in `testing.ts` (`payments.tenant` beside main's), `registerPaymentJobs` in `registerServerJobs`, the cron list, `PlatformApi` and its implementation, `TENANT_TABLES`, the grants of `client-role.extras.json`, the isolation world (`plantPaidPayment` beside main's rows), the isolation inputs and `harden.test.ts`. I did not repeat the first review's scan of all 41 files both sides changed; the full verify and K1's coverage (tables 126 of 126, procedures 297 of 297, jobs 69 of 69) stand for the rest.
- **The pay route** (the one product file that differs from both sides), read whole. A moving tenant answers the page without a log line and without a way back. A lost database copies `code`, `syscall` and `severity` only. Every text that leaves goes through `withoutToken`; the report names the route by its pattern. `privatePathStage` covers the answers of `onError` too.
- **The step's three repairs.** The audit rule sits after the counter and file rules and before the money rules, and `{}` is given only without `customize`, the grant of all four `payments.*` procedures; `audit.list` and the export share `auditItems`, and no other code reads audit rows for a member. The hook: a hosting refusal answers 500 without an alarm, a lost database is still reported. The staff members are removed in all three files.
- **Point 5 with my own eyes.** Deletion: `packages/server-admin/src/procedures/delete.ts` deletes `platform.payment_accounts`. Restore: `packages/server-admin/src/restore/outside.ts` lists it as kept. API keys: `packages/api-contract/src/contract/payments.ts` has no `publicApi`, and `connect` and `refund` call `assertMoneyActor`. Outgoing webhooks: only `webhooks/events.ts` defines events, and no payments module adds one.
- **Frozen files.** The step's diff changed none (`git diff --name-only` for `packages/*/test/contract` and `docs/contracts`: nothing). The merge, which this review covers, changed one: `docs/contracts/tenancy.md`. Its sha256 is 5c44baad1392677ceb1675ee344cc82c230e765ed99212e735a2d2cc7b46527b, the hash of the CONTRACT line of 24 December in docs/DECISIONS.md, and `node tools/checks/frozen.mjs --reviewed` passes.
- **Copied files.** None, so `THIRD_PARTY.md` needs no row.
- **The builder's report.** Its lines `Verify: exit 0`, `Tests changed:`, `Met for the first time:` and `For the chain session:` each start a line.

## K1's time

Asked: do this track's own cases (`packages/server/test/isolation/payments.test.ts`) waste time that can be saved without testing less? No. The file is left as it is.

- The file has 18 cases. They took 11.4 s alone and 13.7 and 17.0 s inside two whole runs of the suite, plus about 2 s to load and to build its three tenants once. That is one of three workers, about 3 % of the suite's 434 to 521 s of cases.
- No sleep, no polling, no set-up done twice. The 44 fingerprints of the other tenants take 0.54 s together. The 1,000 guessed tokens take 0.7 to 1.3 s and are the case.
- The only waiting is the Stripe SDK's own pause before it tries again: four places make Stripe fail three times (`times: 3`), 1.0 to 1.5 s each, 4 to 6 s together. That is the path that ships (`REQUEST_LIMITS.maxNetworkRetries: 2`). Taking it out means fewer tries or a changed SDK, which tests less, and would save under 2 s of K1's wall time.

## Every reading of K1, K2 and KWS20 in this container

Nothing ran beside any of them. No case failed in any run.

| When (UTC) | What ran | `kpi:k1`, limit 240 s | `kpi:k2`, limit 100 s | `kpi:payments`, limit 280 s |
| --- | --- | --- | --- | --- |
| 24 Dec, 21:39 | the vitest run K1 starts, by itself, databases new | 228.5 s, 3,469 cases passed | | |
| 21:50 | `pnpm accept:run --only kpi:k1 --strict` | pass, 232 s | | |
| 21:55 | `pnpm accept:run --only kpi:k1,kpi:k2,kpi:payments --strict` | stopped at 240.1 s | pass, 95.4 s | pass, 219.6 s |
| 22:06 | `pnpm kpi:k1 --gate`, after `vacuumdb --full` | exit 0, 260.0 s, 0 leaks | | |
| 22:12 | the same, after deleting 710 closed test tenants and a vacuum | exit 0, 267.9 s, 0 leaks | | |
| 22:17 | the vitest run by itself again | 276.7 s, 3,469 cases passed | | |
| 25 Dec, 00:02 | the three through `accept:run`, after the full verify, 3,761 tenants deleted, vacuum | pass, 235.2 s | pass, 88.5 s | pass, 217.8 s |
| after 00:25 | the gate of the second round, first run (the orchestrator's) | stopped at 240.1 s | pass, 87.4 s | pass, 223.6 s |
| | the gate, second run | stopped at 240.2 s | pass, 90.1 s | pass, 231 s |
| 00:49 | `pnpm kpi:k1 --gate`, after 548 tenants deleted and a vacuum (81 MB) | **exit 0, 271.0 s**, 0 leaks in 3,469 cases, 0 failed; tables 126 of 126, procedures 297 of 297, jobs 69 of 69 | | |
| 00:54 | `pnpm kpi:k2 --gate` | | **exit 0, 91.9 s**, 19,895 of 19,895 | |
| 00:56 | `pnpm accept:run --only kpi:payments --strict` | | | **pass, 230 s**; 1,000 histories, all five counts 0 |

The direct measurement of the hand-over (246.7 s, 0 leaks) fits these.

## Commands run on the final code

- `bash autobuild/steps/tws9-verify.sh TWS9S18 --new`: `VERIFY-END exit 0 in 2716 s` (above). Typecheck, lint and check ran inside it.
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm accept:run --only kpi:payments --strict`, one at a time: the last three rows of the table, all exit 0.
- `node tools/checks/frozen.mjs --reviewed`: "53 frozen files match the manifest and are reviewed". `node tools/checks/e2e-gate.mjs --reviewed`: "0 recorded exceptions are reviewed".
- `node autobuild/steps/tws9-verified.mjs TWS9S18`: exit 0.
- `bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'`, after commit be390b6c2 and the last runs: all three ok.
- `pnpm test` of `tenant-payments/open.test.ts`, `tenant-payments/hook.test.ts`, `procedures/audit.test.ts`, `procedures/payments.test.ts`, `support/staff-member.test.ts`, `network/harden.test.ts` and `request-path/route-limiter.test.ts`: 7 files, 168 tests, all passed. The gate's whole list of test files was not run by itself; every file of it passed in the full verify.
- No server was started. No call went to Stripe or another provider. `main` was not merged. Nothing under `autobuild/plan.json` or `autobuild/steps` was edited.

## Files changed by this review

- None by hand.
- Written by the measurements of the third round: `docs/acceptance/suites.json` (the entry of `kpi:payments`), `autobuild/kpi.json` (K1, K2 and KWS20), `docs/KPI_LOG.md` (one KWS20 row).
- The first review's changes stay as they are in 729bacfda: `packages/server/src/routes/payments-pay.ts`, `packages/server/test/tenant-payments/open.test.ts`, `packages/server/test/procedures/audit.test.ts`, one line of docs/DECISIONS.md.

For the chain session:
- **K1: missed on time, complete run passed.** Stopped at 240.1 and 240.2 s of 240 s in the gate; run directly to its end 271.0 s, 0 leaks in 3,469 cases. Not "passed". The time is the keeper's repair (orders 327 and 402).
- **To repair in the briefs (the MUST above):** "K1 and K2 miss ... in every build container" is untrue for K2, which never missed in this track, and too wide for K1.
- **The recorded entries of `kpi:k1` and `kpi:k2` in `docs/acceptance/suites.json` are old ones:** pass with 229.7 s and 88 s of 24 December, 07:53 and 07:45 UTC, from the first review in the old container. The stops of the gates and my readings through `accept:run` were taken out with the failed attempts (`autobuild/failed/TWS9S18.review2.patch`). TWS9S10 records both anew.
- **What K1's time follows.** Between the runs of 21:39 and 22:17 every long file was slower by a similar share (cases together 434 to 521 s; `schedule` 43.8 to 54.1 s, `jobs` 35.9 to 41.8 s, `inbox` 31.2 to 36.8 s, `payments` 13.7 to 17.0 s). Deleting the tenants and the vacuum did not bring it back by themselves (260.0, then 267.9, then 271.0 s). A fixed loop of pure CPU work took 1.33 to 2.26 s on the idle machine. So I take it to be the machine's speed from minute to minute, not one file and not this track; it is not proven.
- **Test tenants are never deleted in a young container.** The global set-up deletes closed test tenants only when made over 120 minutes and closed over 60 minutes ago (`SETUP_DELETE`): every run here printed "deleted 0". 879 tenants stood in `erp_test` after 34 minutes, 3,734 were closed after one full verify. `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (docs/HOWTO.md) deletes those closed over 5 minutes ago; `vacuumdb --full` alone removes none of their rows.
- **`kpi:payments` took 217.8 to 231 s of its 280 s here** (1.21 times the longest), and `kpi:k2` 95.4 s of 100 once.
- **The full verify takes 2,716 and 2,768 s in this container.** The gate of TWS9S10 now runs its parts one by one; the three test parts were not measured alone (1,500 s each).
- **A race in `main`'s tests, red once in two full runs:** `packages/db/test/snapshot.test.ts` copies the whole of `erp_test` with `pg_dump` (`tools/tenant-restore/capture.ts`), and failed with `schema "pgboss_t_1798152871_469d81ec" does not exist`: another file dropped its scratch queue schema while the dump was taking its locks. Neither file differs from `main` (d156b873f). Not repaired here.
- Still true from the first review: the longest recorded pass of `records:slow` is 73.1 s against `main`'s limit of 40 s; `packages/server/test/support/staff-member.test.ts` finds `supportSession(app` only, so a file that passes `rig.app` is not seen.
- The table in the step's report gives the builder's run of K1, K2 and KWS20.
