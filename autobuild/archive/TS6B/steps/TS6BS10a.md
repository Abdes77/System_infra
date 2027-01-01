# TS6BS10a · `removeDatabase`

**Where this step stands.** `main` (b97228fce, with TS6A, TS7A, TS10A and T12G) and track T11F are merged into this branch, and TS6BS01, 02, 06, 07 and 08 are built; files, names and signatures below were checked in this checkout at a909c34c5 (23 December 2026). Where the code differs all the same, the code wins and the difference goes under "Deviations".

## Outcome

`removeDatabase` in `packages/db/src/create.ts` drops a retired database that serves nobody, at each of the three hosts, and nothing else: it is the one place of the product that can drop a database (Q30.28). It can be stopped anywhere and run again. TS6BS11 puts the command line on it.

## Read

- packages/db/src/create.ts (whole, TS6BS10), packages/db/src/registry-write.ts (`openCredential`, `requireMigrated`), packages/db/src/registry.ts (`environmentUrl`), packages/db/src/migrate.ts (`connect`, `readDatabaseIdentity`, `withAdvisoryLock`)
- packages/db/src/hosts/index.ts, local.ts, postgres.ts, neon.ts (their `remove`); autobuild/reports/TS6BS02.review.md ("Seen and left as it is"); autobuild/reports/TS6BS10.review.md (finding 1 and "Not changed, to know"), autobuild/reports/TS6BS10.md ("For the later steps and the reviewer")
- packages/db/migrations/tenant/3001_hosting.sql; packages/db/migrations/platform/3002_database_placement.sql (`databases_state_guard`); packages/db/src/purge.ts and packages/db/migrations/tenant/1135_purge_batch.sql (what a deletion leaves); packages/db/test/hosts/support.ts and create.slow.test.ts; packages/db/test/multi.ts (how a tenant's rows are staged and removed)

## Owns

- packages/db/src/hosts/index.ts, packages/db/src/hosts/neon.ts, packages/db/test/hosts/neon.slow.test.ts: only the method that looks a project up without creating one, with its cases
- packages/db/src/create.ts (`removeDatabase` and what it needs), packages/db/test/hosts/remove.slow.test.ts (new), packages/db/test/hosts/support.ts (added helpers); docs/DECISIONS.md (new lines at the end)

## Interfaces

```ts
removeDatabase(opts: { id: string; confirm: string; env?: Env }, deps?): Promise<{ id: string; hostRemoved: boolean }>;
```

It holds the same advisory lock `erp:db-create:<id>` as `createDatabase`.

`removeDatabase` (rows of any kind, `restore` included): `confirm` must equal `id`; the row must be `retired`; no `platform.tenants` row names it. If the row's `provider_ref` holds the mark `removing: 'true'`, the looks at the database below are skipped and it goes on with the drop. Otherwise it proves that it looks at the database it will drop: the database reached as the migrator (`environmentUrl(id, 'migrator', env)`, else `openCredential`: `databaseUrl` would answer an opened credential from its cache of 5 minutes) must say it is this id (`readDatabaseIdentity(...).databaseId === id`), since an operator
can edit a credential and a `provider_ref`. Every row of `hosting.tenants` there must be `moved`, or one of exactly two cases, which Q30.28 left impossible to remove:
- `active`, when that tenant id has no row in `platform.tenants` any more **and** no row left in any table of schema `tenant` there (a deleted customer: the deletion keeps the hosting row). Count per table, from the catalog, with `app.tenant_id` set to that id;
- `restored`, when the row's kind is `restore` (track TS6E removes its copies with this command).
Any other row refuses, naming the state and the count, never a tenant. That table has forced row-level security, so the migrator **sees no row and would count 0**: read it in one
transaction that runs `alter table hosting.tenants no force row level security`, reads ids and states, and is always rolled back; test that this really sees a row. A database that cannot be reached is refused.

**A creation that broke off** has no such proof (and at Neon it goes on costing money). Two cases, no wider, and both only while `platform.database_versions` has no row for the id and the environment does not name it (a database that was ever migrated is not one of these):
- the row has no migrator credential (stopped before stage 4). For `local` the host's `remove` runs only with a reference: without one its `create` made nothing it kept, or refused another owner's `erp_db_<id>` (`mismatch`), which `remove` would drop. Then nothing is dropped and `hostRemoved` is false.
  For `neon` it runs with an empty reference too: the adapter looks the project up by its exact name `erp-<id>` and never deletes another one, and a project left behind costs money.
  **But the project may be another platform's** (review of TS6BS10): a second platform in the same Neon organization (staging beside production) can have a live `erp-<id>`, which `createDatabase` adopted into `provider_ref` and then refused at stage 3, leaving exactly such a row. So before the mark and before any delete, look into the project: its owner URL
  from Neon without creating anything (a small new method of the adapter, such as `ownerUrlOf(ref)`, that finds the project by reference or exact name, waits bounded as `create` does and never sends a `POST`; no project found means there is nothing to drop), connect as the owner, and require that neither schema `tenant` nor schema `hosting` exists in any database of the project that the owner can connect to. One of them there, or a project that
  cannot be looked into (no answer, no URL, no login, wait over), is refused with a fixed sentence: this may be another platform's database; remove the project at Neon by hand if it is not. When the refusal says so, nothing was dropped and nothing was marked. What remains is another platform's creation that broke off before its own stage 5: it holds no tenant; say it in the report;
- it has one, the database answers, its own id is null, **and** neither schema `tenant` nor schema `hosting` exists there (stopped before stage 5). With one of them there, removal is refused: the creation is finished first.

Once every look has passed, `removing: 'true'` is written into `provider_ref` and committed **before** the host is called, so a run that stops after the drop, or loses the host's answer, is finished by the next one: the database is gone by then and could not be looked at again (an adapter takes "gone already" as done; the mark is
taken out of the reference it gets). Then `remove` at the host
(`not_removable` for `postgres`: `hostRemoved: false`, the operator removes it there), then its rows in `platform.database_credentials` and `platform.database_versions` are deleted and `provider_ref` is emptied; the registry row stays `retired`. Every part can run twice.

