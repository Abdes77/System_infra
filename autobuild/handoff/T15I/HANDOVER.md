# Hand-over of track T15I (invoices), chain A since 29 December 2026

Branch `claude/final-build-t15i-f` (chain C's `claude/final-build-t15i` stays as it is). Taken over on 25 December 2026. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`, `COORDINATION.md`, `CHAIN.md`, `CHAIN_C.md`. `autobuild/state.json` is the truth about the steps.

## Where the track stands

- **State of 29 December 2026, 14:50 UTC (chain A, branch `claude/final-build-t15i-f-a`; this paragraph counts where a later one differs).** Merge 8 (main 5067f0a71, with T15D's S5a) is in and reviewed (`autobuild/reports/T15Imerge8.review.md`), the briefs are corrected on it, and payments at a deletion are a step of their own, T15IS17b. T15IS09 is done and reviewed. **T15IS10 is built, not reviewed:** its work is `autobuild/side/wip-T15IS10.patch` until its gate commits it. Its gate asks for the one full verify of 06, 07, 09 and 10 (`node autobuild/steps/t15i-checks.mjs verify T15IS10`, then `wait`; its line goes into the report and any time-only line into DECISIONS), begun at 14:47. Then gate, review, and on with 12. In the ready message: C15I-1 is not on the board as a question.

- `state.json` says the steps; T15IS09 is built and its review comes next. **Merges 6 (main 67c333883) and 7 (main c235e15c7: T15D, TAS8) are in the branch (369b71d94) and independently reviewed, approved: `autobuild/reports/T15Imerge6.review.md`; its two findings are repaired in T15IS09.** The account's weekly limit resets on Thursday 31 December, 13:00 UTC. S5a of T15D is NOT in main at c235e15c7. a8666ee524 took an unbuilt draft along by mistake; the commit after it takes it out. A plan correction while a step is issued is only possible between two issues: pause FIRST, then gate. Merge 4 (350d17ba0) and merge 5 (e761fbe15: T15D's reviewed head 3e9fce74e with main dc560ea14) are made and independently reviewed (`autobuild/reports/T15Imerge4.review.md`, `T15Imerge5.review.md`). One full verify covers both; its result is a `- T15I merge 5 verify` line in `docs/DECISIONS.md`. When that line is missing, run it.
- Then `node autobuild/ab.mjs resume` and the loop: 06, 07, 09, 10, 12, 13, 15, 16, 16b, 17, 18, 19, 20. One full verify per group: {06, 07, 09, 10}, {12, 13, 15, 16}, {16b, 17}, 19.
- The reviews of 06, 09, 10, 12, 16b, 17 run on `fable` at `high` while the account is under 70 percent of its Fable week: the plan says opus, because naming fable there could put a builder on it; the orchestrator starts the printed review with that model by hand. Once done so, the step's FABLE_OWED row is marked done.
- After 16: the line `- T15I merge3:` and the K6 reading `T15IMAIN` (`autobuild/steps/NEEDS.md`).

## State of 30 December 2026, 05:10 UTC (counts before what stands above)

- Done and reviewed: 09, 10, 12, 13, 15. **T15IS16 is built, reviewed and committed before its gate** (01980b64c2; `autobuild/reports/T15IS16.md` tells its red runs); it owes one whole verify. The review is `autobuild/side/T15IS16.review.md` and goes to `autobuild/reports/` after the build gate.
- In the branch: merge 9 (main 13d894911, reviewed by reading), T15U's repair of the needless recalc jobs, merge 10 (main 287ac68c80, d09d7607a; reviewed by reading, approved: `autobuild/reports/T15Imerge10.review.md`). A whole local verify on that head began at 05:08.
- **The gate also takes GitHub's run** (order 1031): the report line `Verify: GitHub, every job green on <40 characters>`; `t15i-checks.mjs verified` asks GitHub itself. It needs the track's draft pull request without a conflict with main (e7da8fba17 conflicts in documents only) and no pull request of the lane waiting for a machine.
- Then: `Verify:` line, `ab.mjs resume` + `next`, gate, the review report, gate, pause; the corrected briefs (`git apply autobuild/side/briefs.on-merge9.patch`), `replan`; the line `- T15I merge3:` and the K6 reading (`autobuild/steps/NEEDS.md`); `resume`.
- **Written ahead, no test run yet:** T15IS16b (`autobuild/side/t15i-T15IS16b.on-merge9.patch`), T15IS17 (`t15i-T15IS17.after-16b.patch`, `T15IS17.notes.md`), T15IS17b (`t15i-T15IS17b.on-merge9.patch`).
- To take from `claude/final-build-t15u-f-a` at the next boundary: 0d4c815bc6 (`invoicing-upgrade.test.ts`, `ensureFeatures`; red by chance on a fresh database) and, when T15U names it, the repair of `e2e/a11y/formulas.spec.ts` line 723 (red with our stored rule on `company.country`; the product is right). Until then GitHub's browser part is red on this branch.
- **For T15IS17 (chain A, order 1086, findings of T17O):** (1) permissions: the invoice's money fields and `product.unit_price` have no tag `financial`, so a role that hides amounts by that tag does not hide them and they reach a device for offline use. Decide by docs/REQUIREMENTS.md and permissions.md; if nothing says otherwise, tag them, with a case that such a role sees none of them and the independent review. (2) `invoicing-upgrade.test.ts`, `turn`: feature rows on a new database (T15U's 0d4c815bc6). (3) `packages/server/test/invoicing/settings.test.ts` mocks a module without the undo block of docs/HOWTO.md.
- **At closing:** main holds run files of other tracks at `autobuild/` (TUI02, TUI09, TUI08: plan, steps and so on). Our pull request must not delete them on main (review of merge 10, F1): compare `git diff --diff-filter=D origin/main...HEAD -- autobuild`, and tell chain A.
- For T15IS20: a form of main sends the default it shows, so `issue_date` goes as the UTC day unless the page sets the company's day (F4).
- Track T17O (chain C) builds on 01a, 01b, 04, 05c, 08, 11b and 14: tell chain A before one of them changes. Told on 30 December: what 16b and 17 add.

