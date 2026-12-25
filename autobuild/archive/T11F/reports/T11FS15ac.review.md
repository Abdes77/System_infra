# T11FS15ac: independent review

**One serious fault in the new copy code, fixed. The verdict `missed` is right, but the miss is more frequent
than the builder's report says: on the reviewed code 3 of 8 readings met KL5, not 6 of 8.**

Reviewed: 97b2eee15..02c858823.

## Problems found

### 1. A tick that stood still past its lease could damage the next holder's file (serious, fixed)

- The repair left out the save before a tenant's new file. That save was also the lease check before the first
  write to the store. The new rest between two pages added a second place where a tick can stand still.
- If a tick was stopped there for over 60 s and another took the run, the first one then emptied the pending file
  the second was writing, or wrote over it. The `lease_lost` came only at its next save. With a tenant of several
  pages the finished file could then be damaged while `expected` was right, and the drop compares only counts.
- Shown with two new cases of `archive.test.ts`, on a clock of the test. On the builder's code the first found the
  next holder's file empty. The second, run with only its own check taken out, found it overwritten.
- Fix in `archive.ts` (`hold`): before bytes go to the store for a new file, and after the read of a later page, the
  copy saves under its lease when half of the lease or more is over. A lost run ends there. A copy that runs
  normally makes no extra write: the test that counts the writes is unchanged and passes.
- What remains: a stop between that check and the write itself is not caught, as before this step.

### 2. "A miss about once in four runs" is too hopeful (medium, recorded)

My fix changed the code, so I ran the rehearsal eight more times in a row. None is left out:

| Run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Longest save in the drop (ms) | **580** | **882** | **627** | **528** | **813** | 282 | 367 | 376 |
| Failed requests | **1** | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| Copy (s) / ticks | 41 / 3 | 44 / 3 | 55 / 4 | 64 / 5 | 68 / 5 | 48 / 4 | 37 / 3 | 46 / 4 |

- 3 of 8 met it. With the builder's eight it is 9 of 16. Every run: 1,000 files, `mismatched` 0, month dropped.
- I do not blame the fix for the difference: it adds a comparison of two times per file and page, and no write in a
  tick of 20 s. I did not run both versions in turn to prove it.
- The copy took up to 5 ticks here; the builder's report says 3 or 4.
- The eight rows are in `docs/KPI_LOG.md`; `autobuild/kpi.json` and `docs/DECISIONS.md` say 3 of 8.

### 3. One failed request (open, outside this step)

Run 1 had one `list` answered `502 proxy: A failed: read ECONNRESET`, while the month was being copied. T11FS15a
saw the same error once, before this step. Probable cause, not proven: the API closes an idle connection at the
moment the proxy uses it again. No `keepAliveTimeout` is set in `apps` or `packages`, so Node's default would apply,
and a load balancer in production could hit the same. It counts against "0 failed" of KL5. It needs its own step.

### 4. A wrong number in `docs/DECISIONS.md` (small, fixed)

It said the API's thread was busy 67 to 87 % after the drop. The samples and the report say 67 to 91 %.

## The builder's numbers

The raw logs and samples were still in the scratch folder, and I compared them with the report:

- All eight readings and the 21 probe runs are as written, none left out.
- The shares of processor, disk and wait events match the samples. The merge as cause is ruled out: the old code
  uses more processor per answer.
- I did not recompute the control runs (section 5 of the report) or the CPU profile.
- The proof is good for "the API's one thread is the bottleneck". `ClientRead` alone is weak evidence, since an idle
  connection shows it too; the thread's own load (0.92 to 1.0 in the drop) carries the conclusion.
- The report says openly that the repair does not show KL5 passing more often. That is correct.

## Checked, no change needed

- **Every row once:** a short page is always the last one; a full last page is followed by one more read. A stop
  after a finished file finds it through the saved cursor, registers it again and counts it once. A lost lease
  leaves its count to the next holder, which does the same.
- **Every way out** either writes the open counts or leaves the cursor on the finished file.
- **Rest:** at most 1 s, not past the slice's end; the reserve for the other parts is unchanged.
- **Registration in one statement:** a deletion's existing row is still not changed, and is read back.
- **Tests:** none weakened. Tenant access is still through `getTenantDb`. No copied file, no migration.
- No frozen contract file changed. One worktree, no probe, no scratch database `erp_t11f_*`, no test process left.

## Commands (after the last code change)

- `pnpm verify`: exit 0 in 1,531.2 s, 57,820 passed, 0 failed, 48 skipped. Started in the foreground; the tool moved
  it to the background at 600 s and I waited. It includes `pnpm typecheck`, `pnpm lint` and `pnpm check`.
- `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle packages/server-admin/test/lifecycle`: 175 passed.
- `pnpm rehearse:logs`: exit 0.
- `pnpm rehearse:archive`: eight times, above.

## Changed by this review

- `packages/server-admin/src/lifecycle/archive.ts`, `packages/server-admin/test/lifecycle/archive.test.ts`
- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json`
