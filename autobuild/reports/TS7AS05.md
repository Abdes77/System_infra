STATUS: DONE

# TS7AS05: standbyStatus, standby:status, standby:watch with the heartbeat, standby:resume, Dockerfile

## Done when

- `pnpm verify` exits 0. Ran it in the background, with its output in `.tmp/verify.log`:
  `verify: pnpm test ok in 946.3 s` / `verify: ok in 946.5 s` / `EXIT 0` (33623 passed, 30 skipped).
  The first run failed on one test, `tools/backup/cli.test.ts` "the heartbeat variables of monitors.json are the
  ones the jobs read". That test pins the list of heartbeats, so it gained `'standby-lag': 'STANDBY_HEARTBEAT_URL'`
  and a check that `tools/standby/config.mjs` reads `env.STANDBY_HEARTBEAT_URL`. This adds to the test and
  loosens nothing. The second run passed.
- `pnpm test tools/standby/test tools/uptime` passes. Ran `pnpm exec vitest run tools/backup/cli.test.ts tools/standby/test tools/uptime`:
  `Test Files 9 passed (9)`, `Tests 130 passed (130)`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/watch.slow.test.ts` passes:
  `Tests 4 passed (4)`, `Duration 15.47s` (real 0m16.3s). `ls -A .tmp/standby` printed nothing afterwards.
  I also ran every standby slow test together, because `sync.mjs` changed (`ERP_SLOW_TESTS=1 pnpm test tools/standby/test`):
  `Test Files 12 passed (12)`, `Tests 145 passed (145)`, EXIT 0.
- The three scripts exist in `package.json`:
  - `standby:status` runs `tsx tools/standby/status.mjs`
  - `standby:watch` runs `tsx tools/standby/watch.mjs`
  - `standby:resume` runs `tsx tools/standby/watch.mjs resume`

  `tools/standby/Dockerfile` exists. Its header says "Described here; nothing in the build builds or runs it."
  It uses Node 22, corepack, the repository, `pnpm install --frozen-lockfile`, `USER node` and
  `CMD ["pnpm", "standby:watch"]`, with no PostgreSQL client.
- `docs/DECISIONS.md` has the reuse lines: five new `TS7AS05` lines at its end. The first one is
  "reuse existing `standbySync` …, heartbeat pattern of `runBackup` …, `standbyCleaner`/`cleanError` …, uptime list …".

Timings:
- In `.tmp/verify/vitest.json`, `no-leak.test.ts` took 0.09 s and `status.test.ts` 0.07 s. A standalone run of
  `no-leak.test.ts` (44 tests) took 2.2 s, setup included. Both are well under 20 s.
- The slow file `watch.slow.test.ts` takes about 16 s of wall time.
- Verify now takes 946 s, against 938 s for the failed run before the fix. The new fast tests add well under a
  second, so the step itself adds almost nothing. Verify is near the 1,000 s limit, so I ran
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` as the brief asks: "deleted 1370, failed 0".

Tests added:
- **`tools/standby/test/status.test.ts` (fast):**
  - the classification and its order of precedence (a lost slot counts as broken)
  - the lag floor, including a beat stamped ahead of the standby's clock and no heartbeat row
  - `behind` and `unpublished`
  - the heartbeat decision: no heartbeat when one pair lags, copies or is disabled
  - argument parsing
  - the watcher's timing on an injected clock: a beat every 10 s (every `--interval` when that is shorter), a check every interval, a sync at the start and every hour
  - `--once` exit codes, and the wait for the beat to arrive, bounded by the lag limit
  - the stop through the signal, and the refusal of a pair without a source URL
- **`tools/standby/test/watch.slow.test.ts`**, with a local HTTP listener as the heartbeat and a lag limit of 3 s:
  - A streaming pair gets its heartbeat and reads `streaming`. `standby:status` and `--json` exit 0.
  - After `alter subscription … disable` the pair reads `disabled` and gets no heartbeat, with `standby.broken`
    logged. A table added while the copy is disabled is published by the sync, and `standby:resume` brings the
    pair back to `streaming` with that table's rows copied.
  - A lock held on the standby (`lock table synth.ticks in access exclusive mode`, while the primary inserts every
    500 ms) makes the lag pass the limit. `standby.lag_high` is logged, the heartbeat stays withheld for further
    checks, and once the lock is released the pair streams and gets heartbeats again. The watcher loop runs in
    process with `--interval` 1 and stops through its signal.
  - With the slot dropped on the primary, the pair reads `broken`.
- **`no-leak.test.ts`:** status (plain, `--json`, `--names`, a bad option), watch `--once` (with all sources,
  with a source missing, with a refused configuration, with a bad interval), a heartbeat that fails or answers 503,
  and resume (all pairs, `--names main`, `--names zz`). Each runs against unreachable URLs, with the marker in the
  heartbeat URL. No line holds the marker, a URL or the heartbeat path, and no heartbeat is requested for pairs
  that cannot be read.
- **`tools/uptime/monitors.test.ts`:** the expected list gains `standby-lag`, plus a check that its period and grace add up to 2 minutes.

## Deviations

- **`tools/standby/sync.mjs` defect fix** (that file is frozen except for a defect). `standbySync` refreshed the
  subscription whenever it had added tables. PostgreSQL refuses `REFRESH PUBLICATION` on a disabled subscription,
  so a sync on a disabled pair (the hourly sync, `standby:migrate`, or resume's own sync) failed after it had
  already published the table. A second run then left the table published but never subscribed, so its rows were
  never copied.
  - Now the refresh is skipped while the subscription is disabled, and a line is logged.
  - `standby:resume` refreshes after `enable`.
  - The slow test covers this. `sync.slow.test.ts` still passes with its exact log lines.
- **`standby:resume` lives in `tools/standby/watch.mjs`.** It is reached through the first argument `resume`,
  because the brief owns no resume file. As a side effect, `pnpm standby:watch resume` also resumes.
- **`standbyStatus` adds an optional `error` field.** It holds the clean reason and appears only when the pair is
  `unreachable`. A read failure of any kind on a side counts as `unreachable`. A slot whose `wal_status` is
  `lost` counts as `broken`.
- **The watcher logs more events than the brief lists.** Besides the three in the brief it writes
  `standby.beat_failed`, `standby.sync`, `standby.sync_failed` and `standby.config_failed`.
- **Watcher timing.** The first `standbySync` runs at the watcher's start, then every hour. The first check comes
  one interval after the start.
- **`--once`** waits at most the lag limit, and at most 30 s, for its beat to arrive. It exits 1 when the
  heartbeat request fails, as `runBackup` does.
- **`.env.example`** gained `STANDBY_HEARTBEAT_URL` and `STANDBY_LAG_LIMIT_SECONDS` (rule 8). No earlier TS7A
  step had listed any `STANDBY_*` variable.
- **`tools/backup/cli.test.ts`** was extended as described above.

Rule 14: no package search. The step is platform glue around PostgreSQL's catalogs and the existing heartbeat
pattern, nothing generic or standard. Nothing was copied, so `THIRD_PARTY.md` is unchanged.

UI deferred: none. The step builds no screen; the standby is operated by commands (design 2.6).

## Skipped:

- No live check. The uptime account's heartbeat `standby-lag` and the watcher's host are owner work, which
  TS7AS13 writes into `docs/HUMAN_TODO.md` (design section 8). This brief names no `HUMAN_TODO` line, so none was
  added.
