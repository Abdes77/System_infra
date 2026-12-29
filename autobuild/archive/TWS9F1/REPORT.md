# TWS9-F1: state

29 December 2026, branch `claude/chain-f-tws9f1-a` (a copy of `chain-f-tws9f1`), `main` 5067f0a71 merged in.

## Done

- Step 1 (TWS9F1S01) and step 2 (TWS9F1S02), 25 December.
- The join with step S5a of T15D (`lifecycle/delete.ts`: one closing transaction, `endWritesUnless`) with two new tests, and
  `deletion_stuck` leaves out a deletion that waits for refunds.
- KWS20 closes, opens and deletes workspaces between any two steps (`tools/kpi/payments-closings.mjs`). Red without step 1
  (6 lost refunds) and without step 2 (14).
- Red before: with the source of both steps taken back 24 of the 44 cases of `refunds.test.ts`, `closed.test.ts` and
  `accounts.test.ts` fail.

## Under way

- The money review of commit 68ae0e23a (`autobuild/reports/TWS9F1S01.review.md`). `frozen.mjs --reviewed` waits for it alone
  (it needs the whole history: `git fetch --unshallow`).

## Next

Repair what the review finds; then once, on the final code: `pnpm verify`, `pnpm test:e2e`, K1 `--gate`, K2, KWS20 (recorded,
`KWS_STEP=TWS9F1`); the closing (archive, FINDINGS line, pull request, lane with `--chain a`, message to the chain session).
