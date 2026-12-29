# Spec of track T20C: portal fair use

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md`: the third of
five tracks. Requests on portal hosts count against the tenant's fair-use limits like members'
requests, each portal visitor has a bucket of its own, and a tenant's number of portal users and
of public links has a ceiling staff can raise. The design is `docs/design/part-20.md` (section
2.18, 4.2, 5, 9); `docs/design/part-06.md` (sections 2.8, 2.9, 4.2) describes the limits this
track uses. Step ids `T20CS01` to `T20CS05`. No migration, no online step. Branch
`claude/final-build-t20c`.

## Where the track starts

Merged before it: T20A (the portal API `createPortalApp` in `packages/server/src/portal/app.ts`
with `portalRpcStage` in `rpc.ts`, `PortalContext.subject` set to `{ kind: 'user', id }` for a
portal session, the sign-in routes in `routes/index.ts`, `portalUsers.invite`) and T06C (the
limit keys of `packages/config/src/fair-use.ts` with `rate.portal` = 120 a minute,
`chargeRate(c, { tenantId, limits, subject })` in `packages/server/src/limits/rate.ts` with the
subject kind `portal`, `limitsMode`, `over`, the errors `RATE_LIMITED` and `QUOTA_EXCEEDED`, the
answer headers, `setTenantWorkLimit`). T20B and T20D may or may not be merged; nothing here
depends on them. The planner compares both designs' section 10 with the code first.

## Requirements

- **Q20.35 Every portal request is charged.** In `portalRpcStage` and for the host routes, after
  the tenant state is known: `chargeRate` for the tenant bucket (`rate.tenant`), then, when
  `ctx.subject` is set, for the subject with `subject: { kind: 'portal', id: 'u:<portal user id>' }`
  or `'l:<link id>'` (design 2.18; the `l:` form is used once T20D sets `link` subjects). The
  sign-in routes charge the tenant bucket only. The rate headers are set on every answer; in
  `enforce` mode a refusal is `429 RATE_LIMITED` with `Retry-After`; in `observe` mode only
  `over` counts. `setTenantWorkLimit` is called as the member API does, so portal transactions
  share the tenant's concurrency cap.
- **Q20.36 Ceilings.** `packages/config/src/fair-use.ts` gains `portal.users` (default 1,000)
  and `portal.links` (default 1,000) with their meanings. `portalUsers.invite` counts the
  tenant's portal users and, at the ceiling, calls `over` in `observe` mode and refuses with
  `QUOTA_EXCEEDED` (`{ key: 'portal.users', used, limit }`) in `enforce` mode. `portal.links` is
  defined here and checked by T20D's `portalLinks.create` (if T20D is merged first, this track
  adds the check there). `limits.status` lists both keys.
- **Q20.37 The portal app answers limits.** Deferred to UI_DEFERRED.md (owner, 9 December 2026);
  kept for the screens built later: `apps/portal/src/api.ts`: a read refused with `RATE_LIMITED`
  or `TENANT_BUSY` is tried again after `retryAfterSeconds`, twice at most; a write shows the
  catalog text `portal:limits.rateWrite`; the sign-in page shows `portal:limits.rateSignIn`. The
  client's settings page shows `limits:quota.portal.users` on `QUOTA_EXCEEDED`.
- **Q20.38 Tests.** `packages/server/test/portal/rate.test.ts` (KP6: 600 requests in a minute of
  one portal user against 120: 118 to 122 accepted, each refusal with `Retry-After`; a second
  portal user unaffected; another tenant unaffected; `observe` refuses nothing and counts `over`;
  the sign-in routes do not charge a subject); `packages/server/test/portal/quota.test.ts`; the
  T20C cases of design 5.2 in the isolation suite.
- **Q20.39 Documents.** Added lines only: `docs/ARCHITECTURE.md` (portal requests and fair use),
  `docs/RUNBOOK.md` (raising `rate.portal`, `portal.users`, `portal.links` for one tenant with
  `overrides.setLimit`).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP6 portal rate | 600 requests in a minute against `rate.portal` 120: 118 to 122 accepted; every refusal has `Retry-After` | `pnpm test packages/server/test/portal/rate.test.ts` |
| K1 isolation leaks | 0; the T20C cases | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KL3 limit cost | the limit code adds at most 1 ms at p95 to a portal request | `pnpm kpi:limits --gate` (T06C's command; this track adds the portal request to its timing) |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KA browser suite | 100 % pass, none skipped | `pnpm test:e2e` |

## What changes for people using the app

Nothing while the limits are only measured (`observe`, the default until the owner sets
`LIMITS_ENFORCE=1`). In `enforce` mode a portal user who sends more than 120 requests in a minute
sees "Too many requests, try again shortly" for a moment (reads retry by themselves), and an
admin at 1,000 portal users is told the ceiling is reached; staff raise it per tenant.

## Frozen clauses changed

None.

## Out of scope

- Limits per client address (no subject kind for it in T06C).
- A quota on code emails beyond T20A's own throttles.
- Billing portal users (they are not seats).

## Decisions taken by default

- Portal visitors are T06C subjects of kind `portal`, keyed `u:<id>` and `l:<id>`, so they never
  share a bucket with a member or an API key.
- Defaults 120 requests a minute (T06C), 1,000 portal users, 1,000 links (owner, through
  `overrides.setLimit`).
- The sign-in routes are charged to the tenant only: codes are throttled per person by T20A.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T20CS03 | Portal app answers limits: retries of a refused read after `retryAfterSeconds` (twice at most) in `apps/portal/src/api.ts`, `portal:limits.rateWrite` on a write, `portal:limits.rateSignIn` on the sign-in page; `limits:quota.portal.users` on the client's portal settings page on `QUOTA_EXCEEDED`; a case in `e2e/portal/signin.spec.ts` with a stubbed `429` | every `portal.*` procedure (answers `RATE_LIMITED`, `TENANT_BUSY`), `portalUsers.invite` (`QUOTA_EXCEEDED`) |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T20CS04 → T20CS03, T20CS05 → T20CS04, T20CS06 → T20CS05; removed: T20CS03.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T20CS01 | Charging portal requests | build | The charge in `portal/rpc.ts` and for the host routes, headers, the work limit; `rate.test.ts`; the T20C isolation cases; the portal request in `pnpm kpi:limits`. Proven by `pnpm test packages/server/test/portal/rate.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:limits --gate` | opus, high | fable, high | Q20.35, Q20.38 |
| T20CS02 | Ceilings | build | `portal.users`, `portal.links` in `fair-use.ts`; the check in `portalUsers.invite` (and in `portalLinks.create` if T20D is merged); `quota.test.ts`. Proven by it, `pnpm check` | sonnet, high | opus, high | Q20.36, Q20.38 |
| T20CS03 | Harden | harden | Design 5.4 (T20C): the throttles cannot be bypassed by changing case or spaces of the address; the subject keys never collide; repairs. Proven by `pnpm test packages/server/test/portal`, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q20.35, Q20.36 |
| T20CS04 | Acceptance: run and record | accept | Suite `portal:rate` in `tools/accept/suites.json`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,portal:rate --strict`; K3, K5, K6, K7 compared with the start | sonnet, medium | none | all |
| T20CS05 | Documents | docs | The added lines of Q20.39 | sonnet, medium | sonnet, medium | Q20.39 |

Order: T20CS01, then T20CS02, T20CS03, T20CS04, T20CS05.
