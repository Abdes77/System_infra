STATUS: DONE

# TS7AS10 · Rehearsal pnpm rehearse:standby (KSB1 to KSB3) and the engine run together

Attempt 2. The code from attempt 1 was complete and every check passed at the gate
(autobuild/logs/TS7AS10.build.1.log). Only this report was missing. I kept the code as it was, ran the
checks again and wrote this report.

## Done when

- `pnpm verify` exits 0.
  - Ran: `pnpm verify > .tmp/verify.log` in the background.
  - Output: `verify: pnpm test ok in 888.5 s` / `verify: ok in 888.7 s`, exit 0. The gate's run in
    attempt 1 ended `verify: ok in 886.8 s` (943 files passed, 17 skipped).
- `pnpm rehearse:standby --gate --log` exits 0 once (three rows `KSB1` to `KSB3` in `docs/KPI_LOG.md`).
  - Attempt 1 ran it with `--log`. `docs/KPI_LOG.md` gained exactly three rows tagged `TS7AS10`:
    `KSB1` (lag p95 0 s, max 0 s over 14 samples), `KSB2` (scripted stages 1 s, sign-in ok, known record
    ok, 0 of 120 acknowledged writes older than dataUpTo lost) and `KSB3` (pause 0.2 s, 0 of 64 lost).
  - The gate then ran `pnpm rehearse:standby --gate` twice and both exited 0.
  - `node tools/checks/kpi-log.mjs KSB1|KSB2|KSB3` gave `kpi-log ok: row for KSB1/2/3`.
  - This attempt: `pnpm rehearse:standby --gate` exited 0 with these readings:
    - `KSB1 0: target met; lag p95 0 s, max 0 s over 14 sample(s) every 2 s under write load`
    - `KSB2 0.9: target met; disaster switch: scripted stages 0.9 s; sign-in ok; known record ok; 0 of 120 acknowledged writes older than dataUpTo lost (0 newer lost; ...)`
    - `KSB3 0.2: target met; planned switch back: pause 0.2 s (fence to hosting); 0 of 64 acknowledged writes lost`
- `pnpm test tools/rehearse/test/standby.test.ts tools/standby/test` passes.
  - Ran it together with `tools/seed/urls.test.ts`: 12 files, 243 tests passed. In attempt 1 the gate
    ran the two paths alone: 11 files, 240 tests passed.
- The slow files touched by the seam fixes pass, and nothing is left under `.tmp/standby`.
  - At the gate, `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` ran the whole slow folder,
    `sync.slow.test.ts` included: 17 files, 260 tests passed, 27.5 s wall.
  - Afterwards `pgrep -fa '[.]tmp/standby/'` printed nothing and `ls -A .tmp/standby` printed nothing.
    Both commands printed nothing again after this attempt's rehearsal and verify.
- `autobuild/kpi.json` holds KSB1, KSB2 and KSB3 with `pass: true`.
  - The gate's check printed `KSB1 to KSB3 pass`. This attempt's rehearsal wrote all three again, each
    with `pass: true`.
- The report has `Plan changes needed:` (see below) and the rehearsal's wall time.
  - `git diff --numstat HEAD -- docs` gives `8 0 docs/DECISIONS.md` and `3 0 docs/KPI_LOG.md`: no line
    removed.

## Times

