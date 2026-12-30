# Spec of track T20D: public links

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md` ("public links
with expiry"): the fourth of five tracks. A member shares one record through an address with a
secret token; whoever opens it sees one page of the tenant's portal, read-only, with no
sign-in, until the link expires or is revoked. The design is `docs/design/part-20.md` (sections
2.19 to 2.22, 3.2, 4.3 to 4.5, 4.7, 4.8, 5, 6, 9); it holds the exact names. Step ids `T20DS01`
to `T20DS07`. Migration: tenant `2001_portal_links.sql`; no online step. Branch
`claude/final-build-t20d`.

Words: a *link role* is the portal role a link is viewed with. *Restrict*: `restrictRecord`
narrows a policy so that the linked record's type admits that one record only.

## Where the track starts

Merged before it: T20A (portal API, portal app, `PortalContext` with `link` and `subject`),
T20B (portal roles with `audience: 'portal'`, `user.portalRecord`, `loadPortalAccess`,
`withPortalAccess`, the portal data procedures `portal.config`, `portal.records.*`,
`portal.files.*` with meta access `session-or-link`, `apps/portal/src/runtime-api.ts` and
`/p/$pageId`), and through T20B: T12D (`covers`, named action `export`, `store.allows`), T12C
(`via`, role variables), T04 (`readOnlyPolicy`, pages per role), T03 (files); T20C (portal
requests charged per subject; the limit key `portal.links`). The planner compares design section
10 with the code first.

What is true before it: every portal procedure with access `session-or-link` behaves as
`session`, because no link exists; `portal.me` answers `link: null`.

## Requirements

- **Q20.40 The table.** Migration `packages/db/migrations/tenant/2001_portal_links.sql` exactly as
  design 3.2, Drizzle description, row factory, the K1 table case.
- **Q20.41 Restrict.** `packages/permissions/src/portal.ts`: `restrictRecord(policy, typeId,
  recordId)` exactly as design 4.5 (the record's id joined to each allowing action's `when` and to
  each `via` branch's `when`; other types, `hidden` and `readonly` unchanged; a combination past
  the expression limits allows nothing). Pure, browser-safe. Table test
  `packages/permissions/test/portal-restrict.test.ts` (rules with `when`, with `via`, with both,
  with neither, refused, `OWN_RECORDS`).
- **Q20.42 Creating a link.** `portalLinks.create` exactly as design 4.4 and the rules of 2.20:
  feature `portal.links`; any member; the record readable through the caller's store
  (`unknown_record`); `store.allows(typeId, 'export', recordId)` (`FORBIDDEN`); the role a live
  portal role (`not_portal_role`) that allows `read` on the type (`role_cannot_read`) and is
  covered by the caller (`exceeds_own_rights`); the page live and kept by the portal resolution for
  that role (`unknown_page`; absent `pageId`: the role's `homePageId`), with an `id` parameter
  (`paramName` given, else the first required `id` parameter, else the first;
  `page_has_no_record_param`); `expiresAt` between 1 hour and `portal.linkMaxDays` days ahead
  (limit key, default 90; `expiry_out_of_range`); at most `portal.links` active links (T20C's
  check). One `commitChange` (action `portal.link.create`, audit detail without the token, event
  `portal.link.created`). The token (32 random bytes, base64url) is returned once inside `url`
  (`https://<portal host>/l/<token>`); only its SHA-256 is stored.
- **Q20.43 Listing and revoking.** `portalLinks.list` (all links for `manageMembers`, else the
  caller's own; `state` computed) and `portalLinks.revoke` (creator or `manageMembers`; else
  `NOT_FOUND`; action `portal.link.revoke`, event `portal.link.revoked`).
