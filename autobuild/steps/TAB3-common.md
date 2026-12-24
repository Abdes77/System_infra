# TAB3: what every step of this track shares

The track is the brake of the test engine (design part 43): a version of something is checked before it acts, a winner waits for staff or is put into use, and the previous version comes back by itself. In code a test is an **experiment**. Your brief is the whole task: do not read `docs/DECISIONS.md`, `autobuild/SPEC.md`, other steps' briefs or other designs.

## Words

- **Kind**: a sort of thing that can be tested, registered in code. A **family** groups kinds. **Subject**: the one thing a test is about; one open test per subject. **Version** `a` to `d`: `a` was in use at the start, so it is the safe one; the others are **challengers**.
- **Unit**: who keeps a version (a person, a visitor, a company, a case). **Drawn**: given a version by chance. **Counted**: its result enters the figures. **Stage**: a time with fixed shares, in parts of 10,000.
- **States**: `draft` → `running` → (`waits` →) `watching` → `ended`; `running` → `ended` is always possible. `watching`: the winner is in use and watched for 14 days, `a` keeps 10 %.
- **Act**: something a version does (`use`, `charge`, `send`). **Limit**: an act, a fact about it, a comparison, a value; fixed in code or from the staff's list. `never` limits stop a version, `most` limits are counted. **Touch**: an act that a limit refused.
- **Two homes**: tests about things of the platform are rows of schema `platform`, tests about a tenant's own things rows of schema `tenant`.

## What always holds (design 5.7; every step is judged by it)

1. No act of a version passes a limit. 2. A dropped, returned or unchecked version is never given out. 3. A unit gets one version while a test runs; only a drop, a return or a switch changes it, and only to a version in use. 4. Nobody but a staff member applies a winner in the mode *show staff first*, or while the limits are not complete: not the AI, not a kind that watches itself. 5. A test never writes a limit, a mode, a goal or a version after its start. 6. Two processes that move the same test: one wins, the other changes nothing. 7. Signup and every version in use go on working with an empty list, an incomplete one, a new currency, a silent watcher and a return that is not finished. 8. After an undo, what is in use is what was in use before, or the undo is refused because somebody changed it since.

## Rules

- **All rules of the guard are in `packages/experiment-rules`** (`checkFacts`, `missingCodes`, `limitsComplete`, `chooseVersion`, `nextMove`, and in src/policy.ts `modeInForce`, `valueFaults`, `withEngineValues`, `engineLimitsHold`, `touchEffect`, `recheckEffect`, `heldTo`, `applyRefusal`). This track feeds them and does what they say. A condition of a rule written in another file is a fault: which version is in use says `heldTo(test, key) === 'skip'`, who is held to the engine's two limits `engineLimitsHold`. A rule that is missing is added there, with its tests, and `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` and `--plant all --gate` are run again.
  **Every builder of TAB3S08a to S10b may do that**, without a word under its `Owns`: src/policy.ts, src/index.ts, test/policy.test.ts and test/surface.test.ts are open to it, the other files of the package stay as they are (TAB3S09b opens the few it names), and the gate of each of these steps, and of S13 and S14, runs the package's tests, KTB 6 and the planted faults. In S11, S12, S15 and S16 the package is closed: a rule that is wrong or missing is `STATUS: BLOCKED` there.
