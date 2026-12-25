Model: fable

# TAB2 merge of main (3ba862cac), commit 0ee411281: the tenant lock in `deleteTenant`, independent review

Reviewer did not see the work. One subject: `lockTenant` (main's pull request 216) at the start of
the transaction of `deleteTenant`, joined with TAB2's and TAB1's code in and around that
transaction. Branch `claude/final-build-tab2-e`, HEAD 8a8b3325b, clean before and after. The code
was judged before any report of the builder was opened. Reviewed 25 December 2026, 05:20 to 05:35
UTC.

## Verdict

Passed. The lock joins no ring with TAB2's or TAB1's code, and no wait without an end. One low
finding, which the lock did not make and which is not in the way of the merge.

## Findings

1. **Low. The daily clearing of persons and a deletion can end in a deadlock (40P01) over the
   entries of one company.** `packages/server-admin/src/revenue/daily.ts:193-206` against
   `packages/server-admin/src/lifecycle/delete.ts:250-253`.
   - Area: two statements that each lock many rows of `platform.revenue_entries`, in no common
     order. Not through the tenant's row: the same before commit 0ee411281, whose lock changes
     neither statement.
   - Reach: remote (the company needs several entries older than 400 days that still name the
     person, at the moment it is deleted), and it mends itself: PostgreSQL ends one of the two;
     the deletion is run again (`LIFECYCLE_MAX_ATTEMPTS`, seen: a second `deleteTenant` left
     nothing), the clearing runs the next day. Nothing is written wrongly, lost or doubled.
   - Seen on the local database only with a plan that goes by the key (planner settings of the
     probe's own connection): 3 of 13 runs. With the plan the local planner takes: none of 3.
   - Repair: `for update skip locked` in the inner select of `clearPersons`, so the clearing never
     waits for a row a deletion holds (what it skips is cleared the next day). No migration.

## 1. Deadlock, or a wait without an end

The lock order of each writer, as read; the first six were also run against each other (below).

| Writer | Order |
| --- | --- |
| `deleteTenant` (`delete.ts:200-279`) | tenant row `for update`, first statement; funnel events; signups of the tenant; sign-in rows; the other platform rows; the tenant row deleted; its entries (`tenant_id` null); `experiment_index`; `experiment_switches`; ads rows; advisory lock `platform.deleted_signups`; rows of `deleted_signups`; `beforeCommit` (certificate, audit row, operation) |
| `revenue_put` (webhook, daily reading, backfill, last reading; `4312:146-200`) | one statement: per row the tenant row `for key share`, then the insert, invoices first, then by key |
| `experiment_index_put` (`4303:196-209`) | one statement: tenant row `for key share`, then the index row |
| `experiments.switch` (`procedures/experiments.ts:581-596`) | tenant row `for key share`, the switch row, the audit row |
| clearing of persons (`daily.ts:193`) | entries only, one statement |
| clearing of kept times (`deleted-signups.ts:88`) | rows of `deleted_signups` only, one statement, no advisory lock |
| `mend-index.ts`, `close.ts` (`forgetTenant`) | one index row a statement; `forgetTenant` only when the tenant is gone |
| signup (`0643`, `2004`) | the signup row `for update`, the offer, advisory locks of `trial_uses` and the hostname, then rows of a tenant it makes itself; of a provisioned signup it only reads the tenant's id |
| fleet tick: `lifecycle/auto.ts:123`, `retained.ts:369` | tenant row `for share` first, then `tenant_operations` or `retained_archives` |
| daily reading, backfill, baseline, measuring | cursor rows and reads; their writes are `revenue_put` |

- Every writer that needs the tenant's row asks for it before it holds anything the deletion
  wants; the deletion now asks for it before it holds anything at all. So no ring through the
  tenant. Before the lock the deletion held signups and sign-in rows while it waited for a
  `revenue_put`; now it holds nothing (seen: its signup could be locked by a third connection).
- What a `revenue_put` or an index write holds besides the tenant's row are rows it inserted, which
  the deletion's statements cannot see and do not wait for.
- One call for two tenants, a deletion of each, the call between them: no ring (run).
- The advisory lock is taken after every row lock of the deletion; a second deletion that waits for
  it holds only rows of its own tenant, and the first then needs only its certificate, audit row
  and operation.
- A wait: the deletion waits for every `for key share` on the tenant, and a new one passes a
  deletion that is queued (seen for `revenue_put` and `experiment_index_put`). Each is one statement
  (the switch: three), so the wait ends; only calls that overlap without a gap would hold it off.
  The same was true of the `delete from platform.tenants` before. While the deletion is inside its
  transaction a `revenue_put` of the tenant waits for it; the transaction asks nothing outside the
  database.
- Rings without the tenant's row: finding 1; and the one of the clearing of kept times, which the
  last review named (two rows of the same microsecond), unchanged.

## 2. `revenue_put` before, during and after the lock

Held for every case run:

- Before (a put under way, its transaction held open): the deletion waits at its first statement;
  the same transaction puts again and another caller puts while the deletion is queued, both
  stored; after the commit the deletion ends, every row is there once, without the company, with
  the person.
- During (the deletion stopped inside its transaction): two puts of a new invoice and a refund of a
  stored one wait for it; then the invoice is `unknown` (no row), the refund is stored without the
  company and with the person.
- During, and the deletion fails in `beforeCommit`: the put that waited stores the row under the
  company, which is still there; the next deletion empties it.
- After: a new invoice is `unknown`, the refund again adds nothing, no row is doubled, none names
  the company.

By design, not a fault: an invoice whose put comes after the lock is not stored for anybody (the
last reading before the deletion is what stores it). The window is the whole transaction now, a few
statements longer than before.

## 3. Kept signups with two deletions of one person at once

Signups within the real 180 days, real `deleteTenant`, counted as the baseline counts (the person
by id, plus `people` of the kept times):

- Neither paid, the first stopped in `beforeCommit`: the second waits for the advisory lock (seen in
  `pg_locks`), a payment of the second company that comes then waits for the second deletion and is
  `unknown`; the person counts once (kept 1).
- One paid, its put under way when both deletions begin: that deletion waits at the tenant's row,
  the other ends first and keeps 0; in the end the person counts once, by the entry (kept 0).
- Free runs, three companies of one person, eight rounds, four with two puts at the same moment:
  all ended, no deadlock, the count 1 in every round (kept 1 without a payment, the entry with one).

## 4. The comments of the transaction

True, each held by a case above: `delete.ts:201-202` (the lock), `247-249` (the put that was under
way is waited for and its rows are seen; a later one finds no tenant), `254-256` (the index: one
written in the meantime is seen and goes), `264-268` (the kept times after the entries, and last of
the deletion's own statements; `beforeCommit` runs under that lock). `before-delete.ts:6-8` and
`deleted-signups.ts:58-59` are true too. Small and unchangeable: migration `4312:7` still names
`procedures/delete.ts`, which only re-exports the function.

## What I ran

One vitest run at a time, local PostgreSQL 16; every exit code 0.

- `packages/server-admin/test/trials/lock-order.test.ts`: 11 passed.
- `packages/server-admin/test/revenue` (4 files): 59 passed.
- `packages/server-admin/test/lifecycle/delete.test.ts`: 16 passed; `delete-all.slow.test.ts` with
  `ERP_SLOW_TESTS=1`: 1 passed.
- A probe file of my own in `test/revenue` (deleted again, nothing left in the database): the 8
  cases of sections 1 to 3, run three times, and those of finding 1 (16 runs in all).

## What I did not look at

- The other tables of the transaction and the functions `tenant-lock.ts` names as taking no lock
  (main's own, autobuild/FINDINGS.md K4-F5), funnel events among them.
- The deletion through the lifecycle runner and `tenants.delete` at the same time as the cases
  above (the runner was run only by the suites named); `experiments.switch` and the signup
  functions were read, not run against a deletion.
- The tenant database (the purge before the transaction), Stripe, the documents, `pnpm verify`.
- A production-size table: which plan the clearing takes there is not known to me.
