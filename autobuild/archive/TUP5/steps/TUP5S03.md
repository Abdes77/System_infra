# TUP5S03 · Switches: the tenant's settings and the stop for all

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S03`, which holds your full run to the source tree as it is, and `... reviewed TUP5S03`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S03 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S03-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S03-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S03`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

An admin can switch the parts of the personal layer off for the workspace or for single members through `settings.module.set`; the screens of both switches are built by TUP5S10. The owner's staff can stop a part for every workspace, with a reason and an audit row; every process follows within 10 s. Nothing reads either yet.

## Read

- autobuild/SPEC.md: "Rules that hold for every step", Q47.7, Q47.8; docs/design/part-47.md section 8
- packages/server/src/shell/settings.ts (the form), packages/server/src/settings-module/modules.ts, docs/HOWTO.md "Declare a module setting", "How to add a definer function"
- The switch of track TAS8, by `git show origin/claude/final-build-tas8:<file>` (read only; copy the shape, never merge or depend on that branch): packages/db/migrations/platform/4601_assistant_switch.sql, packages/server/src/assistant/mode.ts,
  packages/server-admin/src/procedures/assistant-switch.ts, packages/server-admin/test/assistant-switch.test.ts
- For each list a new staff procedure stands in: `grep -rn "design.platformSet\|designPlatformSet" packages docs/ARCHITECTURE.md`
- packages/server/test/isolation/client-functions.test.ts lines 118 to 175 and the case at line 1104; packages/server/test/isolation/platform-api.test.ts lines 1 to 14 and 165 to 185

## Owns

- packages/db/migrations/platform/4701_personal_switch.sql (new); packages/db/src/schema/platform.ts, src/contract.ts (`PlatformApi`), src/platform-api.ts; packages/db/test/client-role.extras.json, packages/db/test/personal-switch.test.ts (new)
- packages/server/src/personal/settings.ts, packages/server/src/personal/switch.ts (new), packages/server/src/settings-module/modules.ts, packages/server/src/testing.ts (the seam below); packages/server/test/personal/settings.test.ts, switch.test.ts (new)
- packages/i18n/locales/en.json and ar-XB.json (`pnpm i18n:test-language`), docs/SETTINGS.md (`pnpm settings:docs`)
- packages/api-contract-admin/src/contract.ts, src/index.ts, test/contract.test.ts (list of groups); packages/server-admin/src/procedures/personal-switch.ts (new), src/procedures/index.ts, src/audit.ts (`personalSwitch.get` in `READ_ONLY_PROCEDURES`);
  packages/server-admin/test/personal-switch.test.ts (new), test/gate/gate.test.ts, test/overrides/no-record-data.test.ts (their lists)
- packages/server/test/isolation-inputs/platform-api.ts (`personal_switch: { args: [] }`), packages/server/test/isolation/client-functions.test.ts (**added lines only**: `SURFACE`, `at('CF-8')` with its comment, `personal_switch` in the list of platform tables refused if one stands there, and a case of its own that the
  answer is four booleans); docs/THREAT_MODEL.md, docs/ARCHITECTURE.md, docs/DECISIONS.md (`- TUP5S03:` lines). In the first two **add new rows, change no existing one** (`surface` refuses it): a row `| CF-8 (TUP5S03) | …` after the other CF-8 rows; a row of `personalSwitch.get`, `set` with `jobs.manage` in the table of staff procedures by right (~line 3238); a row of the platform table

## Do not change

The `protect` list. The spec says "no isolation test changes": no assertion does; the census of functions the client may call must name a new one, so it gets entries. autobuild/UI_DEFERRED.md is not touched: TUP5S10 builds both screens (the tenant's settings of the module `personal`, the staff's switch) and corrects the row there.

## Interfaces

Names are **final**: TUP1 to TUP4 read the settings, `personalSwitch` and `usePersonalSwitch`.

