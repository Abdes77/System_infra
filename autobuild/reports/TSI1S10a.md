STATUS: DONE

The page `/automations` of the admin app is built: `apps/admin/src/routes/automations/` (`page.tsx`, `switches.tsx`,
`events.tsx`, `queries.ts`, `names.ts`), its route, its sidebar entry after Service credits (only with
`automations.read`), `admin.automations` in the catalog, and `apps/admin/test/automations-page.test.tsx` (18 tests).

## Done when

1. `node autobuild/steps/tsi1-checks.mjs tests apps/admin/test/automations-page.test.tsx apps/admin/test/shell-navigation.test.tsx apps/admin/test/staff-catalog.test.ts`
   -> `65 tests passed in 3 files`, `tsi1 tests ok`. `pnpm exec vitest run apps/admin` -> 11 files, 138 tests passed.
2. The test draws the page with the real catalog and a stand-in API that keeps each switch with its `rev`: loading; no
   automations; refused; failed with "Try again"; no permission (neither `list` nor `events` called); read only (words,
   no switch, no menu, also for one tenant); the three switches with `scope`, `key`, `tenantId`, `rev`; the question
   before `base` (and Escape sends nothing); `stale` (card and drawer, typed values stay, new `rev` sent); a tenant with
   nothing stored (`rev` 0) and with a stored `rev`; a not registered automation and one only the table has; keyboard
   paths for retry, card switches, menu, drawer, tenant search, tenant id, "Show more", with focus back to the opener.
3. `node tools/verify.mjs --only check` -> exit 0, `check ok: ... design-colors, literal-text, logical-css ...`.
4. `pnpm --filter @erp/admin build` -> exit 0 (`built in 1.13s`; the chunk size warning is not new in kind).
5. `node tools/verify.mjs --only typecheck` -> exit 0; `--only lint` -> exit 0.
   `node autobuild/steps/tsi1-checks.mjs full TSI1S10a` -> 1963 test files, 78948 tests passed, 52 skipped, then:

Verify: exit 0 in 2066 s

Not run: the page was not looked at in a real browser; its browser and accessibility tests and the comparison with the
mockups are S10c (outcome of this step is proven by the component test only, also the 390 px and 44 px rules).

Existing code: built from `views/page-parts.tsx`, `@erp/ui` (Table, Switch, Badge, DropdownMenu, Input, Button),
`tenantsQuery` and `when` of the credit screens. Nothing generic to search for outside; no dependency added.

## Deviations

- `names.ts` is a fifth file beside the four of "Owns" (names and purposes, also for S10b).
  `admin.automations.names.<key>` is an object `{ name, purpose }`.
- One case added to `apps/admin/src/views/shell.test.tsx` (`automations.read` gives only `/automations`).
- The question is asked only when "Use the version of the code" is turned on, not when it is turned off.
- The menu "Switches" has two entries, "For this automation" and "For one tenant"; the card "All automations" also has
  "For one tenant". The menu stands in the name cell, so it is visible on a phone without scrolling the table sideways.
- Without `automations.manage` the switches of one tenant are read in a card on the page, not in a drawer: `FormDrawer`
  in its read-only state disables all its fields, so the tenant could not be chosen in it.
- "Save" with nothing changed closes the drawer, says so and sends nothing (no empty event).
- The link `/automations/<key>/<number>` leads to the not-found page until S10b adds the route; an automation without a
  version in use has no link.
- No line in `docs/DECISIONS.md`: TSI1-common gives the documents to S14.

## What the parts cannot do (for TUI08 / TUI01)

- `FormDrawer` `readOnly` disables every child; there is no way to keep a lookup field usable.
- `DropdownMenu` content is outside the page's 44 px rule, so menu items set `max-md:min-h-11` themselves; a drawer
  opened from a menu must wait for the menu's `onCloseAutoFocus` to get the focus back.

## For the documents

- Staff page `/automations` (TSI1S10a): list, switches for all / one automation / one tenant, last events.
- "Use the version of the code" asks before it is turned on only; read-only staff see one tenant's switches in a card.

## Skipped

None.
