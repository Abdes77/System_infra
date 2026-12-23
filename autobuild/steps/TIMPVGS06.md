# TIMPVGS06 · Google Sheets, the pure part: links, header, columns, cells

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-sheets-cells.test.ts"]}' > .tmp/google-ts-TIMPVGS06.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS06.json`

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS06.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

One file of functions without any call that turns a pasted link into an id, finds the header of a tab, names and types its
columns, and turns a cell of Google's answer into our text. What is lost is counted, never guessed. TIMPVGS07 builds the source on it.

## Read

- docs/design/part-40-sources.md section 4 (cells, fields); docs/design/part-40-vendors/google-sheets.md section 3.6 and the tables after it
  up to 3.8 (numbers, dates, errors, formats); autobuild/reports/TIMPVGS01.md "Google Sheets facts"
- packages/server/src/intake/sources/define.ts lines 100 to 158 (`SourceNotice`, `SourceField`), cells.ts (`cleanText`, `cellOf`, `isoTime`, `joinFields`)
- packages/server/src/connectors/types/google.ts: `SheetCell`, `columnLetters` (step TIMPVGS04)
- packages/scheduling/src/time.ts: `zonedInstant`, `isValidTimeZone`; fakes/google-sheets.ts: its cells written by hand

## Owns

- packages/server/src/intake/sources/google-sheets-cells.ts (new); packages/server/test/intake/sources/google-sheets-cells.test.ts (new)
- `- TIMPVGS06:` lines in docs/DECISIONS.md

## Do not change

TIMPV1's files; google.ts of the connectors; the fakes; index.ts (nothing is registered in this step).

## Interfaces

Exports, all pure, none throws on any input. A row is a list of `SheetCell | null`; a cell is filled when it has a value that is not empty, or an error.

**`readLink(text)`**: the spreadsheet's id or null. Trimmed; a bare id `[A-Za-z0-9_-]{20,128}`, or `http(s)://` or nothing, `docs.google.com/spreadsheets/`, optional
`u/<digits>/`, `d/<id>`, then the end or `/`, `?`, `#` and anything. All else is null: other hosts, `d/e/` (published), Drive links, user names in
the address, look-alike hosts.

**`headerOf(rows)`**: `{ index, sure }` or null: the first row with two or more filled cells (`sure` true), else the first with one (`sure` false).
**`headerText(cell)`**: `formattedValue`, else its text, through `cleanText`, trimmed; empty for none.

**`sheetFields(header, below)`**: `{ fields, notices }`. The width is the furthest filled column of the header and the rows below. One field per column: `key` its
letters, `column` and `label` the header or, without one, `column_<n>` with `n` the column's place in the sheet (A is 1), `custom` true (`joinFields` adds `_2` to
a repeated name). Right after a column of type
`money` comes one of type `currency`: `key` `<letters>:currency`, `column` and `label` `<label>_currency`, `custom` true. Last `row_number` (key, column and label;
`number`, not custom). At most 500 fields in all: columns that no longer fit are left out, notice `too_many_columns` with their number.
Type from the filled cells below the header, if all agree: `boolean`, `date`, `dateTime`, `money` (`CURRENCY`), `number`, `email`, `url`, `longText` (over 255 characters
or a line break), else `text`; a number whose shown form is kept (below) counts as text; no cell: `text`. Never `phone`: a sheet does not say it.

**`sheetCell(cell, zone)`**: `{ text, currency?, notice? }`, `text` through `cellOf`, `notice` one of the codes below.

| In the sheet | Text |
| --- | --- |
| text | as it is; empty is null |
| boolean | `true`, `false` |
| error | null and `error_cells`; `LOADING`: null and `loading_cells` (reading again later may help) |
| `CURRENCY` | the decimal; `currency` by `currencyOf`, else null and `currency_not_read` |
| `PERCENT` | the value: 25 % is `0.25` |
| `DATE` | `YYYY-MM-DD` of the whole days since 1899-12-30; a time part that the format hides: `time_cut` |
| `DATE_TIME` | as `isoTime` writes it, in UTC, rounded to the second: local time of the sheet's zone by `zonedInstant` plus the seconds. `GMT±hh:mm` by arithmetic. Ask `isValidTimeZone` first and never catch the error of `zonedInstant`: for a zone not known the text is `YYYY-MM-DDTHH:mm:ss` without a zone, and `time_zone_unknown`. A `DATE_TIME` whose local date, after rounding, is before 0001-01-02 or after 9999-12-30 is the decimal; `zonedInstant` is never called for it |
| `TIME` from 0 to below 1 | `HH:mm:ss`; else the decimal (a duration) |
| a date outside the years 1 to 9999 | the decimal |
| any other number | the decimal, unless its shown form is one that a number loses, below |

**Shown form kept.** Take spaces, no-break spaces, hyphens, round brackets, dots and slashes out of `formattedValue`, and one leading `+`. If only digits remain and their
value is the number's and not 0, the shown form is the text when the digits start with `0` (`0701234567`, `070-123 45 67`, `012 34`), or when it had the `+`
and at least 7 digits. A zero the sheet does not show is lost in the sheet itself; nothing is invented.

**`currencyOf(pattern, shown)`**: an ISO code or null, only where it is clear. In this order: a code of three capitals that `Intl.supportedValuesOf('currency')` knows,
standing alone in the pattern's `[$...]` or quoted text, or in the shown form; a sign that belongs to one currency (`€`, `£`, `zł`, `₹`, `₺`, `₴`, `₪`, `₩`); a shared
sign (`kr`, `$`, `¥`) with the language number that Google writes behind it (`[$kr-41D]` is SEK, `414` NOK, `406` DKK, `40F` ISK, `[$$-409]` USD, and the few others you are
sure of). A bare `kr` or `$` is not clear: null. The person chooses the currency later; the notice tells how many cells.

## Done when

- google-sheets-cells.test.ts is table tests, expected texts typed by hand, in describes `links`, `header`, `fields`, `cells`, `dates and zones`, `shown form`, `currency`; each line
  of the table and each example above is a case, and so are day 0, day 60, a negative day, 23:59:59.7, a skipped hour, 0 shown as `0.00` (stays `0`), 1250 shown as `1.250`
- each regular expression takes under 50 ms on 100,000 characters
- the three phases pass; last, the full run of the gate note

## Out of scope

Any call, cursor or page (TIMPVGS07); hyperlinks and the e-mail behind a person chip (docs/DECISIONS.md says why); which column means what.
