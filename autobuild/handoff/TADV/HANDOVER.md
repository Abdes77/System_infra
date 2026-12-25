# Hand-over of track TADV (workflow trigger, public report, meters)

25 December 2026. Branch `claude/final-build-tadv`. Chain E, `session_01LiNex1WW3GBuQHbd2bkcEt`.
Reports go to the chain session `session_01LiNex3EWvEKm6pVDSwp3dq` (board order 888; it replaced `session_01LiNex1M42LrVkP4TRdz6q8`).

**State.** TADS's contract types are in `main` since 25 December, 13:52 UTC (pull request 244); no step left needs only those.
7 of 17 steps closed: the free half (TADVS01A, 02A, 03, 05A, 09A, 09B, 00). The run is paused
(`autobuild/state.json`): the other ten steps need TADS in `main`. Full `pnpm verify` on `cea62416c`: exit 0 in 1,639 s,
59,581 passed, 0 failed, 48 skipped. `main` has not been merged since the start (`7cdb2546`).

**To go on.** `autobuild/PLAN_REVIEW.md`, "The wait after TADVS00": when `node autobuild/steps/tadv-checks.mjs needs` can pass,
merge `origin/main` with the checklist there (12 files conflict against `8bd90d915`), then `ab.mjs resume`, `ab.mjs next`.
In a new container first: `git fetch --unshallow origin`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`,
`pnpm db:setup`; another session runs `node autobuild/ab.mjs takeover`. The hourly
check-in is switched off while the track waits; switch it on again when it goes on. The review of TADVS07 runs on Fable (same file).

**What is built.** A published workflow can start from an event of the list `WORKFLOW_EVENTS`, once per event and workflow.
Feature key `advertising.workflows`, off. No sender of these events is in `main` yet, so nothing starts.

**Readings.**
- KAD20: 0 missing, 0 double, 0 in another tenant; 100 kills that count; both planted faults found. One measurement ended without
  a reading after 98 kills (TADV-F4); the second passed.
- KAD21, first half: 0 of 31,500 runs missing or double; event to run at most 2.01 s (target 5 minutes, met); `records.list`
  p95 1.485 times (target 1.05): **MISSED**. The same rate of events without this track's jobs gives 1.30 times, this track's jobs
  about 1.09 on top. The record is void since TADVS00 changed product code; TADVS09C measures again.
- K1 0 leaks, K2 100 %, K4 passed with 4190 and 4191.

**Deploy (free half).** Tenant migrations 4190 and 4191; no variable. `advertising.workflows` is granted to nobody before
TADVS05B is in `main`, nor while a build older than TADVS03 serves or can be rolled back to.

**Accounts that do not pay** (order 684). `workflows.event-trigger`: `drops`. `advertising.meters` (not built): `records`.

**Settled by the chain session.** The switch migration of TADVS02B is `platform/4193` (4192 is TADR's).

**The report (TADVS06), agreed with the chain session.** Unknown never reads as 0: `feeMinor` is nullable, every row has `known`, the
answer has `customersKnown`, as in TADS's `advertisingResultsAnswerSchema`. `adsReport` alone may still give 0 for an unknown fee:
the rows come from the source of `advertising.results`.

**Open.** TADV-F1, F3, F4 in `autobuild/FINDINGS.md`. `docs/WORKFLOWS.md`, "Feature keys", says a run fails when its key is
switched off; for webhook and schedule runs the code does not do that (recorded for the keeper; this track changes nothing there).
