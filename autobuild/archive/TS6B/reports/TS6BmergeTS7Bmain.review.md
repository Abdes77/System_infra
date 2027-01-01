# Independent review: merges af3fe6ef2 (TS7B, b0c04a8bf) and 6a3dca297 (main, b069e2035) into TS6B

One test of this track fails on the merged tree. **Verdict: changes needed (F1).** The product code of both merges is right as it stands; F2 is a gap that must close before North America opens, F3 is main's own.

Verify: not run by this review. The order was to start no test, server or database, so everything below was read or computed from the sources. A full `pnpm verify` of the repaired tree is owed.

Reviewed: `git show --remerge-diff` of both merges, and the files both sides changed, taken from the merge inputs. Merge 2 has two bases (cc4631227 and aefcedae7) and was compared with both.

## Findings

### F1, high, blocks: two tests of the role list are red

- Where: `packages/db/test/hosts/roles.test.ts:48-52` and `packages/db/test/hosts/roles.slow.test.ts:192-199`, against `tools/db/lib.mjs:16`.
- Why: both ask that `DATABASE_ROLES` (`packages/db/src/hosts/roles.ts:33`) holds every role of `pnpm db:setup`. Main added `erp_finder_import` to that list (50a7e3bb0). The tests exist on this track only and the role on main only, so git joined them without a conflict and neither parent was red.
- Shown by importing both lists: `DATABASE_ROLES` has five names, the test expects six. The first file runs in `pnpm test`, so `pnpm verify` cannot pass. The second runs with `ERP_SLOW_TESTS=1`.
- `DATABASE_ROLES` is right and must stay: `docs/contracts/tenancy.md` 1.10 gives the role nothing on a tenant database. Adding it there would make an unneeded login role on every new tenant server.
- Repair: both tests name `erp_finder_import` as the one role of `pnpm db:setup` that a tenant database does without (with 1.10 as the reason) and also assert that `DATABASE_ROLES` does not hold it. Keep the comparison exact, so the next new role is noticed too. The comment at `roles.ts:32` should say so as well.

### F2, medium, does not block: the first OAuth hop opens a tenant database that its region may not serve

- Where: `packages/server/src/connectors/oauth/callback.ts`, `oauthForward`, the `readConnection(getTenantDb(row.tenantId), …)`; and the `catch` of the callback route in `packages/server/src/routes/oauth-callback.ts`.
- Why: main now reads the connection at hop 1 when the query has an `auth_code` (TikTok). Hop 1 runs on the app host, the EU deployment. For a tenant of `na` or `ca` TS7B's guard throws `WrongRegionError`, which that `catch` does not know, so the answer is a 500 instead of the redirect to the tenant's own host. TS7B's review (TS7BS16) relied on this hop opening no tenant database; that is no longer so.
- No isolation break: the guard refuses before any connection. No tenant outside `eu` exists, and `OPENING_WAITS_FOR` keeps the region closed.
- Repair before North America opens: for a tenant not served here, forward without reading the connection and let the finish on the tenant's host choose the name; add a case to the region tests. Until then record it in `autobuild/FINDINGS.md` and in `OPENING_WAITS_FOR` (`tools/regions/set.mjs:33`).

### F3, low, not of these merges: the same new role in a standby test of main

- Where: `tools/standby/test/pg-local.slow.test.ts:82-104`. It expects exactly six `erp_` roles, but `tools/standby/pg-local.mjs:337-340` makes every role of `tools/db/lib.mjs`, now with `erp_finder_import`.
- Both files are the same on main b069e2035, so by reading it is red there too. It is slow, so only the acceptance suite `standby` meets it. Repair it with F1 or give it to the keeper of main.

## 1. Conflict resolutions and lines of neither parent

- Merge 1: `procedures/delete.ts` and `procedures/export.ts` keep T11F's operation form, with TS7B's refusal `other_region` before anything is written. New in neither parent, and right: both runners end `failed: other_region`, and `lifecycle/auto.ts` picks no tenant of another region, in its select and in its insert. T11F's automatic deletion would otherwise have passed by TS7B's refusal. Tests came with it.
- Merge 1: the `data` argument of `adminErrorResponse` and the stream of format 1 are gone. Only that stream used the argument, so nothing is lost.
- Merge 2: `isPostgresError` (`packages/db/src/pg-error.ts`) replaces `instanceof postgres.PostgresError` in owner commands. `JSON_TYPES` was added to the connections of both tracks. The job `ads-managers` became `perDeployment` and `loops.test.ts` lists it: the job ignores its tenant, so this is TS7B's rule.
- No product line of a parent is missing, apart from those replaced above. `packages/db/test/feed-lock.ts` was deleted by main and nothing names it.

