STATUS: DONE

# TIMPVNS02b · The made-up Notion after a second reading of the vendor's pages (attempt 2)

## Attempt 2
- The gate's type check failed on two errors; both are fixed. `error` and `json` of the fake now return the answering half of `TestReply`, and the `it.each` of the hidden-rollup test is typed `JsonObject`.
- The new code was formatted with the repository's formatter (biome); changes to old lines that were layout only were undone.
- Two new test data sets took the vendor's shapes: date and user mentions have `end`, `time_zone`, `object`; files have `type` and `external`.

## Done when

Test counts below are from `pnpm exec vitest run packages/server/test/intake/sources/notion-fake.test.ts packages/server/test/intake/sources/notion-cells.test.ts --reporter=json`: success true, 278 passed, 0 failed, 0 pending, 0 todo.

1. notion-fake.test.ts, the new describes, each option on and off, old describes still passing: `short pages` 8, `unreadable tables` 2, `mentions` 2, `empty forms` 2, `rollup items` 5, `encoding` 5, `partial results` 2, `rate limits` 3 (also `cut at 100` 2). Old: sign-in 2, search 2, databases 2, query 7, shape 5, windows 2, values 5, users 1, limits 2, switches 20. 79 in total.
2. notion-cells.test.ts: `gaps` 54 (24, 25, 40 page and user mentions; 40 date mentions with no gap; 99, 100, 101 pieces; 100 options; 100 files; rollup array of 100). One test for each point of the attack is in `after an attack` (11: currencies, `www.` and `https:/`, list in `url`/`email`/`phone`) and in `gaps` (item that holds a list; rollup array of 100). 199 in total.
3. Type check, files and phases:
   - `tsc --noEmit -p .tmp/notion-ts-TIMPVNS02b.json` (the gate's two files, plus notion-cells.test.ts and notion-connector.test.ts): exit 0.
   - `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 37.5 s`.
   - `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 16.9 s`.
   - `node tools/verify.mjs --only check`: `verify: pnpm check ok in 89.8 s`.
   - `git status --short`: the four owned files, docs/DECISIONS.md, and autobuild/state.json (the orchestrator's).
   - Also `pnpm exec vitest run packages/server/test/intake`: 49 files, 2432 tests passed.
   - No full `pnpm verify`, as the brief says.

## Option names
`shortPages`, `mentionsPastCut` (`left_out`, the default, or `untitled`), `cutAtHundred`, `hideRollups`, `refuseRollups`, `idEncoding` (`once`, `twice`, `both`), `partialResults`, `limited` (list of `{at, status: 429 | 529, retryAfter, reason?}`), and `readable: false` on a table.

## Existing tests changed (each stood on a shape the vendor does not have)
- notion-fake.test.ts, `shape`, the edited title: the expected piece is now `richText(...)`, with `text` and `annotations` (reference/rich-text; `annotations` is required in /openapi.json).
- notion-fake.test.ts, `values`, "cuts a text at 25 mentions": a mention piece now has `mention.type` `user`, the user and `annotations` (reference/rich-text; reference/page-property-values, "Paginated page properties").
- notion-cells.test.ts, `gaps`, helper `mentions`: the piece now has `mention.type` `user` (same pages).

## Vendor pages
Read on developers.notion.com as `.md` and /openapi.json, documentation only; no call to api.notion.com. Also read reference/property-object, request-limits, status-codes and rich-text.

A throwaway check held the fake's answers against the OpenAPI response schemas: the two default tables with options off and on (`shortPages`, `untitled`, `cutAtHundred`, `partialResults`), the answers of the fake's tests, and the empty value of every property type. It found no fault in what the fake builds itself. What it did report:
- Test tables may give a shorter column config than the vendor (a relation or rollup with only some members); the fake passes a table's `config` through. The default tables are complete.
- With `cutAtHundred` off, a test can make lists longer than 100 (`maxItems: 100`); that is the option the brief asks for.
- `request_id` in error bodies is not in the OpenAPI error schema; reference/status-codes names it, so it stays.

Where a page says other than the brief:
- reference/retrieve-database: "Metadata is omitted for sources the connection cannot read" is about sync metadata. That such a source stays listed with id and name is the brief's reading (docs/DECISIONS.md).

Not stated by any page, so still options for the live check: what happens past 100 entries or past 25 mentions, and how often an id in `filter_properties` must be encoded.

## Existing code (rule 14)
No search and no new dependency: the step changes this product's own test double and cell rules. Nothing was copied. The installed `ajv` was tried for the throwaway check; a small script of its own did the comparison, and it was removed afterwards.

Deviations: none from the brief. Three decisions are recorded under `TIMPVNS02b:` in docs/DECISIONS.md.

Skipped: none.