## Prepared drafts

`autobuild/side/drafts6/` (when it is there) holds the drafts moved onto merge 6, the attack repairs in their steps; else `autobuild/side/drafts5/` holds the drafts moved onto merge 5 (patch, lines, hand-back per step); a step not there has only its old draft in `autobuild/side/`. When `next` has issued the step as a build: `git apply --index --3way <patch> && git reset -q && cat <lines> >> docs/DECISIONS.md`, then start its builder: read the draft line by line against the brief, repair, do not write anew. Read `autobuild/side/side-PLAN-NOTES.handback.md` for the step first.

## Open points

- At the next merge of T15D (3188b09ed or later) or of main with it: take T15D's version of `packages/server/test/isolation/not-compared.test.ts`, not ours; it holds the guards' run-time statements word for word.

- Retention of posted documents at a deletion is T15D's (S4, S5a, S5b); T15I keeps only `invoicing_payments` (T15IS17). **T15I switches on posting for a workspace only when S5a is in main**: also in the `Deploy:` text.
- With chain F's bundle 2 in main every job names its `account` (packages/jobs/src/account.ts: waits, drops, records; none named = waits for an unpaid workspace). `invoicing.recalc` and every later job get theirs at the merge that brings it: recording or settling money already owed is `records`, sending or starting something new is not.
- The automatic deletion asking `countPostedDocuments` is chain F's (order 655): `packages/server-admin/src/lifecycle/auto.ts` is not touched here.
- Orders 637 and 659 (chain F, part 53): the reader of the ordinary tax takes what is LEFT of a credited line, not its first amount; whoever hands an amount to packages/tax (`CalcLine`, `NexusTotal`) does the same. T15I has no such reader yet; T15IS09 (prepared) keeps what a credit note takes from an invoice. T15IS16 names the function that answers it for a line, or says that none exists.
- 06 and 09 count hidden lines and refuse a formula that is only computed on read (`value_not_stored`, `value_not_ready`), by their author's tests; their reviewers try both. 08's reviewer asks what `calculate` and the job do with such a formula.
- **T15IS06 and 09:** decided on 25 December: an optional `expectedTotal` in the posting, so that no total is posted that the person did not see (notes, 06:30). The patch of 06 has it, tested by its author; look in `side-T15IS09.handback.md` for 09.
- 08: the review tries to lose a saved line (`side-PLAN-NOTES.handback.md`, 24 December 23:10).
- Two faults of the shared record store are written up in `autobuild/reports/record-store-list.finding.md` and are repaired by the chain's batch, not here.
- 06, 07, 09, 10 and 12 each owe a row in `autobuild/FABLE_OWED.md`.
- At closing: remove `autobuild/side/` and this directory; the ready message as `autobuild/CHAIN_C.md` says it, with the points in the notes.

## To go on from a fresh clone

1. Read this file, then the notes. `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
2. `node autobuild/ab.mjs status`. A step in `build` with `autobuild/side/wip-<ID>.patch`: apply that patch (`git apply --index --3way`, `git reset -q`) and start its builder again with the brief; its report counts only when it was written after the last change.
3. A step in `review`: run the review again whole.

## The machine

The database clusters on ports 5434, 5435 and 5436 and the worktrees in the scratchpad were made by this track and hold nothing that is not on the branch. Rebuild `erp_test` before a full verify (`reset-db.sh <checkout> <port>`).