- **What earlier steps left for yours.** Before you build: `grep -n -A25 '^For later steps' autobuild/reports/TAB3*.md autobuild/reports/TAB1S*.md` and follow the lines that name your step or a file you change.
- **Names in the briefs.** TAB7 and TAB1 up to its step S12 (854f2429d: staff procedures, `tools/kpi/experiments.mjs` with KTB 1 to 4, the attack suite) are merged here, and the briefs of TAB3S08a to S16 were compared with that code on 24 December 2026. Still to come from TAB1: S12b (a fresh list of open tests that callers share) and S13 (its documents). The first thing you do is `node autobuild/steps/tab3-checks.mjs needs <your step>`. Where a name differs from the code follow the code, never change what is required, and write it under `Settled details:`. When the need is not merged, report `STATUS: BLOCKED`; never write a stand-in for another track's module or table.
- Tenant data only through `getTenantDb(tenantId)`; tenant writes only through `commitChange` (audit row and outbox entry in one transaction). Platform tables: staff processes through `authDb('admin')`, a tenant's process only through `platformApi()`. No SQL names a platform table and a tenant table together: they may be in different databases.
- Ids from `newId()` (`@erp/db/id`); times in UTC; money in minor units with a currency code; conditions are JSON, never code; no `eval`. The clock is an argument in every function that decides by time.
- Migrations of this track: 4320 to 4329, additive, never edited after they were applied anywhere but here; 4300 to 4309 belong to TAB1 and are applied. 4320 to 4324 are given out by the briefs; everything later, a repair too, is a new file with the next free number from 4325 on (`create or replace`, grants repeated). A new column, check or index also goes into `packages/db/src/schema/{platform,tenant}.ts` and the test that compares it with the catalog.
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a catalog. **No screen, no browser test**: a wish for a screen is a line `Screen:` in your report.
- Nothing may stop a hosted app from starting. No page of the app asks the test engine. A job ends within 20 seconds.
- **Files of track TAB2, never touched here**: `figures.ts`, `measure.ts`, `totals.ts`, `report.ts`, `baseline.ts`, `goals/` in either `experiments` folder, `packages/server/src/billing/{revenue,events}.ts`, migrations 4310 to 4319, `revenue_put`. In shared lists (tick steps, tenant-tables.ts, tenant-rows.ts, client-role.extras.json, outside.ts, delete.ts, contract.ts, platform-api.ts, the frozen test, isolation inputs, tools/kpi/experiments.mjs) add your own lines and move nothing.
- **Tests that hold a whole list grow by your line** and count as named under your `Owns`: the exports of `@erp/server/experiments` (`packages/server/test/experiments/kinds.test.ts`), the names of the tick steps (`packages/server-admin/test/experiments/tick.test.ts`, `packages/server/test/experiments/tenant-tick.test.ts`), the comment with the codes in `errors.ts`. The helpers inside `store.ts` and `tenant-store.ts` (`find`, `locked`, `update`, `record`, `PROCEDURES`; `commitMove`) are private; `movePlatformTest(tx, id, decide)` and `moveStored(db, actor, action, id, decide, commit?)` are exported to their folder: one or several moves of the locked row, each with its event. Export to the folder what your step needs, never through `index.ts`, and never write a second one.
- **Test tools that are there**: `packages/server/test/experiments/{stand-in-kinds,priced-kinds,planted-tests,platform-tests,faulty-db,job-context}.ts` (kinds, kinds with two limits of staff and their saved list, rows of a tenant, rows of the platform, a process that dies between two writes: `dying`, `dbFaults`, the context of a job), packages/server-admin/test/experiments/gate-sides.ts (both homes behind one face), `openSeamForTests` in `open.ts` and `policySeamForTests` in `policy.ts` (clock and reads, the switch among them), `adminTestApp` of packages/server-admin/src/testing.ts for staff procedures (packages/server-admin/test/experiments/procedures.test.ts). All test files share one database: **the switch `all` is never committed**, it would switch off every file that runs beside yours (the seam, or a transaction that is rolled back; a kind or tenant of your own may be switched off); a step over platform tests may move only the tests of its own file (the seam `kinds` of the tick, TAB3S05).
- **Use existing code** (builder rules 14 and 15). Look first in this repository: a second copy of something it has is a fault. A piece that is not specific to this product (a proxy, a statistic, a parser): one short search, installed packages, then the npm registry, then GitHub; MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL only; nothing from the projects `CLAUDE.md` names or from n8n; a copied file gets its row in `THIRD_PARTY.md`. This track has no channel or connector, so nothing is ported from Customer-Support.
- Never weaken, skip or loosen a test or a check, never raise a limit. Never edit `autobuild/steps/**`.
- Decisions the brief leaves to you: one line `- TAB3S<nn>: …` in the last section of `docs/DECISIONS.md`, `## Final build, track TAB3` (the first step that needs it adds the heading at the end of the file). Do not read that file, only append (`tail -n 30` is enough).

## One lock order

Every transaction takes what it needs of this list, from the top down, and never goes back up. What it has to know before the first lock (kind and subject of a test) it reads without a lock and compares again once it holds the row (a draft may have been replaced by one about something else: `changed_since`).

