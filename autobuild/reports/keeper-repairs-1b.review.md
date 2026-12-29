# Independent review: keeper's repairs 1b, one JSON encoding

Branch `claude/keeper-repairs-1b-c`, head `999d2bf8c`, diff `0255113b2..HEAD` (37 files).
Reviewed 24 December 2026 by a reviewer that did not see the work being made.
"RUN" means I executed it. "READ" means I only read the code. "INFERENCE" means I concluded it.

## Verdict

**The code change is right. I found no fault in the product code.** One line of the Deploy text is
incomplete in a way that hides affected customers from the operator: that is the one MUST, and it is
a change of text only. Four SHOULD items follow: one test leaves a harmful row behind, one code
change has no test, the table test misses one kind of connection, and the static check lets some
forms through that its own header says it refuses.

What I proved by runs:

- The table test fails on the old code for exactly the two faulty connections (7 kinds red: the
  platform pool as client, admin and migrator, each with and without a transaction, and `connect`),
  and passes there for every other kind.
- In 1,524 test files (staff, server, db, jobs, records, permissions, config, knowledge, tools) a
  recorder on the platform pool and on the migration connection saw a text reach a json parameter in
  only three product places: `plans.save` (description), `trials.offers.save` (limits, insert and
  update) and `saveState` of an online step (which now sends `JSON.stringify(state)` on purpose).
  Every other json parameter there is an object. No plain text that is not JSON was seen.
- Sign-in, billing and provisioning send objects only; an object is sent byte for byte the same by
  the old and the new types (script, 14 values times 2 casts, 0 differences). Reads are the same
  too (18 queries times 3 ways of sending, 0 differences).
- With every plan and every trial offer forced into the old form by a trigger, 196 test files of
  the staff API, billing, sign-up, limits and network pass; the 6 reds all compare the raw stored
  value, not a reader.

## MUST (blocks the merge)

### M1. The Deploy text tells the operator to look at the wrong set of offers

`docs/BUILD_REPORT.md:6616-6617`:

> Look at the offers first: `select scope, code, plan_key, limits from platform.trial_offers where status = 'active'`.

The failing path: `platform_api.billing_state` reads the limits of the offer a trial started on by
its id, whatever the offer's status (migration `0641_billing_state.sql:168-172`, unchanged by 0645;
I read the live definition in the test database). Staff can end an offer while trials still run on
it (`trials.offers.end` only sets `status = 'ended'`). So a trial on an ended offer whose limits were
saved as a JSON string also gets those limits from the release on, and the query does not show it.

Proof (RUN, one transaction as the superuser, rolled back, nothing left): a tenant in trial on an
offer with `status = 'ended'` and limits in the old form. `billing_state` answered
`trialing`, `trial_limits` = `"{\"email.external\":0,\"seats\":1}"` (a JSON string, which the new
`objectOf` turns into the limits). The Deploy query found 0 rows for that offer.

What to write instead (text only, no code): the offers whose behaviour changes are the ones in the
old form that a running trial points at, for example

```sql
select o.id, o.scope, o.code, o.plan_key, o.status, o.limits #>> '{}' as limits,
       (select count(*) from platform.tenant_billing b where b.trial_offer_id = o.id) as tenants
  from platform.trial_offers o
 where jsonb_typeof(o.limits) = 'string'
   and exists (select 1 from platform.tenant_billing b where b.trial_offer_id = o.id);
```

I did not run this statement against data; check it before it goes into the report.

In the same bullet, `docs/BUILD_REPORT.md:6615-6616` says "A trial whose offer has lower limits than
its plan meets them". That is narrower than the code (READ, `packages/server/src/middleware/allowance.ts:53`):
every key of the offer wins over the plan, also a higher one, and also keys the plan does not have
(`email.external`, `rate.key`, `ai.tokens_month`, `storage.bytes`). Say "the offer's limits take the
place of the plan's, key by key".

## SHOULD

### S1. The new billing test leaves an old-form plan in the shared test database

`packages/server/test/billing/self-service.test.ts:177-189` makes the plan `ssold…` (public, active),
turns its description into a JSON string and never removes it or turns it back.

Proof (RUN): before the file ran, 0 plans had a description that is not an object; after one run at
head, 1 (`ssoldbd0a86d86737`, public, active, `string`). With that row in the database, the same
test file on the code before the repair fails 6 of 17 (`billing.plans` answers 500); after I turned
the row back into an object it passed 17 of 17. `autobuild/FINDINGS.md` names this very effect as the
cause of the two reds in the earlier experiment.

On this branch nothing fails, because every reader accepts the row. But any run of code without the
repair on the same database (a worktree of `main`, a bisect, another chain if it shares the
database, which I could not find out) goes red and stays red until the row is gone. The staff test
(`packages/server-admin/test/json-encoding.test.ts`) removes its rows; this one should turn the
description back, or delete the plan, in a `finally`.

### S2. The change of `saveState` has no test

`packages/db/src/online.ts:123` now sends `JSON.stringify(state)` in place of `sql.json(state)`.
The change is right and needed: with the new types `sql.json('abc')` is refused and `sql.json('12')`
is stored as a number (RUN, script). `docs/DECISIONS.md` records this as a ruling.
But no test holds it. Planted (RUN): `sql.json(state)` put back, and the bare `state` sent: 9 test
files that run online steps, 63 tests, all green both times. One test that saves a text state
(`'abc'`, `'12'`, `'{"a":1}'`) and reads the same text back would pin it.

### S3. The table test has no row for the snapshot pool

