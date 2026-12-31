# Plan review of track T09E

Three read-only critics, all on opus at high (the completeness critic is owed to Fable, see
`FABLE_OWED.md`). A = completeness and architecture, D = step design, C = model, effort and cost.
"contract" = `autobuild/steps/T09E-contract.md`.

## Round 1: findings to apply

**A1 MUST** Held forever. Fan-out reads the endpoint status, then inserts in `ctx.commit`; a `resume` in between leaves a `held` row on an `active` endpoint (contract:131-136); deliver step 2 (:141) has the same race. Nothing frees it: `resume` needs `paused`, `redeliver` refuses `held`, cleanup looks only at `queued`. Fix: decide `queued`/`held` inside the commit from the endpoint row locked `for share`; `resume` takes `for update`; `redeliver` accepts `held` on an active endpoint; race tests in S02 and S04.
**A2 MUST** Cleanup expires rows just queued: "stuck" is `coalesce(next_at, created_at)` over 24 h, `created_at` is the event's time; `redeliver` and `resume` set no `next_at` (contract:169, :207, :210). Fix: every transition to `queued` sets `next_at`; cleanup judges by `next_at` alone. Test: redeliver a 30-day-old row, run cleanup, still delivered.
**A3 MUST** The commit after the call is unguarded (contract:140, :154-159): it can overwrite an expired or requeued row, and the tenth failure turns a `disabled` endpoint into `paused`, which `resume` then activates without fresh sign-in or delegation. Fix: update only `where status='queued' and outbox_id=<this event>`; pause only `where status='active'`; `resume` gets the same delegation check and fresh sign-in as activation.
**A4 MUST** A staff support session can create a permanent outgoing copy of tenant data (contract:196 "Staff are not checked"). It also has `authenticatedAt: now`. Refused already in procedures/push.ts:21, billing.ts:36, offline.ts:31. Fix: `create`, `rotateSecret`, `update`, `resume` answer `FORBIDDEN` when `t.actor.staffId` is set; cases in S04 and the isolation file.
**A5 MUST** `webhooks.deliveries` shows record ids the caller may not read. Precedent: procedures/workflows.ts:318, :412 through `readableRecords` (procedures/approvals.ts:63). Fix: `recordId` only when `readableRecords` holds it, else null; test with grant but no read.
**A6 MUST** Duplicate calls without bound under `TenantBusyError` at the result commit (packages/jobs/src/run.ts:393-395: again after 1 s, no attempt used); the 20 s run limit does the same. Fix: claim first in a short commit (attempts + 1), so seven is a hard cap; case in `once.test.ts` throwing `TenantBusyError` at the result commit.
**A7 MUST** One dead receiver blocks the tenant's automation queue (`perWorker: 4, perTenant: 1`, packages/db/src/queue.ts:160-168), and four tenants fill a worker. Fix in the contract before S03: its own work queue for `webhooks.deliver`, or a per-endpoint cool-down (put back with `runAt`, no call); test that a workflow job of the same tenant still runs promptly.
**A8 SHOULD** `body_too_large` can never succeed: straight to `failed`, not counted towards the pause. `SecretsUnavailableError`: outcome `secrets_unavailable`, retried, not counted.
**A9 SHOULD** Jobs ignore the billing state (raw `runtime.features` in run.ts:343). Fan-out and deliver check through `runtimeReader` as `workflows-trigger.ts`; state the result for `restricted` and `shut`.
**A10 SHOULD** `webhooks.cleanup` runs on `core` (as jobs/workflows-cleanup.ts:1-4), test with the key off.
**A11 SHOULD** `deliveredBefore()` forgets real deliveries (redelivery changes the status; 90-day cleanup; `url` change). Fix: a `delivered_at` that redelivery keeps; the 90-day limit in docs/API.md and the threat model.
**A12 SHOULD** `role_gone`: write `webhook.pause { reason }` only when the update changes the endpoint from `active`; case in `alert.test.ts` (one mail for several deliveries).
**A13 SHOULD** Restore marks unprocessed events processed (packages/server-admin/src/restore/swap.ts:238-246), so kept `queued` rows have no job. State the outcome (expired/stuck, can be redelivered), prove it in S07, one runbook line.

