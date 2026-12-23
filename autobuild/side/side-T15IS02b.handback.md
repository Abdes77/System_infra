Both parts are finished: merge 2a is rehearsed and committed locally, and T15IS02b is built and tested as a patch. Nothing was pushed.

# Merge 2a

**Commit merged:** `3b1fec3e13acd47908c41035ef7733df23c4ce55` ("T15DS02: review"), the one NEEDS.md names. The local merge is `8bc514318` in `t15i-side-02a`, on top of `42c3ce1c8`.

**It does not bring T14N or T14F**, although the task said so. Neither is in this commit, nor in T15D's head `69fa083e2`. As NEEDS.md says, they come with 2b. T15IS02b does not need them.

**Conflicts: 13.** Four are run files under `autobuild`. The other nine are `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/contracts/tenancy.md`, `tools/contract-frozen.json`, `packages/db/src/{schema/tenant,tenant-tables}.ts` and `packages/db/test/{tenant-rows.ts,tenant-tables.test.ts,client-role.extras.json}`. All are resolved by script. I repeated the script in a clean clone; the result differed only in the CONTRACT line, which is appended by hand.

**Checks on the merge:**

| Check | Result |
| --- | --- |
| typecheck, lint, check | exit 0 each |
| `frozen.mjs`, also with `--reviewed` | ok |
| `packages/{db,api-contract,config}`, `tools/{checks,contract}` | 4,833 tests passed |
| `packages/server-admin` | 1,226 passed, 7 live tests skipped |
| `packages/server/test/{invoicing,finance,isolation,isolation-jobs,packs,money}` | 3,335 passed |

**What to watch in the real merge:**
- **`tenant-tables.test.ts`:** both sides wrote 39 `keep` tables, but for different tables. The right number is 40, and 38 without the feed.
- **`schema/tenant.ts`:** it must not be resolved line by line.
- **CONTRACT merge line:** `contract:record` prints one line that must be appended while the merge is open. The hand-back has it.
- **Order:** merge 1 and T15IS05b must be in the tree first, or `resolve.py` stops.
- **`kpi.json`:** `repeat.sh` takes theirs if it conflicts, as NEEDS.md says. It did not conflict here, so that branch never ran.
- **K1:** measure it soon after. There are five more tenant tables, and T15K last read 235.4 s of 240 s.

# T15IS02b

Migration 1520 creates the table, revokes DELETE and adds the two triggers. It is applied on port 5434 only and was not edited after that. The step is staged but not committed in the worktree.

**Files changed:**
- `packages/db/migrations/tenant/1520_invoicing_payments.sql` (new)
- `packages/db/test/invoicing-payments-table.test.ts` (new, 33 tests)
- `packages/db/src/schema/tenant.ts` and `packages/db/src/tenant-tables.ts` (kind `guard`)
- `packages/db/test/tenant-rows.ts`: the factory brings its own legal entity, because the period guard looks for one
- `packages/db/test/tenant-tables.test.ts` (six `guard` tables) and `packages/db/test/client-role.extras.json`
- `docs/contracts/tenancy.md` §1.4 and `tools/contract-frozen.json`

**Tests on the final code:**

| Check | Result |
| --- | --- |
| `pnpm db:migrate` twice, then `--target test` | 1 file, 0 files, 1 file applied |
| typecheck, lint, check | exit 0 each |
| `pnpm test packages/db` | exit 0; 115 files, 3,185 tests |

**Tests run before the last edit, which touched only the new test file:**

| Check | Result |
| --- | --- |
| The new file, alone, twice in a row | 33 of 33 both times |
| `pnpm test:contract packages/db/test/contract` | exit 0 |
| server-admin restore and export-delete; server isolation, isolation-jobs, invoicing, finance | exit 0; 78 files, 3,087 tests |

I also attacked the table with `psql` as `erp_client` and `erp_admin`, with `erp.document_write` on, in a scratch database that is now dropped. Every attack was refused: change, upsert, merge, delete, truncate, un-void, second void, moving a row to another tenant, switching the tenant mid-statement, and shadow tables.