The task asked for a table test per kind of connection. `poolFor` in `packages/db/src/snapshot.ts:168`
takes parameters like the tenant pool and is not in the table. Planted (RUN): the types taken off
that pool: `packages/db/test/json-encoding.test.ts`, the staff table test and both snapshot test
files stayed green (4 files, 44 tests). Only the static check noticed. The other connections that
are only held by the static check (`role-safety.ts`, `snapshot-fake.ts`, `scratchQueue`,
`tools/perf/csv.ts`, `tools/standby/roles.mjs`, `tools/rehearse/hosted-restore.mjs`) send no JSON
parameter today (READ), so for them the static check is enough.

### S4. The static check passes forms its header says it refuses

`tools/checks/json-types.mjs:6-9` says it refuses "a way of loading it this check cannot follow".
These loaded the driver and opened a connection without the types, and the check answered "ok"
(RUN, each as a new file in the mut worktree):

| Form | Where the check misses it |
|---|---|
| ``(await import(`postgres`)).default(u)`` (a template literal) | `isDriver`, line 44, knows only a string literal |
| `const name = 'postgres'; (await import(name)).default(u)` | the name is not in the call |
| `import('post' + 'gres')` | the same |
| `createRequire(import.meta.url)('postgres')` | line 162 knows only a callee named `require` |
| `const load = createRequire(import.meta.url); load('postgres')` | the same; `tools/perf/lifecycle-postgres.mjs` already loads the driver through `createRequire`, so this form is the likely one |
| the default export of `tools/kpi/experiments-statements.mjs` or `tools/perf/lifecycle-postgres.mjs` called without types, from `tools/` and from `packages/server/src` | both files are on the list as "the driver itself"; nothing looks at who imports them |
| `const JSON_TYPES = {}` in an inner scope, or a parameter named `JSON_TYPES`, then `types: JSON_TYPES` | names are not resolved by scope |
| `JSON_TYPES.jsonb.serialize = JSON.stringify` after the import | not looked for (the table test would see it only if the product did it) |

The first, fourth and fifth are cheap to close. For the rest the header should say that the check
cannot see them. The check also reads only `apps/`, `packages/` and `tools/`: `e2e/db.ts` opens a
connection without the types today (it sends no JSON parameter, READ), and a new top-level folder
would not be read at all (RUN: `scripts/x.mjs` passed).

### S5. What else the Deploy text leaves out

All of this is INFERENCE from reading, except where marked.

- **Side by side.** While old and new client servers both serve, one tenant in trial gets the
  offer's limits on the requests a new server answers and the plan's limits on the others. The text
  speaks only of `billing.plans`.
- **5984 first.** If migration 5984 runs before this release, the limits start to hold on the old
  servers at that moment, not "from the release on". An old admin server that then saves an offer
  again takes them away again for that offer.
- **Going back.** "Going back to the old build is safe" is true for what it says (the old build
  reads objects). Not said: for rows still in the old form the old faults come back (the limits stop
  holding again, `billing.plans` answers 500 again for a public plan stored as a string), and the
  old admin server stores strings again, so the two counts must be read again afterwards.
- **`docs/BUILD_REPORT.md:6607-6608`**: "an old server reads an object as well as a string" can be
  read as "an old server reads both". It reads an object right and a string wrong. Say so.

## NOTES

- **A flaky test, not from this change.** `packages/db/test/migrate/migrate.test.ts`, "builds an
  index concurrently while a second runner waits", ran over its 5 s limit once in three full runs of
  `packages/db/test` at head, and in the one full run on the code before the repair. Alone it passed
  3 of 3 at head. No limit was changed by the branch.
- **`saveState(null)`.** The old code stored SQL NULL, the new code stores JSON `null` (RUN,
  script). The step reads `null` back both ways and no step passes `null` (READ).
- **`objectOf`** (`packages/db/src/platform-api.ts:136`) throws when the column holds a JSON string
  that is not JSON text. No writer ever stored that (the old writer always stored
  `JSON.stringify` of an object); only a row typed by hand could. For `billing_state` it would fail
  every request of the tenants in trial on that offer.
- **Driver detail.** With types of its own the driver no longer takes its short way for statements
  whose parameters are all numbers or null (READ, `postgres` 4.2.0 `connection.js:491`): one more
  round trip the first time a connection sees such a statement. The tenant pool always worked so. Not
  measured.
- **Arrays of json.** For a `jsonb[]` or `json[]` parameter a text element is now taken as JSON
  text where the driver's default made a JSON string of it (RUN, script). No statement on the
  platform pool or the migration connection sends such a parameter (READ: the one place,
  `records/src/store/rollup/answer.ts:62`, casts through `text[]` on the tenant pool).
- **Near the restore code.** `packages/db/src/snapshot.ts` (the same two types, now from the
  constant), `packages/db/src/snapshot-fake.ts` and `tools/rehearse/hosted-restore.mjs` (types added)
  are in the diff. Nothing under `packages/server-admin/src/restore`, `packages/db/src/restore.ts` or
  `tools/rehearse/tenant-restore.ts` changed, nor `plans.ts`, `trials.ts`, a migration, an `.sql`
  file or a frozen contract test (RUN, `git diff --stat` on those paths: empty). The only change to
  an older test is 14 added lines.
- **The report it names is not there yet.** `docs/BUILD_REPORT.md:6603` names
  `autobuild/reports/keeper-repairs-1b.review.md`; the branch does not hold that file.
- **Removed lines.** The five copies of `asJsonText` and of the two types are gone and the constant
  holds the same values. `parse: JSON.parse` became a function of one argument; the driver calls a
  parser with one argument (READ), so nothing changed. The removed comments said nothing that is now
  lost. I found no removed line that took a protection away.
- **Comments and documents.** The changed comments in `store-conn.ts`, `experiments/row.ts`,
  `adapter-functions.ts`, `generated/apply.ts` and `platform-api.ts` are true. The count in
  `autobuild/FINDINGS.md` is right: 39 json columns of the platform schema have no check on the kind
  (RUN, catalogue), 38 listed plus `module_setting_presets.value`. Untrue or too narrow: M1, S4, and
  the lines of S5.
