STATUS: DONE

# TUP5S03 · Switches: the tenant's settings and the stop for all

Built: the module `personal` of the settings registry (`packages/server/src/personal/settings.ts`: `layout`, `fields`, `pages`, `share`, `keep_visible`, `off_for`); migration `packages/db/migrations/platform/4701_personal_switch.sql` with the table and `platform_api.personal_switch()`; the process's reader `personalSwitch` (`packages/server/src/personal/switch.ts`) and the seam `usePersonalSwitch` (`packages/server/src/testing.ts`); the staff procedures `personalSwitch.get` and `personalSwitch.set` (`packages/server-admin/src/procedures/personal-switch.ts`). Nothing asks the settings or the switch yet (TUP5S04).

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/settings.test.ts 'personal settings=6'`
   -> `tup5 cases: 6 cases of packages/server/test/personal/settings.test.ts passed; personal settings=6`
   `... cases packages/server/test/personal/switch.test.ts 'personal switch=7'`
   -> `tup5 cases: 9 cases of packages/server/test/personal/switch.test.ts passed; personal switch=7`
2. `... cases packages/db/test/personal-switch.test.ts 'personal_switch=4'`
   -> `tup5 cases: 5 cases of packages/db/test/personal-switch.test.ts passed; personal_switch=4`
   `... cases packages/server-admin/test/personal-switch.test.ts 'personalSwitch=8'`
   -> `tup5 cases: 11 cases of packages/server-admin/test/personal-switch.test.ts passed; personalSwitch=8`
3. `pnpm test packages/i18n/test packages/db/test/security packages/server/test/settings-module packages/server-admin/test/gate packages/server-admin/test/overrides packages/api-contract-admin`
   -> `Test Files 19 passed (19)`, `Tests 222 passed (222)`
4. `ERP_CONTRACT=1 pnpm exec vitest run packages/db/test/contract packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts`
   -> `Test Files 9 passed (9)`, `Tests 2207 passed (2207)`
5. `node autobuild/steps/tup5-checks.mjs surface`
   -> `tup5 surface: 79 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (each `verify: ok`), and `... verified TUP5S03` (`full pnpm verify exited 0 in 2336 s on source tree 643952407b2b37cd`). The full verify ran once: 2,247 test files and 90,480 tests passed, none failed.

Faults planted in the code, one at a time, and restored:
- `layout` and `fields` swapped in `storePersonalSwitch`: 3 cases of `personalSwitch` red.
- The audit row left out: 3 cases red.
- `personalSwitch.set` with a right the support role holds (`tenants.read`): the case "closed to the support role" red.
- The 5 s cache at 60 s: 2 cases of `personal switch` red. The 60 s fallback without an end: 1 red.
- Not planted, left to the reviewer: the two faults in the migration (true without a row; `select` for `erp_client`). A migration that is applied is not applied again, so they have to be planted in the database `erp_test` and taken back there. `personal-switch.test.ts` of db has a case for each.

Rule 14: nothing here is generic enough to search a package for. Reused: the shape of the switch of track TAS8 (own code of this repository, read by `git show`), `createModuleSettingsReader` and the settings registry, `cleanReason`, `staffAuditScope`, the relay of `packages/db/test/ping.test.ts`.

Deviations:
- `packages/db/src/platform-api.ts`: the bounded, cancelled read inside `pingDb` became the function `readWithin`, which `personal_switch` uses too. It is the text of TAS8's branch. Without the cancel, reads that hang would keep the four connections of the pool every request uses. `pingDb` behaves as before.
- `packages/db/test/ping.test.ts` is not under "Owns": it gained one case, that a `personal_switch` read is cancelled after 4 s and its connection is used again. The relay it needs is in that file.
- `packages/server/test/settings-module/registry.test.ts` is not under "Owns": it lists the imports of `modules.ts` exactly, so the new module had to be named. Its comment said a declaration file imports the registry only; `personal/settings.ts` also imports `PERSONAL_LIMITS` from `@erp/config`, and the test now holds that file to exactly these two imports. The line for the shell is unchanged. `pnpm settings:docs` was run with an empty environment and works.
- `StaffAuditScope` names the staff member (`staffId`), so that `storePersonalSwitch(tx, input, audit)` keeps the three parameters of the brief.
- A reason under 3 characters: `storePersonalSwitch` answers `VALIDATION` (422, `reason`, `too_short`). Through the API the contract's own limit of 3 to 500, as TAS8 has it, answers 400 first; 422 comes for a reason that is only too short once the characters the database cannot store are out.
- In `no-record-data.test.ts` the input of `personalSwitch.set` has the seeded values and a reason of 2 characters, so that it is refused: a call that succeeds would commit a change of the shared row.
- No new `docs/DECISIONS.md` line for the 400 ids of `offFor` and for `MOVE_POLICIES`: two `- TUP5S02:` lines say both.

For the reviewer: a fault that lets `personalSwitch.set` commit changes the one row of `erp_test` for good. The cases that go through the API send only input the contract or the handler refuses, but check the row after planting (`select * from platform.personal_switch`: four times true, the rest null).

For the chain session: the merge with TAS8 meets this step in `packages/db/src/platform-api.ts` (`readWithin` is the same text in both; keep it once, and both `..._LIMIT_MS`), `packages/db/src/schema/platform.ts` (the import `smallint`), `packages/db/test/ping.test.ts` (the import of `platformApi`, one case each), and in the lists of the staff contract and of the isolation suite: keep both sides. TUP5S04: the registry compares ids in `off_for` and `keep_visible` without regard to upper and lower case but stores them as sent, so compare them in lower case.

Skipped: none.

Verify: exit 0 in 2336 s
