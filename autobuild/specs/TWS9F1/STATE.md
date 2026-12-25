# TWS9-F1: state

25 December 2026, branch `chain-f-tws9f1`. Base: main c235e15c79 (T15D and TAS8, merged as 18c65feb4e).

## Done

- Step 1 (TWS9F1S01): a closed workspace settles its payments.
- Step 2 (TWS9F1S02): a deletion waits for open refunds in `check` and once more in the closing transaction; alert
  `deletion_refunds` after 30 days; `payments.refunds.open` and `.cancel` with the staff page; the rows of kept tables are
  compared in the closing transaction. Texts, RUNBOOK, HUMAN_TODO, ARCHITECTURE, THREAT_MODEL, DECISIONS.

## Open

- KWS20: no history yet in which a workspace is closed, opened again or deleted between two steps (`tools/kpi/payments.mjs`).
  It needs tenants of their own (its 25 are shared by all histories) and a process that runs the deletion.
- The money review (`autobuild/reports/TWS9F1S01.review.md`), one for both steps. `frozen.mjs --reviewed` is red until then.
- Join onto S5a of T15D (`lifecycle/delete.ts`): `deletion_refunds` can be folded into its `deletion_stuck`; the comparison
  of kept rows stands beside its comparison of documents in the closing transaction.
- `pnpm verify` and the browser suites did not run on this tree.

## Next step

The KWS20 histories, or the review first; then join S5a.

## Checks

CHECKS_HERE
