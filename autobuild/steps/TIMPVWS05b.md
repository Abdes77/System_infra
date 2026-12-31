# TIMPVWS05b · All eight sources through the job

## Outcome

Each of the eight platforms is chosen through the API, read by the job with random stops, and planned: by its profile where it has one, else by the rules. What the steps built apart fits together, and nothing of a sign-in leaks on the way.

## Read

- autobuild/SPEC.md: "Requirements", cases CW34 to CW37, "Handed to this track by earlier ones"; the reports of S01 to S05c in autobuild/reports/ (`Deviations:`, `Skipped:`)
- packages/server/src/intake/connected/*.ts, intake/template-profiles.ts (`objectsTaken`, `profilesFor`), procedures/intake/sources.ts
- packages/server/test/intake/connected/*.ts; test/intake/whole-path.test.ts (the way files take: the pattern); test/connectors/needles.ts (`formsOf`, `foundIn`); of test/intake/sources/kit.ts only `startSource`, `StartedSource`, `recordsOf`, `textOf`; the exported fake of each of the eight in test/intake/sources/fakes/

## Owns

- `test/intake/connected/all-sources.test.ts`, `test/isolation/intake-cases/connected-job.ts` (new, with its mount in `isolation/intake.test.ts`); repairs in `intake/connected/**` and `procedures/intake/sources.ts`; the default objects in both

## Do not change

The sources and their fakes; `packages/intake`; the templates; the expected lists. A defect there goes into the report under `Plan changes needed:`.

## Interfaces

- **Nobody chose** (`source_config.objects` is empty): the first work of the run is the list `objects` with `readList`; its hook keeps in `place.found` the keys that `objectsTaken(profile, keys)` of the profile from `profilesFor` takes and answers their number, so a slice may end in the middle; at its end they become `progress.order`, in the order of the profile, not the project's choice. No profile, or none of its objects there: `stopped` `nothing_chosen`, without a call when there is no profile. `sources.objects` answers `taken: true` for these objects as long as nothing is chosen.
- `all-sources.test.ts` walks a table of the eight: source, fake, parameters, objects, profile or not. For each: `sources.create`, `choose` and `collect.start` through the API; the job with ten seeded stops; every row of the fake once (KIMP20); `plan.propose` by the job; the planted token, refresh token and client secret in no form in the answers of the group `intake`, in `intake_*` tables, runs, audit rows, events, `connector_calls` and the log (KIMP22). A needle put there on purpose is found: the search works.
- It writes `.tmp/intake-connected/KIMP20-sources.json`, `{ "sources": { "<source>": { stops, expected, kept, repeated } } }`, and `KIMP22-sources.json`, `{ "sources": { "<source>": { searched, found } } }` (`searched`: texts looked through).
- `connected-job.ts`, each title with `connected job:`: `tenant job intake.collect` with connected projects: an event of one workspace that names a run of another, and a run whose project names a connection of another workspace, read nothing, call no vendor and move no row of either; the control reads.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05b.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `all-sources.test.ts` passes with a test for each source under CW34, CW35 and CW37, and CW36 for one source with and one without a profile (`taken by the profile:` also through a list of objects of two pages); `connected-job.ts` is mounted and passes
- Every line of the SPEC's table "Handed to this track" whose answer is a case or a rule has a test: the report lists them with file and title; one without is written here
- Every `Deviations:` of the steps before is either fine (say why) or repaired
- The whole folder `test/intake/connected`, its slow file (`KIMP20: 100 stops`) included, passes in one run of the gate, `isolation/intake.test.ts` in the next; without the slow file the folder takes under 4 minutes
- The gate's `figures` for KIMP20, KIMP22 and KIMP1 end well; the report has `KIMP20:` and `KIMP22:` with figures, and `Plan changes needed:` ("none" is an answer)
- `static` exits 0

## Out of scope

The preview (S06), new rules of reading, screens.
