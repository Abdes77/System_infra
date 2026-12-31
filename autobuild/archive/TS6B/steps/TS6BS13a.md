# TS6BS13a · The join with track TS7B (J1)

**Where this step stands.** Track TS7B (tenants in regions, head b0c04a8bf) and `main` (b069e2035, with T11F) are merged into this branch, and that merge has had its own review. This step joins what a text merge cannot: two ways to one database, two role checks, two sets of lists. It is J1 of autobuild/specs/TS7B-JOIN.md (section 4). Files and names were read on 24 December 2026 in both heads, before the merge was finished: where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

1. **The local target `regions` goes through the sealed credential** (Q31.42), as production does. Today `prepareTarget` in tools/db/regions-target.mjs migrates `na1` by naming its URL in `MIGRATOR_TENANT_DATABASE_URL_NA1`. That name goes from the file. The new order in `prepareTarget(vars, keys, log)`:
   1. `migrate({ env: vars, log })`: the platform and `main`;
   2. the row of `na1` and its three sealed credentials (`client`, `admin`, `migrator`);
   3. `migrate({ env: { ...vars, DATABASE_SECRET_KEYS: LOCAL_DATABASE_SECRET_KEYS }, databaseId: 'na1', log })` (packages/db/src/migrate.ts; an `env` that is given is used as it is). It **resolves on failure**: look at `result.failed` and throw a `DbEnvError` with the sentence it holds;
   4. `setDatabase` to `active` and accepting, then `openRegion`.

   `registerRegionDatabase` does steps 2 and 4 in one call today, for the fixture `twoRegions()` (packages/db/test/regions/two-regions.ts, whose `sql` has `unsafe` only). Split it into two exported parts and let it call both, so the fixture stays as it is. What stays too: the lock `erp:regions-target` over the whole run, the refusal of `production` and of every other target before a connection, and "a database of target regions does not exist; run pnpm db:setup". That sentence comes from SQLSTATE `3D000`, which is thrown for the platform and `main` only; for `na1` the missing database is an entry of `result.failed`. Give both the same sentence.
