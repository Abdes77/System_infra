# TAB4S09b · Documents

## Outcome

Whoever makes a new kind of test knows how to let the AI propose for it; whoever runs the platform knows what the AI may spend, how to switch it off and what a waiting proposal is; the chain knows what is left. No code changes, so there is no full `pnpm verify` here: that of TAB4S09a covers the code, and the document checks cover this step.

## Read

- autobuild/steps/TAB4-common.md; autobuild/reports/TAB4S09a.md and the lines `For later steps:`, `Settled details:`, `Menu entry wanted:`, `Merged by hand:`, `Not verified:` of autobuild/reports/TAB4*.md
- docs/ARCHITECTURE.md and docs/HOWTO.md: the sections of the tracks TAB1, TAB2 and TAB3; docs/HUMAN_TODO.md: how an item is written
- the code named in what you write: every path, name and number is looked up, never remembered

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,BUILD_REPORT,HUMAN_TODO,DECISIONS,README}.md: added sections; no code, nothing under packages, apps or tools; not docs/OPEN_QUESTIONS.md, which only the chain session writes

## What is written

- docs/ARCHITECTURE.md, `## Tests of everything: the AI proposes (track TAB4)`: the way from facts to a test, the states, the two homes, the loop of its own and why there is no tenant job, the order of the money, the lock order, where the model's words end.
- docs/HOWTO.md, `## Let the AI propose tests for a kind`: the members of `Proposer` with a short example; that a tenant is taken from `read` alone; that `prepare` with one id makes one thing and answers its `ref` only, so what the kind adds stands behind the `ref` and never in the content; that `facts` and `amounts` answer from the content for a ref `proposal:<id>` and else from the thing behind the ref, and `facts` throws when the two differ in what a company pays or gets; `madeByStaff` for plans; **`past`: without it the AI cannot start the first test of a kind that has no ended test** (revenue that the platform measures apart: there `past` is never asked, the signups count), what it must measure, that it never goes into the kind's `goals`, in which bounds, what each unusable answer leads to, that one ended test ends its use, and that it counts for the forecast only (TAB4S03d); no company's name in `subjects` or `current` of a platform kind; which tests to write.
- docs/HOWTO.md, one paragraph on the sentences of a result: a new outcome code, goal or unit needs its key and its case.
- docs/RUNBOOK.md, `## The AI proposes tests (track TAB4)`: both pages, switch it off, the amount, both alerts, a proposal marked `lost`, `unavailable` or `no_forecast` (no ended test and no usable past figures: the kind should give some; until then staff may start it), declining; **nothing is asked unless the staff worker runs (`pnpm worker:staff`, FLEET_TICKS not `off`) and has the model's key**, and how to see that it does.
- docs/HUMAN_TODO.md, item `43-4` with the track's name: the key, a running staff worker as a condition, and `pnpm ai:eval --task experiments.propose --live`, what it costs, what a good answer is (at least 90 %).
- **For docs/OPEN_QUESTIONS.md**, written in the report under `For the chain session:` as finished lines for part 43, each with its default: the 50 dollars a month and that tenants together get at most half; 20 % for the new version; the changed sentences about money (the default is the true wording). Nothing waits for an answer.
- docs/BUILD_REPORT.md, `## Final build, track TAB4`: requirements with their evidence, KPIs with values, what is not verified, the pages.
- docs/DECISIONS.md, our section: read it once; a decision that a report names and that is missing is added.

## Done when

- every heading above is there (the gate looks for them); only lines were added to existing documents, apart from a list or table that names the new part
- each command, path, procedure and table named exists: the report lists how it was checked
- no secret, no private detail; short sentences and common words, "OAuth" and "webhook" explained where they appear
- `pnpm test tools/checks` and `node tools/verify.mjs --only check` pass; the report has `Documents:`, `For the chain session:` (the lines for docs/OPEN_QUESTIONS.md; what TAB5, TAB6 and TWS6 must know, the signature of `past` first; what the merge into `main` has to keep; `minPassed` of the browser suite, which this track raises by its own tests; a menu entry that TUI01 still owes) and `Not verified:`

## Out of scope

- docs/REQUIREMENTS.md, autobuild/UI_DEFERRED.md, any code or test.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs names docs/ARCHITECTURE.md '## Tests of everything: the AI proposes (track TAB4)'`
- `node autobuild/steps/tab4-checks.mjs names docs/HOWTO.md '## Let the AI propose tests for a kind' 'madeByStaff'`
- `node autobuild/steps/tab4-checks.mjs names docs/RUNBOOK.md '## The AI proposes tests (track TAB4)' 'pnpm worker:staff'`
- `node autobuild/steps/tab4-checks.mjs names docs/HUMAN_TODO.md '43-4' 'pnpm ai:eval --task experiments.propose --live'`
- `node autobuild/steps/tab4-checks.mjs names docs/BUILD_REPORT.md '## Final build, track TAB4'`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'tenant kinds together use at most half of the month' '30 days of rest after a proposal that was too few' 'the AI is asked in a loop of its own' 'no job of a tenant asks the model' 'two more alert codes than the spec names' 'only a test that waits is closed after 30 days' 'at least 50 units in each version' 'no forecast counts as too_few' 'the proposal is asked before the first write of a start' 'without a value the AI gives the new version 20 %' 'proposals of a tenant never wait for a confirmation' 'the confirmation carries the amounts' 'the two pages of track TAB4 are built with their feature' 'so only staff can put version B into use' 'madeByStaff' 'section 17 of the requirements wins over design 5.4' 'past figures of a kind count for the forecast only'`
- `test -z "$(git status --porcelain -- packages apps tools e2e)" || { echo "code changed"; exit 1; }`
- `pnpm test tools/checks`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S09b 'Documents:' 'For the chain session:' 'Not verified:'`