- **Rehearsal wall time:** 62 s for the whole `pnpm rehearse:standby --gate`. The tool reports
  `rehearse:standby total 61.5 s` (63.5 s in the gate's run). That is well under 10 minutes.
  - The 30 s write load and the watcher take most of it.
  - Disaster switch: scripted stages 0.9 s, of which stage `after` (`pnpm jobs:rebuild` against B)
    takes 0.8 s.
  - Planned switch back: 1.2 s in total, with a 0.2 s pause.
- **Slow files:** `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` took 27.5 s (17 files).
- **Fast tests added to verify:** about 0.05 s.
  - `tools/rehearse/test/standby.test.ts`: 12 ms
  - `tools/seed/urls.test.ts`: 4 ms
  - the new case in `tools/standby/test/migrate.test.ts`: about 38 ms for the whole file
  - Source: `.tmp/verify/vitest.json`.
- **Verify total:** 888.7 s. This is past the ~800 s mark, so I ran
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` afterwards. It deleted 32 closed test tenants,
  0 failed. I raised no limit.

## What was built

- `tools/rehearse/standby.mjs` (`pnpm rehearse:standby [--log] [--gate]`) follows design 2.12:
  1. `startPair`, then `standbyMigrate` (B first), then `pnpm seed --urls-from-env` on A, then
     `standbyInit`.
  2. The in-process `testApp` and `adminTestApp`, with a 30 s write load through `createLoad`. An id
     counts as acknowledged only after a 2xx `records.create` answer, stamped with the time of that
     answer. The `standbyWatch` watcher runs every 2 s (KSB1).
  3. `A.kill()` while the load still runs, then `runSwitch --disaster --confirm main --driver local`
     with the targets `client` and `admin`, `SWITCH_*` set to B, and
     `STANDBY_AFTER_SWITCH=jobs:rebuild`. An injected `healthFetch` calls `/api/health` of the
     in-process APIs. Then sign-in and the known record on B, and the missing ids split at `dataUpTo`
     (KSB2).
  4. `A.restart()`, `runCleanup --old-primary main`, then `standbyInit --rebuild` with A as the standby
     of B. A write load on B and the watcher run during `runSwitch --planned` back to A. KSB3 is the
     lost ids plus the pause from the start of `fence` to the end of `hosting`.
  5. Readings go through `writeReading`, rows through `logRow`/`stepTag`, and the exit code through
     `gateExit`. Options are checked with `checkOptions`. Clusters are stopped and `.tmp/standby` is
     removed in `finally`.
- `tools/rehearse/test/standby.test.ts` covers the options, the KSB1/KSB2/KSB3 verdicts and every miss,
  the acknowledged-write bookkeeping, the split at `dataUpTo`, the pause measurement, the log rows and
  exit codes, and the environments of the run (shell database URLs dropped; the `local` driver's
  re-pointing).
- `package.json` gains the script `rehearse:standby` (`tsx tools/rehearse/standby.mjs`).

## Seam fixes found by running everything together

- **`standby:migrate` before the first `standby:init`.**
  - The problem: it stopped at the sync with "not this pair's standby (standby.state is none)". Yet
    init needs the standby migrated, and `pnpm db:migrate` refuses while `STANDBY_URLS` is set, so the
    design's order (migrate B first, then init) could not run.
  - The fix: `standbySync` (`tools/standby/sync.mjs`) takes `skipNotSetUp`. A standby whose role is
    `none` and which has no subscription of the pair is left as it is, with result
    `skipped: 'not-set-up'`. `standby:migrate` (`tools/standby/migrate.mjs`) passes this flag and names
    the pair in its last line: "not set up yet: main, run pnpm standby:init". Every other refusal still
    stops it.
  - Tests: a new case in `tools/standby/test/migrate.test.ts`, and in
    `tools/standby/test/sync.slow.test.ts` a new describe (real pair: migrate before init, then in step
    after init). An existing case there gained the assertion that a standby with role `none` that still
    has its subscription is never skipped. Existing assertions are unchanged.
- **`pnpm seed` could not reach a private cluster.** It always overwrote the database URLs with a local
  target's. It gains `--urls-from-env`, which seeds the URLs of the environment.
  - `localUrlsProblem` refuses unless the migrator, admin and client URLs are all present and every
    `*DATABASE_URL*` points at 127.0.0.1, localhost or [::1].
  - Messages name variables, never values.
  - `--urls-from-env` together with `--target` is refused.
  - Test: `tools/seed/urls.test.ts`.

## Deviations

- `tools/seed/index.mjs` and the new `tools/seed/urls.test.ts` are outside "Owns". The brief allows
  "`pnpm seed` against A's URLs". I chose to extend the existing seed command with a flag rather than
  write a second seeder, following the "reuse before port" rule. DECISIONS has the line.
- A is killed while the write load still runs, not after it ended. If A were killed after the load,
  "none older than dataUpTo lost" would hold by construction. The watcher stops first, so the KSB1
  samples are the lag while streaming.
- The rehearsal runs `runSwitch` without `--log` and writes its own KSB2 and KSB3 rows, which carry the
  lost-write counts. This way each `--log` run appends exactly three rows.
- KSB1 uses the lag exactly as the watcher reports it (design 2.6: the age of the latest beat minus the
  2 s beat interval, floored at 0). That is why the local reading is 0 s. A run with fewer than 5
  samples, or with any sample not streaming, counts as a miss.
- The staff API (`adminTestApp`) is also started in process, so that stage `health` can check the
  target `admin` as well as `client`.

## Skipped

- none. Everything is local: two private PostgreSQL clusters, the `local` hosting driver, no hosted
  database and no Vercel call. No `docs/HUMAN_TODO.md` entry was needed.

## Search (rule 14)

- None. This step is platform-specific: the standby engine and the rehearsal of our own commands. It
  reuses the existing helpers listed in the DECISIONS lines: `startPair`, `waitFor`, `standbyMigrate`,
  `standbyInit`, `standbyWatch`, `runSwitch`, `runCleanup`, `reportOf`, `createLoad`, `prepare`,
  `percentiles`, `testApp`, `signInAs`, `adminTestApp`, `pnpm seed`.

## UI deferred

- none

Plan changes needed:
- TS7AS11:
  - Add `pnpm seed --urls-from-env` refusals (a missing role URL, a non-local URL, `--target`
    together with it) to the KSB5 commands of `no-leak.test.ts`. The messages already name only
    variables.
  - Item 4 (order) should also examine the new `skipNotSetUp` path of `standbySync`. It must apply only
    to a standby with role `none` and no subscription of the pair, never to a fenced or detached former
    standby. The current code and `sync.slow.test.ts` assert this; the review should confirm it.
  - `tools/rehearse/standby.mjs` already checks its options with `checkOptions` (exit 2 with the usage).
- TS7AS12:
  - The rehearsal measures about 62 to 64 s of wall time, and the standby slow folder about 28 s. The
    provisional timeouts of 900 s become about 100 s and 50 s once measured through `accept:run`, which
    leaves more room than the brief assumes.
  - `--log` tags rows with `stepTag`, which reads `autobuild/state.json` (or `K3_STEP`), so a run during
    TS7AS12 is tagged `TS7AS12` as the brief expects. No change needed.
- TS7AS13:
  - The "Set up the standby" section must give the order `pnpm standby:migrate` (it migrates a new
    standby and prints "not set up yet: <pair>, run pnpm standby:init"), then `pnpm standby:init`.
  - The rehearsal section can name `pnpm seed --urls-from-env` as the way the rehearsal seeds a private
    cluster.
  - `.env.example` gets no new variable from this step.
