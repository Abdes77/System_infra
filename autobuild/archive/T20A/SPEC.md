# Spec of track T20A: portal sign-in and address

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md`: the first of five
tracks (T20A to T20E). This track gives a tenant a portal for people outside the company, at an
address of its own, with portal users who sign in by an emailed code. It shows them no data
yet: roles and pages for the portal come with T20B. The design is `docs/design/part-20.md`
(sections 2.1 to 2.8, 3.1, 4.1 to 4.4, 4.7 to 4.9, 5, 6, 8, 9, 10); it holds the exact names,
and this spec points at its sections. Step ids `T20AS01` to `T20AS13`. Migration: tenant
`2000_portal_identities.sql`; no online step. Branch `claude/final-build-t20a`.

Words: a *portal user* is a person outside the tenant who signs in to its portal; they exist
only as a row of `tenant.portal_users`, never in schema `auth`, never as a member. A *portal
host* is `<subdomain>.<PORTAL_DOMAIN>` (locally `acme.portal.localhost:3002`). The *member
API* is today's client API (`createApp`); the *portal API* is the new `createPortalApp`.

## Where the track starts

It needs nothing that is not merged: `main` holds the MVP and track T00. From T00 it uses the
frozen-contract guard (`pnpm contract:record`, `- CONTRACT` lines in `docs/DECISIONS.md`,
`node tools/checks/frozen.mjs --reviewed`), `--gate` on the KPI commands and
`pnpm accept:run --only <suites> --strict`.

What exists: `resolveTenant(hostname)` (tenancy §4.2), `getTenantDb`, `commitChange`,
`sendEmail` with the fake inbox, the record store (`ctx.store.get` checks the linked record),
the member API's request path (`packages/server/src/app.ts`, `middleware/*.ts`), the isolation
suite (`packages/server/test/isolation`, inputs in `isolation-inputs/*.ts`, K1 coverage in
`tools/kpi/k1.mjs`), the contract export (`tools/contract/current.mjs`), the checks of
`tools/checks/` (`markers`, `deploy-config`, `env-example`, `imports` through
`.dependency-cruiser.cjs`), the local stack (`tools/dev/stack.mjs`, `PORTS` in
`tools/dev/lib.mjs`).

Tracks that may merge into `main` while this one runs, and what to do then (rule 10 of
`autobuild/CHAIN.md`: a check that grows is satisfied, never weakened): T01A brings
`tenantDomain()` (use it in `portalDomain()` in place of `appDomain()`), `effect` in
`ProcedureMeta` (give the new member procedures `effect`), `TENANT_READ_ONLY` and the
`restricted` stage (portal procedures with `effect: 'change'` refuse in it), and the reserved
names; T02A brings a K1 case per job (this track adds no job); T04 changes `GRANT_KEYS` (the
member procedures here use `manageMembers`, which stays); T12I may bring a catalogue of tenant
tables for erasure (add the four tables in the form its check asks). The planner compares
design section 10 ("Assumed about parts not built") with the code first.

## Requirements

- **Q20.1 Tables.** Migration `packages/db/migrations/tenant/2000_portal_identities.sql`
  exactly as design 3.1 (`portal_settings`, `portal_users`, `portal_codes`, `portal_sessions`,
  their indexes and checks, `tenant_fn.protect` on each, the grant lines of `docs/HOWTO.md`);
  Drizzle descriptions in `packages/db/src/schema/tenant.ts`; a row factory per table in
  `packages/db/test/tenant-rows.ts`. `pnpm db:migrate` twice, the migration check and the
  frozen `rls-catalog.test.ts` pass; `packages/db/test/portal-tables.test.ts` proves the checks
  (lower-case email, unique per tenant, status values, the record pair) and the cascades.
- **Q20.2 Portal address.** `packages/server/src/portal/domain.ts`: `portalDomain()`
  (`PORTAL_DOMAIN`, else `portal.<tenant domain>`; in production a value at or under
  `APP_DOMAIN` that is not under the tenant domain refuses to start, so portal pages never share
  a site with the platform's own addresses), `portalLabelOf(hostname)` (exactly one
  label before `.<portalDomain()>`, lower case, port and one trailing dot ignored; anything else
  null), `portalHostFor(subdomain)`, `portalUrlFor(subdomain, path)`. `host.ts`:
  `resolvePortalHost(hostname)` maps the label to `<label>.<tenant domain without port>` and calls
  `resolveTenant`; `portalHostStage()` answers `404` for an unknown or closed tenant and honours
  `__tenant`/`x-tenant` only under the member API's `previewAllowed()` rule. Tested with case,
  ports, trailing dots, two labels, punycode labels, an empty label, the preview rule.
- **Q20.3 The portal API.** `packages/server/src/portal/app.ts`: `createPortalApp(deps?)` in the
  order of design 4.2: request id `p-<newId()>` (a sent `x-request-id` is ignored), the security
  headers plus `x-robots-tag: noindex, nofollow` and `cache-control: private, no-store`, the
  origin check, the 2 MB body limit, the build check, open routes, `portalHostStage`, usage, host
  routes, `portalStateStage`, `/api/rpc/*`, everything else `404`. The four helpers shared with
  `createApp` move to `packages/server/src/middleware/common.ts`; `createApp` behaves exactly as
  before (its tests pass unchanged). `packages/server/package.json` exports `./portal`
  (`src/portal/index.ts`). A rule in `.dependency-cruiser.cjs`: `packages/server/src/portal/**`
  imports nothing from `packages/server/src/{auth,billing,procedures}/**`.
- **Q20.4 Gate and lock.** `portalStateStage()` (`state.ts`): no feature `portal`, no
  `portal_settings` row or `enabled` false, a closed tenant: `404` on every route including the
  sign-in routes and the bootstrap; `tenant_runtime.locked`: `402 TENANT_LOCKED` on every route
  but `GET /api/portal/bootstrap` (which says `locked: true`). The settings row is read at most
  every 30 s per tenant per process and dropped in the process that writes it. With T01A merged:
  `effect: 'change'` procedures answer `TENANT_READ_ONLY` in the `restricted` stage.
- **Q20.5 Bootstrap and logo.** `GET /api/portal/bootstrap` → `{ name, title, logoUrl, colors,
  remember, locked }` (design 4.2; from the host's `TenantRef` and the settings row); `GET
  /api/portal/logo` serves only the branding's `logoFileId` through `readFile`; `GET /api/health`
  as the member API's. Route modules in `packages/server/src/portal/routes/index.ts`
  (`portalRoutes`, `PortalRouteModule` with stages `open` and `host`).
- **Q20.6 Code start.** `POST /api/portal/signin/start { email }` follows design 2.5 rules 1 to 3:
  only an `invited` or `active` portal user of the host's tenant gets a code; at most 5 codes an
  hour per user and 200 an hour per tenant; one `commitChange` (action `portal.signin.code`,
  audit detail `{ portalUserId }`, event `portal.signin.code_issued`) that also deletes the
  user's code rows older than 24 hours; the code stored only as SHA-256 of
  `<challengeId>:<code>`; valid 10 minutes. The answer is `200 { challengeId }` in every case,
  never before 800 ms. Constants in `signin.ts` as named in design 4.2.
- **Q20.7 Code verify.** `POST /api/portal/signin/verify { challengeId, code, remember? }`
  follows design 2.5 rule 4: no row, no write; otherwise one `commitChange` whose `apply`
  counts the attempt with the guarded `update … attempts < 5 returning`, compares in constant
  time, and on a match marks the code used, creates the session, sets the user `active`
  (`activated_at` once) and `last_signin_at`, deletes the user's expired sessions. A wrong code
  never throws inside `apply`, so the counted attempt is committed. Every failure is
  `400 CODE_INVALID`. Two verifies of one code at once create one session at most (a test with
  two concurrent calls).
- **Q20.8 Sessions.** Design 2.7: a 32-byte token in the host-only cookie `erp_portal`
  (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` except plain `http` on a `localhost` name;
  `Max-Age` only with "Stay signed in"); stored as SHA-256; `expires_at` from `session_hours`
  or, when the person asked and `remember_days` is set, `remember_days`; `host`, `remember`,
  `user_agent` (300 characters at most) stored. A request reads the session with one statement
  (`readPortalSession`, design 4.2) and writes nothing. `POST /api/portal/signout` deletes the row
  (action `portal.signout`, event `portal.session.ended`) and clears the cookie.
- **Q20.9 The portal contract and its stage.** `packages/api-contract/src/portal/meta.ts`
  (`PortalProcedureMeta`, `portalProcedure`) and `contract.ts` (`portalContract`,
  `PortalContract`, re-exported by `@erp/api-contract`); `packages/server/src/portal/rpc.ts`
  (`portalRpcStage`) and `context.ts` (`PortalContext` with every member of design 4.2;
  `config`, `schema`, `policy`, `store` null and `link` null in this track). Procedures
  `portal.me` and `portal.profileSet` exactly as design 4.3 (`record.label` null,
  `configVersion` 0, `features` cut to `core` and the `portal*` keys). Access `session` without a
  valid session: `401 UNAUTHENTICATED`; an unknown path: `404`.
- **Q20.10 Portal settings for members.** `portalSettings.get` and `portalSettings.set` (design
  4.4; contract `packages/api-contract/src/contract/portal-users.ts`, handlers
  `packages/server/src/procedures/portal-settings.ts`): feature `portal`, grant `manageMembers`;
  `set` is one `commitChange`, cuts existing sessions to shorter limits, deletes every portal
  session when the portal is switched off, refuses a stale `version` with `CONFLICT`; `title` is
  checked as a `LocalizedText`. Feature key `portal` in `packages/config/src/features.ts`,
  starting off.
- **Q20.11 Portal users for members.** `portalUsers.list`, `invite`, `update`, `disable`,
  `enable`, `remove`, `resendInvitation`, `sessionsEnd` exactly as design 4.4, without `roleIds`
  (T20B adds them; the input member is not declared yet), handlers in
  `packages/server/src/procedures/portal-users.ts`. Every write is one `commitChange` whose
  audit detail never holds the email address. `record` must be a record the caller's own store
  can `get` (`unknown_record`). The linked record's label comes from the caller's store.
  `invite` sends the invitation; `resendInvitation` at most 5 times in 24 hours per user.
- **Q20.12 Emails.** `packages/server/src/portal/emails.ts` (`sendPortalCode`,
  `sendPortalInvitation`), templates `packages/server/src/emails/portal-code.tsx` and
  `portal-invitation.tsx` on the existing layout, texts `portalCode.*` and `portalInvitation.*`
  in `packages/server/src/emails/locales/en.json` (the literal-text check finds them). The
  invitation links to `https://<portal host>/signin#email=<address>`. A live test
  `packages/server/test/live/portal.live.test.ts` (run by `pnpm test:live portal`, skipped
  without `LIVE_EMAIL_TO`) sends one real code.
- **Q20.13 Isolation.** `tools/kpi/k1.mjs` counts the portal contract's procedures as tenant
  procedures (by path, `portal.me`); the isolation world gains `portalHost` and `portalUserId`;
  `packages/server/test/isolation/portal.test.ts` with `isolation-inputs/portal.ts` (portal
  contract) and `isolation-inputs/portal-users.ts` (member procedures) covers every new table and
  procedure and every T20A case of design 5.2.
- **Q20.14 Contract export.** `tools/contract/current.mjs` returns `{ tenant, admin, portal }`;
  `pnpm contract:export` also writes `contracts/<date>-<build id>-portal.json`; `pnpm
  check:contract` compares the portal contract with its exports of the last 30 days and passes
  with none.
- **Q20.15 The portal app.** `apps/portal` as design 4.7 for its API only: `server/index.ts`,
  `api/index.ts`, `vercel.json`, `package.json`, `tsconfig.json`.
  `tools/checks/deploy-config.mjs` covers `apps/portal` (no cron entry, the two extra headers).
  `PORTS.portalApi` 3102; `pnpm dev:stack` starts it and sets `PORTAL_DOMAIN`; `.env.e2e`
  likewise; `.env.example` has `PORTAL_DOMAIN` and the env check accepts the project name
  `portal`; the seed switches the portal on for no tenant. The portal app's screens
  (`vite.config.ts`, `index.html`, `src/api.ts`, routes `/signin`, `/`, `/profile`, the
  not-found and "portal unavailable" pages, `views/shell.tsx`, theme, catalog namespace
  `portal`, `PORTS.portalApp` 3002), the markers check and dependency rule over
  `apps/portal/dist` and `pnpm bundle:report -- --app portal` (KP5) are deferred to
  UI_DEFERRED.md (owner, 9 December 2026).
- **Q20.16 The settings page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: `apps/client/src/views/settings/portal.tsx` (route
  `/settings/portal`, design 4.8 without roles), one link in the settings menu of
  `views/shell.tsx` shown with the feature `portal` and `manageMembers`; text from the catalog.
- **Q20.17 Frozen clauses.** tenancy §6 gains the clause "Portal sessions" and §7 the clause
  "Portal sign-in" (design section 6, the next free numbers), §9 the three helpers
  `seedPortalUser`, `portalSignIn`, `portalApp` (in `packages/server/src/testing.ts`), each with
  its `- CONTRACT` line and the review report of its step.
- **Q20.18 Browser suites, documents.** Added lines only: `docs/ARCHITECTURE.md` (the portal
  API), `docs/HOWTO.md` ("add a portal procedure"), `docs/THREAT_MODEL.md` (the portal
  principal, its sign-in, the residual timing signal), `docs/RUNBOOK.md` (the portal project),
  `docs/HUMAN_TODO.md` (design section 8, lines 1 to 3, 5 and 6). The browser suites
  `e2e/portal/signin.spec.ts`, `e2e/portal/manage.spec.ts` and `e2e/a11y/portal.spec.ts` are
  deferred to UI_DEFERRED.md (owner, 9 December 2026); the sign-in and management flows are
  proven by the API-level tests of T20AS06 to T20AS09.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; four more tenant tables, ten more member procedures and two portal procedures, all covered; the T20A cases of design 5.2 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 (one migration) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start; the member shell does not grow | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KP1 containment | 100 % of the containment cases (member cookie on a portal host, portal cookie on a workspace host and on another tenant's portal host, member paths and `/api/auth/*` on a portal host, portal paths on a workspace host) | `pnpm test packages/server/test/portal/containment.test.ts` |
| KP2 sign-in abuse | at most 5 tries per code, 5 codes an hour per user, 200 per tenant; 0 sessions issued in a refusal; `start` identical in status, body shape and minimum time for a known, unknown and disabled address | `pnpm test packages/server/test/portal/signin.test.ts` |
| KP5 portal size | deferred with the portal app's screens (owner, 9 December 2026) | none in this track |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings (existing screens) | `pnpm test:a11y` |

## What changes for people using the app

At the release: nothing. The feature key `portal` is off for every tenant; no page, menu or
sign-in changes. When staff switch it on for a tenant, its admins (holders of `manageMembers`)
see a "Portal" page in the settings: the portal's address, an on switch, a title, session
limits, and the portal users with invite, disable, end sessions and remove. An invited person
gets an email, signs in on the portal's address with a six-digit code, and sees a page saying
that nothing has been shared yet. Members notice nothing else.

## Frozen clauses changed

Each with a `- CONTRACT` line in `docs/DECISIONS.md` and the review report of its step (design
section 6 has the wording).

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | new clause of §6 "Portal sessions" | T20AS08 |
| `docs/contracts/tenancy.md` | new clause of §7 "Portal sign-in" | T20AS08 |
| `docs/contracts/tenancy.md` | §9 (three test helpers) | T20AS08 |

Expected to pass unchanged: every frozen test, `rls-catalog.test.ts` included (the four tables
follow §2.1 and §2.2). A needed change is recorded the same way and named in the step report.

## Out of scope

- Portal roles, pages, records and files in the portal (T20B); fair-use limits on portal
  requests (T20C); public links (T20D); the portal on the tenant's own domain (T20E).
- Passkeys, passwords, Google or Microsoft, company sign-on for portal users; self sign-up.
- Any change to the member sign-in, its library, its allow-list or its sessions.
- A service worker, a manifest or offline use in the portal; server-side rendering.
- Deploys, DNS, the hosting project: owner work in `docs/HUMAN_TODO.md`.

## Decisions taken by default

Each is decided in the design with its reason; the owner may change those marked (owner).

- Portal users are tenant-scoped identities (decisions 012, 014); never in `auth`.
- The portal is its own app and its own API on a derived address `<subdomain>.<PORTAL_DOMAIN>`;
  no platform table for default addresses.
- Sign-in by emailed code only, built here (owner: passkeys later).
- Numbers: 10-minute codes, 5 tries, 5 codes an hour per user, 200 per tenant, 800 ms minimum
  answer, 12-hour sessions, 30 days with "Stay signed in" (owner, through the settings).
- Invitations only, by holders of `manageMembers`; no new grant.
- No outbox handler and no job: emails are sent in the request (as member invitations are).
- Expired codes and sessions are deleted at the next sign-in of the same person, not by a job.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T20AS11 | Portal app screens `apps/portal/{vite.config.ts,index.html,src/**}`: sign-in with email then code (with "Stay signed in"), home, profile, not found, "portal unavailable"; shell; theme from the bootstrap; namespace `portal`; markers check and dependency rule over `apps/portal/dist`; `bundle:report --app portal` (KP5, gzipped shell at most 250 kB) | `portal.signin.code` (start and verify routes), `portal.signout`, `portal.me`, `portal.profileSet` |
| old T20AS12 | Client `/settings/portal` (design 4.8 without roles) with a settings-menu link shown with feature `portal` and `manageMembers`: switch the portal on, invite, disable portal users | `portalSettings.get`, `portalSettings.set`, `portalUsers.list`, `portalUsers.invite`, `portalUsers.update` |
| old T20AS13 | `e2e/portal/signin.spec.ts` (code from the fake inbox, home text, sign out, wrong code, "Stay signed in"), `e2e/portal/manage.spec.ts` (switch on, invite, disable, the portal user is signed out), `e2e/a11y/portal.spec.ts` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T20AS14 → T20AS11, T20AS15 → T20AS12, T20AS16 → T20AS13; removed: T20AS11, T20AS12, T20AS13.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Steps are ordered by what they depend on; each leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T20AS01 | Tables | build | Migration `2000`, Drizzle descriptions, row factories, `packages/db/test/portal-tables.test.ts`, the K1 table cases of the four tables. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test:contract`, `pnpm test packages/db/test/portal-tables.test.ts` | opus, high | opus, high | Q20.1 |
| T20AS02 | Portal address and host stage | build | `portal/domain.ts`, `portal/host.ts`, `PORTAL_DOMAIN` in `.env.example` and the env check, `packages/server/test/portal/{domain,host}.test.ts`. Proven by those tests, `pnpm check` | opus, high | fable, high | Q20.2 |
| T20AS03 | The portal API skeleton | build | `middleware/common.ts` (moved helpers), `portal/app.ts`, `state.ts`, `routes/index.ts` with health, bootstrap and logo, `api-contract/src/portal/{meta,contract}.ts` (empty router), `portal/rpc.ts`, `portal/context.ts`, `portal/index.ts`, the `./portal` export, the dependency rule; `packages/server/test/portal/app.test.ts`. Proven by it, the member API's request-path tests unchanged, `pnpm check:imports` | opus, high | opus, high | Q20.3, Q20.4, Q20.5 |
| T20AS04 | Hosting entry and local stack | build | `apps/portal/{package.json,server/index.ts,api/index.ts,vercel.json,tsconfig.json}`, `deploy-config` covering it, `PORTS`, `tools/dev/stack.mjs`, `.env.e2e`; the stack's readiness waits for the portal API. Proven by `pnpm check`, `pnpm dev:stack --target e2e --no-seed` answering `/api/health` on 3102 (stopped afterwards) | sonnet, high | opus, medium | Q20.15 |
| T20AS05 | Emails | build | `portal/emails.ts`, the two templates, the texts, the live test. Proven by `pnpm test packages/server/test/portal/emails.test.ts`, `pnpm check` | sonnet, high | opus, medium | Q20.12 |
| T20AS06 | Code start | build | `portal/signin.ts` (`startSignIn`), the route; the start part of `packages/server/test/portal/signin.test.ts` (throttles, enumeration, timing with a fake clock, nothing written for unknown or disabled addresses). Proven by it | opus, high | fable, high | Q20.6 |
| T20AS07 | Code verify, sessions, sign-out | build | `verifySignIn`, `portal/session.ts` (cookie writer, `readPortalSession`), the verify and sign-out routes; the rest of `signin.test.ts` (attempt counting committed, constant-time compare, two concurrent verifies, expiry, used codes) and `session.test.ts`. Proven by them | opus, high | fable, high | Q20.7, Q20.8 |
| T20AS08 | The portal session in the request path | build | `portalRpcStage` with access `session`; `portal.me`, `portal.profileSet`; `packages/server/test/portal/containment.test.ts`; the helpers `seedPortalUser`, `portalSignIn`, `portalApp`; tenancy §6, §7 and §9 with record lines. Proven by `pnpm test packages/server/test/portal`, `pnpm test:contract`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q20.9, Q20.17 |
| T20AS09 | Portal settings and portal users for members | build | Feature key `portal`; `contract/portal-users.ts`; `procedures/portal-settings.ts`, `portal-users.ts`; `packages/server/test/procedures/portal-settings.test.ts`, `portal-users.test.ts`. Proven by them, `pnpm check` (feature keys) | opus, high | fable, high | Q20.10, Q20.11 |
| T20AS10 | Isolation and the contract export | build | `tools/kpi/k1.mjs` with the portal contract; `tools/contract/current.mjs`, export and check; the isolation world; `isolation/portal.test.ts`, `isolation-inputs/portal.ts`, `portal-users.ts`; every T20A case of design 5.2. Proven by `pnpm kpi:k1 --gate`, `pnpm check:contract`, `pnpm kpi:k1:selftest` | opus, high | fable, high | Q20.13, Q20.14 |
| T20AS11 | Harden | harden | Every T20A case of design 5.2 and every point of design 5.4 (T20A) present and passing; repairs of what earlier reviews left open; `docs/THREAT_MODEL.md` lines. The review reads the sign-in and session flow end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm test packages/server/test/portal`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q20.6 to Q20.9, Q20.13 |
| T20AS12 | Acceptance: run and record | accept | Suites `portal:signin` and `portal:containment` in `tools/accept/suites.json`; `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,portal:signin,portal:containment --strict`; K3, K5, K6, K7 compared with the start | sonnet, medium | none | all |
| T20AS13 | Documents | docs | The added lines of Q20.18 | sonnet, medium | sonnet, medium | Q20.18 |

Order and dependencies: T20AS01, then T20AS02 and T20AS05 (independent); T20AS03 after
T20AS02; T20AS04 after T20AS03; T20AS06 after T20AS01, T20AS03 and T20AS05; T20AS07 after
T20AS06; T20AS08 after T20AS07; T20AS09 after T20AS01 and T20AS05 (it may run beside T20AS06 to
T20AS08); T20AS10 after T20AS08 and T20AS09; T20AS11 after T20AS04 and T20AS10; then T20AS12,
T20AS13. `docs/contracts/tenancy.md` is changed in T20AS08 only.

## Note from TDEP (11 December 2026, chain session)

The portal API must use `server/hosted.ts` and the function build of TDEP (`pnpm check:deploy-build`) instead of `apps/portal/api/index.ts`, so the committed repository deploys as it is.
