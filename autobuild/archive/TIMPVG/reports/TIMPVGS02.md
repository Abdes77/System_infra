STATUS: DONE

# TIMPVGS02: the made-up Google Sheets

Attempt 2. Attempt 1 failed on the type check of the test files, which the repository's own typecheck does not cover. Three types were corrected in the fakes: `googleError` builds a `JsonObject` and writes `details` only with a reason, the row callback in `blockOf` names its result type, and `Sheet` (used by `edit` only) is a plain interface. No test, rule or answer of the fake changed.

## Done when

- **google-sheets-fake.test.ts shows every rule under "Answers", each named row, `deleteRow`, `addField`, the three `edit`s, `asked`.** `pnpm exec vitest run packages/server/test/intake/sources/google-sheets-fake.test.ts`: 26 passed, 0 failed, 0 skipped, 0 todo.
- **Every column of every object is written in at least one row; the largest object has at least 3,200 rows.** Test `rows > has four objects, each with more than 20 rows and every column written`; `Kunder` has 3,242 rows. `rows > names exactly the rows that are filled below the header` holds the listed ids against the grid.
- **The expected cells are typed by hand.** `EXPECTED_CUSTOMERS` and the `cells` of the other three objects are literals; only the list of row ids is a loop over the row numbers. The one built value is the 40,000-character note, `'a'.repeat(40_000)`.
- **Describes `answers`, `rows`, `world`, `edit`, `asked`; the test, a type check of the three files and the three phases pass.**
  - Each of the five describes has passing tests (8, 9, 3, 5, 1).
  - The gate's type check, `pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS02.json`: exit 0, no output.
  - `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`: exit 0 (typecheck "39 successful, 39 total").
  - `node tools/verify.mjs --only check`: exit 0 ("verify: ok in 75.7 s").

No full `pnpm verify` was run, as the gate note says: the run at the end of TIMPVGS03 covers both fakes.

Not proven here: the fake has not been run against the kit's cases, the connector or the source (out of scope, TIMPVGS04 and TIMPVGS07), and nothing was checked against Google.

Existing code (rule 14): no search; the step is test data in the shape of our own kit. No dependency added, no file copied.

UI deferred: none.

Deviations: none from the brief. Two choices are recorded in docs/DECISIONS.md: `signedIn` returns null or the 401 reply, and the fake takes a range that starts right of column A; `Dold` has `columnCount` 1, which `addField` widens.

Skipped: none.
