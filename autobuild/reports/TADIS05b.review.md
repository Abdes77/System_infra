# Review of TADIS05b

No exported name or signature changed.

One problem found and fixed. Verify: joined run follows; `pnpm verify` and `pnpm kpi:k1` were not run here.

Changed after the full run:
- `packages/server/src/origins/clean.ts`
- `packages/server/test/origins/clean.test.ts` (one test added, none changed)
- `docs/DECISIONS.md` (one line at its end)

No frozen contract file changed. Nothing was copied from elsewhere.

## Found and fixed

1. **Medium: two erasures of one record at the same time could end in a deadlock.** `eraseOrigins` changed all receipts of a
   record in one `update`, in whatever order the table gave them. With two or more receipts, two callers (the job
   `origins.clean` beside the later erasure of a person, which the function is exported for) could each hold one receipt and wait
   for the other's. The job would be tried again; a caller's own transaction would be lost. Seen as `deadlock detected` in a
   temporary stress test, then with a test that fails every time on the old code. The receipts are now locked in the order of
   their ids first. New test: "takes the receipts of a record in the order of their ids, so two at once cannot block".

## The differences from the brief

- **`person_keys` kept for a receipt in `writing` that found an old record: right.** The claim of Q41.1627 looks for another
  receipt in `writing` with the same key; without the keys a second lead of the person would pass it and two records could be
  made. Nothing more of the person stays than the brief keeps anyway, as `fields_box` stays for the repeat. The keys go when the
  lead is written, or after 60 days, because the receipt then names no record. In `new` and `waiting` they are emptied.
- `now` as fourth argument of `eraseOrigins`: right, `done_at` needs it.
- `click_id` emptied with `fields_box`: right, it belongs to the person.
- A receipt that is not at its end and names a record is not deleted after 25 months: right, it follows from "never expires".
- `lockRecord` exported from `store.ts`: needed, else an origin being written during the deletion would stay.
- No audit row or event for a record without traces: right.

## Checked, nothing to change

- An order that brings the person back: 150 rounds (temporary test, removed) with the finish of a lead, two cleanings, an erasure
  and `origins.keep` at once. The finish won 119 times and was stopped 31 times. Each time no origin was left, no receipt named
  the record or had a `left_box`, a receipt whose record was made for it was `done`, and the same lead offered again added 0 rows.
- What stays of the person: every column of 4150 and 4151. After the cleaning of a finished receipt only the platform's own ids
  are left. A receipt that looks again keeps its answers, as the brief and role-21 say.
- `keep.ts`: periods, the order of the rules, `skip locked`, the end of `again`, no write when nothing is due. Receipts in `test`
  and `refused` hold no answers by the brief of TADIS10b, so the 60 days need not cover them.
- Tenant boundary: every statement names the tenant; foreign-ids-14 and the isolation entries prove it.
- The test files' types, with a temporary configuration (removed): no error in the files of this step. The report had left that open.
- TADI-F1 (one failed case in one K1 run): not seen in 4 runs of `jobs.test.ts`. The cause is still not known.

## For TADIS12a

- `origins.keep` can expire a receipt in `writing` that names no record between two steps of its writer. Step 3 (fix) should
  therefore write only while the state is still `writing`, not only while `record_id` is null; else a record is made for an
  expired receipt whose answers are gone.
- A record can be deleted and cleaned between step 2 (find) and step 3 (fix). The receipt then names a record that is gone, and
  step 4 clears it. When it is parked before step 4 it keeps its answers for as long as it waits, because a receipt that names a
  record never expires.

## Commands

- `pnpm test packages/server/test/origins/clean.test.ts packages/server/test/origins/keep.test.ts
  packages/server/test/isolation/jobs.test.ts`: 3 files, 100 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- `node autobuild/steps/tadi-checks.mjs free`, `attacks TADIS05b`, `scope TADIS05b`: each `ok`
