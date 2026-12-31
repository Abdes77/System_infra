# TBLK4S01 · A module that keeps its settings itself, in the registry

## Outcome

A module whose values live in its own table declares its fields beside the other settings and names its own two procedures. Its name, fields and rights stand in the generated catalogue, the documentation lists it, and the server's settings reader refuses it. No module is bound yet: the list is empty and nobody notices anything.

## Read

- autobuild/SPEC.md Q60.60; docs/design/part-60.md section 2 row D9, 4.6
- packages/settings-registry/src/{index,define,docs,names}.ts, test/{define,docs,entry,fixtures}*.ts
- packages/module-registry/src/{catalogue,parts,check}.ts, src/modules/index.ts, package.json, test/entry.test.ts; tools/modules/catalogue.ts, tools/modules/test/catalogue.test.ts, tools/checks/module-catalogue.mjs
- tools/settings/docs.mjs; packages/server/src/settings-module/{registry,modules,resolver,errors}.ts; packages/server/src/{personal,shell}/settings.ts; apps/client/src/views/settings/module-settings/own-pages.ts

## Owns

- packages/settings-registry: src/bound.ts (new), a line in index.ts, the two optional members below in define.ts, the section in docs.ts, tests (test/bound.test.ts new)
- packages/module-registry: src/settings/index.ts and src/catalogue-settings.ts (new), the entry `./settings` in package.json, two or three lines in src/catalogue.ts, src/catalogue.json (generated), test/settings.test.ts (new)
- tools/modules/settings-entries.ts (new) and its call in tools/modules/catalogue.ts, tools/modules/test/settings-entries.test.ts (new); tools/checks/module-catalogue.mjs with a fixture for each new fault; tools/settings/docs.mjs, docs/SETTINGS.md
- packages/server/src/settings-module/{registry,resolver,errors}.ts, `@erp/module-registry` in packages/server/package.json, pnpm-lock.yaml; one member each in packages/server/src/{personal,shell}/settings.ts; packages/server/test/settings-module/kept-by-module.test.ts (new)
- docs/DECISIONS.md: lines at its end, among them those of the plan (below)

## Do not change

