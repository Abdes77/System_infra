STATUS: DONE

TIMPVNS06, attempt 2. The made-up Notion holds the odd tables (`fullNotionFake`, ten tables, Berth log first; `wideTable` by option; `listNotices`), with tests in `packages/server/test/intake/sources/notion-fake-tables.test.ts`.

Attempt 1 failed only on a stray `.vitest/json/output.json` left by a test run with a JSON reporter. It was an untracked file; it and its empty folders are removed, and the gate commands below did not make it again (they write their JSON under the ignored `.tmp/`). The code of attempt 1 is kept unchanged.

## Done when

All six check commands of this step in `autobuild/plan.json` were run as written; each exit 0.

- Describes `tables`, `odd rows`, `cuts`, `wide`, `expected`: vitest run of `notion-fake-tables.test.ts`, `notion-fake.test.ts`, `notion-cells.test.ts` with `--reporter=json --outputFile=.tmp/notion-TIMPVNS06.json`, and the gate's script over it: exit 0. 309 of 309 passed, 0 failed (28 in the new file, with a passing test in each of the five describes; 82 in notion-fake; 199 in notion-cells).
  - `wide` also asserts that no table of `fullNotionFake.objects` has more than 100 properties.
  - `expected` checks a cell per column with `Object.hasOwn`, that every notice's column exists, the `rowOf` cells of rows without gaps, and the cells and notices after three calls a page for cut lists.
- Tests of TIMPVNS02 pass unchanged: `notion-fake.test.ts` is not modified; 82 passed.
- Type check: `tsc --noEmit -p .tmp/notion-ts-TIMPVNS06.json`: exit 0.
- Files outside the track: the gate's `git log`/`git diff`/`git ls-files` filter: exit 0, empty list.
- Phases: `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 (`verify: pnpm lint ok`); `--only check`: exit 0 (`check ok: ...`, `verify: pnpm check ok`).
- `biome check` on the two files of this step: no diagnostics.

No full `pnpm verify`, as the brief says.

Deviations (also in `docs/DECISIONS.md`):
- Ten tables do not give every role its own table: Crews (a table with cuts) is also the one search does not name; Mirror (synced) is the one whose database is a 404; the unreadable Salaries in Projects is also the target of the hidden relation.
- The odd answers for one test are settings, off by default (`repeatedSource`, `trashedRow`, `bareRow`, `sourceAmongRows`, `refusedId`).
- `listNotices.fields` carries `object` on every notice, also on those `fieldsOf` makes.

Cell changes: none (`notion-cells.ts` is not modified).

Rule 14: made-up test data for one vendor, nothing generic implemented, no search for code.

Skipped: none (no live check belongs to this step).
