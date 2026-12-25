# TPO1S12 · What must be gone: the entry before the row, and the sweep

## Outcome

What a law gives an hour is gone at that hour in every company that still exists, closed or not; when a company loses the feature, by whatever way, all of it goes within one
round; and no row with a life span can exist that the sweep does not know of.

## Read

- autobuild/SPEC.md Q58.111; docs/design/part-58.md D24, 7.8 "Life spans", cases 18, 18b
- packages/server-admin/src/fleet/{tick,cursors}.ts; packages/server-admin/src/experiments/tick.ts lines 1 to 95 (lease, budget), walk.ts lines 15 to 60 and 95 to 120 (`answerOf`, `silent`)
- packages/server-admin/src/procedures/overrides.ts lines 195 to 290, plans.ts lines 225 to 290; packages/server/src/billing/events.ts line 143 and change.ts line 257 (`tenant_set_plan`, where staff code cannot run)
- packages/server/src/middleware/allowance.ts lines 55 to 80; packages/server-admin/src/lifecycle/operations.ts lines 254 to 264 (`deletionRunning`) and the head of lifecycle/delete.ts (its phases); experiments/close.ts lines 10 to 30
- packages/db/src/logs-switch.ts lines 30 to 50 (the same kind of reasoning about time); packages/db/test/multi.ts; packages/server-admin/test/experiments/tick.test.ts lines 145 to 180 and 335 to 360

## Owns

- packages/server/src/posts/expiry.ts (`withExpiry`); packages/server/test/posts/{expiry,expiry-writers}.test.ts
- packages/server-admin/src/posts/{expire,feature-off}.ts; one name and one line in fleet/tick.ts; one call each in procedures/overrides.ts (`setFeature`, `setPlan`) and plans.ts (`setFeature`); packages/server-admin/test/posts/{expire,feature-off}.test.ts; one new case in test/export-delete/export-delete.test.ts (of its own, not an addition to one: a case has 5 s); the lists of parts in test/experiments/tick.test.ts and test/playbooks/work.test.ts (one entry each)

## Do not change

- 5805 (TPO1S04); `walkTenants`, `claimPage`, `sweep_tenants`: they skip closed companies or those with the feature, so they are not used here.

## What to build

**`withExpiry(db, what, due, change)`** is the only way to write such a row (TPO2, TPO6, TPO7 import it). The put has committed **before** the tenant's change begins; when it
fails, nothing is written. Inside `apply` it looks at **two clocks, the monotonic one and the wall clock**: when either says more than 60 s since the put, or the wall clock went back, it puts again and starts over (a hosted function can be frozen for minutes between two statements, and its monotonic clock may stand still meanwhile; the switches of TPO1S10 have the same rule). `EXPIRY_TABLES` in the same file names the
tables of each `what` (none yet), and a scan in the form of `importers.test.ts` finds every write to one of them outside `withExpiry`, with planted cases (SQL text, Drizzle, a helper).

**The race the design's text does not close**: put (T); the sweep reads the company, sees no row yet, and raises or deletes the entry; then the writer commits the row due at
T, which is never swept. `rev` alone does not help, because the put came before the sweep read it. So the sweep reads `rev` and
`put_at < clock_timestamp() - interval '5 minutes'` (`settled`) in one statement **before** it reads the company, and changes the entry only when `settled` was true **in that read**, with
`where rev = <seen>`; else it leaves it and comes back. The age is never tested at the update: a sweep that was frozen in between would pass it although it read the company before the row was there. A tenant's transaction ends after 5 s in the API and after 30 s in a worker
(`setTransactionLimitMs`), and when its process stands still, Postgres ends it 2 s later (`idle_in_transaction_session_timeout`): with the 60 s before it the row is committed or lost after 92 s, long before the 5 minutes. Only `TENANT_TX_LIMIT_MS` can change that; tools set it to 0, which is no limit: with 0 or more than 180,000 `withExpiry` refuses (DECISIONS line, with this reason).

**The part `posts`** of the fleet tick, **directly after `isolation`, before `rules` and `experiments`**, since a law sets its hour, `rules` may wait 5 s for each database that hangs, and `purge-units` of the experiments can use a whole budget, tick after tick (DECISIONS line). It takes at most half of what is left of the budget, so the rules still run:

- It takes the due entries of `platform.post_expiries`, joins no status and no feature, order `looked_at` (never looked at first), then `due_at`; a lease as
  `experiments/tick.ts` has it, not `claimSlot`: a kill after a claimed slot would lose it, while the list of due entries is its own memory. It runs at every tick; an
  entry is looked at again after 10 minutes at the earliest, unless a put came since.
- A dedicated database that sleeps (packages/jobs/src/sleep.ts) is opened all the same, since the hour is the law's; but only for an entry that is due or whose feature is gone, never just to look. What the sweep commits there touches the database by itself, so its worker wakes and delivers the events.
- For each it opens `getTenantDb(id, 'admin')` and calls the function registered for its `what`: `registerExpiry(what, { feature, tables, empty(db, { all, left }) })`;
  `empty` answers `{ more, earliest }`, and `tables` must be those of `EXPIRY_TABLES`. The function empties by the **row's own hour in the company's database**, never "everything of this kind because the entry is due", in slices, each its own
  `commitChange` with counts only.
