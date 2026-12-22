# TS7A is paused (22 December 2026, 16:45 UTC)

The owner asked for every session to pause until the work of the three accounts is coordinated
(passed on by the session "Work coordination brief"). The run is paused with
`node autobuild/ab.mjs pause`; the check-in task is disabled. Nothing starts until the owner
says so.

## Where the track is

- 10 of 13 steps are built, reviewed, gated and pushed: TS7AS01 to TS7AS10. The last step commit
  is `9370a7da` (TS7AS10: review). No step is in progress; the milestone after TS7AS10 is closed,
  the only moment at which `ab.mjs replan` accepts a plan change (it refuses while a step is in
  progress).
- Left: a new step TS7AS04b (below), TS7AS11 harden, TS7AS12 acceptance, TS7AS13 documents, then
  the closing.
- No half-built product code exists.

## What is in the patch

`autobuild/failed/TS7AS04b-paused.wip.patch` (applies on `9370a7da`, `git apply`): the planned but
not yet accepted step TS7AS04b, its entry in `autobuild/plan.json` and its brief
`autobuild/steps/TS7AS04b.md`. It is a plan, not built work. Why it is needed: a migration that
inserts seed rows into a published table runs on the standby and on the primary; the copied rows
collide and replication stops (27 migration files insert rows; `TS7AS04.review.md`). Without it a
standby must not be used in production.

## Merge of main: not done

A merge of `origin/main` at `6befe96f` was started and aborted; no conflict had been settled, so
no work was lost. 16 files conflict: `.env.example`, `apps/client/src/api.ts`,
`apps/client/src/views/root.tsx`, `autobuild/FABLE_OWED.md`, `autobuild/kpi.json`,
`docs/DECISIONS.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`, `packages/api-contract/src/errors.ts`,
`packages/api-contract/test/contract.test.ts`, `packages/db/src/testing.ts`,
`packages/db/test/write-path/exports.test.ts`, `packages/i18n/locales/ar-XB.json` and `en.json`,
`packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`.

What was read (not tried): in `errors.ts`, `testing.ts` and the documents both sides only add, so
both stay. In `rpc.ts` main now sets the retry header for `TENANT_BUSY` (`retryAfterOfBusy`) where
this track sets it for `SERVICE_UNAVAILABLE` (`withRetryAfter`): both answers need theirs, and one
helper should do it (reuse rule). `packages/db/src/migrate.ts` and `tenant-db.ts` merge without a
text conflict, but main changed both: check them for meaning.

## Exact next steps when the owner says resume

1. `pg_ctlcluster 16 main start`; `node autobuild/ab.mjs resume`; do not run `next` yet. Enable the
   check-in task `trig_01Q2jrqxDaiCnYGoHEqMeK5n`.
2. Merge `origin/main` once, with an agent on Opus at high; then `pnpm install`, `pnpm db:setup`,
   `pnpm db:migrate`, the standby tests (fast and slow), `pnpm rehearse:standby --gate`,
   `pnpm verify`.
3. Change the plan (an agent on Opus at high), then `node autobuild/ab.mjs replan`:
   - apply the patch; take TS7AS04b out of `depends_on` of TS7AS10 (done) and put it into
     `depends_on` of TS7AS11;
   - gates of build steps as `autobuild/COORDINATION.md` section 7 on main says; the full
     `pnpm verify` stays in acceptance and closing;
   - TS7AS11 also takes the list below; TS7AS12 is checked against main's suite list and caps;
     TS7AS13 takes the runbook lines below.
4. Closing: join the lane as `autobuild/COORDINATION.md` section 3 says, with a `Deploy:` line. The
   track adds migrations 3100 and 3101 and no variable a hosted app needs to start.

## Findings for the steps that are left

For TS7AS11:
- `setup.mjs` has its own private copy of the fence; make it call `fenceDatabase` of `switch.mjs`
  (MUST, `TS7AS06.review.md`).
- A planned switch stays stuck at `open` when the old primary becomes unreachable after `detach`.
- In a disaster, a fence that reached the primary and failed is recorded as `unreachable`.
- The switch back must also reset the function region of the Vercel project, which the `vercel`
  driver changes (`TS7AS07.md`); whether TS7AS09 does it was not checked.
- When the planned fence ended a sign-in connection, the log showed an internal error; whether the
  caller got 500 or the designed 503 was not checked (`TS7AS10.review.md`).
- The no-leak case of the rehearsal calls `parseRehearseArgs`; the migrate cases expect the
  "not set up yet" line; review `skipNotSetUp` (`TS7AS10.md`).

For TS7AS13 (runbook): `standby:migrate` runs before the first `standby:init`; `pnpm seed
--urls-from-env`; pause the deployment of main while switched over, because `vercel.json` still
says `fra1`; keep the credential of `erp_backup` away from hosting projects, because that role can
read the replicator password stored on the standby.

Outside the track: `packages/server/test/connectors/call.test.ts` failed once with a deadlock
(`40P01`) on 18 December and passed when run again.

## Measured, not to be measured again for these steps

- Rehearsal of 22 December, `pnpm rehearse:standby --gate`, exit 0 in 62 s: KSB1 p95 0 s (it
  subtracts the 2 s beat, so a lag under about 2 s does not show); KSB2 0.8 s, 0 of 112 writes
  lost; KSB3 pause 0.2 s, 0 of 63 writes lost.
- Standby tests: 243 fast, 260 with the slow files (23 s).
- `pnpm verify` on this branch took 796 to 1,027 s (limit 1,000 s; every gate passed). The
  track's own tests add a few seconds.
- After the merge of main these readings are taken once more at acceptance.
- Vercel was never called; the live check is `docs/HUMAN_TODO.md` item 9.TS7A-1.

## Overlap with other tracks

- TS7C and TS7B build on this track. `packages/api-contract/src/errors.ts`, `rpc.ts`, `tenant-db.ts`
  and `migrate.ts` were also changed by tracks that are already in main.
