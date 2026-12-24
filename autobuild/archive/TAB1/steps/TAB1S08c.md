# TAB1S08c · Repairs from the early review of tables, functions and the tenant home

## Outcome

An independent reviewer read TAB1S03, TAB1S04 and TAB1S06 (findings at the end of this brief). Every finding is repaired with a test that failed before the repair, so that tracks TAB2 and TAB3 can build on these tables, functions and stores now.

## Read

- autobuild/steps/TAB1-common.md
- packages/db/migrations/platform/{4300,4303}_*.sql, tenant/4301_*.sql; packages/db/src/platform-api.ts (the experiment wrappers); packages/db/test/experiments-{tables,functions}.test.ts
- packages/server/src/experiments/{moves,tenant-store,index-row}.ts; packages/server-admin/src/experiments/{store,close,walk}.ts; packages/server-admin/src/procedures/delete.ts
- docs/contracts/tenancy.md section 3; docs/HOWTO.md, "How to change a frozen contract"

## Owns

- packages/db/migrations/platform/4304_*.sql, packages/db/migrations/tenant/4305_*.sql (new); packages/db/test/client-role.extras.json; the two test files above
- the files of packages/server/src/experiments and packages/server-admin/src named above, with their tests; docs/contracts/tenancy.md section 3; tools/contract-frozen.json (only by `pnpm contract:record`); lines in docs/DECISIONS.md

## Do not change

