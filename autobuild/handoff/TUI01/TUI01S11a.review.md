APPROVE. No code changes needed, no commit made (branch stays at d9ad4c7e8). Before landing: solve one text conflict with main, run the database tests listed below.

Findings
1. Landing: origin/main is now 44bf6a0d1 (#268). `git merge-tree` gives one conflict, the end of docs/DECISIONS.md: keep both sides' lines. I did not merge.
2. Low, no change: `buildReport(manifest, read, texts = [])` (tools/bundle/report.mjs:55) says "not in the shell" when a caller passes no texts. The only real caller, `run`,
   passes them, and an empty list throws there (report.mjs:36). Only tests use the default.
3. Low, known: `pnpm bundle:report` is not part of `pnpm verify` (it was not before either). In verify only feature-texts.test.ts guards, and it sees the key functions of @erp/config,
   not an import of FEATURES by the shell itself. Same position as the formula parser.
4. Not part of the diff, still open: the builder's report says it probably left rows in the shared `erp_dev`. I did not query or check this; someone must decide.

What I checked
- Data: old and new modules loaded side by side. FEATURES (100 entries, key + description), FEATURE_KEYS (values and order) and STAFF_ONLY_FEATURES are identical;
  isFeatureKey and customerFeatures have the same source. No key renamed; what the procedures answer cannot differ.
- Readers of FEATURES (Plans page, server-admin plans/trials/billing-policies, tools/seed/platform.mjs, tools/checks/feature-keys.mjs) are unchanged and get the same list.
  FEATURE_KEYS readers (connectors/registry, intake/sources/define, server/testing.ts, admin templates, templates-ai) get it through @erp/config as before.
- Compile guard, tried by hand and undone: text without key TS2322 naming the key; key without text TS2344 naming it (two keys: both named); a typo gives both errors.
- Runtime guards, tried by deriving FEATURE_KEYS from FEATURES again: feature-texts.test.ts fails (100 texts), bundle:report exits 1 and names assets/Boundary-*.js (347.95 kB). Undone.
- Built client: none of the 141 .js files in assets, lazy ones included, holds a description.
- Open branches: 47 remote branches add to features.ts; 32 conflict in that file, the same 32 as before this change (no new conflict), 15 merge clean and then
  fail typecheck naming the key. A conflict solved by taking the branch's whole old file should be caught by the "same keys in the same order" test (from reading, not tried).
- Nothing loosened: limit 350 unchanged, parser guard unchanged, no frozen contract touched, no test removed. The one edited import (tools/seed/gallery.test.ts) is needed.
- Docs: HOWTO "Add a feature key", the two connector lists and ARCHITECTURE section 10 match the code.

Commands (in the worktree)
- `pnpm typecheck` 0, also forced without cache: 0, 57 of 57 tasks. `pnpm lint` 0. `pnpm check` 0.
- `pnpm bundle:report` 0: 344.2 kB of 350, no parser, no description. With the mutation: 1, as intended. Rebuilt clean afterwards.
- vitest, every database URL dead: feature-texts, locked-modules, portal-resolve, resolve-golden, api-contract/contract, tools/bundle, seed/gallery, kpi/k6: 0; 10 files, 170 tests.
- vitest `--project browser` (blocks contract, panels, standard; print report/index, email; site conformance; runtime timeline; apps/admin; page-data-chunks): 23 files, 414 tests, all pass.
- vitest, dead URLs, all of packages/config/test, permissions/test/matrix, server jobs/registry and connectors/registry: exit 1; 60 files pass, 40 fail. The errors are the refused
  connection, its follow-ups, and 2 of "set only under APP_ENV=test" (my scratch config lacks APP_ENV). These 40 files are NOT proven by me.
- Not run by order: `pnpm verify`, browser suites, servers, anything with a database.

Test files with a database to run before landing (the full `pnpm verify` covers them)
- tools/seed/platform.test.ts
- packages/server-admin/test/plans/plans.test.ts, crm-upgrade.test.ts, lifecycle/{auto,auto-switch,line}.test.ts; also its trials and billing-policies tests
- packages/config/test: server/*, loader/*, integration/crm-roles, contract/lifecycle, limits, tag-rules, tag-expansion-cache
- packages/permissions/test/matrix/*
- packages/server/test: billing/self-service, billing-stage/matrix, device/open, ai/ads-text/prompt, isolation/{access-scopes,hosting,inbox,schedule}, sso/session
- packages/server/test/intake/sources/{notion,pipedrive,monday}-connector.test.ts (the builder's run of these failed for want of the environment)
