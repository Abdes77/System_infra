Verdict: the merge is correct; two small gaps closed. No case found where something either side refused or hid is now allowed or shown.

Review of merge commit 41d03b036fa2655e6b0dfcade3c40b55c2b22263 (parents e84b0dff7, the track, and b97228fce, main). No product code changed: one sentence of a contract, its record, and tests.

## Findings

1. LOW, repaired. `docs/contracts/configuration.md` §8.3 (line 269): for a preview as portal roles it listed `views`, `roles` and the grants, but not `dataSources`. Its general sentence ("kept by the published roles the user holds", "by these roles as published as well") would give a data source without `roles` there. The code gives none (`packages/config/src/resolve.ts`, `resolve`, the audience `portal`). Added: "`dataSources` is absent (§5.13)". `pnpm contract:record` run; the record line in `docs/DECISIONS.md` has the new hash 808f6d000086 and names the addition.
2. LOW, repaired. The merge report says itself that a portal role id in `user_roles` against a data source limited to that role was tested at `resolveConfig` only. `packages/server/test/isolation/portal-data.test.ts` has a new case at the API, "T20B attack: a portal role in user_roles gives a member no data source and no row of one": `config.resolved` has none, `dataSources.rows` answers what it answers for an unknown id, and a member with a role the source names gets as far as the missing connection.
3. LOW, repaired. Nothing tested `resolvePreview` as portal roles with data sources. `packages/config/test/portal-resolve.test.ts` now does, for a member whose grants give them those of the draft, with the same preview as a member role as control.
4. NOTE, not changed (`autobuild/steps/**` is not mine): `autobuild/steps/T20B-fable.md` line 28 and T20BS01's brief still say §5.12 for the portal audience; it is §5.13. The Fable review should be told.

Both new cases were tried against broken code: without the audience check in `resolve` the first fails, with `rolesOf` giving portal roles to members the second fails.

## What was checked

- `packages/config/src/resolve.ts`: main's order (types, hidden fields, pages, home page, navigation) with the track's `showsTo` at pages, items and views; `pagesAsStored` uses the same audience; grants are empty for the portal; a preview as portal roles stays within the member's published policy, and `hiddenInPreview` cleans its pages by that intersection.
- `packages/config/src/server/loader.ts`: the audience is in `resolvedKey` and in the key of `heldRolesOf`; previews use no cache; `copyStoredPages` runs for every kept result.
- `packages/server/src/files/held.ts`, `packages/server/src/store-errors.ts`, `packages/server/src/procedures/files.ts`: compared with main's file. The bodies of info and download, the 60 seconds and the refusals are the same; start and complete are main's `files/complete.ts`; main did not change `procedures/records.ts`. Main's new claim of system files does not reach a portal write, which has a user id.
- Raw role ids, every use of the named functions in packages/server and packages/server-admin: each goes through `rolesOf` or `heldRolesOf` with the members' audience, `uncovered`, or `config.heldRoleIds`, which holds no portal role. Main's new callers are data sources, the AI access digest, scheduled imports (`recipientAccess`), printing and provisioning (which only adds the admin role). `access-explain.ts` reads all roles for the names of actions only, not for rights.
- Hosting: refusals inside a portal handler and before it (`withPortalAccess`, session, gate) both answer `TENANT_MOVING`; the new case in `packages/server/test/portal/writes.test.ts` covers four states and proves that nothing is written.
- Network list: no portal path asks `networkRefuses`; `network: 6` and `harden.test.ts` are as on main and pass.
- Main's new jobs, routes, tables and procedures: isolation entries are main's, none changed by the merge. `audit.list` shows of a portal user's row the ids that `portalUsers.list` shows the same reader.
- Contracts, word by word against both parents: no clause of either side is lost in configuration.md, permissions.md and tenancy.md; records.md is main's. `docs/DECISIONS.md`: every line of main in its order. Two track lines are absent (merge lines of 2026-12-22 for configuration.md b23a47304784 and records.md 143cee0cf6f8), because main itself replaced them by full change records.
- `packages/server/test/isolation/world.ts`: the difference to each parent is exactly the other side's change. No test file was deleted, no test file has fewer cases than on either side, no skip or raised limit was added by the merge.
- Files changed by one side only are that side's, but for the edits the merge report names.
- Golden file: `resolve-golden.test.ts` with the new file passes against main's own code from an archive of b97228fce, which knows no audience (23 of 23). Against the old file only `pages` (300) and `dataSources` (113) of 507 cases differ.

## Frozen files

Changed by the merge and reviewed here:

- `docs/contracts/configuration.md` (changed again by this review)
- `docs/contracts/permissions.md`
- `docs/contracts/tenancy.md`
- `docs/contracts/records.md` (main's version, unchanged against main)

No file under `packages/*/test/contract/` differs from main.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
- `node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`. `--reviewed`, run before this report existed, named this report and lines 3815 to 3819 (older merges this shallow clone does not hold); not run again after writing it.
- `pnpm test` of packages/config, packages/server/test/portal, packages/server/test/files, five files of the isolation suite (portal-data, portal, data-sources, resolved-cache, cross-cutting) and procedures/audit.test.ts: 92 files, 2133 passed, 0 failed.
- Not run: the full `pnpm verify`, `kpi:k1`, `kpi:k2`. Two test files changed, so the hash of run 17 no longer holds and the engine's full run is needed. The K1 suite has one case more, and it was already over its 240 s (T20B-F12).