- **Q20.44 Link requests.** `packages/server/src/portal/link.ts`: a request with the header
  `x-portal-link` to a procedure with access `session-or-link` is a link request whatever cookie
  it carries: `readPortalLink(db, token)` reads the row by `(tenant_id, token_hash)` with
  `expires_at > now()` and `revoked_at is null`, on every request, never cached; no row:
  `404 NOT_FOUND`. `withLinkAccess(ctx)`: configuration resolved for the link role with audience
  `portal`, policy `readOnlyPolicy(restrictRecord(<the role's policy built with user = { id: link
  id, portalRecord: record id }>, typeId, recordId))`, the store with actor `{ userId: link id,
  staffId: null, requestId }`, grants false, `ctx.link` and `ctx.subject = { kind: 'link', id }`.
  A procedure with access `session` given a link header: `401`. `portal.linkOpen` as design 4.3.
  Usage metric `portal_link_opens` counted on `linkOpen`; nothing else is written.
- **Q20.45 The link page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/portal`: `/l/$token` stores the token in `sessionStorage`, replaces
  the address with `/l`, sends `x-portal-link` on every call, calls `portal.linkOpen`, then
  draws the link's page with `paramName` = the record id through `AppRuntime`, without the
  navigation and the person's menu; an expired or revoked link shows "This link has ended".
  `vercel.json` keeps `Referrer-Policy: no-referrer`.
- **Q20.46 The links page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/client/src/views/settings/portal-links.tsx` (route
  `/settings/portal/links`, feature `portal.links`) as design 4.8: list, new link, the address
  shown once with a copy button, revoke. One link from the portal settings page. Text from the
  catalog.
- **Q20.47 The matrix grows.** `packages/permissions/test/matrix/portal.test.ts` gains the link
  cases of design 5.3 (at least 150): the linked record, another record of the type, a line through
  `via`, every write refused; K2 reads them.
- **Q20.48 Isolation.** The T20D cases of design 5.2; the isolation world gains `portalLinkId`;
  the three member procedures and `portal.linkOpen` have their cases.
- **Q20.49 Frozen clause.** permissions.md gains the clause "Public links" in §5 (design section
  6, next free number) with its `- CONTRACT` line and the review report of its step.
- **Q20.50 Browser suites, documents.** Added lines only: `docs/ARCHITECTURE.md`,
  `docs/THREAT_MODEL.md` (anonymous access, the token, revocation bound), `docs/HUMAN_TODO.md`
  (design section 8, line 5 for `portal.links`). The browser suites (`e2e/portal/links.spec.ts`:
  a member shares a quote, a fresh browser opens it and sees that quote and its lines only,
  cannot change anything, the member revokes it, the next request shows "This link has ended";
  the two pages in `e2e/a11y/portal.spec.ts`) are deferred to UI_DEFERRED.md (owner, 9 December
  2026); the same flow is proven at API level by the tests of T20DS03 and T20DS04.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table, three member procedures and `portal.linkOpen` covered; the T20D cases | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, at least 150 link cases added | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (one migration) | `pnpm kpi:k4 --gate` |
