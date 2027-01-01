# TAS1S04 · Review

One fault found and fixed, two gaps in the tests closed. No frozen contract file changed, by the step or by this review.

**Read first: the shared test database `erp_test` is not usable by this branch now** (see "The database" below). A red gate with `ConfigFormatError: invalid configuration` comes from that, not from this step.

## Found

1. **`send` stored something before a refusal** (medium, fixed). `checkGiven` called `fileStatus` for each file. For a scanned file that nobody has read yet, that reads it from the object store and stores the reading with an audit row and an event. So `files: [own unread, foreign]`, and an own unread file beside a colleague's turn id, wrote first and answered `NOT_FOUND` after. A slow or failing store also cost the message its time, or the request.
   - `packages/server/src/assistant/files/store.ts`: new `checkFile`, the same rule and the same refusals, but it only looks.
   - `packages/server/src/procedures/assistant.ts` uses it. Whoever gives a file to the model reads it (`ownFile`).
   - Test: the file case of `turn-procedures.test.ts` has an unread own file and a colleague's turn id. With `fileStatus` put back it fails (one audit row more).
2. **The test helper could not see that write** (medium, fixed). `countsNothing` counted audit rows of `assistant.%` and `ai.%`, not `assistantFiles.%`. It counts `assistant%` now.
3. **No case for foreign ids in `place`** (low, added). A record of another tenant and an unknown page: the model gets the ids the caller sent and no value of the record. The code was right.
4. **The contract's comment on `send` did not name `CONFLICT` `files_not_configured`** (low, added).

One line for point 1 is in `docs/DECISIONS.md`.

## Checked and found right

- Order of `send`: every other refusal comes before anything is stored or counted, except what the brief puts first (`endLeft`) and the closing of a conversation whose access changed, as the chat does.
- Foreign ids for turn, conversation and file on all four; the conversation that a turn's row names is looked for by the user's id before its history is read.
- `written` is given back only with the state `done`, and not when the access changed.
- `continue` with mode `off` or a missing key ends the turn; without room it waits; two at once give one answer.
- `AI_UNAVAILABLE` carries the reason only. The action rules are `never`, both `spend` procedures stand in `QUOTA_SITES`, the two catalogs are equal. No second implementation, nothing copied, no stub.
- Clause 5.7 of `docs/contracts/permissions.md` covers the four.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
- This step's tests with those of `assistant-files`, `model-callers`, `run`, `turns`, `rules`, `billing-stage/matrix` and `packages/api-contract`: `Tests 471 passed (471)`, 24 files, on the final code. Run with `ERP_TEST_ENV=split` (own databases `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b`), for the reason below.
- `pnpm verify` in full was not run, as the brief says. The builder's log ends with `exit 0`; it is older than the files changed here.
- **`pnpm kpi:k1 --gate` is not green after this review.** I ran it twice:
  - On `erp_test`: 50 test files could not run.
  - With `ERP_TEST_ENV=split`: `tenant procedures covered 322 of 322`, jobs 69 of 69, 1 of 4010 cases failed, 12 tables not covered. The tables are of `main`: K1 always lists the tables of `erp_test`. The failed case (`not-compared.test.ts`, "no function erp_client reaches names one of them") expects tenant functions in the platform database, and in the split layout they are in another one.
  - `autobuild/kpi.json` has the builder's figures again, so they are from before this review.
- `pnpm kpi:k2 --gate` was not run again: no permission rule changed.

## The database

While I worked, another process (started 20:43 UTC, not mine, still running at the end) ran the tests of a checkout of `main` (`scratchpad/wt-main`) against the same `erp_test`. It added 12 tables of `main` and a template in a newer format, which this branch cannot read. `erp_test` was fine before: this step's tests passed on it at 20:40. I did not stop that process and did not reset the database.

Before the gate runs: let that process end, then make `erp_test` new for this branch (drop it, `pnpm db:setup`), and run `pnpm kpi:k1 --gate`.
