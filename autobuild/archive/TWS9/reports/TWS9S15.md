STATUS: DONE

# TWS9S15: KWS20, the new kinds of history

Verify: exit 0 in 1486 s

Found: none. No fault of the product showed: three dry runs of 1,000 (seeds 77, 490070 and 77 again) and the dry runs of 150 on the unchanged product since the harness was finished gave 0 for all five counts. These are no recorded readings.

Time: 1,000 histories took 355 and 424 s in TWS9S08 and 362 s here before the change (seed 77); now 189, 177 and 196 s (seeds 77, 490070, 77; the last on the final code). 150 histories: about 152 s before, 57 s now.

The verify began after the last change of a file; its log is `.tmp/tws9/verify-TWS9S15.log`.

## Done when

| Item | Command and result |
| --- | --- |
| each new rule from hand-made books and rows, found when broken and silent when right; too little of a new kind records nothing | `pnpm test tools/kpi/test/payments.test.ts`: 53 passed (34 before) |
| 150 histories, every kind and kill met | `node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate`: exit 0, `never met: nothing`, all counts 0 (seed 792995) |
| 1,000 reach the end | the same with `--histories 1000 --seed 77`: exit 0, `never met: nothing`, all counts 0; 196 kills, 97 waited, 196 differed (75 accepted), 366 with a refund or dispute made in Stripe, 81 refunds failed later |
| autobuild/kpi.json, docs/KPI_LOG.md unchanged | same md5 before and after |
| the four faults found | next section |
| nothing left, also after SIGINT | SIGINT after 1, 5 and 20 s and SIGTERM after 40 s: exit 1 each, no process, no database `erp_payments_kpi`, no folder; the same after the normal runs |
| gate commands | `tws9-par.sh` with typecheck, lint, check and the run of 150: four times `ok` |

`typecheck` does not cover `tools/`; a separate `tsc` over the worker and the test showed no error in them.

## Faults put in

In copies outside the working tree, 150 histories each.

| Fault | Seed | Result |
| --- | --- | --- |
| the refunded sum counted up by our own refunds | 41 | `wrongState` 73, `effectWithoutPayment` 9, `refundedBeyond` 7 |
| a differing sum counted as paid | 42 | `effectWithoutPayment` 68, `wrongState` 20 |
| the order of looks not kept | 43 | `effectWithoutPayment` 4 (`disputed lost, open, lost`) |
| a look that failed counted as a later one | 44 | `wrongState` 1 |

The third was missed by the first run (seed 13, 0): the one history that could show it had its process killed for another history. I changed the harness, not the reading: such a process gets no other request, the history tries again, and random disputes draw it too. The next runs counted 1, 3 and 4. The fourth rests on one history in a run of 150 and about 8 in 1,000.

Four of the five faults of TWS9S08 were put in again, because the harness was rebuilt:

- the daily job compares nothing: found (`wrongState` 5, seed 33).
- a refund sent again without looking: 0 in the first run (seed 32). Killed refunds now lose their events more often and their command comes again; then `refundedBeyond` 1 and `wrongState` 1 (seed 35).
- the look before a refund not stored: the first run broke off without a reading, because my fault also hit `acceptPayment`; confined to refunds it gave 0 (seed 34). The story "by hand in parts" now asks for more than is left; then `refundedBeyond` 5.
- `paid` written in a second change: `paidWithoutEffect` 12 (seed 31). My version also dropped the other effects, so its `wrongState` 60 says nothing.

The fifth, the payment looked for in every tenant, was not repeated; `foreignAccount` did not change. These runs came before the last small changes of the harness (sending a killed request of a story again, counting what happened).

## Where the time went

- Child processes: about 2 s of start each through `tsx`, about 200 in a run. They are bundled once now, and start in under 1 s.
- Waits for nothing: runs of a killed worker (30 s), pointers of a killed dispatcher (60 s), the 10 s loop of the schedules. The harness makes the first two old and asks for the third at once.
- `forgetKeys()` stopped all lanes for each repeated refund; those commands now come together at the end of the histories.
- 24 histories at once, before 12.

Tests changed: (tools/kpi/test/payments.test.ts; none removed)

- The hand-made rows and books got the new fields. The runs that wait, differ, expire or have a dispute now also hold the effect of that, as Q45.905 wants each told once.
- "no money, less money or money in another currency": `wrongState` 3, before 2, because nobody was told that the sum differs (Q45.905).
- The helper `refund` leaves failed refunds out of the total (Q45.905, `refund.failed`).

Deviations:

- The event of an access that was taken away comes at once or later, never not at all: without it the product keeps asking on purpose (DECISIONS, TWS9S13).
- A recording run also records nothing when one kind of history never happened.
- Two refunds at the stand-in for one row are wrong only while both live, as the brief says; before, also when one had failed.
- `acceptPayment` has no procedure yet, so the harness calls the function in the app's process.
- The clock moves two more columns (`created_at` of the refunds, `updated_at` of the accounts).
- The reasons are in docs/DECISIONS.md, ten lines `TWS9S15`.

For the reviewer, what is not judged: refunds by hand after our look; lookups for forged events on their own account; a refund under way when the access was taken away (only on an account the books show as revoked, with `account_closed`); a `waiting` that was never told because the first look came after the money. When a dispute had to be tried again, a wrong order of looks can hide behind the second dispute.

Search for existing code (rule 14): none, the harness is specific to this product. It uses the installed `esbuild`, as tools/build/functions.mjs does.

Left over: the copies with the planted faults are still in the session's scratch folder, outside the repository. A command that would have removed such folders was refused, and I did not try again.

Skipped: nothing. No live check belongs to this step.
