# Spec of track TSAL0: the ground of part 52

What several tracks of part 52 would each have made "if it is not there" is made here once: the package `@erp/sales`, the measuring frame, a way to store a file the server made, followers and the nightly work, the register of erasers, the list of what an erasure must blank again, and what runs after a restore. No company notices anything: there is no screen, no procedure and no feature key. Design: `docs/design/part-52.md`, sections 4.4, 4.5, 4.6, 5.4 (A54-52-3, A00-52-3), 6.11, 14, 15; `docs/design/part-54.md` 4.4 and 4.5 for the followers and the lock; `docs/design/part-50.md` 4 for the erasers.

Step ids are `TSAL0S01` and so on; requirement ids `Q52.<n>`, from Q52.001. Migrations 5208 and 5212, no other. No feature key. Branch `claude/final-build-tsal0`.

Needs: TUI01 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/stock` shows a pure package: its `package.json`, its line in `tools/checks/layout.mjs` and its two in `.dependency-cruiser.cjs`. KPI commands stand in `tools/kpi/`, with `lib.mjs` (targets, readings) and a script each in `package.json`.
- `packages/server/src/files/system-file.ts` stores a file no member uploaded, as an attachment that waits for its scan and for a record that claims it. A file the server made itself is neither: it needs no scan and belongs to a row at once.
- `@erp/jobs`: `defineJob`, `defineSchedule({ name, job, everySeconds })`, `jobEvent(name, payload, { runAt })`, `onEvent`. A schedule sends one job per active company that has the job's feature; a run may answer `{ again: { afterSeconds } }`; a job whose feature is off is marked done (`packages/jobs/src/run.ts`). One waiting job per key.
- `packages/server-admin/src/restore/swap.ts` takes its run's own lock, then `lockBeforeSwap`, replaces the rows and runs the hooks of `registerRestoreReplay({ name, run(tx, { runId, tenantId, at }) })`. `REPLAY_REQUIRED` in `replay.ts` names the hook a table needs; `packages/server-admin/test/restore/guards.test.ts` compares the whole map. The swap raises `tenant.restore.applied`; the restore point is not in its detail.
- Not in `main` when this page was written: `packages/sales`, `packages/server/src/follow/`, `packages/server/src/privacy/`, `packages/server/src/jobs/after-restore.ts`, `packages/server/src/files/made-file.ts`, `tenant.redactions`, the lock `erp.restore`.
- **TPREP1 (S10) makes some of it too; TWRK1 (S10a, S10b, S14a) uses what this track makes, because it needs this track** (decided by the chain session of chain F on 25 December 2026). S01 looks what is in `main` by then and writes it into the branch notes. What is there is used as it is, or moved to the place named here when only the place differs; their tests stay green and unchanged but for an import path. What is missing is made here in the form below.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

**The ground**

- **Q52.001 The package.** `packages/sales` (new), name `@erp/sales`: pure, no clock, no database, imports nothing but `@erp/config` for types where needed; its lines in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`; an index without exports and one test that the package imports nothing it may not. TSAL1, 2, 8, 10 and others put their pure rules there.
- **Q52.002 The measuring frame.** `tools/kpi/sales.mjs` (new) with `--only <KPI>` and `--gate`, script `kpi:sales`. One file per KPI in `tools/kpi/sales/` (new), `{ id, target, prepare?, run }`, and one line for it in the frame. Several tracks add cases to one KPI: a KPI file has a list of cases by track. Without a case a KPI says "nothing to measure" and passes; `--gate` ends with 1 when a value misses its target, when a case threw, and when a KPI that was asked for by name does not exist. It makes a database of its own, as the other KPI commands do, and removes it.
- **Q52.003 A file the server made.** `packages/server/src/files/made-file.ts` (new), signature below. The bytes are written under a new file id; then one change writes the `file_objects` row (`kind` from the caller, `clean`, `sha256`, no uploader, `attached_at` now) and calls `claim`, which writes the caller's own columns only while its file column is empty. `claim` answers false: nothing is kept, the bytes are removed, the answer is `{ taken: true }`. Killed after the bytes or after the row: the next run ends with one file at the caller. The daily sweep never takes such a file, because it is attached.

**Followers**

