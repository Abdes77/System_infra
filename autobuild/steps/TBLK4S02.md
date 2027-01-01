# TBLK4S02 · One way to read and write settings

## Outcome

A block asks for a module's settings by name and gets one shape, whichever way the module keeps them, for exactly the person who is signed in; it can save, take back and go to the module's page. The rules TUI08's page has for writes live here, once. Who may read or change is decided by the server's procedures alone; what this layer says of it is comfort, and it never sends what the person may not send. This step is read again on Fable (TBLK4S12b).

## Read

- autobuild/SPEC.md Q60.61, Q60.66 (`settingsHref`); docs/design/part-60.md 4.3, 4.6
- packages/blocks/src/modules.ts (all), packages/blocks/test/modules.test.tsx
- apps/client/src/views/settings/module-settings/form.tsx, lines 20 to 345 (what `send`, `save`, `reset`, `reread`, `problemsOf` do), and the names of the cases in apps/client/test/module-settings.test.tsx
- packages/runtime/src/data/{meetings,keys,cache,own,errors}.ts, meetings/access.ts, live/later.ts (the pattern: a small file in the shell, the work in a chunk); RuntimeDataProvider.tsx lines 178 to 330 and 1541 to 1790
- packages/api-contract/src/contract/settings.ts; packages/module-registry/src/{catalogue,catalogue-settings}.ts, src/settings/index.ts (TBLK4S01); apps/client/src/module-call.ts; packages/api-contract/src/contract/shell.ts (`me.shell.settings`)
- packages/runtime/test/modules/cost.test.tsx, test/data/helpers.tsx

## Owns

- packages/runtime/src/data/module-settings.ts and src/data/module-settings/** (new); keys in keys.ts; the call in RuntimeDataProvider.tsx and `settings?` in `RuntimeApi`; `@erp/module-registry` in packages/runtime/package.json, pnpm-lock.yaml
- optional members in packages/blocks/src/modules.ts
- packages/runtime/test/modules/settings.test.tsx (new), a case added to cost.test.tsx; docs/DECISIONS.md

## Do not change

- any member `packages/blocks/src/modules.ts` has now (blocks are written against them): new ones are optional; packages/blocks/test/contract/** (frozen); apps/*/src/module-call.ts; apps/client/src/api.ts (TBLK4S02b); form.tsx (TBLK4S09 removes it); autobuild/steps/tblk4*

## Interfaces

**Wiring.** `withModuleSettings(base: ModulesAccess | undefined, input): ModulesAccess | undefined` puts `settings` and `settingsHref` over whatever gives the rest. TBLK2 builds packages/runtime/src/data/modules.ts at the same time: today there is no base, so views and operations answer as `unavailable`; at the merge one line hands ours the other. In RuntimeDataProvider.tsx nothing but the import, one memo and the member. `modules` is there when the client has `call` as a property of its own (`Object.hasOwn(api, 'call')`: on an oRPC client every name exists), for the life of the runtime. `readingRuntime` of AnswerScreen.tsx does not pass it on.

**Added, all optional.** `SettingInfo`: `version`, `editable`, `inherited { value, source }`, `own` (the workspace has a live value), `skipped` (layers whose stored value no longer fits), `elsewhere`. `SettingsAccess`: `keeps: 'registry' | 'module'`, `readOnly` (the stage of the workspace), `unknownKeys`, `page` (a registry module that names a page of its own). `saveOne`, `saveAll` and `reset` take a last argument `{ version }`: the version the person saw when they began to type.

