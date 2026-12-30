STATUS: DONE

# TUI19S05a · Upgrades in waves: the list and the form

Built: the route `/upgrades/waves?state=&new=1&template=&version=` (`apps/admin/src/routes/waves/{page,waves-view,form}.tsx`, `queries.ts`), the tabs `apps/admin/src/views/care/upgrade-tabs.tsx` over "Upgrades" and the new page, the route in `views/care/routes.tsx`, the catalog object `admin.waves` (and `ar-XB.json` through `pnpm i18n:test-language`), `apps/admin/test/waves.test.tsx` (29 tests).

## Done when

**The full verify, run once, last** (`node autobuild/steps/tui19-checks.mjs start TUI19S05a`, after dropping `erp_test`, `pnpm db:setup`, `pnpm db:migrate` under the lock; 1649 s; log `.tmp/TUI19S05a-verify.log`; 1833 test files, 72841 tests passed, 50 skipped):

Verify: exit 0

**The checks of the step**
- `pnpm test --project browser apps/admin/test/waves.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`: 4 files, 57 tests passed.
- `node autobuild/steps/tui19-checks.mjs lazy waves`: `1 marks outside the first load; first load of the console: 33 files, 457.37 kB gzip`.
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/waves`: `1 views get everything by props`.
- The `fc.assert` search of the gate note lists nothing that floats.

**Component tests** (all in `waves.test.tsx`)
- List: states in words, filter in the address, "Load more", "you" / a name / "a colleague", loading, empty, failed with "Try again".
- Form: defaults; each limit at its field (and the limits themselves taken); sizes added and removed (1 to 10); plans; regions with 0 and 3 customers; customers chosen by search and left out; `rollout_open` with a link; `unknown_template_version`; the note.
- `?new=1&template=&version=` fills the form and makes no `rollouts.create`; after creating, `/upgrades/waves/<id>` opens (that page is S05b's).
- Without `upgrades.run` no call of `rollouts`; without `templates.read` the template by its id and no form; without `tenants.read` a form for everybody only, with no `tenants.*` call; each says why.
- Creating on the real client of `src/api.ts` with `fetch` faked: `POST rollouts/create` with its input, and the new page opens.
- Guards of the S02a review, each seen red with the guard taken out: two clicks on Save in one turn, and a second click after the upgrade was created while the drawer is still drawn (point 3: two tests red without the `sending` guard); the focus on the title after a form that the address opened (point 1: red without the focus line). The page is a `StaffPage`, so its `h1` already has `data-slot="page-title"`. It uses no `ConfirmDialog` of its own (point 4).

**The existing tests of "Upgrades" pass unchanged:** `flock /tmp/erp-e2e.lock pnpm test:e2e e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts e2e/a11y/admin.spec.ts e2e/a11y/role-apps.spec.ts`: 18 passed (1.6 m), before the full verify; no code changed after it.

**Existing code:** nothing generic to search for; `FormDrawer`, `Field`, `ChoiceRow`, `PageState`, `useStaffName`, `templatesQuery`, `plansQuery` are used as they are.

Skipped: none. The browser test and the 390 px scan of the new page are S10a's; 44 px is proven here by the `TOUCH` classes only.

## Closing block

Deviations:
- The column "Customers" says for whom (everybody, plans, regions, how many chosen or left out), not a number: `rollouts.list` sends no count (line in `docs/DECISIONS.md`).
- `rollout_open` does not name the open upgrade, so it is looked for in `rollouts.list` by state (at most five pages of 100 per state; line in `docs/DECISIONS.md`).
- A `?version=` that is not published chooses no version and says so (line in `docs/DECISIONS.md`).
- `routes/upgrades/page.tsx` has the tabs line twice, once for each of its two returns (the page and its refusal).
- The first load of the console grew from 456.31 to 457.37 kB gzip (+1.06 kB; both measured, the first from a build of HEAD): the tabs are part of "Upgrades", which is a static page (their chunk 0.58 kB), and the bundler now splits `routes/operations/toast` into a first-load chunk of its own. 456.31 kB is the figure `docs/DECISIONS.md` names for TUI19; no check of this step holds it.

Plan changes needed:
- none

Browser seconds:
- none

For the chain session:
- `page-parts.tsx` and `e2e/plan-pages.ts` are unchanged.
- `useReturnFocus` of `page-parts.tsx` gives the focus back to `body` when nothing had it at the opening (a drawer opened by its address). This page focuses its title before it opens the drawer; S07 and S08, if they open a drawer or dialog from an address, need the same.
- The first load of the console is now 457.37 kB gzip (see Deviations); decide whether that stands.
- For S05b: `/upgrades/waves/<id>` has no route yet; the list, the form and the link of `rollout_open` already point there. `UpgradeTabs({ current })` takes `'single' | 'waves'`; S07 adds its key there.
