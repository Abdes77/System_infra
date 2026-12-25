# TPO1S12b · What must be gone: the sweep

## Outcome

What a law gives an hour is gone at that hour in every company that still exists, closed or not; when a company loses the feature, by whatever way, all of it goes within one round.

## Read

- autobuild/SPEC.md Q58.111; docs/design/part-58.md D24, 7.8 "Life spans", cases 18, 18b; packages/server/src/posts/expiry.ts (TPO1S12); 5805 (TPO1S04) and row CF-TPO1-2 of docs/THREAT_MODEL.md
- packages/server-admin/src/fleet/{tick,cursors}.ts; packages/server-admin/src/experiments/tick.ts lines 1 to 95 (lease, budget), walk.ts lines 30 to 60 and 135 to 160 (`answerOf`, `silentIn`)
- packages/server-admin/src/procedures/overrides.ts lines 195 to 290, plans.ts lines 225 to 290; packages/server/src/billing/events.ts line 163 and change.ts line 267 (`tenant_set_plan`, where staff code cannot run)
- packages/server/src/middleware/allowance.ts lines 55 to 80; packages/server-admin/src/lifecycle/operations.ts lines 256 to 266 (`deletionRunning`) and 335 to 350 (`removalBegunSql`), the head of lifecycle/delete.ts (its phases, and when the company's database takes no write any more); experiments/close.ts lines 10 to 30
- packages/db/test/multi.ts; packages/server-admin/test/experiments/tick.test.ts lines 144 to 205 and 412 to 449

## Owns

- packages/server-admin/src/posts/{expire,feature-off}.ts; tools/posts/look-everywhere.ts with its script `posts:look-everywhere` in package.json; one name and one line in fleet/tick.ts; one call each in procedures/overrides.ts (`setFeature`, `setPlan`) and plans.ts (`setFeature`); packages/server-admin/test/posts/{expire,feature-off}.test.ts; one new case in test/export-delete/export-delete.test.ts (of its own, not an addition to one: a case has 5 s); the lists of parts in test/experiments/tick.test.ts, test/playbooks/work.test.ts and test/revenue/daily.test.ts (one entry each)

## Do not change

- 5805 (TPO1S04); posts/expiry.ts (TPO1S12); `walkTenants`, `claimPage`, `sweep_tenants`: they skip closed companies or those with the feature, so they are not used here.

## What to build

**The race the design's text does not close**: put (T); the sweep reads the company, sees no row yet, and raises or deletes the entry; then the writer commits the row due at
T, which is never swept. `rev` alone does not help, because the put came before the sweep read it. So the sweep reads `rev` and
`put_at < clock_timestamp() - interval '5 minutes'` (`settled`) in one statement **before** it reads the company, and changes the entry only when `settled` was true **in that read**, with
`where rev = <seen>`; else it leaves it and comes back. The age is never tested at the update: a sweep that was frozen in between would pass it although it read the company before the row was there. A writer's row is committed or lost long before the five minutes (TPO1S12).

**`settled` decides only about the entry, never about the rows.** What is due by its own hour is emptied at every look, and with the feature gone everything is, also when a put came a second ago. A busy company, or SQL run as `erp_client` that repeats the put (CF-TPO1-2), keeps its entry fresh for ever: its `due_at` is then never raised and the entry never deleted, and still nothing stays past its hour.

**The part `posts`** of the fleet tick, **directly after `isolation`, before `rules` and `experiments`**, since a law sets its hour, `rules` may wait 5 s for each database that hangs, and `purge-units` of the experiments can use a whole budget, tick after tick (DECISIONS line). It takes at most half of what is left of the budget, so the rules still run (`FLEET_STOP_MARGIN_MS` comes from fleet/budget.ts, never from fleet/tick.ts, which imports this file):

- It takes the due entries of `platform.post_expiries`, joins no status and no feature, order `looked_at` (never looked at first), then `due_at`; a lease as
  `experiments/tick.ts` has it, not `claimSlot`: a kill after a claimed slot would lose it, while the list of due entries is its own memory. It runs at every tick; an
  entry is looked at again after 10 minutes at the earliest, unless a put came since, and **at most once in a tick**, else one that is put all the time uses the whole budget. `looked_at` is the time read together with `rev`, before the company is read, not the end of the visit: a put that comes during the visit counts as "since". The order by `looked_at` keeps such an entry behind the others.
- A dedicated database that sleeps (packages/jobs/src/sleep.ts) is opened all the same, since the hour is the law's; but only for an entry that is due or whose feature is gone, never just to look. What the sweep commits there touches the database by itself, so its worker wakes and delivers the events.
- For each it opens `getTenantDb(id, 'admin')` and calls the function registered for its `what` (`registerExpiry`, TPO1S12) **again and again while it answers `more` and `left()` allows**: one call is one slice of at most 500 rows. A call that answers `more` and emptied nothing ends the visit with a code.
- Order: empty, read the earliest row left, then the entry: `due_at` to that row, or the entry deleted when none is left. A kill at any point leaves it due.
- `left()` is asked before each slice; `stopped: 'budget'`.
- **What the staff side knows.** The part and `onFeatureOff` call `registerExpiryKinds()` (TPO1S12) themselves before they use a kind, so the staff worker, the admin app's cron route and its procedures all know them; nobody has to remember it at a start. A kind that `EXPIRY_TABLES` names and that has no function here is our own fault: a code in `errors` and a report, at every tick. A test starts a process of its own that imports only `@erp/server-admin`, as apps/admin/server/worker.ts does, takes `defaultFleetParts()` and compares the kinds it knows with the keys of `EXPIRY_TABLES`.
- **The part takes only entries whose `what` has a function in this process.** The others (neither a function nor a line in `EXPIRY_TABLES`) are counted by a code in the part's own answer (`detail`), never in `errors`, and nothing of theirs changes, `looked_at` included: `work.test.ts` runs all parts over the shared test database in another process, where your test's function is not registered.
  No kind is registered in this track; the tests register one over a table of their own. They put with `platformApi('client')`, since `erp_admin` may not, and move `put_at` on the table. They give their ticks their own `tenantIds` and `cursorPrefix`, and the part honours both, in the lease's name and in every read of `post_expiries`.

**When the feature or the company goes**:

- **The sweep looks for itself.** The spec has the staff side call `onFeatureOff`; that cannot see every way: a plan changed by the payment provider's event or by the
  company runs in the client's process. So the part also empties **fully** (`all: true`) every entry whose company lacks the kind's feature or `posts.core`, whatever
  `due_at` says. It walks the entries in slices with a cursor. The features come from `platform_api.tenant_runtime`, that is **before** the stage of billing: a company in
  `restricted` keeps its rows to their hour. They are read again directly before the emptying (DECISIONS line: an addition to the spec).
- **`onFeatureOff`** is the quick way: called after the staff transaction has committed, for one company, for a changed plan of one company, and for every company of a plan
  that lost the feature (in slices; the rest is the sweep's). It cannot undo or fail the staff change. The call stands after `changing` and `changingPlan` have returned, never inside their callback: there the company's row (`lockTenant`) or the plan's is still locked.
- **Lock order** (packages/server-admin/src/tenant-lock.ts): every change of an entry of `post_expiries` is one statement in a transaction of its own that takes no other lock, so it needs no `lockTenant` and cannot stand in a ring with a deletion or with `post_expiry_put` (company, advisory lock, entry). It writes `due_at` and `looked_at` only, never `rev` or `put_at`, which name the last put. Say so in its comment. (`lookEverywhere`, below, is a put of the staff side and sets both; it takes the entries of a page in the order of their key and no other lock.)
- **A company that throws, or whose database hangs**: a code is reported, `looked_at` is set, the others of a silent database are passed by in this tick, it comes again. `answerOf` gives up after 5 s: it goes **around each call of `empty` and each read, never around the visit**, else a company with much to empty counts as silent. What it gave up on may still end: one slice, which does no harm.
- **A company that is being deleted** (`deletionRunning`) is left alone: a row of audit written now would come after the end of what is kept. **Asked before each slice, not once a visit, and once more after the last one** (the lifecycle loop runs beside this one in the same worker; `staffTenantDb` looks twice for the same reason): a yes ends the visit and leaves the entry, which goes with the company. A slice already under way is waited for by the deletion (`closeTenantToChanges`), so its audit row is kept with the others. One whose deletion only waits (`queued`: paused, before its day, or behind an export) is swept as any other, and so is one whose deletion failed before it removed anything.
  **Once a deletion has begun to remove, the company's database refuses every write for good, also when that deletion failed**: `empty` throws `TenantMovingError` (packages/db). Nothing can be emptied there any more but by the deletion itself, which staff start again; so its entries are passed over (`removalBegunSql`), counted by a code in `detail`, never in `errors`. The same error while a company is being moved or restored lasts minutes: `looked_at` is set and it comes again, no error either. `TenantNotFoundError` removes the entries only `where not exists` the company.
- **After a restore of whole databases** from a backup the platform's and a company's database can come from two moments (each is copied by itself, a company can have its own): a row can then stand there without an entry, and nothing would ever look. `lookEverywhere()` in expire.ts, run by `pnpm posts:look-everywhere` with the admin addresses (form: tools/tenant-restore/cli.ts), makes for every company in `platform.tenants` and every registered kind an entry that is due now, or
  sets the one that is there to now, with `rev` and `put_at` as a put sets them, in pages by key. The sweep then looks once at each, empties what is due, and raises or deletes the entry. Without a registered kind it says so and changes nothing. An entry without rows needs nothing: the first look deletes it. (A restore of one company is held by TPO1S12's rule on `TENANT_TABLES`.)
- **This line goes into your report as it stands**, for docs/OPEN_QUESTIONS.md: `Open points: When a company loses posts.core, should its sign-ins for posting be deleted? Default, built: no. They stay sealed and unused until the feature returns; only rows with a life span are emptied.`

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run the full verify (`autobuild/CHAIN_C.md`, difference 8). You run it once, when your work and your lines in `docs/DECISIONS.md` are complete, with the machine to itself, **in parts**: the whole took 111 minutes here with two test workers (6,673 s), and a background command lasts 120 at most, so **expect it to be cut off once**; that is no failure.
  `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs TPO1S12b >> .tmp/verify-TPO1S12b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S12b.log`, as a background command with a timeout of 7,200,000 ms. It is the gate GitHub runs: typecheck, lint, check, and every test file once, in eight shards. Wait with foreground commands of under ten minutes: `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs TPO1S12b" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-TPO1S12b.log`.
  **Only a run that was cut off goes on** (time limit, restart, signal): nothing runs any more and the log does not end with an `exit` line, or ends with `exit 143`. Start the same command again: it goes on with the missing parts, and repeats nothing that is green. **A red part makes the whole run red**: repair, then all parts again, never one part until it is green. A change of a file or a package begins anew too. Only at `exit 0`, copy its last line, which begins with `Verify: exit 0, in parts`, into `autobuild/reports/TPO1S12b.md`, alone on its line.
- **When your prompt says that the full verify is shared** (with TPO1S08; `autobuild/RUN.md`, "One full verify for a group"), do not run it. Run the commands this step's gate has, and the tests of every package you touched, and write in the place of its line `Verify: shared, not run by the builder`. The track session runs it once on the commit that holds the whole group, after the reviews, and puts the line in. The reviewer then starts none either. Without that sentence in your prompt you run it yourself, as above.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report; then the **whole** run is started again, once, by the same command with `--again "<test file>: <why>"` behind the step's name. Red once more: it is not green, and the step is not done. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S12b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Take the race above step by step with a gate in the writer, and with random histories of put, write, kill and sweep. Then ask: does the sweep reach every company, and nothing but what is due? Find a fifth way in which a company loses a feature (a trial that ends, staff's tools, a script in `tools/`) and check that the sweep sees it.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes about 111 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S12b.review.md`: the last line of a full run in parts (`node autobuild/steps/tpo1-verify.mjs TPO1S12b.review`, by the builder's rules), else `Verify: not run, <the commands you ran>`. A full run only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- four companies with one row due and one not (active with and without the feature, closed with and without), one of them in another tenant database: after one tick the due row is gone in all, the other only in the two without the feature
- rows due 1 ms ago, now and in an hour, and a tick whose clock is two days ahead: only the first two go; **the same with a put a second before each of three ticks and one during the visit**: the due rows are gone after the first, the entry stays with its `due_at`, one look in each tick, and a second company that is due has its turn in the same tick; with the feature gone all rows go in spite of such puts
- a kill after the put, after the write, after slice 1 of 3, and between company and entry: the next tick ends it; two parts at once: rows gone once
- the race: the row commits after the sweep read, and the entry still says T or earlier; the sweep reads the company, the row commits, `put_at` is moved back 6 minutes, the sweep goes on: the entry stays; 6 minutes old without a row: deleted; a second put between read and update: nothing written; random histories end with an entry at or before the hour of every row
- an entry of a kind without a function here, due and the oldest: counted, unchanged with its `looked_at`, `errors` empty; a tick with other `tenantIds` leaves the entry of the test alone
- the feature is taken in each of the four ways (`overrides.setFeature`, `overrides.setPlan`, `plans.setFeature`, `tenant_set_plan` from the client's side) with `onFeatureOff` switched off: rows gone after one round; `restricted` with `readonly_features: []`: rows stay to their hour; off and on again between list and visit: rows that are not due stay
- the company's database is away: the staff change stands and answers as before, rows gone when it is back; three failing entries that are the oldest, a budget for three visits, one good entry: gone after two ticks; a part `experiments` that uses the whole budget: the due rows are gone after one; a company whose emptying takes 8 s in short slices is not silent, and the others of its database have their turn; one whose slice hangs is
- a row without an entry, and an entry without a row, then `lookEverywhere()`, twice, beside puts: the due row is gone, the entry is raised or gone, no put is lost
- a deletion claimed between two slices: no further slice begins, the entry stays; one that failed after it began to remove, and a company whose database refuses writes for a move: no error, the entry stays, the others have their turn, and the moved one is emptied afterwards; during the phase `purge` no new row in `tenant.audit_log`; after `deleteTenant` no row with this id in `post_switches`, `post_costs`, `post_expiries`

## Out of scope

- The functions for `comments`, `figures`, `renditions` (TPO6, TPO7, TPO2).