- Roles belong to the local server, not to one database, and every test of the run connects with them: never create, alter or drop an `erp_*` role on it. Tests that make roles use scratch names (`ts6b_…`, as packages/db/test/hosts/roles.slow.test.ts).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"), so `pnpm verify` stays under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. The gate runs every one of them and fails when a named file did not run.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- No test of this step calls `migrate()` on a shared test database (`erp_test`, the databases of `split`) or runs the dated parts there: migrate.test.ts and extra.test.ts already collide on `erp_test` now and then (autobuild/FINDINGS.md, TS6B-F2). packages/db/test/migrate/databases.ts (TS6BS07) makes, registers and drops databases of your own.
- `createScratch(prefix)` of packages/db/test/registry/scratch.ts gives a file a platform database of its own that is also its tenant database `main`; `envFor(name)` gives its variables, `dropScratch(name)` drops it. It accepts only prefixes `erp_ts6a_<letters>_`: take one of your own (such as `erp_ts6a_remove_`) and do not change the helper.

## Tests

`remove.slow.test.ts`: each refusal (state, tenant row, `incoming`, `read_only`, `active` with a platform row, `active` of a deleted tenant with one row left in schema `tenant`, `restored` in a database of another kind, wrong confirm, unreachable, a credential that points at another database: nothing dropped); success twice with a `moved` row, with a deleted tenant's `active` row, and with `restored` in kind
`restore`; the table is forced again after every way out; a run that stops between the drop and the deletion of the rows is finished by the next; a creation stopped at `registered`, at `host` and at `credentials`, set `disabled` and then `retired`, is removed (host database gone); one stopped in stage 5 with schema `tenant` there is refused; one that ended in a `mismatch` leaves the other owner's database alone;
a row without a credential that the environment names, or that has a versions row, is refused; for `postgres` the rows go and `hostRemoved` is false.
At Neon (the stand-in): a `retired` database is removed, project and database gone, 404 afterwards, twice; a creation stopped at `registered` and one stopped at `host` with an empty reference are removed by name; a project of another name is never deleted; **a row without a credential whose project (by reference, and by name with an empty reference) holds schema `tenant` or `hosting` is refused, no `DELETE` was sent, and project, database and rows are as before; the same when the project cannot be looked into**; the look sends no `POST`; a run that stops after the project was deleted is finished by the next.

## Done when

- `pnpm verify` exits 0: one full run to its end (about 27 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed
  anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/remove.slow.test.ts:28 packages/db/test/hosts/create.slow.test.ts packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/neon.slow.test.ts` prints ok
- docs/DECISIONS.md has lines `- TS6BS10a: …` for the rolled-back `no force` read, the two removable cases (extends Q30.28), the identity check before a drop, the removal of a creation that broke off (extends Q30.28) and by name at Neon, the look into a project before it is deleted, the mark `removing`, and the kept `retired` row

## Out of scope

Any change to the stages of a creation (a defect a test shows is repaired and named), the command line (TS6BS11). No export from `index.ts`. Rule 14: no search.

## For the reviewer

Can it delete a Neon project of another platform in the same organization? Is the database that was looked at the one that is dropped? Name every way data that a tenant owns could be dropped, and the line that stops it.
