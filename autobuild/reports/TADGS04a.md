STATUS: DONE

TADGS04a. `packages/ads-wire-google/src/` has `ids.ts`, `money.ts`, `time.ts`, `gaql.ts`, `cursor.ts` and
`vendor/words.json` (`{}`), each module with its test file under `test/`. `index.ts` and `wire.ts` are unchanged.

Verify: exit 0 in 1194 s

## Done when

`pnpm test packages/ads-wire-google`: `Test Files 7 passed (7)`, `Tests 504 passed (504)`.

1. Each function at the edges. `money.test.ts` (84 tests): 0, 2^53 - 1, 0 and 6 digits, JPY, half up at .5, past
   2^53 throws, numbers that `String` writes with an exponent. `time.test.ts` (84 tests): both changes of the clock in
   `America/New_York` and `Europe/Stockholm`, `Asia/Kolkata`, 29 February (also 1900 and 2000), a zone that skipped a
   day (`Pacific/Apia`), the offsets +14 and -12, the years 0001 and 9999.
2. Ids. `ids.test.ts` (137 tests): every form is read back as it was made; 25 wrong forms each throw, among them all
   those the brief lists; the errors do not quote the value.
3. Query text. `gaql.test.ts` (66 tests): texts with `'`, `\`, `%`, `[`, `]`, `_` and `' OR 1=1` are read back by a
   reader of the grammar and of the `LIKE` brackets and stay inside their quotes; a line break and other control
   characters throw. `cursor.test.ts` (26 tests): round trip; foreign, cut and changed cursors throw.
4. `pnpm verify`: `verify: ok in 1193.4 s`, `Test Files 1389 passed | 26 skipped (1415)`,
   `Tests 50942 passed | 46 skipped (50988)`; log in `.tmp/TADGS04a.log`.

## Verify runs

1. The first run was stopped after 650 s by a restart of the container (`verify: SIGTERM, stopping every phase`). The
   log up to the stop shows no failed test (`.tmp/TADGS04a.interrupted.log`).
2. The second run, with no file changed in between, is the one above.

`packages/server/test/limits/import-start.test.ts` was run alone before each run: 9 of 9 passed.

## Choices (the first two lines are also in `docs/DECISIONS.md`)

- A local time the zone skips gives the instant of the jump (New York, spring, 02:30 is 07:00 UTC), not 07:30.
- `toMinor` and `unitsToMinor` refuse negative amounts; an amount past 2^53 - 1 is a `TypeError`. An account id in
  `resource` is checked as a number, so a leading zero is refused too.
- `checkMarker` and `checkNamed` return the checked text. `checkNamed` wants more than blanks before ` [<marker>]`.
- `select` takes `where` as a list and `orderBy` as one text. It checks the field names, the resource, the order and
  the limit, and refuses control characters in conditions. It does not escape conditions: callers build them with
  `quoted`, `contains`, `dayText` or an id checked with `digits`.
- `lastId` only cuts the text; the caller checks the result as an id.
- `readCursor` accepts only the one text `writeCursor` would write. A cursor is not signed, as no key was asked for.

## Existing code (rule 14)

No package is needed: `Intl`, `BigInt`, `TextEncoder`, `btoa` and `atob` are in the language. Nothing was copied, no
dependency added, and no SDK was opened. `packages/money/src/fiscal.ts` gave the style of the day arithmetic; it
cannot be imported, as the package allows only its two dependencies.

Deviations: none from the interfaces. The brief lists OP16 to read, but
`docs/research/advertising-wire-google.md` has no OP16 section yet (TADGS01b adds it); `utcOf` follows the form the
brief gives (`2026-01-01 12:32:45-08:00`, fraction of a second allowed). Google's page was not opened for it.

Skipped: none. No screen or UI part belongs to this step.
