# Spec of track TOBX: observability extras (route limiter, readiness)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M7); port list and overlaps: `autobuild/designs/modules-cs.md`. Step ids
`TOBXS01` to `TOBXS06`. No migration. Branch `claude/final-build-tobx`. Suggested priority 6.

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
  per-process limiter (`windowSeconds`, `max`, `maxKeys`, key by address and route, plus the
  hostname on `/api/hooks/*`), from `limiter.ts`; the address from the source's `clientIp`
  (`middleware/client-ip.ts`, trusted proxy hops). Mounted before the host stage on
  `/api/inbox/hooks/*`, `/api/schedule/hooks/*`, `/api/hooks/*` (600 a minute),
  `/api/inbox/widget/session` (20) and `/api/inbox/widget/config` (60), the routes that do not
  exist yet included; message polling is not limited here. A later open route adds its row
  (`docs/HOWTO.md`). `429` with `retry-after` past the limit. The database counters stay the
  deployment-wide limit. (Plan review, 17 December 2026: the whole `/api/inbox/widget/*` is not
  limited, because the widget polls.)
- **Q37.142 Readiness.** `packages/server/src/health/readiness.ts` (pure verdict from facts:
  database reachable, migrations applied, queue lag, dead jobs of the last hour, required
  configuration present; from the source's two `readiness.ts`) and `GET /api/health/ready`
  (`200` or `503`; `{status}` to anyone, `{status, codes}` to the holder of `CRON_SECRET`; no
  tenant data, no secret), beside the existing `routes/health.ts`.
- **Q37.143 Proof.** The source's `observability.test.ts` cases for the ported parts pass.
- **Q37.144 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks (one route without tenant data) | `pnpm kpi:k1` (the `kpi:k1` suite of `pnpm accept:run --strict`); `pnpm kpi:k1 --gate` in TOBXS04 |
| KX1 readiness | each failing fact gives `503` with its code (codes with the `CRON_SECRET` token); all good gives `200` | `pnpm test packages/server/test/health` (`readiness.test.ts`, `ready-route.test.ts`) |
| Browser suite | 0 new tests | with `origin/main` and its merge base present: `git diff --stat origin/main...HEAD -- e2e` and `git status --porcelain -uall -- e2e` empty |

## What changes for people using the app

Nothing visible; the operator gets a readiness answer and floods on open routes stop earlier.

## Frozen clauses changed

None.

## Out of scope

Dashboards and alerts (T11D), a second error reporter, every screen.

## Decisions taken by default

- The limiter's defaults: 120 requests per minute per address and route, 10,000 keys.
- The limits per route, the readiness limits and who sees the codes: `docs/DECISIONS.md`, section
  "Final build, track TOBX".

## Screens for later

None.

## Step outline

`autobuild/plan.json` supersedes this outline (plan review, 17 December 2026). Models: haiku,
sonnet, opus; no fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TOBXS01 | Scrub patterns | build | Added patterns and `test/adapters/scrub.test.ts`. Proven by `pnpm test packages/server/test/adapters/scrub.test.ts` and the F-12 tests | sonnet, high | opus, high | Q37.140, Q37.143 |
| TOBXS02 | Route limiter | build | `route-limiter.ts`, `client-ip.ts`, mounting in `createApp`; tests. Proven by the tests and an app-level check | opus, high | opus, high (independent) | Q37.141, Q37.143 |
| TOBXS03 | Readiness rules | build | `health/readiness.ts` and `readiness.test.ts` (KX1 rules). Proven by the test | sonnet, medium | opus, medium | Q37.142, Q37.143 |
| TOBXS04 | Readiness route | build | `health/facts.ts`, the route, `ready-route.test.ts`, a K1 case. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | opus, high (independent) | Q37.142 |
| TOBXS05 | Acceptance | accept | `e2e` untouched, no migration, reviews applied, KX1, the K1 case, `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict` | haiku, medium | none | all |
| TOBXS06 | Documents | docs | `docs/RUNBOOK.md` (readiness codes, 429), `docs/ARCHITECTURE.md`, `docs/HOWTO.md` (limiting a new open route), `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` and section checks | sonnet, medium | opus, medium | Q37.144 |

Order: as listed.
