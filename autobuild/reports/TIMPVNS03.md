STATUS: DONE

Verify: exit 0 in 3900 s

That is the one full run, `node autobuild/steps/gate.mjs full TIMPVNS03`, alone and last: 97,016 tests (96,953 passed, 63 skipped, 0 failed), typecheck, lint and check ok, the step's test in it with 105 passed. No file that gate.mjs notes changed since (hashes compared after the run).

New: `packages/server/src/connectors/types/notion.ts`, `packages/server/src/intake/sources/notion-ids.ts`, `packages/server/test/intake/sources/notion-connector.test.ts`. Added lines: `connectors/types/index.ts`, `packages/config/src/features.ts`, `en.json` (and `ar-XB.json` by `pnpm i18n:test-language`), `packages/server/test/connectors/registry.test.ts`, `packages/api-contract/test/contract.test.ts`, `docs/DECISIONS.md`.

## Done when

- **Describes.** `npx vitest run packages/server/test/intake/sources/notion-connector.test.ts` -> `Test Files 1 passed (1)`, `Tests 105 passed (105)`. Outermost: `registered`, `import_search`, `import_database`, `import_data_source`, `import_database and import_data_source`, `import_page`, `import_values`, `import_users`, `import_account`, `current_user`, `refuses`, `errors`, `secrets`, `only reading`.
- **`ids`** is a describe inside `refuses`: `isPropertyId`, `uuidOf`, and `groupsOf` with 100, 101, 300 and 301 ids of 5, 60 and 200 characters; every group is also built by the connector.
- **Per operation, through the real gate:** address as text, headers, body as text, output, empty 204 and 304. The address holds `%3AUP%3C` and no `%25`. Over 500 refused inputs, each through `callConnector`: `invalid_input`, no request, no call record. Every status of "Notion facts" is asserted twice: as `callConnector` gives it (`http_<status>`) and as the runner makes it a source code. Feature off: `connector_off` for all eight, nothing sent.
- **Table of ends:** `errors`, "every way a list can end", for each of the four lists, with every case of the brief; the `rollup` types (an unknown one too), items of a rollup with another id, and an unknown member in every answer.
- **Planted token:** in refusals (body and headers), names, ids, member names, a rollup's type and `next_cursor`: in no output, code, call record or audit row.
- **Shared lists:** `git diff --numstat`: contract test 2 added 1 removed, connector registry test 1 added.
- **Types of the test:** `tsc -p` with a temporary tsconfig over `src` and the test -> exit 0; the file was removed.
- **Phases:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0 each, before the full run, which ran them again.

Beyond the brief: a throwaway test (deleted) ran every sample input of `fakes/notion.ts`, following cursors, against this connector. All were answered, and the fake found no bad request.

## For later steps

- Outputs. Lists: `{ rows, next, capped }`, an empty 204 adds `empty: true`. `import_values` adds `item` (null for a list) and `rollup`; its empty 204 has neither. `import_database` and `import_data_source`: the vendor's object, flat. Account: `{ id, label }`.
- `groupsOf(ids)` gives `{ groups: string[][], left: string[] }`; an id goes into the first group with room, a repeated id counts once. No ids give no group, and `import_page` refuses an empty `properties`.
- `notion-ids.ts` also exports `PROPERTY_PARAMETER` (`filter_properties`).

## Finding for the orchestrator

`packages/server/src/intake/sources/run.ts` (a file of TIMPV1), `callVendor`, the object made by `failed` (lines 337 to 341): it passes on `code` and `status` only, so `result.detail` of `callConnector` is lost. The missing line there is `...(!result.ok && result.detail !== undefined && { detail: result.detail }),`, with a `detail` member on `CallOutcome` in define.ts. Until then `Retry-After` and the reason of a 429 (one of them, `public_api_request_blocked`, never ends by waiting) cannot reach a source. As the brief asks, the file's head says so and there is no `readError`.

Deviations:
- A POST also sends `Content-Type: application/json`, which the brief's header list does not name: the gate adds none, and the made-up Notion refuses a body without it.
- Stricter than the brief: only status 200 is read (a 206 or a redirect with a readable body is `bad_answer`); a 200 whose text is `null` is `bad_answer`, not the empty answer; a property named twice is refused (`invalid_ids`).
- A top-level member `error` of a database or data source is left out, since the runner reads that name as our own refusal.
- A property id with a bare `'` leaves as `%27` in the query: the gate's address parser writes it so. It decodes to the same id, and `groupsOf` counts the three characters.
- TIMPVH is not in main (`sources` is not in registry.ts), so no operation has it.
- Rule 14: no search for code was made; a connector on the house's own gate and registry is platform-specific. The small input helpers repeat those of pipedrive.ts, which does not export them and may not be changed here.

Skipped: nothing was tried against Notion, and no live check belongs to this step (TIMPVNS09, TIMPVNS10). The terms line TIMPVN-1 is not yet in `docs/HUMAN_TODO.md`; TIMPVNS10 writes it, and the head of notion.ts already refers to it.
