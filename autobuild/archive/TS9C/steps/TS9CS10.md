# TS9CS10 · Acceptance: the readings

## Outcome

Every KPI that takes the volume data, a load or a browser is read on the final code. The tools write the numbers; the report repeats them and says what is met, missed and not measured.

## Read

- autobuild/steps/TS9C-common.md, sections 1 and 3, and section 2 items 6 and 7; autobuild/SPEC.md, "KPIs of this track"
- autobuild/steps/TS9CS08.md, "In this order"
- the readings of main: `git fetch origin main && git show origin/main:autobuild/kpi.json` (from another machine: say so beside each)

## Owns

- what the commands write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance (suites.json, k3-vs-base.json); docs/DECISIONS.md and autobuild/FINDINGS.md (added lines)

## Do not change

- all code, tests, tools and documents. This step repairs nothing and types no reading.

## Run in this order, one at a time, each to its end, in the background with polls under ten minutes

1. `pg_ctlcluster 16 main start; pnpm db:setup; df -h /`. Under 20 GB free **and** no database `erp_perf`: the tool records K3, the answer time, the lag and the building time as not measured (`TS9B_STEP=TS9CS10 K3_STEP=TS9CS10 pnpm kpi:totals`); go on with 4. With `erp_perf` there the disk does not matter.
2. `node tools/kpi/k3-ready.mjs`; if it is not 0, `K3_STEP=TS9CS10 pnpm kpi:k3` directly (it seeds). Then `K3_STEP=TS9CS10 pnpm accept:run --only kpi:k3`. Its limit is 600 s and its last recorded run took 130 s with the data set in place, 587 s before that: if it ends on the limit (`timedOut` in docs/acceptance/suites.json), run `K3_STEP=TS9CS10 pnpm kpi:k3` directly to its end and report both times. A row `no reading: ...` in docs/KPI_LOG.md is no reading: the K3 value in autobuild/kpi.json is then an older one, so run it again
3. Did the measured code change since the readings of TS9CS08? Count from the commit that brought each reading into the repository, not from the last commit of that step: its reviewer may have changed code after the measurement.

   ```
   t=$(node -p '(String(JSON.parse(fs.readFileSync("autobuild/kpi.json","utf8"))["TS9B-KT1"].detail).match(/TS9CS08 [0-9T:.-]+Z/)||[""])[0]')
   a=$([ -z "$t" ] || git log -1 --format=%H -S"$t" -- autobuild/kpi.json); b=$(git log -1 --format=%H -- docs/acceptance/k3-vs-base.json)
   for c in "$a" "$b"; do git rev-parse -q --verify "$c^" >/dev/null && git diff --quiet "$c" HEAD -- packages/records/src packages/db/src packages/db/migrations packages/permissions/src packages/server/src/jobs/totals-sync.ts packages/server/src/jobs/totals-check.ts tools/kpi tools/perf pnpm-lock.yaml && echo same || echo changed; done
   ```

   The first line is for TS9B-KT1, the second for the comparison of K3 (`step` in its file must be TS9CS08, else it counts as `changed`). `same`: the reading of TS9CS08 is the evidence. Do not measure again; the report gives it with that step's name. `changed`: for K3 `node tools/kpi/k3-compare.mjs` as in TS9CS08 (with `K3_STEP=TS9CS10`), and after it for TS9B-KT1 `TS9B_STEP=TS9CS10 pnpm kpi:totals --build --answers --gate`, then `pnpm kpi:totals --clean`. The gate makes the same comparison and refuses an old reading of changed code.
4. `TS9B_STEP=TS9CS10 pnpm kpi:totals --exactness --gate`. TS9B-KT2 needs no `erp_perf`: it is measured whatever the disk says
5. `K4_STEP=TS9CS10 K5_STEP=TS9CS10 K6_STEP=TS9CS10 pnpm accept:run --only kpi:k4,kpi:k5,kpi:k6,kpi:k7`. The gate wants each of the four with exit code 0 in docs/acceptance/suites.json, newer than the last change of code (a missed target of K5 or K6 exits 0). If one ends on its limit (`timedOut`): run its command directly to its end with the same variable, report both times, and add the finding for the keeper with `TS9C-10-<n>` and the suite's id in one line of autobuild/FINDINGS.md; the gate then runs it to its end itself

**On a retry** keep a reading that is newer than the last change of code; run only what is missing.

A missed target (TS9B-KT1, K3, K5, K6) is reported with its reading and that of main, not BLOCKED; so is "not measured" of K3 and TS9B-KT1 with the tool's reason of too little disk space (`not measured: database erp_perf is missing and <n> GB are free, under the 20 GB its data set needs`). Any other entry without a value (`started`, `stopped by`, a failed part, `RECORD_INDEX=off`) is not done: run that command again. TS9B-KT2 without a value, a difference in it, a failed request in K4 or a fixture that does not open (K7) is `STATUS: BLOCKED`.

## Done when

- autobuild/kpi.json has `TS9B-KT2` of this step with the value 0 and `TS9B-KT1` of this step (or of TS9CS08 when the code is the same), and docs/KPI_LOG.md has the rows: TS9CS10 for TS9B-KT2, K3, K4, K5 and K6, the step of its reading for TS9B-KT1
- docs/acceptance/k3-vs-base.json compares with the code before the track (or K3 is "not measured")
- the report has the lines `TS9B-KT1:`, `TS9B-KT2:`, `K3:`, `K4:`, `K5:`, `K6:`, `K7:` (reading, target, met or missed), `K3 against the start:`, `Before (main):`, `Not measured:`
- nothing but the files above changed; no server and no worker is running

## Out of scope

- The suites and the full verify (TS9CS11).
