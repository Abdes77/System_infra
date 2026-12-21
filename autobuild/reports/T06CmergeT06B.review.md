# Review: T06C merge of main (T06B) (commit 3f743bda)

Independent review (docs/REQUIREMENTS.md section 12) of merge 3f743bda on
claude/final-build-t06c: origin/main d8a84cbb (track T06B: billing state and stages, trial offers,
the read-only allowance `allowanceIn`) into track T06C "Tenant limits" at f4ceb62e. I did not see
the merging work.

I recomputed the raw merge with `git merge-tree --write-tree f4ceb62e d8a84cbb`: 13 conflicted
files (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`,
`docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `docs/contracts/tenancy.md`,
`packages/api-contract-admin/test/contract.test.ts`, `packages/db/src/contract.ts`,
`packages/db/test/contract/platform-api.test.ts`, `packages/server/src/portal/app.ts`,
`packages/server/test/billing-stage/matrix.test.ts`, `tools/contract-frozen.json`). For each I
diffed the result against both parents. No line of either parent is missing except lines that
were replaced by their newer text on purpose (ARCHITECTURE's `me`, `signup`, `billing` rows and
the portal cap paragraph, now with T06B's additions; BUILD_REPORT's finding count; the
THREAT_MODEL T19A row, main's newer text; T06C's merge line 7c9f41c2…, rewritten, finding 6;
main's merge lines 82798dd0… and 1ccc94d9…, which T06C had already made change records at its
merge of T20A).