1. `lockSubject(tx, { kind, subject }, tenantId?)`, an advisory lock of the transaction (`packages/server/src/experiments/locks.ts`; the locked row is then compared with what was read before by `mustBeAbout(row, seen)`; on the platform with the key TAB1's start uses, `platform.experiments:<kind>:<subject>`, in a tenant with the tenant's id)
2. the test's row, `for update`; one transaction holds one test's row
3. in a tenant, for a start by the AI: the advisory lock on tenant and kind
4. the rows of `platform.experiment_kinds` through `policyIn`, one after the other in the order of their keys; a missing row is made at its turn, never before (a tenant's transaction cannot lock them: it reads)
5. the apply's row, then what the kind's own `apply`, `undo` or `finish` locks
6. the touch's row, events, audit row

| Who | Takes |
| --- | --- |
| start, **stop of any open test**, decide, apply, undo, the end after 14 days, closing | 1, 2, then what it needs |
| new shares, a touch, a drop, recheck, `waits`, the watch's other moves | from 2 on; they change nothing that is in use |
| save of a list, change of a mode | 4 only; tests and what is in use are read without a lock |
| create and replace of a draft | 2 only: a draft is not open |
| a function of the platform called for one tenant (index row, touch, switch) | the tenant's row in `platform.tenants` `for key share`, then its own row, nothing after; the deletion of a tenant takes them in the same order |
| the confirmation `watched_until` of many tests | their rows in the order of their ids, `skip locked`, and nothing after |

`commitChange` takes a shared lock on the tenant's records before point 1 and writes audit row and outbox entry after point 6; nothing of this track touches that. A count on the platform for a tenant's test, and the index row, come after the tenant's commit. Whoever adds a transaction adds it to this table in the report (`Settled details:`), and a test runs it at once with an apply and a stop.

## Connections, and `rev`

- **A platform transaction takes no second connection.** `authDb` and `platformApi` of one role share one pool of **4** per process, and such a transaction has no time limit: when one holds a lock, three others wait for it and the first asks for another connection, all hang for ever, and PostgreSQL sees no deadlock. So everything read inside one goes through its `tx`: every helper takes the connection as an argument, and a kind is asked with `platformApiIn(tx)` in its `Reader` (`readerOn(tx)` of packages/server-admin/src/experiments/policy.ts).
- **In a tenant's change** a kind reads over the same transaction: `db` of its `Reader` is `{ tenantId, read: (fn) => fn(tx) }`. A tenant's change may ask the platform (`policyOf`, `experiment_off`); a platform transaction never waits for a tenant.
- `armFor`, `tenantArmFor` and `reportTouch` open changes of their own: nobody calls them inside an open transaction. Their comments say so.
- A failed statement ends a transaction of this driver for good, also after `rollback to savepoint`. A savepoint only takes back statements that worked.
- **Whoever decides on what he read passes the `rev` he read**: new shares and stop take it (`setPlatformShares(tx, id, shares, by, now, rev)`, `stopPlatformTest(tx, id, why, by, now, rev)`; in a tenant `opts.rev`), and every move this track adds takes it in the same place. It is compared under the row's lock, after the state; another one is `changed_since` and changes nothing. Not passed by who asks the locked row again (a touch) or must act whatever moved (a wanted return, closing).

## Commands

- `pg_ctlcluster 16 main start` before any database command. On a fresh machine `pnpm db:setup`, then the three migrations.
- After a migration: `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`. An applied file whose text changed is refused. While you still change a migration of your own step, drop the local databases first (`databases` in `tools/db/lib.mjs`; `runuser -u postgres -- dropdb --force --if-exists <name>`), then `pnpm db:setup` and the three commands again.
- The three phases every step passes: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **One full `pnpm verify`, last**, when every file but the report is final. Every step runs it. It takes up to 30 minutes, so it runs in the background and you edit nothing meanwhile: `bash autobuild/steps/tab3-verify.sh start TAB3S<nn>`, then `bash autobuild/steps/tab3-verify.sh wait TAB3S<nn>` (tool timeout 600000 ms) again and again until it prints `VERIFY-END exit <code> in <n> s`. Only exit 0 counts. The report then holds the line `Verify: exit 0 in <n> s` with that number. The gate does not run it again: it compares this line with the record of the run and refuses it when any file outside `docs/` and `autobuild/` is another one than that run saw. Slow? A bloated `erp_test` is the usual cause: `runuser -u postgres -- vacuumdb --full --analyze -d erp_test` while no test runs (the script does it by itself above 1 GB).
- A failing test that is not yours: run that file alone. If it passes alone, write it under `Flaky:` (file, test, runs) and run the full verify again with nothing beside it. If it fails alone too, report `STATUS: BLOCKED` with the output. Do not repair another track's test.

## Report

The gate looks for the lines your brief names. Write each as plain text at the very start of a line (no list mark, no bold). Besides what `autobuild/RULES.md` asks: `Rule 14:` (what was searched and used, or "nothing generic"), `Settled details:` (what the brief left open and you chose), `For later steps:` (names, signatures or behaviour that differ from the brief).

## For every reviewer

You did not see the work. Duplicates of code this repository already has are a MUST, and so is a condition of a rule outside `packages/experiment-rules`. If you changed a file, run the step's own commands and the three phases until they pass; you do not run the full `pnpm verify` (this replaces 'keep "pnpm verify" passing' of your prompt: the next step's full run covers your change). The exceptions are the reviews of TAB3S07 and TAB3S14, whose briefs say so. A repair of an applied migration is a new migration from 4325 on.
