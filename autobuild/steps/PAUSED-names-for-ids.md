# LEFT OUT OF TRACK TIMPVW, kept for the day the pause ends: names in the place of ids

Not a step of this run. The owner paused the live connections to Airtable, monday.com, Notion, Pipedrive, Jobber, Salesforce, Zoho and ServiceTitan (board order 984 point 1, 26 December 2026).
Of all sources only Pipedrive gives pipelines and stages, so this step serves a paused connection alone. Until it is built, a plan of a connected Pipedrive account can show the number of a stage as its name.
Before any of them is switched on, this is built first. The text below is the brief as chain D wrote it on 30 December 2026.

# TIMPVWS05e · Names in the place of ids

## Outcome

No bare id of the old system ever becomes the name of a stage or a pipeline. The plan of a connected project puts the names in from the account's own list; without the list the column stays open.

## Read

- docs of the decision: this file. The chain session ruled on 30 December 2026: put right in our plan, as TIMPC proposes (`map: { "21": { newOption: "Proposal made" } }`), since the plan keeps the cell until the set-up is settled and a preview made before shows it
- packages/server/src/intake/{propose,template-profiles}.ts (`proposeLast`, `proposeAll`), jobs/intake-propose.ts; packages/server/src/intake/connected/lists.ts (S05a: how the pages of `pipelines` are saved); intake/sources/define.ts (`SourcePipeline`); packages/intake/src/types.ts (`Transform`, `OptionRef`), its limits of a plan, `checkPlan`, `planFromProfile` (how `override` joins `stage_id` with `status`)
- `packages/server/src/intake/setup-wishes.ts` of TIMPC (`git show origin/claude/final-build-timpc:…` or in `main`): how it meets an option, by the cell first, then by the label; which column it takes for the stages. Read it, build nothing on it
- templates/crm/intake/connected/pipedrive.json; the stages of a deal in templates/crm/objects

## Owns

- `intake/option-names.ts` (new, pure) and `test/intake/connected/names.test.ts` (new); lines in `intake/propose.ts` and `jobs/intake-propose.ts`; what `templates/crm/intake/connected/pipedrive.json` needs for it; additions to `propose-job.test.ts`

## Do not change

The sources, `connected/**`, `packages/intake`, the expected lists.

## Interfaces

- `option-names.ts` takes a finished plan, the saved pipelines and the tables, and answers the plan with names. It works after `proposeLast`, for a plan by a profile and one by the rules alike, for connected projects only, and once for each plan. The job reads the list inside the project's own tenant.
- **Which columns**: the one a `SourcePipeline` names in `field` (pipelines), and the choice column of the same object whose cells are ids of its stages: every cell that is not empty, or at least four in five of the distinct ones, since a row can hold a stage that was deleted. A column of ids that match nothing is not touched by this file.
- **What becomes of a cell**: the option the record type has already, when its label is the stage's name (compared as labels are compared elsewhere); else `newOption` with the name. A cell already joined with another column (`status`) keeps what the profile says of won and lost; the name fills the open ones.
- **Two pipelines with a stage of one name** stay apart when the type has no field for the pipeline in this plan or not: the name is `<stage> (<pipeline>)` for every stage whose name comes twice, and only for those; if that is taken too, a number is added. A stage that meets an option of the type keeps that option.
- **A cell without a name** (a deleted stage), and every cell when the list is missing, was refused or is of another account: never the id as a name. A single one goes to `empty` with the row's note as any value that is not taken over; with the list missing the whole field goes out of the plan and its column into `open` as `column_unmatched`. Why the list is missing stands in `progress.lists.pipelines`, which `sources.get` tells.
- `other` of such a field is never `new`: a stage that comes with a later read is not made by its id.
- Order and outcome of a stage are TIMPC's.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS05b and TIMPVWS05d.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05e.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `names.test.ts` passes: `names: stage`, `names: pipeline`, `names: meets an option`, `names: same name twice`, `names: deleted stage`, `names: list missing`, `names: a later read`, `names: by the rules` (without the template's profile), `names: another workspace` (the list of another project or workspace is never read)
- through the job with the fake Pipedrive: no label of an option of the plan consists of digits alone, and `KIMP1:` still holds
- the report names for all eight sources each other column whose cells are ids of something with a name (labels, owners, lead sources, groups) and how a name comes in, by file and line; a second one that shows an id is written under `Plan changes needed:`
- `static` exits 0

## Out of scope

Setting up stages in the workspace, users (matched by id elsewhere), labels that come as names already.

## Note for the reviewer

Try to get a number into a preview as the name of a stage: a list saved by an earlier run, a list cut off in the middle, a stage renamed to digits by its owner (that one is a name and stays).
