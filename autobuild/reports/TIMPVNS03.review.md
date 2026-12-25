No changes needed.

One small gap was found and left (below). No file of the step was changed, so the builder's full run still counts: `gate.mjs proof TIMPVNS03 TIMPVNS02 ...` exits 0. I did not repeat the full `pnpm verify`.

## Left as it is

- **Low, a comment.** The head of `packages/server/src/connectors/types/notion.ts` should repeat "Not stated" of TIMPVNS01. Two of its points are missing: whether the budget of a public connection counts per installed workspace, and whether `time_zone` is ever filled. Neither changes what the connector does: it paces nothing and hands rows on unread. `gate.mjs` lists the file as shared, so two comment lines would cost another full run of about 65 minutes. The next step that edits the file and owes a full run anyway should add them.

## What was checked

- **Requests that can leave.** A throwaway fuzz test (deleted) built 400,000 texts from dots, slashes, `%2e`, `%2f`, `%5c`, braces, control characters, `&`, `#` and the like, and gave each as a property id, a property list and a cursor. 60,020 were accepted as a property id. Every request built had the one fixed path, no fragment, only the expected query names, and the text unchanged. No mismatch was found; the test itself went over vitest's 5 s limit (5.4 s) after all rounds were done. Times, sizes, unknown and inherited members were checked by reading and by the step's refusal table.
- **Secrets.** The placeholder stands in one header only. Neither a cursor nor a property id can hold `{{secret:...}}`. The answer is cleaned before the operation reads it.
- **Answers.** Compared with the brief: ends of a list, `capped`, rollups and their items, ids compared, empty 204 and 304, members nobody asked about, refusals by status. Leaving out a member `error` of a database or data source is right: `callVendor` in run.ts reads that name as our refusal.
- **Honest tests.** Twelve faults put into the two source files one at a time (the `://` guard, `archive_status`, the id checks, the rollup exception, the capped search, status 200 only, repeated ids, cursor encoding, a reason beside `complete`, control characters, `..`, the count of `'`) each made tests fail. Both files were restored and `git status` shows them unchanged.
- **Head against the terms.** Clauses 3.1(l), 3.1(c) and 3.1(h), the date, the cursor guard against the vendor's advice, "nothing was tried" and TIMPVN-1 are there. TIMPVN-1 is not in `docs/HUMAN_TODO.md` yet; TIMPVNS10 writes it.
- **Builder's finding on run.ts** is right: `failed` in `callVendor` passes on code and status only, so `detail` is lost. It stays with the orchestrator.
- **Deviations** in the builder's report are sound, the added `Content-Type` among them. No protected path was changed, nothing was copied from elsewhere, and `THIRD_PARTY.md` needs no row.
- **Commands.** All of the step's checks in `autobuild/plan.json` exit 0: the three test files (105 tests in the step's own), the type check of the test, the line counts of the two shared tests, the words of the head, files outside the track, typecheck with lint, check, and the proof of the full run.

## Contract file changed by the step

- `packages/api-contract/test/contract.test.ts`: the key `intake.notion` in the list and in the long title, 2 lines added and 1 removed, with its line in `docs/DECISIONS.md`. Nothing under `packages/*/test/contract/**` or `docs/contracts/**` changed.
