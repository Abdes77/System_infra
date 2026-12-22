VERDICT: NOT APPROVED

Independent review of track TS10A, database side (`docs/REQUIREMENTS.md` section 12), head 416ce601 on `claude/final-build-ts10a`. The reviewer did not see the work. One MUST, thirteen SHOULD. Nothing in the repository was changed but this file.

How it was tested: two scratch databases (`rev_database_a`: platform and tenant `main`; `rev_database_b`: a second tenant database), each a copy of the run's template `erp_tpl_aadea2e52e7b3931`, tenants A (`aaaaaaaa-…0001`) and B (`bbbbbbbb-…0002`) in `main`. Rows were written as `erp_client` or `erp_admin`, then `applyGeneratedMigrations({ env })` or `replayGeneratedMigrations` was run from `tsx` scripts. The scripts are in `/tmp/claude-0/s/820769409203/scratchpad/rev-database/` (`p1_render.ts` … `p9_misc.ts`, run as `node_modules/.bin/tsx <script>` from the repository root); every output quoted below is from those runs. `packages/db/test/generated/apply.test.ts` was run once as it stands: 12 passed.

## MUST

### M1. A lock on one tenant's platform row stops the phase for every tenant, with the migration lock held; a release waits behind it

`packages/db/src/generated/apply.ts:857-872`. The last step of every item, `stillPending` (858) and the update of `platform.record_type_moves` (860), runs outside every `try`, and the update runs on the platform connection, which has no `lock_timeout`. Everything on the tenant side has a 5 s timeout and retries; this statement waits for ever.

Proof (`p3_harm.ts platformRowLock`): A and B each have a `planned` placement. An `erp_client` session does `begin; select platform_api.record_type_move_report(A, '[{"typeId":…,"state":"planned","ddlPending":true}]')` and stays open. Then the phase:

```
client tx holds A platform row (report in open tx): STILL RUNNING after 20 s
  waiting sessions: [{"usename":"erp_migrator","wait_event":"transactionid","q":"update platform.record_type_moves\n        set ddl_pending = $3, state = $4, last"}]
  advisory locks held: [{"pid":9524,"usename":"erp_migrator","granted":true}]
  B placement=planned platform=planned/pending=true
  after client rollback: 20096 ms {"applied":[…A create_1, …B create_1],"failed":[]}
```

While it waits the phase holds `erp:migrate:meta` on the tenant database, so B's item, every later tenant, parity, the next hourly run and the `pnpm db:migrate` of a release (which takes the same lock, without a timeout, `packages/db/src/migrate.ts:120`) all wait as long as that session lives. The hourly job has no `timeout-minutes`, so the wait is up to GitHub's 6 hours. This is the same class as the `last_error` defect of the last review: one tenant's state stops the phase for all tenants after it. It needs an app-role transaction left open on that row (`erp_client` through the report function, `erp_admin` through the function or the table); nothing on `main` writes such rows today, so it is reached once TS10B or TS10S reports moves.

The same two lines also let a plain error end the phase for everyone: with an `erp_client` session holding `lock table tenant.record_type_placements in access exclusive mode` (the default privileges allow it), `stillPending` throws out of `applyOne`:

```
client holds ACCESS EXCLUSIVE on placements: 3087 ms -> {"THROWN":"55P03 canceling statement due to lock timeout"}
B placement=planned platform=planned/pending=true
```

In a release (`generated: 'also'`) that throw is exit code 1, against `docs/contracts/tenancy.md` 8.4 ("a failed item never blocks a release"). The tenant list of parity (`apply.ts:987`) is outside its `try` in the same way.

Smallest repair: in `applyOne` put `stillPending` and the platform update inside a `try`; run the update in `platform.begin` after `set local lock_timeout = <lockTimeoutMs>`; on any error that is not a connection error call `fail(...)` and go on to the next row. Do the same for the `inTenant` at 987.

Test that should fail first (K1 suite, beside case 7b): as `erp_client` on the platform database of `moved`, `begin`, report a type of A, keep the transaction open; run `applyGeneratedMigrations({ env: movedEnv(), tenantIds: [A, B], lockTimeoutMs: 500, retries: 0 })` raced against 10 s. Expect it to resolve, B's table made and B's platform row `ddl_pending = false`, A's item in `failed`. Today it never resolves.

