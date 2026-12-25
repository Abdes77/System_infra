# TS9C hand-over (chain F, session_016RdqYmDy139R2AT6WUSycZ, 25 December 2026, 20:45 UTC)

**State.** All 16 steps built and reviewed. The run is archived in `autobuild/archive/TS9C/`. Draft pull request 271 is open; it is NOT ready. The session stopped for the account's weekly limit (open again Thursday 31 December, 13:00 UTC).

**What ran on the merged tree** (merge of main 67c333883 = dcd8b47880, independently reviewed, no must finding: `autobuild/archive/TS9C/reports/TS9Cmergemain.review.md`):
- typecheck, lint, check and `frozen.mjs --reviewed`: green.
- Full `pnpm verify`: exit 1 after 5,610 s; 138,636 passed, 1 red (`packages/server-admin/test/fleet/alert-rules.test.ts`, TS9C-M2, a known file, alone green 3 of 3). It must run again and end with exit 0.
- `pnpm accept:run --only test:e2e`: was running at the stop. Its result, if it ended, is in `docs/acceptance/suites.json` (commit "TS9C: WIP, not reviewed: browser suite result") or in `.tmp/ts9c-close-e2e.log`; otherwise run it again.

**Next, in this order**
1. `git fetch origin main`. Main conflicts with the branch again (documents, `packages/api-contract-admin/test/contract.test.ts`, `docs/acceptance/k3-vs-base.json`, `tools/contract-frozen.json`), so GitHub starts no checks on 271. COORDINATION.md section 3: merge main only when the chain session says the track is at the head, or gives another moment. It was told so and asked; after the reset main will be far ahead, so ask it whether to merge before the closing runs.
2. After any merge: `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm contract:record` (a hash can be a merge parent once: else an ordinary record line, as for 936dd37b), import order of `packages/server-admin/src/procedures/index.ts`, an independent review of the merge (Opus at high).
3. `pnpm accept:run --only test:legacy,test:rollups,test:replica,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k5,kpi:k6,kpi:k7`; a suite over its limit is run directly to its end. `pnpm kpi:totals --exactness --gate`.
4. `node tools/checks/report.mjs` is red until the first `test:legacy` row of `docs/BUILD_REPORT.md` agrees with `docs/acceptance/suites.json`: insert a row with the present result above the first row of each id that differs.
5. Full `pnpm verify` with nothing beside it: exit 0. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`.
6. Put the new readings into the text of pull request 271, take its first paragraph out, mark it ready (`gh api -X POST repos/abdes77/system_infra/pulls/271/ccr/ready_for_review`), send the chain session one message "ready" (number, head, `Deploy: nothing`, at most six lines, the reading of deleted files, which printed nothing), then wait for the lane. Never merge.
7. On "merged": delete the check-in `trig_014ik9MwEc2bBGB2YLQ7yXW7`.

**Rules in force.** Fable is done for this track (TS9CS09), no further reading. Nothing goes online, nobody is asked anything.

**Open findings:** TS9C-R1 to R9, TS9C-11-1, TS9C-11-2, TS9C-M1, TS9C-M2 (`autobuild/FINDINGS.md`).

Delete this folder with the last commit before "ready".
