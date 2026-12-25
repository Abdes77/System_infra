# T15IS07

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

- The old draft, without a change: a stand-in, so that the later steps have a base. The built T15IS07 takes its place (its `gap-free.test.ts` differs from this one; `post.test.ts` and `post-latency.test.ts` were the same when compared).
- Tests: typecheck 0; `packages/server/test/invoicing` 353 passed, 1 skipped (KINV1's measured run).

---


## On merge 5 (e761fbe15, 25 December 2026)

This section counts where it differs from what follows. Applies after the T15IS06 patch of the same day.

- **What changed:** nothing. The patch applied without a conflict; its places in `docs/KPI_LOG.md`, `.env.example` and `autobuild/FABLE_OWED.md` are at the end of main's text.
- **Looked at for silent faults:** main now answers a save held up by the workspace's locks with `TENANT_BUSY` (503). The proof still sees named codes only, and 500 for the cut connection alone; no posting of the 200 was held up. The check `env-example` knows `ERP_KINV`.
- **Tests** (port 5438, through the lock): typecheck, lint, check 0. `gap-free.test.ts` three times in a row 1 of 1. `packages/server/test/invoicing` with `packages/api-contract/` 578 passed, 1 skipped (the measured run of KINV1, by its own switch).
- **KINV1 as an indication** (not alone: other work ran on the machine): p95=236 max=270 n=100. The row in `docs/KPI_LOG.md` is the older reading (315 ms, tree f0f58effb).
- **For the builder:** `t15i-checks.mjs kinv T15IS07` runs alone and was not run here. When its value differs, the three KPI rows are the place.
- **Open:** the planted faults were not planted again on this base; K1, K2 and the full verify were not run.

---

**Moved onto 9874eea6a, the pushed T15IS08, without a change of content. Run on that base: typecheck, lint, check 0; `invoicing` with `packages/api-contract` 441 passed, one skipped; isolation files 586 of 586. The three gap-free runs in a row, KINV1 and the planted faults are of the tree before (f0f58effb).**

# T15IS07: gap-free numbers, latency, balance (25 December 2026)

`t15i-side-T15IS07.patch` applies plainly after T15IS06; base f0f58effb. Tests, three rows of `docs/KPI_LOG.md` and the row of `autobuild/FABLE_OWED.md`; no product code. Lines: `side-T15IS07.lines`.

- **`gap-free.test.ts` (KD2, KINV3).** 200 drafts of one company posted at once through the procedure, 20 refused, by six causes in turn: closed period, a line without a price, stale version, no right; after the number was taken: a fault, and the connection ended with `pg_terminate_backend`. The 180 numbers are 1 to 180, the counter stands on 181, no refused draft has a number, three of them posted later take 181, 182, 183, and the company beside it is untouched.
- **One difference from the brief, for the reviewer.** The brief wants no 500. A connection ended inside the transaction answers 500 by the platform's rule (design part 31, 2.10: nobody can say that trying again is safe). The test expects exactly that for this cause and a named code for every other.
- The template requires a price, so the test takes it away beneath the store.
- **`post-latency.test.ts` (KI1, KINV1).** p95 315 ms, max 436 ms over 100 postings of 50 lines: the 800 ms are met. Run by `kinv`, alone among the suites; the machine's load was about 4. The time is never asserted.
- **KI2, KINV2.** "30 generated invoices" in `post.test.ts`: four currencies, up to 12 lines, discounts, codes S25, S12, S6 and E, buyers at home only, so rule 4 changes nothing. Each is held to the balance check and taken by `invoiceEntry` of `@erp/ledger`.

Results: gap-free 3 times in a row 1 of 1; latency without `ERP_KINV` passed; `post.test.ts` 54 of 54; typecheck and lint 0; `balance` 0. On the last state: typecheck, lint, check 0; isolation files 586 of 586. `invoicing` with `packages/api-contract` 424 of 426 beside heavy work of others: two tests of T15IS08's `recalc.test.ts` passed their 5 s limit (they save and drain the queue three times). They have the 30 s of their neighbours now, in the patch of T15IS08.

Planted faults: both turned `gap-free.test.ts` red and were taken back. Number taken on a connection of its own: six gaps among the 180, one for each posting refused after the number. A refusal that keeps the number: three gaps.
