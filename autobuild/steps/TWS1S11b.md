# TWS1S11b · Measuring speed: 10,000 sites, and the app beside them (KWS5, KWS7)

## Outcome

Proof that the website server carries 5,000 tenants, and that the business app does not become slower because websites are read.

**Corrected on 25 December 2026, after the merge of main 9d38f8b310 and TWS18 ef5a4e4d43; this wins over what stands below:** A connection that a script under `tools/kpi` opens needs `types: JSON_TYPES`, last in the options written in the call (check `json-types`). KWS9 (e) has a new method: `kws9-ratio.mjs` and `kws9-awake.mjs` beside `kws9-load.ts` are the pattern for quiet stretches.

**Corrected on 30 December 2026, after the merge of main 4117a99956 (autobuild/reports/TWS1-merge-4.md); this wins over everything else here:** Pictures obey S08c, as in S11a. The style sheets of both apps no longer read the server packages (packages/ui/tailwind.ts): the comparison of the first load is the place where a mistake there would show. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). A reviewer never runs a full verify (order 1007).

## Needs from TWS7 and TWS18

All in the branch: `tools/kpi/sites.mjs` and `sites/lib.mjs`, `EXAMPLE_SITES` of `@erp/site/examples`. tools/kpi/sites/kws9-load.ts and kws9-load-plan.mjs (TWS18) show cores by `taskset` and quiet stretches: a pattern to read, never changed; TWS18S13c measures the load part of KWS9 anew, so do not lean on its reading.

## Read

- autobuild/SPEC.md, "KPIs of this track", Q45.107, Q45.112; docs/design/part-45.md section 11
- tools/kpi/sites.mjs (head), tools/kpi/sites/lib.mjs, tools/kpi/k3-compare.mjs (runs in turns against a base tree: worktree, install, order), tools/kpi/k3.mjs (how `records.list` is timed), tools/bundle/report.mjs (`pnpm bundle:report`: the first load of apps/client)
- packages/server/src/sites/ serve.ts, pages.ts, host.ts; apps/site/server/index.ts

## Owns

- tools/kpi/sites/kws5.mjs, kws7.mjs (new) and helpers of their own; tools/kpi/test/sites-load.test.ts (new)
- repairs for speed in packages/server/src/sites, each with a case; one additive index in packages/db/migrations/tenant/4509_*.sql only if a plan (`explain analyze` in the report) shows the need
- autobuild/kpi.json and docs/KPI_LOG.md as the command writes them; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Each file is `tools/kpi/sites/kws<n>.mjs` and exports `kpi = { id, target }` and `measure({ argv, root }) → { value, pass, detail, reading }` as the head of tools/kpi/sites.mjs says; what cannot be measured throws. What it starts it ends itself, also on an error or a signal (`running` of tools/kpi/sites/lib.mjs).

1. **KWS5.** A database of its own, seeded by SQL as the migrator: 5,000 tenants, 10,000 live sites, 100,000 pages, versions and approvals that hold together. The app as `apps/site` starts it, in a process of its own with the limits it sets; the load comes from another process at a fixed rate that does not wait for answers: 500 requests a second for five minutes, 5 % of them for a page that was never asked for before. Pages with `contact` or `hours` are `no-store` until TWS4 registers `profile.current`: the seeded pages leave them out, so that "from memory" is measured, and the report gives the time of one such page besides. Targets: p95 at most 50 ms from memory and 250 ms otherwise, 0 errors. Reported besides: memory at the end, the most database connections held (at most 5, read from `pg_stat_activity`), and two short trials without a target: one tenant database that does not answer among several (more than the three connections), and the door holding both platform connections (S08b, item 9) while pages are read.
2. **KWS7.** `records.list` and the home page's calls of the client API are timed in pairs, without and with the load of KWS5 beside them on the same database, in turns (at least six of each), so that a warmer cache favours neither: p95 with load at most 1.05 times. Second half: the first load of `apps/client` built at the merge base with `origin/main` and now, by the figures of tools/bundle/report.mjs (its `dist/bundle-report.json`); the base is built once for each base commit and its report kept under .tmp by that commit; 0 bytes more, and no input of packages/site in its bundle.
3. **Who runs where.** On the host the site app is a project of its own and shares only the database with the client app. So here: site app, load, client app and the timing on different cores by `taskset`, the database free; the report says which core did what and the load of the machine before the start. Each comparison has two quiet stretches, before and after: `quietRatio`, the second over the first, says how much the machine wanders by itself; over 1.05 the reading does not count. **A control load**: the same rate and the same number of statements that touch nothing of ours (`select 1`). Shows the control the same ratio, the machine is short of cores and our code is not the cause: `STATUS: BLOCKED` with both readings, nothing is tuned. Tune only when the control is quiet and ours is not.
   **Nothing else may run** while these measure: end the full verify first, run no agent's tests beside them. A reading that swings by more than the margin is taken three times and the middle one counts; all three are in the report. If a target is missed, find the largest loss, repair it, measure again, at most three rounds, each a row in docs/KPI_LOG.md. A target that is still missed is reported as missed, never changed; the step is then `STATUS: BLOCKED` with the numbers.
4. sites-load.test.ts starts no load: it tests the sums (p95, ratios, verdict: each gated number missed alone is a miss), the schedule of the load generator and the arguments, within 20 s. A trial with `--sites 20 --seconds 5` records nothing and proves that all processes end.

## Done when

- `KWS_STEP=TWS1S11b node tools/kpi/sites.mjs --only KWS5,KWS7 --gate` exits 0 (in the background; the report says how long).
- `pnpm test tools/kpi/test/sites-load.test.ts` passes; the seeded database is dropped and every process ended, also after `SIGINT`.
- docs/KPI_LOG.md has the rows.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the report has `Verify: exit 0`.

## For the reviewer

You did not see the work and try to break it. Does the load generator measure from the time a request was due, or from when it got round to it? Are the 5 % really new to every cache? Does the comparison of KWS7 build the same thing twice, apart from this track? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S11b.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S11b.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S11b.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, billing/ended-debt.test.ts "goes the whole way", request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10'. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S11b: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Tuning the client app or the database beyond this track's tables.
