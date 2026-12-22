REVIEW: PASS

# T05: independent review of the fourth merge of main

Reviewed: merge commit 796adb78 (parents 85c4f8ab, T05 after its third-merge review, and
cd1543d2, main's merge of PR #74, track T11A), read with `git show --remerge-diff 796adb78`, and
the `- T05 fourth merge of main:` lines at the end of `docs/DECISIONS.md`. The reviewer did not
take part in the merge. No code, test or check was changed by this review.

Frozen files changed by the merge (full paths): `docs/contracts/tenancy.md`. The manifest
`tools/contract-frozen.json` also moves `packages/db/test/contract/write-path.test.ts` to main's
recorded hash (652181f9…, main's own record line, cleanly merged); `packages/db/test/contract/client-role.allow.json`
and `packages/server/test/contract/auth-routes.test.ts` keep T05's earlier recorded hashes.

## Findings

1. Frozen-contract bookkeeping (docs/HOWTO.md, "How to change a frozen contract"): correct.
   - `docs/contracts/tenancy.md` at the merge (9fd7667d…) is byte for byte the clean three-way
     merge (`git merge-file`, 0 conflicts) of T05's cb8f7cda… and main's 7f98873b… over the merge
     base a4b11da4 (1ccc94d9…); the lines it changes against T05's side are exactly main's
     changed lines (T11A §1.9, §5.1 and the rest of main's 15-line change). No T05 text changed.
   - The merge line `9fd7667d… | merge of: cb8f7cda…, 7f98873b…` is item 3's case: a real git
     merge whose two parents hold the file at two different recorded hashes, neither of which is
     a merge parent elsewhere.
   - The old merge line `cb8f7cda… | merge of: dd9eb88e…, 1ccc94d9…` would have made 1ccc94d9 a
     merge parent twice (main's T11A line 7f98873b… names it); it is now a change record of the
     same hash with clause, reason and review `autobuild/reports/T05S06.review.md`, which exists
     at `autobuild/archive/T05/reports/T05S06.review.md` and names `docs/contracts/tenancy.md`.
     The review field cannot name `T05-merge3.review.md` (the check's pattern is
     `autobuild/reports/<letters and digits>.review.md`), so the clause cites it in words; that
     report exists and names the file (it reviewed the §6.7 renumbering, the only text cb8f7cda
     added beyond T05S06's sentences). Same repair as the second and third merges and as T11A/T19A.
   - The three lines both sides carried (the 1ccc94d9… merge line, the c87a38a0… change line, the
     T19A note) are each present exactly once. Against both parents, the only line of either side
     missing from the merged `docs/DECISIONS.md` is the replaced cb8f7cda merge line; every line
     of main is kept.
   - `node tools/checks/frozen.mjs --reviewed` (after `git fetch --deepen=2000 origin`): ok.
2. Conflict resolutions: complete unions, nothing loosened.
   - `packages/api-contract/src/errors.ts`: `SIGNIN_REQUIRED` (403) and main's `AI_DECLINED`
     (422), `AI_UNAVAILABLE` (503), each with its schema and type; `openapi/v1.json` (clean
     merge) carries all three; `tools/checks/public-api.mjs` ok.
   - `packages/api-contract/test/contract.test.ts`: status map has all three; T05's
     `SIGNIN_REQUIRED` data case and main's AI data case both kept; the feature-key title is the
     union (main's `ai.route_eu` plus T05's `signin.methods`, `signin.policy`).
   - `packages/db/test/tenant-tables.test.ts`: 38 keep in all, 36 besides the feed's two (main
     37/35 plus `signin_policy`), 48 restore unchanged, T05's `signin_policy` keep assertion and
     main's assertions all kept.
   - `packages/server/src/testing.ts`: the test-plan filter leaves out both `signin.*` and
     `ai.route_eu`; comment is the union. `packages/server/test/billing/support.ts` (clean merge)
     also leaves out both.
   - `tools/accept/suites.json`: every suite of both sides present with identical fields; the
     only timeouts differing from main are `S097:kpi:k1` and `S099:kpi:k1` (270 -> 220 s);
     `kpi:k4` 340 and `kpi:k6` 220 are main's own values. Totals 11,735 s core (cap 12,600) and
     16,195 s with extras (cap 16,200); no cap raised, no suite dropped, no `minPassed` changed.
     220 s holds: K1 took 153.9 s here (4 CPUs), 1.43x headroom. The decision line's "137 s" was
     an earlier reading; the current one is logged in `docs/KPI_LOG.md`.
   - `docs/acceptance/suites.json` keeps main's entries and T05's four `signin:*` results re-run
     after the merge; `autobuild/FABLE_OWED.md` and `docs/KPI_LOG.md` keep both sides.
   - No file under `packages/server/src/auth`, `packages/server/src/middleware` or the
     permission code was hand-edited in the merge (remerge-diff lists only the ten files above);
     no migration number clashes (T05 0500–0503 platform, 0500 tenant; T11A 1121–1123 tenant).
3. Low, informational: `pnpm kpi:k1 --gate` rewrote `autobuild/kpi.json` K1 from the pre-merge
   reading (2,182 cases, 89 tables, 44 jobs) to the merged branch's (2,200 cases, 91 of 91
   tables, 199 of 199 procedures, 45 of 45 jobs, 0 leaks). Kept, with a matching
   `docs/KPI_LOG.md` row.

## Commands and results

- `git fetch --deepen=2000 origin`; `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52
  frozen files match the manifest and are reviewed", exit 0; without `--reviewed` exit 0.
- `node tools/checks/public-api.mjs`: ok, 8 paths, exit 0.
- `pnpm test packages/server/test/auth tools/accept packages/api-contract packages/db/test/tenant-tables.test.ts`:
  45 files, 536 tests passed, exit 0 (25.5 s).
- `pnpm kpi:k1 --gate`: exit 0, K1 0 leaks in 2,200 cases, 153.9 s.
- Full `pnpm verify` not run (as instructed).
