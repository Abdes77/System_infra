# TSI1S10a · The page Automations

## Outcome

Staff open *Automations* in the admin app and see at a glance every automation, the version in use, the one before, whether it is frozen or on the code's version, and what happened last; whoever may, switches for all, for one automation or for one tenant.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md section F
- apps/admin/src/views/page-parts.tsx (the parts every staff page is built from: `StaffPage`, `PageState`, `TableBox`, `FormDrawer`, `ConfirmDialog`, `Field`, `ChoiceRow`, `useMay`, `issueText`); if the file is not there, see "Interfaces"
- apps/admin/src/routes/credits/page.tsx and queries.ts (a page with its queries), apps/admin/src/router.tsx, apps/admin/src/views/shell.tsx, apps/admin/src/api.ts lines 1 to 80
- apps/admin/test/staff-page.tsx and page-parts.test.tsx (how a page is tested); apps/admin/test/shell-navigation.test.tsx
- autobuild/designs/vanyre/BRIEF.md section 3 "Notes on the values"; mockups `ShellDesktop.dc.html` (the list in its card) and `DesignAdmin.dc.html` (the staff console). Texts in them are samples. The other boards are compared in S10c.

## Owns

- apps/admin/src/routes/automations/: `page.tsx`, `queries.ts`, `switches.tsx`, `events.tsx`
- one route in apps/admin/src/router.tsx (`/automations`), one entry in apps/admin/src/views/shell.tsx (after Service credits, only with `automations.read`)
- packages/i18n/locales/en.json `admin.automations`, then `pnpm i18n:test-language`
- apps/admin/test/automations-page.test.tsx

## Do not change

- page-parts.tsx, other pages, packages/ui/** (what a part cannot do is said in the report, not changed: TUI08 and TUI01 own them), autobuild/UI_DEFERRED.md (nothing is put off)

## Interfaces

- If `apps/admin/src/views/page-parts.tsx` is missing: take the six files of commit `442d25f13` as they are (`git show 442d25f13:<path> > <path>` for `apps/admin/src/views/page-parts.tsx`, `apps/admin/test/page-parts.test.tsx`, `apps/admin/test/staff-page.tsx`, `e2e/plan-pages.ts`) and add its object `admin.pageParts` to both locale files unchanged. The branches TUI08 and TUI19 carry the same commit; the same text merges without a conflict.
- The page: head with title and one sentence; when something is switched for all, a line above the list says so in words. Then:
  - **The list** (`TableBox`): name (a link to `/automations/<key>/<number>`; the page behind it comes with S10b), version in use with its origin, the one before, how it stands (a badge: "In use", "Frozen", "On the code's version", "Not registered yet"), since when, last event (`lastEvent`). Names and purposes come from `admin.automations.names.<key with dots as underscores>`, else the key.
  - **Switches**: "All automations" as a card with two rows (`ChoiceRow` with `Switch`): *Nothing new is tried* (freeze) and *Use the version of the code* (base). Per automation a menu "Switches" opens a `FormDrawer` with the same two. For one tenant the drawer has a tenant field (search by name through `tenants.list` when the staff member holds `tenants.read`, else the tenant's id) and the automation (one or all); once a tenant is chosen, `tenantSwitches` gives what holds for it and the `rev` that is sent back. *Use the version of the code* asks first (`ConfirmDialog`), and says what happens: from the next run on.
  - **Last events** (`events.tsx`, all automations, 20 with "Show more"): time, automation, version, what happened in words, who (`staffName`, or "by itself").
- Without `automations.manage` the switches are shown as text, not as controls. `CONFLICT` `stale`: the page reads again and says that somebody else changed it; what was typed stays.
- `queries.ts` holds every key and call; after a change `['automations']` is read again.
- The query keys and texts are used by S10b too. Times in the reader's language and time zone, as `when` in credits/queries.ts.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests apps/admin/test/automations-page.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/test/staff-catalog.test.ts` passes
- the test shows, with the real catalog and a stand-in for the API: loading, no automations, the call refused, the call failed with "Try again", no permission (nothing is asked), read only; the three switches with their calls (`scope`, `key`, `tenantId`, `rev`), the question before `base`, `stale`; a tenant without any stored switch and one with a stored `rev`; an automation that is not registered and one that only the table has; all of it by keyboard
- no text of the page stands in the code, no colour outside the tokens, no `left` or `right` (`node tools/verify.mjs --only check`)
- `pnpm --filter @erp/admin build` succeeds
- `node tools/verify.mjs --only typecheck` and `--only lint` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Read the page as somebody who has to stop a bad automation at night: is the switch found, is its effect clear before and after? Then the states, the phone (nothing wider than 390 px, 44 px high controls), the focus after a drawer closes, and every sentence of the catalog.

## Out of scope

- One version (S10b), the browser test (S10c), figures of trials (TSI3), the improver (TSI4), the shell's frame (TUI01).
