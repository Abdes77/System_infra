# TWS1S11b · Measuring speed: 10,000 sites, and the app beside them (KWS5, KWS7)

## Outcome

Proof that the website server carries 5,000 tenants, and that the business app does not become slower because websites are read.

## Needs from TWS7 and TWS18

All in the branch: `tools/kpi/sites.mjs` and `sites/lib.mjs`, `EXAMPLE_SITES` of `@erp/site/examples`. The load part of KWS9 is a pattern to read, never changed: kws9-load.ts and kws9-load-plan.mjs (cores by `taskset`, turns), kws9-ratio.mjs and kws9-awake.mjs (what the readings of the turns say, and whether the machine slept). Do not lean on its readings.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.107, Q45.112; docs/design/part-45.md section 11
- tools/kpi/sites.mjs (head), tools/kpi/sites/lib.mjs, tools/kpi/k3-compare.mjs (runs in turns against a base tree: worktree, install, order), tools/kpi/k3.mjs (how `records.list` is timed), tools/bundle/report.mjs (`pnpm bundle:report`: the first load of apps/client)
- packages/server/src/sites/ serve.ts, pages.ts, host.ts, health.ts (the check of the database role: pages wait for it at most 1 s after the start); apps/site/server/index.ts; packages/ui/tailwind.ts

## Owns

- tools/kpi/sites/kws5.mjs, kws7.mjs (new) and helpers of their own; tools/kpi/test/sites-load.test.ts (new)
- repairs for speed in packages/server/src/sites, each with a case; one additive index in packages/db/migrations/tenant/4509_*.sql only if a plan (`explain analyze` in the report) shows the need
- autobuild/kpi.json and docs/KPI_LOG.md as the command writes them; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Each file is `tools/kpi/sites/kws<n>.mjs` and exports `kpi = { id, target }` and `measure({ argv, root }) → { value, pass, detail, reading }` as the head of tools/kpi/sites.mjs says; what cannot be measured throws, and a trial gives `reading: null`, so nothing is recorded. What it starts it ends itself, also on an error or a signal (`running` of tools/kpi/sites/lib.mjs). A connection that a script under tools/kpi opens has `types: JSON_TYPES`, last in the options written in the call (check `json-types`).

1. **KWS5.** A database of its own, seeded by SQL as the migrator: 5,000 tenants, 10,000 live sites, 100,000 pages, versions and approvals that hold together. The app as `apps/site` starts it, in a process of its own with the limits it sets; the load comes from another process at a fixed rate that does not wait for answers: 500 requests a second for five minutes, 5 % of them for a page that was never asked for before. Pages with `contact` or `hours` are `no-store` until TWS4 registers `profile.current`: the seeded pages leave them out, so that "from memory" is measured, and the report gives the time of one such page besides. A picture is named by a version with a yes, else it is a 404 (S08c). Targets: p95 at most 50 ms from memory and 250 ms otherwise, 0 errors. Reported besides: memory at the end, the most database connections held (at most 5, read from `pg_stat_activity`), and two short trials without a target: one tenant database that does not answer among several (more than the three connections), and the door holding both platform connections (S08b, item 9) while pages are read.
2. **KWS7.** `records.list` and the home page's calls of the client API are timed in pairs, without and with the load of KWS5 beside them on the same database, in turns (at least six of each), so that a warmer cache favours neither: p95 with load at most 1.05 times. Second half: the first load of `apps/client` built at the merge base with `origin/main` and now, by the figures of tools/bundle/report.mjs (it writes `apps/client/dist/bundle-report.json`); the base is built once for each base commit and its report kept under .tmp by that commit; 0 bytes more, and no input of packages/site in its bundle. The style build of the apps does not read the server packages (packages/ui/tailwind.ts): this comparison is where a mistake there would show.
3. **Who runs where.** On the host the site app is a project of its own and shares only the database with the client app. So here: site app, load, client app and the timing on different cores by `taskset`, the database free; the report says which core did what and the load of the machine before the start. Each comparison has two quiet stretches, before and after: `quietRatio`, the second over the first, says how much the machine wanders by itself; over 1.05 the reading does not count. **A control load**: the same rate and the same number of statements that touch nothing of ours (`select 1`). Shows the control the same ratio, the machine is short of cores and our code is not the cause: `STATUS: BLOCKED` with both readings, nothing is tuned. Tune only when the control is quiet and ours is not.
   **Nothing else may run** while these measure: no verify, no test, no agent beside them. A reading that swings by more than the margin is taken three times and the middle one counts; all three are in the report. If a target is missed, find the largest loss, repair it, measure again, at most three rounds, each a row in docs/KPI_LOG.md. A target that is still missed is reported as missed, never changed; the step is then `STATUS: BLOCKED` with the numbers.
