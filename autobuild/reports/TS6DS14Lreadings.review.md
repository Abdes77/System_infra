# TS6DS14L: independent reading of f3ac2768c4 (parent 1f05fa8f7e, branch ts6d-lost-database)

VERDICT: APPROVED, on condition that the cases at the end are seen green and red as named. No MUST
in what this commit adds. One requirement before the track's end (R3: a `switching` move goes
forward into a target that came back from an earlier moment; older than this commit, made smaller
by it, but the new runbook text leads an operator to it). NITs N1 to N5.

Read from git objects only (`git show`, `git diff`, `git grep` at f3ac2768c4); nothing was run and
nothing written in a checkout. The builder's report (`autobuild/reports/TS6DS14L.md`, `STATUS:
BLOCKED`, nothing run) is a claim; every "by reading" below is mine. Read with the aim to lose rows,
to have a tenant live in two databases, or to reach another tenant.

## 1. `copy/lost.ts` and migration 3033

| Question | Answer |
| --- | --- |
| The proof of the route | Right. `PROOF` (`lost.ts:63-70`) stands in both writing statements (`markLost`, `endMove`), each in a transaction that first locks the tenant, both databases and the move (`locked`, 5 s per lock, local). Both run on the lane of `runOn`, which holds `erp:move:<id>`; `changeRoute` writes route and `switched` in one transaction on such a lane, so state `switching` with the route on the source means no switch was committed and none is on its way. A runner that lives answers `busy`; the command does not wait. |
| Who sets `lost_at` | The migrator only: `erp_admin` has column grants (3013) and `lost_at` is not among them; the trigger takes it only for a row that is and stays `disabled`. The command sets it only for the other database of that very move. |
| Who clears it, who opens the database again | Nobody through the product: the trigger refuses a change of `lost_at`, every state but `retired`, and `accepts_new` becoming true, for every role; it fires before the guards of 3012, 3016 and 3032 by its name. `setDatabase` refuses before its gate logs in; the staff procedure maps `DATABASE_LOST` to `DATABASE_NOT_READY`. Past it: only the table's owner with the triggers off, which HM-10 names. |
| A lost database that answers again with `active` in it | Nothing serves the tenant from it, by reading. *Routes:* the route guard sends a tenant to an `active` database only, and a lost one is never that again. In the `switching` case no process ever held a route to it (the route never named it); after the switch a stale route to the lost source lives 60 s at most (`tenant-db.ts:82`). *Jobs:* pointers are written into a target only after the switch (`rebuildQueue`), and the workers list `active` and `draining` databases and those named in variables, which the runbook tells to take out. *Client role:* reaches a database by the route only. *The second wall* (`hosting.enter`) is down for this tenant there, exactly as it is in every database that never hosted it (the lazy rule of 3001); the first wall is what holds, and it does. Outside the move only the removal's look and the purge read `hosting.tenants`; the removal refuses such a database, which is the safe side. |
| The two audit lines and a kill between | Right. `database:<id>` is written in the transaction of the mark, `move:<id>` in that of the end. Killed between: the database is lost for good, the move is open as it was, the source perhaps still shut. The next call marks nothing again (`isNew`), opens the source, ends the move; each line stands once. A regular run that takes the move meanwhile cannot switch (route guard), and with a target that answers it shuts the target before it opens the source (case "a run that takes the move after the mark …"). |
| A wrong but disabled database | It cannot be another move's database nor the one the tenant lives in (`refuseUnfit`), and not one that is in service (`not_disabled`, again in the statement). What is left is the right database that is in fact alive. That costs the database, which is then retired and deleted at its host with the tenant's rows in it; it costs no row of the tenant, before the switch (the source is the truth) nor after it (the target must answer and say `active`). See N1. |

Order before the switch (source asked, mark, source opens, move ends) is the right one: once the
source is open the target can no longer be routed to, whatever is killed where.

## 2. `done` after the switch

Right, also halfway. `afterSwitch` asks the target first (`active`, as the cleaning does), then runs
`finish` with `sourceLost` before anything is marked: a rebuild that fails for one role ends with
`rebuild_failed`, the move stays `switched`, the database is not marked and no audit line is
written (case "whose queue cannot be rebuilt"); the next call rebuilds both roles again, which is
harmless by the rebuild's own rule. Marks already stored (`queueRebuilt`, hooks) are kept, so a
second call does not repeat what is done. `sourceMoved` stays unset, so `isFinished` stays false and
each call passes `finish` again, which then does nothing. The source keeps its `read_only` row and
the old copy; it is lost and never routed to. No product code defines an `afterSwitch` hook today;
one that a run with hooks left `waiting` would make this command answer `hook_missing` for ever,
since the command passes none (as `pnpm db:move run` passes none).

## 3. R2, the mark `stats.targetOpening`

Right in every order of a kill I could build.

- *Written* before the target is asked (`switch.ts`, point `mark targetOpening`), by `mark`, which
  merges; nothing in the product replaces `stats` as a whole, so it is never lost. *Read* by
  `mayBeOpen`, bound to the window by `readOnlyStartedAt`. *Cleared* never, and it need not be: a
  new window has another start. A wrong "may be open" only makes the run wait or shut the target
  first; the dangerous side is a wrong "shut", and I found none: the target becomes `active` only
  after the mark of that window, and while it is `active` the window's start does not change
  (every way back to `ready` with the mark goes through `target incoming` first).
- Kill before the mark: no mark, target `incoming`; a target that is away gives the window up
  (`goBack`, with a look at the route and at the registry). Kill between mark and `target active`:
  mark, target `incoming`; away means waiting, which is the one statement left for `end-lost`.
  Kill after `target active`: as before. Kill inside a give-up: `fitsHosting` allows source
  `active` only beside target `incoming`; source and target both `active` is `not_hosted` and
  waits for a person.
- "Any failure before the mark gives the window up": right for each. The target is `incoming` for
  certain, `sequences` and `epoch` may be written or not without harm (they were left behind by
  give-ups before this commit too), a source that fails keeps `giveUp` trying until it answers,
  and a lost platform lane is thrown on. The route is proven there: the run holds the lock, read
  the route a statement earlier (`askPlatform`), and has not called `changeRoute`; `giveUp` asks
  the platform (`removalBegun`) before it touches the source, so a runner that lost its lane
  unseen writes nothing.
- A move that a version before this one left in `switching` with the target open has no mark; when
  that target is also away, `goBack` opens the source beside it. DECISIONS says so (N4).

## 4. The changed expectations

None proves less.

| Case | Judgement |
| --- | --- |
| `switch.test.ts`, "the target away in the switch: tried until it is back" | split into "before sequences / epoch: given up at once" (new, `pauses` 0) and "before target active: tried until it is back" with the old assertions; plus a kill before each of the five points with the target away, the earlier window's mark, a tenant sent elsewhere, a disabled target, a target found open without a mark. More than before. |
| `away.test.ts`, row `switching` with the target away | now `ready`, `connection_lost`; the waiting case with the mark is in `switch.test.ts`. Equal. |
| `tools/db/test/move.test.ts`, the watch | plants the mark, assertions unchanged. Equal. |
| `clean.test.ts`, "stops when the target is not open" | state `switched` instead of `cleaning`, and a new case with a target that does not answer. More. |

`lost.test.ts` holds the invariant I would have asked for: at every point of every case a tenant is
open on both sides only beside a database that is marked lost (`watched`).

## 5. The runbook section and HM-10

A tired operator can follow it without losing a workspace, with one gap (R3) and three remarks
(N1 to N3). What I held against the code: the order disable, abort, end-lost, passwords; "stop
every run first" (the command answers `busy` and says so); what each case needs to answer; that
nothing is emptied and what stays in the lost database; `--project-gone` for the removal; the
`DATABASE_IN_USE` sentences. HM-10 is accurate; its residual should name R3 until that is repaired.

## 6. TS6D-F5: what stays

Enough for the track's end, with R3. What stays open is honest and bounded: a database in which
other workspaces live cannot be disabled, so its moves stay open for as long as that database's own
incident lasts; the rows in a lost database go only with its project at the host. The first of
the two is also where R3 bites: such a database comes back from a backup.

## Findings

**R3 (SHOULD for this commit; required before the track's end). A move found in `switching` goes
forward without comparing again.** `packages/db/src/copy/move.ts`, `goOn` (the branch
`if (state === 'switching')`), and `packages/db/src/copy/switch.ts`, `switchOver`. Sequence:

1. The window verified both sides, the state is `switching`, the mark is stored, and the target is
   lost at `target active` or before `route`. The run waits, as it must.
2. The target comes back from a backup or from a point in time before the window. That is what
   `docs/RUNBOOK.md` "Restore a backup or a point in time" does (a new branch, then the same
   variables), it says nothing of open moves, and for a target in which other workspaces live it
   is the only way back, because `end-lost` does not take it.
3. The run (or the next one) finds source `read_only`, target `incoming`: `fitsHosting` holds,
   `switchOver` raises the sequences, writes the epoch, opens the target and changes the route.
   Nothing compares the rows again. The tenant works on a copy without its changes since that
   earlier moment; the old copy is removed seven days later.

In every earlier state the window's verification finds and repairs such a target; only `switching`
trusts what was verified before the outage. Before this commit the same held for the whole of
`switching`; R2 leaves the two statements after the mark.

Repair, small: in `goOn`, a `switching` move whose target says `incoming` is not taken forward. It
is verified again (the way of `openWindowAgain`, as for `verifying`), or its window is given up
(the target is seen shut, so no `targetToo` is needed) and the next window verifies. And two
sentences: in "A database is lost while a workspace moves", that a database which came back from a
backup is not the one that went away; in "Restore a backup or a point in time", to look at
`pnpm db:move list --open` first. To be proven, in `packages/db/test/copy/lost.test.ts` beside
"a target that is lost in the switch" (helpers as in that file):

```ts
it('a target that comes back as it was before the window is compared again before the tenant goes there', async () => {
  const { moveId, tenantId, role } = await plantKilled('route');
  expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
  expect(rowsIn('b', tenantId)).toBe(role);
  // As a restore to a moment before the window leaves it: not open yet, and without the last rows.
  await setHosted(env, tenantId, undefined, 'incoming');
  multi.b.psql(`delete from tenant.user_roles where tenant_id = '${tenantId}'`);
  const run = await turn(moveId);
  // The window is given up, or the switch is made with every row: never a switch without them.
  if (run.state === 'switched') expect(rowsIn('b', tenantId)).toBe(role);
  else {
    expect(run).toMatchObject({ state: 'ready' });
    expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
    expect(routeOf(tenantId)).toBe('main');
  }
  expect(rowsIn('main', tenantId)).toBe(role);
});
```

Red today by reading: the run ends `switched` and `b` holds no row of the tenant.

**N1 (NIT).** `lost.ts`, `endLost`: the command never asks whether the database answers. That is
right for one that somebody else can reach, but a healthy target whose abort only waited
(`copy_running`, `archive_run_open`) can be given up in a hurry, with no way back. A look that
refuses a database that answers unless a second flag says so would cost one connection attempt.

**N2 (NIT).** Nothing shows that a database is lost: `databases.list` and `pnpm db:databases list`
do not tell `lost_at`, and the staff page answers "not ready" to whoever tries. Show it where the
state is shown.

**N3 (NIT).** `tools/db/move.mjs`, `endLost`: after the switch the command needs the addresses of
the client and the admin for the rebuild, as `run` does (`requireRoles`); without them it answers
`rebuild_failed` and "run it again", which never helps. Check them first, or name them in the
runbook's paragraph.

**N4 (NIT).** `docs/DECISIONS.md` (TS6DS14L, the mark): "no move ran on a production platform" is
what makes a `switching` move without a mark safe. Put the sentence where a deploy is prepared: no
move in `switching` while this version goes out.

**N5 (NIT).** `lost.ts`, `afterSwitch`: a hook that an earlier run left `waiting` makes the command
answer `hook_missing` for ever. No such hook exists today; say in the comment that the command has
to be given the hooks a run is given, when the first one is written.

## Earlier findings

| Finding | State |
| --- | --- |
| R1 (the command of F5) | done as asked: `disabled` only, audit, (a) to (c), the database only `retired` afterwards; cases for each, for the refusals, for two runners, for a kill at each point |
| R2 (the mark before `target active`) | done; the platform is asked before a lane is opened |
| S2 (no case for the beat) | closed: "ends a run that waits for its window, at the next beat" |
| N5 to N9 of the reading of 1f05fa8f7e | closed: the wording of the 5 s, the batch on its way, `DATABASE_IN_USE`, the cleaning asks the target before `cleaning` is stored (code, with a case), the alert and the erasure in "What stays" |

## To be seen green, and red

Green, in this order (the first three depend on timing or on killed processes):

1. `packages/db/test/copy/lost.test.ts`, whole.
2. `packages/db/test/copy/switch.test.ts`, `away.test.ts`, `clean.test.ts`, `window.test.ts`,
   `rows.test.ts`, `target-in-service.test.ts` (with the case of the beat).
3. `tools/db/test/move.test.ts` (the command, the watch with the mark), `tools/db/databases.test.ts`.
4. `packages/server-admin/test/databases.test.ts`, `packages/server-admin/test/databases/alert-rules.test.ts`,
   the staff tests of `moves`; `packages/db/test/registry` (the schema beside the catalog: `lost_at`),
   `packages/db/test/migrate` (3033 applies).
5. `packages/server/test/isolation/hosting-move.test.ts`; with `ERP_SLOW_TESTS=1`
   `packages/db/test/hosts/remove.slow.test.ts` and `create.slow.test.ts`.
6. typecheck, lint, `pnpm check` (migrations, frozen, the threat model's rows), `pnpm kpi:k1 --gate`,
   `pnpm kpi:move --gate --log` (one update more inside the read-only time), `pnpm verify`.

Red, one guard out at a time; the report's table is right by reading, and these are the ones I
want seen:

| Taken out | Must go red |
| --- | --- |
| `t.database_id = m.from_database_id` in `PROOF` | "when the tenant is sent there in the last moment", "the last statement too …" |
| `m.state = $2` in `PROOF` | "when the move is switched in the last moment" |
| `and d.state = 'disabled'` in `PROOF`, together with the first branch of the trigger | "when the database is enabled in the last moment" |
| the trigger `databases_lost_guard` | `staysLost` in every case; both cases of the guard; the case of `databases.test.ts` |
| `markLost` moved behind `letWrite` | "the command itself is killed before source active", "a run that takes the move after the mark …", and `watched` |
| the try of the lock in `runOn` | both cases of "beside another runner" |
| `there?.state !== 'active'` in `afterSwitch` | "beside a target that does not serve the tenant" |
| `finish(move, { sourceLost: true })` | "whose queue cannot be rebuilt", the kills before `source moved` to `mark queueRebuilt` |
| `markOpening` in `switchOver` | "before target active: tried until it is back", the kills before `target active` and `route` |
| `=== windowOf(row)` in `mayBeOpen` | "the mark of an earlier window counts for that window only" |
| the `catch` in `switchOver` | "before sequences", "before epoch" |
| the look at the route in `goBack` | "with a tenant that was sent elsewhere by hand" |
| `markOpening` in `goOn` | "a target that is found open without a mark is shut before the source opens" |
| the look at the target put back behind `advance(move, 'cleaning')` | "is not begun while the target does not answer" |
| nothing (today's code) | the case of R3, until R3 is repaired |

## Frozen contract files changed by this commit

None (`docs/contracts/**`, `packages/*/test/contract/**`, `tools/contract-frozen.json` are not among
its 27 files).

## Not checked

- Anything a run shows.
- That `platform_api.database_endpoint` hands out the credential of a `disabled` or lost database;
  how each worker lists its databases beyond `tenantDatabaseIds`; the code of `rebuildPointers`.
- A restore of the platform database, or of a source, beside an open move: only the target in
  `switching` was followed (R3). The generated tables of a target that came back from a backup.
- `pnpm db:create --remove --project-gone` for a lost database: the runbook's words, not the code.
- `docs/ARCHITECTURE.md` and the report's list for TS6DS16 beyond reading them once.

---

# Repairs in d128878430 (parent f3ac2768c4)

VERDICT: APPROVED, on condition that the cases at the end are seen green and red as named. R3 and
N1 to N5 are closed. No MUST in this commit. The point left for me: a target found open in
`switching` should not go forward on trust either; I require that before the track's end (R4,
small, no telling apart needed), and until then the runbook's sentence "nothing has to be done"
is not true for that case. NITs N6 to N8.

Read from git objects only at d128878430; nothing was run and nothing written in a checkout.

## `goOn` and `openWindowAgain`, in every kill order

What a run can find in `switching`, and what it now does (`packages/db/src/copy/move.ts`, `goOn`):

| Source, target | Mark | What happens | Judgement |
| --- | --- | --- | --- |
| `read_only`, away | none | `goBack`: route and registry looked at, source opens, `ready` | right: the target was never asked |
| `read_only`, away | this window's | waits; `end-lost` is the way out | right |
| `read_only`, `incoming` | either | route and registry first (`refusedByPlatform`), then `openWindowAgain`: checks, last round, comparison with repair, `switching` again, switch | right; closes R3 |
| `read_only`, no row or `moved` | either | window given up with `target_restored`, the target made `incoming` first | right; it was `not_hosted` with a tenant nobody could free |
| `read_only`, `active` | either | marked when it was not, then forward without a comparison | R4 |
| `active`, `incoming` | either | give-up ended (`interrupted`), window again | as before |
| any other pair | | `not_hosted`, nothing changed | as before |

Kills inside the new way, each followed by a run that finds the move:

- after `advance(verifying)`: state `verifying`, the mark of this window still there, target
  `incoming`. Found again it is compared again. With the target away it is given up without
  `targetToo`, which is right although the mark says "may be open": in `verifying` the last thing
  the engine saw of the target, under its writer's lock, was `incoming`, and only a `switching` run
  opens it.
- after the second `advance(switching)`, before `target active`: the first row of the table again,
  with the mark: compared once more. A target that keeps dropping is compared each time, never
  trusted.
- after `target active`: found open, forward (R4).
- a failure inside the repeated window (a hook, the comparison, a stale copy, a stop signal): the
  source opens beside a target that is `incoming`; `copy_too_old` after a long wait sends the move
  back to copying while people work, which is the right end.
- a refusal of the platform at the route: `giveUp` with `targetToo`, as before.

The hooks' `beforeSwitch` is called a second time in a repeated window (N8).

## The target's hosting row under its writer's lock

Right, and needed: since a shut target can now lead to a give-up without `targetToo`, a last
`set_state('active')` of a run that was cut off must be seen first. `readSettledHosting` takes the
lock `setHosting` holds from before its statement; the cut-off run took that lock before the look
at its own runner's lock that precedes its commit, so either its commit is waited for and seen, or
it never comes (a run without its platform lane does not commit, a dead process rolls back). A wait
past the limit (`WindowLockError`) is handled as a target that is away: with the mark the run
waits, without it no run was ever at `target active`. The case "is waited for while a run that was
cut off still opens it" proves it: with the plain read the hook's give-up would leave both open.

## `target_restored`

Right. The condition (source `read_only`, target without a row or `moved`, state `switching`) is
what a backup of before `prepare` leaves; the target is made `incoming` before the source opens, so
`targetHostingBefore` keeps what `prepare` stored. `--watch` leaves the move alone, the alert knows
the code, the runbook says abort and schedule anew. A `run --id` all the same takes a whole copy
inside the window through the comparison's repair: long, but every row is compared (case "a later
window takes every row"). In `read_only` and `verifying` the same target still answers
`not_hosted`; see N6.

## `--although-it-answers`

Right. The order is: the move's own refusals, the registry's, then one connection, then the
writing. Only the failure of a connection counts as silence (`isLost` without the classes 53 and
57); a database that answers is `answers`, a refused login, a missing address or any other error is
`not_asked`; both are lifted by the flag only, and a database that is marked already is not asked,
so a call that was cut off always ends. No message holds more than a code. It is an interlock and
no proof: one attempt, so a database that sleeps past the connect limit or a broken network at that
second counts as silence (N7). The flag reaches the engine through `deps` and nothing else reads it.

## The changed expectations

None proves less.

| Case | Judgement |
| --- | --- |
| `switch.test.ts`, "with any other pair: not_hosted": the pair `read_only`, no row | taken out for `switching` only, where the table above it now expects `ready`, `target_restored` (also for `moved`); the other five states keep it. Equal. |
| `switch.test.ts`, row `switching`, `read_only`, `incoming`: `switched` | same expectation, now through the comparison; "is compared again before it opens" proves the comparison by a row that only a repair can bring. More. |
| `switch.test.ts`, "waits for a run that was cut off while it opened the source again" | its transaction moved into `lateState`; assertions unchanged. Equal. |
| `lost.test.ts`, `refused` and the two "in the last moment" cases with `althoughItAnswers` | the refusals under test come before the question or are in the statement; the new case calls `refused` without the flag and compares everything the command could have written. Equal. |

## The point left to judge: a target found open in `switching`

**The engine cannot tell the two apart cheaply, and it need not.** The target's hosting row has no
place for something of this window: `hosting.set_state` takes a state and `moved_to`, and
`changed_at` is the target's own clock, which cannot be held against the window's start from the
runner's clock. A token beside the row would need a tenant migration and a clause of the frozen
contract. The other cheap idea, storing on the platform what the target answered when it opened,
is written after the target's commit, so it is missing in exactly the case in which a run finds the
target open: a run that was cut off between `target active` and the route. Every version of
telling apart therefore needs the fallback "not known: do not trust", and that fallback alone is
enough.

**R4 (required before the track's end; not a condition of this commit).** `move.ts`, `goOn`, the
branch `there === 'active'`. Sequence: the workspace once lived in the target and moved away (a
move back, as a drain in the other direction makes them), or an earlier window of this move came as
far as `target active` and was given up at the route. This window is cut off between `target
active` and `route`, or its target is lost there. The target comes back from a backup of that
earlier moment: hosting row `active`, rows of then. The next run sees "open", goes forward, and the
workspace works on the old rows; its real ones are removed with the old copy seven days later.

Repair: a target found open is not trusted either. Keep `markOpening` (a kill right there must not
look shut), then make it `incoming` (it answers, so it can be told), then go the way of the row
`read_only`, `incoming` above. The cost is one more last round and comparison with the tenant
read-only, only after a run was cut off between two statements; the gain is one rule, "a run that
finds `switching` never opens the target without comparing", and the runbook's sentence becomes
true. Why required and not left to the runbook: the consequence is the worst there is and is
silent; the operator cannot see from outside what a backup says of one workspace; for a target in
which other workspaces live the restore is the only way back; and the repair is smaller than the
paragraph that would have to warn of it. To be proven, in `packages/db/test/copy/lost.test.ts`
beside the case of R3 (helpers as in that file):

```ts
it('a target that comes back open, as in an earlier stay of the workspace there, is compared again too', async () => {
  const { moveId, tenantId, role } = await plantKilled('route');
  expect(await hosted(tenantId)).toEqual(['read_only', 'active']);
  // As a restore to a moment when the workspace lived there leaves it: open, with the rows of then.
  multi.b.psql(`delete from tenant.user_roles where tenant_id = '${tenantId}'`);
  await addRows(side('b'), 'tenant.user_roles', [newRow('tenant.user_roles', tenantId)]);
  const run = await turn(moveId);
  // The window is given up, or the switch is made with the rows of now: never with those of then.
  if (run.state === 'switched') expect(rowsIn('b', tenantId)).toBe(role);
  else {
    expect(run).toMatchObject({ state: 'ready' });
    expect(await hosted(tenantId)).toEqual(['active', 'incoming']);
    expect(routeOf(tenantId)).toBe('main');
  }
  expect(rowsIn('main', tenantId)).toBe(role);
});
```

Red today by reading: the run ends `switched` and `b` holds the other row. With R4 the existing
rows "after a run that was killed before route" and `switching`, `read_only`, `active` keep their
expectation `switched`; only the count of `db.move_verified` grows.

## Findings

**N6 (NIT, until R4 a wrong sentence).** `docs/RUNBOOK.md`, "The new database comes back from a
backup": "Before the switch, and in `switching`, nothing has to be done" has two exceptions. A
target found open in `switching` is not compared (R4). And a move whose run was cut off in
`read_only` or `verifying`, with a target back from before the copy, answers `not_hosted` and the
workspace stays read-only until `pnpm db:move abort --id <move>`; say so, or give that window up
as `switching` now does.

**N7 (NIT).** `lost.ts`, `refuseIfItAnswers`, and the runbook's paragraph: one attempt is no proof.
Say in the paragraph that a database which sleeps, or a network that fails at that moment, looks
like silence, so the operator's word stays the thing that counts.

**N8 (NIT).** `window.ts`, `closeWindow`: a hook's `beforeSwitch` now runs twice for one window when
it is repeated. None exists in the product; say in the hook's description that it may be called
more than once.

## Earlier findings

| Finding | State |
| --- | --- |
| R3 (forward without comparing, target shut) | closed: `goOn` compares again; case as I wrote it, and "is compared again before it opens" |
| N1 (no question whether it answers) | closed: `refuseIfItAnswers`, `--although-it-answers`, `not_asked` |
| N2 (nothing shows `lost_at`) | closed for the command (`pnpm db:databases list`); the staff list still does not show it, which can wait for its screen |
| N3 (addresses for the rebuild) | closed: `requireRoleUrls` before the command begins, with the variable's name |
| N4 (no `switching` during a release) | closed: runbook, release list point 12 |
| N5 (hooks of the command) | closed as a comment |

## To be seen green, and red

Green, first the ones that depend on timing: `switch.test.ts` ("is waited for while a run that was
cut off still opens it", "is compared again before it opens", the two `target_restored` rows),
`lost.test.ts` whole (the two cases of a target that comes back; "when it answers or cannot be
asked, unless told to"; "marked already is asked nothing"; and every earlier case with an address
that leads nowhere, which now passes the question as silence), `tools/db/test/move.test.ts`,
`tools/db/databases.test.ts`, `packages/server-admin/test/databases/alert-rules.test.ts`, then the
list of the reading of f3ac2768c4 above.

Red, one guard out at a time:

| Taken out | Must go red |
| --- | --- |
| the condition `there === 'active'` around the way forward in `goOn` (a shut target goes forward) | "a target that comes back as it was before the window …", "is compared again before it opens", "and is not open yet when the window fails then" |
| `readSettledHosting` for the target, back to `readHosting` | "is waited for while a run that was cut off still opens it" |
| the branch of `target_restored` | "a target that comes back as it was before the copy …", the two new rows of the table |
| `targetToo` in that branch | the same case: the target stays without a row beside an open source |
| `refusedByPlatform` in `goOn` | "and out of service", "and says incoming of a tenant that was sent elsewhere by hand" |
| `refuseIfItAnswers` | "when it answers or cannot be asked, unless told to", the command's case "database b answers" |
| `isLost(error)` in it (every error is silence) | the same case, `not_asked` |
| `!codeOf(error)?.startsWith('5')` | nothing today: a case with a server that is full is missing; small, add it with R4 |
| `isMarked` in `endLost` | "but a database that is marked already is asked nothing" |
| `requireRoleUrls` in the command's `endLost` | "end-lost after a switch names the address that the rebuild of the queue misses" |
| nothing (today's code) | the case of R4, until R4 is repaired |

## Frozen contract files changed by this commit

None.

## Not checked

- Anything a run shows.
- A target whose hosting row says `restored` (track TS6E) in `switching`: it answers `not_hosted`
  and nobody can abort there; for TS6E to decide with its restore.
- A restore of the platform database or of the source beside an open move; the generated tables
  of a target that came back.
- `docs/ARCHITECTURE.md` and the alert's text beyond the changed lines.

---

# Repairs in c4c002993c (parent d128878430)

VERDICT: APPROVED, on condition that the cases at the end are seen green and red as named. R4 and
N6 to N8 are closed. No MUST, no SHOULD. Nothing more is required in the code before the track's
end; what is owed is the runs (this list and those of the two readings above). Two NITs (N9, N10)
widen what is handed to TS6E.

Read from git objects only at c4c002993c; nothing was run and nothing written in a checkout.

## `goOn` and `shutTarget`, in every kill order

The branch for `switching` with the source `read_only` (`packages/db/src/copy/move.ts`, `goOn`;
`shutTarget` in `copy/window.ts`) now is: mark when the target is open and unmarked; the route and
the registry; shut the target when it is open; then the way of `openWindowAgain`.

| Question | Answer |
| --- | --- |
| The target shut while the route names the source | Right, and only then. The route is read under the run's lock one statement before the shut, and only `changeRoute` of a lock holder moves it, together with `switched`; so at the shut no client has ever been sent to the target in this move. `shutTarget` returns after its commit, under the lock of the target's writers. |
| The route leads elsewhere | Nothing is shut and nothing opens: `refusedByPlatform` answers `route_differs` before `shutTarget` is reached (case "says active of a tenant that was sent elsewhere by hand"). That order is what matters: a tenant that somebody sent to the open target by hand keeps working there. The mark is written before the look; it is harmless and right (the target is open). |
| The target out of service | `giveUp` with `targetToo`: shut first, then the source opens (case "found open without a mark is shut before the source opens"). |
| A client or a job on the open target at that moment | None is sent there: the route names the source, a process keeps a route 60 s at most and this one never named the target, and the queue of a target gets the tenant's pointers only after the route. Should one write there all the same, `setHosting` waits for it under the tenant's lock (past the limit: `window_lock`, the run tries again), later ones meet `TENANT_NOT_HOSTED`, and what it wrote is taken away by the comparison, rightly: while the route names the source, the source is the truth. |

Kills, each followed by a run that finds the move:

- after the mark, before the shut: open and marked; the same way again, or waiting when the target
  is away (case "found open without a mark is marked before it is shut": without the mark the
  source would open beside it).
- inside the shut, its commit on the way: the next run reads the row under the same lock and sees
  what became of it; both answers are handled.
- after the shut: `switching`, marked, `incoming`: compared again; away, the run waits although the
  target is shut, which is the safe side, and `end-lost` stays the way out.
- in the repeated window: as read for d128878430. From `verifying` on a target that is away gives
  the window up without `targetToo`, which holds because that state is stored only after the target
  was seen or made `incoming` under its lock (case "killed before state switching, and then away").
- after `target active` again, before the route: open and marked: shut and compared once more.

Forward without a comparison is left only inside one turn, from the comparison straight to the
route. That is what R4 asked for.

## The changed expectation

"is waited for while a run that was cut off still opens it" ends `ready`, `no_says` with the source
`active` and the target `incoming`. It proves no less. What it has to prove is that the late
`active` is waited for and seen: with the plain read nobody waits on the target's lock, so the
case's own wait for that waiter runs out, and if it did not, the late commit would leave the
target open beside the source and `onSource` would fail. Before R4 the proof was "switched"; now
it is "shut again", which needs the row to have been seen open. The other cases of the group were
doubled for `active`, and the kills at six points, with the target there and away, are new. More
than before.

## TS6D-F6

Stated right, and rightly not folded into `target_restored`, which would write `incoming` over a
row whose meaning belongs to TS6E. `low` fits: a restore of a workspace is refused beside an open
move, so the product does not put `restored` there. Two things it leaves out: N9.

## Findings

**N9 (NIT, for TS6E with F6).** The same dead end exists for two more pairs, both only after a
target came back from a backup: (a) `restored` in `read_only` or `verifying`; (b) `active` in any
state before `switching` (a backup of an earlier stay). Both answer `not_hosted`, and the abort
stops at them too (`copy/clean.ts`, `TARGETS` holds no row, `moved` and `incoming` only), so the
runbook's "until the route names it, nothing has to be done, also when the backup says that the
workspace is served there" holds for `switching` alone. No row is lost and the tenant is open on
one side only; in `read_only` and `verifying` it stays read-only. The way out today is `end-lost`
with `--although-it-answers` for a target that can be disabled, else a developer. Widen F6 by these
two pairs and narrow the sentence; the natural repair is the rule of R4 (seen open while the route
names the source: mark, shut, go on), for the abort as well.

**N10 (NIT, for TS6E).** Area: a restore of the platform database beside an open move. Place:
`docs/RUNBOOK.md`, "Restore a backup or a point in time" and "After a restore of the platform
database"; `goOn` in `packages/db/src/copy/move.ts`. Not made by this commit and not narrower
before it. The steps are in the answer to the coordinator only, by the rule for a public
repository. Asked for: one sentence in the runbook, that every run of a move is stopped first and a
person holds `pnpm db:move list` against the hosting rows before any run starts again.

## Earlier findings

| Finding | State |
| --- | --- |
| R4 (a target found open goes forward on trust) | closed: mark, shut, compare again; my case and six kill points, each with the target there and away |
| N6 (the runbook's "nothing has to be done") | closed for `switching` and for a target back from before the copy; what is left is N9 |
| N7 (one try is no proof) | closed: runbook |
| N8 (`beforeSwitch` twice) | closed: the hook's description |
| the missing case for the classes 53 and 57 | closed: "a database whose server answers 53300 / 57P01 / 57P03" |

## To be seen green, and red

Green, first: `packages/db/test/copy/switch.test.ts` (the group "a target that is found in the
switch, before the route names it," whole; "found open without a mark is marked before it is shut";
"killed after the refusal, before the target is shut"; the table "what a run does with what it
finds") and `packages/db/test/copy/lost.test.ts` (the three cases of a target that comes back; the
three of a server that answers with an error). Then the lists of the readings of f3ac2768c4 and
d128878430, `pnpm kpi:move --gate --log` (the way without a cut is unchanged) and `pnpm verify`.

Red, one guard out at a time:

| Taken out | Must go red |
| --- | --- |
| the treatment of `active` in `goOn` (forward as before) | "a target that comes back open, as in an earlier stay …", "active: compared again before it opens", "active: shut when the window fails then …" |
| `shutTarget` in `goOn` | "active: shut when the window fails then …", the kills from `source read_only` on |
| `markOpening` in `goOn` | "found open without a mark is marked before it is shut" |
| `targetToo` in the call of `refusedByPlatform` in `goOn` | "found open without a mark is shut before the source opens" |
| `refusedByPlatform` before `shutTarget` (the shut first) | "says active of a tenant that was sent elsewhere by hand" |
| `readSettledHosting` for the target | "is waited for while a run that was cut off still opens it" |
| `startsWith('5')` in `refuseIfItAnswers` | "a database whose server answers …" |

## Frozen contract files changed by this commit

None.

## Not checked

- Anything a run shows.
- What `restored` means in a target and how TS6E writes it; a restore of the platform or of a
  source beside an open move, beyond N10.
- `docs/ARCHITECTURE.md` beyond the changed lines.