## 2. Files joined on sign-in, isolation and permissions

- `packages/server/src/auth/instance.ts`: right. The file equals TS7B's, where the join was made (b0cfd45f7). The clean-up before an invitation is accepted keeps its role checks; a lost connection there becomes 503, with nothing accepted yet. `sameCodeRefusal` stands outside that handling and changes only the two code refusals of the password reset, so a 503 passes by it and tells nothing about an address. `packages/server-admin/src/auth/instance.ts` is right too.
- `packages/db/src/tenant-db.ts`: right. The region is asked in `openTenantPool`, `sealedPool` (after the wait for the credential and after the first connection), `tenantPool`, the retry after a refused password, `copyRouteOf`, `reportingPool` and `reportingStatement`. A client read from a reporting copy is guarded like one from the primary.
- `role-safety.ts` and `role-check.ts`: TS7B's split is kept, with one copy of the statement; `reporting.ts` takes the check from the new file.
- `lifecycle/delete.ts`: main's deletes of the experiments and advertising tables and TS7B's of `api_key_hours` are each there once.
- `registry-write.ts`, `lifecycle/archive.ts`, `archive-drop.ts`: not changed against this track's reviewed form. `purge.ts`: a comment only.
- Staff roles, client role extras, isolation inputs, function grants: the union of both sides.

## 3. Lists of one side against new members of the other

Read or computed; F1 to F3 came from here. The rest holds:

- `region-sweeps`, `json-types`, `db-access`, `staff-jobs`, `connector-call-sources` and `record-tables` pass on the merged tree.
- The node project of every one of 1,715 test files is the one `vitest-projects.test.ts` asks for.
- Every tenant opener in `packages/server-admin/src` is in the list of `logged.test.ts` (40 entries, none unused). The files that name `owner_id` are the 14 of `callers.test.ts`.
- No new open delivery route came with main, so the list in `isolation/regions.test.ts` needs none.
- Main's experiments and stored totals open tenants through `getTenantDb` or `staffTenantDb`, so registry-only databases and sealed credentials work there.
- Left for TS7B-JOIN.md J1 and J2, or already TS6B-F6 and TS7B-F4: not counted as defects.

## 4. Contracts, migrations, acceptance

- Frozen file joined by both merges: `docs/contracts/tenancy.md`. Its hashes were computed from the commits and match their lines: 2e453840… after merge 1, d99ee7a6… after merge 2 (parents 2e453840… and 3c8c2417…). Against main it gains TS7B's clauses only; against TS7B and TS6B no clause is lost.
- `docs/contracts/configuration.md`, `docs/contracts/permissions.md` and `docs/contracts/records.md` equal main's. `tools/contract-frozen.json` agrees with all 54 files.
- `docs/DECISIONS.md`: the only parent lines missing are record lines of `docs/contracts/tenancy.md`, rewritten or left out for the reasons its line on them gives (a hash is a merge parent once).
- Migrations: 3010 and 3110 to 3114 come on top of main. None of a parent was edited or removed, no number is there twice, and no function is replaced by both sides.
- `tools/accept/suites.json`: 112 suites, none of any parent lost, no `minPassed` lowered. The caps are untouched (12,600 and 16,200 s); all timeouts add up to 15,849 s. The five lowered timeouts are each at least 1.5 times the longest time given in `docs/DECISIONS.md`; those times were not measured again.

## Commands

| Command | Exit |
| --- | --- |
| `node tools/checks/<name>.mjs` for 33 static checks, among them frozen, migrations, region-sweeps, json-types, db-access, auth-imports, ci-workflow, env-example, selftest | 0 |
| licences, imports, markers, feature-keys, quota-sites, contract, public-api, deploy-build, ai-tasks | not usable here: this worktree has no installed packages or build |

## Owed and not read

- Owed after the repair of F1: a full `pnpm verify`, `roles.slow.test.ts` and the suites `standby`, `regions-guard` and `regions-signup`. The nine checks above run in `pnpm verify`.
- Not run: any test, browser suite, KPI measurement or hosted run.
- Files that only one side changed were not reviewed again, except where they meet the other side's rules. Of the prose documents only lost, doubled and new lines were compared by script. `autobuild/archive` was not read.
