# Review of TUI04S01d: a schema that changes under a workflow is judged at an upgrade, and a refused rollback says why

Verdict: **S01d may close.** One real gap found and closed here (the point the builder left open). After it I found no way left for a workflow to have more rights after a template upgrade or an `upgrades.rollback` than its publisher had; what stays open is listed in part 7 and is not a right.

Verify: exit 0

`node autobuild/steps/tui04-checks.mjs run TUI04S01d verify`, alone, on the code as it is now: `exit 0 in 2835 s`; `Test Files 2248 passed | 34 skipped (2282)`, `Tests 90778 passed | 63 skipped (90841)`, `verify: ok in 2835.1 s`. No red, nothing set aside. The builder's run had 90,772 passed and 1 failed; the 6 more are that one and my 5 new tests.

Frozen contract file changed by the step and again by this review: `/home/user/System_infra/docs/contracts/configuration.md` (clause 10.7 only). No path of `protect` is changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## 1. Problems found

| # | Problem | How serious | What I changed |
|---|---|---|---|
| 1 | A tenant-held workflow that the write **changes** was judged as TUI04S01c left it, so, run as the triggering user, a computed field (or a number pattern) it went on reading was known by its id only: what the field newly reads was not followed. Run: a tenant who changed one step of a template workflow (his own address) kept receiving `{{ total }}` after a version that made `total` read a hidden field and only added a description to the workflow; the same version without the description was refused. Also: a tenant who only renamed the workflow and made the template's computed field read a hidden field by his own entry got staff's new step that draws the field without an issue, while without the rename it was refused. | Medium to low: a real read beyond what anybody judged, by the same rule this step exists for. It needs a template version of one shape, or the tenant's own entry on a template computed field; nothing shipped reaches it (`templates/crm` has no workflow; the keys are off). | `workflowUpgradeIssues`, the branch of a changed workflow run as the triggering user: after the judging of S01c, what the reads that stay (and the trigger fields whose names stay) show in the schema of `after` (`shownBy`) and no known side reads or shows is `run_as_exceeds`. Known sides are those S01c lets count: the body before in the schema before, staff's version in the template's own schema. A field that is new itself is reported once, without what it shows. No answer of S01c changes. 5 tests, 3 of them red on the builder's code. |
| 2 | My own new test had a typing slip (`string \| undefined`), found by `tools/verify.mjs --only typecheck`. | None, never left the tree. | Typed the list. |

Not changed, judged right: everything else in `upgrade-check.ts`, the console screen, its texts, the runbook paragraph, the builder's tests (they assert whole answers; none is weakened or mocks the check away).

## 2. My view of `upgrade-check.ts`, formed before the builder's report

Read whole, with `publish-check.ts` whole, `upgrade.ts` whole and the store's `rollback`.
- **Unchanged, tenant-held:** judged only when the schemas differ, against the body before in the schema before; the holder is the role as it was, nobody for a run as the triggering user. Right. Run as a role only three things can be new: who saved the record, a name and a formula hidden from the role. Everything else the run reads through the role's store, and an unchanged role is unchanged.
- **Staff's alone:** judged only when the tenant's part changes the template's schema, against the same body in the template's own schema and, when it was on, the body before. A workspace without a schema entry never reaches the judging (`tenantShapesSchema`), whatever staff changed. Right.
- **`shownBy`** follows `deps` and `needs` of the cached plans (own fields, references walked, rollups with measure and condition, number patterns), to any depth. It reads the same plans `effectivePolicy` reads.
- `schemaChanged`, `tenantShapesSchema`: equality of `toSchemaView`. Every read, name and policy in this file is a function of that view and the body, so equal views give equal answers.
- **Changed:** as S01c, no schema followed: problem 1.

## 3. A. Tests, planted faults, callers

Step's tests on the builder's code: `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades apps/admin/test packages/i18n`: 47 files, 623 passed, 2 skipped (the two `ERP_KW` measurements, older). On the final code: 628 passed, 2 skipped.

Faults, each alone on the builder's code; after each the saved copy was put back, `sha256sum` equal and `git diff --stat -- <file>` empty:

| Fault | Red |
|---|---|
| a schema-only change not judged, the tenant's workflow | 15 of 107, apply and rollback through the staff API among them |
| the same, the template's workflow | 5 |
| the comparison with the schema before out: tenant's / template's | 14 / 3 |
| the comparison with the template's own schema out | 10 |
| the console shows the general text for this refusal | 4 of 8 (`apps/admin/test/rollback-refusal.test.tsx`) |

