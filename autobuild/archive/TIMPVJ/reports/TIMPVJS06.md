STATUS: DONE

# TIMPVJS06 · The source `jobber`, first half: plain lists, users, fields, failures, waits

Nothing here was checked against Jobber: no page of Jobber's was read and no request was made to it.

Files: `packages/server/src/intake/sources/jobber.ts` and `packages/server/test/intake/sources/jobber.test.ts` (new), one line each in `packages/server/src/intake/sources/index.ts` and `packages/server/test/intake/sources/registry.test.ts`, `insertRow` in `packages/server/test/intake/sources/fakes/jobber.ts` with two tests in `packages/server/test/intake/sources/jobber-fake.test.ts`, six `- TIMPVJS06:` lines at the end of `docs/DECISIONS.md`.

## Done when

- **Describes `plain lists`, `users`, `fields`, `failures`, `waits`**: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS06` -> `timpvj-checks tests: ok`. 108 tests in `jobber.test.ts`.
  - `plain lists`: each of the eight objects whole and stopped after every page (sizes 50 and 7), columns typed by hand, the text of every request; ids that differ by U+0000; a row deleted between two pages with `shift()` for all eight objects (`rows_fewer` 1); the client that joins behind the last and client 40 deleted (`rows_fewer` 1); the client that joins before the first (`rows_moved` 1); neither notice at the sizes 1, 7 and 50, with and without `shift()`; cursors not ours.
  - `users`, `fields`, `failures`, `waits`: every point the brief names. The definitions that exchange names, those of one name and the endless lists are answers written by hand.
- **Types of the tests**: `node autobuild/steps/timpvj-checks.mjs types TIMPVJS06` -> `timpvj-checks types: ok`.
- **The two folders**: `pnpm test packages/server/test/intake/sources packages/server/test/connectors` -> 36 files, 1884 tests passed.
- **Phases**: typecheck and lint together -> exit 0; `node tools/verify.mjs --only check` -> `verify: ok`.
- `vi.setConfig({ testTimeout: 60_000 })` stands in the new file only; no other limit was raised.
- No full `pnpm verify`, as the brief says (TIMPVJS07b covers it).

Also run, in a throwaway test that is deleted: the kit's own cases (`sourceCases`) with the fake cut to the eight objects, all `full`. All 40 passed.

## Broken on purpose

33 changes to `jobber.ts`, one at a time, each followed by `jobber.test.ts`; the file was restored and compared after. 31 turned a test red. The two that did not:
- the check that a row's id is not empty: the runner refuses the page with the same code, so the check in the source is a second one. It stays.
- the rule that a cursor of a list that only begins has seen no rows: a test was added afterwards (`takes only cursors it wrote`, the place with `seen: 3`). The changed line was not run again with it.

## Changes to earlier steps:

None in `jobber-fields.ts` or the connector. In the fake only `insertRow`; its expected rows, ids and notices are as they were.

## Deviations:

- A definition that is `null` in a page of `team` makes the page `bad_answer`, although the brief says a definition without an id is only counted there. The connector (TIMPVJS05) refuses every list with a `null` row before the source sees it. One of `team` with an empty or missing id is counted, as asked.
- Choices the brief left open are in `docs/DECISIONS.md`. The two that matter most: a `team` call refused after a used cursor also gives `custom_fields_hidden`; and an empty 204 or 304 to the first question about users ends the whole list, so the deactivated ones are not asked for (the brief's wording, taken literally).
- No difference was found between this brief and the reports of TIMPVJS01 and TIMPVJS02.
- `autobuild/state.json` was already changed when the step began; not touched.

## Known limits (for TIMPVJS08 and TIMPVJS10)

- One hidden row or nested object on a page makes the answer `not_allowed`. The read of that object ends there for good, and nothing says which row it was.
- `waitMs` is handed on by `read` only. `fields` and `users` have no member for it, so there a spent pool is `rate_limited` at the next call.
- A row that joins and one that goes between the same two pages hide each other; rows of one time in another order, and a user whose state changes between the two lists, show in no number.
- If a list without a filter leaves out archived rows or leads (F12), they are missing without a notice until the live check shows it.
- A custom value carries the name of its definition only (F31): TIMPVW must ask `fields` anew at the start of every run, one of changes too.
- Notice codes that are new here: `rows_fewer`, `rows_moved`, `version_old`, `currency_unknown`, `custom_fields_not_read`, `custom_fields_hidden`.
- Nothing for `docs/HUMAN_TODO.md` or `docs/THREAT_MODEL.md` beyond these.

Existing code (rule 14): nothing generic is built here, so no search. Used what is there: `zod`, `cells.ts`, `jobber-fields.ts`, the runner and the kit.

## Skipped:

None. This step has no live check.
