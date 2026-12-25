STATUS: DONE

This is attempt 2. The gate refused attempt 1 because the orchestrator had corrected one line of the brief after it was issued (where to find the
table of earlier runs); the orchestrator restored the brief, and the gate had removed the report. No code, test or decision line changed since
attempt 1. The step's tests, the type check of the test file and the three phases were run once more for this report.

The patch of the BLOCKED run before that (`autobuild/failed/TIMPVGS06.patch`, "the earlier work" below) was applied, read against the brief as a critic,
and repaired in five places. No full `pnpm verify` was run in this step, as the brief says: the full run of TIMPVGS07 covers this step's test file
too. That run has not happened yet.

## Built

- `packages/server/src/intake/sources/google-sheets-cells.ts`: `readLink`, `headerOf`, `headerText`, `sheetFields`, `sheetCell`, `currencyOf`.
- `packages/server/test/intake/sources/google-sheets-cells.test.ts`: 182 tests (170 in the earlier work).
- `docs/DECISIONS.md`: six `TIMPVGS06:` lines (four of the earlier work, two new).

## Done when

1. Table tests in `links`, `header`, `fields`, `cells`, `dates and zones`, `shown form`, `currency`, with the brief's lines, examples and extra cases:
   `pnpm exec vitest run packages/server/test/intake/sources/google-sheets-cells.test.ts` gave `Test Files 1 passed (1)`, `Tests 182 passed (182)`.
   None skipped or todo. In this attempt vitest printed after the result `close timed out after 10000ms` ("something prevents 4 Vite servers from
   exiting"); the two runs of attempt 1 on the same code did not. The cause was not looked into; no vitest process was left.
2. Under 50 ms on 100,000 characters: timing tests in `links`, `fields`, `dates and zones` (new: a long zone), `shown form`, `currency`, in the same run.
   They time the exported functions. The expressions for e-mail and web addresses never see more than 255 characters, because longer text is
   already `longText`. Slowest `currencyOf` input measured in attempt 1: about 27 ms (100,001 quotation marks, as pattern and as shown form at once).
3. The three phases: `typecheck` and `lint` two at once: exit 0. `node tools/verify.mjs --only check`: exit 0,
   `check ok: layout, ... selftest`, `verify: ok in 134.8 s`.
   Type check of the test file (`pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS06.json`): exit 0.

## Review: what was run, read and tried (attempt 1)

Read: the patch, `define.ts`, `cells.ts`, `SheetCell` in `google.ts`, `time.ts` and `fromLocal`, design section 4 and google-sheets.md 3.6 and 3.7,
the facts table of TIMPVGS01. Of the fake only the lines with formats were looked at.

A throwaway test (deleted) fed the functions odd objects, 433 time zones with 10 serial numbers each, about 24 currency patterns, 16 shown forms,
9 links, odd headers, times and dates. Repaired; the first four have test cases, the last was measured only:

| Found | Now |
| --- | --- |
| `sheetFields` threw on a value that is an object without `toString`, or a list with a symbol | it does not throw |
| `E£5` was read as `GBP` (a guess; it is the pound of Egypt) | a sign next to a letter says nothing: null and `currency_not_read` |
| `[$kr-41D]0;[$$-FFFF]0` gave `SEK` although the second sign is not clear | null |
| `mailto:a@b.se` and `Anna<a@b.se>` made a column `email` | `text` |
| typing date-times looked up a zone for each cell: 20,000 cells took 916 ms | 131 ms |

Held: no zone threw, and for every zone the runtime knows the UTC text led back to the sheet's wall clock, seconds included. The skipped hour was
left out of that comparison and has its own table case.

Seen and left, because the brief's rules say so:

- A number that a custom pattern shows with a zero in front keeps that form, also `12` shown as `0.12`.
- An en dash or thin space in a shown phone number is not in the brief's list, so the number is given and its leading zero is lost without a notice.
- A header cell whose format shows nothing gets `column_<n>`.
- Links with capitals in the host or scheme, or of the old form `/a/<domain>/`, are null.

One more limit: this Node gives `Europe/Stockholm` the offset of Berlin before 1879, so such old date-times are off by about 19 minutes. That is
the runtime's zone data.

## Full runs of the earlier work

From `git show 16caab0a2:autobuild/reports/TIMPVGS06.md`; none was green, and every red test was outside this step.

| Run | Command | Result | Red |
| --- | --- | --- | --- |
| 1 | `pnpm verify` | exit 1, 1812 s | `server/test/isolation/definer-temp-types.test.ts` (55P03 lock timeout); 73310 tests passed, 1 failed |
| 2 | `taskset -c 0-2 pnpm verify`, after `prune-test-tenants --all` | cut off by a usage limit and a restart | no result |
| 3 | `pnpm verify` | exit 1, 2676 s | `tools/kpi/test/kpi.test.ts` (hook, 10 s), `permissions/test/matrix/delegation.test.ts` (5 s), `server/test/request-path/request-path.test.ts` (5 s); 73305 passed, 2 failed |
| 4 | `taskset -c 0-2 pnpm verify`, after prune | exit 1, 3235 s | `ads-wire-tiktok/test/harden/answers.test.ts` "createAdGroup ..." (5 s), `db/test/migrate/invalid-index.test.ts` "written with names in capitals" (5 s); 73309 passed, 2 failed |
| 5 | `taskset -c 0-2 pnpm verify` | exit 1, 3678 s | `tools/kpi/test/kpi.test.ts` (hook, 10 s), `ads-wire-tiktok/test/harden/answers.test.ts` "createAdGroup ..." (5 s); 73306 passed, 1 failed |

## Existing code

Reused: `cellOf`, `cleanText`, `isoTime`, `columnLetters`, `zonedInstant`, `isValidTimeZone`, `Intl.supportedValuesOf('currency')`; the tests also use
`joinFields`. No new dependency, nothing copied. The npm registry was not searched in this step: the TIMPVGS01 line in `docs/DECISIONS.md` covers serial dates.

Deviations: a column of short and long texts is `longText`, where "if all agree" can be read more strictly; error cells do not type a column; a sign next
to a letter is not read. All are in `docs/DECISIONS.md`.

Skipped: none (the step has no live check).
