# TS6D merges of main fd342940e and 5067f0a71: independent review

Merges e74f56b2d (main fd342940e) and bf979880d (main 5067f0a71) into the track, and the repair commits
a7a6720d7 to 6b0a4748f, read without the builders' reports first. The reports `TS6D-merge-main-4.md` and
`TS6D-merge-main-5.md` were read afterwards and their claims checked where this report says so.

## Verdict

Both merges are right for tenant isolation and sign-in. No meaning of either side is lost, no row of a
tenant can be shown to, written into, lost for or deleted for another through what the merges changed, and
none is left or written in the old database. No assertion, exemption or frozen clause was weakened.
One fault of the joining was repaired (finding 1, low: no data, a deletion ended for nothing). Nothing is
left open that must be repaired before the merge of this branch; six notes go to later steps.

No full `pnpm verify` was run, by the order of the task. After the repair: `pnpm typecheck`, `pnpm lint`,
`pnpm check` exit 0, 0, 0; `pnpm test packages/server-admin/test/lifecycle
packages/server-admin/test/export-delete`: 24 files, 461 tests passed, exit 0. `pnpm kpi:k1 --gate` was
not run again: the repair changes when a deletion waits, not who reaches a tenant's rows.
`node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`.

Frozen files the two merges changed (by merging main's text with this track's clauses, each with its merge
record line in `docs/DECISIONS.md`, lines 15851 and 15861): `docs/contracts/tenancy.md`. It differs from
main's by this track's three rows of section 3 and the one sentence of section 8, nothing else
(`git diff 5067f0a71 HEAD -- docs/contracts/tenancy.md`). No file under `packages/*/test/contract` differs
from main's. This review changed no frozen file.

## Findings

1. **SHOULD, repaired. An automatic deletion that waited for a move could end `not_due` for nothing.**
   `packages/server-admin/src/lifecycle/delete.ts`, lines 1241 to 1251. The tick ends a wait by the clock of
   its process (`claimOperation`, `tick.ts:197`); main's `mayDelete` judges `not_before` by the clock of the
   database, and a no in `retain`, `documents` or at the line ends the deletion (`refusedAs`). Main waits
   only in `check`, where the same no is a wait; this track waits in every phase and sets `not_before` by
   doing so. A process one second ahead of its database, at the tick that ends the wait: `cancelled`
   `not_due`, a second notice to the customer and seven more days. Report 5 names it under "Findings", not
   repaired. Now an automatic deletion before its line that woke from a wait for a move asks the
   database's clock first and waits on until it has reached `not_before`. Test: `line.test.ts`, "whose wait
   is over by this clock and not yet by the database" (red before: `cancelled` instead of `queued`; green
   after). The case "before the line its own look ends it when its key was switched off" held the
   database's clock an hour behind the wait; it now moves it past the wait, as the builder did for its
   sibling, and asserts what it asserted. One line in `docs/DECISIONS.md`.
2. **Note, for TS6DS14.** A job `@settle` of a tenant whose deletion failed past its line is queued again
   every 30 seconds without an end (`packages/jobs/src/run.ts`, `waitOf`): main's mark is the hosting state
   `read_only`, which the runner takes for a move's window. Every other job of such a tenant is skipped as
   `closed` before it writes. No row is touched; one job per 30 seconds until staff end the deletion.
3. **Note, for TS6DS11b and the runbook (TS6DS16).** A deletion that has begun and waits for a move before
   its line is refused `not_cancellable` by `lifecycle.cancel` (`deletionBegunSql`), though main removes
   nothing before the line and its runbook says a `queued` one can be stopped. Reopening the tenant ends it
   (the hourly part, with its cleanup). Decide in 11b whether "begun" should mean "past the line" there.
4. **Note, for TS6DS16.** Main's runbook "After a restore: deleted workspaces that stand again" and
   `pnpm deletions:check` look at the platform database only. Nothing says what a platform database put
   back to a moment before a switch means for a tenant moved since (its route names the old database,
   which refuses it as `moved`: loud, nothing lost), nor that a tenant database put back from a backup
   made before a cleaning holds the old copy again. "Move a tenant" should say both.
