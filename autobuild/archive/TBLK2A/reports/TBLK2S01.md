STATUS: DONE

# TBLK2S01 · The shape of a view

Shell: shellKb 342.57 before, 342.55 after (`pnpm bundle:report`). The files' raw sizes are the same: 1,126,169 bytes in 29 files of the shell and 4,725,911 bytes in 150 lazy files, before and after. The gzip figure moved by up to 0.03 kB between builds. No text of this step is in `apps/client/dist/assets`.

## Done when

1. **packages/api-contract/test/views.test.ts**: `pnpm test packages/api-contract packages/module-registry`: `Test Files 20 passed (20)`, `Tests 614 passed (614)`.
   - Both kinds, input and output, with a type test of what may be left out.
   - Every refusal is compared by `path` and `code`: unknown member, unknown param (also `__proto__`), wrong type, missing required param, a map, a date or a big integer as `params`, `filter`, `sort`, `limit` and `cursor`.
   - 131,072 bytes of `params` pass and one more is `params too_large`, with letters of one, two and three bytes.
   - The three sets are one for the product (all empty today) and in a fixture. A name missing among the names, in the contract or on the server fails. So does a procedure that changes something, one in the public API, one of another spec's shape, and a handler of another procedure.
2. **The router answers `VALIDATION` without the handler**: `packages/server/test/module-views/inputs.test.ts`, on a fixture router over HTTP (422, `{ path, code }`) and by a direct call as the assistant makes it. Every other error stays as it was.
3. **The helper `viewInput`**: the same file, for a view with and without an id among its params.
4. **The suites of today**
   - `pnpm test packages/server/test/module-views packages/server/test/billing-stage packages/server/test/assistant/rules.test.ts`: `Test Files 9 passed (9)`, `Tests 185 passed (185)`.
   - `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`: `Test Files 3 passed (3)`, `Tests 1298 passed (1298)`. The brief says four `isolation/procedures*.test.ts`; there are three in the tree, and all ran.
   - `pnpm check:contract`: `contract ok: 14 exports in range, 1010 procedures compared`. `pnpm check:imports`: `imports ok: 9100 files, 50556 imports`.
5. **No kB for the client**: the line `Shell:` above.
6. Also run: 98 test files found by a search for tests that list the contract, the handlers, the assistant's rows or the isolation inputs (`Tests 4050 passed (4050)`), and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each with exit 0. Lint prints 61 warnings and 45 infos for the whole repository; I did not compare that number with the one before. `pnpm verify` was not run, as the brief says.

## What was built

- `viewProcedure(meta, spec)` in `packages/api-contract/src/meta.ts`; `viewSchemas(spec)`, the types and the limits in `src/schemas/views.ts`; the group `views = {}`.
- `viewRouter(group)` in `packages/server/src/module-views/input.ts`. The server's group `views` is made with it, so a view added there answers a refused input with `VALIDATION`.
- `packages/server/src/assistant/rules/views.ts` without a row, `packages/server/test/isolation-inputs/views.ts` without an entry, `packages/server/test/module-views/inputs.ts`, and the list of reads in `matrix.test.ts` filled from the names of `MODULE_PARTS`.

The contract and the tests of today take the empty group. `views` stands before `billing` in the contract, because `json.test.ts` names the last group.

## For the next steps

- **S02**: `module-views/index.ts` can export `input.ts`. The contract already refuses more than two sort columns (`sort`, `too_big`) and a filter over 100 levels (`filter`, `filter_too_complex`), before `readQuery` runs. The stricter limits are still S02's.
- **S02 to S06**: a param left out is null in the handler. `limit` is undefined when nobody named it; `VIEW_LIMIT_DEFAULT` is 25.
- **S03, S04, S05**: `contract.test.ts` compares the contract with the table in section 10 of `docs/ARCHITECTURE.md`. A new view needs its row there (group `views`), or that test is red. The briefs do not name this place.
- **S06**: `viewSchemas` and `viewRouter` are made for the staff twin too.

## Deviations:

- New files outside "Owns": `packages/api-contract/src/schemas/views.ts` (with its line in `schemas/index.ts`), so that the staff twin uses the same shape, and `packages/server/src/module-views/input.ts`, because oRPC by itself answers `BAD_REQUEST` and not `VALIDATION`.
- `viewProcedure` also refuses `scope`, checks the refused members at run time too, and gives a finished procedure instead of a builder.
- `viewInput` throws for a view that takes params when nobody named them, so that no id is left out of the attack cases unseen.
- A filter nested over 100 levels is refused before its schema reads it: `exprSchema` ends the stack at 2,000 levels (500 levels still pass). `records.list` has the same weakness today; it was not touched.
- The tests of `packages/api-contract` import `f`, the fixtures of the registry and the server's group by relative path, so that no further dependency is added.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made. `zod` and `@orpc/*`, both installed, are used.

Skipped: none.
