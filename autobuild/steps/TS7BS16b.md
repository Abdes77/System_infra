# TS7BS16b · STOP until TS6B is merged; join the finished steps to TS6B's code

**Needs TS6A, TS7A and TS6B merged into this branch.** First run
`ls packages/db/src/registry-write.ts packages/db/src/migrate-targets.ts packages/db/src/create.ts packages/db/src/hosts/regions.ts tools/db/create.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. TS6B's names were read on its branch and in its plan on 23 December 2026, compared again in autobuild/reports/TS7B-name-check-2.md; where the merged code differs, the code wins and the difference goes under "Deviations".
The orchestrator pauses the run before this step, has TS6B's head merged and a read-only agent compare the names (autobuild/steps/ORCHESTRATOR_NOTES.md, stop 1b). Reports: autobuild/reports/TS7B-merge-TS6B.md, TS7B-name-check-2.md.

## Outcome

What TS7BS08 to TS7BS16 built without TS6B works with its code: one way to migrate, to check a role and to reach a list of databases, the region guard whole over TS6B's new connections, and the briefs TS7BS11b, TS7BS17 to TS7BS19 name things as they are. No new behaviour.

## Read

- the two reports above; the lines after "Deviations:" and "Plan changes needed:" of autobuild/reports/TS7BS{08,09,10,11,12,13,14,15,16}.md
- packages/db/src/{registry-write,migrate-targets,role-safety,tenant-db,region-scope,region-sweep}.ts; tools/db/regions-target.mjs, packages/db/test/regions/two-regions.ts; packages/server-admin/src/fleet/databases.ts

## Owns

- repairs in the files this track made or changed, and their tests; tools/checks/fixtures/ci-workflow/deploy-na-*; docs/DECISIONS.md
- only if a migration of this track cannot live beside TS6B's: a new additive platform file 3113 to 3119
- for item 7: packages/db/src/region-sweep.ts, packages/db/src/registry.ts, and the two test files it names

## Do not change

- what TS6B brought, but where a line below names it (a fault there goes into the report for the trunk); every existing migration; packages/*/test/contract/**, docs/contracts/**; autobuild/** but your report

## What to do

1. **The local target `regions`.** `ensureRegionsTarget` migrated `na1` by naming its URL for the migrator. With `migrate({ databaseId })` and `registryEnv` it goes through the sealed credential like production; take that way and drop the detour. `pnpm db:migrate --target regions --all` with the local key exits 0 for `main` and `na1`, and `pnpm db:versions --target regions --gate` after it. `addDatabase`, `setDatabase` and `setCredential` are re-exported by tools/db/databases.mjs: fixtures may go on importing them there.
2. **One role check.** `assertSafeDbRole('client')` of a regional deployment (TS7BS13) and TS6B's `assertSafeDbRoleAt` share `check` in role-safety.ts; no second loop over URLs.
3. **The guard over TS6B's connections.** List every place in what TS6B added under packages/*/src and apps/** that opens a tenant database (`git grep -n "postgres(\|openTenantPool\|tenantPool\|databaseUrl(\|openCredential("`), with role and why it may reach another region. Owner commands (migrator) and staff code (admin) may; a client-role path in a deployed process may not, but for `withCrossRegion`. `assertSafeDbRoleAt('client', …)` in an owner command logs in to look at the role and reads no tenant.
4. **Lists.** `localDatabaseIds` and `localDispatchIds` (this track, client code) stay apart from TS6B's `servedDatabaseIds` in packages/server-admin (states) and `migratorDatabaseIds`. If track TS6C came with the merge: its `database_tenants` walks stay (they are per database), its fallback on `sweep_tenants` goes through `sweepLocalTenants`, its list of lanes through `localDispatchIds`.
5. **Track T12D's founder repair**, when `provisionState` is in packages/server/src/provision.ts now and the report of TS7BS12 says `T12D: not in the tree`: do what TS7BS12's brief says under "It prints a line" of the item on T12D, tests included. Not there yet: write `T12D: not in the tree` in the report; the closing merge then owes it (ORCHESTRATOR_NOTES.md, "Closing").
6. **CI.** The job `migrate` is TS6B's, the job `deploy` this track's. The fixtures `deploy-na-*` hold a whole ci.yml: give them the merged job `migrate`, so that each still fails for its own reason only and its `expect.txt` stays.
7. **One bad credential** (autobuild/reports/TS7BS13.review.md, "Left as it is"): today one sealed credential of a region that does not open makes `localDatabaseIds` fall back to the ids of the environment, which in North America is none: no feed expiry and no role check for the healthy databases of that region. Leave out that database alone, with one log line that names its id and never the credential, and go on with the others; the whole-list fallback stays for a list that cannot be read. An unsafe role on a healthy database is refused all the same. Do it in packages/db/src/region-sweep.ts (or beside `tenantDatabaseIds` in registry.ts, whose answer for its other callers stays as it is). Test in packages/db/test/regions/role-safety.test.ts and packages/server/test/regions/database-loops.test.ts: `ca1`'s credential broken, `na1`'s feed is expired and an unsafe role on `na1` is refused.
8. **Judge the list** of autobuild/reports/TS7B-name-check-2.md. Report: `Names compared:` (each difference: right, or what is true) and `Plan changes needed:` (per file: old text, new text; or `none`). Do not edit a brief.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS16b: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Unset `NEON_API_KEY` in every command. No assertion of an existing test is dropped or loosened.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm db:setup && pnpm db:migrate && pnpm db:migrate --target multi --all` exits 0; item 1's two commands exit 0 and are a case of tools/db/test/regions-target.slow.test.ts (`ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`)
- `pnpm test packages/db/test/regions packages/db/test/registry packages/db/test/hosting`, `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts packages/db/test/migrate tools/db/create.slow.test.ts` (TS6B's own proofs under the guard) and `pnpm test packages/server/test/regions packages/jobs/test/region-loops.test.ts packages/jobs/test/region-databases.test.ts packages/server/test/signup packages/server-admin/test/tenants` pass
- `pnpm test packages/server/test/isolation/regions.test.ts` passes with every case it had; `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` passes
- `node tools/checks/ci-workflow.mjs`, `node tools/checks/region-sweeps.mjs` and `pnpm check:selftest` exit 0; `pnpm test tools/checks/test/ci-workflow tools/standby/test/regions.test.ts tools/standby/test/migrate.test.ts` passes
- `node tools/checks/frozen.mjs` exits 0; the report has the list of item 3, `Names compared:` and `Plan changes needed:`

## Out of scope

Neon's region and `addDatabase` (TS7BS11b). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Take five names the name check does not mention and look them up yourself. Go through the list of item 3: is one place missing? Does a client-role path of the merged code reach another region's database outside provisioning?
