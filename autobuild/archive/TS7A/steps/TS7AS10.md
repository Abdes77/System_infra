# TS7AS10 · The timed rehearsal, and the engine run together

## Outcome

`pnpm rehearse:standby [--log] [--gate]` runs the whole standby life on the build machine (design
2.12) and measures KSB1 (lag under write load: p95 at most 5 s, never above 60 s), KSB2 (disaster
switch: scripted stages at most 300 s; sign-in and a known record work after; 0 acknowledged writes
lost that are older than `dataUpTo`) and KSB3 (planned switch back: 0 acknowledged writes lost; pause
at most 120 s). It is also this milestone's integration: every command of the engine runs together for
the first time, so fix the seams you find, and list in the report the later briefs (TS7AS11 to
TS7AS13) that no longer match the code.

## Read

- `docs/design/part-31.md` sections 2.6, 2.7, 2.9, 2.12, 9 (KSB1 to KSB3)
- `tools/standby/pg-local.mjs` (`startPair`), `setup.mjs`, `migrate.mjs`, `watch.mjs`, `switch.mjs`,
  `hosting.mjs` (driver `local`), `cleanup.mjs`, `status.mjs`
- `tools/rehearse/recovery.mjs` (the in-process API: `testApp`, `signInAs` through `tsImport` with
  `tools/dev/tsconfig.json`; checks; cleanup on failure), `tools/rehearse/lib.mjs`,
  `tools/rehearse/load.mjs` (`createLoad`, `percentiles`)
- `tools/kpi/k3.mjs` (`logRow`, `stepTag`), `tools/kpi/lib.mjs` (`writeReading`, `gateExit`),
  `tools/backup/args.mjs` (`checkOptions`), `tools/seed/index.mjs` (seeding with URLs from the env)

## Owns

- `tools/rehearse/standby.mjs` (new); `package.json` script `rehearse:standby` (`tsx`)
- `tools/rehearse/test/standby.test.ts` (fast: the verdicts, the log rows, the options)
- Seam fixes in `tools/standby/**` found by running everything together, each with a test and a line
  under Deviations
- `docs/KPI_LOG.md` (rows written by `--log`), `autobuild/kpi.json` (readings KSB1 to KSB3);
  `docs/DECISIONS.md`: new lines at its end

## Do not change

- `tools/kpi/**`, `tools/accept/**`, `vitest.config.ts`, `tools/verify*.mjs`: imported or untouched.
- The slow tests of TS7AS01 to TS7AS09 keep their assertions (a test that is wrong is corrected with a
  reason in the report, never loosened).

## The run (design 2.12)

1. `startPair` (clusters A and B); `standby:migrate` (B first); a tenant with a member and a known
   record seeded on A (`pnpm seed` against A's URLs, or the seed functions in process); `standby:init`.
2. The client API in process against A; a write load of record creations for 30 seconds through the
   API, remembering every acknowledged id with its time; the watcher in process every 2 seconds,
   collecting lag samples (KSB1).
3. `A.kill()`; `runSwitch` `--disaster --confirm main` with explicit targets `client` and `admin` on the
   `local` driver, `SWITCH_CLIENT_*` and `SWITCH_ADMIN_*` set to B's client and admin URLs, `APP_DOMAIN`
   set, and an injected health check for stage 9 (the in-process `testApp` has no port: it calls
   `/api/health` through `testApp`). The `local` driver re-points `process.env`'s `CLIENT_*` and `ADMIN_*`
   URLs at B; `@erp/db`'s pools are keyed by URL, so that is enough (as `tools/rehearse/recovery.mjs`
   does); `packages/**` stays unchanged. `STANDBY_AFTER_SWITCH=jobs:rebuild`: stage 8 really runs
   `pnpm jobs:rebuild` against B and counts toward KSB2's 300 s. Time the scripted stages; sign in and
   read the known record on B; acknowledged ids missing on B, split into older and newer than `dataUpTo`
   (KSB2: none older).
4. `A.restart()`, `standby:cleanup --old-primary main`, `standby:init --rebuild` with A as the standby of
   B; the watcher keeps running in process during the switch back; a write load on B; `runSwitch
   --planned` back to A with the same targets and driver; acknowledged ids missing on A (KSB3: none);
   the pause, from the start of stage `fence` to the end of stage `hosting` (stage 7), as design 2.9.
5. Print one line per check and the three readings; `--log` appends three rows (`KSB1`, `KSB2`,
   `KSB3`) to `docs/KPI_LOG.md` with `logRow` and the step tag of `stepTag`; the readings go to
   `autobuild/kpi.json` with `writeReading`; `--gate` exits 1 on any miss. Clusters stopped and
   `.tmp/standby` emptied at the end, also after a failure. The whole run stays well under 10 minutes.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: the rehearsal helpers named under Read, never copies; DECISIONS lines
  `- TS7AS10: reuse existing <thing> instead of port (<why>)`. A duplicate is a MUST finding.
- The rehearsal is not part of `pnpm verify`: TS7AS12 adds it to the acceptance suites. Report its
  wall time and that of the slow files you ran; report
  the seconds the fast tests add to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- Local only: no hosted database, no Vercel call, no credential value anywhere.
- Stop every cluster and the in-process API: `pgrep -fa '[.]tmp/standby/'` prints nothing at the end.

## For the reviewer

Besides this step's diff, review the combined code of TS7AS04, TS7AS05 and TS7AS07 as it runs here
(order of migrations, the watcher's heartbeat decision, the hosting stages with the `local` driver), and
that the readings are measured, not assumed: an id counted as acknowledged only after a 2xx answer.

## Done when

- `pnpm verify` exits 0.
- `pnpm rehearse:standby --gate --log` exits 0 once (three rows `KSB1` to `KSB3` in `docs/KPI_LOG.md`);
  the gate repeats it.
- `pnpm test tools/rehearse/test/standby.test.ts tools/standby/test` passes.
- The slow files your seam fixes touch pass (`ERP_SLOW_TESTS=1 pnpm test <those files>`); the gate runs
  the whole slow folder. Nothing left under `.tmp/standby`.
- `autobuild/kpi.json` holds KSB1, KSB2, KSB3 with `pass: true`.
- The report has `Plan changes needed:` (the briefs of TS7AS11 to TS7AS13 to correct, or "none") and the
  rehearsal's wall time; `git diff --numstat HEAD -- docs` shows no removed line.

## Out of scope

The hardening pass and the full no-leak test (TS7AS11); the acceptance suites (TS7AS12); documents
(TS7AS13).