## SHOULD

### S1. After a connection lost while idle the phase goes on without the advisory lock

`packages/db/src/migrate.ts:109-127`, `apply.ts:1030`, `replay.ts:151-173`. `isConnectionError` stops the run only when a statement fails. A connection that ends between two statements is reopened by the driver without an error, and the session lock is gone.

Proof (`p7b_lostconn.ts`): A's placement row is locked by a tenant session so the phase sits in a retry pause; the phase's backend (the lock holder) is ended with `pg_terminate_backend`; the tenant session then rolls back.

```
advisory lock holder before kill: [{"pid":10727,"state":"idle","wait_event":"ClientRead"}]
terminate 10727 true
phase after its tenant connection was terminated while idle: 3658 ms {"applied":[…A create_1, …B create_1],"failed":[]}
advisory lock holders after: []
```

Two `create table` ran as the migrator with no lock held, and the run reported success. Design 4.1 ("so it never runs beside a migration") does not hold in that case. No tenant boundary is crossed (DDL and ledger row are one transaction, names are unique), so this is not a MUST. The file runner on `main` has the same gap. Repair: read `pg_backend_pid()` when the lock is taken and compare it at the start of every `inTenant` transaction and before every `runAlone`; a different pid is a connection error. Test first: the probe above, expecting a throw and no table of B.

### S2. `applied` and the log name migrations that were rolled back

`apply.ts:499`, `539`, `735`, `818`, `839-840`. The name is pushed inside the transaction, before the state updates; when a later statement of that transaction fails, the name stays.

Proof (`p9_misc.ts A`): a tenant session holds `select … for update` on A's own column rows.

```
{"applied":["g_1e2774_create_1","g_3d2288_create_1"],"failed":[{"name":"g_1e2774_create_1","error":"ddl_failed"}]}
migrate: generated g_1e2774_create_1 failed: ddl_failed (55P03)
migrate: generated applied g_1e2774_create_1
placement aaaaaaaa 000320 planned null        (no table, no ledger row)
```

Repair: return the names from the transaction and push them after `inTenant` resolves. Test first: that probe, expecting `applied` without A's name and no "applied" line for it.

### S3. A phase that waits for the lock makes the lock holder's concurrent index fail

`apply.ts:1030` uses the waiting `pg_advisory_lock`. A waiting statement holds a snapshot; `replay.ts` and the test helper `underGeneratedLock` avoid exactly this with a try-lock loop, the phase does not.

Proof (`p7d_wait.ts`): a session holds `erp:migrate:meta` (a release applying a `-- erp:no-transaction` file), the phase starts and waits, the holder builds an index concurrently:

```
waiting phase: [{"wait_event":"advisory","holds_snapshot":true,"q":"select pg_advisory_lock(hashtextextended($1, 0))"}]
release's concurrent index, attempt 1: FAILED after 1003 ms: 40P01 deadlock detected
release's concurrent index, attempt 2: FAILED after 1002 ms: 40P01 deadlock detected
```

Every retry of the release fails while the phase waits. Only the shared GitHub concurrency group keeps the hourly run away from a release; a phase started by hand does not have it. Repair: take the lock in `applyDatabase` with the loop of `replay.ts` (`withTryLock`). Test first: the probe, expecting the holder's index to build.

### S4. The hourly workflow: no time limit, the release group, the secret on every step

`.github/workflows/generated-migrations.yml:25-30`. Not run here; from the file and GitHub's documented rules. (a) No `timeout-minutes`: with M1 a hung run holds the group `release-refs/heads/main` for 6 hours. (b) GitHub keeps one waiting job per group and cancels an older waiting one when a new job arrives; the hourly job joins the group of `migrate` and `deploy`, so when one release job runs and another waits at minute 23, the hourly job cancels the waiting release job. `tools/checks/ci-workflow.mjs` demands the shared group, so this is a decision to take again, not a slip. (c) The secret is in the job's `env`, so `pnpm install` sees it too (as in `ci.yml`). Triggers (`schedule`, `workflow_dispatch`), `if: github.ref == 'refs/heads/main'`, `ref: main`, `permissions: contents: read`, the gate step and "no other secret" are as the check says. The branch rule stands in the workflow file itself, so it guards against a mistake, not against a person who can push a branch (true of `ci.yml` too). Repair: `timeout-minutes: 15`; with S3 repaired, a group of its own; `env:` on the run step only.

