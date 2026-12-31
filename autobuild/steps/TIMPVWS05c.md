# TIMPVWS05c · The profiles of four connected platforms

## Outcome

Pipedrive, Jobber, Google contacts and Outlook contacts, read through their connection, are planned without a correction.

## Read

- autobuild/SPEC.md: Q40.342; the report of S05
- packages/server/test/intake/connected/expected/*.json and expected.ts (S05): what each column must fill, or why it fills nothing. They are right; you may not change them. One that the source or the CRM contradicts: finish the rest and say it under `Deviations:` with the exact line
- packages/intake/src/profile.ts (what a profile may say), profile-plan.ts; packages/intake/src/types.ts (`Transform`)
- templates/crm/intake/README.md: how a `## <profile>` section is written; profiles/{pipedrive,jobber,google-contacts,outlook-contacts}.json: the same platforms' exports, the pattern for keys and labels of new fields; tools/seed/crm-profiles.test.ts
- packages/server/src/intake/sources/{pipedrive,jobber-fields,google_contacts,microsoft_contacts}.ts: only the lists of objects and standard fields
- of test/intake/sources/kit.ts only `startSource`, `StartedSource`, `recordsOf`; the exported fakes `pipedriveFake`, and those of jobber, google-contacts and microsoft in test/intake/sources/fakes/

## Owns

- `templates/crm/intake/connected/{pipedrive,jobber,google_contacts,microsoft_contacts}.json` (new), their four lines in `templates/crm/intake/connected.ts`, a section of the README
- `test/intake/connected/profiles.test.ts`, `tools/seed/crm-connected.test.ts` (new)

## Interfaces

**A connected profile** (id `<source>-connected`): a table for each object of the source, known by its id column and one or two standard columns as `required`, all other standard columns as `optional`, `fileNames` the object's key as `normalizeHeader` writes it. An object without a place here is `leaveOut` with its reason. `sourceId` is the id column; a link to another object is `reference … by: 'sourceId'`, the person in charge `user … by: 'sourceId'`; both read the vendor's ids, never names. The same new fields have the key and label they have in the export's profile. Money by its decimal text with the currency column beside it; times without a zone as the source says. A column whose entry is "none" stands in `optional` without a field, private matters (birthday, spouse, children) among them.

- **A fixture from the fake**: `profiles.test.ts` reads each fake through the source kit, stages nothing, plans with the profile and the record types of the CRM template (`targetsOf`), and calls `compare`. KIMP1: of the fields that have a place at least 95 % mapped without a correction, for each of the four, and nothing `wrong`. It writes `.tmp/intake-connected/KIMP1-profiles.json`: `{ "sources": { "<source>": { "standard", "withPlace", "mapped" } } }`.
- Start with Pipedrive, bring it to green, then the others after it.

## After the review of S05 (30 December 2026)

- Read "For S05c" in `autobuild/reports/TIMPVWS05.review.md` and in `autobuild/reports/TIMPVWS05.md` first. The lists follow the profiles for files, new fields included: the same key, type and label as there.
- No field is written only to count: Google's `contacts.urls` and Pipedrive's `activities.lead_id` and `notes.lead_id` stay open and are named in the report.
- The names of Pipedrive's stages and pipelines are not this step's: TIMPC puts them in from the list S05a saves.
- In `templates/crm/intake/README.md` two lines at the head are out of date since S05: say that the client and the worker take the profiles from `connected.ts`, and that a profile this file does not name is used by nobody.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS04.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS05c.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `profiles.test.ts` passes with `KIMP1:` and `taken:` for each of the four sources and `own profile only:` (another platform's profile and those of files never match a connected project); the gate's `figures KIMP1-profiles` ends well
- `tools/seed/crm-connected.test.ts` checks the four files as `crm-profiles.test.ts` checks the others where the check fits (schema, limits, owners, options, one label for each new field in all profiles, the README's rows); the existing seed tests and S05's `wired:` pass unchanged
- The report has `KIMP1:` with the three numbers for each platform and each field that has a place and is not mapped, by name
- `static` exits 0

## Out of scope

Code of the server; the lists; every other platform.

## Note for the reviewer

Compare each reference, owner, amount and time with the source file, not with the test: what the lists do not say (`as`, the currency column, the zone) is where a profile can be wrong and green.
