# TINB4: independent review of the merge of main 44bf6a0d1 (eb2c2b8df) and the cherry-pick 13f0107a5

By an agent (Opus, high) that did not see the work, by reading only. **Verdict on e63f1b58f: FAIL**, one MUST, two SHOULD. Permission, isolation and hidden-field work of the merge is right. What was done about each point is in `TINB4mergemain2.md`, "Repairs after the review".

- **M1 (MUST).** `inbox.leads.assess` had `account: 'waits'`: it hangs on `inbox.message.stored`, which ingest goes on writing for a shut account, so open outbox rows without a bound, each keeping its day's part of the outbox for every tenant of the database (`packages/server/src/jobs/accounts.ts`, `packages/db/src/dated-parts.ts`). Main keeps `waits` for two jobs a member's request starts. `accounts.test.ts` did not see a value given at `defineJob`. Repair: `drops`.
- **S1.** `mayWait: true` on `inbox.sweep` no longer fits a sweep that also tells staff of a meeting whose message never left (`inbox/ai/reply/unsent.ts`). Not live: sleeping databases are off (TS6C-L2-2).
- **S2 (F-TINB4-mergemain-5, low).** Restore with lead work open at the restore point: diagnosis right, the proposed repair needed three corrections (a cursor before step 2 stays; only `conversations`, `fill`, `mark` and `run` are removed; a new assessment must be asked for).

Judged right: `senderProven` null under the restrictions of both sides; the month's limit as the day's; one quota question; `maySendAny`; `action` handed on in `assertMaySendAs`; `notifyAll`; the sweep leaving stored writes of a shut account; the export, `visitor_keys` included; `inbox.leads.merge` as `records`.

Checked: no path gives a caller more than either side alone; claims, leases, audit and notices of both sides kept; no user left of a removed function; migrations 3630 to 3638 and 3734 unique, additive, in order; no test case lost (counted per file against both parents), none skipped, no limit raised.

Not checked: anything by running; the import profiles were compared with their source commit only; `reply.test.ts` and `test/isolation/world.ts` read in part; F-TINB4-mergemain-2 to 4 not looked into.

## Second reading, head 54eb6efdb: **PASS** for the merge as a whole, no MUST open (by reading; the tests follow)

- M1, S1 and S2 are closed by cause. The test of M1 is real: with `waits` it fails in three ways. S2 needs no swap step, so the three corrections are not needed.
- `versionOfCommand` of `@erp/records` with `userId: null` is safe: two callers, one with a column that is never null, one asking for its own command id on its own record.
- `updateOnce` of the merge writes neither twice nor in a loop, and keeps a member's later edit: checked for two workers, a crash on either side of the write, and a restore.
- SHOULD, low: F-TINB4-mergemain-6 has a wider scope than its line said (corrected there). A merge in step 4 can wait as long as its account is shut, when a crash left the merged lead's write open: at most one open event for each such merge (F-TINB4-mergemain-7).