### S5. Rows the phase skips stay `ddl_pending` for ever, and reported rows are not bounded

`apply.ts:841-845`; `packages/db/migrations/platform/3300_record_type_moves.sql:237-246`. Proof (`p3b_mass.ts`): `erp_client` reported 5,000 rows for A (100 calls, 291 ms). Each run then opens a transaction per row and leaves them pending (`run 1: 2572 ms … skippedLines=5000`, `run 2: 2435 ms … skippedLines=5000`, `still pending rows: 5000`); on a remote database each row is five round trips. `record_type_moves_for(B).tablesInDatabase` answered 5000 against a limit of 200, for every tenant of the database, with no table in existence. The functions trust the caller by contract, so this is not a leak; it is a cost every release pays and a limit one tenant's reports can use up. Repair: on "no placement" and on a placement that needs no DDL, write `ddl_pending = false`; count tables from the catalog or the ledger when TS10B enforces the limit.

### S6. `erp_admin` reaches migrator-only states through the restore functions

`packages/db/migrations/tenant/3810_restore_stage.sql` (`restore_stage_put`, `restore_swap`: `SECURITY DEFINER`, owner `erp_migrator`, `EXECUTE` for `erp_admin`) and `packages/db/migrations/tenant/3301_record_type_placements.sql:82` and `:172` (`current_user = 'erp_migrator'`). Proof (`p4c_restore.ts`), as `erp_admin`:

```
ERR  admin: direct insert moved (control): P0001 RECORD_TYPE_TRANSITION | placement: none -> moved
OK   admin: restore_stage_put placements {"n":1}
OK   admin: restore_swap {"r":{"record_type_columns":{"deleted":16,"inserted":1},"record_type_placements":{"deleted":11,"inserted":1}}}
dddddddd-…0141|moved|rt_m_4ba3ef4d45959a6c10ec315e6b3eff8c8ba5b605|2      (table_name derived from tenant B's id)
ffffffff-…0142|live|ready
```