- **Q52.004 The register.** `packages/server/src/follow/` (new). `defineFollowTable` tells the core of a table in the form of design 4.4 (`<id>`, `kind`, `want`, `done`, `due_at`, `tries`, `last_error`; key `(tenant_id, <id>, kind)`; no foreign key), with its feature, its stop, how its owner row is locked and whom to tell. `defineFollower` registers a kind. Names of tables and columns come from code only, are checked against `^[a-z_]+$` and are never built from data. A table the core does not know throws at start.
- **Q52.005 Wanting.** `wantFollow` adds 1 to `want` in the change of the caller, sets `due_at` to now or to `at` (never later than what waits already) and `tries` to 0, and queues the job of the table with ids only. It takes no lock on the owner row. Several ids and kinds in one call are written sorted by id, then kind. A kind nobody registered writes no row. `wantFollow` with the kind `others` wants every registered kind that begins with `others.`.
- **Q52.006 Doing.** The job, feature `core`, asks for the table's feature, the follower's own if it names one, and the stop; off or stopped: it ends and the row keeps waiting. Then in one change: lock the owner row (`lock: 'owner'`), read `want` as `seen`, run the follower inside a savepoint on what is there **now**, write `done = seen`, or `done = greatest(done, seen)` with `lock: 'none'`. **With `after`** the change of `run` commits without `done`; `after` then runs with no lock of ours, for a call that opens a change of its own (part 53's `applyAdvances`); a second change writes `done = greatest(done, seen)`. Killed in between, the row still waits and both run again. `want` grew meanwhile: it runs again. An owner row that is gone: done. `done` = `want`: nothing.
- **Q52.007 When it fails.** The savepoint is rolled back, `tries` rises, `last_error` keeps a code, `due_at` moves by 1, 5 and 15 minutes, 1, 2, 4, 8 and 8 hours. After 8 tries, or at once when the follower throws `followRefused(code)`, the row stops: `due_at` empty, `onGivenUp` once. `retryFollow` starts it again; so does a new want. `waitingFollows` tells a page what waits, by kind and code. **When `after` fails**, what `run` committed stays; a change of its own raises `tries` and writes `last_error` and `due_at` by the same rule, also for `followRefused`. Then both run again. `after` may run twice at once, so its call must bear a key of its own.
- **Q52.008 The sweep.** The schedule `follow.sweep`, hourly, wakes rows whose `due_at` is more than an hour past, for features that are on, in pages of 500, `for update skip locked`, a full page asking for the next. It is the one answer to a lost job, a feature that was off, a stop and a restore. A follower may name `maxAgeDays` when its table has the column `wanted_at` (the oldest wish not done): older is stopped with `too_old`.
- **Q52.009 Part 54 fits in.** With `maxAgeDays`, `followRefused`, `lock: 'none'`, a job name and a stop per table the core carries `tenant.work_follow` of TWRK1. TWRK1 needs this track, so the core is made here first: `defineFollowTable` takes the names of a table's columns (`names: { … }`), and TWRK1 registers its table 5403 and keeps `defineOrderFollower` and its `wantFollow(c, orderId, key)` as thin functions over it.

**The night**

- **Q52.010 One job for the night.** `defineNightly` in `packages/server/src/follow/nightly.ts` (new). The job `sales.nightly` starts once a day for each company. A company without one registered feature on ends at once and queues nothing. For the others the work lies between 01:00 and 05:00 in the company's time zone, at a minute that comes from its id, so that 5,000 companies are spread over the 4 hours. At that minute one job `sales.nightly.part` per registered part whose feature is on is queued, all in one change.
- **Q52.011 Each part alone.** A part runs only for its own feature, looked at again when it starts; one that throws is repeated by the queue and stops no other. `run` may answer `{ again: true }`, which gives it a run of its own for the next page; a run has 45 seconds. Twice in a night, or killed: a part looks first and then acts.

**An account that does not pay**

- **Q52.022 Read-only or shut: our jobs wait.** `packages/server/src/middleware/stage.ts` refuses people in a workspace that is `restricted` or `shut`; jobs were never asked. So every job names `account: 'waits' | 'records'`, the one rule of all parts (TBUY6, Q49.99; part 49, 4.6): in these two stages the handler of a job that `waits` is not run, a schedule passes by, a job from the queue comes again after 3,600 s, neither done nor failed. TBUY6 makes the member, `accountOpen` in `packages/jobs/src/account.ts` and the check `job-account`; when it is not in `main` this step makes them exactly so and TBUY6 finds them. The core of followers and the night wait; `person.erase` and the erasing after a restore are `records`, because no stage stops a deletion of personal data; the hourly sweep does not, because it writes the pause of Q52.023, and wakes nothing meanwhile. `records` is only for what writes down something that has already happened outside (a payment, a bank's or a signing service's answer, a letter that came in), gives a buyer his money back, deletes personal data, or protects somebody who is not our customer; design 6.11 classes each job.
- **Q52.023 The time does not run meanwhile.** `5212_account_pauses.sql`: `tenant.account_pauses` (`id`, `from_at`, `to_at` null, `moved_at` null; restore `keep`; one open row at most). The hourly sweep (Q52.008) and the runner write it: locked and no open row: one with `from_at` = `restricted_at` of `billing_stage`; open again: `to_at` and the job `account.reopened`. `onReopen({ key, page(c, { from, to, after }): Promise<{ after: string } | null> })` registers one line per kind of time limit: it moves what was still running at `from` by the length of the pause, in pages of 500, once per pause (each row keeps the id of the last pause that moved it). `pausedNow(tx)` says whether a pause is open, for whoever reads a time limit: **a limit that runs out in a pause is not over.** Registered by TSAL2 (offers with their holds), TSAL8 (reservations), TSAL11 (requests for a signature with their links), TSAL17 (links and reminders), TSAL18 (times to the first answer).
- **Q52.024 A link in a locked workspace** says a kind sentence, "This cannot be answered at the moment. Please speak to us; nothing is lost.", with the company's name. `restricted`: the offer or the paper with its file can still be read; `shut`: the sentence alone. Yes, no, question, code and signature are refused with it (`account_paused`) and write nothing. Open again: the same link works and has the time of the pause added. TSAL11 brings this into part 50's route module, which today answers 404 while `shut`, and `extendActionLinks(c, { action, subject, by })` (A50-52-4), which may go past the 90 days by the length of the pause.

**A person goes, and a restore**

- **Q52.012 The register of erasers.** `packages/server/src/privacy/erasers.ts` (new) in the form of part 50: `registerPersonEraser`, `registerMemberEraser`, and `runPersonErasers`, `runMemberErasers`, which T12I calls in its own change (and tests until then). The order of the list is the order of work, and a comment in the file says so: a part whose data hang on another part's stands before it (`processes` before `checklists`). The first that refuses ends the whole erasure with its code; nothing is kept. No eraser reads a feature key: what was stored is erased although a module is off. `eraseHash` stays TPREP1's.
- **Q52.013 The lock of the restore.** `lockAgainstRestore(tx)` in the same folder: `pg_try_advisory_xact_lock_shared(hashtextextended('erp.restore:' || tenant, 0))`, before the first row lock; not granted: `restore_running`. The swap takes the same lock whole, directly after its run's own lock and before `lockBeforeSwap`. This line is the restore's code: tell the chain session before S04 (TWRK1S14a says the same; whoever is second finds it there).
- **Q52.014 What must be blanked again.** `5208_redactions.sql`: `tenant.redactions` (`id`, `for_id uuid`, `type_id text`, `record_id uuid`, `field_ids text[]`, `state` `pending` or `done`, `at`, `done_at`), restore kind `keep`; one pending row per `for_id`, type and record (unique index); index `(tenant_id, state, id)` and `(tenant_id, type_id, record_id)`. `redactLater` adds to the pending row the union of the fields, or writes one. It holds ids only, never a value. T12I works pending rows off (audit and history); until then they wait and an erasure is not reported as done.
- **Q52.015 A restore brings nobody back.** The hook `privacy.redactions` in `packages/server-admin/src/restore/redactions.ts` (new), with `redactions` in `REPLAY_REQUIRED`: inside the swap it sets every row to `pending` and hands the rows whose `at` is later than the restore point less one minute, by type, in pages of 500, to the cores in `packages/server-admin/src/restore/sales-erasures.ts` (new; one line a track: type ids and a function of `(tx, records)`), which empty the same fields again. A core takes no lock of the restore, sends nothing and knows no key. A row of a type without a core stays pending for T12I and is no error. T12I adds its own work to this hook and needs no second one.
- **Q52.016 After a restore.** `packages/server/src/jobs/after-restore.ts` (new) hears `tenant.restore.applied`, feature `core`. The member `at` (the restore point) is added to the event's detail in `swap.ts`. `afterRestore` registers a piece of work with one line; each is a chain of its own in pages of at most 500, each page queues the next in the same change with the restore point in its payload, so that one that fails stops no other. Twice is once: a piece reads first. A restore whose event has no `at` (one from before this track) takes the time of the event.
- **Q52.017 `erp.sales_erase`.** The setting that lets an eraser of part 52 past the guards of 4.3 is set only in files `erase.ts` of the areas of part 52, for their own statements, and emptied after them. The check `sales-erase` in `tools/checks/` (new) refuses it elsewhere in code; migrations may read it.

**The signatures other tracks build on** (frozen with S05; a change goes through `docs/DECISIONS.md` and names every caller)

```ts
defineSalesKpi({ id, target, cases: { track, run(ctx) }[] })
storeMadeFile(db, { actor, action, object, kind, name, contentType, bytes, claim(tx, { fileId, sha256 }): Promise<boolean> })
  // → { fileId, sha256 } | { taken: true }
defineFollowTable({ table, idColumn, job, feature, stop?, names?, lockOwner(tx, id): Promise<Row | null>, onGivenUp?(c, { id, kind, code }) })
defineFollower({ table, kind, lock: 'owner' | 'none', feature?, maxAgeDays?, run(c, { id, owner }), after?(ctx, { id }) })
wantFollow(c, { table, id, kinds, at? })      // id: one or several
retryFollow(c, { table, id, kind });  waitingFollows(tx, { table, id });  followRefused(code)
defineNightly({ key, feature, run(ctx): Promise<void | { again: true }> })
defineJob({ …, account: 'waits' | 'records' })   // TBUY6's, or made here
onReopen({ key, page(c, { from, to, after }): Promise<{ after: string } | null> });  pausedNow(tx)
registerPersonEraser({ key, erase(c, { subject, emails }) });  registerMemberEraser({ key, erase(c, { userId }) })
lockAgainstRestore(tx);  redactLater(tx, { forId, typeId, id, fieldIds })
afterRestore({ key, page(c, { at, after }): Promise<{ after: string } | null> })
```

## Questions answered

- **Q52.018 A follower's feature is off for a month?** Its rows wait and cost one index read an hour; on again they run within the hour, on the world as it is.
- **Q52.019 Two companies, one job?** Every row, job and part is one company's; the core reads only through `getTenantDb` of the job's company, and `tenant.redactions` is protected like every table.
- **Q52.020 What if TPREP1 is built at the same moment?** (TWRK1 comes after: it needs this track.) The chain session puts the files of "Owns" on the board before S02 and S04. The second one to merge takes what is there.
- **Q52.021 Does it cost a company without sales anything?** One short job a day that ends at once. No page asks one more query.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`, with cases on tables and parts of the tests' own.

| KPI | Target | Step |
| --- | --- | --- |
| KSAL4 | a wish, a follower, a made file and a page after a restore stopped after each write and started again: all or nothing at once, whole after the next run, 0 done twice | S02, S04 |
| KSAL12 | queries of the home page and a list: the same number as before | S05 |
| KSAL13 | 0 marked values of an erased person of a table of the tests' own, also after a real swap | S04 |
| KSAL16 | the night over 5,000 companies, 500 with a part: ended within its 4 hours, no company longer than 60 s, twice changes nothing (TSAL8 measures it again with real parts) | S03 |

## What changes for people using the app

- Nothing. An admin who restores a company notices only that an erasure started in that moment is refused with "a restore is running, try again later".

## Independent review

**Fable, high** for S04, by somebody who did not see the work: an eraser that starts during a swap; a swap that starts during an eraser; a value that comes back; a list that names a person; a hook left out; another company's rows. **Opus, high** for the followers and the night: a wish that is swallowed, a deadlock with a caller that holds a unit or an invoice, a row that runs for ever, a part that runs for a feature that is off.

## Frozen clauses changed

None expected. The members `at` in `tenant.restore.applied` and the entry in `REPLAY_REQUIRED` are additions; if `test/contract` names either, S04 writes the clause and the reason into `docs/DECISIONS.md`.

## Owns

`packages/sales/**` (the frame; its rules belong to the tracks that write them), `tools/kpi/sales.mjs`, `tools/kpi/sales/`, `packages/server/src/files/made-file.ts`, `packages/server/src/follow/**`, `packages/server/src/privacy/{erasers,redactions,restore-lock}.ts`, `packages/server/src/jobs/after-restore.ts`, `packages/server-admin/src/restore/{redactions,sales-erasures}.ts`, the check `sales-erase` (all new, or moved here); one line each in `packages/server-admin/src/restore/{replay,swap}.ts` and a second in `swap.ts` for `at`, a case in `packages/server-admin/test/restore/guards.test.ts`; `tenant.redactions`, `tenant.account_pauses`, migrations 5208 and 5212; `packages/server/src/jobs/account-pause.ts`, and, when TBUY6 is not in `main`, `packages/jobs/src/account.ts`, the check `job-account` and `account` in `packages/jobs/src/{registry,run}.ts`.

## Out of scope

The table `sale_follow` and every follower, part, eraser and core with a business meaning (their tracks); `defineOther` (TSAL5 or TSAL9); `follow-agreements.ts` (TSAL4 or TSAL13); `takeFiles` and `eraseHash` (TPREP1); blanking audit and history and the procedure that erases (T12I); the packages `agreements` and `campaigns`.

## Decisions taken by default

- The parts of the night are jobs of their own under one nightly job: so one that fails is repeated alone, and nothing has to remember how far the night came.
- The night is the company's night, not UTC's. When the daily start drifts past a company's minute, one night in years is left out; every part looks at what is there, so the next does it.
- `sales.nightly` keeps its name although it also serves inbox and contacts: ten specs name it.
- The hook is called `privacy.redactions` and not after sales, so that T12I adds to it instead of replacing it.
- Bytes whose change was killed stay in the private store without a row, as today with `storeSystemAttachment`; nobody can reach them.

## Early starts

None is needed: TUI01 is the only need and only sets the order. S01 to S04 have no file in common and can be built side by side after S01's look at `main`. Every other track of part 52 but TSAL4, 5, 7 to 10, 12 to 14, 16 and 17, which need another one first, waits for this one: build it first.

## Step outline

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL0S01 | Ground and measuring frame | `packages/sales`, `tools/kpi/sales.mjs`, `made-file.ts`; the look at what TPREP1 made | the package's imports; a KPI that misses, throws, is unknown, has no case; a made file: killed after the bytes, after the row, eight at once, `claim` false, not taken by the sweep | opus, high | opus, high | Q52.001 to Q52.003 |
| TSAL0S02 | Followers with sweep | `follow/{table,want,run,sweep}.ts` | on a table of the tests' own: 8 at once; wanted while it runs, also while it fails; killed; failed after a partial write; eight tries, one notice; refused, tried again; `lock: 'none'` with a later want; with `after`: killed between the two changes, the owner can be locked by others while `after` runs, `after` fails 8 times: one notice, `after` at once in two jobs; feature off for a day; 5,000 waiting; two callers with the same ids in both orders while they hold other rows; `others`; owner gone; two companies | opus, high | opus, high | Q52.004 to Q52.009, Q52.018, Q52.019 |
| TSAL0S03 | The night, and an account that does not pay | `follow/nightly.ts`, KSAL16; `account`, 5212, `account-pause.ts` | a company without a feature; two zones, a day with 23 hours; one part throws, the others run; pages; feature goes off in between; twice; killed; read-only and shut for 10 days: no handler ran, no follower, no part, then each once; a limit that ended on day 3 is over 10 days later; two pauses; the move killed between two pages; past due only: all as ever; a planted job without the member fails the check | opus, high | opus, high | Q52.010, Q52.011, Q52.021 to Q52.024 |
| TSAL0S04 | Erasers, redactions, after a restore | `privacy/`, 5208, the lock in `swap.ts`, `redactions.ts`, `sales-erasures.ts`, `after-restore.ts`, check `sales-erase` | through the **real swap**: erased, restored, still erased; entered after the erasure and before the point: stays; an eraser during a swap refused, a swap during an eraser waits; a restore without the hook refused; the second eraser refuses: nothing kept; fields joined; 1,200 rows; one piece after the restore fails, the others go on; an event without `at`; KSAL4, KSAL13 | opus, high | fable, high | Q52.012 to Q52.017, Q52.019, Q52.020 |
| TSAL0S05 | Acceptance, documents and review | ARCHITECTURE, HOWTO ("Register a follower", "a part of the night", "an eraser", "work after a restore", "a KPI of part 52"), `docs/DECISIONS.md` with the frozen signatures, the "ready" message with its Deploy line; the findings of the review of the whole repaired, with a test each | the acceptance below; every signature above called once by a type test that later tracks may not change | opus, high | fable, high | all |

## Acceptance of the track

1. A module of the tests' own registers a table and a follower in under 30 lines and needs no file of the core.
2. A follower stopped at any write ends whole after its next run; a wish that comes while it runs is done too.
3. At night only the companies with a part have work, each part alone, all within 4 hours.
4. A person erased, the company restored to the day before: nothing of the person is back, and the list says what T12I still has to blank.
5. The tests of TPREP1, if they are in `main`, are green and unchanged but for import paths.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0; K1, K2 and K4 as before.

## Deploy

Deploy: migrations 5208 and 5212 run; no variable is needed; nothing changes for anybody.
