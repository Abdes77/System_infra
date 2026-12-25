# TS7ES10a · Measures: pnpm kpi:regions and pnpm region:status

## Outcome
One command measures delivery, removals, work without the control plane, 5,000 tenants and the cost for the EU; one shows an operator what is waiting (Q31.70; design 9).

## Read
- autobuild/SPEC.md "Corrections" C9, C12, C18, C29, C31 and "KPIs of this track"; docs/design/part-31.md 9
- tools/kpi/{lib,k4,jobs}.mjs, tools/checks/kpi-log.mjs, the last rows of docs/KPI_LOG.md; tools/dev/{regions-stack,processes}.mjs; tools/regions/{set,switch,tcp-gate}.mjs; tools/db/test/regions-lock.ts

## Owns
- tools/kpi/regions.mjs, tools/regions/status.mjs, tools/kpi/test/regions.test.ts, tools/regions/test/status.test.ts; package.json (`kpi:regions`, `region:status`)

## Do not change
- packages/**, apps/**; tools/accept/** (this measure is in no suite: C18)

## Interfaces
- `pnpm kpi:regions [--gate] [--quick] [--log]` on real processes of the local target `regions`, the North American process reaching the platform through `startGate` (TS7ES08c) and in copies mode, switched on with `pnpm region:switch`. One line per KPI, exit 1 with `--gate` when one misses:

| KPI | Full | `--quick` |
| --- | --- | --- |
| KRG4 | cron every 60 s, 10 changes of each kind, half of them while a round with 1,500 rows runs: at most 65 s; delivery p95 at most 5 s | cron every 5 s |
| KRG5 | platform away for 10 minutes, half `cut` and half `stall`, at least 1,000 reads and saves of a signed-in member: 0 failed, none over 10 s; the process started again after 6 minutes | 1 minute (30 s each), 150 requests, one new start |
| KRG7 | removed member, closed tenant, revoked session refused within 65 s, read from the HTTP answer of a second process that did not take the delivery; at once for `tenants.close` | cron every 5 s |
| KRG10 | 5,000 regional tenants, answers after 100 ms: with 100 fresh marks a minute: 15,000 divided by the deliveries of one pass is the round in minutes (one pass a minute), at most 60 | one pass |
| KRG11 | the EU: the fixed numbers of eu-statements.test.ts (TS7ES01) hold, run from here; 1,000 session inserts take at most 1 ms more each at the median than with the triggers dropped in a scratch database | the same |

- `--quick` ends within 6 minutes, the full run within 20. `--log` writes rows to docs/KPI_LOG.md (step from `KPI_STEP`). It takes the lock of the target, removes its tenants and leaves no process.
- `pnpm region:status [--region na] [--json]`, read-only as the migrator (bound by the forced policies: it counts copies tenant by tenant over `region.directory` with `app.tenant_id` set): marks (`region_marks` and `region_pending`) by kind with the first one's age, last error, last full round, setups waiting, last report from the region, the switch, copies and platform rows compared by count, tenants only one side has (ids), the newest delivery, the key ids in use on both sides. Exit 1 when something waits longer than 5 minutes. No name, address or URL of a customer.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES10a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract tools/kpi/test/regions.test.ts tools/regions/test packages/db/test/contract packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch F and proven by TS7ESVF: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch F` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- `pnpm kpi:regions --gate --quick` exits 0; the report has its lines
- each KPI can fail: with one fault each (sender off, a removed trigger, reads on `platform` with the gate cut, a platform statement without its limit with the gate stalled, one delivery at a time for KRG10, one statement more for KRG11), tools/kpi/test/regions.test.ts sees exit 1 on the verdict function
- status.test.ts passes, with the right counts of copies for two tenants, also with nothing waiting and with a region that never answered
- no process, port or tenant is left (`pnpm region:status` afterwards shows nothing waiting)

## Out of scope
The full run with `--log` (TS7ES12); a browser (TS7ES10b).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Does each number measure what its name says? KRG5 must be made of real saves through the API by a member whose session is in the copy, and count a slow answer over 10 s as failed.
