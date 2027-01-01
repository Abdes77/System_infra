VERDICT: APPROVED

Second half of the one review of TS6DS14 (the engine, its commands, the region rule), read only, on
commit f81678f08b: `git diff 1a2f367b8a f81678f08b` (the eight first-parent commits after the merge of
e71595a278), the brief `autobuild/steps/TS6DS14.md`, the surrounding code, and the builder's report last.
No test, typecheck, lint, kpi, server or database command was run; the builder's counts and readings
are claims I did not repeat. No MUST. The SHOULD items do not stand in the way of landing; S1 and S2
are worth doing in this step, the others can go to TS6DS16 or TS7F with a line.

## MUST

None.

## SHOULD

### S1. The source scan can be passed by an unguarded writer in four text forms

`tools/db/test/migrator-writers.test.ts:81-90` (`placesIn`). The scan knows `tenantDbFor`, `getTenantDb`,
`snapshotTenantDb`, `openTenantPool`, `tenantPool`, `databaseUrl` with the literal `'migrator'`,
`withConn('migrator', <not platform>)`, and `loadDbEnv('migrator'` in a file that names `tenantUrls`.
A new file that writes a tenant as the migrator is not seen when it

1. takes the address from `tenantUrlOf('migrator', id, env)` (`packages/db/src/env.ts:109`, the function
   `registry.ts:382` uses), and connects with `connect(...)`;
2. sets the process role (`setDbRole('migrator')`, exported from `@erp/db`) and then calls
   `getTenantDb(tenantId)` without a role (`tenant-db.ts:1237` takes `currentDbRole()`);
3. reads `MIGRATOR_TENANT_DATABASE_URL` (or `_<ID>`) from the environment itself, as
   `tools/portal/end-links.mjs:59` does for its own check;
4. holds the role in a constant or a parameter (`const ROLE = 'migrator'; tenantDbFor(id, ROLE, env)`):
   the file's own comment admits this one.

Also: `guarded` only asks that the file calls `withToolLocks(` somewhere, so a second writer added to a
guarded file in place of a read keeps count and guard; and `LOCAL_ONLY` leaves `tools/(kpi|perf|seed|
rehearse|isolation|e2e)/` and every `packages/*/src/testing.ts` out entirely. Both are inherent to a
scan by text and fine as long as the limit is written down (it is, in the report). No writer of the
present tree is missed: I listed every source file outside tests that names `'migrator'` (42) and every
opening call whose role is not a literal; the unlisted ones open the platform only, or are definitions.

Repair: three more patterns in `placesIn` (`\btenantUrlOf\(\s*['"]migrator['"]`,
`\bsetDbRole\(\s*['"]migrator['"]`, `\bMIGRATOR_TENANT_DATABASE_URL`), and for form 4 count an opening
call whose role argument is an identifier in a file that holds the literal `'migrator'`. The files that
then appear get their line in `KNOWN` after a look (`tools/db/move.mjs:270` asks only whether the URL is
set; `tools/standby/config.mjs`, `tools/db/regions-target.mjs`, `tools/checks/deploy-build.mjs`,
`tools/portal/end-links.mjs` name the variable; `packages/db/src/isolation-probe.ts:421` reads).

To be proven (rows for the `it.each` at the end of the file; each is 0 on f81678f08b):

```ts
    ["connect(tenantUrlOf('migrator', databaseId, env))", 1],
    ["setDbRole('migrator');\nawait commitChange(getTenantDb(tenantId), change);", 1],
    ["connect(process.env.MIGRATOR_TENANT_DATABASE_URL_B ?? '')", 1],
    ["const ROLE = 'migrator';\nconst db = tenantDbFor(tenantId, ROLE, env);", 1],
```

### S2. `moves.schedule` skips the look for files when the tenant has an open move, and can then schedule unseen

