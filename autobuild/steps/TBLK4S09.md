# TBLK4S09 · The first standard page: a module's settings

## Outcome

`/settings/modules/<module>` is a page of blocks that ships as a file. It looks and behaves as TUI08 made it, TUI08's view of one module is gone, and the check counts one hand-coded screen less.

## Read

- autobuild/SPEC.md Q60.66 and "KPIs"; the reports TBLK4S02, S02b, S03 (`Cases:`), S06, S06b, S07
- apps/client/src/views/settings/module-settings/*, apps/client/src/screens/settings.modules*.tsx, apps/client/src/views/plan-pages/parts.tsx; who imports from form.tsx, source.tsx and own-pages.ts (`grep -rn module-settings apps/client`)
- apps/client/test/{module-settings,module-settings-link,page-data-chunks,plan-entries,personal-settings}.test.tsx, plan-page.tsx
- e2e/plan-and-settings.spec.ts lines 126 to 145; tools/checks/blocks-first-allow.json lines 1 to 10 and 468 to 480; docs/HOWTO.md "Hand-coded screens: the list and its check"

## Owns

- apps/client/src/pages/module_settings.json, its line in pages/index.ts, ids.json; apps/client/src/screens/settings.modules.$module.tsx; apps/client/src/views/settings/module-settings/** (the form of one module goes, the list stays); the tests above
- tools/checks/blocks-first-allow.json: the line `client /settings/modules/$module` goes and the ceiling of `route` falls by one, in this change
- packages/i18n/locales/{en,ar-XB}.json: keys of `shell:moduleSettings` that nothing reads any more go; docs/DECISIONS.md

## Do not change

- e2e/plan-and-settings.spec.ts, e2e/plan-pages.ts (the page is proven by them as they are); the name and the assertions of any case of module-settings.test.tsx; packages/server/**, packages/api-contract/**, docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

**What the screen is made of:** page `module_settings` with the parameter `module` (text), title `billing:links.modules`; a `text` block with `shell:moduleSettings.intro`; the block `settings` with `module: { "var": "page.module" }`. The way back ("All module settings") and the row "Plan pages" (billing, usage, as `me.shell` answers them) are `back` and `links` of `StandardPage`: the browser suite walks from this page to *Billing* by that row.

**The route file** draws `<StandardPage pages={STANDARD_PAGES} name="module_settings" params={{ module }} … />` and nothing else, so the check counts it as a page of blocks. Its right is what it was: `entry = 'modules'` (feature `settings.module`, right `customize`), asked before `loadData` and before anything is drawn. `loadData` loads the page, then reads the settings into the runtime's client (`runtimeClient`), so the page is drawn with them at first paint.

**Where the address leads elsewhere,** in place of it in the history (`replace`):
- every module whose catalogue entry has a `page` (`personal`, and the bound `device`, `email`, `schedule`; also written `%70ersonal`) → that page, from `loadData` by `redirect`. Should the loader not have run, the block shows only the link (TBLK4S02): `share` and bare member ids are never drawn here (C47-6)
- a module that is not there → `/settings/modules` with its sentence "That module has no settings any more." and the list read again: from `loadData` when the first answer is `NOT_FOUND` or the contract's refusal of the name; later, and when the page stands without its loader, by a hook in the route file (`useLeaveWhenGone(module)`, in views/settings/module-settings/). It hears `settings-refused` of TBLK4S02b with `NOT_FOUND` for this module, or finds a name the contract's pattern for a module refuses; it draws nothing, and once the page is left it moves nobody

When the feature was switched off meanwhile, `me` says so and the gate shows "Page not found", as today (the case at line 1075 of module-settings.test.tsx).

**The list** (`/settings/modules`) stays hand-coded for TBLK12. It leaves out what has a page of its own by the catalogue; own-pages.ts goes. What it, `/settings/navigation` and `/settings/personal` import from form.tsx moves to a small file beside the list; nothing else of form.tsx and source.tsx stays. list.tsx, navigation.tsx and the staff page of presets still read keys of `shell:moduleSettings`: look before one goes.

**The tests.** module-settings.test.tsx keeps every case, by name and with its assertions; what mounts the page changes: the screen inside `AppRuntime` over the same stubbed API. The stub is the server: where TBLK4S01 made the server answer the member's help, the stub answers it too.

## Done when

- `pnpm test apps/client/test/module-settings.test.tsx` and `personal-settings.test.tsx` pass, and `bash autobuild/steps/tblk4.sh cases apps/client/test/module-settings.test.tsx` finds every name of before; `Assertions:` in the report says for each line of that file's diff why it is no assertion
- `pnpm test:e2e e2e/plan-and-settings.spec.ts` passes with both files unchanged
- the figure `route` is one less than where the step began, `KB1:` in the report with both
- a module only the server knows, and `constructor`, are asked of the server and drawn or led away by its answer
- form.tsx, source.tsx and own-pages.ts are gone, nothing is written twice, and `Texts:` lists the keys that went
- the report has `Shell:` (before, after) and `Requests:`: opening the page asks for one page file and no more of the API than before; the chunks it shares with later pages, by name, are loaded once a session
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace packages/i18n packages/ui tools/checks and the tests elsewhere that read the text catalogs`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Read the diff of the tests first: is an assertion weaker, a case renamed, a stub that says what the server does not? Open the page cold, with a slow server, as a member without `customize`, with `personal` in each spelling. Is the right asked before anything is read?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- `/settings/modules` as a page of blocks (TBLK12); the pages of device, email and scheduling (TBLK8, TBLK9).
