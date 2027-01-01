# TIMPU: hand-over

Track TIMPU: documents in the intake. Since 31 December 2026 chain E's, on branch `claude/final-build-timpu-e` (chain session `session_01LiNex3EWvEKm6pVDSwp3dq`).
Written 1 January 2027. No pull request. `intake.documents` stays off.

## Closed (4 of 16)

TIMPUS01a, TIMPUS01b, TIMPUS02, TIMPUS03a. Main `2efc83bb8f` is merged (`b4ca37bd05`).

## Next

1. At the boundary after TIMPUS03a, run paused: correct `TIMPU-common.md` (marked text), `TIMPUS11.md` (contract of TIMPS), and the cadence of order 1263 in the plan and
   `timpu-gate.mjs`; an independent look at the gate script; then `resume`, `replan`, TIMPUS03b.
2. After TIMPUS08, and again after TIMPUS11: a Fable review (high, by an agent that did not see the work) of isolation and permissions in the track's changes.
3. TIMPUS10 needs TIMPUR in main (pull request 331, not before 5 January), TIMPUS11 needs TIMPS (chain E): `ab.mjs pause` there and tell the chain session.

## Owed

- To the last report: a hosted server without a worker gives a job 12 s and reads no document (`reader_no_time`). A worker has to run before `intake.documents` is switched on.
- A new container: fetch the branch whole (`git fetch --unshallow`), `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `node autobuild/ab.mjs takeover`, `next`.
- This folder goes when the track is closed.
