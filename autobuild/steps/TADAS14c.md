# TADAS14c · The last ten businesses, and KAD7

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

All twenty counted businesses and the five with photos are recorded, and at least nineteen of twenty get a complete plan with
nobody asked.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/test/ai-eval/ads-plan/: the reader and one business; the request files of your ten
- the lines `Not reached:` and `Repairs:` of autobuild/reports/TADAS14b.md

## Owns

- packages/server/test/ai-eval/ads-plan/recorded/**; tools/kpi/ads-planner.mjs (the reading of KAD7) and its test
- packages/server/src/advertising/planner/instruction.ts and a file of the track at the cause of a failure, with a test

## Do not change

- Before this step starts, `git ls-files packages/server/test/advertising/planner/cases/bad` must print files: a protect list with
  one missing path protects nothing.
- Every case and the judge.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- First the answers (16 to 25: counted 16 to 20 and the five with photos), as in TADAS14b: from the request file only, without
  packages/server/src/advertising/planner/{ask,check,assemble}.ts, Q41.1415 or the rules of `@erp/ads-text`; those are read only
  after the last answer is written. Only then the failures are looked at, at their cause; no answer is rewritten to pass. An
  answer whose request changed is written anew from the new request.
- The five with photos and forms must reach Meta, LinkedIn or TikTok and are reported apart.
- Beside the reading: answers are recorded; the live run 41-TADA-1 is the independent figure.

## Done when

- `node autobuild/steps/tada-checks.mjs proof KAD7` passes: at least 19 of 20
- `pnpm ai:eval --task ads.plan` passes
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS14c` passes, last of all your `save TADAS14c` (contract file,
  section 1); the report has `KAD7:`, `Repairs:`, `Changed answers:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The bad plans (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the history of the answers with the failures: was
anything made to pass? **Sample four answers of TADAS14b**, which had no review, against their requests: would a model say this,
is a first try suspiciously clean? Name what is wrong; do not rewrite an answer. Read three finished plans as the owner of the
business.
