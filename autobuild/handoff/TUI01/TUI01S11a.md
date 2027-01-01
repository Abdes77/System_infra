STATUS: DONE
Commit: see `git log -1` of branch tui01-feature-texts (not pushed).

INCIDENT (needs a decision): I broke "no database command" once, by mistake, 2026-12-25 about 19:39-19:40 UTC.
I ran `packages/server/test/intake/sources/{notion,pipedrive,monday}-connector.test.ts` with a scratch Vitest
config that had no database URL, thinking they need none. Their `beforeAll` calls `seedTenant`, and without
URLs the helpers fall back to the local target `dev` (`commandEnv`, packages/db/src/env.ts). They stopped at
"AUTH_SECRET is not set", which comes AFTER the plan and tenant are committed. So the shared local database
`erp_dev` most likely holds, from code reading (I did not query it): up to 3 plans `plan<12 hex>` with their
`plan_features`, up to 3 tenants `kit<12 hex>` with their `tenant_domains` row and storage state, and any
missing `platform.features` rows (key only, no description; `pnpm seed:platform` fills those). No user was made.
Nothing cleans it by itself: the pruning works on `erp_test`. I left it: the other builder uses that server.
All later runs had every database URL set to a dead address (127.0.0.1:1).

Why the texts were in the shell: `FEATURE_KEYS` was `FEATURES.map(...)`, so `isFeatureKey` kept the whole
list. The shell calls it in packages/blocks/src/contract.ts (`defineBlock`) and panels.ts (record panels).

Readers of `description`: apps/admin/src/routes/plans/page.tsx (Plans page); packages/server-admin/src/
procedures/plans.ts (`setPlanFeature`); tools/seed/platform.mjs; tools/checks/feature-keys.mjs; tests
(api-contract/contract, print/report/index, seed/platform, server-admin/plans). overrides.ts reads the database copy.
There is no `name`. Readers of `FEATURES` for keys only: server-admin billing-policies.ts, trials.ts.
Nothing in the client reads a text.

The cut: new packages/config/src/feature-keys.ts holds the keys, `FeatureKey`, `isFeatureKey`,
`STAFF_ONLY_FEATURES`, `customerFeatures`. features.ts keeps `FEATURES` as it was, so its readers are unchanged.
- Text without key: tsc TS2322. Key without text: TS2344, naming the key. Both tried by hand, then undone.
- packages/config/test/feature-texts.test.ts: same keys, same order, each once; a browser bundle of the key
  functions holds no text.
- `pnpm bundle:report`: new `featureTextsInShell`, exit 1. Tried with `FEATURES` used in blocks/contract.ts:
  exit 1, named assets/Boundary-*.js; undone. Four unit test blocks in tools/bundle/test/report.test.ts.
- HOWTO ("Add a feature key" and two lists), ARCHITECTURE section 10, one DECISIONS line.

Sizes (`pnpm bundle:report`): before 347.96 kB, after 344.2 kB (3.76 less; Boundary 6.9 to 3.15 kB). Limit 350 unchanged.

Commands: `pnpm typecheck` 0; `pnpm lint` 0; `pnpm check` 0 (frozen, contract, feature-keys: 100 keys);
`pnpm bundle:report` 0 before and after. Unit tests, all passing:
- packages/config without a database + api-contract/contract.test.ts: 56 files, 1571 tests
- server/test/jobs/registry.test.ts (in a run of 12 files, 662 tests)
- tools/bundle/test, kpi/test/k6, seed/gallery: 5 files, 27 tests
- `--project browser`: blocks contract, panels, screen-settings; print report/index, walk; apps/admin: 20 files, 292 tests

Not run, need the database:
- packages/config/test: server/*, loader/*, integration/crm-roles, contract/lifecycle, limits, tag-rules, tag-expansion-cache
- packages/server-admin/test/plans/*, tools/seed/platform.test.ts, packages/server/test/ai/ads-text/prompt.test.ts
- the three connector tests above (they failed for want of the environment; not proven by me)
Not run by order: `pnpm verify`, browser suites.

Deviations: none from the brief's cut. Searched for existing code: no (platform-specific).

Risks:
- An open branch that adds a key to features.ts merges cleanly, then fails typecheck until the key is also in
  feature-keys.ts; one that changed the end of features.ts gets a conflict.
- `pnpm bundle:report` is not part of `pnpm verify`; the unit test in packages/config is what runs there.
