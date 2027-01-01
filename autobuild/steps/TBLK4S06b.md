# TBLK4S06b · The rules every shipped page is held to

## Outcome

One test goes over every page file the app ships and finds each kind of fault before a person does. Names and ids of shipped pages are permanent from their first merge. There is no real file yet; made-up ones show that each fault is found.

## Read

- autobuild/SPEC.md Q60.64; docs/design/part-60.md 4.7; autobuild/reports/TBLK4S06.md
- packages/runtime/src/standard/** (TBLK4S06); apps/client/src/pages/index.ts; packages/module-registry/src/catalogue.ts, catalogue-settings.ts
- tools/checks/main-version.mjs (how a file of main is read, and what is said when it cannot be); packages/blocks/test/standard.test.ts, its last case (the gallery's pages held to their blocks' schemas: the model); packages/config/src/format/document.ts from line 246

## Owns

- apps/client/src/pages/ids.json (new, an empty list), apps/client/test/pages.test.ts (new), apps/client/test/fixtures/pages/** (new); docs/DECISIONS.md

## Do not change

- packages/runtime/src/** (what is wrong there goes into the report), packages/config/**, docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

**`apps/client/test/pages.test.ts`** goes over all files (and, with made-up files, shows that each fault is found): the name and the pattern; ids unique over all files, made by `newId()`, and listed in ids.json, from which nothing may go (compare with `origin/main` as tools/checks/main-version.mjs does); every text key has English text of at most 200 characters; the schema passes; every block type is a standard block and its settings parse; every view, operation, module and setting a block names is in the catalogue and not retired; every id an action opens is in the file; no tenant's or template's id, no language map written out.

A fault is one sentence that names the file, the place in it and what to do. TBLK7 to TBLK12 add files and nothing else, so no rule names a page.

## Done when

- apps/client/test/pages.test.ts: passes over the shipped files, and for each fault above a made-up file fails with its sentence
- with a list of ids of main that holds one more than this tree, the test names it; where main cannot be read it says so and passes
- the gate's commands exit 0

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). The gate then runs them beside all tests of the packages this step touches and of those that use them (`tblk4.sh gate apps/client apps/workspace`), so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Ship a wrong page of your own for three of the faults and one the list forgot. Is a sentence missing the place or the way out? Would a page of TBLK7 need a change of this test?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- Repairing the runtime (S06); real pages (S09).