- **Settings** (Q47.7): "module `personal`: `layout`, `fields`, `pages` (default true), `share` (`off`, `users`, `users_and_teams`; default `off` until the owner has answered C47-6), `keepVisible` (at most 200 ids), `offFor` (at most 500 member ids). Off means not answered, not changeable, kept."
  `offFor` takes at most **400** (`PERSONAL_LIMITS`; decided in TUP5S02: 500 ids pass the registry's 16,384 bytes). The registry takes lower-case keys only (`KEY_PATTERN`, packages/settings-registry/src/names.ts): the spec's `keepVisible` and `offFor` are stored under `keep_visible` and `off_for`. Export `PERSONAL_MODULE`, `personalSettings` (the module) and the keys. All `tenantEditable`; `keepVisible` and `offFor` have scope `['tenant']` only (`f.list(f.text({ minLength: 36,
  maxLength: 36 }), { maxItems, unique })`; look at how `unique` works for a list of texts in packages/settings-registry/src/fields.ts). settings.ts must stay loadable alone (`pnpm settings:docs`: no database, no environment). Labels and helps from the catalog, in the existing namespace `shell` (`shell:personal.…`; a new namespace would turn packages/i18n/test/i18n.test.ts red), plain words; the help of `offFor` says that nothing is deleted.
- **4701** (Q47.8): "`platform.personal_switch` (4701; one row, `layout`, `fields`, `pages`, `share` boolean, `reason`, `set_by`, `set_at`; seeded all true), `platform_api.personal_switch()` as `security definer`, no row means all off; read at most every 5 s by a process, and an error keeps the last answer for 60 s, then
  off." The function returns one row of the four booleans always (four times false without a row), never the reason or the staff id; `search_path = pg_catalog, platform, pg_temp`; revoked from `public`, granted to `erp_client`, `erp_admin`; every privilege of the table stated as in 4601.
- **switch.ts**: `type PersonalSwitch = { layout; fields; pages; share: boolean }`; `personalSwitchReader({ read?, readTimeoutMs? })` with `(now?) => Promise<PersonalSwitch>`, never throwing: 5 s cache, one shared read in flight, 4 s read limit, last answer for **60 s** (TAS8 has 5 minutes), then all false;
  `personalSwitch`, the process's reader. Nothing is read when the file loads.
- **The row is one for the whole database and tests run side by side**: no Vitest test commits a change of it. Staff tests run `storePersonalSwitch(tx, input, audit)` in a transaction that is rolled back (as TAS8's test does); server tests use the seam `usePersonalSwitch(value | null)` of
  packages/server/src/testing.ts. Where a list needs a valid input for `personalSwitch.set`, give the seeded values.
- **Staff procedures** `personalSwitch.get` and `personalSwitch.set({ layout, fields, pages, share, reason })`, right `jobs.manage`: the one TAS8's switch uses (owner only). `set` keeps the reason whole in `platform.staff_audit` with the previous values; `cleanReason` of `./overrides.ts`; a reason under 3 characters is `VALIDATION`.
  An unchanged value set again still writes its audit row. Both answer `{ layout, fields, pages, share, reason, setBy, setAt }`, the reason has 3 to 500 characters, as TAS8 has it (TUP5S10 draws them).
  The body of `personalSwitch.set` is an exported function that takes the transaction and the **raw input** of the contract (`storePersonalSwitch(tx, input, audit)`); the handler only calls it. Its test, rolled back, sets each of the four to false in turn and reads all four columns back: two swapped booleans go red.
- **The seam does not leak.** Test files of one worker share their modules (`isolate: false` in vitest.config.ts). Every file that calls `usePersonalSwitch` has, at its top level, `afterEach(() => usePersonalSwitch(null))`; write this into the seam's comment, for the later tracks.

- **docs/DECISIONS.md**, a `- TUP5S03:` line each, with the line of the spec it corrects: the two stored keys (Q47.7 names `keepVisible`, `offFor`); the staff right `jobs.manage` (Q47.8 left it open). And, when no `- TUP5S02:` line says it with the spec's line: `offFor` holds 400 ids, not the 500 of Q47.7; `MOVE_POLICIES` ("Rules that hold for every step", a new tenant table) is not in `main`, so `personal_users` has no entry there, and TS6D adds it as `whole`.

**Tests.** `settings.test.ts` titles `personal settings` (defaults, 400 ids taken and 401 refused, 200 and 201, a double id, a preset cannot hold the lists, set and read back through `moduleSettingsFor`); `switch.test.ts` titles `personal switch` (cache, shared read, slow read, error inside and after 60 s, clock back, seam);
`personal-switch.test.ts` of db titles `personal_switch` (seed, no row, roles); of server-admin titles `personalSwitch` (get, set with each boolean false in turn, audit row with previous, short reason, no right).

## Done when

- `node autobuild/steps/tup5-checks.mjs cases packages/server/test/personal/settings.test.ts 'personal settings=6'` and `... cases packages/server/test/personal/switch.test.ts 'personal switch=7'` pass
- `node autobuild/steps/tup5-checks.mjs cases packages/db/test/personal-switch.test.ts 'personal_switch=4'` and `... cases packages/server-admin/test/personal-switch.test.ts 'personalSwitch=8'` pass
- `pnpm test packages/i18n/test packages/db/test/security packages/server/test/settings-module packages/server-admin/test/gate packages/server-admin/test/overrides packages/api-contract-admin` passes
- `ERP_CONTRACT=1 pnpm exec vitest run packages/db/test/contract packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `For the chain session:` and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S03` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Faults to plant: `personal_switch()` answering true without a row; the 60 s fallback without an end; a right of support staff in place of `jobs.manage`; the audit row left out; `erp_client` granted `select` on the table; two of the four booleans swapped in `storePersonalSwitch`; the 5 s cache at 60 s. Is there any way a client learns the reason or the staff id? Does a hanging database hold a request longer than 4 s?

## Out of scope

- Who asks the settings and the switch (TUP5S04), the event a changed setting sends and `me.get` (TUP5S05a), the two screens (TUP5S10).

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

The staff contract and its lists, `SURFACE` and the platform-api inputs gained entries of other tracks (TAB1, T11F, TS9B): add ours beside them.
