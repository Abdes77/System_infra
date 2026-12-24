# T15IS08, the job invoicing.recalc: hand-back of the side agent (24 December 2026)

- Patch `t15i-side-T15IS08.patch`, lines `side-T15IS08.lines` (three `- CONTRACT` lines among them: `docs/contracts/permissions.md` 6.1 and 6.2, and the two files under `packages/permissions/test/contract/`).
- Base: rehearsal of merge 2b with T15D at 84c4da573, whose code is that of the reviewed 20fa276b6; then T15IS01b, 14, 04 and the review repairs of the track branch.
- **Apply it before the patch of T15IS06.** `events.ts`, `rows.ts`, `inputFor` in `load.ts` and the document helpers of `support.ts` are here and T15IS06 uses them, although the plan has 06 first. The hashes of the contract lines follow this order too.

## Results

- `recalc.test.ts`: 20 of 20, alone and together with `post.test.ts`. In a longer run beside other work "follow a line that is added, changed and removed" passed 5 s once (2.3 s on a quiet machine). It and "ten lines at once" run several jobs one after the other and have an explicit limit of 30 s; the neighbour with many rounds had 60 s from the start. New tests of this step, no old limit was changed; the reviewer should look at it.
- The isolation entry of the job (`isolation/jobs.test.ts`), `test:contract packages/permissions/test/contract` (831), typecheck, lint and check: passed on the final tree with T15IS06 on top, not on this patch alone.
- Not run: K1 (the brief asks for it), K2, K4, K6, the full verify.

## 1,000 lines

Whole run of the job, on the shared machine with a load of about 5, limit switched off for the measurement: 200 lines 3.1 and 5.1 s, 1,000 lines 8.8, 9.4, 15.4 and 16.4 s; again with nothing to write 0.1 to 2.1 s. A worker's limit is 30 s, so it fits, by half in the worst reading. In the tests (10 s) or a process with 5 s it does not. The time is the write per line; see T15IS06 for the batch function.

## Tax point

The context is asked for in one place, `sellerOf` (called by `loadInvoiceContext`) in `packages/server/src/invoicing/load.ts`: `taxContextFor(db, entity, taxPointOf(header, today))`. Under the lock `inputFor` (same file) compares `taxPointOf` of the locked header with that of the read one, with the same `today`; another day starts the run again. `compute.ts` takes the engine's `taxPoint` from the same `taxPointOf` and the same `today`. A line reaches the engine in one place, `compute.ts` (`input.engine.compute`). The job has no copy of either.

## To know

- A draft with any issue, also a total below 0, has no totals and no tax rows. Drafts of credit notes have none until T15IS09.
- Products are not compared again under the lock (the brief names header, lines and customer): a product changed in between starts its own work only with the next save of the invoice.
- A run after a person's look at the draft raises the version of the header, so their posting is `stale_version`.

## 24 December 2026, 08:45 UTC: patch made again
On cef9c4545 in the order 01b, 01b-number, 14, 05c, 04, 08, 06 (the older one: `.patch.old`). It applied without a conflict; its changed lines are the same. Typecheck, lint and frozen exit 0 and `packages/server/test/invoicing` 287 passed, with 06 on top.