**Reading.**
- Catalogue first (dynamic import, on the first call of `settings` or `settingsHref`, never before). It is asked for three things only: is the module bound, has it a `page`, has a setting an `elsewhere`. **Every other name that `MODULE_PATTERN` allows is a module of the registry and the server is asked** (`settings.module.get`, with the feature `settings.module` and the grant `customize`): it answers `NOT_FOUND` for a name it does not know, and an app that is still open after a deployment shows a module its own catalogue lacks, titled by its name. A name the pattern refuses, a retired bound entry, or a missing feature or grant gives null and no request. A grant that is a list means any of them, an empty list nobody.
- Registry: `api.settings.module.get`. With `page`: `unavailable` with `page` set and no request, because what that page leaves out must not be offered here (docs/DECISIONS.md, C47-6).
- `keeps: 'module'`: `call(read.procedure, params)`, then `pick` of the declaration (`@erp/module-registry/settings`, dynamic import). An answer `pick` cannot read is `error`, never a crash.
- Key: tenant, module, params in a fixed order; not under `records`, so the device keeps no copy (a test says so). The provider's own cache (`ownCache`), every call through `askFor`: a late answer changes nothing of the next person's. No polling. `NOT_FOUND` → `unavailable`. After `NOT_FOUND`, `FORBIDDEN` or `TENANT_READ_ONLY`, of a read or a write, the runtime reads its own `me` again, once per refusal and never in a circle: a feature, a grant or the stage that changed is then on screen at once (the app's own `me` follows by TBLK4S02b).

**Rights shown.** `canEdit`: feature and grant of `write` held, the stage neither `restricted` nor `shut`, and for a bound module `pick`'s `canEdit` not false. Registry: per setting also `tenantEditable`. Nothing is sent when it is false.

**Writing.** One write at a time per setting (registry) or module (bound).
- Registry: `set` and `reset` with the version named. Bound: one call of `write.procedure` with `input(values, version, params, answer)`.
- `CONFLICT` (any reason): read again; when what is in force now is what was sent, it is `saved` (an earlier try without an answer landed), else `conflict` with `current`. A lost answer: read again and compare in the same way; else `refused`. Texts are compared trimmed, as the server stores them. An answered write is put into the cache at once, so a failed read shows no old value.
- `problems`: issues of `VALIDATION` and of a contract refusal (`BAD_REQUEST`, whose path is a list) by the setting's key and the place inside it: registry `value.<path>`, bound by `write.paths`. An issue without a place, or a code `PROBLEM_CODES` of `@erp/ui/setting-field` does not know, becomes `invalid_value` at its setting; `too_large` and `TENANT_READ_ONLY` as form.tsx has them.
- A module whose table has no version (`version: null`) sends none and cannot meet a conflict.

**`settingsHref(module)`**: for an entry with a `page` that address, when `me.shell.settings` has an entry with this `to` that is not locked (the server's own word on who may open it), else null; for every other name `/settings/modules/<module>` under the same rule for `/settings/modules`. The `modules` object is a new one once when the catalogue has arrived.

## Done when

- packages/runtime/test/modules/settings.test.tsx: both ways of keeping, with a stand-in server that counts requests and keeps versions; every rule above; each case of module-settings.test.tsx about versions, lost answers, late answers and trimmed texts, by the same name; another user signing in; `NOT_FOUND` at a save with the feature gone meanwhile, and `TENANT_READ_ONLY` with the stage changed (lines 1075 and 1174 of module-settings.test.tsx): the next picture is that of the new `me`; `constructor` is asked of the server as any name, `__proto__` is not; a module the catalogue does not know but the server does
- for each of: no feature, no grant, a retired bound entry, a locked or missing entry in `me.shell.settings`: no request goes out and `settingsHref` answers null; in a read-only stage no write goes out
- cost.test.tsx: its cases pass unchanged; a page without the block makes the same requests as before and loads neither the catalogue nor the declarations
- the report has `Shell:` with shellKb before and after (`bash autobuild/steps/tblk4.sh shell`: main's own figure stands in autobuild/steps/tblk4-main-shell; the whole track may add at most 2.0 kB to it, never over 350)
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Take the browser as hostile and forgetful: which path sends a request the person may not make, or shows an answer that is not theirs? Compare each branch of writing with form.tsx: is a rule of TUI08 lost? Do the types still serve a block written against them before this step?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- The events of the app (S02b); any drawing (S03); a standard page (S06); views and operations (TBLK2, TBLK3); bound modules in main (S04).
