STATUS: DONE

# TDSNS10: independent review of the design selection (TDSNS07 to TDSNS09 and the merge's isolation lines)

What I reviewed: the diffs of f8d85942 (TDSNS07), cce62da0 ("autobuild: taken over", which holds TDSNS08's code), adf59f4c (TDSNS08's last attempt: the matrix line), 267cc700 (TDSNS09), the merge lines `git diff 50e31bd2^2 50e31bd2 -- …` and the `TDSN merge` lines of docs/DECISIONS.md, and the files they touched. I wrote my findings first and read the TDSNS07 to TDSNS09 reports only afterwards. They match what I found and do not mention the race in Finding 1.

## Items

Item 1: Feature gate. I called both procedures as follows:
- With a tenant that lacks `design.packs`: both answer 404 NOT_FOUND (settings.test.ts "answers NOT_FOUND…", and review.test.ts "is in no seeded plan and in no test plan").
- With the feature but without `customize` (viewer, sales, limited): 403 FORBIDDEN and nothing written (settings.test.ts).
- In a support session: as the viewer, 403 and nothing written. As the admin, the set goes through and its audit row has `actor_staff_id` set to the staff member and `actor_user_id` set to the member. A support session therefore acts within the member's grants and is audited, the same way as every other tenant procedure.
- In the read-only stage the set answers 402 TENANT_READ_ONLY and writes nothing (settings.test.ts). In the shut stage (45 days overdue) both procedures answer 402 TENANT_LOCKED and nothing is written.
- The feature starts off. No row in `platform.plan_features` for plans `standard` or `testing`; `TENANT_FEATURES` in packages/server/src/testing.ts and `ensureStandardPlan` both leave it out; `STANDARD_PLAN` in tools/seed/platform.mjs does not list it. Only the K1 world's own test plan `isolation` holds every tenant key, on purpose, so that its procedure walk reaches `design.*`.
Result: closed. Tests: packages/server/test/design/settings.test.ts and the new packages/server/test/design/review.test.ts ("a support session…", "the shut stage…", "design.packs starts off").

Item 2: Tenant isolation of `tenant.design_settings`.
- The catalog has RLS enabled and forced with policy `tenant_isolation`. erp_client holds `arw` (no delete); erp_admin holds `r`.
- At the database, erp_client in A's context: inserting a row naming B gives 42501; moving A's row to B gives 42501; an update naming B changes 0 rows; delete gives 42501; without a tenant context nothing is visible.
- erp_admin gets 42501 on insert, update and delete.
- `tenant_fn.purge_tenant` (generic over schema `tenant`) removes the tenant's row and leaves B's.
- `tenantDesignPack` reads through `getTenantDb(tenantId).read` with `tx.tenantId`, and `designOf` uses only that and `platformDesignPack`.
- Through the API: A's admin cookie on B's host gets 401 for get and set and writes nothing. A's set changes only A's row, and B's get still answers B's pack. `/api/branding/colors` on A's host answers A's pack, never B's (theme-public.test.ts).
Result: closed. Tests: new packages/db/test/security/design-settings.test.ts; review.test.ts ("tenant A and tenant B's choices"); theme-public.test.ts; K1 (66 of 66 tenant tables, 133 of 133 procedures).

Item 3: `platform_api.design_default()`. In the catalog (both migration orders) it is `prosecdef = t`, `search_path=pg_catalog, platform, pg_temp`, `pronargs = 0`, with ACL `{erp_migrator=X, erp_admin=X, erp_client=X}`. The body uses only `pg_catalog.text` and a qualified table, and returns one text that is a pack key or `default`. `platform.design_settings` ACL is `{erp_migrator=arwdDxt, erp_admin=arwd}`: nothing for erp_client or PUBLIC. `select * from platform.design_settings` as erp_client is refused (CF-9 case).
Result: closed. Tests: packages/db/test/security (definer-functions, definer-rules), client-functions.test.ts (CF-8 surface, CF-9), platform-api.test.ts (no-argument case, now also checking `pronargs = 0`).

