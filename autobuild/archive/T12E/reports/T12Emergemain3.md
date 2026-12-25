STATUS: DONE

Merge of `origin/main` (4258035c0) into `claude/final-build-t12e-a`, resolved and staged, not committed.

Verify: exit 0 in 2140 s
E2E: exit 0, 190 passed, in 2209 s

Verify: 1,820 test files and 73,338 tests passed, 28 files and 56 tests skipped, none failed. Only this report was written after it. Before it, one after the other: `node tools/verify.mjs --only typecheck` (58 s), `--only lint` (6 s), `--only check` (106 s), each exit 0.

Red runs: none of the runs above. One command is red until the merge is committed: `node tools/checks/frozen.mjs --reviewed` reports two lines (`docs/DECISIONS.md` 7828, main's T14K merge line, and 8154, this merge's line) with "no merge commit holds ...". It reads merges from the history of HEAD. The hashes named were compared by hand with the parents of `286dce319` and with HEAD and `origin/main`: they are equal. Run it again after the commit.

## Conflicts

- `autobuild/kpi.json`: main's, with K1, K2, K4 and K6 of this track (commit of 23 December 19:32; main's are of 02:12).
- `docs/acceptance/suites.json`: for each suite the entry with the later time, plus `sso:takeover`, `sso:library-facts` and `scim:server`. From this track: `test:e2e`, `test:a11y`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `kpi:k6`; from main: `check:selftest`.
- `tools/accept/suites.json`: main did not change it; it is this track's. `node tools/accept/run.mjs --floor`: ok.
- `docs/ARCHITECTURE.md`: main's two `money.packs` rows, then this track's `signin` rows. The `signin.policy` row is this track's (main's was unchanged from the base).
- `docs/DECISIONS.md`: main's lines, then this track's section, then a new section for this merge.
- `packages/db/src/schema/tenant.ts`, `packages/db/test/client-role.extras.json`: main's table, then this track's ten.
- `packages/db/test/tenant-tables.test.ts`: counted from the merged manifest: 55 restore, 53 keep (51 without the two change-feed tables), 2 counters, 3 transient, 3 guard.
- `tools/contract-frozen.json`: written again by `pnpm contract:record`.

A script compared every line of the 24 files both sides changed with the base and both sides. Nothing is lost or doubled except what is named here as changed on purpose. The other 235 files main changed are byte for byte main's.

## Other commands

- `pnpm install`: ok. `erp_test` dropped, `pnpm db:setup`: ok. `pnpm db:migrate`: 1420 applied to `erp_dev`, then 0.
- `node tools/checks/findings.mjs --report --write` and `pnpm api:openapi`: no change.
- `node tools/checks/frozen.mjs`: 53 files match.
- Main's checks asked nothing new of this track. Main's sliced walks over every procedure take this track's procedures by themselves. No test, limit or check was changed; `packages/db/test/contract/sql-isolation.test.ts` was not touched.

## Frozen files changed

- `docs/contracts/tenancy.md`: both sides changed it, in different clauses (this track §1.3 and §6, main §1.4); merged by git without a conflict, with a merge line in `docs/DECISIONS.md`.
- This track's merge line of the second merge for the same file (3dc24e84...) is a change record now, with review `T12Emergemain2.review.md`: main's T14K line names the same second hash, and a hash can be a merge parent once. The second merge did the same with the lines of the first.

## The document correction

`docs/THREAT_MODEL.md`: "Staff can give the role back" is gone. `packages/server-admin/src` was searched: no procedure writes `tenant.user_roles` for a member. The point now says that staff can only publish `manageMembers` onto a role a member already holds. That this is possible was read in the code (`tenantConfig` runs the builder's handlers, and `publishCheck` does not hold staff to the delegation rule); it was not tried. The line T12ES19 had added beside it said the same and was folded into this point. `docs/RUNBOOK.md` already said it this way and is unchanged.

## For a reviewer

1. `kpi:k1` stands in `docs/acceptance/suites.json` as `fail` (240.1 s of 240 s, 0 leaks), because this track's run is newer than main's pass (235.4 s). `autobuild/kpi.json` shows K1 as passed, since that reading has no time limit. Main adds isolation cases for `money.packs`, so the suite will not get faster. K1, K2, K4 and K6 were not measured again on the merged tree; the K1 counts (tables 115, procedures 258) are without T14K's.
2. The change of the 3dc24e84 line in `docs/DECISIONS.md` (merge line to change record).
3. In the full verify some isolation cases outside this track took 4.4 to 4.9 s, near the 5 s default limit if they have no limit of their own (not checked): `packages/server/test/isolation/part-03.test.ts` attacks 7 and 8, `packages/server/test/isolation/inbox.test.ts` attack 4.
4. No code of this track changed in this merge.

Deviations: none. Rule 14: nothing generic was built, so no package was searched.
