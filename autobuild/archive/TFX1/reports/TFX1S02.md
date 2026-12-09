STATUS: DONE

# TFX1S02 · ping.test.ts: the timeout race removed

## What `main` did to these files

`git fetch origin main`, then `git log --oneline HEAD..origin/main -- packages/db/test/ping.test.ts packages/db/src/platform-api.ts`
lists TK4S04 (`73a4e7ec`, "The ping test without its timing race (QK4.5)") and unrelated additions to platform-api.ts
(T09C, T01A). TK4S04 changed `query.cancel()` to `query.cancel().catch(() => {})` in `pingDb`. It also rewrote the slow case
to use fake timers and wait for relay events (an answer held, the cancel served). That rewrite drops the
`toBeLessThan(2000)` / `toBeLessThan(1000)` bounds, which this step must keep. I took two parts of its approach: the
`.catch` on the cancel promise, and a relay that detects the CancelRequest packet (code 80877102) and reports when the
server has served it. I did not take the fake clock. When the track merges `main`, ping.test.ts and the `pingDb` hunk
will conflict. Keep this step's version of both.

## Reproduction (old code)

- `node autobuild/steps/tfx1-proof.mjs proof ping-old --load --exclude ping.test.ts -- pnpm test packages/db/test/ping.test.ts`
  gave `20 runs in a row passed under load` (43 s). With `--runs 50`: `50 runs in a row passed under load` (109 s).
  With `--runs 50` again plus 8 busy CPU loops: 50 passed (425 s). The file as it stands almost never fails here.
- A relay trace of the case on the old code (logs the bytes per connection) showed the race every time:
  `release 488.6` → `conn 1: Q select 1 at 491.21` (the next ping, on the same backend as the cancelled ping) →
  `cancel-open 491.26` → `cancel-closed 492.17`. So the CancelRequest reaches Postgres *after* the next ping's query was
  sent on the backend it targets. The cancel misses only because `select 1` finishes first.
- Made to show, under load, on the old code: I took a scratch copy of the exact case, looped 150 times, with
  `expect(fails).toEqual([])`, as `packages/db/test/zz-stress-scratch.test.ts` (deleted afterwards). I ran it with 8 busy
  `node -e "for(;;);"` loops:
  `node autobuild/steps/tfx1-proof.mjs proof ping-old-stress --runs 20 --load --exclude ping.test.ts -- pnpm test packages/db/test/zz-stress-scratch.test.ts`
  gave `ping-old-stress: FAILED: ... run 9 of 20: exit code 1`. The message was
  `"119 next rejected: canceling statement due to user request"`: the next `pingDb` after the timed-out one was
  cancelled by the stale cancel, out of about 1,319 repetitions. An earlier lone scratch run showed the same failure,
  1 in 150: `"40 next rejected: canceling statement due to user request"`.
- Deterministic form: the new test case (below) holds the cancel request in the relay. On the old `pingDb`
  (`git show HEAD:packages/db/src/platform-api.ts > packages/db/src/platform-api.ts`) it fails every time with
  `AssertionError: expected 1 not to be 1` (the next ping went to the cancelled ping's connection while the cancel was
  still in flight). It passes on the new code.

## Cause

`pingDb` cancelled the timed-out query and at once gave its connection back to the pool. The cancel travels on its own
connection; in the test that connection is opened only after the timer fires. So it can reach Postgres after the held
answer was released and after the next query was sent on the same backend. A cancel that lands while that next query
runs stops it ("canceling statement due to user request"). This is the "cancel may arrive after the answer it was meant
to stop" lead. The "next ping queues behind it" lead was not seen: the next ping was always answered quickly.

## Change

- `packages/db/src/platform-api.ts`, `pingDb` only:
  - The ping reserves its connection (`sql.reserve()`).
  - On success or a plain error, it releases the connection at once.
  - On a timeout, it sends the cancel. The connection goes back to the pool only when the cancel promise has settled
    (postgres.js settles it when the server closes the cancel connection, which Postgres does after it has signalled
    the backend) and the cancelled query has settled. Until then no pool user can send a query to that backend.
  - If the limit passes while the ping still waits for a connection, the lease is withdrawn, or released unused if it
    arrives late.
  - Signature, 5 s default and error text are unchanged. No sleep, delay or retry.
- `packages/db/test/ping.test.ts`:
  - The relay now keeps sockets half-open, like a real client↔server pair. Before, the relay closed a cancel connection
    as soon as the client ended it, so "the server closed it" meant nothing.
  - The relay counts the queries on each connection, and can hold cancel requests back and release them.
  - New case "keeps a timed-out ping off its connection until the server has served the cancel" (the test for the code
    change). The existing cases and their bounds (`did not answer within 300 ms`, `toBeLessThan(2000)`,
    `toBeLessThan(1000)`) are unchanged.
- `docs/DECISIONS.md`: one `- TFX1S02:` line.

Product bug: **yes**. `platformApi` shares the same pool. A ping that timed out could leave a late cancel that stops an
unrelated platform query sent next on that backend. The test was not at fault.

For TFX1S08, in one sentence: the ping flake was a stale cancel: `pingDb` cancelled a timed-out `select 1` and handed its
connection straight back to the pool, so the cancel request could reach Postgres after the next query had been sent on
the same backend and stop it. `pingDb` now reserves its connection and returns it only after the server has served the
cancel and the cancelled query has settled.

## Done when

- `pnpm verify` gave `verify: ok`, exit=0. The first run failed once in an unrelated test,
  `packages/formula/test/corpus-browser.test.ts` ("limits.json: ... gave value false, not error limit_time"). That is a
  time-limit case in the formula package. It passed when run alone (`Tests 2 passed`), and the full second
  `pnpm verify` passed.
- Failure shown on the old code: see Reproduction (command, runs, failures, message).
- `node autobuild/steps/tfx1-proof.mjs proof ping --load --exclude ping.test.ts -- pnpm test packages/db/test/ping.test.ts`
  printed: `ping: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/db/test/ping.test.ts (66 s)`
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S02 && ... loosen TFX1S02 && ... kept TFX1S02` exited 0:
  `owned: every changed file of TFX1S02 is within its paths (4 files)`;
  `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S02)`;
  `kept: every case, title and expect call of packages/db/test/ping.test.ts is still there`.

Rule 14: no generic code was needed. Nothing was searched for or copied, and no dependency was added; the fix uses
postgres.js's own `reserve()`.

Deviations:
- The proof tool did not show the failure on the old file as it stands: 120 runs over three attempts all passed.
  The reproduction is the same case looped in a scratch file under the proof tool's `--load` plus CPU loops, and the
  deterministic new case. Both are described above.
- I did not take `main`'s TK4S04 fake-timer rewrite of the slow case, because it removes bounds this step must keep.

Skipped: none.
