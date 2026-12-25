# Review of TIMPPS08a

One problem found and repaired, in a test. The run and the command are right as built; neither was changed.

1. **Low, missing test: the workspace's time zone.** `planExport` hands `Europe/Stockholm` to the plan (TIMPP-DETAILS E), but no test held it: with `UTC` in its place all tests of `crm-exports-run.test.ts` stayed green. A real profile would have shown it later as a wrong date column and looked like a fault of the profile.
   The small profile of the test now also fills `Last contacted`, a wall time without a zone (`zone: ''`), into a new field. With `UTC`, `wiring: the values of those columns are right by the scorer` now fails. No assertion was removed or loosened.

## What was checked

- The diff against the brief, TIMPP-DETAILS A, B, C, E, F and G, the scorer, `planFromProfile`, `applyPlan` and `readSource`.
- `mapped`: real headers, the currency column, `sourceId`, `ownerId`, and the column of an override's `by` (it is among the columns of the joined choice that `planFromProfile` makes).
- `unread`: only `unknown_format` of a `.vcf` or `.zip`; every other refusal carries the reader's code. A row that throws costs that row only.
- The tests, by breaking the run on purpose, one fault at a time: the currency column not named, the country and currency of the other workspace, new fields not allowed, `sourceId` not named, any refusal of a zip taken as unread, `unknown_format` of any file taken as unread. Each makes at least one test fail. The zone was the only one that did not.
- The command: the gate also fails for an unread file and a missing profile, `--print` writes nothing beside `--step`, shares are rounded down, a wrong flag exits 2 before anything is measured. The checks of TIMPPS08b and TIMPPS10 that read its output (`READINGS` line, `KIMP1a` in `kpi.json`, the row of `KPI_LOG.md`) fit what it writes.
- Nothing copied, no frozen contract file changed, no secret, no screen, `autobuild/kpi.json` and `docs/KPI_LOG.md` untouched.

## Left as it is

- A file that cannot be read stops the command with exit 1 and no figures, for all systems. The brief says "an exception"; the choice is in `docs/DECISIONS.md`.
- The Swedish workspace (SE, SEK) is in the run but no test reaches it yet: `hubspot-en` is the only export. The Swedish exports of the later steps do.

## Commands after the change

- All 11 checks of the step were run after the change. Ten exited 0 at once (check 4: `169 tests, every label counted`; `--print` exits 0, `--gate` exits 1). Lint failed on the formatting of my edit; after `biome format` on that file I ran lint, typecheck, the step's `tsc` and `crm-exports-run.test.ts` again: all exit 0, 11 tests passed. `check` and the other suites were not repeated after the formatting.
- `pnpm verify` was not run: the brief and TIMPP-DETAILS A rule it out for this step and its reviewer. TIMPPS05 runs it.
