# TIP8S09: Installing with roles

## Outcome

`installLayers` adds modules and packs to a company, chooses a pack again, and gives the roles by the rules of design D5; it can be run again at any point. The job that does so by itself, and the door for staff, are TIP8S09b. **Every module of parts 49 to 57 waits for this step**: when it is done, a module with record types can be put into a workspace, in both storages, with roles.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.807
- `docs/design/part-48.md` lines 67 to 78 (D5, D6), 268 to 271 (3.3), 329 (`installLayers`), 395 to 431 (4.5, 5)
- `packages/config/src/{pins,diff,delegation-check}.ts`; `packages/config/src/server/store.ts` (`commitVersion`); `docs/contracts/permissions.md` 2.14, 7.3; `docs/contracts/configuration.md` 7.14
- `packages/server/src/delegation.ts` whole; `packages/permissions/src/server/index.ts` 60 to 215 (`setUserRoles`: one user, one change); `packages/server/src/procedures/members.ts` 72 to 227 (`assignRoles`, the pattern); `packages/server/src/tenant-admins.ts`; `packages/server/src/scim/mapping.ts` 330 to 480 (people the directory decides)
- `packages/db/migrations/tenant/3790_module_settings.sql`; `packages/db/src/tenant-tables.ts`; `packages/db/test/tenant-rows.ts`; `packages/db/src/schema/tenant.ts` (how each new table is entered)
- `packages/server/src/procedures/signin-sso.ts` and `packages/server/src/sso/membership.ts` 61 to 90 (default roles of a connection), `packages/server/src/scim/mapping.ts` (the map of groups): where role ids stand that nobody holds yet; `packages/api-contract/src/contract/members.ts` 1 to 20 (`manageMembers`)
- `packages/server-admin/src/config/upgrade-check.ts`

## Owns

