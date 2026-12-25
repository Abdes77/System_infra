# Hand-over of track TSI1, 25 December 2026 (chain E, branch claude/final-build-tsi1-a-e)

Chain A began the track; chain E continues it on a copy (chain session `session_01LiNex1M42LrVkP4TRdz6q8`). Read `autobuild/PLAN_NOTES.md` ("Actions you must take") before anything else. In a new session:
`node autobuild/ab.mjs takeover`, `resume` when paused, `start`; `lean on` when the agent types autobuild-builder and autobuild-reviewer exist. `autobuild/state.json` says where the run stands.

## Where it stands

- Done, reviewed, pushed: S02 to S12 (S08 and S10 reviewed on Fable; S10's review also read the tenant isolation of S07). 11 of 17.
- **KSI5-pick is missed** by the code of S12 (finding TSI1-S12-F1); the gate that closed S12 was green by luck. S12a repairs the cause.
- Next: S12a (a content is checked once), S10a, S10b, S10c (the pages), then `main` is merged once (PLAN_NOTES, action 4), S13 (acceptance), S14 (documents).
- Fable: S11's review ran on Opus (the meter stood at 72 %) and is owed (`autobuild/FABLE_OWED.md`); S12a's review is Fable's under 70 %, else Opus and owed. The chain session wants them done before the track ships.

## Traps

- **A full `pnpm verify` takes 38 to 44 minutes** and is red at `tools/db/prune-test-tenants.test.ts` (120 s) once some thousand test tenants are left in `erp_test`. Clear them first (`autobuild/steps/TSI1-common.md` says how); the case then takes 6 s.
- Never two vitest runs side by side. `vacuumdb --full` on `erp_test` without `-j` (with it, it deadlocks) and only while no test runs.
- `replan` is refused while a step is open: `pause` before the gate of the review, run the gate, change the briefs, `replan`, `resume`.
- The script's commits carry the session line of the first session; that is its plan file, not a second session at work.

## For the merge of main and the closing

- PLAN_NOTES, action 4, holds the list of the board's orders. Besides: the keeper's repairs 6 (`packages/server/src/ai/allowance.ts`, `refuseAiCall` and `writeAiUsage`) change the knowledge extraction that S08 changed too, and `model-callers.test.ts` lists the callers; no pushes while a pull request is open and not at the head (675); main's new time-sorted cursors (`utcText`, `afterSql`) are imported, not copied.
- `lockActiveTenant` in packages/server-admin/src/automations/store.ts becomes main's `lockTenant`.
- Wanted value of the new job `automations.results` once `defineJob({ account })` is in main (order 684): `waits`. It only counts what was done and asks no model; nothing is lost while it waits. The removal of old units runs inside `lifecycle.sweep`, which has a value of its own.

## For TSI2 and TSI3

- S14's brief holds them: the chain session's decision on design 5.4 and three facts of part 43 about modes. From S10's review: who may grant the feature `automations.trials` should be held as tightly as `automations.manage`.
