# TAB4M2 · On the merged code of track TAB2: compare, repair our side, prove

## Outcome

Everything this track built so far works on the code of track TAB2 (what is normal, the forecast, the reports) and of the `main` it is in, nothing is asked for a tenant whose account is not open, and it is written down which heads were merged and what of this plan has to change. The merges are done and committed; you merge nothing:

- c4d5f577a: TAB2 as it is in `main`, head 44bf6a0d121e5c384ce113961b9c397b1ea07009
- 631c1fa58: `main` at 6e466b920fdc1dc38af4974ce4b86b0b4cae14ca, with the closing of TAB2 and the work of other tracks

## Read

- autobuild/steps/TAB4-common.md
- **autobuild/reports/TAB4-merge-TAB2.md and autobuild/reports/TAB4-merge-main-1.md**: each conflict, what was kept, what was repaired
- docs/DECISIONS.md, in our section the lines `- TAB4 merge: TAB2 at …`, `- TAB4 merge of main at …` and `- TAB4: an account that is not open …`; the lines `For later steps` of autobuild/archive/TAB2/reports/TAB2S*.md that name TAB4, and in that folder the review that names the repair of the baseline
- packages/jobs/src/account.ts; packages/server-admin/src/experiments/propose/{tenants,runner}.ts and packages/server-admin/test/experiments/propose/tenants.test.ts

## Compare first

The briefs were checked against TAB2's head 15774e4fd before the merge (autobuild/PLAN_REVIEW.md, round 3), and again by reading after each of the two merges. The folders of the experiments of both servers and packages/experiment-rules are the same at 44bf6a0d1 and at 6e466b920; from 15774e4fd to 44bf6a0d1 only the comment of packages/server/src/experiments/tenant-tick.ts changed. This step looks for what was overlooked, and for what our own code makes of it.

Against what the briefs of this plan quote:

- packages/server-admin/src/experiments/report.ts: `reportOf(testId, { now?, db? }): Promise<TestReport>`, `reportAndFigures(testId, { now?, db? }): Promise<ToldFigures>`; baseline.ts: `baselineOf(kindKey, subject, { now, fallback?, goal? }): Promise<BaselineFigures>`; totals.ts: `putPlatformTotals(tx, input: PutTotals): Promise<void>`
- packages/server/src/experiments: `draftForecast(test, now, figuresOf): Promise<StoredForecast>`, `startForecast(test, now, figuresOf, waitMs?)`, `tenantReportOf(db, testId, now)`, `tenantReportAndFigures`, `tenantBaselineOf(db, kindKey, subject, opts)`, `putTenantTotals(db, actor, input: PutTotals): Promise<void>`; `TestReport` and `reportFrom` of reading.ts, `StoredFigures` and `storedReport` of stored-figures.ts
- `TestKind` of kinds.ts, in which this branch has changed `Proposer`

A name, parameter or member that differs goes into `Plan changes needed:` with the step it concerns, also when it is small. Nothing: `Plan changes needed: none`. Nobody but the track session changes a brief.

## The account that is not open

New in `main` (comment of `TENANT_TICK_STEPS` in packages/server/src/experiments/tenant-tick.ts): what acts for a tenant outside a request asks `accountOpen` of `@erp/jobs` itself. Our loop asks `tenant_runtime` alone, so it would ask the AI for a company that is unpaid or whose trial is over. Write it, in the form TAB3 gave its watch (`isAccountOpenNow` and `tenantPolicyNow` in packages/server/src/experiments/tenant-watch.ts, commit 22f932ed8 of claude/final-build-tab3-e-f-a, not merged here: read it with `git show`, import nothing of it):

- tenants.ts: `TenantNow` gets `isAccountOpen: boolean`, from `accountOpen({ status, stage })` with the `stage` of `platformApi('admin').billing_stage(tenantId)`, read anew each time, as the rest. `tenantNow` stays null for a tenant that is gone or not active.
- An account that is not open counts as switched off: `routeNow` answers null, so nothing written goes on and an answer that comes back meanwhile is saved as refused with `off` and its true cost; `askTenant` ends after the tidying, so nothing is entered, chosen, reserved or asked.
- The tidying goes on in every stage: it closes a lost question and its dollar, and later (TAB4S05c) declines what is 30 days old. It only ends things. A stage that cannot be read ends the turn, as any failed read does.
- Starting a tenant's test is not here: TAB4S05c.

## Owns

- `tenantNow`, `routeNow` and `askTenant` for the rule above, and its cases in tenants.test.ts
- What our own files need to stand on TAB2 and on `main`: under `propose/`, our procedures, our lines in shared lists, our tests. Nothing of TAB2 is changed; a fault there is `Findings:`, and `STATUS: BLOCKED` when you cannot go on.

## Done when

- the report has `TAB2 head: 44bf6a0d121e5c384ce113961b9c397b1ea07009`; `Condition: <that it is in main; a dropped review of TAB2 and who made up for it; which commit repaired the baseline and which review names it, each with its file>`; `Merged files: <each conflict of both merges and what was kept>`; `Merged by hand: <files of isolation, permissions or the guard among them, of both merges, or none>`; `Frozen: <full paths of merged contract files, or none>`
- no line of either side was lost: for each file of `Merged files:` compare it with both parents of its own merge (`git diff <merge>^1 <merge> -- <file>`, `<merge>^2`)
- tenants.test.ts, through `runProposalTick`: `restricted` and `shut` (rows of `platform.tenant_billing` with `past_due_since` 20 and 40 days before the database's now; the case first shows that `billing_stage` says so) stand in its table `ENDS`, so before the turn, while the figures are read and while the model is held; `past_due` is asked for as `ok` is; a lost question of a `shut` tenant is closed and its written one stays as it was; paid again, the next turn asks, and the written one goes on
- `node tools/checks/frozen.mjs --reviewed` exits 0: the merge lines and every review a record line names are here
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/db/test packages/experiment-rules` passes, our own suites among them
- `pnpm kpi:k1 --gate` exits 0: the repair of `revenue_entries` (f16dd8a2f) is in `main`. Red for a table of ours (`experiment_proposals`, `experiment_ai_use`, `experiment_ai_settings`): repair it here. Red for a table of TAB2: `STATUS: BLOCKED`, never an entry of your own
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

An independent review of two merges and of one rule about what is asked for a tenant: was a line of either side lost, is `Merged by hand:` complete for both, and is the evidence in `Condition:` true? Read the review of the repair yourself. Is there a way to a question for a tenant whose account is not open, and does anything it owes or ends stop?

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
