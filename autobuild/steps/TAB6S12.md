# TAB6S12 · Repair what the last readings found

## Outcome

What the further readings of the merge and of the kind `text` found, and what the reviews left open, is repaired or answered before the track is measured. When nothing was found this step is short: it says so and runs the full verify, which also covers what TAB6S07 and the last reviewers changed.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md
- `.tmp/fable/TAB6S10.md` (merge, rights, conflicts) and `.tmp/fable/TAB6S05b.md` (limits, the check before each mail, the way back, `experiments.texts.goals`), **if they are there**
- of autobuild/reports/TAB6S{10,05b,01b,04b,06,09b,07}*.md the lines `Found:`, `Flaky:`, `Not verified:`, `Plan changes needed:` and what a review named and did not repair (with grep); autobuild/FINDINGS.md, the lines of TAB6

## Owns

- every file TAB6 made or changed, for a repair with its case; a migration 4351 when a function or right has to change; autobuild/reports/{TAB6S10,TAB6S05b}.fable.md; docs/DECISIONS.md

## Do not change

- packages/server/test/experiments/text-cases/**, the files of TAB6S01b in text-stories/**, 4350_text_versions.sql; code of TAB2 and TAB3 beyond what the merge decided: a fault of theirs goes to autobuild/FINDINGS.md and into the report, unless a mail, a right or isolation is wrong now: then repair it with a case and say so

## What to do

1. For each finding: does it hold? Show it with a test that fails, repair the cause, keep the test. A MUST that holds is repaired here; a SHOULD that holds too, unless it is larger than this step: then it is a line in FINDINGS.md. One that does not hold gets its reason.
2. Copy each reading unchanged to autobuild/reports/<step>.fable.md. One that is not there: the report says so under `Fable:`, with the line of autobuild/FABLE_OWED.md that stands for it.
3. When a repair touched the job, the rules of a text or the mails, run KTB13 again.

## Done when

- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server/test/email packages/server/test/billing packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/jobs-texts.test.ts packages/server/test/isolation/experiments.test.ts packages/server-admin/test/tenant-access packages/server-admin/test/lifecycle` passes
- `KTB_STEP=TAB6S12 node tools/kpi/experiments.mjs --only KTB13 --gate` exits 0
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/findings.mjs --report` exit 0
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md)
- the report has `Verify:`, `Fable:`, `Repaired:` (each finding, the case that shows it) and `Not repaired:` (each with its reason)

## For the reviewer

Take each finding of the two readings yourself: is the repair at the cause, would its case fail without it, and is a reason under `Not repaired:` true? A finding that was left out silently is a MUST. Did a repair change a right, a gate, or who gets a mail? Then judge it as if it were new.

## Out of scope

- New behaviour; documents (TAB6S08b).
