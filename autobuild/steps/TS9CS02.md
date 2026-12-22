# TS9CS02 · Main with TS9A and TS9B: the later briefs against the merged code

## Outcome

TS9A and TS9B are in this branch, and every later brief of this track names files, functions, signatures and commands that exist. The later briefs were written while
TS9A had 6 of 9 steps and TS9B 1 of 19: what they say about those tracks comes from their code of that day and from TS9B's briefs.

**You do not merge or repair.** The session that runs the build merged `main`, had what the merge broke repaired and ran the full `pnpm verify` green on the merged tree before it started you. If `autobuild/archive/TS9A` or `autobuild/archive/TS9B` is missing, the merge is not there: report
`STATUS: BLOCKED` with that one sentence, change nothing.

**You cannot edit the briefs in place.** The gate takes back every change in `autobuild/plan.json` and `autobuild/steps/`. You write corrected copies as part of your report; the
running session puts them in place after this step.

## Read

- autobuild/steps/TS9C-common.md, autobuild/steps/TS9CS03.md to TS9CS12.md, autobuild/plan.json (the `checks` of those steps)
- autobuild/SPEC.md, "Requirements" (what must stay required)
- autobuild/archive/TS9B/steps/TS9B-common.md sections 2 and 3; `Deviations:` in autobuild/archive/TS9B/reports/TS9BS*.md and autobuild/archive/TS9A/reports/TS9AS*.md (grep, do not read them whole); "For the chain session" in TS9BS19.md
- the code each brief names

## Owns

- autobuild/reports/TS9CS02.md and the folder autobuild/reports/TS9CS02-briefs/ (it is part of your report; rule 11 allows it for this step)

## What to compare, for each later brief: every path, name, signature, command and check. Among them:

1. `getTenantDb(id, undefined, { copy: 'reporting' })`, `tx.source`, `tx.asOf`, `reportingState`, `setReportingProbeForTests`, `reportingStandInEnv`, `endReportingPools`; `trackingAsOf` in packages/server/src/procedures/csv.ts.
2. `MemberAccess.storeDeps` in packages/server/src/context.ts. TS9A made it before `accessFor` applied `effectivePolicy`: after the merge **`MemberAccess.policy` must still be the effective policy**: `buildPrint` with its loader and the columns of the CSV export read it directly, while `createRecordStore` applies `effectivePolicy` itself. `storeDeps.policy` should be the same object. If either is not so, it becomes the first item of the brief of TS9CS05, with a test: a computed field over a hidden input, as a printed measure and as a CSV column.
3. Where the store decides on stored totals (`packages/records/src/store/rollup/store-totals.ts` in TS9B's brief), the members `rollups` and `explainTotals`, how `thenBy` is kept live today (`unknownMembers`), the name of the helper that refuses computed fields, `answerFromRollup` with `key2`.
4. What docs/contracts/permissions.md §3.2 and §5.2 and docs/contracts/records.md §6.7 now say. (a) The sentence on the age ("up to 120 seconds"): TS9CS05 changes it; put its exact present wording and place into that brief. (b) A sentence saying that a query with `thenBy` is always computed on the records: TS9CS04 then gets that file into "Owns", the clause and the record line (`pnpm contract:record`, docs/HOWTO.md "How to change a frozen contract"), and the file leaves its `protect`. (c) One saying it of every job: the same for TS9CS05.
5. `pnpm test:replica`: how tools/db/replica.mjs names its test file, what tools/db/replica.test.ts says of it, exit code 3; `planTenant` and its option for small tests, the job names, the test files and helpers of TS9B a later brief wants to reuse.
6. `pnpm test:rollups`, `pnpm kpi:totals` with its parts, `TS9B_STEP`, the ids and the `detail` texts in autobuild/kpi.json, the shapes measured, the rollups the tool makes.
7. The staff lists: did TS9B add the group `totalsRollups` where TS9CS06 adds `reporting`?
8. Suites and limits in tools/accept/suites.json, and the times TS9B measured for `kpi:k1`, `kpi:k2`, `test:legacy`, `check:selftest`.
9. The work of TS9CS01: do its files stand after the merge as that step left them (`git diff <its last commit> HEAD -- packages/print packages/server/src/print/locales`)?

## How to correct

- For a brief that needs a change: copy it to `autobuild/reports/TS9CS02-briefs/<same name>` and correct the copy. For a check or a `protect` list: a full corrected copy of plan.json in the same folder.
- Correct names, paths, commands and facts. **Do not change what is required:** no "Done when" item dropped or softened, no requirement, test tag, model or review removed. When TS9B already built a piece, the brief says "exists: use it" and keeps the proof.
- What cannot be corrected without changing a requirement goes under `Open:` with your proposal, and the brief keeps its text.
- Keep each brief under 140 lines.

## Done when

- both archive folders are there, and the gate's validation of plan and briefs with your copies put in passes. Rule 11 says never to run ab.mjs; this command only validates a copy in a temporary folder and is allowed here:

  ```
  t=$(mktemp -d) && mkdir $t/autobuild && cp autobuild/ab.mjs autobuild/plan.json $t/autobuild/ && cp -r autobuild/steps $t/autobuild/ && for f in autobuild/reports/TS9CS02-briefs/*; do case $f in */plan.json) cp $f $t/autobuild/;; *.md) cp $f $t/autobuild/steps/;; esac; done; node $t/autobuild/ab.mjs validate
  ```
- nothing outside `autobuild/reports/TS9CS02*` changed. A fault you see in the merged code is described under `Open:`
- the report has the section `Plan changes needed:`. It begins with this text, word for word, because the running session acts on it: "Do not rewrite the briefs. Read `Open:`, then put the reviewed copies in place and replan: `for f in autobuild/reports/TS9CS02-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *.md) cp $f autobuild/steps/;; esac; done; node autobuild/ab.mjs replan`". Then one line for each of TS9CS03 to TS9CS12 (`- TS9CS04: corrected: <what>` or `- TS9CS04: no change`), one for the common file, and `Compared:` (items 1 to 9 with what you found), `Open:`

## Out of scope

- Product code, the merge, building anything early.

## For the reviewer

Compare each copy with its original (`diff -u`): nothing required may be gone. Check items 2, 3 and 4 yourself in the code. Correct the copies in place; do not touch autobuild/steps.
