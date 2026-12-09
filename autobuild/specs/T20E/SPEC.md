# Spec of track T20E: the portal on the tenant's own domain

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md`: the fifth of
five tracks. A tenant can serve its portal at a name of its own (`portal.acme.com`), with the
same proof, checks and expiry as a workspace's custom domain. The design is
`docs/design/part-20.md` (sections 2.3, 2.23, 3.3, 4.2, 4.4, 4.8, 5, 6, 8); the custom-domain
rules it mirrors are `docs/design/part-01.md` (item 1.10, design 2.7, migration `0104`). Step ids
`T20ES01` to `T20ES06`. Migration: platform `2002_portal_domains.sql`; no online step. Branch
`claude/final-build-t20e`.

## Where the track starts

Merged before it: T20A (`resolvePortalHost` in `packages/server/src/portal/host.ts` with the
default address only, `portal_sessions.host`, the portal app and its hosting entry) and T01A
(the custom-domain lifecycle: `platform_api.domain_request`, `domain_activate`,
`domain_check_record`, `domain_deactivate`, `domain_due`, the periodic check on `domain_due` and
its warning emails, the hosting adapter's DNS check `checkDomain`, `HOSTING_CNAME_TARGET`,
`platform.reserved_subdomains` with `RESERVED_SUBDOMAINS` and `isReservedSubdomain`, the
settings page `apps/client/src/views/settings/domain.tsx`). The planner reads T01A's code for the
exact bodies and the periodic mechanism (a job or a cron entry) and mirrors them; where this spec
and the code differ in a name, the code is right.

## Requirements

- **Q20.51 Table and functions.** `packages/db/migrations/platform/2002_portal_domains.sql`
  exactly as design 3.3: `platform.portal_domains`; the six `platform_api.portal_domain_*`
  functions with the behaviour of the table there (each `security definer`, fixed
  `search_path`, granted by name to both app roles, never overloaded); `create or replace` of
  `domain_request` with its signature and T01A's body plus the refusal of a hostname of
  `portal_domains`; the reserved name `portal` in the table and in `RESERVED_SUBDOMAINS`, with the
  guard. `packages/db/src/platform-api.ts` and `contract.ts` gain the typed wrappers;
  `packages/db/test/portal-domains.test.ts` covers each result, error and the uniqueness across
  both tables under two concurrent requests.
- **Q20.52 Resolution.** `resolvePortalHost(hostname)`: a hostname that is not
  `<label>.<PORTAL_DOMAIN>` goes to `portal_domain_resolve` (cached 30 s per process like the
  tenant runtime); a pending, unknown or removed name: `404`. A workspace hostname never resolves
  as a portal and a portal hostname never through `resolveTenant`.
- **Q20.53 The hosting project.** The hosting adapter (`packages/server/src/adapters/hosting.ts`)
  takes the project: `addDomain`, `checkDomain` and `removeDomain` for a portal domain use
  `HOSTING_PORTAL_PROJECT_ID` (client project setting in `.env.example`); the mock keeps the two
  projects apart. Without the setting in production, `portalDomains.request` answers
  `NOT_FOUND` like a missing feature.
- **Q20.54 Procedures.** `portalDomains.list`, `request`, `verify`, `remove` in
  `packages/api-contract/src/contract/portal-domains.ts` and
  `packages/server/src/procedures/portal-domains.ts`, feature `portal.domains` (new key, starting
  off), grant `customize`, inputs and outputs as `domains.*`. `remove` and every deactivation
  (expiry, 48 hours of failure) delete the tenant's `portal_sessions` of that host in one
  `commitChange` (action `portal.domain.removed`). The periodic check of T01A also takes
  `portal_domain_due` for tenants with `portal.domains`, and the warning emails say "portal
  address". An outbox handler or job added for this gets its K1 case.
- **Q20.55 The page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/client/src/views/settings/portal-domain.tsx`, the counterpart of
  `views/settings/domain.tsx` (the DNS record to create, state, failing since, expiry), linked
  from the portal settings page; catalog text.
- **Q20.56 Isolation.** The T20E cases of design 5.2: B cannot request, verify or remove A's
  portal domain; a workspace hostname cannot become a portal domain and the reverse; after removal
  no portal session of that host is accepted; the new procedures and functions have their cases
  (`isolation-inputs/portal-domains.ts`, `platform-api.ts` entries).
