# Review of TADIS12a

Two serious problems found and fixed. Each new test failed on the code as it was built and passes now.

## Fixed

1. **Serious: one person got two records after a second stop.** Receipt A is stopped after "fix", hangs for 10 minutes, and receipt B of the same person is written. A's next claim saw the pause, but gave its unused id up only later, in the write step. A stop in between left A as `writing` with a fresh `updated_at`, so the repeat no longer knew of the pause and made a second record.
   - Change: `claim` gives the unused id up in the same transaction that ends the pause; `paused` is gone from the later steps.
   - Test: "the first hangs after fix, the second is written, the first is stopped again after claim / before write".
2. **Serious: a deleted person came back after a long wait.** The record was made, the receipt then waited longer than the command log keeps (14 days), the record was deleted and `origins.clean` had not run. The empty log was read as "never made": the id was given up and a new record was made, also when the binding had moved to another type.
   - Change: `wasWritten` first asks for version 1 of the record (`commandIdOf` of `@erp/records`), which a deletion leaves, then the log. The age of the command id now counts only for a found record.
   - A receipt with an old id that was never used now gives it up when it is parked. Before, it kept the id and could never expire.
   - Tests: "the made record is deleted while the receipt waits longer than the log keeps" (both bindings) and "ids that are older than the log are given up when no record was made with them".

`docs/DECISIONS.md` has two new lines. They replace what the builder's lines say about command ids older than the log for a record that was made for the lead.

## Deviations of the build, judged against Q41.1627 and Q41.1628

- Giving up an unused id after a pause: right. Step 3 alone would make two records of one person.
- Search by phone only when the lead has no e-mail: a fair reading of "`eq` on `email`, else on `phone`", and the careful one. The cost is a second record when a known person writes from a new address.
- A record already made stays the lead's when the type changes, and the reason `required` for a rule that refuses: accepted.

## Left as it is

- A found record deleted between the read of the finish and its commit, before `origins.clean`: the same as a deletion just after the finish. The store offers no lock for it.
- A run that is alive but hangs over 10 minutes in the write step can still make a second record. Q41.1627 accepts this ("one that hangs does not hold up the other"); the time limit of the TADIS12b job has to be shorter.
- "At most 10 minutes" starts again at each claim, so TADIS12b must not repeat a failing receipt for ever in under 10 minutes.
- Minor: the mark that an answer was cut (`cut` in the sealed box) is not carried from `fields_box` to `left_box`. No kept value is lost. `sealLead` in `receipts.ts` has no parameter for it.
- Open for TADIS12b: Q41.1627 wants a line in `docs/HOWTO.md` that `advertising.lead.received` comes after `record.created` and the origin.

## Also checked, nothing found

Stops and late runs at each step, two workers with old and new ids, the order of the locks, rights at each step, values in errors, events and audit rows, tenant limits, and whether the tests assert what they name. No frozen contract file and no attack case changed; no file was copied.

## Commands

- `pnpm test` on `write.test.ts` and `write-stops.test.ts`: 162 passed.
- `pnpm test packages/server/test/advertising/leads packages/server/test/origins`: 19 files, 692 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- `tadi-checks.mjs free`, `attacks TADIS12a`, `scope TADIS12a`: ok.
- Not run, as told: the full `pnpm verify` and `pnpm kpi:k1`.

Changed after the full run: `packages/server/src/advertising/leads/write.ts`, `packages/server/test/advertising/leads/write-stops.test.ts`, `docs/DECISIONS.md`
