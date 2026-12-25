# TS7ES07c · Database addresses and loops without the platform

## Outcome
A regional process, also one just started, opens its tenants' databases, walks its tenants and passes its health check while the platform database is away (Q31.66, Q31.69; KRG5's base).

## Read
- autobuild/SPEC.md "Corrections" C5, C16; docs/design/part-31.md 2.19, 2.27, 2.30
- packages/db/src/{registry,tenant-db,region-sweep,role-safety,queue,region-reads,region-store}.ts; packages/server/src/routes/health.ts; packages/jobs/src/{run,schedules,lane,drain,worker,sleep}.ts
- packages/db/test/registry/*.test.ts, packages/db/test/regions/{role-safety,guard}.test.ts

## Owns
- packages/db/src/{registry,tenant-db,region-sweep,role-safety,region-reads,queue}.ts, contract.ts (one field of a list entry); packages/jobs/src/{sleep,worker,lane}.ts (`sleepAllowed`; `meet`, which builds an entry of its own; `ServedDatabase`, which picks its fields) and any other file that builds such an entry (the field only); packages/jobs/test (added cases; existing ones get the field and nothing else); packages/server/src/routes/health.ts, health/facts.ts, procedures/signup.ts (the source in two calls)
- packages/db/test/regions/home-only.test.ts, packages/server/test/regions/health-home.test.ts (new)

## Do not change
- `guardRegion` and the order guard, then connection; packages/*/test/contract/**; existing cases of the files under Read (but for the new field in an entry they build)

## Interfaces
- In copies mode `databases_list`, `database_region` and `database_endpoint` come from the region store, so `registry.ts` keeps its caches and rules. The credential is still opened with `DATABASE_SECRET_KEYS`; nothing is stored opened. A database missing from the copy is unknown, never asked of the platform. The fourth read, `dispatch_endpoint`, stays on the platform: the copy holds the `client` credential only, never another role's. So the queue of a regional database runs without the platform when its dispatch URL is in the environment (`DISPATCH_TENANT_DATABASE_URL_<ID>`; name it under `For HUMAN_TODO:`). In copies mode `queueDatabases` waits at most 3 s for the first such read that gets no answer, then leaves out that database and the others without a URL, with one log line, and still gives the rest: today one that fails spoils the whole list. The copy has no `touched_at`: an entry that comes from it says so (a field of its own, required and not optional in `ListedDatabase`, `QueueDatabase` and what `sleepAllowed` and `sleepsNow` take, so a caller that drops it does not compile; handed on by `listDatabases` and `queueDatabases`), and `sleepAllowed` is false for it whatever `jobs.sleep` says, so a dedicated database on copies never sleeps; null is not read as "never written to". No touch of its own is built.
- Copies mode here is the rule of TS7ES07a, decided at each call: `all` of the stored switch for the three above, also the tenant's own entry for `databaseIdOf`, which then asks the platform.
- `regionsOffered` asks which databases take new tenants, of every region: its two calls in procedures/signup.ts pass `platformApi(undefined, undefined, { source: 'platform' })`, since a signup is made in the control plane.
- `databaseIdOf`, client role: `region.tenant_database`, cached 60 s (Q31.66's `setTenantDatabaseSource` is not needed: the source is chosen per call like every other). `TenantMovedError` and `TenantNotHostedError` look it up again as today.
- The home database itself is opened by its environment URL, so no circle: without that URL `readsCopies` is false (TS7ES07a) and the registry asks the platform as today.
- `assertSafeDbRole('client')` in copies mode checks the platform apart from the region's own databases, side by side and for at most 3 s (the driver alone waits 30 s, as long as the function lives): a platform that does not answer is logged (`db.role_unchecked`) and refuses nothing; an unsafe role on it still refuses. `GET /api/health` in copies mode pings the home database and says `{ ok: true, region, controlPlane: 'reachable' | 'unreachable' }` with `200`; the switch-over reads `ok` and `region` only. `GET /api/health/ready` in copies mode likewise takes the home database for the platform (role and ping): `ready` while the platform is away, which only the holder of `CRON_SECRET` sees, as a code of its own.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES07c: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/regions packages/server/test/signup packages/server/test/health packages/server/test/request-path packages/db/test packages/jobs/test tools/standby/test/hosting.test.ts packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm test packages/server/test/isolation`, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch E and proven by TS7ESVE: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch E` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- home-only.test.ts: with the platform URL at a closed port and all caches empty, a tenant in `na1` and one in a second North American database are read and written, `sweepLocalTenants`, `localDatabaseIds`, `localDispatchIds` and `queueDatabases` (which worker and drain use) answer, the last also with a platform that accepts and never answers and two more databases whose dispatch credential is in the registry only: within 5 s, with those that have a URL; a regional worker with `jobs.sleep` on in its own store keeps the lane of a dedicated database from the copy open after 11 idle minutes of a moved clock, and closes it when the same list comes from the platform (red when null counts as "never"); a worker that starts with a note `jobs.sleep:worker:<id>` in the region's store opens that lane all the same; after 6 minutes of a moved clock (credential cache over) still so; the home database's URL missing in the environment, its credential in the registry: the first call answers and does not hang
- a changed credential reaches a running process by a `databases` delivery; a database of another region in the copy is refused by the guard; a retired one is not opened; a workspace whose database entry is not yet in the region waits as `region_waiting` and is finished by the client's cron once the entry is there; `signup.regions` answers the same in copies mode as before
- health-home.test.ts: `200` within 5 s with the platform refused, and with a socket that accepts and never answers; `503` with the home database away, unsafe role `503`; `/api/health/ready` the same three ways, `ready` with the platform away and its code for the holder of the secret alone; EU answers unchanged byte for byte
- `pnpm test packages/db/test/registry packages/db/test/regions packages/db/test/hosting packages/db/test/role-safety packages/jobs/test tools/standby/test/hosting.test.ts` exits 0
- `pnpm test:contract packages/db/test/contract` and eu-statements.test.ts (`pnpm test packages/server/test/regions packages/server/test/signup`) exit 0

## Out of scope
Sessions; the cron's own jobs (TS7ES09).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Does the guard still decide from a region nobody but the control plane can write? What happens to a tenant whose copy names a database that the copy of the databases does not hold?
