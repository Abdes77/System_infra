# Spec of track TINT2: Jobber and ServiceTitan (OAuth integrations)

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M2, 4); port list and overlaps: `autobuild/designs/modules-cs.md`. Step
ids `TINT2S01` to `TINT2S07`. No migration. Branch `claude/final-build-tint2`. Suggested priority 4.

Needs: TINT (the adapter interface, rules, journal) and TOAU (OAuth for connectors). Neither is
merged today. Port source (rule 15): `packages/integrations/src/connectors/{jobber,servicetitan}.ts`
and their cases in `connectors.test.ts` and `testing/fake-crms.ts`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`.

## Requirements

- **Q37.90 Jobber.** Connector `jobber` (`api.getjobber.com`, OAuth code flow through TOAU,
  GraphQL with the version header) and its adapter (clients and requests upsert by email or phone),
  ported; feature `integrations.jobber` (off).
- **Q37.91 ServiceTitan.** Connector `servicetitan` (`api.servicetitan.io`, `auth.servicetitan.io`,
  OAuth client credentials through TOAU, app key header, tenant id setting) and its adapter
  (customers and bookings), ported; feature `integrations.servicetitan` (off).
- **Q37.92 Proof.** The source's cases for both pass against fakes; an expired token is refreshed
  once and the push succeeds; no token in answers or logs. Vendor details checked against the
  vendors' documentation when reachable, otherwise kept with a `HUMAN_TODO` line.
- **Q37.93 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks (no new table; the adapters' calls run in their tenant) | `pnpm kpi:k1 --gate` |
| KI3 adapters | the source's Jobber and ServiceTitan cases pass | `pnpm test packages/server/test/integrations/oauth-adapters.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Records can also be pushed to Jobber and ServiceTitan. No new screen.

## Frozen clauses changed

None.

## Out of scope

Pulling data back; every screen.

## Decisions taken by default

- The vendors' object names stay in the vendor files (the `no-crm-code` exception of TINT covers
  `integrations/adapters/**`; the two connector files are added to it with the same reason).

## Screens for later

None beyond TINT's and TOAU's (the connection page offers "Connect with Jobber").

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TINT2S01 | Jobber connector and adapter | build | Ported files; fake; tests. Proven by the tests | opus, high | opus, medium | Q37.90 |
| TINT2S02 | ServiceTitan connector and adapter | build | Ported files; fake; tests. Proven by the tests | opus, high | opus, medium | Q37.91 |
| TINT2S03 | Refresh and failure cases | build | `oauth-adapters.test.ts` (KI3). Proven by the test | opus, medium | opus, medium | Q37.92 |
| TINT2S04 | Check exception lines | build | The two files in the `no-crm-code` exception, record line in `docs/DECISIONS.md`. Proven by `pnpm check` | sonnet, medium | opus, high, independent (check change; Fable owed) | Q37.92 |
| TINT2S05 | Hardening | harden | No token in answers, logs, audit rows; isolation of the calls. Proven by `pnpm kpi:k1 --gate` | opus, medium | opus, medium | Q37.92 |
| TINT2S06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; KI3; `e2e` untouched | opus, medium | opus, medium | all |
| TINT2S07 | Documents | docs | `docs/HOWTO.md`, `docs/HUMAN_TODO.md` (OAuth apps, sandboxes, live checks), `.env.example`, `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.93 |

Order: TINT2S01 and TINT2S02 (may run at the same time), then in the order listed.

## From TOAU's close (18 December 2026)

Review the constraint on shared client credentials recorded in docs/DECISIONS.md (TOAUS09) before
building on TOAU's OAuth flow, and state in this track's plan how it is kept or changed.
