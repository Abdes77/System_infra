STATUS: BLOCKED

The end of a move whose database is lost for good (finding TS6D-F5), on top of 1f05fa8f7e (the merge of main 20ffb91152 and its repairs), on 1 January 2027 (UTC). It answers R1, R2, S2 and N5 to N9 of the
independent reading of that commit, and, in a second commit on top of f3ac2768c4, R3 and N1 to N5 of the independent reading of that one (approved, no MUST); in a third, on top of d128878430, R4 and N6 to N8 of the reading of that one (approved, no MUST).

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

## Run list, when the machine is free

1. `pnpm db:setup`, then the tests by path, one Vitest at a time (`pnpm test <path>`):
   - `packages/db/test/copy/lost.test.ts` first, whole; then `switch.test.ts`, `away.test.ts`, `clean.test.ts`, `window.test.ts`, `rows.test.ts`, `target-in-service.test.ts`; then the rest of `packages/db/test/copy`
   - `packages/db/test/registry` (`functions.test.ts` compares the drizzle schema with the catalog: `lost_at` is in both), `packages/db/test/migrate`
   - `tools/db/test/move.test.ts`, `tools/db/databases.test.ts`
   - `packages/server-admin/test/databases.test.ts`, `packages/server-admin/test/databases/alert-rules.test.ts` and the staff tests of `moves`
   - `packages/server/test/isolation/hosting-move.test.ts`
   - with `ERP_SLOW_TESTS=1`: `packages/db/test/hosts/remove.slow.test.ts`, `packages/db/test/hosts/create.slow.test.ts`, `packages/db/test/migrate/versions.slow.test.ts`
2. `pnpm typecheck`; `pnpm lint` (everything was formatted by hand, so the formatter may move lines); `pnpm check` (migrations, findings, frozen, claude-md); `node tools/checks/frozen.mjs --reviewed`.
3. K1, for isolation changed; `pnpm kpi:move` with its gate and log, for `packages/db/src/copy/**` changed (one small update more in the switch).
4. `pnpm verify`.
5. The red runs of the table above, and those the readings of f3ac2768c4 and d128878430 name.
6. An independent reading of the third commit: it changes tenant isolation too (`goOn`). The first two are read.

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
