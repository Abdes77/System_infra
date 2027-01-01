# TIP8, state of the track (1 January 2027, 04:00 UTC)

**Paused by order 1343**, nothing is wrong. It goes on from Tuesday 5 January (chains A, C, D) or Thursday 7 January 13:00 UTC (chain F). Branch `claude/final-build-tip8-f`; main 07ecfa14fa is in it. No pull request yet, no other branch holds work of the track.

**Done, 11 of 21:** S01, S03, S04, S02, S05, S06b, S08b, S09, S09c, S07, S09b.
**Open: S10, built and pushed, not reviewed.** Commit 67c4826ebb; whole verify exit 0 (4297.6 s), K1, K2 and every check of the gate passed. Only its review is missing.
**Left after it, in this order:** S11, S12, S13, S14, S15, S15b, S18, S17, S19.

**Next step**
1. `node autobuild/ab.mjs takeover` (another session) or `start`, `resume`, then `next`: it prints the review of S10.
2. Start the reviewer with that prompt. When main was merged after the commit above, put the parent of 67c4826ebb in place of the first commit of the range, or the reviewer reads main.
3. Gate, then merge main between S10 and S11, then go on to the end: draft pull request, "ready" to the chain session, never merge.

**Traps**
- A brief or `plan.json` changed after `next` issued the step is put back by the gate. Change it, commit, `takeover --lean`, `watchdog <id>`, `next`.
- After a merge of main run `apps/admin` and `packages/i18n` beside the static checks: texts and screens of main break tests of this track there.
- A hash can be parent of one `merge of:` line in `docs/DECISIONS.md` only. When another track used it, the younger line becomes a change record, as the two lines of this track did on 1 January.
- Conflicts come back in `docs/contracts/configuration.md` 7.14 to 7.16 and 10.7: one line is one paragraph, join them by word.
- `workflowUpgradeIssues` and `roleConditionNotices` stand in `packages/server/src/workflows/upgrade-check.ts`; main changes them under `packages/server-admin/src/config/upgrade-check.ts`. At a merge carry its change over.
- A report needs `For other tracks:` with the colon, word for word.
- A whole verify takes 62 to 75 minutes. Between 23:00 and 24:00 UTC on the last day of a month `packages/server-admin/test/lifecycle/archive.test.ts` is red (TIP8-F09b-1, with the keeper).

**Numbers taken:** platform migration 4800, tenant migration 4801; 4802 is kept for S13 (check its brief against main first). Switch `LAYER_ROLLOUTS` of the admin app (S13, off when missing). Jobs `industry.finish`, `industry.admins`.

**Owed**
- The independent review of rights and isolation is S17 and covers S09, S09b, S09c and S10 too; done on Opus it gets a line in `autobuild/FABLE_OWED.md`. Before it nothing merges.
- S10: TIP8-F10-1 (a module installed between the look and the lock of a directory run or a first sign-on is not seen by that run) and TIP8-F10-2, in its report. S17 judges both.
- S17 also: the staff crash case and the demand of `plans.write` (TIP8-F09b-3). S19: the runbook line of TIP8-F09b-2.
- `portal-users.test.ts` ("hold the portal user id and never an address") can go over 5 s in a whole run (TIP8-F06-4).

**In a new container:** `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/ab.mjs start`. Main is merged between two steps.

**To tell all tracks when it lands**
- A company's pins start with a base; an upgrade never takes a pinned template out (`pin_removed`). A test with a template of its own starts its workspace on it.
- The text of a layer is read through `layersOf` alone; the check `one-layer-door` refuses `template_version(`, `layer_versions(` and a read of `platform.template_versions.doc` elsewhere.
- Module tracks (parts 49 to 57) can build on this branch's S09, S07, S09b and S09c: installs, the guard of a rollback and the end of a crashed install are there.
- Installing does not judge `archived_at` or `offered_to` of a layer: whoever lets a company choose (TIP4) asks both.