4. **A trial for building**: `--sites 20 --seconds 5` records nothing, ends within a minute and proves that all processes end; it is what you use until the code is final. The seeded database of the counted run is kept between your own runs (`--keep`) and dropped at the end. sites-load.test.ts starts no load: it tests the sums (p95, ratios, verdict: each gated number missed alone is a miss), the schedule of the load generator and the arguments, within 20 s.

## Done when

- **Decided by chain F's chain session on 1 January 2027, after two counted runs had missed the timing half of KWS7:** the step closes with KWS5 and the bundle half of KWS7 as its gated checks; the timing stands as missed in every record and is an open condition before `sites.core` is switched on for a customer (docs/HUMAN_TODO.md 12.TWS1-3). Target, measurement and check are unchanged. So the gate runs `--only KWS5 --gate` and `--only KWS7 --part bundle --gate` in place of the next line.
- `KWS_STEP=TWS1S11b node tools/kpi/sites.mjs --only KWS5,KWS7 --gate` exits 0 (in the background; the report says how long; the gate of this step allows 3,600 s).
- `pnpm test tools/kpi/test/sites-load.test.ts` passes; the seeded database is dropped and every process ended, also after `SIGINT`.
- docs/KPI_LOG.md has the rows.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Verify: exit 0`.

## For the reviewer

You did not see the work and try to break it. Does the load generator measure from the time a request was due, or from when it got round to it? Are the 5 % really new to every cache? Does the comparison of KWS7 build the same thing twice, apart from this track? Run the step's tests, follow each new function to all its callers, and list what you ran and what you only read. You never run a full verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report: the orchestrator then has the whole verify made again and puts the new `Verify:` line into your report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts). A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project when you run touched tests: `--project node` alone leaves out most isolation and permission files.
- **What may run side by side** (4 CPUs, at most two heavy ones at once). Seeding the database and building the base's bundle beside typecheck or lint, before any timing. KWS5, KWS7 and their trials run alone on the machine.
- **The whole verify.** This step needs one that ended with exit 0 on its final code. Two ways count: a full `pnpm verify` here, or GitHub's run with every job green on the pushed head of the track's draft pull request (order 1031). Steps of this track that stand on each other may share one on the last commit that holds them, each with its own review and its own checks green (order 1214); each gate stays as it is and is passed after that run.
  - The builder makes everything else green first (typecheck, lint, check, the step's own tests), writes the report without the `Verify:` line, starts the run detached as the last thing, writes when it started and where its log is, and ends. Nobody asks for it every few minutes. Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red), then `vacuum analyze` on `erp_test`. Then: `mkdir -p .tmp; nohup setsid sh -c 'S=$(date +%s); pnpm verify; echo "VERIFY EXIT $? in $(($(date +%s)-S)) s"' > .tmp/verify-TWS1S11b.out 2>&1 &`. It lasts 65 to 75 minutes; nothing runs beside it (no test, build, server or browser), and it does not run across midnight UTC.
  - The orchestrator waits with one background command, or starts the run itself with `bash autobuild/handoff/TWS1/verify-run.sh TWS1S11b`, which prepares the database too. After exit 0 it puts `Verify: exit 0 in <n> s` at the start of a line of the report (for GitHub's run: `Verify: exit 0, GitHub run <number>, every job green on <commit>`), only when it is true: the gate asks for it. Code changed afterwards: a new run.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts (two messages in the other order), the row-version test of server-admin (the plan `standard` is missing in a new database), prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns" (these four by time alone), and inbox/ai/kpi.test.ts KINB9 (note the line: 215 is time, 166 a missing answer; keep that log). Run such a file alone, name it with both results in the report; the full run is made again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S11b: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Tuning the client app or the database beyond this track's tables.
