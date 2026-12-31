# TIMPVWS06 · The whole path (needs TIMPS in `main`)

## Outcome

The made-up Pipedrive account is chosen, read, planned by its profile and previewed through the API, without a correction by hand: every row ends as create, update or skip with a reason, and at least 95 % of the standard fields have their place (KIMP1).

## Before you start

The run was paused before this step until the tracks TIMPS and TIMPSC are in `main` and `main` is merged into this branch. If `packages/server/src/intake/preview.ts` is not there, stop and report it: build nothing in its place, and nothing on another branch.

## Read

- autobuild/SPEC.md: Q40.345, KPIs; docs/design/part-40-core.md 5.3 (the preview)
- What TIMPS built: packages/api-contract/src/contract/intake/{index,preview}.ts, packages/server/src/jobs/intake-preview.ts (the names there are right where this brief says otherwise), its tests of the preview in packages/server/test/intake/
- packages/server/test/intake/connected/{kit.ts,all-sources.test.ts,profiles.test.ts,expected.ts}; test/intake/whole-path.test.ts; test/intake/sources/fakes/pipedrive.ts (`pipedriveFake`: the account)
- templates/crm/intake/connected/pipedrive.json; tools/seed/crm-exports-score.ts (how KIMP1 counts for files)

## Owns

- `test/intake/connected/whole-path.test.ts` (new); repairs in `intake/connected/**` and `templates/crm/intake/connected/**` that the path shows to be needed, but for the next line

## Do not change

- **`guard.ts`, `claim.ts`, `projects.ts`, `reader.ts` of `intake/connected/`**: they were judged by S07's independent review. A defect there: `STATUS: BLOCKED` with file and line, and S07 is opened again.
- The preview and everything else of TIMPS (a defect: `autobuild/FINDINGS.md` through the report); the expected lists; the fake, unless it is wrong about the vendor, with the source of that knowledge.

## Interfaces

- The path: `intake.sources.create`, `sources.objects`, `sources.choose` (none chosen in one test: the profile's objects), `collect.start`, `plan.propose` by the job, the start of the preview, its rows; all as the owner, through the API, with the CRM template in the workspace and `setTemplateProfiles` as the app calls it.
- `every row:` for each object the outcomes add up to the rows of the fake; each `skip` has a reason; the list of reasons with numbers is in the report.
- `KIMP1:` `compare` of `expected.ts` over the objects taken; and for ten people, five organisations and five deals picked by a seed the previewed values are those of the fake, links and money among them. It writes `.tmp/intake-connected/KIMP1-path.json`: `{ rows, ended, withoutReason, fields: { standard, withPlace, mapped } }`.
- `twice:` a second read and preview of the same account gives the same outcomes.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS06a, TIMPVWS06b, TIMPVWS06c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS06.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `whole-path.test.ts` passes with `KIMP1:`, `every row:`, `twice:` and `nobody chose:` (the objects of the profile, by a run of its own) and ends in about a minute; the gate's `figures KIMP1-path` ends well
- The report has `KIMP1:` with both figures (rows, fields) and what is not mapped, by name
- `isolation/intake.test.ts` passes, and the tests of every file a repair touched
- The report has `Changed after S07:` with each product file this step changed, or "none"
- `static` exits 0

## Out of scope

The load of records, undo, other platforms' whole path (their plans are proved in S05b).

## Note for the reviewer

You are independent and have not seen the work. When product code changed since the last commit of TIMPVWS07, by this step **or by the merge of `main`** in the files of this track or in the SPEC's shared ones, answer S07's six questions for that difference: `git diff <that commit> -- packages/server packages/api-contract templates`. Say in the review from which commit to which you read.