- autobuild/steps/tblk4*; docs/contracts/**, packages/*/test/contract/** (frozen: this track changes none)

## Interfaces

**`defineBoundModule(module, spec, settings)`** in `@erp/settings-registry` gives a frozen `BoundModule` with `module`, `settings`, `find` as `ModuleSettings` has them, and `spec`:

- `page`: the address of the module's own page (`/settings/device`)
- `params?`: what the values belong to where that is not the company, by name: `{ field, labelKey, helpKey? }`
- `read: { procedure, pick(answer) }` with `pick` → `{ values, version, canEdit? }`; `version` is null where the table has none
- `write: { procedure, input(values, version, params, answer), paths }`. `answer` is what was read last: members a newer server sent and this browser does not know go back as they came. `paths` says for each key where its value stands in the input (`{ time_zone: 'rules.timeZone' }`), so a refusal finds its field

`pick` and `input` are pure. Refused when the code loads (`SettingDeclarationError`): what `defineModule` refuses; a scope other than exactly `['tenant']` (a preset); `sensitive`; a setting that is not `tenantEditable`; no settings; a procedure that is no dotted path; a `page` that does not begin with `/`; a key without its path or a path without its key. `defineBoundList(modules)`: each name once.

**Two optional members for registry modules**, so that no screen holds a module's name: `defineModule(module, settings, { page? })`: the general form leaves this module out, its page draws it (`personal`: `/settings/personal`, what own-pages.ts says today); `defineSetting({ elsewhere?: { href, labelKey } })`: another page changes this value more easily (`navigation.members`: `/settings/navigation`, `shell:moduleSettings.chooseByName`). Its property `user` gets the help `shell:moduleSettings.memberIdHelp`: that changes one answer of `settings.module.get` (`helpKey` inside the field of `navigation.members`, null today) and nothing else a server says; `grep -rn navigation.members packages apps tools --include=*.test.ts*` finds the tests that hold it, and each is brought up to date, none loosened.

**`BOUND_SETTINGS`** in `@erp/module-registry/settings` is the empty list; one file per module will stand beside it (TBLK4S04).

**The catalogue** gets the kind `settings`, one entry per registry and per bound module, sorted among the others by name: `{ name: '<module>', kind: 'settings', keeps: 'registry' | 'module', labelKey: 'shell:moduleSettings.modules.<module>.title', page?, params?, settings: [{ key, labelKey, elsewhere? }], read, write }`; `read` and `write` are a procedure with its rights from `meta` (registry modules: `settings.module.get` and `.set`). Values, defaults and field descriptions stay out. The type stands in catalogue-settings.ts; catalogue.ts only joins it to `CatalogueEntry`, because TBLK2 and TBLK3 edit that file at the same time.

**`catalogueProcedures`** is the list of what a browser may call by name (apps/client/src/module-call.ts). It adds `read` and `write` of entries that keep their own values and are not retired, and never `settings.module.*`: those go through the typed client.

**Refused by `pnpm modules:catalogue`'s check** (a pure package cannot see the contract, so this is where a missing procedure is found): a procedure that does not exist; one whose scope is not `tenant`; `read` whose effect is not `read`, `write` whose effect is `read`; a module bound and in the registry at once; a label without English text; a name main has and this tree has not.

**Docs.** `docs/SETTINGS.md` gets `## Kept by the module itself` with, per bound module, its two procedures, its page and the same columns; while there is none, no such heading.

**Server.** `moduleSettingsFor(ctx)` throws for a bound module on `resolve`, `view` and `value`: a class of its own that extends `SettingNotFoundError`, so the API answers `NOT_FOUND` as for any unknown module and a developer reads why. `registerModuleSettings` refuses a bound name. No procedure and no `meta` changes, and no answer but the help named above.

**Decisions of the plan**, one line each in docs/DECISIONS.md, `TBLK4 plan: …`: a page file's name has at most 34 characters; a company's version that does not parse shows the shipped page and a line for the admin; bound values are not offered to workflows or the assistant; bound declarations stand in packages/module-registry/src/settings, because a browser needs their functions and that package is pure; `input` gets the answer read last and `paths` places refusals; a registry module names its own page and a setting a better place, in place of own-pages.ts and the special case for members; the last save of `device` wins, as today; the client finds bound modules, own pages and better places in the catalogue and asks the server about every other name, so an older client can show a newer module; an entry with a page of its own always leads to that page; a shipped drawer is ours only when a shipped page opened it in this visit; copies of drawers have keys `x_stdp_…`, texts are copied in English and the languages the workspace uses and the app has; the gallery page `settings` is open to every member, so that the state without the right is seen.

## Done when

- test/bound.test.ts: each refusal by name; `pick` and `input` of a made-up module with 500 random documents: read, saved without a change, the same document, unknown members too
- the catalogue holds the five registry modules of today with their rights; `catalogueProcedures` of it is empty; a fixture of each fault above fails the check (`node tools/checks/selftest.mjs`)
- `pnpm settings:docs` and `pnpm modules:catalogue` leave no change behind
- packages/server/test/settings-module/kept-by-module.test.ts: the reader refuses a bound module (a list handed in by the test), and set and reset of one answer `NOT_FOUND` and write nothing
- the two packages still import nothing new (their entry tests); `pnpm check:imports` passes
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Declare a bound module of your own: what wrong declaration still loads? Read the generated entries beside the `meta` in packages/api-contract: is a right missing or wider? Does anything reach `call` that is no procedure of a bound module? Will TBLK2 and TBLK3 merge these lines without rewriting them?
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- Reading and writing (S02); the three modules (S04); the field `pick` (TBLK5); staff presets of TUI08.