2. **One role check** (Q31.43). `assertSafeDbRole('client')` of a regional deployment (`checkClient`) and this track's `assertSafeDbRoleAt` share `check` of packages/db/src/role-safety.ts. The SQL stands once, in packages/db/src/role-check.ts (`unsafeReason(url, kind, limitMs?)`, `unsafeRoleReason`), which role-safety.ts exports again: reporting.ts would otherwise load it in a circle. `main` changed role-safety.ts as well (the check of a named role, used by tools/standby/switch.mjs, and `types: JSON_TYPES` on the connection, which the check `json-types` asks of every `postgres(` call), so look for what the merge left twice: a second `CHECK`, `reasonOver` or loop over URLs, an unused import, a connection without the types. `assertSafeDbRoleAt` calls `check` without a limit. When the merge has it right already, change nothing and say so.
3. **The guard over this track's connections** (Q31.43). Read every place that opens a tenant database or a credential: `git grep -nE "postgres(<[^(]*>)?\(|(^|[^.[:alnum:]_])connect\(|openTenantPool\(|tenantPool\(|databaseUrl\(|openCredential\(|new PgBoss\(" -- 'packages/*/src/**' 'apps/**'`. The report has a part `## Connections` with one line per file, by its path: the functions, the role, in which process it runs, whether it can reach another region, and why it may. The gate compares the files (tests aside, 27 at the merge of main, 6a3dca297) with that part. `connect(` is the owner commands' own wrapper (packages/db/src/migrate.ts): archive-drop.ts, generated/apply.ts, generated/replay.ts and online.ts open databases through it alone. The `client.connect()` of packages/server/src/adapters/mail-socket.ts is a socket, no database, and the pattern leaves method calls out. A file whose match is something else (packages/server/src/advertising/transport/managers.ts has an `openCredential` of its own) gets a line that says so.
   The rule: owner commands (migrator) and staff code (admin) may reach every region; a **client** path in a **deployed** process may not, but for `withCrossRegion('provision', …)`. `requireSafeRoles` (packages/db/src/registry-write.ts) and stage `safe` of `createDatabase` log in as `client` in an owner command, look at the role and read no tenant: allowed, and the list says so. A path that breaks the rule is repaired here, with a test that fails without the repair.
4. **The lists stay apart**, each with one meaning, and none calls another (Q31.44): `localDatabaseIds` (packages/db/src/region-sweep.ts) and `localDispatchIds` (packages/db/src/queue.ts), client code, by region; `servedDatabaseIds` (packages/server-admin/src/fleet/databases.ts), staff code, by state, every region; `migrationTargets`, `ownerTargets`, `migratorDatabaseIds` (packages/db/src/migrate-targets.ts), owner code, every region. The comment at `servedDatabaseIds` says that it knows no region and is not `servedDatabaseRegions` of packages/db/src/regions.ts, because "served" reads like it.
   Track TS6C is **not** in this tree (`git ls-tree origin/main autobuild/archive/TS6C` printed nothing on 24 December). Look again; when it has landed and is merged here: its walks over `database_tenants` stay, its fallback on `sweep_tenants` goes through `sweepLocalTenants`, its list of lanes through `localDispatchIds`.
5. **The CI fixtures** (Q31.47). tools/checks/fixtures/ci-workflow/ holds **seven** `deploy-*` folders (the join file names five; TS7B added `deploy-na-without-region-check` and `deploy-eu-without-region-check` later). Each holds a whole ci.yml with the old job `migrate` and the old database image. Give each the text of the reviewed copy tools/checks/ci-workflow/ci.yml everywhere but in job `deploy`, whose text stays the fixture's own, so that it fails for its own reason only. No `expect.txt` changes.
   *The join file is out of date here:* there is no `migrateCommands` any more. tools/checks/ci-workflow.mjs compares the workflows with their reviewed copies byte for byte and has rules of its own for job `deploy` only. The `migrate-*` and `generated-*` fixtures hold parts of a workflow, fail as they should, and are not touched.
6. **The isolation suite on the joined code** (Q31.49), repairs included: `pnpm kpi:k1 --gate` with 0 leaks, `pnpm kpi:k2 --gate` with 100 %.

## Read

- autobuild/specs/TS7B-JOIN.md sections 1, 4 and 7; docs/contracts/tenancy.md section 4.1; docs/ARCHITECTURE.md, the parts on regions and on `migrationTargets`
- tools/db/regions-target.mjs, tools/db/test/regions-target.slow.test.ts, tools/db/test/regions-lock.ts, packages/db/test/regions/two-regions.ts; packages/db/src/migrate.ts (`migrate`, `migrateExitCode`), packages/db/src/migrate-targets.ts
- packages/db/src/role-safety.ts, role-check.ts, registry-write.ts, create.ts, region-sweep.ts, region-scope.ts; packages/db/src/tenant-db.ts (`assertServedRegion` and its callers)
- tools/checks/ci-workflow.mjs, tools/checks/test/ci-workflow/ci-workflow.test.ts

## Owns

- tools/db/regions-target.mjs and its test; packages/db/src/role-safety.ts, role-check.ts; the comment in packages/server-admin/src/fleet/databases.ts; the ci.yml of the seven fixtures; docs/DECISIONS.md (new lines at the end); for item 3, the file that breaks the rule and its test

## Do not change

- packages/db/test/regions/role-safety.test.ts, packages/db/test/role-safety/**, packages/db/test/hosts/registry-write.slow.test.ts: they pass as they are
- packages/*/test/contract/**, docs/contracts/**, .github/**, tools/checks/ci-workflow.mjs and tools/checks/ci-workflow/**, every `expect.txt`, tools/regions/** (TS6BS13b); no assertion of any test is dropped or loosened

## Rules of track TS7B that this code must follow

- Code under apps/client, apps/worker, packages/server and packages/jobs never names `sweep_tenants`, `billing_notices_claim`, `tenantDatabaseIds`, `configuredDatabaseIds` or `dispatchDatabaseIds` (`node tools/checks/region-sweeps.mjs` finds an alias and a string too).
- A deployed process reaches a tenant database as `client` through `getTenantDb` or `openTenantPool` only. `tenantPool` for `client` throws `UnknownDatabaseError` until the region is known: `await openTenantPool(…)` or `await listDatabases(…)` first.
- `withCrossRegion` is named in packages/server/src/provision.ts only (packages/server/test/regions/cross-region-callers.test.ts reads the sources).
- A test on `erp_reg_*` takes the lock of tools/db/test/regions-lock.ts (`holdRegionsTarget`). In an ordinary test, whose deployment is `eu`, a database of region `na` or `ca` is refused to `client`: read it as `admin`, or stub `twoRegions().stub('na')`.
- The guard on client reads from a reporting copy (tracks TS9A and TS7B, packages/db/src/tenant-db.ts) stays.
- Unset `NEON_API_KEY` in every command. A new test that creates or migrates a database is a `*.slow.test.ts` file. No message, log line or error carries a URL, a password or a key.

## Tests

- tools/db/test/regions-target.slow.test.ts, one new case at least, beside "pnpm db:migrate --target regions takes the platform and main", with the file's helper `command()`: `packages/db/src/migrate.ts --target regions --all` with `DATABASE_SECRET_KEYS=<LOCAL_DATABASE_SECRET_KEYS>` in the caller's environment exits 0; then `tools/db/versions.mjs --target regions --gate` with the same key exits 0 and shows both `main` and `na1` as `ok`; without the key the first one names `na1` on stderr and exits 1, which shows that it does visit it. `command()` starts from the environment of the test run: remove the variable for that call.
- The six cases of that file pass unchanged. Two of them read the log. "the first run migrates the three" looks for ` to erp_reg_platform`, ` to erp_reg_eu` and ` to erp_reg_na`: a run with `databaseId` calls the database by its id (`… to na1`), so `prepareTarget` logs a line of its own that says which local database the credentials of `na1` lead to and holds ` to erp_reg_na`; that the database is migrated is proven by `expectMigrated()`. "two first runs at once" takes the first line of each run that starts `migrate: ok`; each run now prints two.
- The seven fixtures: "fails on the fixture %s with exactly its one expected rule" passes unchanged.

## Done when

- `node autobuild/steps/ts6b-checks.mjs join TS6BS13a` prints ok (the detour, the fixtures, the part `## Connections`)
- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi --all` exits 0; `node autobuild/steps/ts6b-checks.mjs frozen` prints ok
- the tests of the target, the regions, the registry, the hosts, the migrations, the sign-up and the standby's region files pass: `node autobuild/steps/ts6b-checks.mjs tests <files>` with the two lists of this step's checks in autobuild/plan.json (`gate` and `tests`), one after the other, slow files included and none with a changed assertion
- `node tools/checks/ci-workflow.mjs`, `node tools/checks/region-sweeps.mjs` and `pnpm check:selftest` exit 0
- `pnpm kpi:k1 --gate` (0 leaks) and `pnpm kpi:k2 --gate` (100 %) exit 0, each run alone to its end with nothing beside it. The report gives cases, leaks and seconds, and the seconds of the suite's limit in tools/accept/suites.json. A run that needed longer than that limit is reported as "missed on time, complete run passed" (orders 327 and 402: these machines are slower than the limit; nobody raises it). A failed case is a failure, whatever the time
- `pnpm verify` exits 0: one full run to its end (about 30 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s`. A reviewer who changed anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- docs/DECISIONS.md has lines `- TS6BS13a: …` for the target's new order, for the lists that stay apart and for each repair of item 3; the report says for each item what the merge had already brought

## Out of scope

The known regions, `NEON_REGIONS`, `OPENING_WAITS_FOR`, TS7B-F3, F5 and F6 (TS6BS13b); documents (TS6BS16). TS7B's own design: a defect there is reported under `For the trunk:`, but one that lets a client path reach another region is repaired here.

## For the reviewer

You did not see the work (docs/REQUIREMENTS.md section 12). Make your own list of item 3 before you read the builder's, and look for the place it lacks: a connection made by an option object, a pool handed on, a URL passed to a child process. Is there one copy of the role check's SQL? Does `ensureRegionsTarget` fail when only `na1` fails?
