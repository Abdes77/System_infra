# TIMPVWS05 · Profiles before the rules: the wiring, and what each platform must fill

## Outcome

When the job proposes a plan, a profile that knows the tables goes before the rules: for uploaded files the profiles of the known exports, for a connected project the one of its platform, once there is one. And for four platforms it is written down, field by field, what an import must fill, by somebody who does not write the profiles (S05c does).

## Read

- autobuild/SPEC.md: Q40.342, the row of TIMPPS10 under "Handed to this track"; docs/design/part-40-core.md 5.2; docs/design/part-40-sources.md section 8 ("Profiles")
- packages/intake/src/{profile-match,profile-plan}.ts (`planFromProfile` plans the tables no profile knows by the rules, ranking them anew and without the types found before); packages/intake/src/types.ts (`Transform`)
- packages/server/src/intake/propose.ts (`rulesOf`, `typeAlone`, `rankWork`, `CALL_WORK_MAX`, `proposeAll`), jobs/intake-propose.ts whole; the pattern of a template's data in the server: `git show origin/claude/final-build-timpc:packages/server/src/intake/template-setup.ts` and its call in `apps/client/server/index.ts` (or in `main` once TIMPC is merged)
- For the lists: packages/server/src/intake/sources/{pipedrive,jobber-fields,jobber,google_contacts,microsoft_contacts}.ts, the standard fields of each object with their columns; docs/design/part-40-vendors/{pipedrive,jobber,google-contacts,outlook-contacts}.md; the CRM's types and fields in templates/crm; templates/crm/intake/README.md, the head and the rows of the same platforms' exports
- packages/server/test/isolation/workspace.test.ts near line 118 (how a test loads the client's entry); tools/seed/crm-exports-score.ts (how KIMP1 counts for files)

## Owns

- `intake/template-profiles.ts` (new), its export `./intake/template-profiles` in packages/server/package.json; lines in `propose.ts` and `jobs/intake-propose.ts`
- `templates/crm/intake/connected.ts` (new): the one module that names all profile files; `connected: {}` until S05c
- One import and one call in `apps/client/server/index.ts` and in `apps/worker/src/main.ts` (the job runs in both; look for every caller of `registerServerJobs`)
- `test/intake/connected/expected/<source>.json` (four), `expected.ts`, `expected.test.ts`, `wired.test.ts` (new); additions to the two tests of the proposal

## Do not change

`packages/intake/**` (a defect there: report it); `templates/crm/intake/{profiles,fixtures}/**`; files of S02 and S03, built at the same time. `packages/server/src` names no template and no field of one.

## Interfaces

```ts
// intake/template-profiles.ts
export interface TemplateProfiles { files: readonly unknown[]; connected: Readonly<Record<string, unknown>> }
/** Template id -> its profiles, in place of all that were there. One that `profileSchema` refuses is left out with one log line of ids. */
export function setTemplateProfiles(byTemplate: Readonly<Record<string, TemplateProfiles>>): void;
/** Of the templates the workspace has pinned: for files the exports' profiles, for a connected project that of its source or none. */
export async function profilesFor(tenantId: string, project: Pick<IntakeProject, 'sourceKind' | 'sourceConfig'>): Promise<readonly Profile[]>;
/** The objects a profile takes when nobody chooses: those a table with an `object` names in its `fileNames`, in the order of the profile. */
export function objectsTaken(profile: Profile, objects: readonly string[]): string[];
```

- **Where a profile is asked.** `matchProfile` runs once, over all tables of the project, in the turn that makes the plan, never in `typeAlone` (which sees one table and would match by it). It is followed by `planFromProfile(profile, match, tables, targets, { dictionary, hints })` **only when** `rankWork` of the tables the profile does not know, without `types`, plus the work of the rest fits into `CALL_WORK_MAX`; else `proposePlan` as today, with the types found. Without profiles the plan is, to the letter, that of today.
- **One place.** TIMPSC (`intake.plan.suggest`) and TIMPC propose only through `startPropose` and the job `intake.propose` (read on their branches, 30 December 2026): the profile is asked in the one function that job calls for its last turn, nowhere else, so that every caller gets it. An existing test that expects the proposal of a file no profile knows stays as it is. The report has a section "For TIMPSC and TIMPC": two or three lines on what a plan by a profile has that a plan by the rules has not (`open`, checks, columns left out), and when it comes.
- A plan by a profile goes through `checkPlan` like any other; targets the person may not write are no targets.
- **The expected lists**, by hand from the source and the vendor note, before any profile exists: `{ "<object>": { "<column>": { "field": "<type>.<field>", "as"?: "<reference or person by id, money, …>" } | { "none": "<reason>" } } }` for **every** standard field of every object of the source. "None" needs a reason a customer would accept (the workspace has no place, bookkeeping of the old system, a private matter: birthday, spouse, children); hard to map is no reason. Owners and links go by the vendor's ids.
- **`expected.ts`**: `compare(expected, plan)` → `{ standard, withPlace, mapped, wrong: { object, column, expected, got }[] }`; `mapped` counts a field that reaches exactly its place, and one mapped where "none" stands is `wrong`. S05c and S06 use it.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS02, TIMPVWS03, TIMPVWS05c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `expected.test.ts` passes with `compare:` (right, missing, wrong place, mapped though "none") and `lists:` for each of the four: every standard column of the source has an entry, no entry is for a column the source lacks, every field named exists in the CRM template
- `wired.test.ts` passes with `wired:` for the client's entry and for the worker: loading each one makes the profiles of `templates/crm/intake/connected.ts` known to `profilesFor`, and that module names every file of `profiles/` and `connected/`
- the tests of the proposal have `files:` (an export of `templates/crm/intake/fixtures` is planned by its profile through the job), `broken:` (a damaged profile is left out, the server goes on), `not in the workspace:` (without the template: the rules) and `too wide:` (a wide upload in which a profile knows one table stays within `CALL_WORK_MAX`, counted, and is planned by the rules)
- the existing seed tests pass unchanged; `static` exits 0 (its check `deploy-build` is the hosted build's list of files)
- The report has for each platform the number of standard fields and of those with a place, and each "none" with its reason

## Out of scope

The four connected profiles (S05c); using `objectsTaken` in the collector and in `sources.objects` (S05b); profiles of Salesforce and Zoho for their APIs; learned profiles; the model's side.

## Note for the reviewer

The lists decide what KIMP1 says. Read the source file first and write down for yourself which of its fields have a place here; only then open the JSON, and question each "none". Then the work limit: find an upload whose plan by a profile does more than the job counted.
