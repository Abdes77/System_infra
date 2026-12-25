# TIP8S09: Installing with roles

## Outcome

`installLayers` adds modules and packs to a company, chooses a pack again, and gives the roles by the rules of design D5; it can be run again at any point, and the job `industry.finish` ends what a crash left. **Every module of parts 49 to 57 waits for this step**: when it is done, a module with record types can be put into a workspace, in both storages, with roles.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.807
- `docs/design/part-48.md` lines 67 to 78 (D5, D6), 268 to 271 (3.3), 329 (`installLayers`), 395 to 431 (4.5, 5)
- `packages/config/src/{pins,diff,delegation-check}.ts`; `packages/config/src/server/store.ts` (`commitVersion`); `docs/contracts/permissions.md` 2.14, 7.3; `docs/contracts/configuration.md` 7.14
- `packages/server/src/delegation.ts` whole; `packages/permissions/src/server/index.ts` 60 to 230 (`setUserRoles`: one user, one change); `packages/server/src/procedures/members.ts` 60 to 215; `packages/server/src/tenant-admins.ts`; `packages/server/src/scim/mapping.ts` 330 to 480 (people the directory decides)
- `packages/db/migrations/tenant/3790_module_settings.sql`; `packages/db/src/tenant-tables.ts`; `packages/db/test/tenant-rows.ts`; `packages/db/src/schema/tenant.ts` (how each new table is entered)
- `packages/server/src/jobs/index.ts`, `jobs/totals-plan.ts`; `packages/server/test/isolation-jobs/README.md` and one file there; `packages/server-admin/src/procedures/overrides.ts` 45 to 330; `packages/server-admin/src/config/upgrade-check.ts`

## Owns

New `packages/db/migrations/tenant/4801_industry_changes.sql` with its lines (manifest of tables, row factory, drizzle); new `packages/server/src/industry/{install,roles,changes,finish}.ts`, exported by `packages/server/src/industry/index.ts` and one line in `packages/server/src/index.ts`; the job's line in `jobs/index.ts`; new `packages/server-admin/src/config/layers.ts` with its line; tests `packages/server/test/industry/{install,roles,kill}.test.ts`, `packages/server-admin/test/layers/install.test.ts`; the isolation cases of table and job; dependency lines on `@erp/industry-packs` for `server` and `server-admin`. The rows that K1 and K2 write into `docs/KPI_LOG.md` and `autobuild/kpi.json`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Table `tenant.industry_changes`: `primary key (tenant_id, id)`, the columns of design 3.3, `unique (tenant_id, command_id)` with `command_id` a text of 1 to 100 characters (a person's is a UUID, the repair of TIP8S11 is `repair:<version>`), checks on `kind` and `state`, `select tenant_fn.protect(...)`. `kind` also takes `repair`, which TIP8S11 writes. `by_user`, `by_staff` null for the system.
- `installLayers({ tenantId, by, add, activate?, roles, expectedVersion, commandId })`: `by` is `{ user } | { staff } | { system: 'signup' | 'repair' }`; `add: Pin[]`; `roles: { userId, roleIds }[]`. Answers `{ version, changeId, given: { userId, roleIds }[], refused: { userId, roleId, code }[] }`. An API key is no acting person and is refused.
- **It guards itself**: a user must be a member with the grant `customize` in the published configuration, else `ForbiddenError`; staff come only through `layers.ts` of `@erp/server-admin`, which demands `tenants.write` and `config.edit` in the staff context it is given. Nothing is written before that, the row of the change included.
- Steps, each repeatable. (1) Row `planned` under `commandId` with everything asked; the same id with the same content continues or answers the stored result, with other content is `CONFLICT`. (2) `planLayers`; issues or `requires` end it; then **one** `commitVersion`, and the row becomes `written` in the same transaction (the store's change needs a way to write beside it: look for what `commitVersion` offers, else add `alongside` as `setUserRoles` has it). (3) Roles, member by member. (4) `done`. `expectedVersion` that is old: `stale_base`, unless this command itself wrote the newer version.
- Roles, only here: `for: 'admins'` by the system to every member whose published roles hold `manageMembers`, after the new version is live. `for: 'choose'` and every role in `roles` **in the name of the acting person**, judged by `delegation.uncovered` after the admins' roles are given, under `withDelegation`; one uncovered role and that person's whole set is refused by name, the others go on. Staff without a user are judged as `setUserRoles`' staff paths are today. A portal role is never given (`portal_role`).
- A new version that widens a role people hold (`widened`, `roleDelegationIssues`): for an acting user, refused `exceeds_own_rights` before anything is written, types that are new excepted; for staff, listed in the answer.
- Admins' roles pass two walls by default, both written into the decisions: the limit of roles per user does not stop them, and a person whose roles the directory decides gets them too and keeps them at the next directory run (TIP8S10 does the second half).
- `industry.finish`: started by the change itself with a delay of 60 s, looks for rows `planned` or `written` older than that, runs the steps again as the same command, gives up on a refusal with the row `undone` and the reason; no hourly job per company. After a crash between version and roles the admins have their roles within five minutes.
- Staff file: `staffInstallLayers(ctx, { …, overrides: { feature, reason }[] })` calls `installLayers` and then the existing override procedure's function, once per command; it refuses a key beginning with `market.` and a module of `MODULES_BY_CONSENT` (`by_consent`); `installLayers` refuses that module too, for every `by`.
- Two at once: the second waits for the lock of the state row and gets `stale_base`; neither leaves half a state.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `install:` 10 (a module; two that need each other's order; with a pack; a pack only; choosing the former pack; a module that lacks what it requires; unknown version; both storages; the same command twice; the same command with other content)
- `roles:` 12 (admins get theirs; a member does not; the acting person's own set; an uncovered role refuses that person's set by name; the next person still gets theirs; a role over a base type the actor does not see; an office manager who hides customers; staff; a portal role; a role of no layer; a person who left; the roles limit)
- `guard:` 6 (no member; a member without `customize`; another company's session; an API key; staff without each of the two rights; `market`)
- `widened:` 3
- `kill:` 6 (the process stops after each step, and in the middle of the members: run again, and run by the job: the state is the same as without a stop)
- `two at once:` 2
- `override:` 3 (given once; `market.x` refused; refused after the version: the answer says so)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S09').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s09-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S09 verify exit $?"' > .tmp/tip8s09-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s09-verify.log | grep -q "^TIP8S09 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S09.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F09-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S09:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- all named tests pass in both storages where a version is written
- the table has its isolation case and the job its input; `pnpm kpi:k1 --gate` passes
- `4801` runs on all targets, `migrations` and `tenant-tables` checks pass
- the report has a paragraph `For other tracks:`: how a module's track publishes its layer in a test, installs it, and gives roles
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- People who become admins later and the sections of packs (TIP8S10); the later look (TIP8S11); a page or a procedure to install (TIP4); signup (TIP5).
