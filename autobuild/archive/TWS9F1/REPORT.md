# TWS9-F1: report

A refund asked for before a workspace is closed is still sent, and the deletion waits for it. A finding, not a track of the
catalog. Built 25 December 2026 on `chain-f-tws9f1` (steps TWS9F1S01 and TWS9F1S02), finished 29 December on its copy
`claude/chain-f-tws9f1-a`, which replaces it.

## What was done on 29 December

- Join with step S5a of T15D (`lifecycle/delete.ts`): one closing transaction, `endWritesUnless`, asks for posted documents,
  open refunds, the documents and the rows that are kept. `deletion_stuck` leaves out a deletion that waits for refunds.
- KWS20 closes, opens and deletes workspaces between any two steps (`tools/kpi/payments-closings.mjs`), with a sixth count,
  refunds asked for and lost. Red without step 1 (6) and without step 2 (14).
- Red before: without the source of both steps 24 of 44 cases of `refunds.test.ts`, `closed.test.ts` and `accounts.test.ts` fail.
- The money review (`autobuild/reports/TWS9F1S01.review.md`): two findings to change first and three low ones repaired or said in
  the documents, the repairs checked by the same reviewer. Open and low: TWS9F1-R3, TWS9F1-R4 (`autobuild/FINDINGS.md`).

## Runs

On 7a89b6e282 (`main` 5067f0a71 merged in), four CPUs:

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 5,265 s: 142,624 passed, 86 skipped, 0 failed |
| `pnpm test:e2e` | exit 0 in 2,020 s: 234 passed |
| K1 `--gate` | 0 leaks in 4,537 cases; 155 of 155 tables, 349 of 349 procedures, 77 of 77 jobs |
| K2 `--gate` | 24,383 of 24,383 |
| KWS20 `--gate` (on 2481fad94c, the same product code) | six counts 0 in 1,000 histories and 60 workspaces, 193 kills, 39 deletions |

After the merge of `main` 3e7bada168 typecheck, lint, check and the tests of the changed packages ran again; the whole of it is
GitHub's run on the pull request.

## Not verified

Nothing ran against the real Stripe (12.TWS9-1 of `docs/HUMAN_TODO.md`). K3 to K7 were not measured: no page and no list of
records changed. NOT FROM BLOCKS: the open refunds of a closed workspace in the staff app: the staff app's pages are not made of blocks.
