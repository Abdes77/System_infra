No changes needed.

Reviewed: the commit of the step, `95a62e343`. The rest of the named range is the merge of `origin/main` (`066c44499`), which has no conflict resolution of its own
and holds work reviewed on its own tracks; it was not read again. No frozen contract file was changed by the step.

## Checked

- **Columns against the brief's table**: all 15, with type, null, default, key and the size and shape checks, in `4010_intake_setup.sql`, `schema/tenant.ts` and
  `export-columns.ts`. No column `version`; the reason stands in the file.
- **Isolation**: `tenant_fn.protect` with row security forced and the one policy, read from the catalog by the test. B's row is not seen, changed or deleted, nor written
  with A's id set, as `erp_client`. The same project id may stand in two tenants.
- **Removal**: the row goes under the project's lock, in the commit of the `intake_projects` row, after the early return of a full slice. That is the only place in the
  code that deletes a project. Without the new `deleteRows` line 3 tests of `sweep.test.ts` fail (tried, put back).
- **Restore and export**: class `restore` with 3 rows a page, as the brief sets. The pin of 66 is a correct count, not a loosened one.
- **Can TIMPCS04 to TIMPCS06a store what they need?** Yes, after reading the five briefs whole:
  - 04: wishes with the look, items with ids, choices and labels, `chosen`, `more` and `passedOver`, the plan's version, `revision`. `problems`, `may`, `settings` and `undo` are worked out.
  - 04a: the look is in `wishes` and `items`; choices are in `items` and `chosen`.
  - 05: `ops` stores nothing and reads `wishes`, `items` and the published configuration.
  - 06: `plan_before`, `made` with options and look, both configuration versions, null when `base_version` is not known.
  - 06a: "a load stands" is judged from `intake_runs`; "live" from `made`; a revert empties `made`, `plan_before` and both versions, which their nulls and default allow.
- **Do the bounds fit each other?** `setup-wishes.ts` measures its 1 MiB as the check does. By the shapes of `types.ts` (estimated, not measured) the items of such wishes
  stay under 2 MiB: an option is about 48 bytes and its label in an item against about 40 and its label twice in a wish.

## Noted, not changed

- Low: `chosen` holds item keys, and those contain names of tables and columns of the customer's file, which is the reason the comment on `made` gives. By that reason `chosen`
  deserves the comment "Personal data possible" too. The brief names four columns without it, nothing reads the comments at run time, and `4010` is applied already, so it would cost
  a migration. If TIMPCS08 needs a repair migration (`4013` on), add the comment there, with `chosen` in the `personal` list of `intake-tables.test.ts`.
- Low: `docs/ARCHITECTURE.md`, "Intake core", still speaks of nine intake tables. The builder reported it; it belongs to TIMPCS09.

## Run

- `pnpm db:migrate`: exit 0, `0 file(s) applied`. The first application is the builder's; it was not repeated on an empty database here.
- The eleven files of "Done when" in one run: `Test Files 11 passed (11)`, `Tests 867 passed (867)`.
- `packages/server-admin/test/restore/intake.test.ts`, `packages/server/test/isolation/{intake,reports,logs,part-32}.test.ts`: `Tests 117 passed (117)`.
  `packages/server/test/isolation/jobs.test.ts`, which mounts cases of `isolation-jobs/` the builder could not start by themselves: `Tests 82 passed (82)`.
- `pnpm contract:record`: `nothing to record`.
- `static` was not run again, since nothing changed. GitHub's run on the commit was still queued when this was written.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/PLAN_REVIEW.md`
- `autobuild/steps/timpc-checks.mjs`