`packages/server-admin/src/procedures/moves.ts:213-232` (`if (place.moving) return false;`) and `:246-262`.
The look is made before the transaction. For a tenant between `na` and `ca` with an open move it now
answers "no files" without looking, counting on `open_move` to refuse. If that move ends (`done`,
`aborted`) between this statement and `scheduleTenantMove` under the tenant's lock, a tenant with stored
files is scheduled to the other region with `hasFiles: false`. The runner refuses it at its start
(`copy/hooks.ts:83-93` asks the source itself, the move ends `failed`, nothing is written to the target),
so the rule holds; but the move stands as scheduled until then and its people may be told of a window
that never opens. Before this step the look was always made between two regions. Between two
deployments nothing changes: `moveProblems` refuses there with fresh regions whatever `hasFiles` says.

Repair: let `mayLeaveFiles` answer whether it looked; when it did not because of an open move and
`scheduleTenantMove` nevertheless made a move, throw the `open_move` issue inside the transaction (it
rolls back), so staff ask again and the look is made.

To be proven (`packages/server-admin/test/moves.test.ts`, with the file's own helpers; `call` as the
file uses it for an expected refusal):

```ts
  it('a tenant with files whose open move ends while the schedule waits is not scheduled unseen', async () => {
    inNorthAmerica();
    const abroad = register({ region: `'ca'` });
    const tenantId = await tenantIn();
    await withConn(
      'migrator',
      'tenant',
      (lane) =>
        addRows({ databaseId: 'main', lanes: [lane] }, 'tenant.files', [
          newRow('tenant.files', tenantId),
        ]),
      multi.env,
    );
    const open = await addMove(multi.env, tenantId, 'ready');
    // Holds the tenant's row: the schedule has made its look and waits in its transaction.
    const holder = platformRunner(multi.platform.connect());
    await holder.query('begin');
    await holder.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
    const asked = refused('moves.schedule', valid(tenantId, { to: abroad }), 400);
    await pollUntil(
      async () =>
        multi.platform.psql(
          `select count(*) from pg_stat_activity where datname = current_database()
            and wait_event_type = 'Lock' and query like '%platform.tenants%'`,
        ) !== '0',
    );
    await setMove(multi.env, open, `state = 'aborted'`);
    await holder.query('commit');
    await asked;
    expect(
      multi.platform.psql(
        `select count(*) from platform.tenant_moves
          where tenant_id = '${tenantId}' and state = 'scheduled'`,
      ),
    ).toBe('0');
  });
```

### S3. The region rule is in the engine only through the default hook list

`packages/db/src/copy/move.ts:946` (`hooks: deps.hooks ?? moveHooks()`), `copy/hooks.ts:59, 80, 136`.
`REGION_RULE` is the first entry of `moveHooks()`; a caller of `runMove` that passes `deps.hooks` replaces
the whole list, and the rule with it (at the start, at every resumed run and in the window). No command
does so today: `tools/db/move.mjs` and `move-watch.mjs` pass no hooks, nothing outside tests registers a
hook or names `crossRegion`. It becomes a way past the moment TS7F, which must lift the rule by a hook,
hands a list over instead of registering. Repair: the engine always calls the rule first, whatever list
it was given (`[REGION_RULE, ...(deps.hooks ?? registered).filter((h) => h !== REGION_RULE)]`), with a
case in `hooks.test.ts`: `runMove(id, { hooks: [] })` from `eu` to `na` ends `failed`, `cross_region`.
Or one sentence for TS7F in `docs/DECISIONS.md`.

### S4. `pnpm db:migrate` behind a window: the wait has no end and names the wrong cause

`packages/db/src/migrate.ts:144-173, 567-569`; `packages/db/src/copy/window.ts:149-182`;
`packages/db/src/generated/apply.ts:1268`. Both sides only try the lock, so there is no deadlock (see
"Found right"). What is left:

- the migration waits without a limit and logs `another run holds the migration lock; waiting for it`,
  also when the holder is a window. A deploy that waits five minutes behind a large tenant's window
  reads as a second migration that nobody can find. The same for the hourly generated phase. Repair: say
  in that line that a tenant's window holds it as well (`pnpm db:move list --open`), which is one string;