Faults in my own closure (89 tests of `upgrade-check.test.ts`): the closure out 3; the known sides not counted 2; the trigger fields not followed 1; a new read reported with what it shows 1. After each, `git diff --stat` showed only my change again.

Callers followed:
- `workflowUpgradeIssues`: `planTenantUpgrade` (`upgrades.apply`, rollout waves and planning, `tools/seed`; `upgrades.plan` drops the issues, older) and `upgradeRollbackCheck` (`upgrades.rollback`, `rollbackRollout`), all in `upgrade.ts`. No other in `packages`, `apps`, `tools`, `templates`, `e2e`.
- `fieldsOf`, newly exported as `exprFieldsOf`: used inside `publish-check.ts` (`conditionFields`, as before) and in `shownBy`. Another `fieldsOf` in `intake/sources/pipedrive.ts` is its own function.
- `RollbackUpgrade` with the new `canEdit`: one caller, `apps/admin/src/views/tenants/configuration.tsx`. `workflow-refusal.ts`: only `rollback.tsx` and its test.
- **Publishing answers as before:** `git diff HEAD~1 HEAD -- packages/server/src` is two lines, the word `export` before `fieldsOf` and its line in `index.ts`; no file under `packages/server/test` changed; my review changes nothing under `packages/server`. The publish tests are in the 47 files above.

## 4. B. The point the builder left open

Real: problem 1. Closed, with tests that fail before. For a run **as a role** nothing was added, on purpose: such a run reads as its role, `coverIssues` keeps that role within the role before (it must hide what that one hid), a step's formula is evaluated on the record as the role's store gives it (`workflows/plans.ts`), and the store hides a computed field from a role with what it reads. So a computed field that newly reads something hidden gives that run a blank. One test states it. An unchanged role-run workflow is refused for such a field and a changed one is not: a difference in strictness, not in rights.

