STATUS: DONE

The documents of points 1 to 5 are written; no line of a shared document was removed. The lines for the files a builder
may not write are below.

## Done when

- **Facts of the new section read in the code.** `docs/ARCHITECTURE.md`, "Setting up the company and bringing data in
  (track TUI06)". Read or grepped: `data-in-pages.tsx`, `router.tsx`, `views/settings/parts/`, `MoneyControl.tsx`,
  `MoneyValue.tsx`, `ConvertGate.tsx`, `hooks.ts` (`hasMoneyRates`), `screen-refs.ts`, `import-model.ts`
  (`IMPORT_DIRECT_MAX_ROWS`), `use-import-jobs.ts`, `import-jobs.ts`, `cache.ts` (`followOwner`, `ownCache`),
  `sections.ts`, `TryPanel.tsx`, `operation-inputs` (package export and its two client users), `imports/reasons.ts` and
  its test, `oauth-accounts.tsx`, `api.ts` (`QUOTA_SHOWN_BY_CALLER`), `packages/blocks/package.json`,
  `tools/bundle/test/`, `tableHead.ts`, `manual-rates.ts`. The cases that empty a running import are the test groups of
  `import-jobs.test.tsx`. Numbers: `autobuild/kpi.json`, `docs/acceptance/suites.json`, the reports, and for the 329 s
  and 107 s `autobuild/logs/TUI06S16a.build.2.log`.
- **`docs/DECISIONS.md`**: `TUI06 D1` to `D7` and `TUI06S17a` at its end. **`docs/HUMAN_TODO.md`**: entry 11.TUI06-1.
  **`docs/BUILD_REPORT.md`**: "Final build, track TUI06". **`docs/BLOCKS.md`**: one paragraph on `hasMoneyRates`; a
  search for "not built" or "later" found no sentence calling a built thing missing. **`docs/HOWTO.md`**: "Add a
  settings page with a form drawer".
- **The report's lines**: 14 `UI_DEFERRED:`, 13 `FINDINGS:`, 1 `OPEN_QUESTIONS:`, 1 `FABLE_OWED:`, and the
  `For the track session:` lines.
- **Checks**, after the last change: `pnpm check` exit 0 (`check ok: layout, pins, ...`);
  `node tools/checks/report.mjs --extras` exit 0 (`report: ok`); `node tools/checks/owner-docs.mjs` exit 0
  (`owner-docs ok`); `node tools/checks/findings.mjs --schema` exit 0 (`findings ok`). `git diff --numstat`: six
  documents, 0 lines removed. No full `pnpm verify`, as the brief says.

## Lines for the track session

Find each row of `autobuild/UI_DEFERRED.md` by the quoted start of its text.

