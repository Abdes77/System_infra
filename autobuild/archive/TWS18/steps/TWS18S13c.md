# TWS18S13c · KWS9 (e): what the door costs the sign-in, and one sure reading of it

## Outcome

It is known whether the door's statements really slow the sign-in (TWS18S13a read 1.060 for "code entered", interval 1.032 to 1.091, against a target of 1.05), what can be saved at the door has been saved, and one sure reading stands in the books, **met or missed**. This step does not have to end in "met"; it has to end in the truth.

## First: the work exists

`git apply --binary autobuild/failed/TWS18S13a.patch` brings the method, its tests, the decisions and autobuild/reports/TWS18S13a.md (skip a file that is already there with the same content). Leave that report as it is. Read it whole: the rule, the method, the proofs, how to run. Raw sign-in times of the counted run: autobuild/reports/TWS18S13a.signins.json.gz.

## Read

- autobuild/SPEC.md, Q45.1806 and KWS9 (e); autobuild/steps/TWS18S13a.md points 1 to 5 (they stay in force); autobuild/steps/TWS18-verify.md
- packages/server/src/sites/door/{index,table,counters}.ts; the three functions of the door in packages/db/src/platform-api.ts and migration 4578

## Owns

- tools/kpi/sites/kws9*, tools/kpi/test/kws9.test.ts; the reading in autobuild/kpi.json and docs/KPI_LOG.md through the command; docs/DECISIONS.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md (end); only for point 1: packages/server/src/sites/door/**, its tests, packages/db/src/platform-api.ts and platform migration 4579 (additive)

## Interfaces

1. **The door's cost.** From the raw times and short trials: how many statements and round trips a sending makes (four were counted), what each costs the database, and whether several counters can go in one call (a function of 4579 that counts all keys of a sending at once, granted like its sisters) with **no** change of what the door decides, of its order, of the frozen contract's rows without their record line, or of a test's expectation. Do it only when a trial shows that it matters; every door test,
   the isolation tests and autobuild/steps/tws18-checks.mjs `kept` stay green. Otherwise write why not.
2. **A judgement on the method**, before the run: in the turns without load the door's process does the same work without its table, because on the host it runs elsewhere. Say whether that is right for the target's words ("p95 of sign-in at most 1.05 times that without load"); print both readings, with and without it, if both can be had in one run.
3. **More turns**: enough that the interval reaches at most 0.025 by the report's own estimate (about 50 minutes of turns). The limit of the whole measurement may rise to 80 minutes; the unbroken ten minutes, the rate, the rule and the target stay.
4. **One counted run**, after points 1 to 3 stand in docs/DECISIONS.md. Its verdict is final here. A *missed* or *not measured* run must be **recorded as such** (a reading that is not a pass, never the old 0.887 / 0.951 of the first method, which must not stay as the current reading): in autobuild/kpi.json, docs/KPI_LOG.md, and, when it is not met, a line `KWS9 (e) missed:` with ratios, intervals, milliseconds and the machine in docs/BUILD_REPORT.md
   and a line in docs/HUMAN_TODO.md with the command that reads it on the hosted database.

"Running it", and nothing beside it: autobuild/steps/TWS18S13.md. No run is repeated until it passes.

## Done when

- `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd` exits 0 (a trial); `node autobuild/steps/tws18-checks.mjs tests tools/kpi/test/kws9.test.ts kws9.test.ts` passes.
- The report has a line starting with `KWS9 (e):` and going on with met, missed or not measured, both ratios and both intervals of the counted run; autobuild/kpi.json agrees with it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the door's tests and `pnpm test packages/server/test/isolation/sites-door.test.ts` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.
- docs/DECISIONS.md has lines `- TWS18S13c: ...` for points 1 to 4.

## For the reviewer

Is the verdict the one the numbers give? Was anything chosen after the numbers were seen? If the door was changed: the same decisions, order and rights as before, and a failure between the counters leaves no other state than before.

## Out of scope

The target, the sign-in itself, the other parts of KWS9.
