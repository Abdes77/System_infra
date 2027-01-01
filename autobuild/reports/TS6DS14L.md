STATUS: DONE

The end of a move whose database is lost for good (finding TS6D-F5), on top of 1f05fa8f7e (the merge of main 20ffb91152 and its repairs), on 1 January 2027 (UTC). It answers R1, R2, S2 and N5 to N9 of the
independent reading of that commit, and, in a second commit on top of f3ac2768c4, R3 and N1 to N5 of the independent reading of that one (approved, no MUST); in a third, on top of d128878430, R4 and N6 to N8 of the reading of that one (approved, no MUST).

**Measured on 1 January 2027 (UTC), on 74001feaed and the two reports after it.** Every case of the run list is green, every named guard was taken out alone and made its case red, and is back. The numbers are under
"Results". It changes tenant isolation: the code of this step was read three times; what changed after the readings stands under "Changed after the readings" and still needs its reading.

## What was built

### R1: `pnpm db:move end-lost --id <move> --database <id> --confirm <id>`

| Rule | Where |
| --- | --- |
| only for a `disabled` database; names the move, repeats the id | `tools/db/move.mjs` (`parseMoveArgs`), `packages/db/src/copy/lost.ts` (`refuseUnlessLost`, and again in `PROOF`) |
| before the switch, given up: `aborted`; source lost after it: `done`; nothing emptied | `beforeSwitch`, `afterSwitch` |
| in `switching`: the proof that the route names the source stands in the statement that changes the state, under the lock of the run | `PROOF`, in both updates (`markLost`, `endMove`), on the connection that holds `erp:move:<id>` (`runOn` with other `work`) |
| the lost database never comes back into service, only `retired` | platform migration `3033_databases_lost.sql`: column `lost_at`, trigger `databases_lost_guard` (`DATABASE_LOST`, `DATABASE_NOT_DISABLED`). 3032 is unchanged |
| refused in every other case, and while a runner lives | `refuseUnfit`, `refuseUnlessLost`, `not_hosted`; the lock is only tried (`busy`) |
| audit | two rows in `platform.staff_audit`, each in the transaction of what it tells, as `pnpm staff:owner` writes its own: action `db:move:end-lost`, no staff user, targets `database:<id>` and `move:<id>` |

Order before the switch: the source is asked first (one that does not answer changes nothing), then the mark, then the source opens, then the move ends. After the mark the route guard of 3002 refuses every
switch to that database, so a command that is killed anywhere leaves nothing that can serve two sides, and the next call goes on.

After the switch the command first rebuilds the queue and calls the hooks when no run has done so (`finish` with `sourceLost`): a run tells the source first, which is gone, and would never come to them.