| KP4 link end | an expired or revoked link refused at the first request after; 0 writes on any link request | `pnpm test packages/server/test/portal/links.test.ts` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KA, KB | browser suite 100 %, none skipped; 0 serious or critical accessibility findings (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch `portal.links` on. Then members find "Links" beside the portal
settings: they choose a record they may export, a portal role and an expiry, and copy an address
that is shown once. Whoever opens it sees that record's page, read-only, until it expires or is
revoked.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/permissions.md` | new clause of §5 "Public links" | T20DS02 |

Expected to pass unchanged: every frozen test.

## Out of scope

- Links that create records (public forms), links to a file or a PDF alone, links without
  expiry, links protected by a password or an email check.
- Counting opens per link (only the tenant's usage counter).
- Search-engine indexing (every answer is `noindex`).

## Decisions taken by default

- A link shows one record through a portal role, restricted to that record and read-only.
- The creator must read and export the record and cover the role; any member may create one.
- Expiry 1 hour to 90 days (owner, through `portal.linkMaxDays`); at most 1,000 active links
  (T20C).
- The token travels in a header after the first load, never in a query string; the row is read on
  every request.
- No server-side rendering of link pages.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T20DS05 | Portal link page `/l/$token` → `/l` (token in `sessionStorage`, header `x-portal-link`), draws the link's page for the record through `AppRuntime` without navigation and person menu; "This link has ended" | `portal.linkOpen`, `portal.records.*` with `x-portal-link` |
| old T20DS06 | Client `/settings/portal/links` (feature `portal.links`, design 4.8): list, new link, address shown once with a copy button, revoke; a link from the portal settings page | `portalLinks.list`, `portalLinks.create`, `portalLinks.revoke` |
| old T20DS07 | `e2e/portal/links.spec.ts` and the two pages in `e2e/a11y/portal.spec.ts` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T20DS08 → T20DS05, T20DS09 → T20DS06, T20DS10 → T20DS07; removed: T20DS05, T20DS06, T20DS07.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

Step ids as planned on 24 December 2026 (`autobuild/plan.json`; T20DS02, T20DS03 and T20DS04 of the first outline are split).
Where a brief in `autobuild/steps/` or `autobuild/steps/T20D-gate.md` differs from a requirement above or from the design, the
brief wins: the reasons are in `autobuild/PLAN_REVIEW.md` and become `- T20D:` lines of `docs/DECISIONS.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T20DS01 | The table | build | Migration `2001`, Drizzle description, row factory, restore manifest, the K1 table case | opus, high | fable, high | Q20.40 |
| T20DS02a | `restrictRecord` | build | The pure function, `portal-restrict.test.ts`, at least 150 link cases of the matrix | opus, high | fable, high | Q20.41, Q20.47 |
| T20DS02b | `loadLinkAccess` and the clause | build | The access of a link, its faults, `linkChoices`, the cache mark; permissions.md clause with its record line | opus, high | fable, high | Q20.41, Q20.44, Q20.49 |
| T20DS03a | Creating a link | build | Feature key `portal.links`, limit key `portal.linkMaxDays`; `portalLinks.options` and `.create`; isolation inputs | opus, high | fable, high | Q20.42, Q20.46, Q20.48 |
| T20DS03b | Listing, revoking, ends | build | `portalLinks.list` and `.revoke`; removal of the creator revokes, single sign-on included | opus, high | fable, high | Q20.43, Q20.46, Q20.48 |
| T20DS04a | Limits of link requests | build | `rate.links` per address, `rate.linksTenant`, `rate.perLink`, always acting, never the members' bucket | opus, high | fable, high | Q20.44 |
| T20DS04b | A link request | build | `portal/link.ts`, the link path in `portalRpcStage`, `portal.linkOpen`, `links.test.ts` with KP4 | opus, high | fable, high | Q20.44, Q20.45, Q20.48 |
| T20DS04c | What a link reads | build | Records and files for a link; no member named; `portal.config` still refused | opus, high | fable, high | Q20.44, Q20.45, Q20.48 |
| T20DS04d | What a link's configuration holds | build | The lists of what may stand in it, the trimming, `portal.config` for a link, the clause | opus, high | fable, high | Q20.44, Q20.45, Q20.48 |
| T20DS05 | Harden | harden | Every T20D case of design 5.2 and point of 5.4; `docs/THREAT_MODEL.md`; repairs | opus, high | fable, high | Q20.41 to Q20.44, Q20.48 |
| T20DS06 | Acceptance: run and record | accept | The suites of the core list this track touches, the full `pnpm verify`, KP4 from `links.test.ts` (no suite `portal:links`), K3 and K5 to K7 against the start | sonnet, medium | none | all |
| T20DS07 | Documents | docs | The added lines of Q20.50 | sonnet, medium | opus, high | Q20.50 |

Order and dependencies: T20DS01, T20DS02a and T20DS04a are independent; T20DS02b after T20DS02a; T20DS03a after T20DS01 and
T20DS02b; T20DS03b after T20DS03a; T20DS04b after T20DS02b, T20DS03a and T20DS04a; T20DS04c after T20DS04b; T20DS04d after
T20DS04c; T20DS05 after T20DS03b and T20DS04d; then T20DS06, T20DS07. One step runs at a time.