**Two mistakes in my own test, both fixed:**
- The race case polled `pg_stat_activity`, which a transaction reads only once. It now reads `pg_locks`.
- The `merge` case matched every row in the table and failed in the first full `packages/db` run. PostgreSQL itself answers `42501` when a merge matches another tenant's row, so nothing leaks. The case now matches by key.

**What the report must say.** Line 1 is `STATUS: DONE`. The gate looks for these two lines, and only the main checkout can fill them:
```
Verify: exit 0 in <n> s
K1 seconds: <n>
```
- As an `integrate` step it also needs `Plan changes needed:`. I found none.
- `Deviations:` the check on `voided_by`, an addition to design 3.3 (second line below).
- The review report must name `docs/contracts/tenancy.md` by its full path and end with `Open: <note>` or `Open: none`.
- `checks needs T15IS02b` also asks for this line, after the merge review:
```
- T15I merge2a: origin/claude/final-build-t15d 3b1fec3e1 merged; T15DS01, T15DS02.
```

Lines to append:
```
- T15IS02b: `invoicing_payment_change` refuses every update of a voided payment, also one that writes the same values again, so a second void is never taken for a success. Every column but the three `void*` ones is fixed, one added later and named nowhere included; rows are compared as text, as T15D's guards do (T15DS01).
- T15IS02b: one addition to design 3.3: the check `invoicing_payments_void_check` also refuses `voided_by` without `voided_at`. Else the person of a void could be written on a payment that counts, which neither the trigger (it may change) nor the pair of time and reason would refuse. A void without a person stays possible: the system has none.
- T15IS02b: the two triggers are named so that `invoicing_payments_change` runs before `invoicing_payments_period`: a forbidden change is `PAYMENT_CHANGE` on every day and waits for no lock of the legal entity; an insert and a void are judged by the period alone.
- T15IS02b: `tenant.invoicing_payments` has the restore kind `guard`, as the invoices (T15DS02), with the same known limit: a payment added or voided after the restore point refuses the restore of the tenant. It has no foreign key to the invoice or the legal entity; T15IS10 checks the document, the guard finds the entity.
- CONTRACT 2026-12-23 | file: `docs/contracts/tenancy.md` | sha256: 131bb976d307b95bad8938056d829394ee16f5789cedd726e46b516b116ec054 | clause: tenancy.md §1.4: `tenant.invoicing_payments` has `SELECT, INSERT, UPDATE` only | reason: a payment is voided, never deleted (docs/design/part-15.md 3.3, Q15.62; migration 1520, T15IS02b) | review: autobuild/reports/T15IS02b.review.md
```

**Not run:** full verify, K1, K2, K4, K6 and the browser suites. The CONTRACT hash holds only if the real merge gives the same `tenancy.md`; if `frozen.mjs` complains, run `pnpm contract:record` again.

**For T15IS10:**
- An app role can insert a payment that is already voided; the design does not forbid it.
- A payment without a day, or for an entity the tenant does not have, answers `PERIOD_LOCKED`.

**One slip outside the worktree:** I ran an unneeded `chmod a+x` on `/tmp/claude-0` and `/tmp/claude-0/s`. Both are at 700 again. I had not noted the old mode of `/tmp/claude-0/s`; 700 is inferred from the folders beside it.

# Files

Everything is in `/tmp/claude-0/s/794011199913/scratchpad/`:
- `/tmp/claude-0/s/794011199913/scratchpad/side-MERGE2A.handback.md`
- `/tmp/claude-0/s/794011199913/scratchpad/merge2a/repeat.sh`
- `/tmp/claude-0/s/794011199913/scratchpad/merge2a/resolve.py`
- `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS02b.patch` (`git apply --check -R` passes)
- `/tmp/claude-0/s/794011199913/scratchpad/side-T15IS02b.lines`