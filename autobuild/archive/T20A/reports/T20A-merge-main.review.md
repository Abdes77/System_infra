# T20A merge of main: independent review

Reviewer: an agent that did not see the work (docs/REQUIREMENTS.md section 12). Scope: the merge
`df2cf6473` (parents `01d9a99f9` T20A, `b2739d5df` main; merge base `3f8d8bec3`) and the repairs
`07ad0fe74`, `ab44f3fc3`, `baf85c1ac`.

Verdict: **approve.** No defect found. One test assertion added (below).

## Findings

1. **Cron secret (`packages/server/src/routes/cron-secret.ts`).** `givenSecret` and `secretMatches`
   are byte for byte main's (diffed against `b2739d5df:packages/server/src/routes/cron.ts` lines
   76-94): `x-cron-secret` first, else `Authorization: Bearer <secret>`; `CRON_SECRET` read per
   call; unset or empty refuses everyone; length check then `timingSafeEqual`. Callers: the cron
   route (`routes/cron.ts`, imports the file and re-exports both names), the readiness detail of
   `routes/health.ts` (now imports the new file directly; otherwise identical to main), and
   `server-admin/src/app.ts` through `@erp/server` (`src/index.ts` still re-exports from
   `routes/cron.ts`, the same function objects). No route lost its check; nothing new is mounted.
   The cron and readiness tests (header precedence, empty, wrong and longer secrets) pass.
2. **`grantTenantFeature` (`packages/db/src/testing.ts`).** It is T20A's former inline write of
   `seedPortalUser`, unchanged except that the key is a parameter (`->> $3`). It runs as the
   migrator, writes only `tenant_overrides.features` (never `setting_preset`), and is reached only
   from `@erp/db/testing`; no file of any `packages/*/src`, `apps/*/src` or `apps/*/server`
   imports `@erp/db/testing` or `@erp/server/testing` (only comments name them). Test helpers in
   `packages/server/test/{inbox,print}/support.ts` do the same write. TSET attack 3 is unchanged;
   its intent (no tenant-path source writes the overrides; erp_client is refused every verb) holds,
   so the rule is met, not dodged. `settings-module.test.ts` passes. Note (not new): no check
   forbids product code from importing `@erp/db/testing`; none does today.
3. **Request path.** `createApp` stages are main's order: request id, security headers,
   `no-store` for `/api/rpc/*`, settings refusal (`*`), `otherHostRefusal(alias)` (`*`, only with
   the option), origin check, body limit, `onError`, build check, open-route limiters, open routes
   (`servesOpenRoute`), host stage (`hostStage(alias)`), `staffGate`, usage, host routes, the
   Stripe-webhook refusal on the workspace address (`STRIPE_WEBHOOK_ROUTE`), `/api/auth/*`, oRPC.
   Everything after `onError` is identical to main. The split of main's first middleware into three
   `common.ts` stages sets the same headers (each independent; `x-request-id` always set, the
   others only when absent). `common.ts` is main's code moved, with `settingsRefusalStage()`
   identical when no extra is given. The portal host stage resolves only `<label>.<portal domain>`
   (`portalLabelOf`), so a member or workspace host (`a.host`, `<sub>.<tenant domain>`) is 404
   (`portal/host.test.ts`, `containment.test.ts`); `workspace: false` matches the field's contract
   ("false on every host of an app without the option"), and no portal code reads the flag.
4. **Conflicted tests.** Every line either side added since the merge base is in the result, except
   lines both sides rewrote, which the result combines: `world.ts` (main's schedule, OAuth,
   offline seeds and T20A's portal seeds and leak ids), `matrix.test.ts` (main's reads plus
   `portalSettings.get portalUsers.list`), `billing/support.ts` (main's exclusions plus `portal`),
   `tenant-tables.test.ts` (main's 45 restore and all its asserts; keep 27 + 4 = 31). In
   `design-tokens.test.ts` the scan skips an `apps/*` folder that has no `src` (only `apps/portal`);
   every existing source folder is still read, so no check is loosened.
5. **Docs and suites.** No line either side added is missing from `docs/` (DECISIONS, ARCHITECTURE,
   BUILD_REPORT, HOWTO, HUMAN_TODO, KPI_LOG, RUNBOOK, THREAT_MODEL, contracts/tenancy.md) or
   `tools/accept/suites.json`. `docs/acceptance/suites.json` holds every suite id of both parents
   (72 + the two portal ones = 74). `tools/contract-frozen.json` holds the current sha256 of
   `tenancy.md` (6627df4f…), matching the CONTRACT line in DECISIONS. Out of scope but noted:
   `autobuild/tracks.json` took main's track states, dropping T20A's stale `paused_reason`s of
   TDSN, T10B, TINB2 and TINB3 (bookkeeping only).

## Changed

- `packages/server/test/portal/host.test.ts`: the probe route also returns `host.workspace`, and the
  first case expects `workspace: false` on a portal host.
- `docs/DECISIONS.md`: one `T20A merge of main (review):` line.

## Commands and results

- `pnpm test packages/server/test/portal/host.test.ts packages/server/test/background/cron-drain-default.test.ts packages/server/test/background/cron.test.ts packages/server/test/health/ready-route.test.ts packages/server-admin/test/cron/cron.test.ts packages/server/test/isolation/settings-module.test.ts packages/db/test/tenant-tables.test.ts packages/server/test/billing-stage/matrix.test.ts packages/server/test/portal/containment.test.ts packages/server/test/portal/signin.test.ts`: 10 files, 134 tests passed.
- `pnpm test packages/server/test/workspace packages/server/test/request-path apps/client/test/design-tokens.test.ts apps/client/test/design-swaps.test.ts packages/server/test/portal/shared-path.test.ts packages/server/test/portal/app.test.ts`: 16 files, 182 tests passed.
- `node tools/checks/deploy-build.mjs`: ok (admin, client, portal built and served).
- `pnpm check:imports`: ok (2615 files).
- `npx biome check packages/server/test/portal/host.test.ts`: clean; `tsc --noEmit` in `packages/server`: no errors.
- Not run (as instructed): `pnpm verify`, `pnpm test:e2e`, `pnpm dev:stack`.
