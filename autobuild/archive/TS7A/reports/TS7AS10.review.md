# TS7AS10 review

Three problems found and fixed in `tools/rehearse/standby.mjs`. No frozen contract file was changed.

## Found and fixed

1. **Medium: KSB2 and KSB3 could pass over nothing.** Both verdicts only required that some write was
   acknowledged.
   - KSB2: with a stale `dataUpTo`, older than the whole load, every lost write counts as "newer" and
     is excused. The text also gave all acknowledged writes as the denominator of "older than
     dataUpTo".
   - KSB3: writes acknowledged only after the switch, by A itself, were enough. The check "the write
     load on B ran through the switch back" had the same gap.
   - Change: new helper `ackedAround`. KSB2 needs at least one acknowledged write older than
     `dataUpTo` and counts losses out of those. KSB3 needs at least one write acknowledged before the
     pause. The load check needs writes both before and after the pause.
   - Tests: the new `ackedAround` cases, and the changed KSB2 and KSB3 cases. Three existing tests got
     the new input fields, and two expected miss messages changed with the stricter rule; nothing was
     loosened.
2. **Medium: the shell's standby settings reached the run.** Only `*DATABASE_URL*` was dropped. With
   `STANDBY_HEARTBEAT_URL` set, the watcher would have called the real uptime heartbeat and reported a
   false "healthy", which breaks "local only". `STANDBY_LAG_LIMIT_SECONDS` and
   `STANDBY_SEQUENCE_MARGIN` could also change the run.
   - Change: `rehearsalBase` also drops `STANDBY_*`, `SWITCH_*` and `VERCEL_*`.
   - Test: a new case in `standby.test.ts`. The rehearsal also passed with a dead heartbeat address, an
     invalid lag limit and a stray `SWITCH_` value in the shell.
3. **Low:** two lines added to `docs/DECISIONS.md` for the changes above.

## Reviewed, no change needed

- **Acknowledged writes:** an id counts only after a 2xx `records.create` answer with an id, at the time
  of the answer. A write answered before a beat was committed before it, so the split at `dataUpTo` is
  sound.
- **Migration order (TS7AS04):** standbys, primaries, then the sync. `skipNotSetUp` skips only a standby
  with role `none` and no subscription of the pair; the slow test covers both sides.
- **Watcher (TS7AS05):** the heartbeat goes out only when every pair streams within the limit.
- **Hosting stages (TS7AS07):** the `local` driver re-points `CLIENT_*` and `ADMIN_*`, and
  `jobs:rebuild` gets B's client URLs.
- **`pnpm seed --urls-from-env`:** refuses non-local hosts and never prints a value.
- **Reuse and licences:** no duplicate implementation and no copied file.

## Notes for later steps

- KSB1 reads 0 s because design 2.6 subtracts the 2 s beat interval, so a lag under about 2 s is not
  visible in it.
- `startPair` already migrates both clusters, so the rehearsal's `standby:migrate` proves the order of
  the stages, not a pending migration arriving on B first.
- For TS7AS11: during the planned fence one line `[auth] error INTERNAL_SERVER_ERROR ... terminating
  connection due to administrator command` was logged. I did not check whether the caller got 500 or
  the 503 of design 2.10.
- The three `docs/KPI_LOG.md` rows are the builder's, written before fix 1. Their KSB2 denominator (120)
  is all acknowledged writes. I ran without `--log`, so no row was added.

## Commands run after the last code change

- `pnpm verify`: `verify: ok in 796.2 s`, exit 0 (943 files passed, 17 skipped). Two earlier runs did not
  finish: one was lost to a machine restart, one I stopped to make fix 1.
- `pnpm rehearse:standby --gate`: exit 0 in 61.7 s.
  - KSB1: p95 0 s over 14 samples.
  - KSB2: 0.8 s; 0 of 112 writes older than `dataUpTo` lost, 0 newer lost.
  - KSB3: pause 0.2 s; 0 of 63 lost, 40 of them acknowledged before the pause.
- `pnpm test tools/rehearse/test/standby.test.ts tools/standby/test`: 11 files, 243 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test`: 17 files, 260 tests passed, 23 s.
- `autobuild/kpi.json` holds KSB1 to KSB3 with `pass: true`; `kpi-log.mjs` finds a row for each.
- No process or folder left under `.tmp/standby`; no line removed under `docs`.
