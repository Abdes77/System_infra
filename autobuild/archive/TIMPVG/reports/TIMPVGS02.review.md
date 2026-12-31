# Review of TIMPVGS02: the made-up Google Sheets

## Problems found and fixed

1. **`edit` with `noRows` gave an error body for rows below the grid (serious for TIMPVGS07).** The kit's case
   `never-ending` moves the end of the grid to 5,000,000 with `next` and then lets the source go on. By the page sizes of
   TIMPVGS07 its sixth page of `Kunder` asks for rows 3097 to 3865, past `rowCount` 3400. The fake then put Google's 400 body into
   a 200 answer, where the brief wants the header and no other filled row, so a correct source would have failed.
   Header-only answers now treat rows below the grid as empty. Ordinary answers still refuse such a range with 400.
   Test: `edit > noRows goes on below the grid, where a moved end leads the kit`.
2. **`Postnr` was shown as `110 03` without a number format (minor).** Google shows a number in another form only with a format, and
   the brief leaves `effectiveFormat` out for plain cells only. The formula rows now carry `NUMBER`, `000 00`.
   Test: `rows > writes a format for every number that is shown in another form`.
3. **Missing assertions (minor).** Nothing checked the title, language and zone of A, the zone of B or the times in `Orders`, on which
   the expected UTC texts rest. Test: `rows > has the languages and zones, and times in the second spreadsheet`.

## Checked without a finding

- Query, masks, refusals, ids, left-out values, tab and block order, against the brief and the facts of TIMPVGS01.
- The hand-written cells, worked out again: serial numbers, summer time, `GMT-07:00`, shown forms, currency; and the notices.
- `deleteRow`, `addField`, `edit` and `asked` against the kit's cases `same-columns`, `row-deleted`, `bad-text`, `too-large`,
  `never-ending`, `foreign-next`, by reading.
- No copied file, no new dependency, no secret, no frozen contract file changed, nothing outside the step's paths.

## Runs after the changes

- `google-sheets-fake.test.ts`: passed, none failed (29 tests).
- `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS02.json`: exit 0.
- `node tools/verify.mjs --only typecheck` with `--only lint` beside it: exit 0. `--only check`: exit 0.
- No full `pnpm verify`, as the gate note says: the run at the end of TIMPVGS03 covers this step.

Not proven: the fake has not been run against the kit's cases, since the connector and the source do not exist yet.
