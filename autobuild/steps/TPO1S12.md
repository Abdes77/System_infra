# TPO1S12 · What must be gone: the entry before the row, and the sweep

## Outcome

What a law gives an hour is gone at that hour in every company that still exists, closed or not, and no row with a life span can exist that the sweep does
not know of.

## Read

- autobuild/SPEC.md Q58.111; docs/design/part-58.md D24, 7.8 "Life spans", cases 18, 18b
- packages/server-admin/src/fleet/{tick,cursors}.ts; packages/server-admin/src/experiments/tick.ts lines 1 to 95 (lease, budget), walk.ts lines 15 to 60 and 95 to 120 (`answerOf`, `silent`)
- packages/db/src/logs-switch.ts lines 30 to 50 (the same kind of reasoning about time); packages/db/test/multi.ts; packages/server-admin/test/experiments/tick.test.ts lines 145 to 180 and 335 to 360

## Owns

- packages/server/src/posts/expiry.ts (`withExpiry`); packages/server/test/posts/expiry.test.ts
- packages/server-admin/src/posts/expire.ts; one name and one line in fleet/tick.ts; packages/server-admin/test/posts/expire.test.ts; the lists of parts in test/experiments/tick.test.ts and test/playbooks/work.test.ts (one entry each)

## Do not change

- 5805 (TPO1S04); `walkTenants`, `claimPage`, `sweep_tenants`: they skip closed companies or those with the feature, so they are not used here.

## What to build

**`withExpiry(db, what, due, change)`** is the only way to write such a row (TPO2, TPO6, TPO7 import it). The put has committed **before** the tenant's change begins; when it
fails, nothing is written. Inside `apply` it looks at a monotonic clock: more than 60 s since the put means put again and start over.

**The race the design's text does not close**: put (T); the sweep reads the company, sees no row yet, and raises or deletes the entry; then the writer commits the row due at
T, which is never swept. `rev` alone does not help, because the put came before the sweep read it. So the sweep changes an entry only
`where rev = <seen> and put_at < clock_timestamp() - interval '5 minutes'`; else it leaves it and comes back. A worker's transaction ends after 30 s, so the row is
committed long before (DECISIONS line, with this reason).

**The part `posts`** of the fleet tick, before `credits` and `health`, since a law sets its hour (DECISIONS line):

- It takes the due entries of `platform.post_expiries`, joins no status and no feature, order `looked_at` (never looked at first), then `due_at`; a lease as
  `experiments/tick.ts` has it, not `claimSlot`: a kill after a claimed slot would lose it, while the list of due entries is its own memory. It runs at every tick; an
  entry is looked at again after 10 minutes at the earliest, unless a put came since.
- For each it opens `getTenantDb(id, 'admin')` and calls the function registered for its `what`: `registerExpiry(what, { feature, empty(db, { all, left }) })` answers
  `{ more, earliest }`. The function empties by the **row's own hour in the company's database**, never "everything of this kind because the entry is due", in slices, each its own
  `commitChange` with counts only.
- Order: empty, read the earliest row left, then the entry: `due_at` to that row, or the entry deleted when none is left. A kill at any point leaves it due.
- `left()` is asked before each slice; `stopped: 'budget'`.
- No kind is registered in this track; the tests register one over a table of their own. A `what` without a function is reported by a code, stays, and holds nobody up.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S12.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S12.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take the race above step by step with a gate in the writer, and with random histories of put, write, kill and sweep. Then ask: does the sweep reach every company, and nothing but what is due?
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S12.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- four companies with one row due and one not (active with and without the feature, closed with and without), one of them in another tenant database: after one tick the due row is gone in all, the other is there in all (TPO1S12b then changes that for those without the feature)
- rows due 1 ms ago, now and in an hour, and a tick whose clock is two days ahead: only the first two go
- the put rejects: `commitChange` was not called; a kill after the put, after the write, after slice 1 of 3, and between company and entry: the next tick ends it
- the race: the row commits after the sweep read, and the entry still says T or earlier; 6 minutes old without a row: deleted; a second put between read and update: nothing written
- random histories end with an entry at or before the hour of every row
- two parts at once: rows gone once, no error

## Out of scope

- Features taken away, companies that fail or are deleted (TPO1S12b); the functions for `comments`, `figures`, `renditions` (TPO6, TPO7, TPO2). Side by side: TPO1S06 to TPO1S09.