- Order: empty, read the earliest row left, then the entry: `due_at` to that row, or the entry deleted when none is left. A kill at any point leaves it due.
- `left()` is asked before each slice; `stopped: 'budget'`.
- No kind is registered in this track; the tests register one over a table of their own. A `what` without a function is reported by a code, stays, and holds nobody up.

**When the feature or the company goes**:

- **The sweep looks for itself.** The spec has the staff side call `onFeatureOff`; that cannot see every way: a plan changed by the payment provider's event or by the
  company runs in the client's process. So the part also empties **fully** (`all: true`) every entry whose company lacks the kind's feature or `posts.core`, whatever
  `due_at` says. It walks the entries in slices with a cursor. The features come from `platform_api.tenant_runtime`, that is **before** the stage of billing: a company in
  `restricted` keeps its rows to their hour. They are read again directly before the emptying (DECISIONS line: an addition to the spec).
- **`onFeatureOff`** is the quick way: called after the staff transaction has committed, for one company, for a changed plan of one company, and for every company of a plan
  that lost the feature (in slices; the rest is the sweep's). It cannot undo or fail the staff change. The call stands after `changing` and `changingPlan` have returned, never inside their callback: there the company's row (`lockTenant`) or the plan's is still locked.
- **Lock order** (packages/server-admin/src/tenant-lock.ts): every change of an entry of `post_expiries` is one statement in a transaction of its own that waits for nothing else, so it needs no `lockTenant` and cannot stand in a ring with a deletion. Say so in its comment.
- **A company that throws, or whose database hangs**: a code is reported, `looked_at` is set, the others of a silent database are passed by in this tick, it comes again. `answerOf` gives up after 5 s: it goes **around each slice and each read, never around the visit**, else a company with much to empty counts as silent.
- **A company that is being deleted** (`deletionRunning`) is left alone: a row of audit written now would come after the end of what is kept. One whose deletion only waits (`queued`: paused, before its day, or behind an export) is swept as any other, and one whose deletion failed is
  swept again, also when it had begun to remove (`removalStartedAt`): the next deletion keeps the audit rows anew. `TenantNotFoundError` removes the entries only `where not exists` the company.
- **This line goes into your report as it stands**, for docs/OPEN_QUESTIONS.md: `Open points: When a company loses posts.core, should its sign-ins for posting be deleted? Default, built: no. They stay sealed and unused until the feature returns; only rows with a life span are emptied.`

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S12.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S12.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take the race above step by step with a gate in the writer, and with random histories of put, write, kill and sweep. Then ask: does the sweep reach every company, and nothing but what is due? Find a fifth way in which a company loses a feature (a trial that ends, staff's tools, a script in `tools/`) and check that the sweep sees it.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S12.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- four companies with one row due and one not (active with and without the feature, closed with and without), one of them in another tenant database: after one tick the due row is gone in all, the other only in the two without the feature
- rows due 1 ms ago, now and in an hour, and a tick whose clock is two days ahead: only the first two go
- the put rejects: `commitChange` was not called; the process stands still for 10 minutes after the put (the wall clock moves, the monotonic one does not) and the sweep has deleted the entry meanwhile: a second put, and entry and row are there; the wall clock set back: a second put; `TENANT_TX_LIMIT_MS` 0 or 200,000: refused, no entry; a kill after the put, after the write, after slice 1 of 3, and between company and entry: the next tick ends it; two parts at once: rows gone once
- the race: the row commits after the sweep read, and the entry still says T or earlier; the sweep reads the company, the row commits, `put_at` is moved back 6 minutes, the sweep goes on: the entry stays; 6 minutes old without a row: deleted; a second put between read and update: nothing written; random histories end with an entry at or before the hour of every row
- the scan finds every planted write outside `withExpiry` and none in the tree
- the feature is taken in each of the four ways (`overrides.setFeature`, `overrides.setPlan`, `plans.setFeature`, `tenant_set_plan` from the client's side) with `onFeatureOff` switched off: rows gone after one round
- `restricted` with `readonly_features: []`: rows stay to their hour; off and on again between list and visit: rows that are not due stay
- the company's database is away: the staff change stands and answers as before, rows gone when it is back; three failing entries that are the oldest, a budget for three visits, one good entry: gone after two ticks; a part `experiments` that uses the whole budget: the due rows are gone after one; a company whose emptying takes 8 s in short slices is not silent
- during the phase `purge` no new row in `tenant.audit_log`; after `deleteTenant` no row with this id in `post_switches`, `post_costs`, `post_expiries`

## Out of scope

- The functions for `comments`, `figures`, `renditions` (TPO6, TPO7, TPO2).
