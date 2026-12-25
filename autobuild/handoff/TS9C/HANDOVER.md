# TS9C hand-over (chain F, session_016RdqYmDy139R2AT6WUSycZ, 25 December 2026, 20:45 UTC)

**State.** All 16 steps built and reviewed. The run is archived in `autobuild/archive/TS9C/`. Draft pull request 271 is open; it is NOT ready. The session stopped for the account's weekly limit (open again Thursday 31 December, 13:00 UTC).

**What ran on the merged tree** (merge of main 67c333883 = dcd8b47880, independently reviewed, no must finding: `autobuild/archive/TS9C/reports/TS9Cmergemain.review.md`):
- typecheck, lint, check and `frozen.mjs --reviewed`: green.
- Full `pnpm verify`: exit 1 after 5,610 s; 138,636 passed, 1 red (`packages/server-admin/test/fleet/alert-rules.test.ts`, TS9C-M2, a known file, alone green 3 of 3). It must run again and end with exit 0.
- Browser suite passed (2,261 s). K1 0 leaks in 4,272 cases (run directly, exit 0; the suite itself ended on its 240 s), K2 pass, `test:rollups` pass, TS9B-KT2 0 differences in 5,129. `test:legacy` ended on its limit of 225 s. **`test:replica` is red: TS9C-M3** (main's `synchronous_commit=off`; cause proved, repair named there).
- Older note: `pnpm accept:run --only test:e2e` was running at the stop. Its result, if it ended, is in `docs/acceptance/suites.json` (commit "TS9C: WIP, not reviewed: browser suite result") or in `.tmp/ts9c-close-e2e.log`; otherwise run it again.

- Queued behind it, no agent needed: K1, K2, `test:rollups`, `test:replica`, `test:legacy`, TS9B-KT2. Their results, if they ended, are in the commit "TS9C: WIP, not reviewed: suites on the merged tree" (`docs/acceptance/suites.json`, `autobuild/kpi.json`, `docs/KPI_LOG.md`); logs `.tmp/ts9c-close-*.log`.

**Next, in this order** (the chain session's answer of 20:42 UTC: 271 lands right after the reset, behind 269; no further full verify on the old main; it joins the lane for us)
1. `git fetch origin main && git merge --no-edit origin/main` (the main of that hour). Conflicts: both sides in the shared documents, main's first; main's `autobuild/kpi.json`, `docs/acceptance/suites.json` and `k3-vs-base.json`; both groups in `packages/api-contract-admin/test/contract.test.ts` and `packages/server-admin/test/gate/gate.test.ts`.
2. `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm contract:record` (a hash can be a merge parent once: else an ordinary record line, as for 936dd37b), `npx biome check --write packages/server-admin/src/procedures/index.ts`.
3. One independent reading of the conflicted code (Opus at high), report `TS9Cmergemain2.review.md` in the archive.
4. Typecheck, lint, check, the tests of the packages the track changed, and `packages/server-admin/test/fleet/alert-rules.test.ts`: read its red of TS9C-M2 again there (its count of rules changes with pull request 270).
5. **Repair TS9C-M3** (a builder on Opus: `tools/db/replica.mjs` only, no test changed; then `pnpm test:replica` twice green and `tools/db/replica.test.ts`), reviewed with point 3. Then `pnpm accept:run --only test:rollups,test:replica,kpi:k1,kpi:k2` where a result is missing or older than the code. `node tools/checks/report.mjs` must say ok: above the first row of each id in `docs/BUILD_REPORT.md` that differs from `docs/acceptance/suites.json` or `autobuild/kpi.json`, insert a row with the present result (`test:legacy` differs since the merge).
6. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`; delete this folder; one push. GitHub's run on 271 is the full proof.
7. Put the new readings into the text of 271, take its first paragraph out when GitHub is green, mark it ready (`gh api -X POST repos/abdes77/system_infra/pulls/271/ccr/ready_for_review`), send the chain session "ready" (number, head, `Deploy: nothing`, at most six lines, the reading of deleted files). Never merge.
8. On "merged": delete the check-in `trig_014ik9MwEc2bBGB2YLQ7yXW7`.

**Rules in force.** Fable is done for this track (TS9CS09), no further reading. Nothing goes online, nobody is asked anything.

**Open findings:** TS9C-R1 to R9, TS9C-11-1, TS9C-11-2, TS9C-M1, TS9C-M2, TS9C-M3 (`autobuild/FINDINGS.md`).
