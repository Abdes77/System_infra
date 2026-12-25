STATUS: DONE

# TUI06S15a: accessibility of the new pages, the other states, pictures against the boards

## Done when

**The four pages scanned twice.** `e2e/a11y/data-in.spec.ts` (new) scans `/settings/legal-entities`, `/settings/currencies`, `/settings/imports` and the builder's "Data sources", each with a row made through the API and removed again (the company stays). Round 1 is `en` at 1280 px; then language and width are set once; round 2 is `ar-XB` at 390 px. 8 scans, 8 page visits, 0 serious or critical findings.

**The twelve states of point 2** were all there already; no journey changed.

| State | Scanned at |
| --- | --- |
| company drawer | `e2e/money-settings.spec.ts:58` |
| pack dialog | `e2e/money-settings.spec.ts:68` |
| rate drawer | `e2e/money-settings.spec.ts:89` |
| page with field, converted value and figure | `e2e/money-settings.spec.ts:128` |
| import dialog with a check | `e2e/extras/csv.spec.ts:198` |
| import dialog at its end | `e2e/extras/csv.spec.ts:219` |
| "Try it" with a reason | `e2e/data-from-outside.spec.ts:114` |
| "Try it" with rows and a mistake | `e2e/data-from-outside.spec.ts:130` |
| page with `datasource.table` | `e2e/data-from-outside.spec.ts:171` |
| schedule drawer with its preview | `e2e/data-from-outside.spec.ts:200` |
| opened row | `e2e/data-from-outside.spec.ts:213` |
| connections after a return address | `e2e/data-from-outside.spec.ts:239` |

The scratch picture script also scanned these twelve states in `ar-XB` at 390 px (and in the other three passes): no serious or critical finding in its last run.

Browser seconds: 8.4

That is Playwright's own time for the new file inside `pnpm test:a11y` (8.2 and 8.6 s on repeats against a warm stack). As the first file against a freshly started stack it took 13.0 to 13.5 s, because the dev server then compiles the app during the first page visit. Nothing was added to a journey. The margin under 9 s is small.

**The file passes alone on a fresh `erp_e2e`:** `pnpm test:e2e e2e/a11y/data-in.spec.ts` gave 1 passed.

**Standing files of `e2e/a11y`:** `pnpm test:a11y` gave `30 passed (6.0m)`.

**Plan's checks:**
- `pnpm test:e2e e2e/a11y/data-in.spec.ts e2e/money-settings.spec.ts e2e/data-from-outside.spec.ts e2e/extras/csv.spec.ts`: `7 passed (2.2m)`.
- `grep -c waitForTimeout e2e/a11y/data-in.spec.ts`: 0.
- The unit tests of the plan's list, and typecheck, lint and check, are all part of the full verify below. Before it, `vitest run apps/client/test packages/builder/test/datasource-editor packages/blocks/test/list packages/i18n` gave 802 passed. The one assertion changed after that (`oauth-accounts.test.tsx`) is covered by the verify run.

Verify: exit 0 in 1943 s

This is the third full run, each after rebuilding the local `erp_test`. `1818 passed | 27 skipped` files, `73222 passed` tests. The first two each failed in one file that this step does not touch, and each file passed when run alone:
- Run 1: `packages/records/test/totals-tenant-parallel.test.ts`, 2 tests, "expected 0 to be greater than or equal to 1" (no parallel worker was launched while the whole suite ran). Alone: 6 passed.
- Run 2: `packages/db/test/migrate/invalid-index.test.ts`, 1 test, "Test timed out in 5000ms". Alone: 15 passed.

No limit, retry or test was changed for either. Both can fail again at the gate.

First load: 328.94 kB (`pnpm kpi:k6`, target met; `autobuild/kpi.json` and `docs/KPI_LOG.md` put back). No `@erp/ui` part that no page used before.

## Pictures

Pictures: 36 files `autobuild/reports/TUI06S15a-<name>.jpg`, the largest 76 kB. 32 are each screen at 1280 and 390 px in `en`; 4 are `ar-XB`. They were made with a script in the scratch folder, not kept. Sizes were also measured in the page: table heads are 40 px, drawer and page buttons and inputs 36 px, except where the table says otherwise.