Eleven placements in every state were deleted and one inserted `moved` with a table name of another tenant, a column `live`, an index `ready`. The header of 3301 says the restore functions run as the migrator, so this is known; but design 5.1 states "An app role cannot set `table_name`, a column row `added` or an index `ready`", and the `guard` kind of `tenant-tables.ts` is enforced in TypeScript only. The phase refuses to act on such a row (`p9_misc.ts D`: `table_mismatch` for the item and for parity; B's table got only its own parity column), and `erp_admin` can already purge or restore the same tenant, so no right over another tenant is gained. It must be closed before TS10B reads placements to choose a table. Repair: a new tenant migration in which `restore_stage_put` and `restore_swap` refuse the two tables (the restore compares them, it never needs to write them), or accept only staged rows equal to the live ones. Test first: K1 case 4, as `erp_admin`, the two calls above expect `invalid_table`.

### S7. `kind`, `text_class` and `rev` of 3301 (question 4)

`3301_record_type_placements.sql:166-251` has no rule for `kind` or `text_class`. Proof (`p4b_columns.ts`), as `erp_client`, in each of `requested`, `added`, `filling`, `live`: `kind text->jsonb: ALLOWED rows=1`, `text_class false->true: ALLOWED rows=1`. Can it be used today: no. Nothing reads either column: `apply.ts:434` selects `field_id, state, index_state, index_attempts`, and every type in DDL comes from the plan. It can wait for TS10B, on one condition written into that track: the record store takes a column's kind from the field type or the plan, or a new migration makes both columns unchangeable for app roles once the row has left `requested`. Also for TS10B: an app role may insert a `flagged` placement with any `rev` (`insert flagged rev 99: ALLOWED`) and may delete and insert again, so a `rev` can repeat; a cache keyed by `rev` alone would be wrong. Every other transition was tried and matches design 2.10 and 2.11 (below).

### S8. `checkRenderedSql` and `verifyLedgerRow` accept more than the templates write; a re-ordered ledger is replayed

`render.ts:696-704`, `685-695`, `616-628`; `replay.ts:87-115`, `279`, `201-203`. Each needs write access to `meta.generated_migrations` of the source (no app role has any: `has_table_privilege` false for both), and whatever runs stays inside the templates and the asked tenant's own tables. Accepted by `checkRenderedSql` (`p1_render.ts`): a no-transaction line before `alter table`; `comment on table` alone; and (case 11 below) a `create table` with only `tenant_id` and its `protect`, without key, checks, comment or indexes. Replay (`p6_replay.ts`):

```
8 index before its column: index_2 / columns_3: OK applied=3            (order of the names is not checked)
9 duplicate counter … named create_2: OK applied=4 … tables=[1e2774:14cols/5idx]   (a row of kind create that adds a column "zz")
10 kind index row holding marker + alter table: REFUSED sql_refused not an index
    target: ledger=[g_1e2774_create_1, g_1e2774_columns_2] tables=[1e2774:13cols/4idx]   (two rows ran before the refusal)
11 create row without comment/indexes/pkey: OK applied=1 … tables=[1e2774:1cols/0idx]
```

Case 10 is against the header of `replay.ts` ("one failing check … runs nothing"); the frozen sentence of tenancy.md 8.4 (checksum, `checkRenderedSql`, names) still holds. Repair: `checkRenderedSql` returns the statement kinds and refuses a no-transaction line before anything but one concurrent index; `verifyLedgerRow` ties `kind` to them (`create`: create table, protect, comment, plain indexes; `columns`, `parity`: `alter table` only; `index`: the one statement) and requires key and comment in a `create`; the replay refuses counters that repeat or that put anything before the `create` of a table the target lacks. Tests first: cases 8 to 11 as refusals with the target unchanged.

### S9. Stop point (c) records a table that differs from the rendered one

`apply.ts:344-384` compares columns, indexes, comment, row security, policy and owner. Proof (`p7c_stops.ts`): each of these gave "the table exists and matches; recorded without DDL": the three check constraints dropped; `grant all … to public`; the app roles' grants revoked; a trigger added; the table unlogged. Refused, as they should be: a second policy, row security not forced, the policy replaced under its name, a comment naming tenant B, another column, another index, a view, a partition and an index of that name. Only the migrator can make such a table. Repair: compare `pg_constraint` definitions, `relpersistence`, the trigger count and `relacl` (against `tenant.record_type_placements`) as well.

### S10. An invalid index left by a killed run costs an attempt without a build

`apply.ts:616-639`: `create index concurrently if not exists` does nothing when the name exists, then the leftover is dropped and counted. Proof (`p7c_stops.ts last`): `(b) an invalid leftover of a killed build: {"failed":[{"name":"g_1e2774_index_2","error":"index_failed"}]} col=requested/1`. Three interrupted runs leave the request `failed` although no build failed. Repair: when the index exists and is invalid before the build, drop it, then build.

### S11. A system column outside the renderer's fixed sets fails parity for every tenant, and the release goes on

`render.ts:47-59` (`BASE_TYPES`, `FIXED_DEFAULTS`). Proof (`p9_misc.ts G`), after `alter table tenant.records_v2 add column zz_review boolean not null default false` (also `text not null default 'x'`, `smallint`, `numeric(12,2)`):

```
{"applied":[],"failed":[{"name":"g_1e2774_parity","error":"generated_plan_invalid"},{"name":"g_3d2288_parity","error":"generated_plan_invalid"}]} | exit code of a release (also): 0 hourly (only): 1
```

Design 2.5 promises that a release which adds a system column "finds it on every generated table before the new build serves". With such a column no generated table gets it, no new table can be created, and the release still exits 0. Repair: `tools/checks/record-tables.mjs` refuses a column added to `tenant.records` or `tenant.records_v2` whose type or default the renderer does not hold (or the sets grow by `false`, `true`, `''::text`), and a parity refusal caused by a base column fails `pnpm db:migrate` in a release.

### S12. A database id that is a member of `Object.prototype` ends the phase

`apply.ts:1108` (`tenantUrls[row.databaseId]`). Proof (`p9_misc.ts L`): `erp_admin` inserted `platform.databases` id `constructor` and a tenant in it with a pending row: `{"THROWN":"ERR_INVALID_URL Invalid URL"}`. Repair: `Object.hasOwn(tenantUrls, row.databaseId)`.

### S13. For TS10B, not isolation: a long text value cannot be indexed

Design 2.5 puts a btree on the raw column of every indexed text-class field. Proof (`p7_index.ts`, part 2): one row of A with a 12.8 kB value; the `index` build ended invalid three times and the request was left `failed` (`a: 1771=live/failed/3 last_error={"code":"index_failed",…}`); B was not affected. On a table that has the index, a save of such a value is refused by the database. TS10B's copy and store need a rule for it.

## The frozen documents

- `/home/user/System_infra/docs/contracts/tenancy.md` section 3: the two rows are what the code does. Tried: owner `erp_migrator`, `search_path = pg_catalog, platform, pg_temp`, `EXECUTE` for `erp_client` and `erp_admin` only, one function per name, 50 items pass and 51 do not, a repeated `typeId`, every member's shape, an unknown tenant writes nothing, the request and confirmation columns unchanged by a report, the nine states counted, items of the asked tenant only.
- `/home/user/System_infra/docs/contracts/tenancy.md` 8.4: true but for two sentences that say more than the code does. "A failed item … never blocks a release": true for an item; M1 shows a wait and a thrown error that are not items. "gives each generated table … the columns … it lacks": only a table that a placement of a tenant with a platform row in that database claims, and only a column inside the renderer's sets (S11); another table is logged and left. The sentence on `replayGeneratedMigrations` is true as written.
- `/home/user/System_infra/docs/contracts/records.md` 1.5: what the code does (`rt_m_<40 hex>` in schema `tenant`, `<column>` and `<column>_currency`, `extra`).

## The tests (question 8): assertions that prove nothing

- `packages/db/test/generated/apply.test.ts:656` "never retries a lost connection: a new one would not hold the advisory lock": it checks two pure functions against a list of codes. No test loses a connection; S1 runs green beside it.
- `packages/db/test/generated/apply.test.ts:388` "drops an index that ends invalid, counts the attempt…": the test plants the invalid index itself; the phase's own build statement is a no-op each time. It would pass if the phase never built anything, and it fixes the behaviour of S10. No test has a build of the phase end invalid (S13's probe does).
- `packages/db/test/generated/replay.test.ts:92` "…refuses a tampered row before running anything": in each tampering the tampered row is the only row left to run, so a replay that verified and ran row by row would pass. No test re-orders a ledger or gives a row another kind (S8).
- `packages/db/test/generated/render.test.ts:478`, `479`, `673` `expect(() => checkRenderedSql(…)).not.toThrow()` on the renderer's output: `finish()` (`render.ts:233`) has already run the check, so they cannot fail.
- `packages/db/test/generated/apply.test.ts:541` and K1 case 7 (forged platform row): they prove the skip. They would also pass if the phase set no tenant at all (forced row security then hides every placement); that the tenant of the platform row is the one set is proven only by the tests that make a table.
- No test holds a lock on a platform row (M1), on a column row (S2), or waits on the migration lock beside an index build (S3).

