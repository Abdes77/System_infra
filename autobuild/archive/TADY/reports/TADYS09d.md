STATUS: DONE

TADYS09d: part 39 can ask how many days of a month are paid (`paidDays`), every charge keeps the moment its money was there (`ads_charges.paid_at`, migration 4108), and the share port has part 39's final text.

Verify: exit 0 in 1812 s

## Done when

1. **The named groups**: the plan's `verify-proof.mjs tests TADYS09d ...` command exits 0. It covers `paid-days.test.ts` (111 cases), `share-port.test.ts`, `charges.test.ts`, `sync.test.ts`, the whole advertising folder and the two table tests.
   - `funds readers: paidDays`: all rows of the table in contract 17.3 and every further case of the brief.
   - `funds readers: the answer stays`: each of those histories is asked again on every day until 15 February; 40 generated histories (fixed seed) are asked before and after every event. Each part fails when its histories met too few paid months or rises.
   - `charges: paid at`: through `syncInvoice` and the Stripe stand-in for first, renewal and raise, also void and after a stop.
2. **`share-port.test.ts`**: the block and the sentences of the head are pinned; `view` is called once, with the present UTC month alone, also at the turn of a year.
3. **`ads-funds-tables.test.ts`**: `paid_at` is accepted, is null on a new charge, and the columns of `adsCharges` (name, type, null, default) equal those of the table in every test tenant database.
4. **Greps**: `paidThrough|monthMedia` and `shareMonths` find nothing in the named folders. The plan's checks of the port text, of 4108 and of the size of the `charges.test.ts` change (2 lines) exit 0.
5. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The full run, made after the last source change, repeats all three.
6. **Full run**: three runs, the last one green: 60,289 passed, 48 skipped. No source file changed between or after them.

## The two failed full runs

Runs 1 and 2 (1860 s and 1840 s) each failed in one test outside this step: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", at its limit of 120 s. It passes alone (40 passed).

- **Cause**: the test deletes every test tenant closed more than 5 minutes ago, so its time grows with what earlier runs left. My many runs of single files before run 1 left a backlog.
- **Run 2 repeated it through my own mistake**: I ran `prune-test-tenants.mjs --all` less than 5 minutes after about 3,400 tenants had been closed, and it deleted 0.
- **Before run 3** I waited past the cutoff; the prune deleted 3,138 tenants. The test then took 4.7 s. Nothing in the test or its limit was changed.
- **For the next steps**: the prune only helps when its last line shows a number deleted. The test took 105.8 s of its 120 s in the run of TADYS08 as well.

## Mutations

Eight different single changes to `coverage.ts`, `charges.ts` and `sync.ts` were tried; the final tests catch all of them: equal moments not counted; void renewals counted; the order of the ids turned; the machine's clock used for `paid_at`; `paid_at` overwritten in `countVoid`; `paid_at` skipped after a stop; a paid `first` of the old order counted; a void renewal of the old order counted. The last one was **not** caught at first; the case "a renewal of the order before, paid after the new first was made" was added for it.

## For the review

- `paid_at` has two writers only: `applyPaid` (`paidAt ?? now`) and `countVoid`, before its first return (only when null). `now` is that of the change.
- `set-budget.ts` is unchanged: `PAID_FOR` is still used there by `paidBudgets`.
- The generated histories and the void cases of the `paidDays` table set `paid_at` on a void charge by a test helper; that `countVoid` does the same is proven in `charges: paid at`.
- What still held of `coverage.test.ts` moved to `paid-days.test.ts`; the file is gone. Its case "a raise counts" is now the opposite, by contract 17.3.
- Migration 4108 was applied to `erp_dev` and `erp_test` and not edited afterwards.

Deviations:

- "The answer for a month stays after it" does not hold for a tenant that has only money from staff: contract 17.3 rule 2 counts that for the present month alone, so it is 0 afterwards. Tested inside the month.
- The comparison of the schema with the table is a new case in `ads-funds-tables.test.ts`: "Done when" asks for it there, "Owns" names only the good values and the defaults.
- `paidDays` reads the funding row, the charges and the staff money in one statement of its own.
- Git: I once ran `git rm --cached` and `git reset` on `coverage.test.ts` alone, which rule 10 leaves to the orchestrator. The index was back as before at once; no commit or other file was touched.

Rule 14: nothing generic was built, so no search was made. Used: `daysIn` and `monthOf` of `amounts.ts`, `fast-check`, `drizzle-orm`'s `getTableConfig`, the track's Stripe stand-in. The choices are in `docs/DECISIONS.md`, section "Final build, track TADY", lines `TADYS09d`.

UI deferred: none. Skipped: none; no live check belongs to this step.
