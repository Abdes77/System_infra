STATUS: DONE

The page `/settings/legal-entities` is built from the work of TUI06S02 (patch applied, names changed), and the full verify passes.

Verify: exit 0 in 2083 s

(`pnpm verify`: typecheck, lint, check and test ok; 1,795 test files passed, 27 skipped; 72,528 tests passed, 50 skipped. Run on the final tree; nothing was changed after it. The local `erp_test` database was not rebuilt before it: the run had ended when the request to rebuild arrived.)

Two earlier full runs failed and are repaired or explained:

- First: `pnpm lint`, import order in `legal-entities.tsx` after the rename; fixed with `biome check --write`.
- Second: one test, `packages/db/test/registry/sealed-path.test.ts` case 5b, expected no new daily database partition and got one (`outbox_v2_d20270207`). The run crossed midnight UTC. No file of this step is involved; the file alone passed (10 of 10), and so did the next full run. The test can fail this way in any run that crosses midnight UTC.

## Done when

- `legal-entities.test.tsx` against a fake API (each state; both refusals with no data call; add; edit with only the change and `expectedVersion`; version conflict; each text at its field; unknown code; archive asks; focus returns): holds. `pnpm test apps/client/test/legal-entities.test.tsx apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/i18n`: 4 files, 66 tests passed; all of them also in the final verify.
- Address, label key, feature and grant only in `data-in-pages.tsx`, `router.tsx` does not name the address: the plan's `test -f ... && grep ...` command passes.
- Data on first paint (`page-data-settings.test.tsx`) and its own chunk (`page-data-chunks.test.tsx`): pass.
- Names of countries and currencies from `Intl`, no list in the catalog: holds (test "names countries, currencies and months in the reader's language").
- Plan's checks and one full `pnpm verify` exit 0: the `money:company` check and the six words in the test file pass; typecheck, lint and check are in the verify run above. `docs/DECISIONS.md` has three `- TUI06S02a:` lines.

## Browser

A temporary Playwright spec on the tenant `gallery` (removed afterwards): the list at 1280 px, adding two companies, the archive dialog and Escape giving the focus back to "Archive", `ar-XB` (table, drawer, dialog), 390 px (cards, archive dialog, edit drawer, "leave without saving" dialog, no sideways overflow). One fault found and repaired: in right-to-left the dialogs stood half off the screen. After the repair their boxes were centred at 1280 and 390 px. Dark mode was not looked at; the archived switch is covered by the component tests only. The browser journey and the accessibility scan are later steps (TUI06S06b, S15a). No file of `e2e/` is changed.

Deviations:

- From TUI06S02, as accepted: the slot is `data-slot="entities-page"`; "Add your company" is the button in the page head; "Fill in this field." (`required`) is a text the brief does not list; after a version conflict, untyped fields take the newer stored values; after a row action the focus goes to the notice; "Archive" also stands on the default entity; `chunkPending` moved to `page-chunk.tsx`; the fake APIs of the two `page-data-*` tests answer three-level calls.
- Repair in `parts/FormDrawer.tsx` (the brief allows a fault to be repaired there): its leave dialog, and the page's archive dialog, add `rtl:translate-x-1/2`.
- The fault is in the shared `DialogContent` of `packages/ui/src/components/ui/dialog.tsx` (`start-[50%]` with `translate-x-[-50%]`), so other dialogs of the app are likely off centre in right-to-left too. It is not changed here; it wants a repair in `@erp/ui`, after which the two added classes must go (they would still be correct only as long as the shared class does not also add one).
- The table's code cell is a `bdi` instead of `dir="ltr"`, so it lines up with its column in right-to-left.
- `docs/design/part-14.md` and an older line of `docs/BUILD_REPORT.md` still name `/settings/company`; both are left as they are.

Existing code searched (rule 14): as in TUI06S02 (`FormDrawer`, `PageFrame`, `countries.ts`, `problem.ts`, `return-focus.ts`; `CURRENCY_CODES` of `@erp/money`; `Table`, `Badge`, `Switch`, `Dialog` of `@erp/ui`). No package added, no file copied.

Skipped: none.
