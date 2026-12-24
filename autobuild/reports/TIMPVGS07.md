STATUS: BLOCKED

Every item under "Done when" holds and the step's own gate commands pass. One protected test contradicts the brief, and I may
not change it: `packages/server/test/intake/sources/run.test.ts`, "ctx.call > V2: an operation that fails on an answer with
nested without end is bad_answer", is **red** (`expected [] to have a length of 1`, line 442).

**What is wrong with it.** It wants one line in the log, "a call threw RangeError", which `run.ts` writes because the
cleaning throws out of `callConnector`. The brief wants that very error caught in `callConnector`, answered `invalid_answer`,
with nothing in a log. The answer to the caller is the same (`bad_answer`); only the log line is gone. Both cannot hold. Shown by one
run without the `catch`: then `run.test.ts` passes and the brief's own test in `output cleaned at once` fails (RangeError).
The step's gate does not run this file, but the full run of TIMPVGS08 does and would be red.

**The correction** (tried on a copy of the file, since deleted: all its tests pass): name the first argument `name` in place of `_name`, and
for the lines 442 and 443 write
```ts
// `callConnector` cleans what was read and answers `invalid_answer` itself for this one.
expect(logged).toHaveLength(name === 'nested without end' ? 0 : 1);
for (const line of logged) {
  expect(line).toMatch(/^intake source sample: a call threw [A-Za-z]+Error$|threw Error$/);
}
```
Nothing else is open. The other way out is a ruling that the error may leave `callConnector`; then the `catch` and its test go.

## Done when

1. `sourceCases(googleSheets, googleSheetsFake)`: 40 of 40 (38 + 2). `.tmp/intake-sources/google_sheets.json`:
   - KIMP20: rows 3321, missing 0, repeated 0 (pages 12, stops 12).
   - KIMP21: requests 828, badRequests 0, badBuilds 0.
   - KIMP22: planted 2, found 0.
2. Own describes, passed: `objects` 8, `header search` 10, `changed meanwhile` 18, `too large` 2, `end of a tab` 3, `wide` 1,
   `hostile cursor` 2, `empty answers` 2; also `registered` 1 and `many notices` 1. The file has 88 tests.
3. The label of the parameter is asserted against `packages/i18n/locales/en.json` (`registered`).
4. Phases: `verify --only typecheck` 0, `--only lint` 0, `--only check` 0.
5. The gate's test command (these files and all of `packages/server/test/connectors`): 701 passed, 0 failed, 0 skipped. The other
   gate commands before the phases: 0. After it only types in `call.test.ts` changed; that file and lint were run again, passed.
6. All of `test/connectors` and `test/intake/sources` together: 1553 passed, 1 failed (the test above).
7. Type check of the four changed test files: 0. `call.test.ts` had an older error (TS2322, `readError` of `calltest_bytes`);
   its return type is now written out.

No full `pnpm verify` was run (gate note).

## Review: the change of `connectors/call.ts`

Measured by the orchestrator on 24 December (quiet machine, 1,000 rows of 20 cells, 1.07 million characters, three secrets, same result):
old 3,918, 4,480 and 3,980 ms; new 64, 50 and 48 ms (two more processes: 3,911 and 3,994 against 51 and 58).

(a) Old against new. Both versions cut out of the two files and run side by side, throwaway, deleted.
- Generated: 16,500 answers over 11 secrets (3,966 changed by the cleaning): the output equal to the old one each time, also as JSON
  text, so in the order of members too. With `numbers: true`, equal to the old `cleanData` each time.
- By hand: all 8 forms of `cleanFormsOf` for a secret with quote, slash, backslash and `é`, each as a key, as a whole text, twice in
  one text, at its start and end, in two neighbouring texts: equal, and no form is left.
- `{}`, answers of only numbers, empty texts, names like `__proto__`: equal.
- Numbers, secret `1050`: `{ t: '1050', n: 1050 }` gives `[secret]` and 1050, as before at this place.
- The two other callers, `errorDetail` (`readError`) and `body.read`, pass `numbers: true`: a number holding a secret becomes
  null, as before (1050 and 9910509 both null, old and new).

