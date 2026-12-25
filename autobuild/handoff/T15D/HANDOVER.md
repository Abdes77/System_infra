# T15D (document foundations): hand-over

Written 25 December 2026, 05:07 UTC. Branch `claude/final-build-t15d`, chain C. No pull request (order 675). Head of the closed work: `97517ace7`.

## Closed

- 14 of 15 steps, T15DS01 to T15DS13 with T15DS08b, each with its gate; merges 1 to 4 of main, the last `a36d9255c` (main 2e056ed73), reviewed in `autobuild/reports/T15Dmerge4.review.md`.
- Full `pnpm verify` on `e62ebe79c`: exit 0 in 3434 s, 106,757 passed, 0 failed, 63 skipped. This commit holds `countPostedDocuments` (for T15I and order 573).
- T15DS13 (acceptance) on `97517ace7`: `autobuild/reports/T15DS13.md`; test:e2e and test:a11y pass.
- Ruled by the chain session (24 and 25 December): K1, 0 leaks in 3,877 cases, 372 s of 240 s, and K2, 23,857 of 23,857, 126 s of 100 s, are "NOT MET ON TIME"; complete runs passed, no limit raised, nothing skipped. K3 and K6 over the start: accepted as the T15DS13 report puts them.

## Open, in this order

1. **T15DS14** (documents only): its builder was running at the time of writing; its brief is `autobuild/steps/T15DS14.md`. Next command, once its report exists: `node autobuild/ab.mjs gate --wait 540` (again while it answers `running`), then the review it prints. If no report exists, `node autobuild/ab.mjs next` prints the agent to start. Later than the brief: `RETAINED_ON_DELETION` for this track's tables is T15I's (T15IS17); nothing calls `countPostedDocuments` yet (order 573); a rollback does not re-check section 4 of the guards (runbook).
2. **Archive** the run to `autobuild/archive/T15D/`, delete `autobuild/specs/T15D/`, repoint links (CHAIN.md step 6, CHAIN_C.md differences 6 and 9).
3. **Merge main** (at writing d4c2ca2bc, 199 commits past 2e056ed73). Rehearsed on that commit: 23 conflicts, types and lint pass, `pnpm check` red only in `frozen` until the lines below are written. No test was run on it.
   - `git -c rerere.enabled=false -c merge.renames=false -c merge.directoryRenames=false merge --no-ff --no-commit origin/main`, then `python3 autobuild/handoff/T15D/resolve-merge5.py` from the root. It stops at any place main changed since; settle that by meaning.
   - Both sides made `isolation/part-15.test.ts` and `matrix/part-15.test.ts`: main's keep the name, this track's become `part-15-documents.test.ts`; name them so in the documents T15DS14 wrote.
   - `pnpm install --frozen-lockfile`, `pnpm api:openapi`, `pnpm contract:record`: two merge lines for `docs/DECISIONS.md` (records.md, tenancy.md). The older T15D line of tenancy.md (`f8a7c70f…`) uses the same parent as main's (`3c8c2417…`): make it a change record (clause, reason, review) if the check asks.
   - An independent review of the merge; look at `packages/records/src/store/list.ts` (main's new list query, cursors with microseconds) over the typed document tables.
4. On the merged tree, with `erp_test` built anew: `pnpm verify`, `pnpm test:e2e`, the KPIs K1 to K7, KD1, KD2; push. Known tests that fail now and then and are not this track's (name them, do not repair): request-path.test.ts "a locked tenant answers 402", isolation/print.test.ts case 8, prune-test-tenants, db snapshot, storage-default afterAll, inbox/ai/kpi KINB9, inbox/send/window KINB5, ads-wire-tiktok createAdGroup, runtime feed "backs off 30, 60, 120", isolation/schedule "TSCH attack 10", isolation/reports cases 3 and 4, isolation/knowledge-playbooks attacks 9 and 10, tools/backup run, intake/decide/speed, signin-second-factor, billing-policies; no run past midnight UTC.
5. **Ready** to the chain session, with the head and the `Deploy:` line of `autobuild/reports/T15DS13.md`. After that, no push and no merge until it writes "at the head, merge main".