| Picture (`-1280`, `-390`) | Board | Differences left and why |
| --- | --- | --- |
| `entities` (also `-390-ar`) | ShellDesktop, NavBottomMobile (cards) | Row buttons 32 px: the small size of the `Components` board. |
| `company-drawer` | BlockForm (drawer), Components | Label and button weight 500, board 600: `@erp/ui`, left as S01a's measures say. |
| `pack-dialog` (also `-390-ar`) | Components (Dialog) | Close button 24 px and centred title on a phone: `@erp/ui`'s dialog. |
| `currencies` (also `-1280-ar`) | ShellDesktop, NavSettingsV2 (sections) | Row buttons 32 px, as above. |
| `rate-drawer` | BlockForm, Components | none beyond weight 500. |
| `money-page` | BlockForm, BlockDetail, BlockOverview | Amount input 34 px, currency select 35 px and its text cut short, sort heads not 40 px: the form and list blocks, not this track's (form is frozen). |
| `import-check`, `import-end` | Components (Dialog) | Buttons stack on a phone: `@erp/ui`'s dialog footer. |
| `imports` | ShellDesktop, NavBottomMobile | none. |
| `opened-row` (also `-390-ar`) | BlockDetail, ShellDesktop | Row buttons 32 px. |
| `schedule-drawer` | BlockForm (drawer) | A long preview cell scrolls sideways in its named region. |
| `sources` | DesignClient, Components | Builder's buttons 32 px: the builder's small size, as its other sections. |
| `try-reason`, `try-rows` | BlockForm, ShellDesktop (table) | Table head repaired (see Repairs). |
| `datasource-page` | ShellDesktop (table) | none. |
| `connections-return` | ShellDesktop (table) | Table heads not capitals, and the table scrolls sideways on a phone: the Connections table is older than the track and was not restyled. |

The phone board's 44 px controls are its navigation pills and sheet rows, not the form buttons of these pages.

## Repairs

Repairs:
1. `imports/Runs.tsx`: the errors of a run are a named region that takes the keyboard focus (test in `imports.test.tsx`).
2. `oauth-accounts.tsx`: a refused renewal of the code flow with access still running says "Connected since <day>.", the reason, "Access until" and "Connect again". `refresh.ts` marks `refreshFailedAt` only when the vendor's answer is a refusal (its `oauth_<error>`, `oauth_bad_answer`, `oauth_vendor_error`, or `oauth_no_refresh_token`), and never retries the code flow. Gate errors, 429 and 5xx are not marked. Tests in `oauth-accounts.test.tsx`, for that case and for the ones that stay (token without end, flow without sign-in). The older test "a failed renewal with access ahead" asserted the untrue wording for a refused grant; it was replaced by these two.
3. `ImportDialog.tsx`: the table of rows with problems is a named, focusable scroll region; new text `records:list.csv.errorsLabel` (test in `import-dialog.test.tsx`).
4. `DataSourceEditor.tsx`: the scrolling list of pages that use a source takes the focus and has a name (test in `editor.test.tsx`).
5. `TryPanel.tsx`: the table head is drawn like the board's and the published block's (test in `try.test.tsx`).
6. Dialog titles with a long name (pack dialog, archive a company, delete or take over an import, delete a data source) had lines touching each other and ran up to the cross: `leading-snug`, `break-words` and room for the cross (tests in `legal-entities.test.tsx`, `legal-entities-pack.test.tsx`, `imports.test.tsx`, `editor.test.tsx`).
7. `connections.tsx`: in `ar-XB` at 1280 px the table widened the whole window (1351 px). `contain: inline-size` on the page; checked in Chromium, and the class is asserted in `oauth-accounts.test.tsx` (the layout itself cannot be tested there).

## Open

Open:
- The frozen shell (`packages/ui/src/layout`) lets a wide page widen the window; only the Connections page was held back. For the layout's owner.
- `DialogTitle` of `@erp/ui` keeps `leading-none`; dialogs outside the track's screens have the same crowding with long titles.
- Money page: the currency select of the form block cuts its text and is 35 px high (frozen block).
- The Connections table (older than the track) keeps its plain heads.
- The connected-account states have no browser picture or scan: the seed has no connector with OAuth and `connectors.oauth` is off. The component tests hold them.
- For TUI06S15b: menu entries and the seams between the screens were not looked at.

## Reuse

Searched in the repository only (no generic code to add): `e2e/journey.ts` and `e2e/a11y/scan.ts` for the scan, the scroll region of `PreviewRows.tsx` for the two new regions, the head classes of `datasource.table` for "Try it".

## Deviations

- "Eight page loads" and "the four pages are opened once each": one document is loaded and the pages are then reached as a link reaches them (8 page visits), because the chosen language does not survive a reload.
- Repairs 3 to 7 go beyond the two repairs the brief names; repair 7 is in a page the track extended but did not build.
- `docs/DECISIONS.md` has six `- TUI06S15a:` lines.

## Skipped

none
