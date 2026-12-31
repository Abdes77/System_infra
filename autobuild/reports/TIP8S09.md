STATUS: DONE

`installLayers` of `@erp/server` puts modules and packs into a company in one version, or makes a pack active again, and gives the roles. The same command can be sent again after a stop at any step.

## Done when

**All named tests pass, in both storages where a version is written.**
`pnpm exec vitest run packages/config/ packages/server/test/industry packages/server/test/isolation/industry-changes.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/export/export-secrets.test.ts packages/server-admin/test/upgrades`
gave `Test Files 104 passed (104)`, `Tests 2522 passed (2522)`. This is the gate's list plus the isolation file. Passed cases by title (a case that runs in both storages counts twice; `places:` runs in one, since it reads tables and writes no version):

| label | wanted | passed |
|---|---|---|
| `install:` | 11 | 22 |
| `roles:` | 15 | 33 |
| `admins rule:` | 7 | 10 |
| `guard:` | 8 | 18 |
| `again:` | 7 | 20 |
| `held:` | 6 | 16 |
| `places:` | 9 | 9 |
| `two at once:` | 2 | 4 |

In that run no case under `packages/server/test/industry` took longer than 0.7 s. `packages/server-admin/test/upgrades/upgrade-check.test.ts` passes with no line changed.

**The table has its isolation case; `pnpm kpi:k1 --gate` passes.**
`packages/server/test/isolation/industry-changes.test.ts` has 4 cases, and `tables.test.ts` covers the table through its row factory. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4924 cases, 0 failed; tenant tables covered 165 of 165; tenant procedures covered 360 of 360; tenant jobs covered 83 of 83)`.

**`4801` runs on all targets; the `migrations` and `tenant-tables` checks pass.**
`pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`: `migrate: ok, 454 file(s) applied` at the end of the last one. The test setup also applied `4801` to `erp_multi_a`, `erp_multi_b` and `erp_moved_tenant`. `node tools/checks/migrations.mjs`: exit 0. `tenant-tables.test.ts` passes in the run above.

**The report has a paragraph `For other tracks:`.** Below.

**`pnpm typecheck`, `pnpm lint`, `pnpm check`**, side by side: each exit 0.

**`pnpm verify` exits 0**, one whole run, started as the brief says, with no red file. Last lines of `.tmp/tip8s09-verify.log`: `verify: ok in 4418.1 s`, `TIP8S09 verify exit 0`.

Verify: exit 0
Verify time: 4418.1 s

## For other tracks:

Modules may start now. In a test, a module's track

1. publishes its layer with `publishLayer(raw)` of `packages/config/test/layers/publish.ts`, where `raw` is a `RawLayer` with `templateId`, `version`, `kind`, `key`, `doc` and the `manifest` of its `module.json`. A list of layers starts with a base (`emptyBase()` there);
2. makes a company with `seedTenant` and `commitVersion({ source: 'provision', expectedVersion: null, pins, storage, doc })`. `workspace()` in `packages/server/test/industry/support.ts` does this with people and roles, in both storages;
3. installs it: `installLayers({ tenantId, by: { user }, add: [pinOf(raw)], roles: [], expectedVersion: 1, commandId: newId() })` from `@erp/server`. The person needs `customize`, and `manageMembers` too when `roles` is not empty;
4. gives roles: those with `for: "admins"` go by themselves to everybody who manages members. Every other role goes in `roles: [{ userId, roleIds }]` and is given only when the acting person covers it. Read `refused` in the answer: a role that was not given is no error.

A test file that calls `installLayers` starts with `vi.hoisted(() => vi.resetModules())` and calls `vi.resetModules()` in its `afterAll`, or it runs in a process of its own (TIP8-F09-3).

What does not hold yet:
- until TIP8S09c, a member's install is refused (`exceeds_own_rights`) when it changes a role somebody holds; staff and signup go on, and the answer lists the role in `widened`. A role that comes back while it is still assigned refuses everybody (`role_still_assigned`), so installing again after a rollback is refused until the old assignments are taken off;
- until TIP8S07 a rollback is not guarded;
- until TIP8S09b a crash is only ended by sending the same command again;
- neither `archived_at` nor `offered_to` of a layer is judged here (TIP8-F02-3): whoever lets a company choose (TIP4) has to ask both.

## Deviations:

- The brief names `tenant.portal_identities`; the table is `tenant.portal_users`.
- `tenant.portal_links.role_id` is not in the brief's list of places. It is counted under `portal` while the link opens; the test that reads the catalog would have named it.
- Design 3.3 has no columns `asked`, `answer` and `reason`, and D5 judges held roles more finely; the brief holds in both.
- `asked` is replaced in the export of a company as well as `by_staff`, since it repeats the staff member's id.
- `packages/server` has no staff context, so `by: { staff }` is accepted only in a process with the database role `admin`. The staff rights are the door of TIP8S09b. The tests set that role in the test process; no staff API was involved.
- `USABLE` in `packages/server/src/api-keys/store.ts` is now exported, so that "a key that still works" is said once.
- `pnpm-lock.yaml` was edited by hand for the two workspace dependency lines, because `pnpm install --offline` lacked the metadata of another package. `pnpm install --frozen-lockfile --offline` accepts it.
- `packages/db/test/tenant-tables.test.ts`: the counts and the list of tables include the new table. Nothing was loosened.

The other choices are the `TIP8S09` lines in `docs/DECISIONS.md`.

## Skipped:

None. No step needed an account, a key or a network.

Rule 14: nothing generic, no search.

## For the chain session:

- TIP8-F09-1: `docs/contracts/configuration.md` 7.16 does not mention the new fourth parameter of `commitVersion` (`{ alongside }`). The file is protected in this step.
- TIP8-F09-2: a small window stays open. Members' roles, portal users and portal links are written under the lock of role assignments. I found no such lock in the code for API keys, webhooks, sign-on connections and the map of directory groups. One of these that is saved between the last look of an install and its commit is judged by the old version and not seen by the install. TIP8S09c should close it or accept it in writing.
- TIP8-F09-3: the pattern of `vitest.config.ts` for "changes module state" matches the name `installLayers`. A line `installLayers: 'no state'` in `MODULE_STATE_SEAMS` would spare the other tracks the two lines above.
- TIP8-F09-4: when the acting person loses `customize` or the membership after a crash between version and roles, the same command is refused at the door and the row stays `written`. The job of TIP8S09b has to go on without that door: `carryOn` in `install.ts` is the part to use, and it is not exported yet.
- TIP8-F09-5: the test of `by_consent` publishes a small layer with the key `market` into the test database, and a published version cannot be deleted. A later test that publishes the real module `market` under a fixed id has to look the key up first, or start from a new test database.
- This step changes who gets which rights. `CLAUDE.md` asks for an independent review before it ships; none has been done here.