- Applied migrations, packages/server-admin/test/experiments/stories/**, memory-home.ts, stories.test.ts, packages/db/test/contract/**

## What to do

- **M1**: as the finding says. Cases: before and after the last day of intake; another user with the same visitor and a second unit of the same user are still drawn anew; the concurrent cases already in the test file still pass, and one new case sends the two calls of the scenario at once.
- **S1**: as the finding says, for both homes. The deletion of a draft, if a store function does that, must still work; the deletion of a tenant (`purge_tenant`, delete.ts) and its restore must still work.
- **S2**: an optional last field `rev` in the options of new shares and stop, in both homes. Given and not the stored one: `changed_since`. Not given: as today, so the frozen stories hold.
- **S3**: as the finding says, with a test of the two sessions.
- **S4**: only when there is one place in server-admin through which the feature is taken from a tenant: call `closeTenantTests` once from there, after the change is stored, and never let its failure undo or fail that change. Otherwise leave the code and write in `For later steps:` what remains and why.
- **S5**: the four rows, checked against the functions as they are after 4304. Then `pnpm contract:record` and the record line in docs/DECISIONS.md, which names `autobuild/reports/TAB1S08c.review.md` as the review.
- If a finding does not hold, say so with the proof in `For later steps:`.

## Done when

- every repair has a case that fails without it (try it, and say so in the report)
- the migrations run on all three targets; `pnpm test packages/db`, the stories of both homes, the experiments tests of server and server-admin, `pnpm test:split packages/server/test/experiments` and the two isolation files of the gate pass
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Findings:` (M1 and S1 to S5, each with repaired or not, and where), `Frozen files changed:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Try to break each repair, first M1 under concurrency and S1 as each app role. Judge every row of tenancy.md against the function itself. Your report names `docs/contracts/tenancy.md` by its full path with your judgement of the change. TAB1S11 still reviews the whole track afterwards.

## Out of scope

- "Trusted by contract" below is recorded, not changed.

## The findings



1 MUST, 5 SHOULD. No way found for one tenant to read, move or change another tenant's test.
"Experiment" means run in the throw-away database `erp_tab1_review` (4300, 4301, 4303, the real `tenant_fn.protect`, a stub `platform.tenants`); it is dropped.

### MUST

### M1 (S04) A person whose visitor row already carries their own user id is drawn anew and counts twice
`packages/db/migrations/platform/4303_experiments_functions.sql:112` (`if v_visitor.user_id is null`), with the insert of step 4 (`user_id = p_user`, for any unit).

- Scenario: `note('visitor:1', before null, 'b', user U)`, then `note('user:1', before 'visitor:1', 'a', user U)`. Step 4 of the first call wrote U on the visitor's row, so the second call reads it as "already taken over" and goes on to step 3.
- Result by experiment: `visitor:1 = b, counted` and `user:1 = a, counted`. The person silently changes version and is in the figures twice. After the last day of intake the second call answers no row at all (by reading).
- Against: Q43.108 ("*another* person with the same visitor is drawn anew"), design 5.7 point 3, and the function's own comment. The brief's wording ("when the visitor's `user_id` is null") has the same gap, so the builder followed it.
- Reach: no product code calls it yet. `drawUnit` (`units.ts`) and the designed `armFor` accept `userId` without `before`, so TAB3 can reach it. No test has a visitor noted with a user.
- Repair: migration 4304, `create or replace` with grants repeated, one condition:
  `if v_visitor.user_id is null or (v_visitor.user_id = p_user and v_visitor.counted) then`
  Tried by experiment: the person keeps `b` and the visitor stops counting; a second unit of the same user, and another user, are still drawn anew. The concurrent cases were not rerun with it. Add the case before and after the last day of intake.

### SHOULD

### S1 (S03) An app role can delete a started test and insert it again with other content
`4301_tenant_experiments.sql:96` and `4300_experiments.sql:10` (default rights keep DELETE); guards at `4301:187`, `4300:235` (only `before update`).

- By experiment as `erp_client`: UPDATE of `versions` refused; DELETE of the running test, then INSERT with the same id and a new `content`: accepted. Also accepted on a started test: a change of `id` (units and events lose their test) and `ended` back to `running`.
- Against the outcome of S03: "nobody, not even a wrong program, can change what is being tested". Own tenant only (row protection holds). No product code does it. The builder's report names the gap and leaves it to S11.
- Repair: 4304 (platform) and 4305 (tenant): `revoke delete on … experiments` from `erp_client, erp_admin` (tenant) and `erp_admin` (platform); `create or replace` of both guards that also refuses a change of `id` after the start and any change of `state` once `old.state = 'ended'`. `purge_tenant` runs as the owner and is not affected. Follow in `client-role.extras.json` and the rights case of `experiments-tables.test.ts`.

### S2 (S06, and S05 alike) New shares and a stop cannot say which `rev` the caller saw
`packages/server/src/experiments/tenant-store.ts:251` (`setTenantShares`), `:278` (`stopTenantTest`).

- Both lock the row and then compare `rev` with the value just read under that lock, so the compare can never fail for them. Scenario: staff see 50 % and set 10 %; a kind that decided on the older view sets 60 % a moment later; both are accepted and the older decision stands last.
- By reading. The signatures are those of design 7.3, and the frozen story ST15 wants two new stages at once both kept, so this is a gap in the design more than a fault of the builder. It is against design 5.7 point 6 and the first half of Q43.105.
- Repair, additive: optional `opts.rev`; when given and different, `changed_since` (in `sharesMove`/`stopMove` or their questions, so both homes gain). Cheap now, dearer once two tracks call these.

### S3 (S03 list in `delete.ts`, S04 lock) An index row can outlive its tenant
`packages/server-admin/src/procedures/delete.ts:139`; `4303:196` (`for key share`).

- `deleteTenant` deletes the index rows before the row in `platform.tenants`. A put between those two statements still finds the tenant, commits, and its row stays. By experiment with two sessions: tenants 0, index rows 1.
- `upkeep` (S08, `forgetTenant`) removes it within a day, so this is not for ever, but the deletion is not complete when it says so. There is no foreign key to catch it.
- Repair: move the `experiment_index` / `experiment_switches` deletes behind `delete from platform.tenants`. That statement waits for the put, and a later put gets `TENANT_NOT_FOUND`. No migration.

### S4 (S06, seen with S08) One failed index write that is not repaired
`packages/server/src/experiments/index-row.ts:42` (`putIndexRow`); `server-admin/src/experiments/walk.ts:51` (`pageAfter`).

- The hourly job writes missing rows, but only for a tenant with the feature. The platform's walk finds tenants only through the index. If every put since the test was created failed and the tenant loses `experiments.core` before the next hourly run, no row exists: the test is never closed and its units are never purged until the feature returns.
- By reading. Rare. When only a later put failed, the draft's row is there and `closing` finds the test (it takes every row that is not `ended`), so those cases are repaired.
- Repair: when the feature is taken from a tenant, call `closeTenantTests(tenantId, now)` once from there, or accept it in one line of the S08 report.

### S5 (S04) `docs/contracts/tenancy.md` section 3 lacks all four functions
The brief says the section does not list functions of later tracks. It does (`script_*`, `portal_domain_*`), and the frozen test says it is written from that table. Every other name in `FUNCTIONS` has a row.
Missing: `experiments_open`, `experiment_unit_note`, `experiment_index_put`, `experiment_off`. Add after `portal_domain_due` (names without `p_`, as the rows there). The file is frozen: `pnpm contract:record` and its record line are needed. The second row describes the function **after** the repair of M1.

```
| `experiments_open()` | rows `id uuid, kind text, subject text, state text, delivery text, watched_by text, versions jsonb, stages jsonb, goals jsonb, winner text, intake_until timestamptz, watched_until timestamptz, limits_rev int, waived text[], rev int` | Every test of `platform.experiments` with state `running`, `waits` or `watching`, by id; no draft and no ended one. Takes no id and reads no tenant. |
| `experiment_unit_note(test uuid, unit text, before text, version text, stage int, share int, user uuid)` | row `version text, stage int, share int, counted boolean, seen_at timestamptz, added boolean` | Notes which version a unit of a platform test got and returns the stored row, which wins over the arguments; `added`: this call stored it. An unknown, `draft` or `ended` test: no row. A unit with a row gets that row. Else, with `before` (the visitor who became the person `user`), the visitor's row is locked; when it names no person yet, or names `user` and still counts, the unit gets its version, stage, share, `seen_at`, `goals_done`, `due_at` and `counted`, also after the last day of intake, and the visitor's row gets `user_id = user`, `counted = false`, `due_at = null`. Else a new row with `seen_at = now()` and `due_at` = that plus the smallest `afterHours` of the goals, only while the test is `running` before `intake_until`, or `watching`; otherwise no row. Of concurrent calls for one unit one stores and all return the same row; one call per transaction. `USER_REQUIRED` (`before` without `user`, for a unit without a row); `INVALID_DRAW` (the test has no such stage, or the version does not have exactly that share, above 0, in it); `INVALID_UNIT` (not 1 to 120 characters). |
| `experiment_index_put(tenant_id uuid, test_id uuid, kind text, state text, outcome text, rev int)` | `boolean` | Writes the row of `platform.experiment_index` by which staff find a tenant's test: inserts it, or updates it only when the stored `rev` is lower; `true` when written, else `false`. `TENANT_NOT_FOUND` (no such tenant; a closed one is known); `TEST_TAKEN` (the index holds the test under another tenant). A test id the index does not know is trusted, and `rev` may jump by any amount: the row is a signpost, never the truth about a test. |
| `experiment_off(kind text, tenant_id uuid)` | `boolean` | Whether testing is switched off in `platform.experiment_switches` for `all`, for `kind:<kind>` or, with a `tenant_id`, for `tenant:<tenant_id>`; never which one, why or by whom. A null `tenant_id` asks for `all` and the kind only. |
```

### Looked at and found in order

- Definer functions: `search_path` with `pg_temp` last, no dynamic SQL, `public` revoked, grants by name; temporary tables of the caller shadow nothing (experiment); `erp_client` has no right on the platform tables (read; tried on one table).
- Races of `experiment_unit_note` (one unit twice, two persons with one visitor, one person through two visitors): no circle of locks found by reading; the test really waits for the blocked session. Not rerun.
- `experiment_index_put`: late or repeated rows never win; another tenant's test is `TEST_TAKEN`.
- Tenant store: every statement has `tenant_id = $1` from `db.tenantId`; the decision is made under the row lock; row, event, audit row and outbox entry are one `commitChange`; refusals throw inside it; two starts of one subject end in `subject_busy`; a key written twice answers the first test.
- Table lists: `TENANT_TABLES`, extras, row factories, `outside.ts`, `delete.ts` complete. Purge deletes events because it runs as the owner.
- Tests: I found none that cannot fail. One limit, named by the S04 report itself: the isolation case of `experiment_unit_note` always meets a stored row, so it never plants a **new** row under B's user id.

### Trusted by contract, for the reviewer of S11 to know

- The functions trust ids. A tenant's process can note a unit for any user id before that person comes, can claim an unknown test id in the index, and can raise the `rev` of its own row as far as it likes.
- `experiment_unit_note` accepts an older stage, so a version dropped in a later stage, or the loser while `watching`, can still be stored by a process with an old list (experiment). The brief allows it; the guard of TAB3 must not give out a stored version that was dropped.

### Not checked

- No test, migration command or `pnpm verify` was run; the builders' numbers are taken from their reports.
- S05, S07, S08, `checkTest` and `drawArm` were read only where these three steps touch them. Not read: the frozen stories in full (only the index stories, the shared helpers and the titles of the life stories), `docs/DECISIONS.md`.
- Load, query plans, and how long a move waits when the platform hangs after the commit instead of refusing.
- Restoring a whole tenant database to an earlier time (its `rev` would fall behind the index).
