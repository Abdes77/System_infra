# TIMPVWS05a · Pipelines, users and files

## Outcome

After a read the project also holds what the old system says of itself: its pipelines with their stages, its users, and the list of its files, for the tracks that set up the workspace, match people and bring files over.

## Read

- autobuild/SPEC.md: Q40.341, cases CW31 to CW33, the row of TIMPVN on users
- packages/server/src/intake/connected/lists.ts (S04: `readList`, `OnListPage`, `nextList`, `onListPage`), collector.ts where it asks them, state.ts (`ReadProgress.lists`, `READ_MAX`); intake/sources/define.ts (`SourcePipeline`, `SourceUser`, `SourceFile`); intake/stage.ts (`addSourceInfo`)
- Who reads them: `git show origin/claude/final-build-timpc:packages/server/src/intake/setup-wishes.ts` (or in `main` once TIMPC is merged), from "what the platform says" on (`fieldShape`, `pipelineShape`; read it, build nothing on it)
- The heads of the lists in intake/sources/{pipedrive,jobber,monday,airtable}.ts and notion-lists.ts (which source has which list); test/intake/connected/kit.ts and one test of stops.test.ts as the pattern

## Owns

- `intake/connected/lists.ts`; `test/intake/connected/lists.test.ts` (new); in `read.test.ts` and `stops.test.ts` at most 10 lines each, and only a number of calls, slices or commits that is higher because the lists are asked now: say each in the report; no assertion becomes looser or goes

## Do not change

Every other file of `connected/` (S04a works there at the same time), `stage.ts`, the sources; in `lists.ts` the signatures S04 wrote and `readList` itself. S04 proved the seam with a made-up list; if it cannot carry a real one, end with `STATUS: BLOCKED` and name the line.

## Interfaces

- `nextList(source, progress)` answers the lists the source has, in the order `pipelines`, `users` (before the objects) and `files` (after them), each once in a run.
- `onListPage(kind, at)` saves a page with one `addSourceInfo` of the kind, `object: ''` and the number of the page; `readList` calls it in the commit that saves the place. The items are saved as the source gives them (`SourcePipeline`, `SourceUser`, `SourceFile`); no member is added or renamed. With the last page (`page.last`) every page of this kind with a higher number goes, of whatever run: of an earlier one, and of a first try of this one.
- It answers the number of items it saved; `readList` counts them and ends the list.
- An item whose id came before in this run is not saved again (the later page may repeat it): decided over the stored pages with a lower number, not in memory, since a worker may change between two pages.
- `not_allowed`, `not_found`, `bad_answer`, `refused` and a fourth `cursor_expired` leave the list out with its code in `progress.lists`; the import goes on. The other codes are judged as for an object: S04's collector does both.
- `too_many_items` comes from `readList` (S04): the list is left out with it, the pages saved stay and the code says that they are not all.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS04a.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05a.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `lists.test.ts` passes: CW31 (a second run with fewer pages, and a second try in one run), CW32, CW33 in titles; `shape:` for fields, pipelines, users and files, each held against the zod shape of its reader where that is known (fields and pipelines: copy the shape of TIMPC into the test with its origin) and else against the type of define.ts
- `10 stops:` seeded, during a list of users, give each user once; `too many:` with a small `maxItems`, repeated items not counted
- `none:` a source without lists (Google contacts) has none in `progress.lists`
- `static` exits 0

## Out of scope

The bytes of a file (TIMPF), matching users to members (TIMPCP), set-up proposals (TIMPC).
