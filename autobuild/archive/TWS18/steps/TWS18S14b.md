# TWS18S14b · Repair what the second review of the door found

## Outcome

Every finding of TWS18S14 is answered: a MUST repaired, a SHOULD repaired or declined with a reason, a NOTE repaired or noted. Each repair has a case that was red before it. (Without a MUST or SHOULD the session takes this step out of the plan: PLAN_REVIEW.md, procedure 2.)

## Read

- autobuild/reports/TWS18S14.md; the files and lines the findings name; the lines `- TWS18S` at the end of docs/DECISIONS.md; autobuild/steps/TWS18-verify.md

## Owns

- packages/server/src/sites/door/**, packages/server/test/sites/door/**, packages/server/test/isolation/sites-door.test.ts, `ticket.ts` with its tests where it lies, tools/kpi/sites/kws9*, tools/kpi/test/kws9.test.ts, packages/db/test/door-marks.test.ts, docs/DECISIONS.md (end)
- a change to the table or a function: in packages/db/migrations/platform/4579_door_count_all.sql, which is on this branch only and in no hosted database (`create or replace`, the grants again by name; no third number exists for this track, so no new file; a local database that already applied it is made again the way the repository does it), never an edit of 4578, which other branches hold, with packages/db/src/{contract,platform-api}.ts as needed

## Do not change

- packages/server/test/sites/door/review-order41.test.ts and review.test.ts: the reviewers' probes are the specification. Your cases go into the other test files.

## Interfaces

1. In the order MUST, SHOULD, NOTE: put the report's probe into the tests, see it fail, repair the cause, see it pass. When it does not fail as described, say so with its output and repair nothing.
2. The door's contract in autobuild/SPEC.md is quoted in the specs of six other tracks. A repair that must change it says so in docs/DECISIONS.md and under `Deviations:`; additions are free.
3. Never by loosening: no higher limit, no smaller group or shorter load in KWS9, no removed case.
4. The report has a line for each finding: `TWS18-F<n>: repaired <how, and the test file>`, `TWS18-F<n>: declined <why>` or `TWS18-F<n>: noted <where>`.

## Done when

- `node autobuild/steps/tws18-checks.mjs repaired TWS18S14 TWS18S14b`, `ticket` and `kept` (same file) exit 0.
- `pnpm test packages/server/test/sites/door`, `pnpm test packages/server/test/isolation/sites-door.test.ts` and `pnpm test packages/db/test/door-marks.test.ts` pass; `node tools/kpi/sites.mjs --only KWS9 --gate --load-minutes 1` exits 0 (a trial; the whole measurement is the acceptance's, unless a finding is about it).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.

## For the reviewer

You have seen none of the work. Read autobuild/reports/TWS18S14.md, then this step's changes as an attacker: is each finding closed at its cause, and does the repair open something new (P1 to P8 there)? Nothing else is yours here. Your review report has the line `Reviewed by: <fable or opus>, <effort>`, the model your environment names, and names any changed file under docs/contracts/ or `packages/*/test/contract/` by its full path.

## Out of scope

Improvements nobody reported, pictures, documents of TWS18S15.
