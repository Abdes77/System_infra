# TAB3S12 · KTB 8 and KTB 9: how fast a version goes back

## Outcome

`node tools/kpi/experiments.mjs --only KTB8,KTB9 --gate` measures in real time how long after a refused act, a worse figure that is really stored, a switch or the loss of the database a challenger is still given out.

## Read

- autobuild/steps/TAB3-common.md
- tools/kpi/experiments.mjs (`KPIS`, `PART_KPIS`, `DEADLINES_S`, `parseArgs`, `saveReading`), tools/kpi/experiments-guard-child.ts (how it stores figures: TAB3S11, `Stored figures`), tools/kpi/test/experiments-guard.test.ts
- packages/server/src/experiments/{arm,tenant-arm,guard-run,kept,policy,open}.ts (kept.ts holds every cache and the 10 seconds; `tenantArmsFor` answers `validUntil` and `newUnitsUntil`); packages/server-admin/src/experiments/{watch,tick}.ts, and the head and the two steps of figures.ts there (TAB2: `verdicts` runs every 300 s, `due-units` in every tick); autobuild/reports/TAB3-merge-TAB2.md (the order of the steps, where the verdict is read); `pageArm` in packages/experiments/src/page.ts
- packages/db/test/ping.test.ts and packages/server/test/adapters/mail-socket.test.ts where they start a local server (for a connection that is cut)

## Owns

- repairs in the product files of this track under the same terms as TAB3S11's "A broken rule": the cause, a case that fails without it, a line under `Repaired:`; a cause in a file of TAB2 is `STATUS: BLOCKED` for the builder, the reviewer repairs it with its line `TAB2 file: …`
- tools/kpi/experiments.mjs (the entries `KTB8` and `KTB9` in one `run` of their own, `--force`, the two faults), tools/kpi/experiments-times-child.ts (new), tools/kpi/test/experiments-times.test.ts (new); docs/KPI_LOG.md, autobuild/kpi.json by the command

## Do not change

- The stories, contract tests, applied migrations, `packages/experiment-rules`, the targets; of `packages/experiments` only `src/page.ts` with its test is this track's. A target that is missed without a fault in this track's files (the machine, another track's code) is `STATUS: BLOCKED` with the numbers

## Interfaces

- **KTB 8**, target "touch to old version for all ≤ 1 s with `fresh`, ≤ 10 s for the others; worse figure to undo ≤ 5 min; 100 % in use as before after an undo":
  1. six processes ask without a break for 40 open tests of both homes, half with `fresh` (platform). At a noted moment one of them has an act refused by a `never` limit; for each test the reading is the last moment any process **got an answer** that was the version, minus the moment the report was answered. 40 `running` and 40 `watching`; the largest counts, not a percentile. The caches are left to age by chance: spread the touches over 15 s, so that every age of a cache is met.
  2. **figures that show the watched winner worse are stored** (`--figures stored`, the default and the only way that is recorded): the totals of the stage since `watch_from`, by `putPlatformTotals` and `putTenantTotals`, for ten of the 40 tests by units that fall due and are measured by the real steps; never by a statement of the harness, never through the seam of the verdicts. The tests go back because of the totals alone: no touch, no `return_wanted`. The platform's ticks are the whole part `experimentsPart` (the database is this run's own, so all steps, `due-units` and `verdicts` among them, may see every test; the clock is one for all, so this part begins when the tests of the others have ended) every 30 seconds of the clock argument, with one tick that fails in every fourth; the time runs from the commit of the totals, or from the moment the last unit fell due, until the undo stands. For a tenant's test the job runs once an hour, so there it is counted from the commit of the totals **within the run that reads them**, or from the begin of the next run when they came between two; say so in the note, with the hour a tenant may have to wait before it. A verdict is given only for the one case totals cannot make: a figure that is never answered, which must not delay the undo of another test.
  3. after 200 undos of both homes the kind's own table is byte for byte what it was before the apply, or the undo was refused because the harness changed the thing in between (50 of them) and that change stands.
- **KTB 9**, target "0 of 1,000 challengers later than 10 s after a switch, 0 at all with `fresh`": 1,000 asks a second by the server and by pages that draw from a `tenantArmsFor` answer until its `validUntil`, over 20 tests; then a switch for one tenant, one kind and all; the neighbours of the switched one go on. Then **the database is out of reach for 60 seconds of real time**: the processes reach it through a small local proxy that drops every connection and refuses new ones. For 0 to 10 s the last answer may stand, after it 0 challengers; with `fresh` none from the first moment; the caller gets an answer within 2 s each time, never hangs; how long after the return the versions are given again is noted, not judged. At least 1,000 asks must fall into each window that is judged, else the run is broken.
- **Side by side**: KTB 8 part 1, the switches and the outage run at the same time in processes of their own; parts 2 and 3 need no waiting. The whole takes about 100 seconds, of which 60 are the outage; the deadline is 400 s. Before it starts the command measures over 3 seconds what other processes use (`/proc/stat` less its own), waits up to 90 seconds until that is under two processors, and only then refuses (`--force` overrides and is noted), because a starved process would read as a slow engine. Times are taken with one clock (`performance.timeOrigin + now` of processes of one machine).
- A challenger that came too late is a finding and is kept as TAB3S11 keeps a history: red on the same code, whatever a second run says.
- **The figures cost the others nothing**: in part 1 ticks by the real clock run beside the asks with totals coming in, so the shared locks of TAB2 (a slice, totals handed in) meet the touches. A touch that waits for one is part of its reading.
- `--fault stale-cache` (the caches live 30 s) and `--fault no-valid-until` (a page goes on after it) must both be found; made as in TAB3S11.
- Readings through `record`, a row each in docs/KPI_LOG.md; a broken measurement records `null` and exits 1.

## Done when

- `needs TAB3S12` passes; `node tools/kpi/experiments.mjs --only KTB8,KTB9 --gate` exits 0; both faults are found
- `pnpm test tools/kpi/test/experiments-times.test.ts` passes (readings at and over each target, a window with too few asks, an answer in flight at the switch, the deadline)
- no process, proxy or database is left behind; `node tools/checks/kpi-log.mjs KTB8` and `KTB9` exit 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Repaired:`, `Found:`, `KTB8:`, `KTB9:`, `Figures:` (stored, measured, given), `Faults:`, `Rule 14:` (a proxy is generic: what was searched), `Settled details:`, `For later steps:`

## For the reviewer

Ask of each number what a slow engine would have to do to pass: a process that stops asking, a touch that meets only fresh caches, an answer that is judged by when it was asked instead of when it came, a test that went back for another reason than its totals. Plant a third fault of your own and see it found.

## Out of scope

- Speed of an ask: KTB 4 `--part ask` measures it (6.52 ms with a fresh list on this branch since TAB1S12b, 8.68 ms on `main`, which is what the record holds; target 10). The ticks at full size (KTB 4 `--part tick`, TAB2S11, last read at 2,457 ms on the merge of TAB2S11b), KTB 5 and KTB 10, new behaviour.