UI_DEFERRED: "| T06C | T06CS08 | Import dialog: starts an import" -> built by TUI06, TUI06S07 and TUI06S08.
UI_DEFERRED: "| T09F | T09FS04 (part) | Block `datasource.table`" -> built by TUI06, TUI06S09.
UI_DEFERRED: "| T09F | T09FS05 | Builder `datasource-editor`" -> built by TUI06, TUI06S10 and TUI06S11; "Try it" stands under the form of the source, not under the preview.
UI_DEFERRED: "| T09F | T09FS11 | Client `/settings/imports`" -> built by TUI06, TUI06S12 and TUI06S13, with the reservations: no settings menu item; browser tests are `e2e/data-from-outside.spec.ts` and `e2e/a11y/data-in.spec.ts`; of the staff part only the name of the metric `datasource_calls`, the rest is TUI08's.
UI_DEFERRED: "| T09F | T09FS11 | Admin plan tab: offers the limits" -> not built by TUI06 but by TUI08 (order 109); on origin/main 8a8fd3a7 (25 December 2026) it is not there (the plan tab takes a typed limit key, it offers neither of the two), so the row stays open.
UI_DEFERRED: "| T09F | T09FS11 | Schedule page: shows `lastCode`" -> built by TUI06, TUI06S12 (why it stopped, "Take over") with TUI06S01b, TUI06S09 and TUI06S13 (the quota texts).
UI_DEFERRED: "| T09F | T09FS11 | A limit of the builder's editor to decide" -> decided by TUI06 D1 and built in TUI06S11: "Try it" for a holder of `config.publish`; no contract change.
UI_DEFERRED: "| T14E | old T14ES10 | Money input: currency rule" -> built by TUI06, TUI06S05, with the reservations: the currency rule is not built (no field has such a rule); the converted amount stands beside a shown value, not beside the input being typed.
UI_DEFERRED: "| T14E | old T14ES11 | `convertMoney` setting" -> built by TUI06, TUI06S06a.
UI_DEFERRED: "| T14E | old T14ES12 | Client `/settings/company`" -> built by TUI06, TUI06S02a and TUI06S03, at `/settings/legal-entities` (D7), browser test `e2e/money-settings.spec.ts`; no menu entry.
UI_DEFERRED: "| T14E | old T14ES13 | Client `/settings/currencies`" -> built by TUI06, TUI06S04 and TUI06S06b (`e2e/money-settings.spec.ts`); no menu entry.
UI_DEFERRED: "| T14K | (new) | Settings, Company: each company's pack" -> built by TUI06, TUI06S03; "with what it installs" shows what the API knows, since nothing is installed yet.
UI_DEFERRED: "| TOAU | TOAUS04 | On a connection" -> built by TUI06, TUI06S14a; not tried with a real vendor.
UI_DEFERRED: "| TS9A | TS9AS03 | The CSV export dialog may show" -> built by TUI06, TUI06S08.

FINDINGS: | 25 Dec 2026 | TUI06 closing (D6) | `importSchedules.list` | a run does not say whose rights it had | the next track that changes the import schedules |
FINDINGS: | 25 Dec 2026 | TUI06 closing (D6) | `connections.oauth.status` | no member says whether an outside account can renew itself; the page infers it from the flow | the first track with a real OAuth connector |
FINDINGS: | 25 Dec 2026 | TUI06 closing (D6) | `dataSources.rows` | no raw answer of a source, so columns cannot be picked from it | the next track that changes the data sources |
FINDINGS: | 25 Dec 2026 | TUI06 closing (D5, D6) | `records.importStatus` | no list of one's own imports (a running one is lost from view on reload, and a `start` whose answer is lost cannot be found again); `created` and `updated` of a running or cancelled import are not counted | the next track that changes the import procedures |
FINDINGS: | 25 Dec 2026 | TUI06S12 review | `packages/server/src/procedures/csv.ts` (`importStatus`) | error rows name columns by field key or id without cutting fields the importer may no longer see (names, no values); the page hides them, the server does not; by reading; a question of permissions | chain session |
FINDINGS: | 25 Dec 2026 | TUI06S15d | `packages/builder/src/store.ts`, `apps/client/src/views/builder.tsx`, `csv.exportCsv` | after another user signs in: waiting draft changes are still sent; a draft being loaded may be handed on with the earlier user's grants; an export has no `maySend`; all three read, not reproduced | keeper |
FINDINGS: | 25 Dec 2026 | TUI06S10 | `apps/client/tailwind.ts`, `apps/admin/tailwind.ts` | `packages/builder` is not scanned for classes, so a class used only there does nothing (the two columns of the data and roles sections) | TUI01 |
FINDINGS: | 25 Dec 2026 | TUI06S15a | `packages/ui/src/layout`, `DialogTitle` of `@erp/ui` | a wide page widens the window (companies and imports at 768 px with an 84-character name); `leading-none` crowds a long dialog title | TUI01 |
FINDINGS: | 25 Dec 2026 | TUI06S06b, TUI06S15a | `packages/blocks/src/blocks/form/` | an amount saved before `money.context` has answered is stored in USD (by reading); the currency select cuts its text and is 35 px high | TUI09 |
FINDINGS: | 25 Dec 2026 | TUI06S15b | `packages/server/src/procedures/csv-import.ts` | an empty cell of a new record suppresses the field's default; by reading, not reproduced | TINB4 (suggested) |
FINDINGS: | 25 Dec 2026 | TUI06S16 | `packages/server-admin/src/lifecycle/tick.ts` (`claimOperation`), `packages/server/test/isolation/lifecycle.test.ts` | `not_before` has microseconds and is compared with a time cut to milliseconds: an operation claimed in the millisecond of its creation is not due (2,246 of 4,000 in a probe); the test fails now and then; no record is shown to anyone | keeper |
FINDINGS: | 25 Dec 2026 | TUI06S16 | `packages/server/test/isolation/experiments.test.ts` "TAB1 attack 6" | `placesOf()` lists all tables, then reads each; another test's temporary pg-boss schema can be dropped between (seen in the postgres log); no leak; skip 42P01 or leave out `pgboss_t_*` | keeper |
FINDINGS: | 25 Dec 2026 | TUI06S15a, TUI06S16 | `packages/records/test/totals-tenant-parallel.test.ts`, `packages/db/test/migrate/invalid-index.test.ts`, `packages/records/test/rollup/store-answer.test.ts` | each red once under the whole suite's load and green alone (no parallel worker; 5 s limits); causes of the last two inferred | keeper |

