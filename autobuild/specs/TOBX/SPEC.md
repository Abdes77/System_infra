# Spec of track TOBX: observability extras (route limiter, readiness)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M7); port list and overlaps: `autobuild/designs/modules-cs.md`. Step ids
`TOBXS01` to `TOBXS05`. No migration. Branch `claude/final-build-tobx`. Suggested priority 6.

Needs, all merged: T00, TOBS (error reports to Sentry). Port source (rule 15):
`packages/observability/src/{limiter,readiness}.ts`, `apps/web/src/server/health/readiness.ts`
and their tests, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`. Not ported: the source's
`sentry.ts`, `scrub.ts`, `reporting.ts` (TOBS and `adapters/scrub.ts` do the same; TOBXS01 compares
the scrub patterns and adds any the platform lacks, with tests).

## Overlap

T11D (prepared: health, alerts, hourly isolation check) owns dashboards and alerts. This track adds
only the readiness endpoint T11D may read and a limiter for open routes; it changes no T11D file.

## Requirements

- **Q37.140 Scrub patterns.** Every pattern of the source's `scrub.ts` that `adapters/scrub.ts`
  lacks is added with a test (for example phone numbers, bearer headers); linear-time patterns.
- **Q37.141 Route limiter.** `packages/server/src/middleware/route-limiter.ts`: a fixed-window,
  per-process limiter (`windowSeconds`, `max`, `maxKeys`, key by address and route), from
  `limiter.ts`; mounted in front of the open webhook and widget routes when they exist
  (`/api/inbox/hooks/*`, `/api/inbox/widget/*`, `/api/schedule/hooks/*`; a route that does not
  exist yet gets it when it is built, by the line in `docs/HOWTO.md`); `429` past the limit. The
  database counters stay the deployment-wide limit.
- **Q37.142 Readiness.** `packages/server/src/health/readiness.ts` (pure verdict from facts:
  database reachable, migrations applied, queue lag, dead jobs, required configuration present;
  from the source's two `readiness.ts`) and `GET /api/health/ready` (`200` or `503` with codes
  only, no tenant data, no secret), beside the existing `routes/health.ts`.
- **Q37.143 Proof.** The source's `observability.test.ts` cases for the ported parts pass.
- **Q37.144 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks (one route without tenant data) | `pnpm kpi:k1 --gate` |
| KX1 readiness | each failing fact gives `503` with its code; all good gives `200` | `pnpm test packages/server/test/health/readiness.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Nothing visible; the operator gets a readiness answer and floods on open routes stop earlier.

## Frozen clauses changed

None.

## Out of scope

Dashboards and alerts (T11D), a second error reporter, every screen.

## Decisions taken by default

- The limiter's defaults: 120 requests per minute per address and route, 10,000 keys.

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TOBXS01 | Scrub patterns | build | Added patterns and tests. Proven by `pnpm test packages/server/test/adapters` | sonnet, high | opus, medium | Q37.140 |
| TOBXS02 | Route limiter | build | `route-limiter.ts`, mounting on the open routes that exist, `docs/HOWTO.md` line; tests. Proven by the tests | opus, medium | opus, medium | Q37.141 |
| TOBXS03 | Readiness | build | `health/readiness.ts`, the route; `readiness.test.ts` (KX1). Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | opus, medium | Q37.142, Q37.143 |
| TOBXS04 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`; KX1; `e2e` untouched | opus, medium | opus, medium | all |
| TOBXS05 | Documents | docs | `docs/RUNBOOK.md` (readiness codes), `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.144 |

Order: as listed.