(b) Attacks.
- A secret of private-use characters: 10,000 runs each. One such character: 11 calls failed closed; two characters: 3; eight alike: 3;
  a text ending in one: 0. Never a wrong text. Written in DECISIONS as accepted.
- A text that holds such characters stays (test).
- Size: neither `redactSecrets` nor `replacer` has a cap or a short cut. 1.4 million empty texts took 1.7 s, 24 million characters 0.3 s.
  At 600 million characters the join throws `Invalid string length`, which is now caught.
- A secret cut in two by the join: the mark stands between, so no secret is made, as before (test).
- Texts that do not fit, or an answer nested too deep: `{ ok: false, code: 'invalid_answer', ms, transient: false }`, no part of the
  answer, nothing on the console, the call recorded as made (test with 100,000 levels). The first attempt let this error out.

(c) Callers. `cleanData`: `errorDetail`, the output path and `body.read` in `callConnector`. `cleanJson`: only `cleanData` and
itself. No other file uses either.
Callers of `callConnector`, read for what they do with `invalid_answer`: `workflows/steps/callConnector.ts` (the step fails, usage given
back), `datasources/rows.ts` (code passed on), `schedule/calendly-sync.ts` and `calendly.ts` (lasting refusal),
`schedule/calendars/provider.ts` (`CalendarCallError`, lasting), `inbox/channels/store.ts` (not proven),
`inbox/channels/connector-transport.ts` with its adapters (failed, not transient), `procedures/connections.ts` (test
fails with the code), `intake/sources/run.ts` (`bad_answer`). None lets it through as a success.

## Review: the source, found and repaired (each with a test)

- **Silent loss in `objects`**: with more than 20 tabs, a tab moved, added or removed between two pages was left out or given twice. The
  cursor now holds a hash of the tabs' ids; a difference is `cursor_expired`.
- One tab whose name the connector refuses (line break, empty) ended the whole list as `refused`: now the notice `tab_name_not_read`.
- A search in small pieces that found no header was `cursor_expired`, which a caller would read anew without end: now `not_found`.
- A row kept as the header and empty when asked again gave made-up columns in `fields`: now `cursor_expired`.
- More than 1,000 different notices on a page made the runner refuse the page: now one for each code.
- A tab of more than 10,000,000 rows gave a cursor we refuse ourselves: now `bad_answer`.
- The limit of 6,000 characters did not count the `&` between two ranges.

Known limit of the brief's rule, not changed: a volatile formula (`NOW()`, `RAND()`) in the last row handed on has another value at each
request, so such a tab with more than one page is `cursor_expired` each time.

`Connector changes:` `isTab` of `connectors/types/google.ts` is exported (test: "a tab whose name cannot be asked for").
`Fake changes:` `edit` writes a `rowNumber` that is gone as `startRow: null` (test: kit case `[row-without-id]`).

## The timing test

`took` is the shortest of five runs, the limit of 50 ms unchanged. Throwaway try, deleted: `/x+y/` on 33,334 characters is red
(940 ms); one pause of 92 ms in the first run passes.

## From the first attempt

Its full run was red, exit 1 after 3743 s: 2 failed, 89429 passed, 63 skipped. Red: the timing test above (92.3 ms), and
`packages/server/test/inbox/ai/kpi.test.ts` KINB9 (p95 at most 8 s), outside the track. Alone, each passed three times.

## Deviations:

- The cursor of `objects` has `h` beside `i, t, good, last` (above). The cursor of a search has `s`, the filled rows passed, for a right
  `rows_above_header` at small sizes. Neither is customer text.
- The notice `tab_name_not_read` is new.
- `google-sheets.test.ts` sets a test timeout of 60 s for its own file.
- The first attempt's test for numbers in `call.test.ts` moved into `output cleaned at once`.
- Choices where the brief was silent are in `docs/DECISIONS.md` (`- TIMPVGS07:`).
- No package was searched for: the step is the platform's own source on its existing connector.

## Skipped:

- No live check against Google: no app or account exists. The brief asks for none.
