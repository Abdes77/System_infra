# TS7ES10a · Measures: pnpm kpi:regions and pnpm region:status

## Outcome
One command measures delivery, removals, work without the control plane, 5,000 tenants and the cost for the EU; one shows an operator what is waiting (Q31.70; design 9).

## Read
- autobuild/SPEC.md "Corrections" C9, C12, C18, C29, C31 and "KPIs of this track"; docs/design/part-31.md 9
- tools/kpi/{lib,k4,jobs}.mjs, tools/checks/kpi-log.mjs, the last rows of docs/KPI_LOG.md; tools/dev/{regions-stack,processes}.mjs; tools/regions/{set,switch,tcp-gate}.mjs; tools/db/test/regions-lock.ts

## Owns
- tools/kpi/regions.mjs, tools/regions/status.mjs, tools/kpi/test/regions.test.ts, tools/regions/test/status.test.ts; package.json (`kpi:regions`, `region:status`); tools/dev/{regions-stack,processes}.mjs (options: the gate before the North American process, a second one of it, the interval of the cron, a restart that was asked for; without them as today, one process that ends stops all)

## Do not change
- packages/**, apps/**; tools/accept/** (this measure is in no suite: C18)

## Interfaces
- `pnpm kpi:regions [--gate] [--quick] [--log]` on real processes of the local target `regions`, the North American process reaching the platform through `startGate` (TS7ES08c) and in copies mode, switched on with `pnpm region:switch`. Every change is made in the control plane (SQL on the platform, or the EU process; `tenants.close` in a child process with the variables of the staff server and the sender), never through the North American process, which writes its own copy at once (`pullCopies`, TS7ES08b) and would hide a sender that is off. One line per KPI, exit 1 with `--gate` when one misses:

| KPI | Full | `--quick` |
| --- | --- | --- |
| KRG4 | cron every 60 s, 10 changes of each kind, half of them while a round with 1,500 rows runs: at most 65 s; delivery p95 at most 5 s, from the commit of the change to the applied copy, less the wait for the next cron call | cron every 5 s: at most 10 s |
| KRG5 | platform away for 10 minutes, half `cut` and half `stall`, at least 1,000 reads and saves of a signed-in member: 0 failed, none over 10 s; the process started again after 6 minutes | 1 minute (30 s each), 150 requests, one new start |
| KRG7 | removed member, closed tenant, revoked session refused within 65 s, read from the HTTP answer of a second process that did not take the delivery; a tenant is closed as the product closes one, by `tenants.close` (nothing else writes that state): within 10 s without a cron call (delivery 5 + 5 for which a process keeps the state). Closed by SQL, thus by the sweep alone, is a line of its own: wait for the cron 60 + delivery 5 + state 5 = 70 s at worst, and the target stays 65: above it the line and the report say `not met` with the figure and this sum; only above 70 does it end the gate. The product takes this slower way too, when the immediate delivery of `tenants.close` fails and the sweep brings it | cron every 5 s: at most 10 s (5 + 5), by SQL 15 s (5 + 5 + 5) |
| KRG10 | 5,000 regional tenants, answers after 100 ms: with 100 fresh marks a minute: 15,000 divided by the deliveries of one pass is the round in minutes (one pass a minute), at most 60 | one pass |
| KRG11 | the EU: the fixed numbers of eu-statements.test.ts (TS7ES01) hold, run from here; 1,000 session inserts of a tenant of `eu` with the triggers and 1,000 without, in one scratch database, in blocks of 50 with the triggers on and off in turn: at most 1 ms more at the median | the same |

- The cron of both processes runs main's six `perDeployment` jobs too (the AI meter, the clean of the form counts): with the Stripe stand-in and no seller of either they cost a statement or two; a reading that they delay is said in the report, not hidden by leaving them out.
- `--quick` ends within 6 minutes, the full run within 20. `--log` writes rows to docs/KPI_LOG.md (step from `KPI_STEP`). It takes the lock of the target, removes its tenants and leaves no process.
- `pnpm region:status [--region na] [--json]`, read-only as the migrator (bound by the forced policies: it counts copies tenant by tenant over `region.directory` with `app.tenant_id` set): marks (`region_marks` and `region_pending`) by kind with the first one's age, last error, last full round, setups of active tenants waiting, those only announced apart (a run that stopped: tenant id and age), the last report (`last_push` of `region.state`) and what the region owes (touches, ended sessions and events not pushed; usage once 75 minutes have gone since `last_usage_push`), the switch, copies and platform rows compared by count, tenants only one side has (ids), the newest delivery. Exit 1 when something waits longer than 5 minutes, a setup among it, or the region owes a report and its last one is older than 15, or a tenant the region still serves is unknown to the platform and no mark waits for it (printed beside its id with both causes and what each asks for: the home database put back to before a deletion: mark `removed`; or the platform database put back to before the tenant was made: never mark it, make its row again). No name, address or URL of a customer.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES10a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch (orders 1214, 1263; ORCHESTRATOR_NOTES.md, "Proofs"). While you work, run your own test files. When all below holds and no file but your report will change any more: `node autobuild/steps/ts7e-batch.mjs run TS7ES10a`, nothing heavy beside it, then `node autobuild/steps/ts7e-batch.mjs wait TS7ES10a` until it has ended. It runs `pnpm kpi:regions --gate --quick` alone, then typecheck, lint and check in one lane and beside them all tests of tools, the only folder of code this step changes, and of any package that reads one of the files it changed. It must end with exit 0, with no test skipped that was not skipped before (autobuild/steps/ts7e-tests.json) and no file left out; copy its line `Packages: exit 0 …` into the report. The gate takes this run while no file but the report and the review changed, and makes it again otherwise. A command named below that this run contains needs no second run. The whole run is owed by batch H and proven by TS7ESVH, with the other steps of the batch: do not run `pnpm verify` (this stands in place of builder rule 7), and call the step built, not finished. The report has the line `Full verify: owed by batch H` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then make the run once more; when it is red again, stop and report BLOCKED
- `pnpm kpi:regions --gate --quick` exits 0; the report has its lines
- each KPI can fail: with one fault each (sender off, a removed trigger, reads on `platform` with the gate cut, a platform statement without its limit with the gate stalled, one delivery at a time for KRG10, one statement more for KRG11), tools/kpi/test/regions.test.ts sees exit 1 on the verdict function; and once for real, by hand: `pnpm kpi:regions --gate --quick` with each fault exits 1, the six readings in the report
- status.test.ts passes, with the right counts of copies for two tenants, also with nothing waiting and with a region that never answered; exit 1 for a setup announced 6 minutes ago, and for a last report of 16 minutes ago with a touch owed, not without one, nor with usage of 30 minutes alone (with usage of 80 minutes: 1); exit 1 and its id for a tenant only the region has, not for one it holds as removed; exit 0 with a closed tenant whose setup was only announced
- no process, port or tenant is left (`pnpm region:status` afterwards shows nothing waiting)

## Out of scope
The full run with `--log` (TS7ES12); a browser (TS7ES10b).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not `ts7e-batch.mjs run`, a `kpi:` command or the full `pnpm verify`; and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The gate after you takes the builder's run when you changed no file but your report; a correction of yours, also in docs/, makes it run the tests again. The batch's last step runs the whole.
- Does each number measure what its name says? KRG5 must be made of real saves through the API by a member whose session is in the copy, and count a slow answer over 10 s as failed.
