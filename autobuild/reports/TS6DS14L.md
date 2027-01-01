STATUS: BLOCKED

The end of a move whose database is lost for good (finding TS6D-F5), on top of 1f05fa8f7e (the merge of main 20ffb91152 and its repairs), on 1 January 2027 (UTC). It answers R1, R2, S2 and N5 to N9 of the
independent reading of that commit.

**Blocked only by the machine.** Everything is written and nothing has run: no test, typecheck, lint, check, migration or KPI. Only the syntax of the changed files was parsed by Node. Where this report says
that something holds, it was read, not measured. The status becomes DONE when the run list below has passed and the cases have been seen red as named. It changes tenant isolation, so it also needs its own
independent reading.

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

## Changed expectations, and why

| Case | Before | Now | Why |
| --- | --- | --- | --- |
| `switch.test.ts`, "the target away in the switch: tried until it is back" (stopped at `epoch`) | waits, then `switched` | replaced by `before "sequences"` and `before "epoch"`: given up at once; and `before "target active": tried until it is back`, with the old assertions | R2: before the mark the target is shut for certain |
| `away.test.ts`, row `switching` with the target away | `switched` | `ready`, `connection_lost` | the same; the marked case is in `switch.test.ts` |
| `tools/db/test/move.test.ts`, "lets go of a switch whose target is away" | no mark planted | plants the mark; every assertion as it was | the case is about a switch that waits |
| `clean.test.ts`, "stops when the target is not open" | state `cleaning` | state `switched`; the other two rows unchanged | N8 |

## Guard to take out, and the case that must go red

| Take out | Red |
| --- | --- |
| `and d.state = 'disabled'` in `PROOF` | `lost.test.ts`: "when the database is enabled in the last moment" (the trigger of 3033 refuses it too, with another error) |
| `t.database_id = m.from_database_id` in `PROOF` | "when the tenant is sent there in the last moment", "the last statement too ..." |
| `m.state = $2` in `PROOF` | "when the move is switched in the last moment" |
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
| `markOpening` in `goOn` | "a target that is found open without a mark is shut before the source opens" |
| `look()` in `beating`, or `askIfGivenUp` back in `look` | `target-in-service.test.ts`: "ends a run that waits for its window, at the next beat" |
| the look at the target back behind `advance(move, 'cleaning')` | `clean.test.ts`: "is not begun while the target does not answer", "stops when the target is not open" |

Asked for and covered: two runners (a waiting run, and a second command at each point); a process killed between any two statements of the switch (`SWITCH_POINTS`: the next run with the target there, the next
run with it away, and `end-lost` after each), and between any two of the command; a target that returns; a second move of the same tenant, to a third database and never to the lost one.

## Run list, when the machine is free

1. `pnpm db:setup`, then the tests by path, one Vitest at a time (`pnpm test <path>`):
   - `packages/db/test/copy` (new: `lost.test.ts`)
   - `packages/db/test/registry` (`functions.test.ts` compares the drizzle schema with the catalog: `lost_at` is in both), `packages/db/test/migrate`
   - `tools/db/test/move.test.ts`, `tools/db/databases.test.ts`
   - `packages/server-admin/test/databases.test.ts` and the staff tests of `moves`
   - `packages/server/test/isolation/hosting-move.test.ts`
   - with `ERP_SLOW_TESTS=1`: `packages/db/test/hosts/remove.slow.test.ts`, `packages/db/test/hosts/create.slow.test.ts`, `packages/db/test/migrate/versions.slow.test.ts`
2. `pnpm typecheck`; `pnpm lint` (everything was formatted by hand, so the formatter may move lines); `pnpm check` (migrations, findings, frozen, claude-md); `node tools/checks/frozen.mjs --reviewed`.
3. K1, for isolation changed; `pnpm kpi:move` with its gate and log, for `packages/db/src/copy/**` changed (one small update more in the switch).
4. `pnpm verify`.
5. The red runs of the table above.

## Deviations

- The database is marked as lost in every case, also when its target was never asked to open; the brief asks it at least for the case that the target may be `active`, the review for all. Reason in DECISIONS.
- The command does the rest of a switch first when no run had done it (queue, hooks). Not asked for; without it `done` would hide jobs that nobody finds.
- Before the mark every failure gives the window up, not only a target that does not answer, as in `verifying`. Otherwise a failure of another kind would keep the workspace read-only without need.
- `docs/RUNBOOK.md` keeps the sentence about `pnpm jobs:rebuild` only for a move that stays open.

## For TS6DS16 (sentences of `docs/design/part-30.md` 2.21 that are not true any more)

- Step 4, "Switch, in this order": before the target's `set_state(tenant, 'active')` the platform gets `stats.targetOpening`; a target that is away before that gives the window up.
- "Abort": "After the switch there is no abort" and the abort itself need the sentence that `pnpm db:move end-lost` ends a move whose database is lost.
- "Cleaning": the target is asked before the state `cleaning` is stored.
- 2.13 and 3.5: `platform.databases.lost_at` and `databases_lost_guard` (3033).

## What stays open

- A database in which other workspaces live cannot be `disabled`, so the command does not take it until they live elsewhere. That loss is an incident of its own (runbook).
- The rows of a workspace in a lost database can only be erased at its host; the runbook says so.
- A lost database that answers again is not dropped by `pnpm db:create --remove` while its own rows name a workspace; its project is deleted by hand, then `--project-gone`. The look of the removal was left
  as strict as it is.
- A move that an engine from before this commit left in `switching` has no mark. No move ran on a production platform.

Searched (rule 14): nothing generic in this piece; no package and no foreign file was used. No screen: the brief asks for none.