**Verdict: approved, with one fix.** The merge itself keeps both sides correctly. One defect of
how the two tracks meet was fixed (finding 3, `limits.measure` ignored a trial offer's quota), one
pin case added (finding 1), and one residual recorded (finding 4).

## Findings

1. **`packages/server/src/portal/app.ts`, `portal/state.ts`, `portal/rpc.ts`: T06B's allowance
   kept exactly; the cap follows it; every billing refusal keeps its code and order.**
   - `portalRuntimeReader(now)` is byte for byte main's (`runtimeReaderWith(planLimits, now,
     allowanceIn)`) and `createPortalApp` uses it for the gate and for `portalRpcStage`, as on
     main. The only raw conflict was the import block (`overOfTenantWork` beside `allowanceIn`).
   - **Order** on a portal host: host → gate (`runtime.get` with the billing state applied →
     `setTenantWorkLimit(tenant, tenantWorkSettingsOf(runtime.limits))` → inactive or closed
     `404` → feature `portal` off `404` → settings off `404` → stage `shut` `TENANT_LOCKED` except
     bootstrap) → usage → `overOfTenantWork` → host routes → `/api/rpc/*` (`stageRefusal` per
     procedure, unchanged from main). This is the member API's order (`middleware/rpc.ts`: state
     read, cap set, then refusals): the cap comes from the billing-applied limits and is set
     before any billing refusal and before the request's first tenant transaction. Every refusal
     keeps main's code and relative order (portal/rpc.ts differs from main only by the
     `TenantBusyError` mapping and `retryAfterOfBusy`).
   - `TENANT_BUSY`: `onError` answers a cap refusal outside a handler (gate settings read,
     sign-in routes, session read) as `429` with `Retry-After`, never reported; the interceptor of
     `portal/rpc.ts` maps it inside a handler. `over.db.concurrent` is taken by
     `overOfTenantWork(c.req.raw, host tenant)` inside the usage stage, so it lands in that
     request's usage batch under the host's tenant only.
   - **No cross-tenant path.** The tenant id of every new call (`setTenantWorkLimit`,
     `overOfTenantWork`, `runtime.get`) is the portal host's resolved tenant; nothing reads a
     tenant id from the request body, cookie or another tenant's state.
   - **Pin added** (`packages/server/test/portal/tenant-busy.test.ts`, "the cap follows the billing
     state"): a trialing tenant whose offer gives `db.concurrent` 1 and `limits.enforce` 1 (plan
     defaults 4, observe) answers `429 TENANT_BUSY` while one transaction is held. Mutation: with
     the portal reader built without `allowanceIn`, the case fails (200).
2. **`packages/server/src/middleware/rpc.ts` and the other request-path files.** T06B did not
   touch `middleware/rpc.ts`; it changed `runtime.ts`, `tenant-state.ts`, `context.ts`
   (`TenantState.billing` is `BillingState`) and added `allowance.ts`. All auto-merged and are
   identical to main. The merged `rpc.ts` is T06C's: every stage stays (cap, sign-in before the
   limits, front door, `rate.tenant`, `rate.user`, quota, rate headers, `overOfTenantWork`), and
   the billing stage refuses what it refused on main: `runtime.status !== 'active'` (now also a
   billing state `closed`, set by the reader) answers `404`, then `stageRefusal(meta,
   runtime.billing.stage)`, then feature (with the allowance's features). `switchedOff` reads the
   allowance's features while the tenant is active, so a read-only policy that drops a
   `signin.*` feature switches it off consistently with main. The member front door reads the same
   reader (`paymentAwareReader` over `runtimeReader` with `allowanceIn`), so its cap is the trial's
   too. The billing-stage matrix (four stages per procedure, six states per effect class) passes.
3. **Fixed: `limits.measure` ignored a quota that only a trial offer gives.** The request path's
   quotas (`quotaRefusal` on `ctx.limits`, `limits.status`) read the limits with the billing state
   applied, so a trial offer's `records.count` or `storage.bytes` is enforced. The 15-minute job
   `packages/server/src/jobs/limits-measure.ts` decided whether to measure from the raw
   `tenant_runtime` limits, so for a trialing tenant whose plan has no such quota it measured
   nothing and the quota read amounts up to a day old (the daily sweep), against design part 6,
   2.12 ("at most 15 minutes old") and T06B's rule that work outside the request path uses the
   same allowance (`tenantAllowance`, T06BS11, F-37). Fix: `measureLimits` reads
   `tenantAllowance(tenantId, runtime)`. Test: `packages/server/test/limits/measure.test.ts`,
   "a trial offer's records.count makes it measure": fails without the fix (`false`), passes with
   it. `docs/ARCHITECTURE.md` (Tenant limits, `limits.measure`) says so.
4. **Residual (recorded, not fixed): the job runner's cap ignores a trial offer's
   `db.concurrent` / `limits.enforce`.** `packages/jobs/src/run.ts` sets the cap from
   `tenant_runtime.limits`; `@erp/jobs` may not import `@erp/server`, where the allowance lives.
   A trial offer that sets those two keys (staff-only, unusual) holds in requests but not in jobs,
   and in a process that runs both, the last setter wins until the next request. Neither key is
   a quota and the cap is per process, so no tenant gains another's data or limits. A later fix:
   a `limitsOf` hook in `configureJobs`. `docs/ARCHITECTURE.md` now states the runner's source.
5. **Frozen and shared files: consistent unions, nothing removed or loosened.**
   - `docs/contracts/tenancy.md` (6fb99a5e…) is main's f60de132… plus exactly T06C's two clauses:
     §3's `usage_now` row (placed after `usage_add`, before main's `funnel_track` row, which lists
     `trial_started` and `trial_refused`) and §4.1's `db.concurrent` sentence. Every T06B row
     (`billing_state`, `billing_stage`, `tenant_set_plan`, `plans_public`, `billing_advance`,
     `billing_notices_claim`, `billing_notice_sent`, `trial_offer_resolve`, `signup_set_offer`,
     `signup_mark_trial`, `billing_subscription_attach`, the `provision_tenant` sentence) is there
     unchanged; no clause number moves.
   - `packages/db/test/contract/platform-api.test.ts` (ab3950d0…): against main the only removed
     line is the `FUNCTIONS` line that gains `usage_now`; against T06C the only removed lines are
     the `FUNCTIONS`, `TABLES` and `OWN` lines that gain T06B's names. Every `it`, `expect` and
     cross-tenant entry of both sides is present (T06C's `usage_now (§3)` block and its
     cross-tenant entry; every T06B case).
   - `packages/db/src/contract.ts`: `UsageNow` and `usage_now` beside main's widened `FunnelEvent`
     and every T06B type and method. Migrations do not collide (T06C 0620/0621, T06B 0640–0645)
     and no T06B migration re-creates `usage_now`; it filters `where u.tenant_id = p_tenant_id`
     and is granted to `erp_client` and `erp_admin` only, as T06C had it.
   - `packages/api-contract-admin/test/contract.test.ts`: the group list is the union (`limits`
     and `plans`, `billingPolicies`, `trials`); both permission cases of T06B are kept.
   - `packages/server/test/billing-stage/matrix.test.ts`: `reads` is the union
     (`records.importStatus`, `limits.status`, `billing.plans`, `billing.preview`); `spends` is
     main's five (`ai.ask`, `billing.change`, `billing.checkout`, `knowledge.sources.add`,
     `knowledge.sources.crawl`), a superset of T06C's three.
   - `tools/contract-frozen.json` matches the files on disk (`frozen.mjs`).
6. **Record lines.**
   - **Merge lines.** `docs/contracts/tenancy.md` 6fb99a5e… merge of 7c9f41c2… (T06C, at
     f4ceb62e) and f60de132… (main, at d8a84cbb); `packages/db/test/contract/platform-api.test.ts`
     ab3950d0… merge of e51b439e… (T06C's T06CS01 record line, at f4ceb62e) and ab33b112… (main's
     T06BS09b record line, at d8a84cbb). I checked each hash against the blobs of the two parents
     and of 3f743bda; merge 3f743bda holds both pairs, and no other merge line names any of these
     four parents.
   - **Rewritten change record 7c9f41c2….** On T06C it was the merge line of 468e4522… and
     9fd7667d… (T06C's merge of T05, commit 3db103ab, 04:37 UTC). Main's merge line f60de132…
     (commit 1daf4b8a, 05:41 UTC) also names 9fd7667d…, and `frozen.mjs` lets a hash be a merge
     parent once (the line later in the file fails); main's block comes first in the merged file,
     so T06C's line is the one to rewrite, as the precedents did (T10B at its merge of T07D, T06C
     at its merges of T09D and T06A, of T20A, of T13C and T11A, and of T05; docs/HOWTO.md "How to
     change a frozen contract"). The rewrite keeps the path and sha, names the clauses (§3
     `usage_now`, §4.1 `db.concurrent`), and its reason names both former parents, the earlier
     change record 468e4522… with its review `T06CmergeT05.review.md`, and why it was rewritten;
     the review is this report. No history is lost: 468e4522… and 9fd7667d… keep their own lines,
     and 7c9f41c2… remains a complete line for the new merge line.
   - This report covers `docs/contracts/tenancy.md` for the change record 7c9f41c2… and
     `packages/db/test/contract/platform-api.test.ts` for its merge line ab3950d0… (a merge line
     needs no report; `frozen.mjs --reviewed` checks the merge in git).
7. **Tests of both sides kept.** No assertion of either side removed or loosened in the frozen
   test, the staff contract test, the billing-stage matrix or any other merged test file.

## Checks

`node tools/checks/frozen.mjs --reviewed`, `pnpm lint`, `pnpm check`, the named suites and T06B's
suites, and `pnpm verify`; results are in the DECISIONS line "T06C merge review (T06B)".
