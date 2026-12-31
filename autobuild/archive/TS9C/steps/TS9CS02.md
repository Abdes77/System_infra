# TS9CS02 · TS9B merged: the later briefs against the merged code

## Outcome

TS9B is in this branch beside TS9A, and every brief after this step names files, functions, signatures and commands that exist. Those briefs were written while TS9B had 8 of its 19 steps in code: what they
say of its later steps comes from its briefs. What needed TS9A alone is built (TS9CS01, TS9CS05a) and not your subject, except that the merge left it standing.

**You do not merge or repair.** The session that runs the build merged TS9B (its own head, or `main` when that holds it), had what the merge broke repaired and ran the full `pnpm verify` green on the merged tree before it started you. If `autobuild/archive/TS9A` or `autobuild/archive/TS9B` is missing, the merge is not there: report
`STATUS: BLOCKED` with that one sentence, change nothing.

**You cannot edit the briefs in place.** The gate takes back every change in `autobuild/plan.json` and `autobuild/steps/`. You write corrected copies as part of your report; the
running session puts them in place after this step.

## Read

- autobuild/steps/TS9C-common.md, the briefs TS9CS03, TS9CS04, TS9CS05b, TS9CS06 to TS9CS12, autobuild/plan.json (the `checks` of those steps); `Deviations:` and `Plan changes needed:` in autobuild/reports/TS9CS05a.md
- autobuild/SPEC.md, "Requirements" (what must stay required)
- autobuild/archive/TS9B/steps/TS9B-common.md sections 2 and 3; `Deviations:` in autobuild/archive/TS9B/reports/TS9BS*.md (grep, do not read them whole); "For the chain session" in TS9BS19.md
- the code each brief names

## Owns

- autobuild/reports/TS9CS02.md and the folder autobuild/reports/TS9CS02-briefs/ (it is part of your report; rule 11 allows it for this step)

## What to compare, for each later brief: every path, name, signature, command and check. Among them:

1. The work of TS9CS01 and TS9CS05a after the merge: `git diff $(git log -1 --format=%H -E --grep='^TS9CS05a: ') HEAD -- packages/print packages/server/src/print packages/server/src/reports packages/server/src/reporting-as-of.ts packages/server/src/procedures/csv.ts tools/db`. Anything another track changed there that a later brief relies on.
2. `accessFor` and `storeDeps` in packages/server/src/context.ts after TS9BS10: does `storeDeps` now hold `rollups` or `explainTotals` for a request? The CSV export copies them onto its store (harmless: it asks no totals), the report export must get `rollups` only by TS9CS05b and `explainTotals` never. `storeDeps.policy` and `MemberAccess.policy` must still be one object, the effective policy.
3. Where the store decides on stored totals (`packages/records/src/store/rollup/store-totals.ts` in TS9B's brief), the members `rollups` and `explainTotals`, how `thenBy` is kept live (`unknownMembers: q.thenBy !== undefined` in `totalsWithRollups`, whose `groupKeys` hold it already), the name of the helper that refuses computed fields, `answerFromRollup` with `key2`.
4. The wording of docs/contracts/permissions.md §3.2 and §5.2 and docs/contracts/records.md §6.7. TS9CS04 changes the sentence "A query with `thenBy` is always computed on the records." and TS9CS05b adds one beside each promise of 120 seconds: are these sentences still there, word for word, and does another one contradict what the two steps build (a sentence that jobs are always live, for example)?
5. `planTenant` and its option for small tests, the job names, the test files and helpers of TS9B a later brief wants to reuse.
6. `pnpm test:rollups`, `pnpm kpi:totals` with its parts, `TS9B_STEP`, the ids and the `detail` texts in autobuild/kpi.json, the shapes measured, the rollups the tool makes.
7. The staff lists: did TS9B add the group `totalsRollups` where TS9CS06 adds `reporting`?
8. Suites and limits in tools/accept/suites.json, and the times TS9B measured for `kpi:k1`, `kpi:k2`, `test:legacy`, `check:selftest`.
9. A store on a reporting handle (`readsCopy` in packages/records/src/store/computed.ts, TS9A) and `totalsWithRollups` (TS9B), written on two branches: does a stored or live total on the copy still read the fields' states in its own transaction, and use neither the totals memory nor the kept readiness? If not, it becomes the first item of TS9CS05b, with a test.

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
- the report has the section `Plan changes needed:`. It begins with this text, word for word, because the running session acts on it: "Do not rewrite the briefs. Read `Open:`, then put the reviewed copies in place and replan: `for f in autobuild/reports/TS9CS02-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *.md) cp $f autobuild/steps/;; esac; done; node autobuild/ab.mjs replan`". Then one line for each of TS9CS03, TS9CS04, TS9CS05b and TS9CS06 to TS9CS12 (`- TS9CS04: corrected: <what>` or `- TS9CS04: no change`), one for the common file, and `Compared:` (items 1 to 9 with what you found), `Open:`

## Out of scope

- Product code, the merge, building anything early.

## For the reviewer

Compare each copy with its original (`diff -u`): nothing required may be gone. Check items 2, 3, 4 and 9 yourself in the code. Correct the copies in place; do not touch autobuild/steps.