**D1 / C3 MUST** No check that a reviewer who changed code ran a full verify again. Add per step: passes when the review report does not exist or `git status --porcelain -- packages tools apps` is empty, else needs `^Verify: exit 0 in [0-9.]+ s` in the review report (column 1).
**D2 MUST** S04: protect `packages/server/test/procedures/formulas.test.ts`; run it and `connections-oauth.test.ts` in the checks and Done when.
**D3 MUST** S01: 0930 cannot be edited once applied (packages/db/src/migrate.ts:283). Corrections are a new file from 0931 on; if 0930 must change before its first commit, give exact commands to recreate the local dev, test and split databases. Own `0931_*`.
**D4 MUST** S03 and S06 checks must require the printed lines S08 needs (`KC4 rows=… extraCalls=… crashes=…`; `KC2 found=0`; `KC3 cases=[1-9]… hidden=0`), keeping the test's exit code; define `rows`.
**D5 MUST** S08: lowered limits never proven. Only the three named ids may be lowered, each ≥ 60 s and ≥ 1.5 × their measured seconds, run through `accept:run --strict`; same for `webhooks`; state the 180 s ceiling and what to do above it (report, never cut another suite).
**D6 SHOULD** S04 item 5: seed a second, paused endpoint with the `held` delivery; 200 is the valid answer of all ten procedures; `remove` last.
**D7 SHOULD** Timeout test seam: `setEgressForTests` wrapper that asserts `timeoutMs` 10,000 and passes on about 200 ms, as `connectors/call.test.ts:61`.
**D8 SHOULD** S07: brief and protect disagree on frozen files. Say only `docs/contracts/*.md` may change there; a `test/contract` change goes under `Plan changes needed:`.
**D9 SHOULD** S09 would quote the previous track's readings. K1 to K7 from `autobuild/kpi.json`; verify from a file S08 writes with its seconds; a `suites.json` entry only when later than the S07 commit.
**D10 SHOULD** Move the pure extractions (own-host check, `hourly-slots.ts`, `callerHolder`, `serviceRoleIssues`) out of S03/S04 into a small step after S01 with its own protects.
**D11 SHOULD** S03 check 4 must also fail when `resolveWorkspace` is still named in `connectors/call.ts` or `connectors/store.ts`.
**D12 SHOULD** `mkdir -p .tmp` before the verify redirect; S08 names every command it runs without a suite limit.

**C1 MUST** Verify rule wording: remove "write the report while the verify runs"; "do not write the report and do not end your turn before the line is in the log"; one blocking wait command to repeat (`timeout 280 bash -c 'until grep -q "^Verify:" .tmp/verify-own.log; do sleep 5; done'; tail -3 .tmp/verify-own.log`); expect 22 to 27 minutes.
**C2 MUST** Move the `Verify: exit 0` grep near the front of each check list, before KPI commands.
**C4 MUST** A reviewer who changed no file does not run `pnpm verify` and quotes the builder's line; for docs-only edits in S09 the document-reading tests and `pnpm check`.
**C5 MUST** S08: the builder runs the full verify and quotes it, the gate greps it.
**C6 SHOULD** `pnpm lint & pnpm check & wait` hides failures: use `&&`.
**C7 SHOULD** S06: K1 and K2 only in the gate.
**C8 SHOULD** Name the known load flakes and a tried way to rebuild `erp_test` (prune-test-tenants times out on a grown database).
**C9 SHOULD** S07 reads the source and migrations diff in full, tests as `--stat` and titles, reports only for deviations.
**C10 / C11 SHOULD** Line ranges for the large example tests and the large documents.
**C12 SHOULD** S02 on opus at medium. Not applied: A1, A9 add locking and billing judgment to S02; it stays high.
**C13 SHOULD** A `Durations:` line per step for its new test files; S07 totals them.

## Rulings of the orchestrator

- K1 and K3 are run through `accept:run` under their suite limits, as every track before. A run that
  passes every case but goes over the limit is run once more, then recorded as a time-out with the
  seconds of an unlimited run beside it, said plainly in the report; no limit is raised and an
  unlimited run is never reported as the suite passing.
- The planner's refused command (running the npm `standardwebhooks` package for a test vector) is
  not run by anyone in this track. The signature is proven by our own vectors and the existing
  signing code; "not checked against the reference package" is stated in the S01 report, the pull
  request and `docs/HUMAN_TODO.md`.

## Round 1: applied

"contract" = `autobuild/steps/T09E-contract.md`; "checks" = `autobuild/steps/t09e-checks.mjs`, new. Each
finding was checked against the code first; all were right. The plan has ten steps now (T09ES01b new).