- the shared lock belongs to the window's two connections. A runner whose machine goes away without
  closing them leaves it until the server notices the dead connection, as it leaves `erp:move:<id>`
  and the lock of `pnpm db:online` today; until then no migration runs in those two databases. One
  sentence in the runbook (TS6DS16): end the backend that holds it (`pg_locks`, `locktype = 'advisory'`);
- windows that follow each other without a gap of 100 ms on one database (several runners) would keep
  a migration out for as long as they do: a try has no place in a queue. One `run --watch` leaves gaps
  (it closes its connections and replays the generated tables, under that same lock, between two moves).
  Nothing to change now; a sentence for whoever starts a second runner.

## Found right

**`cross_region` (the condition for landing).** One decision, `crossRegionRefusal`
(`packages/db/src/move-rules.ts:12-47`): another serving region is refused with and without files unless
`handled`; `na` and `ca` only with files. Every way I could find goes through it with regions read from
`platform.databases` at that moment:
- schedule by staff: `moveProblems` (`move-schedule.ts:201-207`, `handled: false`) inside the transaction
  that holds the tenant and both databases; `mayLeaveFiles` opens no tenant and writes no
  `staff_access.move` when the deployments differ, and its "yes" then changes nothing;
- `pnpm db:move schedule` and `drain`: the same `moveProblems`; `scheduleOne` opens neither side when the
  deployments differ; `drain` asks before `setDatabase`, prints one line, exits 1, `accepts_new` as it was;
- start: `refusalsOf` → `REGION_RULE.preflight`; the move ends `failed` before a hosting row is written;
- resumed `copying` and `ready`: `prepare` asks once in every run (`move.prepared` is per run); the move
  stays as it is with `cross_region`, copies no further and can be cancelled by staff;
- `run --id --now` and `run --watch`: the same `runMove`, no flag reaches the hooks;
- the window: `openAlone` and `openWindowAgain` ask again before `read_only` (a window found open is given
  up, source `active`, target `incoming`), and `beforeSwitch` asks once more after the comparison;
- unknown or missing region: `region` is `not null`; a region the code does not know serves itself
  (`regions.ts:22-24`), so it is refused against every other one (fail closed), and a new row of
  `platform.regions` without its line in `REGIONS` is refused too; a hook that throws for another reason
  is a refusal (`hook_failed`), a database that is not registered throws;
- no other writer of `platform.tenants.database_id` than `copy/switch.ts:103`;
- left open on purpose and written down (HM-7): a move found in `switching` is ended, not asked again.
The schedule knows no hook and refuses also where a hook would allow: said in the decision line for TS7F.

**The lock between `pnpm db:migrate` and a window.** The window takes `erp:migrate:meta` shared, by a
try, on its own reserved connection to source and target, before the checks; the checks then compare the
applied migrations of both sides (`migrations_differ`) under it, so no file can be applied on one side
between the checks and the end of the comparison. The migration takes it exclusively, also by a try in a
loop. Neither ever waits inside a lock statement, the move takes it after `erp:move`, the online lock
and before the tool lock is asked for, and nothing in the window asks for it exclusively
(`replayGenerated` runs in `prepare`, before): no deadlock. Released in a `finally` on every path of
`openWindow` and `openWindowAgain`; when `keepMigrationsOut` itself throws after the first of the two, the
lock ends with the lanes, which every such path closes before the run returns. A lane is a reserved
connection that the driver never replaces (`copy/open.ts`), so the lock cannot be lost unseen. With one
lane `move.sides(1)` never reopens the lanes, so the lock survives from the checks to `switching`.
Letting go at `switching` is right: nothing is copied after the comparison, and a switch that is given up
goes through a whole window again. Other moves keep their windows (shared). A migration that is at work
puts a window off by a minute (`migration_running`, in `MOVE_ERROR_CODES`) and gives up one that a dead
run left open, which is the right way round.

