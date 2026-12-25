# TS9BS19 · Review

I compared the added text of the seven documents with the code it describes: the files of `packages/records/src/store/rollup/`, the
planner, the three jobs, `plan-tenant.ts`, `shapes.ts`, the staff procedures, migration 3200 and the request context. I compared the
figures with the reports of TS9BS15 to TS9BS18, `autobuild/kpi.json` and `docs/acceptance/suites.json`.

## Found and repaired (documents only; no code changed, so no test was added)

1. **MUST: a false statement about the security review** (`docs/BUILD_REPORT.md`, "Reviews"). It said the isolation and permissions
   review of the track (TS9BS16) ran "on the stronger model that the rule of 22 December 2026 asks for". `autobuild/state.json` and
   `autobuild/plan.json` say Opus, and `autobuild/FABLE_OWED.md` lists it as owed. The rule (section 13 of
   `autobuild/COORDINATION.md`, on `main` only, not on this branch) asks for Fable before the merge. The text now says that the
   review ran on Opus and that the Fable review is not done. One line in `docs/DECISIONS.md`.
2. **SHOULD: a wrong signature** (`docs/HOWTO.md`, new block type). `extract` returns an array of shapes, not one object.
3. **SHOULD: a check that cannot be done as written** (`docs/RUNBOOK.md`, before granting the key). `pnpm db:storage status` prints
   counts per database and names no workspace. The text now says what to look for, and that `meta.online_steps` is in the platform
   database.
4. **SHOULD: what is live** (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`). `print.preview` and `print.emailPreview` read through
   the request's store, so a preview on screen can come from stored totals while the made file counts live. This is now said.
5. **Minor** (`docs/HOWTO.md`): the line on `transient` tables contradicted the sentence before it ("Only `restore_stage` has it"),
   which may not be edited; it now says that sentence is older. The steps for changes without a change-log row now say what to do
   on `TotalsBusy`.

## For the chain session

- **Before the merge:** the Fable review of tenant isolation and permissions of track TS9B is owed. Section 13 on `main` lets the
  merge go ahead of it only when the account's Fable usage for the week is at 70 % or more; I did not check that usage.

## Checked, no change needed

- Every limit, reason, state, schedule and permission named in the architecture and the runbook, against the code.
- Test tags and files named in the threat model exist. KPI figures and suite rows agree with their sources.
- The two notes for this step are in: the `loop` paragraph of TS9BS16 word for word, and the transient tables of TS9BS01.

## Not checked

- The staff "Overrides" page and the staff procedures were read about or read in code, not called.
- The runbook's commands were read in their source, not run.

## Commands

- `ts9b-checks.mjs docs`, `scope TS9BS19` and `report TS9BS19`: ok.
- `report.mjs`, `findings.mjs --schema` and `runbook.mjs`: ok.
- `node tools/verify.mjs --only check`: `verify: ok in 79.8 s`.
- The full `pnpm verify` was not run: the common file excludes it for reviewers unless product code changed.

No frozen contract file was changed by the step or by this review. No file was copied, so `THIRD_PARTY.md` needs no row.
