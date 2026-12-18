# TEVLS01 review

Reviewed only the step's own changes: `git diff ca1945c 7b672a28e7c26817d0ac7b9717dabfcdf4bed7f6`, 24 files. The merge of origin/main (TVSP) is not part of this review.

## Problems found and changes

1. **Minor (test gap): `failureMessage` was only tested on an `APICallError`.**
   - The brief says `failureMessage` must never carry request content.
   - A `RetryError` holds the failed calls and their request bodies. A `NoObjectGeneratedError` holds the text the model wrote. Neither case had a test.
   - The code was already correct: it keeps only the error's name and message.
   - The earlier review added one test to `packages/ai-evals/test/ports.test.ts`: "keeps neither the request of a retried call nor the text of a failed structured answer".
   - I checked that change again: it builds both errors with their AI SDK constructors, uses no network, and asserts that neither the prompt text nor the model's text leaks. It is sound and I kept it.
   - No product code changed.

2. **Repair of the earlier review's gate failure.**
   - The earlier review's `pnpm verify` was cut off by the gate's 900 s limit (931.6 s). It did not fail.
   - The owner raised the limit to 1,000 s. The orchestrator made that edit in `autobuild/plan.json` and `docs/DECISIONS.md`, and I left both as they are.
   - No test or product code was changed to make the run faster.

## What I checked (no other changes needed)

- **Pure package:**
  - The package imports only relative paths, `ai`, `zod` and `zod` types. There is no `@erp/server`, `@erp/db` or network import, and no model is called anywhere.
  - `.dependency-cruiser.cjs` allows only `print` subpath `html` and lists the package in `serverOnly`.
  - `tools/checks/layout.mjs` lists `ai-evals`.
  - Both import fixtures fail as expected in the selftest.
- **Ports:**
  - The `ModelPort` fields match `AskModelInput` and `ModelTurn` of model.ts. A type test shows an `askModel`-shaped function can be assigned to `turn` with no wrapper.
  - `fixedClock` refuses an invalid start.
  - `scriptedModel` throws when no turn is left and honours an aborted signal.
  - `scriptedBot` copies the conversation it receives.
- **Errors:**
  - `failureClass` maps every class the brief lists.
  - `failureMessage` drops the request body, response body and headers of `APICallError`.
- **Types:** `types.ts` and `simulate/transcript.ts` are domain-free and have the names the brief asks for.
- **Rules 14 and 15:**
  - The DECISIONS lines are there: `grep -c '^- TEVLS01:'` gives 5. Each of the two quoted phrases greps 1.
  - `THIRD_PARTY.md` has a row for each of the 5 ported files, with source and branch, the commit and "owner's own code". The ported files keep their source header.
  - `src/ports.ts`, `src/testing/demo.ts` and the index files are new code.
  - Nothing is copied from n8n or from the projects of SPEC section 4.
  - The package has no copy of `askModel` or retries of its own, so there is no duplicate implementation.
- **Out of scope:** no screen, no feature key, no migration, and nothing touches tenant isolation, sign-in or permissions.
- **Frozen contract files:** the step changed none (no file under `packages/*/test/contract/**` or `docs/contracts/**`).

## Commands run

- `pnpm --filter @erp/ai-evals typecheck`: no errors.
- `pnpm test packages/ai-evals/test/imports.test.ts packages/ai-evals/test/ports.test.ts`: `Test Files 2 passed (2)`, `Tests 24 passed (24)`.
- First full `pnpm verify`: exit 1 after 896 s. One test failed, outside this step:
  - The test: `packages/server/test/connectors/call.test.ts`, "takes an exclusive lock on the connection and call tables while the server answers" (from T08ES15).
  - The error: Postgres deadlock `40P01` instead of `free`. The test takes an exclusive table lock on the shared database while other test files run.
  - This step's package does not use the database.
  - Run alone 3 times, the file passed every time (`Tests 22 passed (22)`). It is a timing-dependent test, not a regression, and I did not change it.
- Second full `pnpm verify`:
  - `selftest: imports/ai-evals-db fails as expected`
  - `selftest: imports/ai-evals-server fails as expected`
  - `Test Files 890 passed | 17 skipped (907)`
  - `verify: ok in 905.7 s`, `EXIT 0`

The run fits under the 1,000 s limit, but with less than 100 s to spare.
