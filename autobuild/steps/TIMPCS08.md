# TIMPCS08 · The independent review

> **You did not see this work.** docs/REQUIREMENTS.md section 12 asks for a review by an agent that did not. If you built or reviewed an earlier step of this
> track, stop with `STATUS: BLOCKED`. The track does not merge without this step.

> **The required review on Fable is done** (31 December 2026, on S07b's head with its review's repairs, by reading only): `autobuild/reports/TIMPC.fable-review.md`, high 0, medium 0, low 3. You repair what it found and prove what reading cannot. Where this brief says "examine", its answer stands unless your trial contradicts it; do not go through the points a second time.

**Your work, in this order:**

1. Finding 1 (a done undo that does not say what it kept): repair it, a done undo without `counts.undo.kept` stands (D37). The expectation in `setup-revert.test.ts` that holds the opposite changes with it, with the reason in the report.
2. Finding 3 (source info joined before any cut): cap and tidy options per column where the info is read and compute the label keys once. A timing test at the limits (500 wishes, 1 MiB, 10,000 items, many choice fields on one column) shows it before and after; a request stays under about 2 s. What the cap leaves out is told as `more` tells it.
3. Finding 2 (records of another project, by hand or by API): it follows the design (P12, D37) and deletes nothing. No change; a line in docs/ARCHITECTURE.md where the set-up's way back is described, as a known limit.
4. The conditions without a test: a removed or not clean logo file; `ops` in a preview as other roles; each `intake.setup.*` call in a support session. Each test fails once its condition is taken out.
5. What the review did not examine: `intake-setup/match.ts` from about line 420, the restore of the new table, `__proto__` as a key in source info. Read them, try them, repair what is wrong.
6. Point 9's trials for the seven named conditions, and K1 and K2.
7. `builder.rollback` takes an optional `expectedVersion` since main 59e8382ee7 (merged here before this step): a colleague's publish between our answer and the call is then refused with `CONFLICT` `stale_base` instead of being undone unseen. Our way back sends it: `undo` in the answer of `intake.setup.get` (contract/intake/setup.ts, `undoOf` in setup-settle.ts) also gives the published version it was computed on whenever `next` is `rollback`, else null; the doc line on what a client does says to send it; `takeBack` in the tests sends it and looks again after a `stale_base`. A test: a colleague publishes in between, their change stays.
8. The clashes the review names go under `For the chain session:` as they are.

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

11. **The guard for names that are only ids** (TIMPCS07b): can it be passed, or does it hold back a real name?
12. **What a profile leaves out** (TIMPVW, its S05): a plan by a profile comes from the same `startPropose` and job `intake.propose`; its `open` then names tables (`type_unknown`) and columns (`column_unmatched`) left out on purpose. `wishesOf` must make no wish of them, and `open` must not be read as "not understood" anywhere in `intake.setup`.
    TIMPVW writes double names as options `<stage> (<pipeline>)`.
13. **How a load ends** (TIMPS, its S10b, `closeLoad` in packages/server/src/intake/report.ts, commit 003d051cbb): it writes `counts.objects` for every table and `batch_import_id` null once the rows of an ended load are settled. Compare it with `isStanding` in `setup-settle.ts`, for a load after a real restore too.

**The other tracks.** Fetch `origin/claude/final-build-timps`, `origin/claude/final-build-timps2-f`, `origin/claude/final-build-timpsc` and `origin/claude/final-build-timpvw` and read how they use `savePlan`, `IntakeConflictError` and the kinds of runs; a clash goes under `For the chain session:`.


## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- Lines for `docs/DECISIONS.md` go to the end of the section "## Final build, track TIMPC", which stands before "## Final build, track T15D"; never to the end of the file: every merge of main conflicts there.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` is GitHub's run** (board order 1031 of 29 December 2026): you start none. When everything of "Done when" holds, write the
  report with, alone on a line, `Verify: github`, and end. The build gate commits and pushes; GitHub runs static, all tests in 8 shards and the browser suite on that commit; the gate of the review passes only when every job is green.
- **After a red run** the failing part comes to a fresh agent. A failure this step caused is repaired by its cause, never by a loosened test.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- Every finding is repaired with a test, or explained; a finding outside the track stands under `For the chain session:`
- `node autobuild/steps/timpc-checks.mjs cases 53 54 55 56 57 58` exits 0
- `pnpm test packages/server/test/intake/` and `pnpm test packages/server/test/intake-setup packages/server/test/isolation/intake.test.ts` pass, one after the other, tenants pruned before (together they come near the gate's 900 s)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0, one after the other, run to their end, tenants pruned before each
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, last; the report says `Verify: github`
- The report has `Examined:` (the thirteen points), `Trials:`, `Findings:`, `For the chain session:`

## Out of scope

- New features; the taste of the code.

## Note for the reviewer

This step is itself the independent review: do not go through the points again. Read only the diff of its repairs and the cases it added; for each finding, its test fails
without the repair. When the step changed no code, read only the report against the points.