**The two guarded tools.** `tools/config/storage.ts` (all moving states) and
`tools/money/default-entities.ts` (window states) write inside `withToolLocks`, make the handle inside it
(the first look-up of the route in the process is under the lock, so a tenant that moved since the list
is written where it lives), count a refusal as failed, go on with the others, and say `FAILED after it`
when the lock's connection was lost after the commit. The `--check` forms take no lock.

**One lane in the window.** `WINDOW_LANES` 1 changes how many tables are hashed at once and nothing
else: `verifyAndRepair` still gets every copied table, every column, both sides, inside the window; hash,
buckets, repairs and limits are untouched; `NO_WORKERS` is a `set_config(..., true)` inside the reading
transaction and in the timed sample alike. `estimateWindow` now adds the tables up (it was the longest of
four lanes), so it announces more than before: about 2 min for a window the builder measured at 41.3 s.

**`kpi:move`.** `waitsOf` is pure: the moving tenant left out, an answer is inside when it was under way
at any moment of the window (both ends inclusive), the lower median, the slowest, the count, `null`
without an answer; shown in KDB7's line with the rate, judged nowhere; no target or limit changed.

**S6 of the first half does not hold.** I had made it depend on the engine ending a move inside a longer
platform transaction. It does not: `writeState` (`copy/rows.ts:153-190`) is one statement for `done` and
`aborted`, after the last row is gone, so `updated_at` before a claim means the rows went before the
claim and the count sees none. The comment in `archive-moves.ts:61-64` says so and the two new cases hold
it. Withdrawn.

**Deletion, retained files and restore beside a move** (not changed by this diff; read at the places
where they meet a move): `hasOpenMove` counts every state but `done`, `aborted`, `failed`, and `failed` is
reached from `scheduled` only, with nothing written; `beginRemoval` refuses the line under the tenant's
lock while a move is open, and `scheduleTenantMove` asks under the same lock, so past the line there is
no move and the rows of `tenant_moves` removed with the tenant are all ended ones; `endOpenMove` asks for
the abort or brings the cleaning forward, and every later slice reads the database from the platform
after the settle time; `retained.ts` reads through `getTenantDb` only, after that wait; a restore is
refused at its start and again in the swap's transaction (`move_open`, `moved_since` by the moves and
by the database at the restore point).

**Tests.** No existing assertion was dropped: the pure cases of `hooks.test.ts` are all in the new
table, `schedule.test.ts` keeps "one region with files is allowed", `plan.test.ts` and the count of
connections in `window.test.ts` changed with the required behaviour, `logged.test.ts` adds a region to
`REGIONS` for its process and removes it. No frozen contract file changed (`exports.test.ts` is a reviewed
list and got its reason). Nothing copied from elsewhere; no secret in code, logs or documents; the
documents were only added to, and name no fault of `main`.

## Not checked

- Nothing was run: the 38 "red before", the three test runs, K1, typecheck, lint, check, frozen and the
  full reading at 1,000,000 records are the builder's word.
- The brief's "a resumed run by the command" has its case in the engine (`hooks.test.ts`), not in
  `tools/db/test/move.test.ts`, where only `run --id --now` of a scheduled move is driven; same code path.
- `away.test.ts` beyond its standby cases, `kit.ts`, the two new tool tests and `tools/db/test/move.test.ts`
  line by line; the state table of TS6DS07b row by row against the code.
- `lifecycle/delete.ts`, `retained.ts` and `restore/**` as a whole: read only where they ask about a
  move. `lifecycle/{export,branch,archive,open-funds}.ts`, `snapshot.ts`, `packages/db/src/online.ts`,
  `forEachTenant`, the rights of `erp_migrator` in `tools/db/{setup,ensure}.mjs`: not read in this half.
- The builder's sentence that no tenant migration of the repository changes rows outside a function body.
- Whether the estimate stays above the window on a target slower than the source: one reading only.
- The repairs of the first half (M1, S1 to S5, S7) are in another worktree and not part of this file.
