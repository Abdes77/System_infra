# Hand-over of track T15I (invoices), chain F

Branch `claude/final-build-t15i-f` (chain C's `claude/final-build-t15i` stays as it is). Taken over on 25 December 2026. Rules: `autobuild/CHAIN_F.md` on `claude/compassionate-lovelace-r7jxjf`, `COORDINATION.md`, `CHAIN.md`, `CHAIN_C.md`. `autobuild/state.json` is the truth about the steps.

## Where the track stands

- **Paused on 25 December 2026, 22:20 UTC, until Thursday 31 December, 13:00 UTC (weekly limit; chain F's word). To go on:** `node autobuild/ab.mjs resume`, `next`, and start the printed review of **T15IS09** again from the beginning (try 1; it stopped while reading: nothing judged, nothing changed, no test run). It reads `autobuild/side/T15IS09.review-notes.md` first: four things noticed but not proven, the faults to plant, what was not opened yet. `packages/i18n` left the protect lists of 09 and 10 by the orchestrator's plan correction 822b06400, not by the builder. Pause again before its gate, then send chain F's session the reviewed head of T15IS09 (T15N and T15U wait). Then put the check-in of minute 48 back to every hour (it was set to begin on 31 December, 13:48 UTC).

- `state.json` says the steps; T15IS09 is built and its review comes next. **Merges 6 (main 67c333883) and 7 (main c235e15c7: T15D, TAS8) are in the branch (369b71d94) and independently reviewed, approved: `autobuild/reports/T15Imerge6.review.md`; its two findings are repaired in T15IS09.** The account's weekly limit resets on Thursday 31 December, 13:00 UTC. S5a of T15D is NOT in main at c235e15c7. a8666ee524 took an unbuilt draft along by mistake; the commit after it takes it out. A plan correction while a step is issued is only possible between two issues: pause FIRST, then gate. Merge 4 (350d17ba0) and merge 5 (e761fbe15: T15D's reviewed head 3e9fce74e with main dc560ea14) are made and independently reviewed (`autobuild/reports/T15Imerge4.review.md`, `T15Imerge5.review.md`). One full verify covers both; its result is a `- T15I merge 5 verify` line in `docs/DECISIONS.md`. When that line is missing, run it.
- Then `node autobuild/ab.mjs resume` and the loop: 06, 07, 09, 10, 12, 13, 15, 16, 16b, 17, 18, 19, 20. One full verify per group: {06, 07, 09, 10}, {12, 13, 15, 16}, {16b, 17}, 19.
- The reviews of 06, 09, 10, 12, 16b, 17 run on `fable` at `high` while the account is under 70 percent of its Fable week: the plan says opus, because naming fable there could put a builder on it; the orchestrator starts the printed review with that model by hand. Once done so, the step's FABLE_OWED row is marked done.
- After 16: the line `- T15I merge3:` and the K6 reading `T15IMAIN` (`autobuild/steps/NEEDS.md`).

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