`pnpm db:databases set` and the staff page refuse a lost database as well (a plain sentence; `DATABASE_NOT_READY`, so the contract's codes are unchanged).

### R2: a mark before the target is asked to open

`stats.targetOpening` holds the time the window began; it is stored right before `target active` (new point `mark targetOpening`). Without the mark of this window any failure of the target gives the window up,
in the run itself (`switchOver`) and in the next one (`goOn`, `goBack`): source open, move `ready`. With it everything is as before. The switch looks at route and target on the platform before it opens its
lanes. A target that is found `active` without a mark is marked at once.

### S2, N5 to N9

- S2: the case "ends a run that waits for its window, at the next beat", as written in the review.
- N5: 5 s for each of the two rows (`rows.ts`, ARCHITECTURE, DECISIONS). N6: `clean.ts` and runbook. N7: `DATABASE_IN_USE`, runbook. N8: the cleaning asks the new database before `cleaning` is stored.
- N9: alert and erasure in "What stays"; the sentence of "Retire and remove a database" stands after TS6B's own again. TS6D-F5 is closed in `autobuild/FINDINGS.md` with what stays.

### R3: a target that comes back from a backup in the middle of the switch

A move found in `switching` whose target is shut is not taken forward on trust any more. `goOn` (`packages/db/src/copy/move.ts`) sends it the way of `read_only` and `verifying`: `openWindowAgain`, so the
checks, the last round, the comparison of every row with its repair, then the switch.

Why again and not given up: it is one branch less, it proves every row before the target opens, and a run that was only killed still ends its switch. Never open on both sides, because the target's hosting row
is now read under the lock of its writer (`readSettledHosting`), as the source's was: a last `active` of a run that was cut off is waited for and seen. From there the target is `incoming` for certain, and each
failure opens the source beside it. The route and the state of the target are looked at first (`refusedByPlatform`), so a workspace that was sent elsewhere by hand is still left as it is.

One case gives the window up at once: a target without a hosting row of the workspace, or with `moved`, which came back from before the copy (`target_restored`). It said `not_hosted` until now, and the workspace
stayed read-only, for nobody can abort in `switching`. It is made `incoming`, then the source opens. `--watch` leaves such a move alone, and the alert's text and the runbook say: abort, schedule again.

### R4: nor is a target that is found open

While the route names the source, a target that says `active` in `switching` is not trusted either: it may have come back from a backup of an earlier stay of the workspace there. In this order (`goOn`):

1. `markOpening`, when the mark of this window is missing. A kill right after it must not leave an open target that the next run takes for shut.
2. The route and the registry (`refusedByPlatform`); a refusal shuts the target before the source opens.
3. `shutTarget` (`window.ts`, taken out of `giveUp`): `incoming`, committed under the lock of its writers.
4. The same way as for a shut one: last round, comparison, switch.

Killed before 3 the target is open and marked, and the next run begins again, or waits when it is away. Killed after 3 it is shut; the mark still makes a run in `switching` wait for a target that is away, and from
`verifying` on the source opens without it. Only the route says that a switch has happened. Price: one comparison more after a run that was cut off between two statements, or after a failed update of the route.

### N6 to N8, the classes 53 and 57, and `restored`

- N6: the runbook says "until the route names it", and that `not_hosted` in `read_only` or `verifying` keeps the workspace read-only until an abort. N7: one try is no proof. N8: the comment at
  `MoveHook.beforeSwitch` (`hooks.ts`).
- `lost.test.ts`, "a database whose server answers 53300 (57P01, 57P03)": a small server in the test answers with that error, so nothing of the cluster is changed.
- A target that says `restored`: not the same branch, because that one writes `incoming` over the row. Finding TS6D-F6, for TS6E.

### N1 to N5

- N1: `end-lost` connects to the lost database once (`refuseIfItAnswers`). It refuses one that answers, and one that could not be asked for another reason than a failed connection, unless
  `--although-it-answers` is given. A database that is marked already is not asked, so a call that was cut off can always be ended.
- N2: `pnpm db:databases list` shows `lost=<time>` beside the state; lines of other databases are unchanged. A platform database without 3033 is listed as before.
- N3: after a switch whose queue is not rebuilt, `end-lost` looks for the addresses of both roles first and names the missing variable. `pnpm db:move run` uses the same sentence.
- N4: `docs/RUNBOOK.md`, "Release a new build and require clients to refresh", point 12, and the line below.
- N5: the comment in `afterSwitch` (`lost.ts`).

Deploy: platform migration 3033 (additive), no new variable, no online step. No move may be in `switching` while this version goes out: stop `pnpm db:move run`, look with `pnpm db:move list --open`, start it
again from the new version.

## Changed expectations, and why

| Case | Before | Now | Why |
| --- | --- | --- | --- |
| `switch.test.ts`, "the target away in the switch: tried until it is back" (stopped at `epoch`) | waits, then `switched` | replaced by `before "sequences"` and `before "epoch"`: given up at once; and `before "target active": tried until it is back`, with the old assertions | R2: before the mark the target is shut for certain |
| `away.test.ts`, row `switching` with the target away | `switched` | `ready`, `connection_lost` | the same; the marked case is in `switch.test.ts` |
| `tools/db/test/move.test.ts`, "lets go of a switch whose target is away" | no mark planted | plants the mark; every assertion as it was | the case is about a switch that waits |
| `clean.test.ts`, "stops when the target is not open" | state `cleaning` | state `switched`; the other two rows unchanged | N8 |
| `switch.test.ts`, "switching with any other pair: not_hosted", the pair `read_only` and no row | `not_hosted`, nothing changed | for `switching` only: `ready`, `target_restored`, in the table above it; the other five states as they were | R3 |
| `switch.test.ts`, "is waited for while a run that was cut off still opens it" (new in d128878430) | `switched` | `ready`, `no_says`, both hosting rows as after a give-up | R4: the target seen open is compared again, so the hook that refuses is called |
| `lost.test.ts`, "is refused, and nothing is changed" and "in the last moment" | the lost database answered and nobody asked | the same assertions with `althoughItAnswers` | N1; each case is about another refusal |
| `switch.test.ts`, "waits for a run that was cut off while it opened the source again" | its transaction written in the case | the same transaction from `lateState`, which the new case for the target uses too | no assertion changed |

## Guard to take out, and the case that must go red

| Take out | Red |
| --- | --- |
| `and d.state = 'disabled'` in `PROOF` | `lost.test.ts`: "when the database is enabled in the last moment" (the trigger of 3033 refuses it too, with another error) |
| `t.database_id = m.from_database_id` in `PROOF` | "when the tenant is sent there in the last moment", "the last statement too ..." |
| `m.state = $2` in `PROOF` | "when the move is given up and ended in the last moment" (written for it; the switched one is refused by the route as well) |
| `refuseUnlessLost` | "a database that is ...", "when the route names the target already" |
| `refuseUnfit`, each `throw` by itself | "a move in ... that nobody has given up", "a move that is ...", "the database the tenant lives in ..." |
| the trigger of 3033 (drop `databases_lost_guard`) | `staysLost` in every case before, in and after the switch; "platform.databases_lost_guard"; `packages/server-admin/test/databases.test.ts`, "never opens a database again that was lost" |
| the mapping of `DATABASE_LOST` in `procedures/databases.ts` | the same case of `databases.test.ts` (500 for 409) |
| `markLost` after `letWrite` instead of before it | "the command itself is killed before "source active"", "a run that takes the move after the mark ..." and the watch of both sides (`watched`) |
| the try of the lock in `runOn` | "beside another runner", both cases |
| `letWrite` in `beforeSwitch` | every case in `read_only`, `verifying` and `switching` |
| `readOnlyStartedAt !== null` there | "a source that was shut, but by no window of this move, stays shut" |
| `finish(..., { sourceLost: true })` | "whose run was killed before "source moved"" to ""mark queueRebuilt"", "whose queue cannot be rebuilt" |
| `there?.state !== 'active'` in `afterSwitch` | "beside a target that does not serve the tenant" |
| `isNew` around the audit line | "the command itself is killed before ...": each is told once |
| `markOpening` in `switchOver` | `switch.test.ts`: "before "target active": tried until it is back", "after a run that was killed before "target active"" and ""route"" |
| `=== windowOf(row)` in `mayBeOpen` | "the mark of an earlier window counts for that window only" |
| the `catch` of `switchOver` | "before "sequences"" and "before "epoch"" |
| `goBack` and its condition in `goOn` | "after a run that was killed before ..." (the first three points), `away.test.ts` row `switching` with the target away |
| the look at the route in `goBack` | "with a tenant that was sent elsewhere by hand" |
| the look at the state in `goBack` | "and disabled: the next run gives the window up and says why" |
| `markOpening` in `goOn` | "a target that is found open without a mark is marked before it is shut" |
| `shutTarget` in `goOn` | `switch.test.ts`: "active: shut when the window fails then ...", "active, killed before ..." (`source read_only` and after); the watch of both sides |
| the whole treatment of `active` in `goOn` (forward as before R4) | `lost.test.ts`: "a target that comes back open, as in an earlier stay ..."; `switch.test.ts`: "active: compared again before it opens", "active: shut when the window fails then ..." |
| `targetToo` in the call of `refusedByPlatform` in `goOn` | "a target that is found open without a mark is shut before the source opens", "killed after the refusal, before the target is shut ..." |
| `startsWith('5')` in `refuseIfItAnswers` | `lost.test.ts`: "a database whose server answers ..." |
| `look()` in `beating`, or `askIfGivenUp` back in `look` | `target-in-service.test.ts`: "ends a run that waits for its window, at the next beat" |
| the look at the target back behind `advance(move, 'cleaning')` | `clean.test.ts`: "is not begun while the target does not answer", "stops when the target is not open" |
| the way of `openWindowAgain` for `switching` (a shut target goes forward as before R3) | `lost.test.ts`: "a target that comes back as it was before the window ..."; `switch.test.ts`: "incoming: compared again before it opens", "incoming: shut when the window fails then ..." |
| the branch of `target_restored` | `lost.test.ts`: "a target that comes back as it was before the copy ..."; the two new rows of the table in `switch.test.ts` |
| `readSettledHosting` for the target (back to `readHosting`) | `switch.test.ts`: "is waited for while a run that was cut off still opens it" |
| `refusedByPlatform` in `goOn` | "and says incoming (active) of a tenant that was sent elsewhere by hand", "and out of service" |
| the look at the route in `refusedByPlatform` | the same with `incoming` and `null`, and "with a tenant that was sent elsewhere by hand" |
| `refuseIfItAnswers` | `lost.test.ts`: "b (main), when it answers or cannot be asked, unless told to"; `tools/db/test/move.test.ts`: "end-lost ends the move of a lost database ..." |
| `isLost(error)` there (every error taken for silence) | the same case, `not_asked` |
| `isMarked` in `endLost` | "but a database that is marked already is asked nothing" |
| `requireRoleUrls` in `endLost` of `move.mjs` | "end-lost after a switch names the address that the rebuild of the queue misses" |
| `target_restored` in `MOVE_ERROR_CODES` | `packages/server-admin/test/databases/alert-rules.test.ts`, "knows the codes of the checks ..." |

The reading of f3ac2768c4 has its own list of reds ("To be seen green, and red"); it is part of the run list.

Asked for and covered: two runners (a waiting run, and a second command at each point); a process killed between any two statements of the switch (`SWITCH_POINTS`: the next run with the target there, the next
run with it away, and `end-lost` after each), and between any two of the command; a target that returns; a second move of the same tenant, to a third database and never to the lost one.

## Results

| Command | Result |
| --- | --- |
| `pnpm db:setup`, `pnpm db:migrate`, a scratch template made anew | exit 0, 12 files applied |
| `packages/db`, `tools/db`, `tools/neon-mock`, `tools/standby`, slow files included (`ERP_SLOW_TESTS=1`) | 344 files, 7,620 cases, 0 red, 496 s |
| `packages/i18n tools/checks tools/test`, `server-admin/test/coverage`, `databases`, `moves`, `isolation/hosting-move`, `workflows/email-unconfirmed` | 49 files, 1,337 cases, 0 red |
| contract folders and `packages/db/test/write-path` (`ERP_CONTRACT=1`) | 46 files, 4,126 cases, 0 red |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `node tools/checks/frozen.mjs`, `--reviewed` | exit 0 each, 54 files |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks in 5,063 cases; 168 of 168 tenant tables, 375 of 375 procedures, 86 of 86 jobs |
| `pnpm kpi:move --gate --records 20000` | exit 0: KDB5 0 differing of 181,116 rows, 0 of 2,308 stored writes lost or wrong; KDB6 read-only for 1.2 s of at most 60 s; KDB7 0 failed of 5,080 requests of the other tenants; `autobuild/kpi.json` put back after it |

The guards, one at a time; "run, red" counts the cases of the files or names that were run:

| | Taken out | Cases run, red | The named case red |
| --- | --- | --- | --- |
| L01 | `and d.state = 'disabled'` in PROOF, with the first branch of the trigger | 24, 1 | yes |
| L02 | `t.database_id = m.from_database_id` in PROOF | 24, 2 | yes |
| L03 | `m.state = $2` in PROOF | 25, 1 | yes |
| L04 | `refuseUnlessLost` | 25, 4 | yes |
| L05a | `refuseUnfit`: the throw `not_given_up` | 24, 5 | yes |
| L05b | `refuseUnfit`: the throw `move_over` | 25, 4 | yes |
| L05c | `refuseUnfit`: the throws `wrong_database` | 24, 1 | yes |
| L06 | the trigger `databases_lost_guard` of 3033 | 55, 24 | yes |
| L07 | the same trigger, staff procedure | 1, 1 | yes |
| L08 | the mapping of `DATABASE_LOST` in `procedures/databases.ts` | 1, 1 | yes |
| L09 | `markLost` behind `letWrite` | 13, 5 | yes |
| L10 | the try of the lock in `runOn` | 2, 2 | yes |
| L11 | `letWrite` in `beforeSwitch` | 20, 10 | yes |
| L12 | `readOnlyStartedAt !== null` there | 7, 1 | yes |
| L13 | `finish(move, { sourceLost: true })` | 8, 5 | yes |
| L14 | `there?.state !== 'active'` in `afterSwitch` | 8, 1 | yes |
| L15 | `isNew` around the audit line | 13, 2 | yes |
| L16 | `markOpening` in `switchOver` | 13, 4 | yes |
| L17 | `=== windowOf(row)` in `mayBeOpen` | 13, 1 | yes |
| L18 | the `catch` of `switchOver` | 13, 2 | yes |
| L19 | `goBack` in the catch of `goOn` | 34, 6 | yes |
| L20 | the look at the route in `refusedByPlatform` | 101, 5 | yes |
| L21 | the look at the state in `refusedByPlatform` | 101, 4 | yes |
| L22 | `markOpening` in `goOn` | 23, 1 | yes |
| L23 | `shutTarget` in `goOn` | 22, 9 | yes |
| L24 | `active` in `goOn` goes forward as before R4 | 24, 13 | yes |
| L25 | `targetToo` in the call of `refusedByPlatform` in `goOn` | 3, 2 | yes |
| L26 | `refusedByPlatform` before `shutTarget` (the shut first) | 21, 1 | yes |
| L27 | `refusedByPlatform` in `goOn` | 21, 3 | yes |
| L28 | a shut target goes forward as before R3 | 24, 16 | yes |
| L29 | the branch of `target_restored` | 35, 3 | yes |
| L30 | `targetToo` in that branch | 35, 3 | yes |
| L31 | `readSettledHosting` for the target | 21, 1 | yes |
| L32 | `refuseIfItAnswers` | 3, 3 | yes |
| L33 | `isLost(error)` in it: every error is silence | 5, 5 | yes |
| L34 | `startsWith('5')` in it | 3, 3 | yes |
| L35 | `isMarked` in `endLost` | 24, 1 | yes |
| L36 | `requireRoleUrls` in the command | 7, 1 | yes |
| L37 | `target_restored` in `MOVE_ERROR_CODES` | 21, 2 | yes |
| L38 | the look at the target behind `advance(cleaning)` | 14, 4 | yes |
| L39 | `look()` in `beating` | 10, 1 | yes |
| L40 | `askIfGivenUp` back in `look` | 10, 2 | yes |
| L41 | N2: `lost=` in the list | 1, 1 | yes |
| P01 | the optional group `mayJoin` of the migrator | 35, 3 | yes |
| P02 | `mayBeIn` takes every group of a role that has `mayJoin` | 19, 1 | yes |

Three guards had no red case at first and have one now: `m.state = $2` (L03: "when the move is given up and ended in the last moment"; a move that is switched meanwhile is refused by the rest of `PROOF` as well), `look()` in
`beating` (L39: the target is in service again before the run reads anything else, so only a beat can have seen it), and the part of `refuseUnlessLost` that looks at the route (L04: the sentence; the code was the same without it).

## What was red in the first run, and why

| Case | Cause | Repair |
| --- | --- | --- |
| `hosts/create.slow`, `like-main.slow`, `remove.slow`, `roles.slow`, `registry-write.slow`, `registry/no-leak-commands.slow` | **product**: main's check of an existing login refuses each membership it does not name, and this track's `db:setup` puts `erp_migrator` in `pg_read_all_stats` | see below |
| `copy/tools-lock`, `copy/moves-table`: `db:logs switch` | set-up: main's command begins nothing while a database in use has no address. The tenant's lock was not lost in the merge (`commandLogsSwitchOptions` still writes each tenant under `withToolLocks`) | the second database has an address |
| `copy/lost`, "answers 53300" | the driver tries a full server again until `connect_timeout` is over | the case asks with a short one; no limit changed |
| `databases/alert-rules` (21) | set-up: `erp_admin` may not write all columns of `platform.databases` since main's 3013 | planted as the migrator; no grant widened |
| `workflows/email-unconfirmed`, the window | the case counted the steps of other runs of the same pass; the step itself waits as it should | the case follows its own run |
| `tools/db/test/migrator-writers` | 11 files of main's track TS6B not in the list, or with another count | each place read: none writes rows of a tenant; listed with the reason |
| `fleet/registry-rows.slow` (3) | this track added `databaseId` to the source of an export | the expectation names it |

## Changed after the readings

- **Product code, one place** (01b5fe98d6): `packages/db/src/hosts/database-roles.ts` and `roles.ts`. The migrator's line names `pg_read_all_stats` as a role it may be a member of (`mayJoin`); `checkExisting` and `loginProblem` take it.
  `db:create` does not grant it. Every other membership, of this role and of the others, is refused as before (P01, P02; "takes a migrator that may read the statistics, as a move needs it, and grants that to nobody").
- Everything else is in tests, this report and `docs/DECISIONS.md`. No limit or timeout was loosened.

## Deviations

- The database is marked as lost in every case, also when its target was never asked to open; the brief asks it at least for the case that the target may be `active`, the review for all. Reason in DECISIONS.
- The command does the rest of a switch first when no run had done it (queue, hooks). Not asked for; without it `done` would hide jobs that nobody finds.
- Before the mark every failure gives the window up, not only a target that does not answer, as in `verifying`. Otherwise a failure of another kind would keep the workspace read-only without need.
- `docs/RUNBOOK.md` keeps the sentence about `pnpm jobs:rebuild` only for a move that stays open.
- R3 asked for the case `incoming`; a target without a row or with `moved` is repaired as well, because a restore to before the copy leaves exactly that. `read_only` and `verifying` keep `not_hosted` there:
  an abort helps.
- N1: `not_asked` was not asked for. Without it a wrong password or a missing address would count as the silence of a lost database.

## For TS6DS16 (sentences of `docs/design/part-30.md` 2.21 that are not true any more)

- Step 4, "Switch, in this order": before the target's `set_state(tenant, 'active')` the platform gets `stats.targetOpening`; a target that is away before that gives the window up.
- "A run found in the window": a `switching` move whose route still names the source is compared again like a `verifying` one, its target made `incoming` first when it is open, and one whose target has no row gives the window up (`target_restored`).
- "Abort": "After the switch there is no abort" and the abort itself need the sentence that `pnpm db:move end-lost` ends a move whose database is lost.
- "Cleaning": the target is asked before the state `cleaning` is stored.
- 2.13 and 3.5: `platform.databases.lost_at` and `databases_lost_guard` (3033).

## What stays open

- A database in which other workspaces live cannot be `disabled`, so the command does not take it until they live elsewhere. That loss is an incident of its own (runbook).
- The rows of a workspace in a lost database can only be erased at its host; the runbook says so.
- A lost database that answers again is not dropped by `pnpm db:create --remove` while its own rows name a workspace; its project is deleted by hand, then `--project-gone`. The look of the removal was left
  as strict as it is.
- A target that came back from a backup with a hosting row the move does not expect (`restored`; `active` before `switching`): finding TS6D-F6, for TS6E; the way out of today is in the runbook (N9).
- A restore of the platform database beside an open move: finding TS6D-F7, for TS6E; one sentence in the runbook (N10).
- A move that an engine from before this commit left in `switching` has no mark. No move ran on a production platform.

Searched (rule 14): nothing generic in this piece; no package and no foreign file was used. No screen: the brief asks for none.

## For the one who goes on

- A server that is full (53300) is tried again by the driver for as long as `connect_timeout` says (30 s by default). A test that plants such an answer gives the address `?connect_timeout=0.3`.
- Since TS6B a command that changes every database begins nothing while one in use has no address. A row in `platform.databases` that a test adds needs `MIGRATOR_TENANT_DATABASE_URL_<ID>` or a sealed migrator credential, or is `disabled`
  (and then no move fills it).
- `erp_admin` may not write every column of `platform.databases` (3013): plant such rows as the migrator. Never widen the grant.
- A case that holds a transaction open must let go before its own limit: `setB` of `target-in-service.test.ts` is a process that blocks the event loop, so a late rollback never comes and the file hangs instead of going red.
- A guard that stands in a trigger is taken out in the scratch template (`erp_tpl_<hash>`, which takes no connection until `allow_connections` is set) and put back from the migration file; the staff tests use `erp_test`.
- A new place that opens a tenant as the migrator belongs in `tools/db/test/migrator-writers.test.ts`, after it was read.

What TS6DS15a must watch:

- The full reading of `kpi:move` (1,000,000 records) is still to be made; the one here has 20,000 and was not kept in `autobuild/kpi.json`. Nothing else may run on the machine, and it drops and makes the three `erp_multi_*` databases anew.
- The switch writes one small update more than at the last full reading (`targetOpening`), and the change into `switching` is a transaction now: look at the length of the window.
- Without `pg_read_all_stats` on the source a move is refused with `stats_refused`. `db:create` does not grant it, so a database made by it needs the statement once; on a hosted server it is the operator's.