OPEN_QUESTIONS: - **CTUI06-1. May somebody who may edit data sources but not publish try a draft's data source ("Try it")?** A try makes a real call to the outside system with the stored sign-in and shows its rows. Default (built): no, it needs the right to publish, as every other preview of a draft's data sources does.

FABLE_OWED: - TUI06 TUI06S07: review of client-side memory by tenant and user: the running import in the runtime's query client, its emptying and late answers, and its hand-over to the next user (TUI06S15d) (ran on opus high) — commits: 827f18c56, 5397f6ded, e80e13077, 8b083fd5d; `packages/runtime/src/data/import-jobs.ts`, `use-import-jobs.ts`

For the track session: menu entries are still open (TUI06S15c; `registerShellEntries` is neither in this branch nor on origin/main 8a8fd3a7). They are board order 101: `/settings/legal-entities` (`money:entities.menu`, `money.entities`, `customize`), `/settings/currencies` (`money:currencies.menu`, `money.currencies`, `customize`), `/settings/imports` (`imports:menu`, `imports.scheduled`, `config.edit.workflows`), all `place: 'settings'`; screens files `apps/client/src/screens/settings.{legal-entities,currencies,imports}.tsx`, registration in `procedures/money.ts` (two) and `procedures/import-schedules.ts` (one). Until then the ready message says the pages open by address only.
For the track session: Deploy: nothing (no migration, no variable).
For the track session: risks at the merge: `packages/builder/src/Builder.tsx`, `context.tsx`, the page editor; `screen-refs.ts`, `screens.test.ts`, `every-block.json` and `block-catalogue.json` with TUI05 and TUI09 (join by hand, regenerate the catalogue; their settings are theirs); `suites.json` and the floor with main's newer readings. The shell is 321.21 kB of at most 321.77.
For the track session: `docs/BUILD_REPORT.md` now holds main's own rows for K3, `kpi:k3`, `staff-roles`, the four `signin:*` suites and `ai:actions`, copied at the same places, and new `kpi:k1` (missed) and `kpi:k2` (fail) rows of this track above the older ones. At the merge of main keep one of each, and make the first `kpi:k1` and `kpi:k2` rows agree with the merged `suites.json`.
For the track session: order 396: the track's pages set no `networkMode` of their own; the app's mutation default is `'always'` (`apps/client/src/api.ts`). Red-under-load tests to name in the ready message are in the last `FINDINGS:` row.

Deviations:
- `report.mjs --extras` was red on this branch: the track's K1 and K2 readings had no matching first row, and rows that
  main has added since the last merge were missing. To get exit 0 without removing a line, main's rows were copied
  byte for byte into `docs/BUILD_REPORT.md`, and two rows of this track were added (see the track session's line).
- `docs/BUILD_REPORT.md` says of the whole browser suite both that the track's steps did not run it whole locally and
  that the track session ran it once (213 of 213), because both are true.
- The `FABLE_OWED:` line has the list form of the file's newest lines, not the table row TUI06S07 wrote.
- No test was run and no fault planted: the step changes documents only.

Skipped: nothing that needs an account or a key.

Existing code (rule 14): no search; the step builds nothing.
