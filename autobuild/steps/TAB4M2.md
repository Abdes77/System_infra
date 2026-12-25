# TAB4M2 · On the merged code of track TAB2: compare, repair our side, prove

## Outcome

Everything this track built so far works on the code of track TAB2 (what is normal, the forecast, the reports), and it is written down which head was merged, why it was allowed, and what of this plan has to change. The merge itself is done: the track session made and committed it before this step was issued (autobuild/steps/TAB4-session.md, point 3), so you merge nothing.

## Read

- autobuild/steps/TAB4-common.md; autobuild/steps/TAB4-session.md, point 3
- **autobuild/reports/TAB4-merge-TAB2.md**: each conflict, what was kept, what was repaired; `git show --stat HEAD^{/^TAB4: merge}`
- docs/DECISIONS.md, the line `- TAB4 merge: TAB2 at …`; the review of TAB2's repair named there; the lines `For later steps` of autobuild/reports/TAB2S*.md (or autobuild/archive/TAB2/reports/) that name TAB4

## Compare first

The briefs were checked against TAB2's head 15774e4fd before the merge (autobuild/PLAN_REVIEW.md, round 3). This step looks for what changed since, and for what our own code makes of it.

Against what the briefs of this plan quote:

- packages/server-admin/src/experiments/report.ts: `reportOf(testId, { now?, db? }): Promise<TestReport>`, `reportAndFigures(testId, { now?, db? }): Promise<ToldFigures>`; baseline.ts: `baselineOf(kindKey, subject, { now, fallback?, goal? }): Promise<BaselineFigures>`; totals.ts: `putPlatformTotals(tx, input: PutTotals): Promise<void>`
- packages/server/src/experiments: `draftForecast(test, now, figuresOf): Promise<StoredForecast>`, `startForecast(test, now, figuresOf, waitMs?)`, `tenantReportOf(db, testId, now)`, `tenantReportAndFigures`, `tenantBaselineOf(db, kindKey, subject, opts)`, `putTenantTotals(db, actor, input: PutTotals): Promise<void>`; `TestReport` and `reportFrom` of reading.ts, `StoredFigures` and `storedReport` of stored-figures.ts
- `TestKind` of kinds.ts, in which this branch has changed `Proposer`

A name, parameter or member that differs goes into `Plan changes needed:` with the step it concerns, also when it is small. Nothing: `Plan changes needed: none`. Nobody but the track session changes a brief.

## Owns

- What our own files need to stand on TAB2: under `propose/`, our procedures, our lines in shared lists, our tests. Nothing of TAB2 is changed; a fault there is `Findings:`, and `STATUS: BLOCKED` when you cannot go on.

## Done when

- the report has `TAB2 head: <40 digits>`; `Condition: <all steps but acceptance done; a dropped review and who made up for it; which commit repaired the baseline and which review names it, each with its file>`; `Merged files: <each conflict and what was kept>`; `Merged by hand: <files of isolation, permissions or the guard among them, or none>`; `Frozen: <full paths of merged contract files, or none>`
- docs/DECISIONS.md, our section: that the head was taken before TAB2 is in `main`, and by which rule
- no line of either side was lost: for each file of `Merged files:` compare it with both parents (`git diff <merge>^1 <merge> -- <file>`, `<merge>^2`)
- `node tools/checks/frozen.mjs --reviewed` exits 0: the merge lines and every review a record line names are here
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/db/test packages/experiment-rules` passes, our own suites among them
- `pnpm kpi:k1 --gate` exits 0: the repair of `revenue_entries` (f16dd8a2f) is in the head 15774e4fd and in every later one. Red for a table of ours (`experiment_proposals`, `experiment_ai_use`, `experiment_ai_settings`): repair it here. Red for a table of TAB2: `STATUS: BLOCKED`, never an entry of your own
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of a merge that touches frozen contracts: was a line of either side lost, is `Merged by hand:` complete, and is the evidence in `Condition:` true? Read the review of the repair yourself.

## Out of scope

- Merging anything, using anything of TAB2, repairing TAB2, its acceptance run.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2`
- `pnpm db:migrate && { pnpm db:migrate --target test & a=$!; pnpm db:migrate --target split & b=$!; wait $a && wait $b; }`
- `node autobuild/steps/tab4-checks.mjs tests packages/server/test/experiments packages/server-admin/test/experiments packages/db/test packages/experiment-rules`
- `pnpm kpi:k1 --gate`
- `node tools/checks/frozen.mjs --reviewed`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4M2`
- `node autobuild/steps/tab4-checks.mjs report TAB4M2 'Rule 14:' 'For later steps:' 'Findings:' 'TAB2 head:' 'Condition:' 'Merged files:' 'Merged by hand:' 'Frozen:' 'Plan changes needed:'`