Item 4: Staff.
- `design.platformSet` succeeds for owner and for a custom role that holds `design.manage`. It gives 403 and writes no audit row for `support` and for a custom `tenants.read` role. A tenant user's cookie gets 401 from the staff API.
- `design.platformGet` answers every `tenants.read` role and is in `READ_ONLY_PROCEDURES` (it writes no audit row).
- The staff audit row is written by `context.audit.record(tx)` inside the same `authDb('admin')` transaction as the upsert. The `- TDSNS09:` line says it stands for `commitChange`, which the platform lacks.
- Shared staff tests, checked with `git diff cce62da0^ HEAD`: exactly `'design.manage'` in coverage.test.ts, `'design.platformGet'` and `'design.platformSet'` in gate.test.ts, and `'design'` (list and title) in api-contract-admin/test/contract.test.ts.
- A real problem was found and repaired: the audit's `previous` could name the wrong pack under concurrent writes (Finding 1).
Result: closed. Tests: packages/server-admin/test/design/platform.test.ts and the new packages/server-admin/test/design/review.test.ts.

Item 5: The routes.
- Client `/api/design/default` is a route module of stage `open` (before the host stage, no session). It answers `{ design: platformDesignPack() }`, a registry key only, with `no-cache`, and gives the same answer on the app host and on a workspace host.
- `/api/branding/colors` adds `design: designOf(tenant)` and still answers 404 on a host without a tenant.
- The admin `/api/design/default` runs `staffSettingsRefusal()` first (503 like `/api/health`), answers `{ design }` from `storedPlatformPack`, maps a non-registry value to `default`, and answers 503 if the database fails.
Result: closed. Tests: theme-public.test.ts, platform.test.ts ("passes the settings refusal of /api/health", "a pack key only").

Item 6: Input.
- Tenant set: 41 characters, `../default`, `default/../compact-dark-topbar`, `DEFAULT`, a mixed-case key, a leading space, a NUL, `__proto__`, `constructor`, `toString` and `<style>…` all give 422 `unknown_pack`. `isDesignPackKey` is a `Map.has`, so prototype names do not pass. A pack body (an object), a list, a number, a boolean and 101 characters give 400. Nothing is written.
- Staff set: the same kinds give 422, and an object, list, null, number or 101 characters give 400. Nothing is written and no audit row is left.
- At the database the column check refuses the same shapes (23514).
- Neither API takes or returns a pack body, only keys and `nameKey`s from the built-in registry. A value from a request therefore never reaches a page as CSS.
Result: closed. Tests: review.test.ts (both), settings.test.ts, design-settings.test.ts.

Item 7: `commitChange`.
- The row, the audit row and the outbox event share one `now()` (settings.test.ts).
- Two first writes at once leave one row and two audit rows, with `before` values null and the pack (settings.test.ts). The code inserts first, then locks and updates, and never deletes.
- The billing-stage edit is only `design.settingsGet` appended to the `reads` list (`git diff cce62da0^ HEAD -- packages/server/test/billing-stage/`).
Result: closed. Test: settings.test.ts.

Item 8: Migrations.
- Both 0060 files only create a table and a function, add grants and revokes, and call `protect`, so they are additive. No SQL joins the two schemas: `designOf` reads each side on its own.
- I migrated two scratch databases: one in file order (0060 before 0090, 0095, the 01xx files and main's later files, last file `3810_restore_stage`), and one with both 0060 files applied after every other file (main's order). `pg_dump --schema-only` of the two differs only in pg_dump's random `\restrict` token, and the ACLs, function settings and policy shown above are identical. The policy's `::uuid` is stored as a type OID, so the older `protect` (before 0090) yields the same catalog. The scratch databases were dropped afterwards.
- Every test that writes or asserts the platform row runs inside `withPlatformDesignPack`. Checked with grep: resolve, settings, theme-public, platform and my review tests. no-record-data and the staff matrix send only refused keys, and client-functions and platform-api assert only the key pattern.
Result: same catalog in both orders. The check was manual; the scratch script is not kept.

Item 9: Other things in the diff.
- `designOf` uses the request path's 30-second tenant-state cache, so a withdrawn feature can keep showing the tenant's pack for up to 30 s. This exposes no data and matches the request path. Low, accepted.
- The settings procedures compute `effective` without that cache (TDSNS08 decision).
- The `design.settings_changed` event carries only `{ pack }`.
- `platformSet` throws `(errors as Raise).VALIDATION?.(…)`. If that error were ever missing, the call would still fail before any write, and today it answers 422 (tested).
- K1: 0 leaks (1514 cases; tenant tables 66 of 66; procedures 133 of 133; jobs 32 of 32). K2: 100% (12134 of 12134).
Result: no further problem.

