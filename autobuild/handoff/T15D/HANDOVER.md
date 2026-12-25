# T15D (document foundations): hand-over

Written 25 December 2026, 05:07 UTC. Branch `claude/final-build-t15d`, chain C. No pull request (order 675). Head of the closed work: `97517ace7`.

## Closed

- All 15 steps, T15DS01 to T15DS14 with T15DS08b, each with its gate; merges 1 to 4 of main, the last `a36d9255c` (main 2e056ed73), reviewed in `autobuild/archive/T15D/reports/T15Dmerge4.review.md`.
- Full `pnpm verify` on `e62ebe79c`: exit 0 in 3434 s, 106,757 passed, 0 failed, 63 skipped. This commit holds `countPostedDocuments` (for T15I and order 573).
- T15DS13 (acceptance) on `97517ace7`: `autobuild/archive/T15D/reports/T15DS13.md`; test:e2e and test:a11y pass.
- Ruled by the chain session (24 and 25 December): K1, 0 leaks in 3,877 cases, 372 s of 240 s, and K2, 23,857 of 23,857, 126 s of 100 s, are "NOT MET ON TIME"; complete runs passed, no limit raised, nothing skipped. K3 and K6 over the start: accepted as the T15DS13 report puts them.

## Open, in this order

1. T15DS14 is closed (15 of 15).
2. The run is archived in `autobuild/archive/T15D/`.
3. Merge 5 (main 8bd90d915) is in, commit 79e7935b7, reviewed in `autobuild/archive/T15D/reports/T15Dmerge5.review.md` (approved). For a later merge of main, `resolve-merge5.py` shows how each file was settled.
4. Merge 5 has a full `pnpm verify`: exit 0 in 3987 s, 113,237 passed, 0 failed, 63 skipped, on `8c0780441`. Merge 6 (main 3709b473e, `e6c219349`) and main 9d38f8b31 (`6fe13bb98`) are in: types, lint, check, both restore rehearsals and the 22 restore files (210 tests) pass; this track's tables need no entry in `restore/versions.ts`. Its review was running at 07:15 UTC (`autobuild/archive/T15D/reports/T15Dmerge6.review.md`).
   Left: that review, then `pnpm test:e2e` (floor 199), the KPIs K1 to K7, KD1, KD2 and the suites of the packages this track changed, on the head; push. Known tests that fail now and then and are not this track's (name them, do not repair): request-path.test.ts "a locked tenant answers 402", isolation/print.test.ts case 8, prune-test-tenants, db snapshot, storage-default afterAll, inbox/ai/kpi KINB9, inbox/send/window KINB5, ads-wire-tiktok createAdGroup, runtime feed "backs off 30, 60, 120", isolation/schedule "TSCH attack 10", isolation/reports cases 3 and 4, isolation/knowledge-playbooks attacks 9 and 10, tools/backup run, intake/decide/speed, signin-second-factor, billing-policies; no run past midnight UTC.
   Done since by chain F (25 December, branch `claude/final-build-t15d-f`, this file's track goes on there): the review of merge 6 is in (approved). Merge 7 (main dc560ea14) is `78f24dd26`; its review goes to `autobuild/archive/T15D/reports/T15Dmerge7.review.md`, its full `pnpm verify` runs on that commit.
   After it: `pnpm test:e2e`, K1 to K7, KD1, KD2 and `pnpm accept:run --only` for the suites of this track, then push and tell chain F's chain session "reviewed and pushed", later "ready" with the `Deploy:` line. No pull request before it says so.
   Chain F's bundle 2 (`claude/chain-f-bundle-2`) comes into main next and conflicts with this track. How it is settled: `records/src/index.ts` and `store/history.ts` keep both sides; `store/links.ts` takes the bundle's `cascade` line (`target.cascade`) and this track's rest of `planOf`, which prunes for both; `restore/swap.ts` keeps the bundle's `guardsChanged` (live against snapshot, under the lock) and this track's `lockedGuardPrints` and `guardTableRewound` (before against after). The merge lines of frozen contracts that name a parent main has used become record lines, as at merges 5 and 7. `export-columns.ts` gets the five tables of this track (every column; none is a secret). The automatic deletion asks `countPostedDocuments` (step S4 of `autobuild/reports/chain-f-lifecycle-1.md`): cancelled `posted_documents`, a hold.
   Not solved by it, before the first document is posted (T15I): a deletion by staff's hand still removes posted documents and their files (`RETAINED_ON_DELETION` is empty; an entry needs a wider `kind` check of `platform.retained_archives`, and the files need a copy of their own).
5. **Ready** to the chain session, with the head and the `Deploy:` line of `autobuild/archive/T15D/reports/T15DS13.md`. After that, no push and no merge until it writes "at the head, merge main".

## State of 25 December 2026, 18:15 UTC

- Closed on dc560ea14: readings in `autobuild/archive/T15D/reports/T15DS13.md`, last section. No push after this until bundle 2 is in main.
- Bundle 2 is pull request 265. The chain session names its merge; only then merge main, with S4 (the posted-documents check of the automatic deletion) and the export lines, have the joined part reviewed, one full verify, report "ready". No pull request before the chain session says so.
- S4 stands on a local trial merge (never pushed). S5a and S5b (`S5.brief.md`) follow as a pull request of their own; S5a also gives findings R22c-1 to R22c-3 a case each, makes a deletion by hand ask about posted documents, stops a deletion when anything is missing, tells staff the reason and never leaves an account half deleted. T15I may switch on posting only when S5a runs on every server.
- One PostgreSQL serves all worktrees of a container: drop and rebuild the test databases before testing a worktree with other migrations.
