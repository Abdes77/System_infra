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
4. The full `pnpm verify` of merge 5 runs since 05:55 UTC on `8c0780441`. **One more merge of main is owed before "ready"**: main is 3709b473e since 05:37 UTC (chain C's bundle, pull request 226); conflicts: `restore/swap.ts` and `inbox/ai/kpi.test.ts` beside the documents, `kpi.json` and `suites.json`. It brings a rule that bites without a conflict: `packages/server-admin/src/restore/versions.ts` must know every restored tenant table with a `version` (`REMOVALS`, `EMPTY_FORMS`, `HARMLESS_KEYS`). This track's candidates: `rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` (kind `guard`) and `period_locks` (kind `keep`, never put back). Write the red test first. Then the restore's suites (`pnpm exec vitest run packages/server-admin/test/restore packages/server/test/isolation/tenant-restore.test.ts tools/tenant-restore`, no other vitest beside them), `pnpm rehearse:restore`, `pnpm rehearse:tenant-restore`. The browser floor is 199 now; every model caller goes through `packages/server/src/ai/allowance.ts`.
   Then, on that tree: typecheck, lint, check, the suites of the packages this track changed, both `--reviewed` checks, an independent review, `pnpm test:e2e`, the KPIs K1 to K7, KD1, KD2; push. Known tests that fail now and then and are not this track's (name them, do not repair): request-path.test.ts "a locked tenant answers 402", isolation/print.test.ts case 8, prune-test-tenants, db snapshot, storage-default afterAll, inbox/ai/kpi KINB9, inbox/send/window KINB5, ads-wire-tiktok createAdGroup, runtime feed "backs off 30, 60, 120", isolation/schedule "TSCH attack 10", isolation/reports cases 3 and 4, isolation/knowledge-playbooks attacks 9 and 10, tools/backup run, intake/decide/speed, signin-second-factor, billing-policies; no run past midnight UTC.
5. **Ready** to the chain session, with the head and the `Deploy:` line of `autobuild/archive/T15D/reports/T15DS13.md`. After that, no push and no merge until it writes "at the head, merge main".
