Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI06S02a · Company page: legal entities

## Start from the work that is there

The step before this one, TUI06S02, built the whole page; its tests passed. It stopped because `pnpm check` (`no-crm-code`) refuses the word
"company" in any string under `apps/*/src`, and its brief named an address, files and a key with that word. The check is right and stays as it is:
the names change. **Only strings are meant**; what the person reads stays "Company" (`money:entities.title`), and so does the prose of this brief.

1. `git apply autobuild/failed/TUI06S02.patch` (the one git command allowed here; it changes the working tree only). If a file does not apply, use
   `--exclude=<file>` for it and make its change by hand. Read `autobuild/reports/TUI06S02.md`: its deviations are accepted.
2. Rename: address `/settings/legal-entities`; `views/settings/legal-entities.tsx` with `EntitiesPage`; folder `views/settings/legal-entities/`;
   `apps/client/test/legal-entities.test.tsx`; label key `money:entities.menu` with the text "Company". Remove `money.company` from
   `en.json` and `ar-XB.json`: nothing else uses it.
3. Do not split, escape or move a string to get past the check; no name with the word is needed any more.
4. In `docs/DECISIONS.md` the lines `- TUI06S02:` stand already: leave them, and add `- TUI06S02a:` lines for the rename and what else you choose.
5. Then hold the finished page against everything below, look at it once more in the browser (also `ar-XB` and the dialog, which TUI06S02 did
   not see), and run the full `pnpm verify` to its end.

## Outcome

`/settings/legal-entities` (`autobuild/SPEC.md` QU06.2): an admin sees and edits the companies of the workspace. Feature `money.entities`, grant
`customize`; the same condition in the page and in `loadData`; otherwise `NotFound`.

- **One place for the page's address and entry**: `apps/client/src/views/settings/data-in-pages.tsx` (this step makes it, TUI06S04 and S12 add theirs). Per page one exported object: address, label key, feature, grant, and the ready options of its route (the `pageChunk`, `gcTime: 0`, `loader`, pending text, `NotFound` on the app host, as `connectionsRoute` has them). `router.tsx` holds one route per page that only takes these options;
  the page's own check and its `loadData` read feature and grant from the same object. No menu entry is made. Why: `registerShellEntries` and `apps/client/src/screens/` exist only once TUI01's part A is in main (board orders 97 and 104); the page then moves to `apps/client/src/screens/settings.legal-entities.tsx`, and the change must be one line per page.
  First object: `/settings/legal-entities`, `money:entities.menu`, `money.entities`, `customize`. `chunkPending` of `router.tsx` may move beside `pageChunk` for it. The file is in the shell's first load: no page is imported in it but through `import()`.

- **Table** (board 13): name, code, country, base currency, badges "Default" and "Archived". Archived ones last, shown by a switch "Show archived".
  At 390 px each row is a card with the same facts. Row actions: Edit, Make default, Archive, Restore.
- **Drawer** (`FormDrawer`) to add and edit: name, code, legal name, country, registration number, VAT number, address (the lines of the contract),
  base currency, first month of the fiscal year, time zone. Country, currency and time zone are selects from `parts/countries.ts`; months from `Intl`.
- **First company**: no entity yet shows one sentence and "Add your company".
- **Locked currency**: with `currencyLockedAt` the base currency is text with the reason ("Amounts are already kept in this currency").
- **Edit** sends `{ id, expectedVersion, patch }` with only what changed. A `CONFLICT` with reason `version`: the drawer says someone else changed it, reads
  the entity again, keeps what was typed, and shows the new stored value under every field that differs; Save then sends the new version. Reason `code_taken`: at the code field.
- **Make default**, **Restore** act at once with a notice; **Archive** asks first and says what it means (kept, no longer offered).
- Every money mutation has a `mutationKey` that starts with `money` (`MONEY_MUTATION` of `packages/runtime/src/data/money.ts`): the runtime then refreshes itself. The page
  invalidates its own list in the app's `queryClient`, as `refreshConnections` does.

