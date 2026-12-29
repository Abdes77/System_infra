# Review of TUI06S02a

Three small problems found and fixed, one gap in the tests closed. Each new behaviour test failed on the code before the change and passes after it.

## Found and changed

1. **Low to medium, correctness: a version conflict could undo another person's change.** A field that was typed in and then put back as it was still counted as typed. After a `version` conflict the form kept its old value, and the next save sent it over the newer one. The stored value was shown under the field, so it was not silent. `formReducer` (`entity-form.ts`) now also gets the values it compared against until then, and such a field takes the newer value. "Typed by the person" per field is unchanged for TUI06S03. Test: "takes the newer value of a field that was typed in and put back as it was". One line in `docs/DECISIONS.md`.
2. **Low, the brief's rule on working controls: "Edit" was `aria-disabled` while a row action ran, but its click still opened the drawer.** All row buttons now ignore the click in one place (`legal-entities.tsx`). Test: "ignores every button of the rows while a change is under way".
3. **Low, focus: with archived companies shown, the pressed "Archive" button became "Restore"**, because React reused the element. When the server answers before the dialog has finished closing, the dialog would then give the focus to "Restore" instead of leaving it on the notice. This order was derived from the code, not seen in a browser. The row buttons now have a key per label. Test: "does not turn the pressed "Archive" into "Restore" while archived ones show" (proves the element is not reused).
4. **Test gap:** nothing proved that the mutations are named `money`. The add and the "Make default" tests now read the key from the mutation cache of the client the page takes from its context; archive and restore share the second mutation.

## Checked, no other problem found

- Paths and codes of `packages/server/src/money/entities.ts` against `texts.ts`: every listed code has its text at its place, others get the general text, and the server's message is never shown.
- `patchOf`: only what changed; the address goes whole, as the server replaces it whole; a locked currency is never sent.
- Access: page and `loadData` read the same object; no data call without the feature or the grant; the app host gets `NotFound`.
- `data-in-pages.tsx` imports the page through `import()` only; `router.tsx` does not name the address.
- The page's mutations run on the runtime's client (the settings pages are drawn inside `AppRuntime`), which `watchMoneyChanges` listens to; the list is refreshed in the app's client.
- Texts in both catalogs, logical directions, no `signal`, no list of country or currency names.
- No frozen contract file, protected path or `e2e/` file changed, and no file was copied, so no `THIRD_PARTY.md` row is due.

## Left as it is

- The shared `DialogContent` of `@erp/ui` is off centre in right-to-left, as the builder reports. The two added classes repair the dialogs of this page only; the shared part needs its own repair, and then these classes must go.

## Commands run after the changes

- `pnpm test apps/client/test/legal-entities.test.tsx apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/i18n`: 4 files, 69 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The plan's address, catalog, word, decision and `Verify:` line checks: hold.
- Not run: the full `pnpm verify` (the brief leaves it out for the reviewer) and a browser. The look of the page rests on the builder's report.