- **The check is not held by anything.** Taking `json-types` out of `tools/checks/index.json` turns
  nothing red (RUN: selftest "ok: 212 fixtures of 40 checks", the check's own test 25 of 25). This is
  how every check of the repository is wired; it is not new.
- **The input map** (`autobuild/reports/keeper-repairs-1.json-casts.md`). Its main claims held
  under my own runs: two faulty connections, two faulty writers and no third, no text meant as a
  JSON string through an affected cast, readers unchanged. I did not re-check its 158 tenant-pool
  rows one by one; that pool did not change.

## Planted faults

All in the mut worktree, each reverted before the next. "Table tests" are
`packages/db/test/json-encoding.test.ts` and `packages/server-admin/test/json-encoding.test.ts`
(21 tests). "Check" is `node tools/checks/json-types.mjs`.

### 1. The types left off one connection

| Connection | Check | Tests |
|---|---|---|
| `poolOf` (platform-api.ts) | refused | 10 of 21 red: the 6 platform-pool rows, the read-back, the staff store row, plans, trials |
| `connect` (migrate.ts) | refused | 2 red: the `connect` row, `sql.json` |
| tenant pool (tenant-db.ts) | refused | 5 red: 3 tenant-pool rows, `commitChange`, trials |
| `connectSeed` (tools/seed) | refused | 1 red |
| `withConn` (testing.ts) | refused | 1 red |
| `withTempObjects` (testing.ts) | refused | 1 red |
| `scratchQueue` (testing.ts) | refused | none red |
| snapshot pool (snapshot.ts) | refused | **none red**, with both snapshot test files too (S3) |
| role-safety.ts, snapshot-fake.ts, tools/perf/csv.ts, tools/standby/roles.mjs, tools/rehearse/hosted-restore.mjs | refused, all five | not run with tests: they send no JSON (READ) |

### 2. The shared constant

| Fault | Outcome (table tests) |
|---|---|
| a text encoded again (`JSON.stringify` for everything) | 20 of 21 red |
| an object encoded twice | 18 red |
| only the jsonb type encodes a text again | 20 red |
| only the json type encodes a text again | 15 red |
| a text passed through `JSON.parse` first (plain text then fails in JavaScript) | 14 red |
| only a text that starts with a quote is encoded again | 15 red |
| `parse` gives the text back | 18 red |

### 3. A `postgres(` call without the types, in disguise (check only)

Refused (exit 1): a renamed default import; `{ default as open }`; `import * as ns` ("cannot
follow"); `const { default: pg } = await import('postgres')`; `m.default(u)` after a dynamic import;
`(await import('postgres')).default(u)`; `import('postgres').then(...)`; `export { default }`,
`export *` and `export { default as pg }` from the driver; `export { postgres }` and
`export default postgres` after an import; a spread after `types`; options in a variable; a new file
under `tools/` as `.mjs`, `.ts` and `.cjs` (`require`); `createRequire` under the name `require`;
a file under `apps/` as `.ts` and `.tsx`; a second `types` key; `postgres?.(u)`; a wrapper with rest
arguments; `JSON_TYPES` taken from `@erp/db` (refused, the safe side); `types: c ? JSON_TYPES : {}`;
a spread copy of the types; a `src/test/` folder inside a package; a third call in a listed file.

Accepted, rightly: a spread before `types`.

**Passed without a word** (exit 0): the eight forms of S4; a new top-level folder; a file under
`packages/<name>/e2e/` and a `tools/**/*.test.mjs` file (both exempt as tests by the rule the header
states).

### 4. A reader that trusts the new form only

| Fault | Outcome |
|---|---|
| `objectOf` returns the value as it is | 6 red: the staff plans and trials tests, the new billing test, 3 more of `self-service.test.ts` |
| only `plans_public` trusts the new form | 8 red in the same two files |
| only `billing_state` trusts the new form | 1 red (staff trials test) |
| `json()` of `plans.ts` trusts the new form | 3 red (2 of `plans.test.ts`, the staff plans test) |
| `toOffer` of `trials.ts` trusts the new form | 1 red (staff trials test) |

Run with: the staff table test, `self-service.test.ts`, the staff `plans` and `trials` folders,
`packages/db/test/platform/billing-state.test.ts` (6 files, 71 tests).

### 5. Others

| Fault | Outcome |
|---|---|
| `saveState` back to `sql.json(state)` | nothing red, 9 files, 63 tests (S2) |
| `saveState` sends the bare `state` | nothing red, the same 63 tests (S2) |
| `json-types` taken out of `tools/checks/index.json` | nothing red (note above) |
| a trigger that forces every plan and trial offer into the old form (test database) | 196 files green, 3 red files with 6 red tests; all 6 compare the raw stored value (3 in the new staff test, 1 in `billing-plans.test.ts`, 2 in `billing-state.test.ts` through `withConn`). No reader failed. Trigger and function dropped, rows turned back. |

## What I ran

At head in the repository, unless another place is named.

| Command | Result |
|---|---|
| `pnpm vitest run packages/db/test/json-encoding.test.ts packages/server-admin/test/json-encoding.test.ts tools/checks/test/json-types.test.ts` | 3 files, 46 tests, green |
| `pnpm vitest run packages/server/test/auth packages/server/test/billing packages/server-admin/test/{plans,trials,change-sets,templates,auth}` | 67 files, 776 tests, green |
| `pnpm vitest run packages/db/test`, three times | 160 files, 3,864 tests: run 1 one red (the flaky migrate test), runs 2 and 3 green |
| the same in the `before` worktree | 159 files, 3,847 tests, one red: the same flaky test |
| `pnpm vitest run packages/db/test/migrate/migrate.test.ts`, three times | 17 of 17 each time |
| the table test copied into the `before` worktree (with `json-types.ts` beside it, not wired; all three files removed afterwards) | 9 red, 8 green of 17: the 7 kinds of the two faulty connections, `sql.json`, the read-back |
| `node tools/checks/json-types.mjs` | ok, 38 files of 2,295 read |
| `node tools/checks/selftest.mjs` | ok, 215 fixtures of 41 checks; the three `json-types` fixtures fail as expected |
| 16 other checks one by one (`findings --report`, `imports`, `db-access`, `layout`, `claude-md`, `markers`, `auth-imports`, `experiments-imports`, `record-tables`, `log-tables`, `no-eval`, `literal-text`, `runbook`, `settings-docs`, `no-crm-code`, `staff-jobs`) | all ok |
| recorder planted on `poolOf` and `connect` (mut): `packages/server-admin/test packages/jobs tools` | 325 files, 4,712 tests, green |
| the same recorder: `packages/server/test` | 809 files, 16,159 tests, green (27 files skipped by the suite) |
| the same recorder: `packages/db/test packages/records packages/permissions packages/config packages/knowledge` | 390 files, 26,739 tests, green |
| 9 online-step test files (db, tools, server), at head and with the two `saveState` plants | 63 tests, green three times |
| staff, billing, billing-stage, signup, limits, network, two isolation files, `packages/db/test/platform`, with the old-form trigger | 202 files: 196 green, 3 red (6 tests), 3 skipped |
| `self-service.test.ts` at head, then on the old code with the row it left, then on the old code after the row was turned back | 18 of 18; 6 of 17 red; 17 of 17 |
| script: old types against `JSON_TYPES`, reads (18 queries, 3 ways) and what is sent for 14 values that are not texts | 0 differences |
| script: what `saveState` stores for 9 values, old code, head, and `sql.json` on the new connection | the same except `null`; `sql.json` on the new connection breaks texts |
| SQL, one rolled-back transaction: a trial on an ended offer in the old form | M1 |
| SQL on the catalogue: json columns and their checks; functions with json arguments; live text of `billing_state` | 39 columns without a check; 33 functions; no status filter |
| the plants of the table above | as stated |

## What I only read

- The whole diff, removed lines too, and the full text of `json-types.ts`, `json-types.mjs`, the
  three new test files, `store-conn.ts`, `online.ts`, the changed parts of the other files.
- The driver (`postgres` 4.2.0: `types.js`, `connection.js`, `pool.js`) for how types, parsers,
  `sql.json` and the short way work.
- Every statement my scan found that writes a platform table with a json column (85 statements in
  product and tools), the built `set` lists of `archive-drop.ts`, `lifecycle/archive.ts`,
  `lifecycle/tick.ts` and `tools/db/databases.mjs`, all json parameters of `platform-api.ts`, the
  sign-in adapter, `signup-code.ts`, `billing/store.ts`, `experiments/row.ts`, `generated/apply.ts`.
- Every file that imports `connect` (25) for a json parameter; the standby tools; the files on the
  check's list of exceptions (they send no JSON; `tools/kpi/experiments.mjs` only by a search for
  json casts, not line by line).
- `plans.ts`, `trials.ts`, `allowance.ts`, migrations 0640, 0641, 0645 for the readers and for what
  a trial reads.
- The input map, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/BUILD_REPORT.md` and
  `autobuild/FINDINGS.md` as changed.

## What I could not check

- Any hosted database: how many plans and offers are in the old form, and which trials will meet
  new limits at the release.
- Migration 5984: it is not in this branch. Everything said about it rests on its description.
- `pnpm verify`, `pnpm check` as a whole, `pnpm kpi:k1`, the browser suites, the slow tests, the
  replica tests, the split-database run and the run with `ERP_CONTRACT=1`. None was run, as told.
- The tools that no test starts (perf, standby, rehearsal, backup, seeds against a real target):
  read only. The recorder saw only what the tests exercise.
- Old and new servers running side by side for real, and a real going back: reasoned from the code
  and from the old-form trigger run, not staged.
- Whether other chains share one test database (this decides how much S1 matters).
- The claim in `autobuild/FINDINGS.md` that the two reds of the earlier experiment were this row at
  that moment: the builder marks it as inferred; my runs fit it (S1, plant 4) and cannot prove it.
- The claim in `docs/DECISIONS.md` that the old form forced into other columns fails in SQL with
  and without the repair: not repeated.

## State left behind

The mut worktree is clean. The `before` worktree holds only its untracked
`packages/db/.recorder.mjs`, as found. No process of mine runs. In the test database: no trigger,
no function and no row of mine; no plan or offer in the old form (the one `self-service.test.ts`
left during my runs was turned back into an object). My own scratch files are under
`/tmp/claude-0/s/054353465782/scratchpad/rv/` and the logs `rv-*.log` beside this file.

---

# Second round

Reviewed: commit `5d1a13e4f` (`git diff 999d2bf8c..5d1a13e4f`, 8 files), same branch, same rules. Targeted runs
only, on 24 December 2026.

## Verdict (second round)

M1 and S1, S2, S3 and S5 are closed. S4 is closed for the two forms that were named (backticks, `createRequire`);
its header is now honest about most of what the check cannot see, but one cheap form still passes and is not in
the list. No repair brought in a new fault that I could find. Nothing blocks the merge.

- MUST: none.
- SHOULD: one, small (R1, the static check).
- NOTES: three.

## The first-round findings, one by one

| Finding | State | How I know |
|---|---|---|
| M1 Deploy query misses ended offers | closed | RAN: rolled-back transaction, a trial on an ENDED offer in the old form. `billing_state` gave `trialing` with the limits as a JSON string; the old query found 0; the new statement lists the offer (status `ended`, limits shown as text, tenants 1), as superuser and as `erp_migrator`. |
| M1 "lower limits than its plan" | closed | READ: `docs/BUILD_REPORT.md:6618-6621` now says every key of the offer wins, a lower one, a higher one and one the plan lacks. That is what `applyTrial` does. |
| S1 test leaves an old-form plan | closed | RAN: 0 plans with a non-object description before `self-service.test.ts`, 0 after (the file green). The `finally` (line 190) turns the row back also when an assertion fails. |
| S2 `saveState` not pinned | closed | RAN: the new test `online.test.ts:61` goes red for `sql.json(state)`, for the bare state, and for `JSON.stringify(state)` without the null branch. |
| S3 snapshot pool not in the table test | closed | RAN: types off `snapshot.ts:168` turns the new test `json-encoding.test.ts:113` red (`text: 'string'`). |
| S4 the check passes disguised loads | mostly closed | RAN: see the plant table and R1. |
| S5 Deploy text leaves things out | closed | READ: all four points are in the text now (side by side per request; "or from 5984 if that runs first"; going back brings the old faults back and the old admin server stores strings again; the ambiguous sentence is rewritten). |

## SHOULD (second round)

**R1. `tools/checks/json-types.mjs:186`: the driver's name in brackets, or with a cast, still passes; the header
does not say so.**

- RAN: these files under `tools/` pass the check with exit 0:
  - `import(('postgres'))` and `require(('postgres'))`: the name is written, only in brackets;
  - `require('postgres' as string)` in a `.ts` file;
  - `require` or `createRequire` under another name: `import { createRequire as mk }`,
    `const { createRequire: mk } = require('node:module')`, `const r = require; r('postgres')`,
    `let load; load = createRequire(…)`, `createRequire(…)` handed over as an argument, and
    `require.call(null, 'postgres')`.
- The header (lines 7-8) says a load "by its written name (`require`, `createRequire`, a namespace)" is refused.
  With brackets or a cast the written name is there and is not refused, so the sentence is not fully true. The
  list of what is not seen (lines 10-12) has neither of the two groups.
- Proposed repair (not tried by me): line 186 reads `isDriver(bare(node.arguments[0]?.expression))`; the function
  `bare` in the same file already strips brackets and casts. Then add to the "Not seen" sentence:
  "`require` or `createRequire` under another name". From the first round, also not in the list: a copy of the
  two types with a number that is computed (`to: 100 + 14`); I did not run that one again.
- Why only SHOULD: no file of the product loads the driver this way (the check reads 38 files and is green), and
  every connection that sends JSON is also held by a test now.

## NOTES (second round)

- **The new Deploy statement gives an upper bound.** It counts every workspace whose `trial_offer_id` points at
  the offer. `billing_state` uses the offer's limits only while the state is `trialing`. RAN: with a CLOSED
  workspace on the planted offer, `billing_state` gave `closed` and no limits, and the statement still showed
  `tenants = 1`. Nobody is hidden; the number can be too high. The words "the trials this touches" (line 6621)
  would be exact as "the offers this touches, and how many workspaces started on each".
- **`saveState(null)` stores SQL NULL again, and that is right for every caller.** READ: all 8 callers pass an
  object (`logs-switch.ts:431`, `records-split.ts:529`, and six tools). Every reader treats both forms alike:
  `online.ts:119` (`row?.state ?? null`), `online.ts:147`, and the two rehearsal tools
  (`coalesce(state::text, 'null')`). RAN: the new test checks `state is null`. It is the behaviour from before
  the whole repair (first round, script).
- **The copy of this review in the branch** (`autobuild/reports/keeper-repairs-1b.review.md`) is the same text as
  the first round, byte for byte (RAN: `diff`). It does not have this section yet. `docs/BUILD_REPORT.md:6603`
  names a file that now exists.

## Every sentence of the rewritten Deploy text

| Sentence (`docs/BUILD_REPORT.md:6605-6637`) | Judged |
|---|---|
| No migration, variable, start-up check, online step | true (READ: diff) |
| Either order with 5984 is safe; new servers read both forms | true (RAN, first round: trigger run) |
| An old server reads objects right; only its staff screens read the string form right; 5984 first repairs old servers too | true (READ: old `plans.ts:56`, `trials.ts:66` are tolerant; old `platform-api.ts:444` is not) |
| Best order; a row saved in between stays a string; the statement has to be sent again | true (reasoned; 5984 itself not seen) |
| Side by side: the 500 on old client servers only | true (RAN, first round: old code 6 of 17 red with such a row) |
| Side by side: offer's limits from a new client server, the plan's from an old one | true (reasoned from the code; not staged) |
| Limits start to hold from the first new client server, or from 5984 | true (reasoned) |
| Every key of the offer wins; ended offers count too | true (RAN this round) |
| The statement, "superuser or migrator" | runs as both (RAN); gives an upper bound (note above) |
| The two counts before the tolerant reads go | true (RAN: both run as `erp_migrator`) |
| Going back: breaks nothing new; old faults return; strings stored again | true (reasoned; not staged) |

## Planted faults (second round)

All in the mut worktree at `5d1a13e4f`, each reverted before the next.

| Plant | Result |
|---|---|
| Types off the snapshot pool (`snapshot.ts`) | 1 of 18 table tests red; the check refuses |
| `saveState` with `sql.json(state)` | 1 of 10 red (`invalid input syntax for type json`) |
| `saveState` with the bare state | 1 of 10 red (same error) |
| `saveState` with `JSON.stringify(state)`, no null branch | 1 of 10 red (`state is null` false) |
| ``import(`postgres`)`` | refused |
| `createRequire(import.meta.url)('postgres')` | refused |
| `const load = createRequire(…); load('postgres')` | refused |
| ``createRequire(…)(`postgres`)`` | refused |
| `load('postgres')` in a function above the line that declares `load` | refused |
| `import * as m from 'node:module'; const load = m.createRequire(…)` | refused |
| A call with a backtick URL and `types: undefined` | refused |
| A right call (`types: JSON_TYPES`) | accepted, rightly |
| `import(('postgres'))`, `require(('postgres'))` | **passed** (R1) |
| `require('postgres' as string)` | **passed** (R1) |
| `createRequire` under an import alias or a destructured alias | **passed** (R1) |
| `const r = require; r('postgres')` | **passed** (R1) |
| `let load; load = createRequire(…)` | **passed** (R1) |
| `createRequire(…)` handed over as an argument | **passed** (R1) |
| `require.call(null, 'postgres')` | **passed** (R1) |
| ``import(`post${'gres'}`)`` | passed; the header says so |

## What I ran (second round)

| Run | Result |
|---|---|
| Head, 5 files: both table tests, `online.test.ts`, the check's test, `self-service.test.ts` | 5 files, 78 tests green |
| `node tools/checks/json-types.mjs` at head | ok, 38 files of 2,295 |
| `node tools/checks/selftest.mjs` at head | ok, 215 fixtures of 41 checks |
| `biome check` on the 6 changed code files | clean |
| Plans with a non-object description before and after the head run | 0 and 0 |
| Rolled-back transaction: ended old-form offer, trialing workspace; then a closed workspace | as in the table above; 0 rows left |
| The plants above | as in the table |
| `diff` of the branch's copy of the review against my file | same |

## What I only read (second round)

- The whole diff `999d2bf8c..5d1a13e4f` except the copied review (compared by `diff` instead).
- The 8 callers of `saveState` and the 4 readers of `meta.online_steps.state`.
- The old readers in the `before` worktree (`plans.ts`, `trials.ts`, `platform-api.ts`).
- `0641_billing_state.sql:95-172` again, for when the offer's limits are used.

## What I could not check (second round)

- As in the first round: hosted databases, migration 5984, `pnpm verify`, the full `pnpm check`, `kpi:k1`, the
  browser, slow, replica and split runs, a real side by side or going back.
- Type check (`tsc`) of the changed tests: not run by me; the tests ran green under vitest.
- The proposed repair of R1: not tried.

## State left behind (second round)

Main repository clean at `5d1a13e4f`. The mut worktree clean (the scratch folder `tools/zzr2` removed). The
`before` worktree as found. No process of mine. Database: 0 old-form plans, 0 old-form offers, no planted row.
New scratch files of mine only in `/tmp/claude-0/s/054353465782/scratchpad/rv/` (`r2-*.log`, `r2-m1.sql`).

---

# Third round

Reviewed: every line of `git diff 5d1a13e4f..96b12d46c` (4 files), on 24 December 2026. Files were taken with
`git show 96b12d46c:<path>`; the checkout was being merged and I did not rely on it. No test suite and no database
were used, as asked. The check script in the checkout was compared with the one in `96b12d46c` before and after
the plants: the same, and so is its `lib.mjs`.

## Verdict (third round)

R1 is closed. The header of the check is true now. The Deploy sentence is true. Nothing blocks the merge.

- MUST: none.
- SHOULD: none.
- NOTES: three, all small.

## What the diff holds, line by line

| Part | Judged |
|---|---|
| `tools/checks/json-types.mjs:56`: `isDriver` strips brackets, `await` and casts with `bare` before it reads the name | right. RAN: brackets and casts are refused on `import` and on `require` (plants below). `bare` is declared one line later; that is safe, because `isDriver` is only called after the file is loaded (RAN: the check runs). It has four users: lines 84 and 188 read the argument of a load, and both now see through brackets and casts (RAN: the destructured `import(("postgres"))` is followed; the others are refused); lines 119 and 170 read the source of an `import` or `export` line, which is always a plain text, so they behave as before (RAN: honest calls pass). |
| Header lines 8-10: the long line broken | text only, same words |
| Header lines 11-12: two more forms named as not seen | true (RAN: both pass) |
| `tools/checks/test/json-types.test.ts:103`: one more case | RAN as a plant with the same body and file name (`packages/db/src/a.ts`): one error, "loads the driver in a way". The vitest file itself I did not run. |
| `docs/BUILD_REPORT.md:6621-6622`: "The offers this touches … `tenants` counts every workspace that started on the offer, also those no longer in trial" | true. RAN in the second round: a closed workspace on the offer was counted. READ: nothing in the migrations or the three server packages clears `tenant_billing.trial_offer_id` afterwards. |
| `autobuild/reports/keeper-repairs-1b.review.md`: +149 lines, none removed | RAN (`diff`): my file through the second round, word for word, plus six lines at the end marked "by the builder". |

## NOTES (third round)

- **The builder's closing note in the copied review** says of the two changes: "These two changes were not reviewed
  again". After this round that is no longer so. The sentence should go, or this section should be copied in.
- **One cast is still not stripped: the old form `<string>'postgres'`** (valid in `.ts`, not in `.tsx`). RAN:
  `require(<string>"postgres")("x")` passes with exit 0. The header does not promise casts, so it is not untrue;
  the builder's note ("brackets and casts … are now refused") is a little wide. Repair if wanted (not tried):
  add `'TsTypeAssertion'` to the list in `bare`.
- **The name inside an expression passes**: `require((0, "postgres"))` and `require(true ? "postgres" :
  "postgres")` (RAN). I read these as "a module name put together at run time", which the header names.

## Planted files (third round)

In a temporary root under `/tmp/claude-0/s/054353465782/scratchpad/rv/` (folders `tools/zz`, `packages/db/src`
with the constant's file from `96b12d46c`), run with `node tools/checks/json-types.mjs <root>`. Removed afterwards.

| Plant | Result |
|---|---|
| `(await import(("postgres"))).default("x")` | refused |
| `require(("postgres"))("x")` | refused |
| `require("postgres" as string)("x")` (`.ts`) | refused |
| `import("postgres" as const)` (`.ts`) | refused |
| `import(("postgres" satisfies string)!)` (`.ts`) | refused |
| ``import((`postgres` as string))`` (`.ts`) | refused |
| `createRequire(import.meta.url)(("postgres"))("x")` | refused |
| `const { default: pg } = await import(("postgres")); pg("x")` | refused, as a call without the types (the load is followed) |
| The same with `pg("x", { types: JSON_TYPES })` | accepted, rightly |
| Honest call: `postgres("x", { max: 1, types: JSON_TYPES })` | accepted, rightly |
| The new test's body, `require(('postgres' as string))('x')` | refused |
| An object with `to: 3802` written out | refused ("sets a json type of its own") |
| Named as not seen: `createRequire` under an import alias | passed, as the header says |
| Named as not seen: `const r = require; r("postgres")` | passed, as the header says |
| Named as not seen: `to: 3800 + 2` | passed, as the header says |
| Named as not seen: `import(name)` | passed, as the header says |
| Named as not seen: a parameter called `JSON_TYPES` | passed, as the header says |
| `require(<string>"postgres")` (`.ts`) | **passed**; not named (note above) |
| `require((0, "postgres"))`, `require(true ? "postgres" : "postgres")` | passed; read as put together at run time |

With only the two honest files and the five named forms left in the root: `json-types ok: 7 files of 8 read`,
exit 0.

## What I ran (third round)

- `diff` of the check and of `lib.mjs` in the checkout against `96b12d46c`: the same, before and after the plants.
- The plants above (three runs of the check on the temporary root).
- `diff` of the copied review against my file: only the builder's six lines differ.
- A search of the copied review for model names: none.

## What I only read (third round)

- The whole diff of the four files.
- `git grep` at `96b12d46c` for writes to `trial_offer_id` in the migrations and in `packages/db/src`,
  `packages/server/src`, `packages/server-admin/src`: only the sign-up row is set (`0642_billing_offers.sql:84`);
  no statement clears the workspace's column.

## What I could not check (third round)

- The vitest file `tools/checks/test/json-types.test.ts` and every other suite: not run, as asked.
- The check on the whole repository at `96b12d46c`: the checkout was being merged, so a run there says nothing
  about that commit. (It printed "ok" on the checkout as it stood, 42 files; I do not count it.)
- `biome`, `tsc`, `pnpm check`, `pnpm verify` for this commit: not run.

## State left behind (third round)

The temporary root is removed. Nothing in the checkout or the database was touched. New scratch files of mine:
`r3-review-copy.md` and `r3-review-diff.txt` in `/tmp/claude-0/s/054353465782/scratchpad/rv/`.

---

# Fourth round

Reviewed: the merge commit `3f2ac4ea8` (parents `96b12d46c`, ours, and `dcf8366bc`, main; base `0255113b2`), on
24 December 2026. By reading, as asked: `git show`, `git diff`, `git grep`. No test suite and no database. The one
thing I ran is the static check `node tools/checks/json-types.mjs`, which only reads files.

## Verdict (fourth round)

The merge lost nothing of either side. Main's new product code opens no connection without `JSON_TYPES` and sends
no JSON parameter whose stored value changes with our types. The hand-written lines are right as far as reading
can tell. Nothing blocks.

- MUST: none.
- SHOULD: none.
- NOTES: four.

## 1. Was anything lost in the merge

Compared by file lists and by sets of changed lines (`git diff -U0`), not by eye alone.

| Question | Result |
|---|---|
| Files only main changed (479): is HEAD the same as main | yes, all of them (no file differs from main unless our side changed it) |
| Files only our side changed (31): is HEAD the same as ours | yes, except the three with hand-written lines (section 2) |
| Files both sides changed (8) | for each, the lines our side added or removed are exactly what HEAD differs from main by, and main's lines are exactly what HEAD differs from ours by: 0 lines apart, both ways |
| `autobuild/FINDINGS.md` (hand) | ours +2, main +28; both whole. Our two entries stand after main's last entry. |
| `docs/BUILD_REPORT.md` (hand) | ours +40, main +228; both whole. Our section, with the full Deploy text, stands after main's last section (from line 6827). |
| `docs/DECISIONS.md` (hand) | ours +11, main +328 −1; both whole. Our section stands after main's last line (from line 10911). |
| `docs/ARCHITECTURE.md`, `package.json`, `packages/db/src/platform-api.ts`, `packages/db/src/testing.ts` (merged by git) | both whole. In `testing.ts` all three `postgres(` calls have `types: JSON_TYPES` (lines 69, 550, 655), also the one main widened to the role `finder_import`. |
| `autobuild/reports/keeper-repairs-1.json-casts.md` | both sides added the same file; HEAD equals both |

## 2. The hand-written lines

- `packages/db/test/json-encoding.test.ts:44-50, 78`: one more kind, `connect` signed in as `erp_finder_import`.
  The password is the one of `tools/db/lib.mjs:16` and of main's own helper `packages/db/test/finder-import.ts:9`.
  The kind goes through the same table of values and forms as every other kind.
- `packages/db/test/json-table.ts:53-54`: the scratch table is also opened to `erp_finder_import`. The grant lives
  in the scratch database of this test, which is dropped afterwards. Main's test of the role's rights reads only
  its own database (`finder-import.ts:86`, `s.dbid in (0, current database)`), so the grant cannot disturb it.
- `autobuild/reports/keeper-repairs-1b.review.md`: my file through the third round, word for word (`diff` of the
  first 570 lines: nothing), then six lines "Notes by the builder". Both notes are true. No model name in it.
- I could not run the new kind. Whether the role may connect to the scratch database and use the table is for the
  run of the suite to show.

## 3. Main's new product code and the JSON types

`git diff 0255113b2 origin/main` brings 277 files outside `autobuild/` and `docs/`; 80 of them are no test,
fixture, template or data file, and those I searched.

**Connections.** None of them loads the driver or calls `postgres(`. They reach the database through:
- `authDb('admin')` (staff procedures, `packages/server-admin/src/finder/*`, `procedures/finder.ts`, `audit.ts`,
  `fleet/alert-rules.ts`): the platform pool, with the types.
- `platformApi()` (`packages/server/src/finder/catalogue/reader.ts:193-194`): the platform pool.
- `connect` of `packages/db/src/migrate.ts` (`tools/finder/places-import.mjs:17`,
  `tools/kpi/finder-catalogue-child.ts:342`): with the types.
- The `db.connect()` calls in `tools/finder/measure.mjs` and `release.mjs` are the local analysis database of the
  import, not PostgreSQL.
- RAN: the static check on the merged checkout: `json-types ok: 42 files of 2346 read`.

**JSON parameters over the platform pool or `connect`.** Every one is a text sent as `$n::text::jsonb`, which
stores the same with the old types and with ours:

| Statement | Parameter |
|---|---|
| `tools/finder/import.mjs:196-198`, `finder_catalogue_put` (over `connect`, as `erp_finder_import`) | `$5::text::jsonb, $6::text::jsonb` with `JSON.stringify(...)` |
| `packages/server-admin/src/finder/note.ts:19-20`, insert into `platform.finder_changes` | `$4::text::jsonb, $5::text::jsonb` with `JSON.stringify(...)` or SQL null |
| `packages/server-admin/src/finder/removals.ts:150-152`, `finder_removal_take_back` | `$2::text::jsonb, $3::text::jsonb` with `JSON.stringify(...)` |
| `packages/server-admin/src/audit.ts:132-141`, insert into `platform.staff_audit` | `$5::text::jsonb` with `JSON.stringify(...)` |
| `packages/server-admin/src/finder/changes.ts:65-72`, the undo row | copies `c.after`, `c.before` inside the database; no JSON parameter |

- No statement in these files has a parameter without a cast (searched for `$n` not followed by `::`: only regular
  expressions match).
- `platform-api.ts`, main's three functions: no JSON parameter (`finder_removed($1::text[])` is a text array).
  Two return `jsonb`; reading `jsonb` is the same with both types (first round, script: 0 differences).

**The record owner store** (`packages/records/src/store/owner.ts:134-135`): `JSON.stringify(json)` for
`$n::jsonb`, inside a tenant transaction. That is the tenant pool, which had these types before the repair (first
round: its kinds were green on the old code), and it is the same form `write.ts` has always used for an update.
Our change does not alter what it stores.

## NOTES (fourth round)

- **Main's test helper opens a connection without the types**: `packages/db/test/finder-import.ts:19`,
  `postgres(url, { max: 1, onnotice })`, signed in as the import role. It is in a `test/` folder, so the check's
  rule exempts it, and the product's import uses `connect`. But a test that sends a JSON text through this helper
  would see the driver's old encoding, not the product's. The new kind in the table test covers the product's
  path. Worth giving the helper the constant when that file is next touched.
- **The checkout has one uncommitted line**: `packages/db/test/json-encoding.test.ts:44`, the comment above
  `importUrl` reworded. It is not in `3f2ac4ea8`; I reviewed the committed text.
- **`docs/DECISIONS.md`, our section**: "`saveState` … now sends `JSON.stringify(state)`" is from before the
  second round. Since then a null state is sent as SQL NULL. The sentence is not wrong for any state a step
  passes, only incomplete. Not from the merge.
- **The count in `autobuild/FINDINGS.md` (39 json columns without a kind check) still holds after the merge, by
  reading**: main's four new `jsonb` columns all carry a check (`3900_finder_catalogues.sql:30-31`,
  `3901_finder_changes.sql:22-23`). Not counted again in a database.

## What I ran (fourth round)

- `node tools/checks/json-types.mjs` on the checkout (HEAD plus the one comment line): ok, 42 files of 2,346.
- `git` comparisons only: file lists of both sides against HEAD, and sets of changed lines for the 8 files both
  sides changed.
- `diff` of the review in the repository against my file.

## What I only read (fourth round)

- The two test files' new lines, and main's `packages/db/test/finder-import.ts`.
- Main's source for the finder: `tools/finder/import.mjs`, `places-import.mjs`, the staff procedures and
  `packages/server-admin/src/finder/*`, `audit.ts`, `packages/server/src/finder/catalogue/reader.ts`, the three
  migrations 3900 to 3902 (for the `jsonb` arguments and columns), `tools/kpi/finder-catalogue-child.ts`, and
  `packages/records/src/store/owner.ts`.
- Our sections in the four merged documents, at their new places.

## What I could not check (fourth round)

- Any test on the merge: the table test with the new kind, main's finder suites, `pnpm verify`, `pnpm check`,
  `kpi:k1`. The builder's runs on this head decide those.
- The whole of main's 277 files line by line: I searched them for connections and JSON parameters and read the
  statements found; I did not read the 64 template files, the fixtures or the tests.
- Whether a hosted database has the role `erp_finder_import`; nothing hosted was read.

## State left behind (fourth round)

Nothing in the checkout or the database was touched. New scratch files of mine: `r4-*.txt` and `r4-review-copy.md`
in `/tmp/claude-0/s/054353465782/scratchpad/rv/`.

## Notes by the builder

- After the second round, R1: brackets and casts around the driver's name are refused, the other forms stand in the
  header. The third round read those lines.
- Left as it is, by the third round's note: the old cast in angle brackets (`<string>"postgres"`) is not seen.
