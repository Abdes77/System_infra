# Spec of track T12F: network allow-lists

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: a tenant on an enterprise plan limits
from which network addresses its members may use the workspace. The design is
`docs/design/part-12.md`, sections 2.23, 3.2 (`1215`), 4.1, 4.3, 5 and 6 (row T12F). Step ids
`T12FS01` to `T12FS06`. Migration `tenant/1215`; no online step. Branch
`claude/final-build-t12f`.

## Where the track starts

Merged before it: T00, T05 (sessions with their methods and limits, `assertFreshSignIn`, the
session middleware `packages/server/src/middleware/session.ts` as T05 left it, the sign-in
settings page). The planner reads T05's session middleware first: the check goes right after
the tenant check of tenancy §6.2.

## Requirements

- **Q12.67 Data.** `tenant/1215_network_policy.sql` exactly as design 3.2; protected; row factory;
  `pnpm db:migrate` twice; migration check.
- **Q12.68 Addresses and ranges.** `packages/server/src/network.ts`: `parseCidr(text)` (IPv4 and
  IPv6, prefix within range, host bits zero, else `invalid_cidr`), `inRanges(address, ranges)`,
  `clientAddress(request)` (the first address of the header `TRUSTED_ADDRESS_HEADER`, default
  `x-forwarded-for`; an IPv4-mapped IPv6 address read as IPv4; none when absent or unparsable).
  A table test covers both families, edges of ranges, mapped addresses and junk.
- **Q12.69 The check.** For a tenant with feature `signin.network` (added, starting off) and a
  policy row: every request with a session of that tenant, and every session creation on its
  hosts (sign-in, hand-off redeem, SSO when present), from an address outside the ranges, or
  with no address, answers `403 NETWORK_NOT_ALLOWED` (a new error code in `@erp/api-contract`)
  before the procedure runs; support sessions under a grant are exempt; members only (a caller
  that is not a member, such as a later portal user, passes `kind: 'portal'` and is not
  checked). The policy is cached 30 seconds per tenant; the request path runs no extra
  statement for a tenant without the feature (counted in a test).
- **Q12.70 Procedures.** `signin.networkGet`, `signin.networkSet` `{ cidrs, version? }`: grant
  `manageMembers`, a fresh sign-in, at most 50 ranges, the saver's own address inside
  (`would_lock_out`), stale version `CONFLICT`, an empty list removes the row. Staff help a
  locked-out tenant by switching the feature off with the existing override; a test proves the
  list is then kept but not checked.
- **Q12.71 Isolation and screens.** K1 cases of design 5.2 for T12F; tenancy §6.2 with its
  record line. The page `apps/client/src/views/settings/network.tsx` (the list, the address the
  admin is using now, the warning before saving), its link from the sign-in settings, its
  accessibility scan and `e2e/network.spec.ts` are deferred to UI_DEFERRED.md (owner, 9 December
  2026); an API-level test sets a list that includes the test address, then one that excludes it
  and is refused with `would_lock_out`.
- **Q12.72 Documents.** Added lines: `docs/ARCHITECTURE.md` section 11, `docs/RUNBOOK.md` (a
  locked-out tenant; the trusted header and what a change of hosting means for it),
  `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (confirm the header on the hosting provider,
  written from memory), `.env.example`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table and two procedures covered | `pnpm kpi:k1 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3 list page | not worse | `pnpm kpi:k3` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Nothing until a plan holds `signin.network` and an admin saves a list. Then requests from
elsewhere are refused at once with a clear message.

## Frozen clauses changed

tenancy.md §6.2 (design section 6, row T12F), in T12FS03.

## Out of scope

Allow-lists for the staff app (decision 014 mentions a gate at the edge: hosting work); ranges
per role; country blocking.

## Decisions taken by default

- The address comes from one trusted header, configurable (design 2.23).
- A request without an address counts as outside.
- Access grants are exempt; the tenant sees every grant.
- The way out of a lock-out is the feature override, so no staff code writes a tenant table.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12FS04 | Client `settings/network`: the allowed address list, the address the admin is using now, the warning before saving, linked from the sign-in settings; accessibility scan; `e2e/network.spec.ts` (`would_lock_out` refusal) | `signin.networkGet`, `signin.networkSet` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12FS05 → T12FS04, T12FS06 → T12FS05, T12FS07 → T12FS06; removed: T12FS04.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12FS01 | Table | build | Migration `1215`, Drizzle, row factory. Proven by `pnpm db:migrate` (twice), `pnpm check`, `pnpm kpi:k1 --gate` | sonnet, medium | opus | Q12.67 |
| T12FS02 | Ranges and addresses | build | `network.ts` and `packages/server/test/network/ranges.test.ts`. Proven by the test | sonnet, high | Fable | Q12.68 |
| T12FS03 | The check and the procedures | build | The middleware check, the error code, the feature key, the cache, the two procedures, isolation inputs and the K1 cases of design 5.2; tenancy §6.2 with a record line; `packages/server/test/network/check.test.ts` (statement count, exemptions, override, `would_lock_out`). Proven by the test, `pnpm test:contract`, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.69, Q12.70, Q12.71 |
| T12FS04 | Integration and harden | integrate | The check with sign-in, hand-off and (if merged) SSO; repairs of what the reviews left open. Proven by `pnpm verify`, `pnpm test:e2e` | opus, medium | Fable | Q12.69 |
| T12FS05 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k4 --strict`; K3 read; `--floor --raise` | sonnet, medium | none | all |
| T12FS06 | Documents | docs | The added lines of Q12.72 | sonnet, medium | sonnet | Q12.72 |

Order: S01 to S06 in sequence; S02 may run before S01.