The trigger matrices of `placements.test.ts` and K1 case 4, K1 case 7b (the `last_error` repair) and the malformed-batch cases would fail if the code were wrong: the probes below found the same answers independently.

## Tried and not broken

1. Data to SQL: 67 changed copies of a rendered migration (missing `protect`, `protect` first, twice, or of another table; a comment naming another tenant or with an extra member; `--`, `/* */`, `$a$`, `''`, backslash, `e'…'`, `u&"…"`, upper case, tab, CR, NBSP, a full-width semicolon, NUL; `drop`, `create table as`, `like`, `inherits`, `partition by`, `unlogged`, `temp`, `if not exists`; defaults with a string or a function; `references`; another schema, an unqualified table, `tenant.records`, two tables; a unique or expression index, another collation, another `where`; a 5 MB identifier) were all refused; the only shapes accepted beyond the templates are those of S8. 2 MB of blanks and 100,000 statements were checked in under half a second.
2. Hostile plans written as `erp_client` and run through the phase: null, array, string, number, missing members, an extra member, upper-case and braced ids, a quote and `drop table` in a field id, a kind holding `") ; drop`, full-width and Arabic digits, a zero-width joiner, a 10 MB string, kinds `TEXT`, `text `, `varchar(10)`, a full-width `ｔ`, 401 columns: each `generated_plan_invalid` (NUL is refused by jsonb itself), and B's table was made in the same run every time. Given to the renderer directly: repeated fields, a `__proto__` member, kinds `__proto__` and `toString`, `v` as a string, an id with a trailing newline, `n` of 0, a string or 1e21: refused.
3. Catalog values: a base column name with a quote, with a trailing newline, `f_…`, `extra`; types `character varying(10)`, `constructor`; defaults `'x'::text`, `nextval(…)`, `now()\n`: refused before any text.
4. Sixteen `last_error` values (text, array, number, extra member, bad code, nested object, `__proto__`, a trailing newline, 5 MB of text): the platform row got null, the phase went on to B; the reported shape is mirrored. The repair is right.
5. Equal type ids in A and B: two tables, each with its own tenant in name and comment. A plan naming another type: `plan_type_mismatch`. A platform row forged for B by `erp_client`: B's own placement decides, the forged state and error are overwritten.
6. With A set, as `erp_client` and as `erp_admin`: an insert for B and a move of a placement or column row to B are refused (42501); no `set role`, no `session_replication_role`, no `truncate`, no `disable trigger`. `erp_client` has no privilege on the two platform tables or on schema `meta`, cannot create in `tenant` or `public`, and cannot make a temporary table; neither app role holds any privilege on `meta.generated_migrations`.
7. Placement transitions: all 110 pairs of states as both app roles match design 2.10; `table_name`, `table_created_at`, `type_id` refused in every state; `rev` set by hand is overwritten on update; `on conflict do update`, `merge` and delete-then-insert do not get round the trigger. Column rows: all state and index pairs match 2.11; `index_attempts`, `type_id`, `field_id` refused; delete only in `requested`.
8. The two platform functions: 61 malformed batches, 60 refused with `INVALID_BATCH` and nothing written (also when the first item is valid); the one accepted is a time with second 60, which PostgreSQL reads as the next minute.
9. One tenant against the others: a row lock on A's placement (A fails with 55P03 after the retries, B is made); a plan of 2,000,000 columns (188 MB) and one with a 200 MB string (refused in 6 s and 3 s, B is made); A's table dropped (`table_missing`, B's column and index applied); a snapshot held open by A's session (B's index fails with 55P03, no attempt counted, no invalid index left, built at the next run); A's index failing on its own data (A `failed` after three, B untouched).
10. Restart points: (a) only clears `ddl_pending`; (b) a valid index is recorded without a second build, one of that name with another definition fails the item; (c) a matching table is recorded without DDL.
11. Replay: only the asked tenant's rows are read; changed SQL with the old checksum, an appended `drop` with a new checksum, B's table name in A's row, B's row relabelled as A's (with and without A's type), a null type, a changed name, a name the target has with another checksum or tenant: each refused with the target unchanged; a second replay applies nothing; with the lock of either side held it stops with `lock_busy` before reading; the same database under another host name ends in `lock_busy`.
12. `pnpm db:typemoves status` (its `main` run against the scratch databases): exit 0, the tables, ledger and pending rows listed, no URL; with a wrong password for one database that database is reported "not read" and no password is printed. By reading, not by a run: the connections of the phase, of the replay and of `typemoves` are each closed in a `finally`.

## Clean-up

No probe file was put in the repository. The scratch databases `rev_database_a` and `rev_database_b` were dropped after the last run. `erp_test` and the `moved` databases were touched only by the one run of `apply.test.ts`.
