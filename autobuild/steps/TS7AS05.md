# TS7AS05 · Status, the watcher and resume

## Outcome

The owner learns within two minutes when the copy falls behind or stops: a watcher next to the standby
beats on the primary every 10 seconds, reads each pair's state every minute, keeps the pair in step
every hour, and calls the uptime heartbeat only while every pair streams within the lag limit (design
2.6). `pnpm standby:status` shows the same facts once; `pnpm standby:resume` restarts a copy that an
error stopped. A container description lets the owner run the watcher later.

## Read

- `docs/design/part-31.md` sections 2.6, 2.9 (second bullet), 8 (the watcher's line)
- `tools/standby/config.mjs`, `secrets.mjs`, `sync.mjs`, `tables.mjs`, `setup.mjs`, `test/support.ts`
- `tools/backup/run.mjs` lines 295 to 360 (`runBackup`: the heartbeat request, its time limit, the
  cleaned messages) and `tools/backup/Dockerfile`
- `tools/uptime/monitors.json` and `tools/uptime/monitors.test.ts`
- `packages/db/src/queue.ts` line 731 (the JSON log line shape `{ event: ... }`)

## Owns

- `tools/standby/status.mjs`, `watch.mjs`, `Dockerfile` (new); `package.json` scripts
  `standby:status`, `standby:watch`, `standby:resume`
- `tools/uptime/monitors.json` and `tools/uptime/monitors.test.ts`: the heartbeat `standby-lag` added
- `tools/standby/test/status.test.ts` (fast), `watch.slow.test.ts`; additions to `no-leak.test.ts`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `tools/standby/setup.mjs`, `sync.mjs`, `config.mjs`, `migrate.mjs` (fix a defect only with a line
  under Deviations); the existing monitors and heartbeats of `monitors.json`.

## Interfaces

- `standbyStatus(pair)` returns `{ name, state, lagSeconds, dataUpTo, slot: { active, walStatus,
  retainedBytes }, behind: string[], unpublished: string[] }`; `state` in this order of precedence:
  `unreachable` (either side cannot be reached), `broken` (subscription or slot missing), `disabled`
  (`pg_subscription.subenabled` false), `copying` (a table not yet `r` in `pg_subscription_rel`),
  `streaming`. `dataUpTo` is the newest `standby.heartbeat.beat_at` on the standby; `lagSeconds` is
  `now() - dataUpTo` minus the beat interval, floored at 0; `behind` the primary's migrations the
  standby lacks; `unpublished` listed tables missing from the publication. Keep the classification a
  pure function of the facts read, so the fast test covers it.
- `pnpm standby:status [--names]`: one line per pair (and `--json`), exit 1 unless all stream within
  the limit.
- `pnpm standby:watch [--once] [--interval <s>]`: `standby.beat()` on each primary as `erp_replicator`
  (`requireSource`) every 10 seconds (or every `--interval` when shorter), a status check every
  `--interval` (default 60), `standbySync` every hour; calls `STANDBY_HEARTBEAT_URL` (GET, 15 s limit,
  as `runBackup`) only when every pair is `streaming` with lag at most `STANDBY_LAG_LIMIT_SECONDS`;
  writes JSON lines `standby.status` (every check), `standby.lag_high`, `standby.broken` (also for
  `disabled` and `unreachable`), never a secret. `--once`: one beat, one check after the beat has had
  time to arrive, the heartbeat decision, exit 0 when healthy, else 1. Stops cleanly on SIGTERM.
  Exported as a function too, with the interval, the clock and `fetch` injectable (TS7AS10 runs it
  every 2 seconds in process).
- `pnpm standby:resume [--names]`: `standbySync`, then `alter subscription … enable`.
- `tools/standby/Dockerfile`: like `tools/backup/Dockerfile` (Node 22, corepack, the repository,
  `pnpm install --frozen-lockfile`, `USER node`), no PostgreSQL client needed, `CMD ["pnpm",
  "standby:watch"]`; a header saying nothing in the build builds or runs it.
- `monitors.json`: heartbeat `{ "name": "standby-lag", "periodSeconds": 60, "graceSeconds": 60,
  "variable": "STANDBY_HEARTBEAT_URL" }` (an alert after two minutes without a beat, design 2.6); the
  test's expected list gains it.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: reuse the heartbeat pattern and cleaner, the uptime list, `standbySync`; DECISIONS
  lines `- TS7AS05: reuse existing <thing> instead of port (<why>)`. A duplicate is a MUST finding.
- Cluster tests are `*.slow.test.ts` (acceptance suite `standby`); use a short lag limit and interval
  there. Report the slow file's wall time and the seconds added to verify (about 800 s of 1,000 s; near
  it run `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- No credential value in the repository or output. Stop every cluster, watcher loop and local listener.

## Tests

- `status.test.ts` (fast): the classification and precedence, the lag floor, the heartbeat decision
  (one pair lagging or not streaming: no heartbeat); the watcher's timing with an injected clock: a beat
  every 10 s, a check every `--interval`, `standbySync` once an hour.
- `watch.slow.test.ts`, with a local HTTP listener as the heartbeat: a streaming pair gets a heartbeat
  and reads `streaming`; after `alter subscription … disable` it reads `disabled` and gets none, and
  `standby:resume` brings it back to `streaming`; with the slot dropped on the primary it reads
  `broken`; a lock held on the standby (`query()`, `lock table … in access exclusive mode` on a table
  the primary keeps writing to) blocks the apply worker, the lag grows past the limit, the heartbeat
  stops and `standby.lag_high` is logged; released, it streams again.
- `no-leak.test.ts`: status, watch `--once` and resume against unreachable URLs and a heartbeat URL
  carrying the marker: no marker, no URL, no heartbeat path in any output.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test tools/uptime` passes.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/watch.slow.test.ts` passes; nothing left under
  `.tmp/standby`.
- The three scripts exist; `tools/standby/Dockerfile` exists with its header.
- `docs/DECISIONS.md` has the reuse lines.

## Out of scope

The switch-over (TS7AS06); the uptime account and the watcher's host (owner work, TS7AS13 writes it).
