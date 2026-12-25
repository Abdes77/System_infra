# TWS18S05b · Repair what the review of the door found

## Outcome

Every finding of TWS18S05 is answered: a MUST repaired, a SHOULD repaired or declined with a reason, a NOTE repaired or noted. Each repair has a case that was red before it. (Without a MUST or SHOULD the session takes this step out of the plan.)

## Read

- autobuild/reports/TWS18S05.md; the files and lines the findings name; the lines `- TWS18S0` at the end of docs/DECISIONS.md; autobuild/steps/TWS18-verify.md

## Owns

- packages/server/src/sites/door/**, packages/server/test/sites/door/**, packages/server/test/isolation/sites-door.test.ts, packages/site/src/client/ticket.ts with its test when it exists, tools/kpi/sites/kws9*, tools/kpi/test/kws9.test.ts, docs/DECISIONS.md (end)

## Do not change

- packages/server/test/sites/door/review.test.ts: the reviewer's probes are the specification. Your cases go into the other test files.

## Interfaces

1. In the order MUST, SHOULD, NOTE: put the report's probe into the tests, see it fail, repair the cause, see it pass. When it does not fail as described, say so with its output and repair nothing.
2. Order, answers and types of S01 and S02 are quoted in the specs of six other tracks. A repair that must change them says so in docs/DECISIONS.md and under `Deviations:`; additions are free.
3. Never by loosening: no higher limit, no smaller group in KWS9, no removed case.
4. The report has a line for each finding: `TWS18-F<n>: repaired <how, and the test file>`, `TWS18-F<n>: declined <why>` or `TWS18-F<n>: noted <where>`.

## Done when

- `node autobuild/steps/tws18-checks.mjs repaired` and `node autobuild/steps/tws18-checks.mjs ticket` exit 0.
- `pnpm test packages/server/test/sites/door` and `pnpm test packages/server/test/isolation/sites-door.test.ts` pass, and `KL_STEP=TWS18S05b node tools/kpi/sites.mjs --only KWS9 --gate` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.

## For the reviewer

You have seen none of the work. Read autobuild/reports/TWS18S05.md, then this step's changes to the door as an attacker: is each finding closed at its cause, and does the repair open something new (P1 to P9 there)? Nothing else is yours here. Your review report has the line `Reviewed by: <fable or opus>, <effort>`, the model your environment names.

## Out of scope

Improvements nobody reported, pictures, documents of TWS18S06.
