# T15IS08 on f0f58effb, the pushed T15IS04 (25 December 2026)

`t15i-side-T15IS08.patch` applies plainly on f0f58effb. This part counts where it differs from what follows.

- **Language of the exemption text:** `loadInvoiceContext` answers `language` (`documentLanguage`), and the job hands it to the new `exemptionTextOf`. `inputFor` answers null when the buyer differs from what was loaded, so the language holds for the rows under the lock too.
- **`supply_required` never comes from the job:** it reads as the system, to which no `kind` is hidden. An emptied `supply` is read from the product's kind, and as services where nobody said. New test: "take an empty supply from the product's kind, which the job always sees". A caller to whom the kind is hidden may therefore see `supply_required` from `calculate` while the stored totals are filled; their rules decide whether they see those columns.
- The note on the reading order in `rows.ts` is T15IS04's new text.

- **Events for every row (T15D's head a36d9255c, read, not run on it):** yes. The job writes lines, tax rows and the head; `rowEvents` compares each before and after, and all its events go out with the change. `expectEventPerVersion` compares, for the head, each line and each tax row, deleted ones too, every version of the history with its `record.*` event. Tests: seven places in `recalc.test.ts`, among them a line added, changed, removed and moved to another draft. None is missing. `checkWrite` and `setRecordOwner` are not called; no write to a posted document goes past the system writes.

Results on f0f58effb with this patch, through the lock: typecheck, lint, check 0; `invoicing` with `packages/api-contract` 368 of 368; isolation files and billing matrix 587 of 587; contract 831 of 831. Not run: K1, K2, the full verify, the 1,000-line timing again (the reading and writing are unchanged).

---

# T15IS08, moved onto a95aa5541 with T15IS14 and 04 (24 December 2026)

`t15i-side-T15IS08.patch` applies plainly after T15IS04. Three `- CONTRACT` lines have the hashes of this tree (`pnpm contract:record`).

- **Batch form:** `recalc.ts` writes all lines in one `writeSystemRows` call; a line that already holds its figures is not written.
- **Range before the call:** a rate `numeric(7,4)` cannot hold is `out_of_range` on its line in `compute.ts`. Tested in `compute.test.ts` and in the job with one such line among 1,000. Our own engine already refuses a rate above 100. The amounts are held to safe integers by the computation, well inside `bigint`.
- **Midnight:** "are those of one day when midnight falls between two readings of the clock" (`recalc.test.ts`).
- **Repair, slow reads:** the pages of an invoice's lines are asked for by id descending and the answer is turned round, so the rows come by id as before. By id ascending the store's page statement ran once for every line of the workspace when the statistics of the table were older than the workspace: a one-line invoice beside 3,000 lines read 9 million rows in 1.2 s, now 6,002 rows in 2.7 ms. A sort by `createdAt` was tried first and is wrong: its cursor repeats lines. Both are findings for T15D (`finding-list-analyze.md`).
- **A line saved while the job runs is not lost.** The job locks the invoice, reads the lines again under that lock and computes from them; `writeSystemRows` locks the same rows. A save waits for the lock, and its own event starts the next run. A line saved after the reading and before the lock: "takes a line changed after it was read". New: "a line saved while the job holds the draft" and "a line whose save is under way when the job comes". The total is then old until the next run, never for good; a posting computes anew under its own lock ("is computed from its lines, whatever stood in the draft").
- **The one wrong total (450,000 for 480,000):** the test read too early; the code lost nothing. Shown by forced orders: (1) the old reading of the pages, in a database whose statistics do not know the workspace, makes tests of this file run past their time (2 of 22; the same state with the new reading: all pass). (2) A test that ran out of time leaves its queue run going, and a second `runJobsUntilIdle` beside a running job answers at once, with the old total in the table; when the first ends, the total is right. That these two came together in the one failed run is concluded from its log (an earlier test that ends with `settle` had timed out), not repeated as a whole. `settle` now lets one queue run end before the next starts; no time limit was changed.
- **Found, not repaired:** every line the job or a posting writes sends its own `record.updated`, and the job listens to it. So the first figures of an invoice of 1,000 lines start about 1,000 runs that each read the history and write nothing. In a test 200 passes of the queue did not end them. It was so before the batch form too. The answer belongs to the queue (one run per document), not to this step. The test of the 1,000 lines leaves the line events out for this reason.

1,000 lines, whole run with the 5 s limit on, measured on the tree with T15IS09, load about 2: 0.66 to 0.72 s on a table never analyzed, 0.67 to 0.71 s with statistics older than the workspace (three each); a credit note 0.80 to 1.02 s. Before the repair of the reading, the recalculation of a credit note ran past 5 s for two invoices of four on a database rebuilt minutes before.

Results on this tree, through the lock:
- typecheck, lint and check (frozen among it) exit 0; `packages/server/test/invoicing` with `packages/api-contract` 363 of 363; the isolation files (`procedures`, `jobs`, `part-15`) and the billing matrix 587 of 587; `test:contract packages/permissions/test/contract` 831 of 831.
- Not run: K1, K2, the full verify.

What follows is the hand-back of the older base; where the two differ, the above counts.

---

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