- **A1** applied: contract 7 (rules, fan-out, deliver 2) and 8 (`resume`, `redeliver`); race tests in T09ES02 and T09ES04.
- **A2** applied: contract 7 (`next_at` rule, cleanup); test in T09ES05.
- **A3** applied: contract 7 (guarded updates, pause only from `active`) and 8 (`resume` as an activation); tests in T09ES03 and T09ES04.
- **A4** applied: contract 8 "Staff"; cases in T09ES04 and in the isolation file (T09ES06).
- **A5** applied: contract 8 (`readableRecords`); test in T09ES04.
- **A6** applied: contract 7, step 5 "Claim"; `TenantBusyError` cases in `once.test.ts` (T09ES03).
- **A7** applied: a work queue `webhooks` of its own, not a cool-down (contract 10, reasons there); built in T09ES01b, used and tested in T09ES03. No frozen test names the queues, so no CONTRACT line. Left out of `LAG_QUEUES`, else a hanging receiver would turn `/ready` red.
- **A8** applied: contract 7, steps 6 and 9; tests in T09ES03.
- **A9** applied: contract 7 "The workspace's state" (`expired`, `workspace_off`); tests in T09ES02 and T09ES03.
- **A10** applied: contract 7, table of jobs; test in T09ES05.
- **A11** applied: `delivered_at`, and `url_since` for the changed address (contract 3 and 6); the 90 days in T09ES07 (threat model) and T09ES09 (`docs/API.md`).
- **A12** applied: contract 7 (rules); case in `alert.test.ts` (T09ES05).
- **A13** applied: contract 7 "Cleanup"; proof in T09ES07, runbook line in T09ES09.
- **D1 / C3** applied: checks `review-verify`, in the gate of every step that has a review.
- **D2** applied: T09ES04 protects and runs `formulas.test.ts`, runs `connections-oauth.test.ts`; T09ES01b, where the code now moves, runs both unchanged.
- **D3** applied: T09ES01 item 1 (edit against `erp_test` only, rebuild commands, `0931_*` for corrections). The rebuild was tried for `erp_test`; for the split databases and `erp_dev` the same form is given, not tried.
- **D4** applied: checks `lines` in T09ES03 and T09ES06, the exit code kept; `rows` defined in the T09ES03 brief.
- **D5** applied: checks `limits`; ceiling and what to do above it in the T09ES08 brief.
- **D6** applied: T09ES04 item 5.
- **D7** applied: T09ES03 item 6.
- **D8** applied: T09ES07 "Do not change".
- **D9** applied: T09ES09, "Where the readings come from"; time-outs from `.tmp/t09e-readings.txt`.
- **D10** applied: T09ES01b, with the existing tests protected.
- **D11** applied: in the gate of T09ES01b, where the check moved; T09ES03 refuses both names under `webhooks/`.
- **D12** applied: verify rule; T09ES08 "What the gate runs" (only the builder's `pnpm verify` has no suite limit).
- **C1** applied: verify rule, one blocking wait command.
- **C2** applied: the `Verify:` check is second in every list, `review-verify` third.
- **C4** applied: verify rule "Reviewer", with the documents variant in T09ES09.
- **C5** applied: T09ES08 brief and gate.
- **C6** applied: `&&`.
- **C7** applied: T09ES06 leaves K1 and K2 to the gate.
- **C8** applied: the verify rule names the load flakes and the rebuild, tried on an empty `erp_test` in 3 s.
- **C9** applied: T09ES07 "Read".
- **C10 / C11** applied: line ranges in T09ES05, T09ES06, T09ES07 and T09ES09.
- **C12** not applied, by the ruling: T09ES02 stays at high.
- **C13** applied: `Durations:` in every build, test and harden report, added up in T09ES07.
- **Ruling on K1 and K3** applied: checks `suite`, T09ES08. **Ruling on the reference package** applied: no step installs or runs it; the sentence is in the T09ES01 report (checked), `docs/HUMAN_TODO.md` (T09ES09) and the build report; the pull request is the orchestrator's.

Validator: valid, no errors. Its two warnings stand: the documents step comes after the acceptance step
because it writes the readings; milestone M1 has no `integrate` step because T09ES07 does that read.

## Round 2: findings to apply (one opus critic on the changed plan; last round)

**E1 MUST** Held for ever through disable, then enable: `update { status: 'active' }` leaves `held` rows on an active endpoint (contract:237, :245, :199-201). Fix: disabling moves its `held` rows to `expired`, `endpoint_off`, in the same `for update` transaction. S04 test: pause, held row, disable, enable, no `held` row left.
**E2 MUST** Cleanup expires deliveries whose job is still alive: with `perTenant: 1` and 10 s calls a backlog can wait over 24 h (contract:199-204). Fix: `stuck` also needs no live job: `outbox_id` null, or its outbox row missing, processed or with `attempts >= 10` (`failEvent`, packages/db/src/write-path.ts:437-441). Test: `next_at` 25 h past with an open event is left alone.
**E3 MUST** Drain mode (packages/server/src/routes/cron.ts:46, packages/jobs/src/drain.ts:166-176): one hanging call uses up the 12 s pass, stopping everybody's jobs, and a job cut by `left()` burns attempts. Fix: the four client queues drain first; `webhooks` drains only once they are empty and a job starts only with about 11 s left; or leave it out of the drain and say in the runbook that webhooks need a worker. State the choice in contract 10, adjust the S01b gate loop, test that a hanging webhook job does not stop a second round of `interactive` jobs.
**E4 SHOULD** Lock rule for the result commit: a `2xx`, attempt 7, `role_gone` and any pause change the endpoint, so take `for update` from the start; `for share` only for fan-out, claim and a non-final failure; never an upgrade (deadlock 40P01).
**E5 SHOULD** `resume` sets `attempts` 0 on the rows it queues; `interrupted` does not count towards the pause. Test with a held row at attempts 6 or 7.
**E6 SHOULD** A busy workspace can send a healthy receiver the same event seven times in seconds and then report `failed`. Fix: on `TenantBusyError` at the result retry only the result commit inside the run while the 20 s limit leaves room; a later claim happens no sooner than `WEBHOOK_RETRY_SECONDS[attempts - 1]` after the last; seven stays the cap. Test: busy for two result commits, then free, gives one call and `delivered`.
**E7 SHOULD** `delivered_at` can vouch for an address that never got the record. Fix: the claim returns `url`, `host`, `secret_box` and its time, the call uses only those, `delivered_at` is the claim's time; `url_since` and the claim time come from `clock_timestamp()` after the endpoint lock. Test: `url` changed during a hanging call, then the record deleted, gives `skipped`, `not_visible`.
**E8 SHOULD** `review-verify` accepts the builder's quoted line (t09e-checks.mjs:51-54). Fix: when code changed, require a `Verify:` line that is not in the builder's report, and that `.tmp/verify-own.log` ends with it and is newer than the changed files under `packages`, `tools`, `apps`.

## Round 2: applied

- **E1** applied: contract 7 (rule and both tables) and 8 (`Disabling`); `queued` rows still waiting for a `{ resume }` slice expire with the `held` ones; test in T09ES04.
- **E2** applied: contract 7 "Cleanup", through the existing `outboxRow` (both outbox tables); rows left alone are passed over with a cursor, so they do not hide a stuck row behind them; tests in T09ES05.
- **E3** applied, with a third form of the fix: a second `drainOnce` pass for `webhooks` only, after the sweep, when at least 12 of the call's 20 seconds are left, a job starting with at least 11. Last in the first pass it would never start: that pass has 12 seconds and spends some on its start. Contract 10, T09ES01b (build, three tests, gate check), runbook and threat model lines. The existing cron-drain cases stay as they are.
- **E4** applied: contract 7, first rule; `body_too_large` never counts, so it takes `for share`; test in T09ES03.
- **E5** applied: contract 7 and 8; tests in T09ES03 (`interrupted`, count unchanged) and T09ES04 (held at attempts 6 and 7).
- **E6** applied: the result commit is repeated until the run's own limit cuts it; the claim itself sets `next_at` to the retry time, so no new column; tests in T09ES03, the crash case adapted.
- **E7** applied: contract 3, 7 (claim, result, clock rule). Added: the claim also needs the `url_since` that a deletion's payload was judged by, or a `url` changed in between would get the id; tests in T09ES03 and T09ES04.
- **E8** applied: `review-verify`, stricter than asked (no file changed since the run **began**); tried in a scratch repository on six cases, all as expected. The verify rule tells the reviewer.
- **State table** added: contract 7, "Every state and event", one table for the endpoint and one for the delivery. T09ES02 to T09ES05 name their rows; T09ES07 checks every cell for a test.

Validator: valid, no errors; the same two warnings.
