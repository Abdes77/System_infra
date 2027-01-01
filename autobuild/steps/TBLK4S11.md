# TBLK4S11 · Break it

## Outcome

An agent that did not see the work has tried to break the track as people, browsers and time would, and what broke is repaired with a test.

## Read

- autobuild/SPEC.md (all); docs/design/part-60.md 4.6 to 4.9 and section 5; docs/HOWTO.md "Declare a module setting"
- the code as you need it: packages/runtime/src/data/module-settings*, src/standard/**, packages/blocks/src/blocks/settings/**, packages/module-registry/src/settings/**, packages/builder/src/standard-pages/**, apps/client/src/pages/**

## Owns

- tests beside those of the steps (names that end in `-harden`), and the repair in any file of this track; docs/DECISIONS.md

## Do not change

- docs/contracts/**, packages/*/test/contract/**; a test of another track; e2e/** (no new browser test; try in the browser by hand with the suites that exist); autobuild/steps/tblk4*

## What to try, each as a test

- **Two admins** on one setting, on two settings, on a bound module: save against save, reset against save, a save whose answer is lost and sent again, "Use mine" after a second change; two tabs of one person
- **An older client**: a field kind, a member of the rules, a setting and a module this version does not know, from the server and in a page; **a newer server** whose refusal has another shape
- **A retired key** in `keys`; a stored value that no longer fits; a preset that changes underneath; a bound module whose answer lacks a member
- **A page that does not parse**, that is empty, that holds 200 blocks, whose text key is missing in one language, whose drawer opens itself; a chunk that does not load, then does; a page renamed in ids.json
- **A right taken away** while a form is open and while a save is under way: grant, feature, `blocks.general`, stage to `restricted`, session ended, another person signed in
- **Make it ours** twice, in two tabs, with a published draft meanwhile, back while a page still opens it, with a template that brings `std_module_settings`
- **An address** with the file's drawer and the company's dialog, with `module` in the query, with a drawer's parameter changed by hand; the block of `device` on a company's page saving `memory`
- **Hostile texts** in titles, module names, params, `?standard=`, `drawer=`: markup, 200 kB, right-to-left marks, `__proto__`
- **`ar-XB` at 360 points** and dark, **the keyboard alone** from the menu to a saved value and back, with the reader's words at each step (jsdom, and once by hand in Chromium with the gallery)

## Done when

- the report has a table `Tried:` with each line above, the test that holds it and what was found
- each repair has a test that failed before it
- no case is slower than 2 s, no real waiting, no test that runs out of time under two workers
- `pnpm test:e2e e2e/blocks-settings.spec.ts e2e/plan-and-settings.spec.ts` passes unchanged
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate packages/settings-registry packages/module-registry packages/api-contract-admin packages/blocks packages/blocks-staff packages/runtime packages/builder packages/site apps/client apps/admin apps/workspace packages/i18n packages/ui tools/modules tools/seed tools/checks and the tests elsewhere that read the text catalogs; after a change in packages/server, server-admin, the registries or the contracts, tests included, also all of the server side`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Take three lines of `Tried:` and try harder. Is each repair at the cause? Go through the places of `bash autobuild/steps/tblk4.sh access` once more: a reading on Fable follows, and it should find nothing.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- New features; the documents (S14).