New `packages/db/migrations/tenant/4801_industry_changes.sql` with its lines (`packages/db/src/tenant-tables.ts`, row factory in `packages/db/test/tenant-rows.ts`, drizzle, `packages/server-admin/src/lifecycle/export-columns.ts`); new `packages/server/src/industry/{install,roles,changes}.ts`, exported by `packages/server/src/industry/index.ts` and one line in `packages/server/src/index.ts`; `workflowUpgradeIssues` moved from `packages/server-admin/src/config/upgrade-check.ts` into `packages/server`, where that file exports it again; `installRoleIssues` in `packages/config/src/delegation-check.ts`; `alongside` in both stores; tests `packages/server/test/industry/{install,roles,again}.test.ts`, `packages/config/test/layers/install-roles.test.ts`; the isolation case of the table; dependency lines on `@erp/industry-packs` for `server` and `server-admin`. `pnpm kpi:k1` writes `autobuild/kpi.json`; the row in `docs/KPI_LOG.md` is written by hand, once, in TIP8S17.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Table `tenant.industry_changes`: `primary key (tenant_id, id)`, the columns of design 3.3, `unique (tenant_id, command_id)` with `command_id` a text of 1 to 100 characters (a person's is a UUID, the repair of TIP8S11 is `repair:<version>`), checks on `kind` and `state`, `select tenant_fn.protect(...)`. `kind` also takes `repair`, which TIP8S11 writes. `by_user`, `by_staff` null for the system.
- `installLayers({ tenantId, by, add, upgrade?, activate?, roles, expectedVersion, commandId })`: `by` is `{ user } | { staff } | { system: 'signup' | 'repair' }`; `add: Pin[]`; `upgrade: Pin[]` only for `{ system: 'repair' }`, any other caller is refused (`invalid_shape`), since people upgrade through `upgrades.*`; an `add` together with `activate` leaves the named pack active, and a repair always names the one that is active now; `roles: { userId, roleIds }[]`. Answers `{ version, changeId, given: { userId, roleIds }[], refused: { userId, roleId, code }[], revoked: { userId, roleIds }[], widened: string[] }`; all of it stands in the row, so that a command taken up again answers the same. An API key is no acting person and is refused.
- **It guards itself**: a user must be a member with the grant `customize` in the published configuration, else `ForbiddenError`; **with anything in `roles`, or a role `for: "choose"` to give, also with `manageMembers`**, which `customize` does not imply (`packages/server/src/delegation.ts` 23). Both grants and the membership are asked before the write, again under the lock of the roles (`stillPublished`, `change.roleIdsOf`), and again whenever the command is taken up later. Staff come only through `layers.ts` of `@erp/server-admin` (TIP8S09b), which demands `tenants.write` and `config.edit` in the staff context it is given. Nothing is written before that, the row of the change included.
- Steps, each repeatable. (1) Row `planned` under `commandId` with everything asked; the same id with the same content continues or answers the stored result, with other content is `CONFLICT`. (2) `planLayers`; issues or `requires` end it; then **one** `commitVersion`, and the row becomes `written` in the same transaction (the store's change needs a way to write beside it: look for what `commitVersion` offers, else add `alongside` as `setUserRoles` has it). (3) Roles, member by member: **first, under the lock, are the layers of this command still pinned?** A rollback may have taken them since; then the row becomes `undone` and nobody gets a role. (4) `done`. `expectedVersion` that is old: `stale_base`, unless this command itself wrote the newer version.
- Roles, only here: `for: 'admins'` by the system to every member whose published roles hold `manageMembers`, after the new version is live, **and only when the role as published and effective still meets the manifest's rule** (`adminsRoleFaults` of TIP8S03): a company may have changed it in its own document. One that does not is left out and named in `refused` with `admins_rule`. The one function for this is `systemAdminRoles(published)` in `roles.ts`, `{ give: string[], refused: { roleId, code }[] }`; TIP8S10 uses it on every road, and no other code decides it. `for: 'choose'` and every role in `roles` **in the name of the acting person**, judged by `delegation.uncovered` after the admins' roles are given, under `withDelegation`; one uncovered role and that person's whole set is refused by name, the others go on. Staff without a user are judged as `setUserRoles`' staff paths are today. A portal role is never given (`portal_role`).
- **A new version that widens a role people hold.** `installRoleIssues(before, after, { heldRoleIds, assignedRoleIds })` beside `roleDelegationIssues` calls that function and judges nothing itself; it only makes its input. Of `after`: a role that was not live before is taken out (nobody has it yet; giving it is judged when it is given); a role that is not in `assignedRoleIds` stands as it was in `before`; the rules of the remaining roles for a type the stack before did not have are taken out, **typed tables too** (`newTypeIds` knows only types stored as `json`). `assignedRoleIds` are the roles a member holds, and those named in the map of the directory or as default roles of a sign-on connection, since these are given later without a judgement. Issues refuse the install for an acting user, before anything is written, with `exceeds_own_rights`; for staff they are in the answer.
- **Old assignments never come back to life.** A rollback leaves the rows of `tenant.user_roles`; a role that is not live gives nothing. After the plan is judged and before the version is written, look for rows of roles that this change brings and that are not live now, also for the acting person's own. For a user, staff and signup they are taken off first, through `setUserRoles` with its audit row (taking away a role that is not live needs no rights), and stand in the answer as `revoked`; giving one again means naming it in `roles`, where it is judged. Under the lock of the write one `exists` asks again; a row found there starts this part anew. For `repair` they are kept: they were right when the layer left. A role of that kind in the directory's map or a connection's default roles refuses a user's install when the person does not cover it.
- `uncovered` counts for an acting person the roles they hold and the admins' roles given just now, never one that was only revived.
- Admins' roles pass two walls by default, both written into the decisions: the limit of roles per user does not stop them, and a person whose roles the directory decides gets them too and keeps them at the next directory run (TIP8S10 does the second half).
- Two at once: the second waits for the lock of the state row and gets `stale_base`; neither leaves half a state.
- **Hard rule (design D5): the roles of a module never give anybody more than the acting person may give.** Only `covers` with `withDelegation` (`packages/server/src/delegation.ts`) and `roleDelegationIssues` (`packages/config/src/delegation-check.ts`) decide it; no second judgment is written, and a doubt is a refusal. The one exception is the system giving `for: "admins"` roles to holders of `manageMembers`, and only through `systemAdminRoles`.
- `installLayers` runs the checks that an upgrade runs in `planTenantUpgrade` (`packages/server-admin/src/config/upgrade.ts`): `workflowUpgradeIssues` and `reusedFieldIssues` (`packages/server/src/reused-fields.ts`). `packages/server` may not import `server-admin`, hence the move; the test `upgrade-check.test.ts` passes with no line changed. `commitVersion` has no `alongside` today: add it in both stores.
- The table is `keep` in `TENANT_TABLES`: it holds the ids of commands and what was done, which a restore must not take back. In `export-columns.ts` every column is named and `by_staff` has its line in `REPLACED_VALUES`. `docs/HOWTO.md`, "Add a tenant table", has every place.
- Reuse `delegationOf`, `rolesHeldSince`, `tenantAdmins` and `getUserRoleIds`; `setUserRoles` has `alongside`, `decide`, `max` and `memberIds`. `.dependency-cruiser.cjs`: `T('industry-packs')` for `packages/server` (line 213) and `packages/server-admin` (248).
- A module that needs consent (`MODULES_BY_CONSENT`) is refused `by_consent` here for every `by`; the staff file does not go round it.
- Under `For other tracks:` the report says that modules may start now, and that until TIP8S07 a rollback is not guarded and until TIP8S09b a crash is only ended by the same command.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `upgrade:` 3 (a repair adds two layers and raises a third in one version; the active pack stays active; a user or staff with `upgrade` is refused)
- `install:` 10 (a module; two that need each other's order; with a pack; a pack only; choosing the former pack; a module that lacks what it requires; unknown version; both storages; the same command twice; the same command with other content)
- `roles:` 12 (admins get theirs; a member does not; the acting person's own set; an uncovered role refuses that person's set by name; the next person still gets theirs; a role over a base type the actor does not see; an office manager who hides customers; staff; a portal role; a role of no layer; a person who left; the roles limit)
- `admins rule:` 3 (a published admins role that the company gave a rule on customers is given to nobody and named; one with `grants`; a sound one is given)
- `revived:` 5 (rollback, then added again: the old `choose` role is off and named; named again and covered: given; named and not covered: refused; `repair` keeps it; the directory's map names it and the person does not cover it: refused)
- `guard:` 8 (no member; a member without `customize`; `customize` alone with `roles`; `manageMembers` lost between version and roles; another company's session; an API key; by staff without a staff context; `market`)
- `widened:` 7 (a base role people hold gets a rule on a customer type: refused; the same for staff: listed; a base rule under `when` on a new type: passes; on a new type on a typed table: passes; an unheld `choose` role the person does not cover: the install passes and giving it is refused; a role only in the directory's map; a role nobody holds)
- `again:` 7 (the process stops after each step, and in the middle of the members, then the same command again: the state is the same as without a stop; a rollback between version and roles: `undone`, no role)
- `two at once:` 2

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S09').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s09-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S09 verify exit $?"' > .tmp/tip8s09-verify.log 2>&1 < /dev/null &`. It takes 40 to 55 minutes. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s09-verify.log | grep -q "^TIP8S09 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s09-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S09.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F09-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S09:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- all named tests pass in both storages where a version is written
- the table has its isolation case; `pnpm kpi:k1 --gate` passes
- `4801` runs on all targets, `migrations` and `tenant-tables` checks pass
- the report has a paragraph `For other tracks:`: how a module's track publishes its layer in a test, installs it, and gives roles
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The job `industry.finish`, `staffInstallLayers` and overrides (TIP8S09b); people who become admins later and the sections of packs (TIP8S10); the later look (TIP8S11); a page or a procedure to install (TIP4); signup (TIP5).