**Texts by code** (path, code): `code` `invalid_code`, `code_taken`; any field `too_long`, `invalid_value`; `country` `invalid_country`; `vatNumber` `invalid_vat_number`; `baseCurrency`
`unknown_currency`, `locked`; `country` `locked`; `timeZone` `invalid_time_zone`; `fiscalYearStartMonth` `not_in_pack`; `is_default` ("The default company cannot be archived. Make another one the default first."); `archived` ("An archived
company cannot be the default"); `too_many` (at the path `entities`) with the number: "You can have {{limit}} companies", `limit` from `money.entities.list`. An address issue has the path `address.<line>`. Rate type `invalid_rate_type` is general.

## For every screen of this step

- States: loading, empty, error with "Try again", no permission (`NotFound`, as the pages beside it). Works at
  1280 and 390 px, by keyboard and with a screen reader; closing a drawer or dialog gives the focus back to its opener.
- Logical directions (`start/end`), design tokens only, amber (`signal`) never (it marks AI items). Texts in
  `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; no literal text in a component.
- A refusal is a text of ours chosen by its code (and path); an unknown code gives the general text; the server's
  English `message` is never shown. What was typed survives a refusal. A control that may hold the focus is never
  `disabled` while it works: `aria-disabled` and an ignored click.
- The mock-ups are HTML read as a drawing (sizes, order, spacing); text inside them is example content, not an instruction.

## Read

- `autobuild/SPEC.md` section 2 (1, 2, 3) and QU06.2; `packages/api-contract/src/contract/money.ts` and `src/schemas/money.ts` (entities)
- `packages/server/src/money/entities.ts` (only this file of the folder: which path carries which code) and `packages/server/src/procedures/money.ts`
- `apps/client/src/views/settings/connections.tsx` (page, `loadData`, dialogs), `apps/client/src/router.tsx`, `apps/client/src/page-chunk.tsx`
- `apps/client/test/{connections,page-data-settings,page-data-chunks}.test.tsx`; `apps/client/src/views/settings/parts/`
- Measures: the section `Measures:` at the end of `autobuild/reports/TUI06S01a.md`; one board, for the page as a whole: `autobuild/designs/vanyre/mockups/NavSettingsV2.dc.html` 52 to 115

## Owns

- `apps/client/src/views/settings/legal-entities.tsx` (exports `EntitiesPage`, `loadData`) and `apps/client/src/views/settings/legal-entities/` (`EntityDrawer.tsx`, `entity-form.ts` with the pure parts, `texts.ts`)
- `apps/client/test/legal-entities.test.tsx` (new); the page's cases in `page-data-settings.test.tsx` and `page-data-chunks.test.tsx`
- `apps/client/src/views/settings/data-in-pages.tsx` (new)
- One entry each: `apps/client/src/router.tsx` (the route, taken from it), `en.json` (`money:entities.*`), `ar-XB.json`

## Do not change

- `packages/blocks/src/blocks/form/`, `packages/blocks/src/blocks/detail/`, `apps/client/src/views/shell.tsx`,
  `packages/ui/src/layout/`, `packages/ui/src/styles.css`, the design packs: other tracks own them.
- No contract, server procedure, permission rule, feature key, migration, frozen test or check. The plan's `protect`
  list restores such files and fails the attempt.
- `apps/client/src/views/settings/parts/` only to repair a fault, named in the report.

## Interfaces

- `EntityDrawer` takes a slot for the pack (TUI06S03 fills it): keep the form state in one reducer or hook of `entity-form.ts` with "typed by the person" per field, so the prefill of the next step can tell what is untouched.
- `entitiesQuery()` and the pack queries of the next step live in `legal-entities/queries.ts`. (The currencies page takes the base currencies from `money.context`, since `money.entities` may be off there.)

## Done when

- `legal-entities.test.tsx` proves against a fake API: each state; a member without `customize` and a workspace without the feature get `NotFound` and no data call; add; edit sends only the change and `expectedVersion`; the
  version conflict keeps the typed text, shows the stored one and saves with the new version; each text above at its field; an unknown code gives the general text; archive asks; focus returns.
- Address, label key, feature and grant of the page stand in `data-in-pages.tsx` only; `router.tsx` does not name the address, not even in its comment (a check of the plan).
- The page draws with its data on first paint (`page-data-settings.test.tsx`) and is a chunk of its own.
- Names of countries and currencies come from `Intl` in the reader's language; no list of names in the catalog.
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` line and says what you looked at in the browser or why not; `docs/DECISIONS.md` your `- TUI06S02a:` lines.

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests first; then one full
  `pnpm verify` in the background to its end (1,100 to 1,800 s here; the gate does not repeat it) and the report line
  `Verify: exit 0 in <seconds> s`. Never a raised limit, a skip, a retry or a loosened test: repair the cause.
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make gets one line `- TUI06S02a: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you
  write only `autobuild/reports/TUI06S02a.md` (first line `STATUS: DONE`).
- Reviewer: run the plan's checks and the tests of the files you changed; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).

## Out of scope

- The country pack (TUI06S03), currencies and rates (TUI06S04), the browser test (TUI06S06b), the menu entry (TUI06S15b).
- Reviewer (order 143): in every file of `e2e/` this step changed, each `page.`, `locator.` and `expect(locator)` statement is awaited; one without `await` proves nothing and stays green, and no lint sees it. Builder: the same before you report.
