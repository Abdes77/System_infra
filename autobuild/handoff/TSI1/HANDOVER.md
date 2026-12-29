# Hand-over of track TSI1, 29 December 2026

Part 44, "every automation as numbered versions". **Chain A has the track.** Branch `claude/final-build-tsi1-a-e-a`; push only there, never force.

## Where it stands

- 15 of 17 steps are closed, reviewed and pushed: S02 to S12, S12a, S10a, S10b, S10c. The run is paused.
- Main 3e7bada16 is merged (261d8d035, repairs in 349aa5d2a): `autobuild/reports/TSI1.merge2.md`. The red list of the fleet tick's parts is repaired there.
- Both reviews on Fable are done, no must finding: `autobuild/reports/TSI1S11.fable.review.md` (with the two merges) and `TSI1S12a.fable.review.md`.
  Repairs: `autobuild/reports/TSI1.repairs2.md`. Three things are left, in `autobuild/FINDINGS.md`: TSI1-S11-F2, TSI1-S12a-F2, TSI1-merge2-F1.

## Next, in this order

1. In a new container: `pg_ctlcluster 16 main start`, `pnpm install --frozen-lockfile && pnpm db:setup && pnpm db:migrate`.
2. `node autobuild/ab.mjs resume`, then `next`: S13 (acceptance) is issued anew, with a clean tree. It measures everything again; the old readings hold for old code
   (`autobuild/failed/TSI1S13.readings.patch`, for comparison only).
3. S14 (documents); its brief holds the decisions of 24 and 25 December and the line about `VersionFailure`.
4. The closing: `autobuild/CHAIN.md`, step 6, then 'ready' to the chain session with the real results; it opens the pull request.

## Traps

- A full `pnpm verify` takes about 63 minutes. Clear the test tenants first (`autobuild/steps/TSI1-common.md`), or `tools/db/prune-test-tenants.test.ts` passes its 120 s.
- Never two vitest runs side by side. `vacuumdb --full` on `erp_test` without `-j`, and only while no test runs.
- `replan` is refused while a step is open. S13 may not change `packages/`.
- `automations.results` names `account: 'drops'`, not `waits` (`docs/DECISIONS.md`).
- The repository is public (order 685): no attack steps of a fault in a pushed text.
- For TSI2 and TSI3: S14's brief; who may grant `automations.trials` should be held as tightly as `automations.manage`.
