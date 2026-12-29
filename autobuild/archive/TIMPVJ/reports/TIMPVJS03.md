STATUS: DONE

# TIMPVJS03 · The made-up Jobber

Nothing here was checked against Jobber. The fake runs each document with `graphql`'s `executeSync` (an installed development dependency; nothing else was searched for, a fake of one vendor is not generic code) against `fakes/jobber-schema.ts`.

New files:
- `/home/user/System_infra/packages/server/test/intake/sources/fakes/jobber.ts` (`jobberFake`, `jobberWorld()`, `JobberWorld`, `gid`, `LONG_NAME`)
- `/home/user/System_infra/packages/server/test/intake/sources/jobber-fake.test.ts` (29 tests)

Schema changes: none.

## Done when

- Describes `answers`, `refusals`, `limits`, `data`, `world`, `edit`, `asked`, with expected values typed by hand. `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS03`: `timpvj-checks tests: ok`.
- Largest object, clients, 163 rows: the test reads pages of 50, 50, 50, 13 (`data`). Each column is written in at least one row (`data`, "writes each column in a row"). Each id of the standard data stands in one answer only: every list equals the ids of its object once over all its pages; lines and notes are read to their ends (`data`). The one line that comes twice is inside one answer.
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS03`: `timpvj-checks types: ok`. `pnpm test packages/server/test/intake/sources`: 13 files, 814 tests passed.
- `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 and 0. `node tools/verify.mjs --only check`: `check ok: ...`, `verify: ok in 60.4 s`. `node tools/db/ensure.mjs`: `db ok`. No full `pnpm verify`, as the brief says.

The kit's cases were not run (out of scope; there is no source). `columns`, `rows`, `cells`, `since` and `notices` of the ten objects are therefore written from TIMPVJS04 and TIMPVJS07a. The test holds against the fake's own answers the ids, the sums behind the notices, the changes since a time and the column order of clients, not the cells.

## For later steps

- World members: `pool(available, maximum?)`, `hide(type, 'nulls' | 'nothing' | 'silent')`, `touch(object, id, at)`, `addLines(quoteId, n)`, `setNotes(clientId, texts)`, `repeatLine(quoteId)`, `shift()`, `oldVersion()`. `deleteRow` takes `quote_lines` and `client_notes` with a line's or note's id.
- TIMPVJS05: the fake wants `Content-Type: application/json`. Its parent pages answer `totalCount` of the nested list when the document asks for it.
- TIMPVJS04 and 06: clients' custom columns are `Gate code, title_2, Twin, Twin_2, Color, Lot size, Dogs, Has alarm, Yard_length, Yard_width, Color_2, Folder`. The two `Twin` values of one client are the two `custom_value_unplaced`; `Folder` and one unknown kind are the two `custom_value_not_read`.
- TIMPVJS06: the kit's `bad-text` reads `raw`: `name` (clients, properties, lines), `title` (requests, quotes, jobs, visits), `subject` (invoices), `message` (notes), `status` (users, which have no other text of their own at the top of a row).

For TIMPVJS10: nothing.

Deviations:
- `raw` of clients is `name`, which the client with nothing but an id does not have. It is not on the first page, where the kit takes `raw`. That client also has no `updatedAt`.
- The fake is stricter than the brief: POST and `Content-Type: application/json` are wanted (405, 400), and a filter on `updatedAt` other than `after` or a sort other than `UPDATED_AT` is answered with `errors`.
- `repeatLine` acts once and keeps the page at the size asked; what gives way comes with the next page.
- The choices are five `- TIMPVJS03:` lines in `docs/DECISIONS.md`. No difference between this brief and the reports of TIMPVJS01 and 02 was found.

Skipped: no live check in this step.