Item 10:
- (a) `design_settings: { restore: 'keep' }`. Against the kinds in part-38 2.4: the choice is an appearance preference that no restored record depends on. Its only row is the restored tenant's own, so neither `keep` nor `restore` could bring back or keep another tenant's choice, and `keep` leaves the table out of the restore engine entirely. I keep `keep`. The merge line also argues "erp_admin holds only select, so no restore write". That is not what decides it, because the engine writes through the definer `tenant_fn.restore_swap`; I recorded this in a `- TDSNS10:` line (low). In tenant-tables.test.ts the merge changed only the title, `keep` 21 → 22, the one `design_settings` assertion and one appended clause in the comment above it naming TDSN's merge. That comment clause goes slightly beyond the brief's list but changes no check.
- (b) In platform-api.test.ts, TDSNS07 changed only the swapless filter (`e.args.length > 0 &&`) and added one no-argument case per `args: []` entry: it succeeds as erp_client, leaks nothing of B and changes nothing of B. Entries with arguments keep every swap case, and the swapless rule still applies to them. `design_default` is the only `args: []` entry: main's `inbox_route_*` and `inbox_routes_of` entries all swap ids. I made the test stricter: the no-argument case now also asserts that every form of the function in the catalog has `pronargs = 0`, so an `args: []` entry cannot hide a function whose arguments all have defaults.
Result: closed. Tests: packages/db/test/tenant-tables.test.ts, packages/server/test/isolation/platform-api.test.ts.

Findings:
1. **The staff audit can name the wrong previous pack (low, repaired).** `design.platformSet` read `previous` before its upsert. When another write of the row was still open (including the very first write, where there is no row to lock), the staff audit row named the pack from before that write. Test: packages/server-admin/test/design/review.test.ts "names as previous the pack another write stored while this one waited for it". It failed before the fix (`['default']` instead of `['compact-dark-topbar']`) and passes after it. Fix in packages/server-admin/src/procedures/design.ts: insert first (`on conflict do nothing`); otherwise `select … for update`, then update. This is the same pattern as the tenant side.
2. **Possible gap in the K1 no-argument exemption (low, hardened, no product change).** An `args: []` entry could have exempted a function whose arguments all have defaults. platform-api.test.ts now asserts `pronargs = 0`.
3. **Merge line gives the wrong reason for `keep` (low, recorded, no code change).** The classification itself is right; a `- TDSNS10:` line in docs/DECISIONS.md gives the reason that holds.
4. **Withdrawn feature lingers up to 30 s (low, no fix).** `designOf` shares the request path's 30-second tenant-state cache. No data of another tenant is involved, and the behaviour matches the request path.

There are no high or medium findings, and no frozen contract file needs a change.

Changed sensitive files: packages/server-admin/src/procedures/design.ts

## Done when

- `pnpm verify` exits 0. The run ended with `verify: ok in 971.9 s`, `Test Files 903 passed | 17 skipped (920)`, `Tests 32573 passed | 30 skipped (32603)`; typecheck, lint and check all ok. An earlier run failed at lint on my new db test's formatting; `biome check --write` on my files fixed it before this run.
- The step's checks:
  - The test command of plan.json (design, staff, isolation, restore-manifest and security tests): `Test Files 30 passed (30)`, `Tests 1362 passed (1362)`, exit 0. This ran before the formatting-only change, which the full verify above covers.
  - `pnpm kpi:k1 --gate`: "K1: 0 leaks (1514 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 133 of 133; tenant jobs covered 32 of 32)", exit 0.
  - `pnpm kpi:k2 --gate`: "K2: 100% (12134 of 12134 matrix cases pass, 0 fail …)", exit 0.
  - `node tools/checks/frozen.mjs`: "frozen ok: 52 frozen files match the manifest".
- The report has `Item 1:` to `Item 10:`, `Findings:` and `Changed sensitive files:`.
- The one repair has a test that failed before it (Finding 1) and a `- TDSNS10:` line. The hardening and the restore-kind reason have their own `- TDSNS10:` lines.

Files changed: packages/server-admin/src/procedures/design.ts (repair), packages/server/test/isolation/platform-api.test.ts (stricter only), docs/DECISIONS.md (three `- TDSNS10:` lines at the end). New: packages/server/test/design/review.test.ts, packages/server-admin/test/design/review.test.ts, packages/db/test/security/design-settings.test.ts. autobuild/kpi.json was rewritten by the K1/K2 runs.

Deviations:
- TDSNS08's code is in commit cce62da0 ("autobuild: taken over"), not in the commit that carries its subject; I reviewed it there.
- Item 8's two-order catalog comparison was done by hand on scratch databases, not as a committed test. A repeatable test would need two full migrations per run, about 2 × 95 files.

Skipped: none.

Rule 14: not applicable (platform-specific code); nothing was searched or copied.