- **Q20.57 Frozen clauses.** tenancy §3 (the six rows and the `domain_request` sentence) and
  `packages/db/test/contract/client-role.allow.json` (six `EXECUTE` lines), each with its
  `- CONTRACT` line and the review report of its step.
- **Q20.58 Browser suite, documents.** (The browser suite `e2e/portal/domain.spec.ts` is deferred to UI_DEFERRED.md, owner 9 December 2026; request, verify, the portal answering on the new name, remove and the session ending there are proven by API-level tests with the hosting mock.) Added lines only: `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`,
  `docs/HUMAN_TODO.md` (design section 8, line 4 and the `portal.domains` part of line 5).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; four member procedures and six platform functions covered; the T20E cases | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (one migration that replaces a function body) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KA, KB | browser suite 100 %, none skipped; 0 serious or critical accessibility findings (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch `portal.domains` on. Then an admin can connect a name of the tenant's
own to the portal, with the same two DNS steps as for the workspace. People already signed in to
the portal on the default address stay signed in there; the new name needs its own sign-in. The
subdomain `portal` can no longer be chosen by a new tenant.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3 (six function rows; `domain_request` refuses a portal domain) | T20ES01 |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.2 (six `EXECUTE` lines) | T20ES01 |

## Out of scope

- A bare root domain or a wildcard as a portal name (decision 015).
- More than five portal names per tenant.
- Moving a name between the workspace and the portal (remove it, then request it on the other).

## Decisions taken by default

- Portal names live in their own table, so a hostname is a workspace or a portal, never both.
- The same proof, checks, warnings and expiry as T01A's custom domains; grant `customize`, as
  `domains.*`.
- The portal hosting project is a separate project (`HOSTING_PORTAL_PROJECT_ID`).
- `portal` is a reserved subdomain.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T20ES04, T20ES05 | Client `settings/portal-domain` (counterpart of `settings/domain`: the DNS record to create, state, failing since, expiry), linked from the portal settings page; `e2e/portal/domain.spec.ts` with the hosting mock; the page in `e2e/a11y/portal.spec.ts` | `portalDomains.list`, `portalDomains.request`, `portalDomains.verify`, `portalDomains.remove` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T20ES06 → T20ES04, T20ES07 → T20ES05, T20ES08 → T20ES06; removed: T20ES04, T20ES05.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T20ES01 | Table, functions, reserved name | build | Migration `2002`, typed wrappers, `portal-domains.test.ts`, `client-role.allow.json` and tenancy §3 with record lines, the K1 function cases. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q20.51, Q20.57 |
| T20ES02 | Resolution of portal names | build | The custom path of `resolvePortalHost`; `packages/server/test/portal/custom-host.test.ts`. Proven by it, `pnpm test packages/server/test/portal` | opus, high | fable, high | Q20.52 |
| T20ES03 | Hosting project and procedures | build | The adapter's project choice and mock; feature key `portal.domains`; `portalDomains.*`; session removal on every deactivation path; the periodic check and warnings; `packages/server/test/procedures/portal-domains.test.ts`; isolation inputs. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q20.53, Q20.54, Q20.56 |
| T20ES04 | Harden | harden | Design 5.2 and 5.4 (T20E) present and passing; repairs; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q20.51 to Q20.54, Q20.56 |
| T20ES05 | Acceptance: run and record | accept | Suite `portal:domains` in `tools/accept/suites.json`; `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,portal:containment,portal:domains --strict`; K3, K5, K6, K7 compared with the start | sonnet, medium | none | all |
| T20ES06 | Documents | docs | The added lines of Q20.58 | sonnet, medium | sonnet, medium | Q20.58 |

Order: T20ES01, T20ES02, T20ES03, then T20ES04, T20ES05, T20ES06.

## Rule from track T01A (9 December 2026)

Migration `0126` (track T01A) restores `provision_tenant`, `signup_insert` and `domain_request`
with the safe search path (ending in `pg_temp`) after TSEC1's `0090`. A track that changes any of
these three functions re-creates it in a migration numbered after `0126` within its own block,
keeps finding F-02 closed (its test stays green) and keeps the `pg_temp` rule of TSEC1's catalog
check. Do not reuse migration number `1499` (T01A used it inside part 14's block).
