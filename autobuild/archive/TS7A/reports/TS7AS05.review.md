# TS7AS05 review

## Problems found

1. **Minor (robustness of a long-running process): heartbeat answer bodies were never read or cancelled.**
   The `standby:watch` loop sends a GET every check, potentially for weeks. Each answer's body was left
   unread. Undici keeps a socket held by an unread body until garbage collection, so it is meant to be
   consumed or cancelled.
   - Changed: `tools/standby/watch.mjs`, the `heartbeat()` helper of `standbyWatch`. After the fetch it now
     runs `await res.body?.cancel().catch(() => {})`. It still returns `sent`, or `failed` with the status,
     exactly as before.
   - Test: a new case in `tools/standby/test/status.test.ts`, "cancels the body of every heartbeat answer,
     so the long-running loop holds no socket". It covers a 200 and a 503 answer, each with a stream that
     never ends. Without the fix it fails (checked by removing the line: 1 failed, 15 passed).

No other problems found.

## What I checked

- **Brief and interfaces.** The `standbyStatus` shape and the order of states hold. The classification
  (`classifyStatus`) and the heartbeat decision (`heartbeatDue`) are pure. The lag is the standby's
  `clock_timestamp()` minus the newest `beat_at`, minus one beat interval, floored at 0. `behind` and
  `unpublished` are correct. The extra `error` field and "a lost slot counts as broken" are recorded in
  `docs/DECISIONS.md` and in the report's Deviations.
- **The watcher.**
  - It beats as erp_replicator through `requireSource`, every 10 s or every interval when that is shorter.
  - It checks every interval and syncs at the start and then every hour. The heartbeat is sent only when
    every pair streams within the limit.
  - `--once` waits for its beat with a bounded poll, not a fixed sleep. Its exit codes are right.
  - SIGTERM and SIGINT stop the loop, and its connections are closed in `finally`.
  - Every task inside the loop catches its own errors, so one failure does not end the loop.
- **Resume.** `standbySync`, then `enable`, then a refresh.
- **`sync.mjs` (frozen except for defects).** It now skips the refresh of a disabled subscription. This is a
  real defect fix: PostgreSQL refuses `REFRESH PUBLICATION` on a disabled subscription. It is listed under
  Deviations and covered by the slow test.
- **Security.** Every error passes `cleanError` before it enters an event, and the whole JSON line is
  cleaned again. `no-leak.test.ts` puts the marker in the heartbeat host and path and covers status, watch
  `--once` and resume. No secret is in the code or in `.env.example`.
- **Tests are honest.** The fast timing tests use an injected clock with exact schedules. The slow test
  uses a real listener, a real `disable` and resume, a real lock that blocks the apply worker, and a real
  dropped slot. The `tools/backup/cli.test.ts` change adds `standby-lag` to its expected list and loosens
  nothing.
- **Other items.**
  - The Dockerfile matches `tools/backup/Dockerfile` minus the PostgreSQL client, and has the header.
  - `monitors.json` gains `standby-lag` (60 + 60 s); the existing entries are unchanged.
  - The three scripts exist.
  - The DECISIONS reuse lines are present.
  - There is no duplicate implementation: `standbySync`, the cleaner, the uptime list and the `runBackup`
    heartbeat pattern are all reused.
  - No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).
  - Nothing was copied, so `THIRD_PARTY.md` needs no row.
  - No UI was added.

## Commands run

- `pnpm test tools/standby/test tools/uptime`: 8 files, 120 tests passed (before the new case was added).
- `pnpm exec vitest run tools/standby/test/status.test.ts` with the fix removed: 1 failed, 15 passed. With
  the fix restored, all 16 tests in that file pass inside the full verify run.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/watch.slow.test.ts`: 4 passed in 15.8 s. Nothing was left
  under `.tmp/standby`.
- `pnpm verify` (in the background, output in `.tmp/verify.log`): `verify: ok in 834.5 s`, EXIT 0.
