# Hand-over of track T15I (invoices), chain A since 29 December 2026

Branch `claude/final-build-t15i-f` (chain C's `claude/final-build-t15i` stays as it is). Taken over on 25 December 2026. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`, `COORDINATION.md`, `CHAIN.md`, `CHAIN_C.md`. `autobuild/state.json` is the truth about the steps.

## Where the track stands

- **State of 29 December 2026, 14:50 UTC (chain A, branch `claude/final-build-t15i-f-a`; this paragraph counts where a later one differs).** Merge 8 (main 5067f0a71, with T15D's S5a) is in and reviewed (`autobuild/reports/T15Imerge8.review.md`), the briefs are corrected on it, and payments at a deletion are a step of their own, T15IS17b. T15IS09 is done and reviewed. **T15IS10 is built, not reviewed:** its work is `autobuild/side/wip-T15IS10.patch` until its gate commits it. Its gate asks for the one full verify of 06, 07, 09 and 10 (`node autobuild/steps/t15i-checks.mjs verify T15IS10`, then `wait`; its line goes into the report and any time-only line into DECISIONS), begun at 14:47. Then gate, review, and on with 12. In the ready message: C15I-1 is not on the board as a question.

- `state.json` says the steps; T15IS09 is built and its review comes next. **Merges 6 (main 67c333883) and 7 (main c235e15c7: T15D, TAS8) are in the branch (369b71d94) and independently reviewed, approved: `autobuild/reports/T15Imerge6.review.md`; its two findings are repaired in T15IS09.** The account's weekly limit resets on Thursday 31 December, 13:00 UTC. S5a of T15D is NOT in main at c235e15c7. a8666ee524 took an unbuilt draft along by mistake; the commit after it takes it out. A plan correction while a step is issued is only possible between two issues: pause FIRST, then gate. Merge 4 (350d17ba0) and merge 5 (e761fbe15: T15D's reviewed head 3e9fce74e with main dc560ea14) are made and independently reviewed (`autobuild/reports/T15Imerge4.review.md`, `T15Imerge5.review.md`). One full verify covers both; its result is a `- T15I merge 5 verify` line in `docs/DECISIONS.md`. When that line is missing, run it.
- Then `node autobuild/ab.mjs resume` and the loop: 06, 07, 09, 10, 12, 13, 15, 16, 16b, 17, 18, 19, 20. One full verify per group: {06, 07, 09, 10}, {12, 13, 15, 16}, {16b, 17}, 19.
- The reviews of 06, 09, 10, 12, 16b, 17 run on `fable` at `high` while the account is under 70 percent of its Fable week: the plan says opus, because naming fable there could put a builder on it; the orchestrator starts the printed review with that model by hand. Once done so, the step's FABLE_OWED row is marked done.
- After 16: the line `- T15I merge3:` and the K6 reading `T15IMAIN` (`autobuild/steps/NEEDS.md`).

## State of 30 December 2026, 14:35 UTC (counts before what stands above)

- **Done and reviewed: every step up to T15IS17** (25 of 30). T15IS16's whole verify: exit 0, 156,077 tests, on main b7b7de539b (merge 11). Reviews of 09, 10, 12, 16b and 17 on Fable are done (`autobuild/FABLE_OWED.md`); 17a and 17b still owe theirs. The Fable figure can be read: `list_events` of this session, kind `rate_limit_event`, scope 264d05e766ec (28 percent on 30 December, 13:00 UTC).
- **T15I repairs 1** (5b74ec5df0) reviewed with 16b; **repairs 2** (a part credit's base amounts, isolation cases) is to be reviewed with 17a.
- **Next:** T15IS17a (new, by chain A: a wrong version tells nobody that a document is posted), then T15IS17b (written ahead: `autobuild/side/t15i-T15IS17b.on-merge9.patch`) with the one whole verify of 16b, 17, 17a and 17b, then 18, 19, 20.
- Main has moved (bundles 13 to 16, the cut of the first load). Merge it once, **between two steps**, never twice in one open step (order 1162); a new K6 start reading and a new line `- T15I merge3:` with it (NEEDS.md). Keep the run files of other tracks (NEEDS.md says how).
- The whole verify: locally (`.tmp/v.sh`, 75 to 115 minutes) or GitHub's run on the draft pull request (order 1031; the report line `Verify: GitHub, every job green on <40 characters>`).
- Owner questions C15I-1 (language of an invoice) and C15I-2 (VAT left on a reversed invoice) stand in docs/OPEN_QUESTIONS.md with their defaults: name both in the ready message for the board.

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
