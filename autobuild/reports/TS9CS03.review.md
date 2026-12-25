# Review: TS9CS03 · Shapes of the report blocks

No changes needed.

## Checked

- **Members of the settings.** Each extractor reads the names the zod settings of `packages/print/src/report/settings/` have. I parsed one block of each of the four types with its own schema and gave the result to `totalsShapesOf`: each gave the shape the brief's table asks for.
- **What the blocks ask the store.** Compared with `blockFilter`, `compareNeeds`, `pivotNeeds`, `totalsBase` and `groupOf`: every query of a pivot or a comparison uses only fields of the block's one shape. A range on a field that is no date or date-time is `filter`, where the block reads nothing.
- **Never a throw.** A probe outside the repository gave each block a revoked proxy, a symbol, a bigint and a list with a revoked proxy in every member, a throwing getter inside every nested object, and a filter 20,000 levels deep. No call threw; each answer was a reason or, for a member the extractor does not read, the normal shape.
- **Computed fields.** All four go through `plan`, so they use `storedTypeIn`. The tests cover measure, grouping and range.
- **Reuse.** Each step is written once with the setting's name as argument; `readGroupBy` is not copied. The registrations of `figure` and `chart` ask for the same steps as before, and their expectations are untouched.
- **Tests.** All four tags are there and compare whole shapes or exact reasons. `plan-report-page:` needs both blocks: only the table gives `unit` and `amount`, only the pivot gives `hours`. Its list-only half runs over the same large type, so its empty result means something.
- **The rename in `totals-plan.test.ts`** (`only` to `measuring`): a local helper that builds an expected shape. No expectation changed, and no test was skipped or focused before or after.
- **Scope.** Only the owned files, one line at the end of `docs/DECISIONS.md` (under the track's heading) and `autobuild/` changed. No frozen contract file and no path under "Do not change" changed; no file was copied from elsewhere, no new dependency.
- **`Verify: exit 0`.** `.tmp/ts9c-verify.log` ends with `verify: ok in 1917.0 s` and `TS9C-EXIT 0`, and is newer than the last edit of the three code and test files.

## Seen, not changed

- Low: the order of the reasons is tested for the measure coming first, not for range before groupings. The code has the order of the brief, and a wrong order would only change which reason is given.
- Low: two comments still speak of figures and charts only (`planTenant` in `plan-tenant.ts`, and `readGroupBy`, "of a chart"). Wording only.

## Run

- `pnpm test packages/server/test/totals packages/server/test/background/totals-plan.test.ts`: 3 files, 92 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not repeated, because no file was changed (`autobuild/steps/TS9C-common.md`, "Reviewers").
