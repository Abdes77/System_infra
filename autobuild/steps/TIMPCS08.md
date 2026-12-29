# TIMPCS08 · The independent review

> **You did not see this work.** docs/REQUIREMENTS.md section 12 asks for a review by an agent that did not. If you built or reviewed an earlier step of this
> track, stop with `STATUS: BLOCKED`. The track does not merge without this step.

## Outcome

Someone who knows only the requirements has tried to break the rights and the isolation of the set-up; every finding is repaired with a test that fails without the
repair; K1 and K2 are whole.

## Read

- docs/REQUIREMENTS.md section 12; autobuild/SPEC.md; docs/design/part-40-settings.md P2, P3, P10 to P12, 4.3, 5.1, section 6 (K1, 53 to 58); autobuild/steps/DIFFERENCES.md
- The code: `git diff origin/main...HEAD -- packages apps`, and packages/server/src/intake-setup/ops.ts (Q40.513 of track TIMPCB). Form your own list **before** you open any report in autobuild/reports/
- docs/HOWTO.md, "How to change a frozen contract"

## Owns

- Every file this track made or changed, for repairs and their tests; packages/server/src/intake-setup/** for a finding on Q40.513 only
- packages/server/test/isolation/intake-setup-cases/: only **more** or **stricter** cases; the report lists each change
- **autobuild/FABLE_OWED.md** (added lines only). This brief is your leave to write that file, against builder rule 11

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.

## Interfaces

**Examine**, each with what you tried and what happened, in the report:

1. **Role updates** (Q40.513, P10): can any wish, label, key or choice make an operation that gives a role more than the rule of a type this set-up makes; touches a portal role, a role without `customize`, a role added since the proposal; drops a member of a role (order, tags, link rules, home page)?
   Compare with `addTypeOps` of `packages/builder/src/schema-editor/model.ts` yourself.
2. **`ops`**: does any answer, its order, size or time tell a person without the rights of a draft, a hidden type, field, option or role? Is every right asked that `builder.draftApply` and `publish` will ask? Is `own` ever true for a colleague's change?
3. **What is hidden**: propose, get, save, settle and their errors for a hidden type, field or option of the same name, key or id; `problems`, `more`, notes and a number added to a key.
4. **`settle` and `revert`**: another project's or workspace's revision; an object of the same id with another kind; a target hidden or read-only since; a plan that names something the person cannot see; two at once; a run started in between; whether the plan and the row can part.
   Is there a set-up the server proposes, publishes and then cannot settle? Can `undo` say `possible` while imported records hold on to a type (ledger swept, counts missing)?
5. **Settings and look**: a logo id of another workspace, of an attachment, of a removed file; `appName` with control characters.
6. **The table**: protected, keyed by tenant first, grants, restore class, the reason for `revision`; a restore to a point before the proposal, between publish and settle, and after settling; the removal of a project; the export.
7. **Previews** of each kind and a support session at all six procedures; the assistant's rule rows; what audit entries, events, logs and error reports hold.
8. **Hostile source info**: 10,000 items, deep nesting, `__proto__`, prototype keys as labels, time and memory of one `propose` at the limits (500 wishes, 1 MiB). A request must stay under about 2 s.
9. **Trials**: take out, one at a time, and see a test fail each time, then put back: the owner condition, the revision, the plan version, the order "rights before draft", the check of kind and type at settling, the visibility filter, the `logo` kind. A condition nothing holds gets a test.
10. No frozen clause changed, no line of `builder.ts` or `publishing.ts`, only single lines in the shared files.

**The other tracks.** Fetch `origin/claude/final-build-timps` and `origin/claude/final-build-timps2` if they exist and read how they use `savePlan`, `IntakeConflictError` and the kinds of runs; a clash goes under `For the chain session:`.

**autobuild/FABLE_OWED.md**: one row at the end of the table: `| TIMPC | TIMPCS08 | independent review of the set-up's role updates and settings (cases 53 to 58, and Q40.513 of TIMPCB), done on Opus at high | \`git log --oneline --grep '^TIMPCS'\`: <hashes> |`.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS08-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS08 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- Every finding is repaired with a test, or explained; a finding outside the track stands under `For the chain session:`
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` and `node autobuild/steps/timpc-checks.mjs owed` exit 0
- `pnpm test packages/server/test/intake packages/server/test/intake-setup packages/server/test/isolation/intake.test.ts` passes
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0, one after the other, run to their end, tenants pruned before each
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`
- The report has `Examined:` (the ten points), `Trials:`, `Findings:`, `For the chain session:`

## Out of scope

- New features; the taste of the code.

## Note for the reviewer

This step is itself the independent review: do not go through the ten points again. Read only the diff of its repairs, the cases it added and the row in `autobuild/FABLE_OWED.md`; for each finding, its test fails
without the repair. When the step changed no code, read only the report against the ten points.
