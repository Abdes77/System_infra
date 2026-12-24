# TUI19S05a · review

Five problems found and fixed. The step changed no frozen contract file, and nothing was copied from elsewhere.

Verify: exit 0

(1539 s, 1806 test files and 72844 tests passed, 27 and 50 skipped; log `.tmp/TUI19S05a-review-verify.log`. `erp_test` was dropped and set up anew directly before it. The build's own line is `exit 0`, so there was no red case to read.)

This was my second full run. The first, on the same code, ended with exit 1 after 1576 s: all 72844 tests passed, but the file `packages/db/test/isolation-probe.test.ts` failed as a whole with `role "isoprobe_erp_test_owner" cannot be dropped because some objects depend on it`. That is no time limit and not of this step: `autobuild/FINDINGS.md` (21 December, T06C) records the same failure as a race with another test file's temporary database copy. Afterwards nothing depended on the role any more, and the file passed 3 of 3 alone. The race is still there.

## Found and fixed

1. **Serious: an upgrade for nobody could be planned** (`apps/admin/src/routes/waves/queries.ts`). The planning takes active customers only (`packages/server-admin/src/fleet/rollouts/plan.ts`, line 478), but the form counted closed customers of a region too and offered closed ones as a choice, without a word. A region or a choice of closed ones alone passed the form and would end as "Nobody needs it". Both calls now send `status: 'active'`. This differs from the brief's literal `tenants.list({ region, limit: 1 })`, for the purpose the brief gives (one with none is refused); line in `docs/DECISIONS.md`.
2. **Serious: Save still created the upgrade after Cancel** (`page.tsx`). The drawer stays drawn while it fades out, and its Save worked: 1 call without the fix, 0 with it. The build's guard held only a second click after a first Save (point 3 of the S02a review, "also while the drawer fades out").
3. **Medium: an answer that came late took the person away from another page** (`page.tsx`). Whoever left with the browser's Back or the menu while the upgrade was being created was sent to the new upgrade, and the entry of the page they were on was replaced in the history. They now stay where they are.
4. **Medium: the focus left the field by keyboard** (`form.tsx`). "Remove" of a region or of the last size, and "Add a size" at the tenth, take their own button away; the focus fell to the drawer itself. It now goes to the region field, to the size in that place, or to the new size.
5. **Small: the link to the open upgrade ignored Ctrl, Cmd and Shift** (`page.tsx`). It opened in the same tab and closed the form. It now uses `inAppHref`, as the list does.

Tests in `apps/admin/test/waves.test.tsx`: three new, three extended (now 32). All six were red before the fixes.

## What was run

- The check of the step (`waves`, `shell`, `page-data`, `packages/i18n`): 4 files, 60 tests passed. `lazy waves` and `views apps/admin/src/routes/waves` pass.
- `pnpm test:e2e e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts`: 5 passed, with these files unchanged.
- The `fc.assert` search lists nothing.
- Guards taken out one at a time, the tests run, the guard put back (13 trials). Red in 12: two clicks on Save, focus on the title, `templates.read` before `templates.list`, an unpublished version of the address, a region with 0 customers, a region typed and not added, the form emptied at opening, the cursor of "Load more", the open upgrade by template, staying on another page, the tab "In waves" by permission, active customers only. Green in 1: `mayTemplates` in `wanted`; it is there twice, because without `templates.read` the form is not drawn at all.

## Read, no change needed

- Callers: `validateWavesSearch` (the route and `page.tsx`), `UpgradeTabs` (both returns of `routes/upgrades/page.tsx`, and `page.tsx`), `useStaffName`, `templatesQuery`, `templateVersionsQuery`, `plansQuery`, `issueKeys`, `issueText`.
- Files: all files of the step's diff; `views/page-parts.tsx`, `views/touch.ts`, `views/shell.tsx`, `views/care/confirm.tsx`, `routes/alerts/{page.tsx,queries.ts}`, `routes/templates/queries.ts`, `src/api.ts`; `apps/admin/test/{care-support,staff-page,care-confirm.test}.tsx`; `rollouts` and `tenants` in the staff contract; `packages/server-admin/src/fleet/rollouts/plan.ts` and `procedures/{tenants,rollouts}.ts`, in the parts this page calls.
- Limits and refusal codes of the form agree with `checkInput` of the server. The real client's test asserts method, path and input. No permission is worked out on the page beyond hiding what would be refused; the server refuses by itself.

## Left as it is

- Save pressed while the template or its versions are still loading marks the field as required, and the mark stays after the list came, until the next Save or change. Nothing wrong is sent.
- 44 px and the 390 px width are proven by class names only; the browser scan is S10a's.

## For the chain session

- S10a: a region counts active customers only; an expected number in the browser test must leave closed ones out.
- S05b: `/upgrades/waves/<id>` has no route yet, as the build says.
- The first load of 457.37 kB against the 456.31 kB of `docs/DECISIONS.md` is still to be decided; the review did not change it on purpose and no check of this step holds it.
- `packages/db/test/isolation-probe.test.ts` was red once more by the known race; it cost one full verify.
