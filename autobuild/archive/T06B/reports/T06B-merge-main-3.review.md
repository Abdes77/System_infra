# Review of the T06B third merge of main (1ffe8dbb, T20A)

Independent review of merge commit 1ffe8dbb ("T06B: merge main (T20A)"), parents c14c6f9e (track
T06B) and a4b11da4 (main with T20A, the portal). Scope: the tenant-state reader of the request path
(`packages/server/src/middleware/{runtime,tenant-state,allowance}.ts`, `billing/state.ts`), tenant
mail (`email/limits.ts`, `email/tenant-mail.ts`), the portal's use of the reader, the states test,
`docs/DECISIONS.md` and the frozen contract `docs/contracts/tenancy.md`, `tools/accept/suites.json`.

## What was checked

1. **Member path.** `runtimeReader(now)` is now `runtimeReaderWith(tenantLimits, now, allowanceIn)`.
   Compared with the track's reader at c14c6f9e: same reads (`tenant_runtime`, then `tenantLimits`
   and `billing_state` in parallel), same `allowanceIn` on the features and seated limits, same
   `status: 'closed'` for a closed billing state, same `billing` (with `state`, `trialEndsAt`)
   on the context, same 30 s cache per tenant. Compared with main's reader at a4b11da4: same cache,
   same `found` fields (`locked` kept, never enforced), `billing.stage`, `restrictedAt`, `shutAt`
   still feed the unchanged `stageRefusal` (now in `middleware/stage.ts`, re-exported by `rpc.ts`)
   and `lockExempt` handling; `BillingState` is a superset of `BillingStage`. The member app's
   cache drop on `billingChanges()` (app.ts) is unchanged. Correct.
2. **Portal gating.** `git diff a4b11da4 1ffe8dbb` touches no file of `packages/server/src/portal`,
   `packages/server/test/portal`, `apps/portal`, `middleware/rpc.ts`, `middleware/stage.ts` or
   `tools/checks`: main's portal gate (status, feature `portal`, settings, stage `shut` with the
   bootstrap exception, `restricted` per procedure) is intact. One behaviour change from the merge,
   intended: a tenant whose computed billing state is `closed` is now 404 on the portal host too
   (main's reader read only `billing_stage`). `billing_state` is granted to `erp_client`, the role
   the portal's `platformApi()` uses.
3. **Tenant mail and the deploy-build move.** `allowance.ts` is the old `billing/state.ts` unchanged;
   `billing/state.ts` re-exports every name; tenant mail imports the middleware file, so the portal
   bundle holds no `billing/` file (`pnpm check` runs `deploy-build`: ok).
4. **Frozen contract.** `docs/contracts/tenancy.md`: 491d2add… is the file at c14c6f9e, c87a38a0…
   main's at c14c6f9e's main parent (b1021351), 1ccc94d9… main's at a4b11da4, 4f2709a7… the merged
   file. The diff c87a38a0 → 491d2add is exactly the rows the change line names (`billing_state`,
   `billing_stage`, `tenant_set_plan`, `plans_public`, `billing_advance`, `billing_notices_claim`,
   `billing_notice_sent`, `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`,
   `billing_subscription_attach`, the `provision_tenant` and `funnel_track` sentences), and the
   diff a4b11da4 → 1ffe8dbb is the same rows only: the clause is stated truthfully. Its review field
   names `autobuild/reports/T06BS09b.review.md` (archived at
   `autobuild/archive/T06B/reports/T06BS09b.review.md`); `node tools/checks/frozen.mjs --reviewed`
   exits 0. Changed frozen file of this merge: `docs/contracts/tenancy.md` (no change by this review).
5. **suites.json.** Main's `rehearse:recovery` 60 s and `billing-stage:matrix` 60 s taken, main's
   two portal suites added; no limit raised, no suite removed.

## Problems found and fixed

- **MUST (decision of the orchestrator; permissions):** the portal reader passed no allowance, so a
  trial offer's `features_off` and limits and a read-only policy's `readonly_features` did not hold
  on a portal host: a tenant whose trial switches `portal` off, or whose read-only policy does not
  keep it, still served its portal. Fixed: `packages/server/src/portal/app.ts` gains
  `portalRuntimeReader(now)` = `runtimeReaderWith(planLimits, now, allowanceIn)` with `allowanceIn`
  from `middleware/allowance.ts` (no `billing/` file loaded; deploy-build ok), and `createPortalApp`
  uses it. Tests: `packages/server/test/billing-stage/states.test.ts`, describe "the portal reader
  (T06B third merge review)": a trial offer with `features_off: ['portal']` makes the portal
  reader drop `portal` and take the offer's limits, bootstrap and `portal.me` answer 404 NOT_FOUND
  on the portal host and 200 again when active; a read-only policy without `portal` answers 404,
  with `portal` in `readonly_features` 200. Both cases fail with the allowance removed (checked).
  `packages/server/test/portal/shared-path.test.ts` now also bundles `allowance.ts` and asserts it
  holds no `auth/`, `billing/` or `procedures/` file (strengthened, nothing removed).
- **Docs:** the comments of `middleware/runtime.ts`, `portal/state.ts` and the states test, and the
  T06B "server gate" paragraph of `docs/ARCHITECTURE.md`, said the portal passes no allowance; now
  they say it passes the same. `docs/DECISIONS.md`: the open-question sentences of the line
  "T06B third merge of main (19 December 2026; …)" were removed and the decision line
  `- T06B third merge review: the portal reader applies the same allowance as the member reader
  (trial features and limits, read-only features); a feature off for a tenant is off everywhere.`
  stands in their place, right after it (the rest of that line, the merge's description of the
  shared reader, stays true and was kept).

## Notes, not changed

- The portal's reader is not dropped on `billingChanges()` (that counter lives in `billing/`, which
  the portal may not load), so a payment reaches the portal within the 30 s cache, as on main.
- Under a read-only policy the lock-exempt features kept are the member contract's; no portal
  procedure is lock-exempt, so the portal is reachable in `restricted` only when the policy keeps
  `portal`. This is the decision "a feature off for a tenant is off everywhere".

## Commands

- `pnpm test packages/server/test/billing-stage/states.test.ts`: 97 passed.
- `pnpm test packages/server/test/portal/shared-path.test.ts packages/server/test/portal/app.test.ts`: 23 passed.
- `pnpm check`: ok (34 checks incl. deploy-build, frozen; selftest 188 fixtures).
- `pnpm verify`: first run passed every test but took 1,069.3 s (over 1,000 s by time only); the
  local `erp_test` (519 MB) was dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate --target
  test`, `--target split`), then `pnpm verify` ok in 967.7 s (1,206 files, 38,743 tests passed).
- `pnpm kpi:k1 --gate`: 0 leaks (2,140 cases; tables 88/88, procedures 197/197, jobs 44/44).
- `pnpm kpi:k2 --gate`: 100 % (12,974 of 12,974).
- `node tools/checks/frozen.mjs --reviewed`: frozen ok, 52 files, exit 0.