Corrected with it: clause 10.7 (new sentences "(c)"), its record line (a new one at the end of `docs/DECISIONS.md`; the builder's line is left, as that file only gets lines at its end, and `node tools/checks/frozen.mjs` says `frozen ok: 53 frozen files match the manifest`), the row of `docs/THREAT_MODEL.md`, three more lines in `docs/DECISIONS.md`.

## 5. C. Seen in Chromium

Local stack on `erp_e2e` (`node tools/dev/stack.mjs --target e2e --no-seed`, pid 19399), workspace `acme`, the `workflows.*` keys by an override in that database only. Scripts and pictures in the scratch folder, none in the repository. I looked at the pictures.
- **Trigger drawer, 1280 px and 390 px, English and `ar-XB`:** the drawer is 480 px at the end side (left in `ar-XB`), the whole width on the phone; document `scroll = client` in all four; nothing of the drawer past its edge; 24 px to both sides of every field; the close button and the buttons at the foot are mirrored.
- **Focus:** opened by Enter, the focus is on the kind list inside the drawer; Tab stays inside; after closing it is back on "Change what starts it".
- **Escape with the role list open:** the list closes, the drawer stays, no question; a second Escape closes a clean drawer; in a changed drawer the second Escape asks "Discard your changes?" (358 px wide on the phone, inside the window), in all four.
- **The refused save, once:** drawer open, "Changed" ticked; another session set the draft's rights from Sales to Viewer; Save answered 409 (the page had sent Sales with the old draft number), the note "Somebody changed the draft; this is how it is now." stood in the drawer with the tick kept; the second Save sent Viewer and answered 200. The draft then held Viewer and `created, updated`: their rights stayed. Two requests in all.
- **The notice of the refused rollback, with real data** (not a rendered stand-in): a throwaway tenant with a role-run workflow that names `{{ trigger_user }}`, a CRM version that adds a field with that key, upgraded, then "Roll back the last upgrade" in the console. The API answered 422 `VALIDATION` with one `run_as_exceeds`; the screen said the title, "Tell the owner of the deal", the reason with the code, and the way instead; pins and version unchanged; the focus went back to the button; a second try showed one notice, not two. The notice fits at 390 px in both directions (box 16 to 374); axe on that block: no finding in the four looks.
- **Older, another screen, not changed:** at 390 px the tenant page of the console scrolls sideways (document 506 px, 614 in `ar-XB`) because of its tab list, the same before any rollback.

Afterwards: the overrides taken away (0 rows hold a `workflows.` key), the stack stopped by its pid (no listener left on its ports), `erp_e2e` rebuilt.

## 6. D. The test the builder set aside

`pnpm vitest run packages/records/test/rollup/store-answer.test.ts`, alone, load 0.4 to 0.6: three times 47 of 47, file 16.23 s, 16.17 s, 16.25 s; "table storage > memory-separate" 146 ms, 142 ms, 123 ms (limit 5,000 ms). It was green in the full verify above too. Load, as the builder wrote.

## 7. What is left, none of it a right

- A tenant who only renamed a template workflow is refused when a version changes what it reads through the schema, and upgrades when that version also touches the workflow (the builder's decision, the brief's wording). For the chain session; a line is in `docs/DECISIONS.md`.
- Out of scope and unchanged: `upgrades.plan` drops the workflow issues (a preview); the time between reading the newest version and the lock in `rollbackUpgrade`.
- An upgrade can pass and its rollback be refused (now also where a computed field read less in the new version): the console's notice and the runbook are this step's answer to that.

## 8. Commands

| Command | Result |
|---|---|
| `pg_ctlcluster 16 main start` | running |
| the step's tests (above), before and after | 623 / 628 passed, 2 skipped, exit 0 |
| `pnpm vitest run packages/server-admin/test/upgrades` per fault (5), `apps/admin/test/rollback-refusal.test.tsx` (1), `upgrade-check.test.ts` per closure fault (4) | red as in part 3 |
| the 5 new tests on the builder's code | 3 red, 2 green (the two that state what must not change) |
| `pnpm vitest run packages/server-admin/test/upgrades` with the closure | 112 passed |
| `pnpm contract:record`, `node tools/checks/frozen.mjs` | one line printed and recorded; frozen ok |
| `pnpm exec biome check` and `format --write` on the two files | clean |
| `node tools/e2e/reset.mjs` (twice), the stack, 6 throwaway Playwright scripts | part 5 |
| `store-answer.test.ts` three times | part 6 |
| `node tools/verify.mjs --only typecheck` | exit 1 once (problem 2), then exit 0 |
| `node tools/verify.mjs --only lint` / `--only check` | exit 0 / exit 0 (`check ok`, 76 s) |
| `pnpm kpi:k2 --gate` | `K2: 100% (22533 of 22533 matrix cases pass, 0 fail` |
| the full verify, then `wait` | `exit 0 in 2835 s` |
| `tui04-checks.mjs verified TUI04S01d` before this report existed | only asked for the line `Verify: exit 0`, which stands above |

## 9. Files read

- `autobuild/steps/TUI04S01d.md`, `autobuild/SPEC.md` 6 and 7, the step's entry in `autobuild/plan.json`, `autobuild/steps/tui04-checks.mjs` (`verified`).
- The commit `396d7c7e0` whole. `packages/server-admin/src/config/upgrade-check.ts`, `upgrade.ts`; `packages/server/src/workflows/publish-check.ts` (all three whole), `plans.ts`, `steps/index.ts` (how a run plans and reads); `packages/records/src/formula/classify.ts`, `plans.ts`; `packages/formula/src/types.ts`; `packages/permissions/src/service.ts` (cover of hidden fields); `packages/config/src/server/tenant-store.ts` (rollback, `runPublishCheck`).
- `apps/admin/src/routes/upgrades/rollback.tsx`, `workflow-refusal.ts`, `apps/admin/test/rollback-refusal.test.tsx`; the new texts in both catalogs.
- `packages/builder/src/workflow-editor/TriggerForm.tsx`, `EditorDrawer.tsx` (whole), `WorkflowList.tsx`, `forms/RolePicker.tsx` (parts).
- Both test files of `packages/server-admin/test/upgrades` (helpers and the new cases).
- `docs/contracts/configuration.md` 10.7, `docs/THREAT_MODEL.md` (the row), the end of `docs/DECISIONS.md`, `docs/RUNBOOK.md` (the new paragraph), `docs/HOWTO.md` ("How to change a frozen contract"), `tools/checks/frozen.mjs` (head).
- `autobuild/reports/TUI04S01c.second-look.md`, `TUI04S04.md`, `TUI04S04.review.md`, `TUI04S02b.md` (how the stack was used); after my own view, `autobuild/reports/TUI04S01d.md`. It matches what I found.
- For the browser: `playwright.config.ts`, `tools/dev/stack.mjs`, `tools/e2e/reset.mjs`, `e2e/helpers.ts`, `e2e/admin/helpers.ts`, `e2e/admin/upgrades.spec.ts`, `e2e/rtl.spec.ts`, `e2e/a11y/scan.ts`.

## 10. Added afterwards by the track session

The figures above are of the code before two further looks (`TUI04S01d.second-look.md`, `TUI04S01d.third-look.md`). The second changed one line of `upgrade-check.ts` (conditions of a role judged on the rights as the store applies them), the third only added tests. The full verify was run again on the final code: `exit 0 in 3016 s`, 90,783 passed, 63 skipped, nothing set aside.
