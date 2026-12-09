STATUS: DONE

All short commands passed on 2026-12-09 (run after `pg_ctlcluster 16 main start`). Nothing was repaired. The long proofs were not started (the gate runs them).

## Readings
- `pnpm verify`: exit 0, 19:49 UTC. `Test Files 474 passed | 10 skipped (484)`, `Tests 19001 passed | 19 skipped (19020)`, duration 295.91 s, `verify: ok`.
- `node autobuild/steps/tfx1-proof.mjs flaky && ... loosen --track && ... kept --track`: exit 0. `flaky: no TFX1 step has a check that passed only on its rerun` (reported, not refused: TFX1S01a's `pnpm verify` passed on its rerun); `loosen: no added line waits a fixed time, waits longer, retries or skips (--track)`; `kept: every case, title and expect call of [11 files] is still there`.
- `node tools/checks/report.mjs`: `report: ok`. `--extras`: `report: ok`.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 52 frozen files match the manifest and are reviewed`.
- `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, `e2e-gate ok: 0 recorded exceptions are reviewed`.
- Migrations: `git diff --name-status cfda87ba -- packages/db/migrations` (plan commit to working tree) is empty; none added.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (565 cases, 0 failed; tenant tables covered 21 of 21; tenant procedures covered 50 of 50; tenant jobs covered 1 of 1)`.
- `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (6627 of 6627 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890))`.

## Per test
- `e2e/blocks-board.spec.ts:68` (TFX1S01/01a): cause a test fault (a gallery item without status makes a fourth "No value" column; `toHaveCount(3)` passed only if a poll landed before `records/list` answered). Repair in the test. Product bug: no.
- `e2e/builder-page.spec.ts:30` (TFX1S01a and TFX1S01c): cause a product bug in the builder draft store. TFX1S01a: `reload()` in `packages/builder/src/store.ts` adopted a stale loaded draft; now adopted only when `rev` is not lower (unit test `stale-load.test.tsx`). TFX1S01c: `baseRef` was updated only at the next render, so an edit between a save's answer and the render undid the save; `adopt` now sets `baseRef` with `stateRef` (unit test `edit-after-save.test.tsx`). Product bug: yes, both.
- `e2e/crm.spec.ts:81` (now line 97) (TFX1S01b): `Reproduced crm81: yes`. Cause: an arrow key sent before dnd-kit's keyboard sensor adds its listener (added in a later task). Repair in the product (`packages/blocks` board `keyboard.ts`), unit test `keyboard-listen.test.ts`; spec file unchanged. Product bug: yes. Proof 20 of 20 under load.
- `e2e/blocks-board.spec.ts:88` (now line 121) (TFX1S01b): `Reproduced 88: yes` (via the same lost arrow key, shown with a timer-hold aid 3 of 3 on old code). Same product repair; 20 of 20 under load. TFX1S01's 61 runs of the old code never showed the original 5 s message: that exact form is not reproduced, not verified. Product bug: yes (same one).
- `packages/db/test/ping.test.ts` (TFX1S02): a ping that timed out could leave a late cancel that stops an unrelated query on the shared pool. Repair in `pingDb` (product). Product bug: yes. Review added a test for the connection-wait branch.
- `packages/permissions/test/org/units.test.ts` (TFX1S03): store statements slow with many rows (closure index scans). Repair in the store. Product bug: yes (performance).
- `packages/server/test/background/cron.test.ts` (TFX1S04): the route cases walked every active tenant of the shared `erp_test`; now scoped to their own tenants by a `vi.mock` of `@erp/db`, and the outbox case uses an injected clock. Product bug: no.
- `packages/db/test/isolation-probe.test.ts`, `packages/server/test/connectors/leak.test.ts`, `tools/accept/test/accept.test.ts` (TFX1S05): cross-file interference on the shared cluster; the probe runs are serialized by an advisory lock (review fixed `afterAll` dropping the holder's schema). Product bug: no.
- `docs/BUILD_REPORT.md` / `report.mjs` (TFX1S06): the Suites table lacked a row for kpi:jobs; row added, checker unchanged. Product bug: no.

## Not verified
- GitHub's checks of the pull request (not run here).
- None of the repairs ran against GitHub CI.
- 20 runs cannot rule out a flake rarer than about 1 in 20.
- `:88`: its original 5 s failure message was never reproduced; verified only through the lost-arrow-key cause.
- The long proofs (`accept-…` under load, `units-full`, whole-file browser proof, `accept-crm81`, full `pnpm test:e2e`): run by the gate after this report.

## For the chain session
- TK4 finding: `git fetch origin main` done. TK4 is merged into `main` (`e91e047d` Merge pull request #26 from final-build-tk4). `main` changed `e2e/blocks-actions.spec.ts` after this track's plan commit: `1e638c8f TK4S05: The browser test of the actions block waits for the save (QK4.6)` (also `3ab8e7bb` merge). So QK4.6 is done; the test is TK4's, already repaired on `main`, not a follow-up for this track. TFX1S01b saw `:61` fail once in a full-order run on this branch's older copy ("Expected length: 1, Received length: 0"); that should vanish when `main` is merged.
- TFX1S01a: `e2e/blocks-actions.spec.ts:61` failed once under 4x CPU throttling; `e2e/blocks-board.spec.ts:149` timed out under 6x throttling; `e2e/builder-many-roles.spec.ts:58` failed in CI on `main` 41a52e0. None looked at.
- TFX1S01c: `apps/admin/src/routes/templates/source.ts` can label a late template load with the current `rev` (the late-load label TFX1S01a's review noted; not a regression). No other browser test was run in that step.
- TFX1S04: other flaky tests seen under load: `packages/server-admin/test/overrides/no-record-data.test.ts` ("every staff procedure but the export answers without the sentinel", timeout 5008 ms); `packages/server/test/search/search.test.ts` (`beforeAll` timeout 10000 ms). TFX1S04 also did not take `main`'s TK4S04 fake-timer rewrite of the slow ping case; the only overlap on merging `main` is the header comment of `cron.test.ts`. TFX1S02 likewise did not take TK4S04's rewrite of the slow case (it removes bounds this track keeps): expect a merge conflict in `ping.test.ts` to settle by hand.
- TFX1S05: `tfx1-proof.mjs` `--exclude` does not take effect because vitest `projects` ignore the CLI exclude, so the load also runs the file under proof (frozen, not changed). Other flaky under load: `packages/server/test/security/F-14-logo-only.test.ts` (5000 ms timeout), `packages/server/test/support/support-signin.test.ts` ("is audited with the user and the staff member"), a jobs.overview case ("has the shape of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure"), and `ping.test.ts`.
- TFX1S06: run `node tools/checks/report.mjs` in every docs step.
- TFX1S01 report stays as the blocked first attempt (its :88 non-reproduction is superseded by TFX1S01b).
- `autobuild/state.json` was already modified in the tree when this step began (orchestrator's).

Deviations: none.
Skipped: none (no live check).