5. **Note, tests of time.** (a) `tools/db/test/move.test.ts`: the old case "keeps both windows" was put
   back once as a probe with a limit of 30 s on the merged tree: green (both switched, both on time, the
   copy put aside), so the split hides no changed behaviour; the probe is removed. What the split no longer
   proves in one scenario is the second window after a first move that was itself half copied; the second
   case proves it with a first move that is ready. (b) `runner.test.ts` and `clean.test.ts` have the
   planting of every table in `beforeEach` with a hook limit of 20 s: every assertion stands, the time of
   the planting is no longer counted in the case's 5 s. Brief 13c already counts it. (c)
   `window.test.ts` no longer looks for "both sides active" at the points `table <name>`: those are made
   in one place only, the loop of the purge (`clean.ts:134`), and nothing sets a hosting row inside it.
6. **Note.** The default `databaseAsleep` of `pnpm db:move` (as the client role) runs in no test; what it
   cannot read counts as awake, so it can only refuse a move. A sleep note is a job cursor the client
   role can write (main's CF-TS6C-4): a forged one makes an unserved dedicated target pass
   `target_not_served`. Main admitted that class; a move adds one reader.

## The questions

**Meaning lost, also in files without a conflict.** None. For all 46 and 65 files that both sides changed,
the lines each side added over the merge base and the merged file lacks were listed; every one is a
resolution named below or a reworded comment. `tenant-db.ts`, `tenant-tables.ts`, `index.ts`,
`auth/{instance,signin-hooks}.ts`, `network-policy.ts`, `cron.ts`, `restore/{engine,outside}.ts`,
`lifecycle/{auto,operations}.ts`, `procedures/lifecycle.ts` lose no line of either side. Main's rule in
`docs/design/part-30.md` 2.21 ("the move refuses a tenant for which `removalBegun` holds, asked under
`lockTenant`, and one whose source is `read_only` already; it never takes that state over") is reworded,
and held by the code: see the next point.

**A deletion past its line beside a move** (`beginRemoval`, `openOperations`, `letWrite`). Right.
Main's mark is `tenant_fn.close_tenant_writes` (migration 1136): hosting `read_only` from `active` or no
row, for good. A move's window uses the same state.
- No deletion passes its line beside an open move: `beginRemoval` (`delete.ts:939`) asks `hasOpenMove` on
  the transaction that holds `lockTenant` and writes the mark; the answer `move` is a wait.
- No move is made beside such a deletion: `scheduleTenantMove` inserts only for a tenant that is `active`,
  read under `for no key update` (`move-schedule.ts:240`), and `mayDelete` needs `closed` under the same
  row. A reopening refuses while `removalBegun` holds, so `active` and "past the line" never meet.
  `openOperations` says the same once more, also for a failed one, at the schedule, before the copy and
  before the window (`preflight.ts:585`). The look before the insert is without the lock (brief 11b knows).
- Should they meet all the same: `HOSTED` (`preflight.ts:418`) refuses a `scheduled`, `copying` or `ready`
  move whose source is `read_only`; `letWrite` (`window.ts:264`) is the only place that sets a source
  `active` (searched), and does not while `removalBegun` holds; `openSource` (`clean.ts:196`) opens only
  for a move that had a window. The state `read_only` is stored on the platform with
  `read_only_started_at` before the source is set (`window.ts:160` to `185`), so a move's own `read_only`
  always has that time.
- Lock order: tenant row, then `tenant_moves`, in `scheduleTenantMove`, the switch and `deleteTenant`.
  The switch also updates the target's row of `platform.databases` after the tenant's row, within its
  5 s lock limit; nothing was found that holds a database row and then asks for an existing tenant's row.
- The tail count: one, main's `tails` (`delete.ts:1124`, `1228`, `1481`). A first wait gives `-tail-2`, as
  this track's `tailNumber` did. A restart of the purge past the last table forgets `tailFrom`, so its
  tail reads from the retain bound: both audit tables were empty by then, so it keeps more, never less.
- `deletionBegunSql`, `keyLostSql`, `DELETION_RUNNING_SQL`, `cancelOperation`, `lifecycle.setRetention`:
  this track's meaning on main's text; `removalBegunSql` is main's text, moved to `@erp/db`, letter for letter.
- Export: `notClean` and `restarted` both stand; a restart after a move makes the cursor anew, `notClean`
  with it (`export.ts:650`).

**`lifecycle/auto.ts`, step 1 (lines 154 to 168).** Safe. The statement matches `queued` only, so it
never meets a holder (a claim makes the row `running` in one statement). Before the line nothing is
removed: what is undone is the wait; the lease it leaves makes the tick run the cleanup (an unfinished
retained file), proven by the third case of `line.test.ts`. Past the line `removalBegunSql` keeps the row:
the tenant's database is shut for good by then and half its rows may be gone. `keyLostSql` leaves a begun
one out, so the tick still claims it and its own look ends it `switched_off` before the line.

**New writers of main.** In non-test code main adds direct tenant connections in `capacity.ts` (reads
sizes), `queue.ts` (the queue of a database) and `purge.ts` (`closeTenantToChanges`, `closeTenantUnless`,
`tenantRowsLeft`). The three of `purge.ts` go by the tenant's route and are called by a deletion only,
which waits for an open move and two minutes after a switch; `close_tenant_writes` leaves a `moved` or
`incoming` row as it is. Everything else (payments and their webhook, the pay page, voice, intake,
documents, knowledge, the assistant, the fleet ticks of experiments, revenue and record type moves) writes
a tenant through `getTenantDb` or the platform only; main's routes already read `hostingRefusal`. No new
online step, no new schema, sequence or identity, no trigger `enable always`. `runOnline`: main's
`requireLock`, then `refuseDuringMove`, the right order. `consumeDead` (`dead.ts:86`): for a tenant that
has moved neither the event is failed nor the job's `failed` called; when the platform cannot be read it
does what it did before, and the write then goes to the tenant's present database or nowhere.

**The 25 new tables** (3 and 22). Every one has a policy, none is `skip`; counted against the
`create table` lines of main's migrations. What makes a move right is the verification in the window,
which compares every copied row, so a wrong `since` or `open` costs time only. Read all the same:
the three invoicing tables have `id` and `type_id` as records do; every `update tenant.payments` in
`tenant-payments/` sets `updated_at`; the guards of payments and documents are plain triggers, which the
copy and the purge (replica mode) do not fire. The seven intake children were not read against their
writers.

**Sign-in, single sign-on, directory feed, members.** Both in force, in this order:
- `auth/router.ts`: policy, then the network list read ahead for every tenant (main holds a saved list
  without the key now), then the library; `signin-moving.test.ts` has the case without the key.
- `routes/sso.ts`: network refusal (`:235`), then `assertTenantWritable` (`:211`), then the provider's answer.
- `sso/membership.ts`: `requireSeat` (`:202`), roles, then `assertTenantWritable` and the membership with
  main's `seats` (`:159`). `scim/provision.ts`: `requireRoom`, then `addMembership`. `scim/users.ts:516`.
- `procedures/members.ts`: seats, the day's limit, `assertTenantWritable`, then `inviteMember` with `room`.

**A sleeping dedicated target.** `isServed` asks `databaseAsleep` only after no worker was seen, and that
answers true for a dedicated database alone. The switch sets `touched_at` in the transaction of the route.

**Speed.** `tablesAbove` is one statement of the same looks; a lane has no statement limit. `paceOf` skips
the count of backends only with no limit on them, which only the window sets.

**Weakened tests.** None beyond note 5. `logged.test.ts` has every name of both sides in `DIRECT` and
`OPENER`; `exports.test.ts`, the isolation inputs and the billing matrix hold both sides' entries;
`accounts.test.ts` now also proves that Stripe was asked before the stop.

## Not verified

- No full `pnpm verify`, no browser suite, no slow or replica test, no KPI, no hosted database.
- The builders' lists "Briefs that no longer match" were not checked line by line.
- `restore/**` beside a move (step 11b) and archives (11d) are not built and were not read.
- The seven intake child tables against their writers; a real worker that sleeps through a switch.

## For the later briefs

No brief must change. Three get a line: 11b (finding 1 is repaired; note 3), 14 (note 2), 16 (notes 3 and 4).

The first commit of this review (57d6bf884) carries the co-author line the coordinator named; the later
ones carry the one of the session that wrote them.
