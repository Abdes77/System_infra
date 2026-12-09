# Spec of track T19S: console layout per staff role

**Only UI: this track waits at the end** (owner, 9 December 2026, builder rule 16 of
`autobuild/RULES.md`). Its value is only screens; it is built from the owner's mockups after the
other tracks. Its steps stay as written for then; see "Screens for later".

Part 19 of `docs/plan/BUILD_ORDER.md`, the console half of work group F18 of
`docs/plan/ROADMAP.md` ("each staff role's own layout of the admin console": the console's screens
built from staff block types, so each staff role gets its own navigation, pages and home page
through the same builder, draft, publish and rollback as any other app; the staff API keeps
checking each staff permission). `docs/REQUIREMENTS.md` section 4.1 and section 14, D8. The
design is `docs/design/part-19.md`: sections 2.29 to 2.34, 3.2, 4.4, 5, 7, 9 and 10. Decision
record 011. Step ids `T19SS01` to `T19SS16`. Migration `platform/1940` (repairs `1941` to
`1949`); no online step. Branch `claude/final-build-t19s`.

## Where the track starts

Needs **T19B** (the script screens), **T12I** (and through it T12H, T12G, T12D, T12A and every
track of part 11: the staff roles, users, grants, fleet, alerts, credits, rollouts, change sets,
lifecycle screens), **T06B** (plans, billing policies, trials), **T09A** (API key meters; through
it T06C's limits screen) and **T09C** (sending domains). Through T19B it also has T08A's
connectors page. So every console screen that exists before part 19 is on `main` when this track
starts, and it converts each once.

What is true in the code when this track starts (read it first; where a name differs, the code is
right and the planner maps it):

- `apps/admin/src/router.tsx` lists the hand-built routes; their components live in
  `apps/admin/src/views/`, `apps/admin/src/routes/` and, for screens of parts 2, 11 and 19, in
  `packages/blocks-staff`; they call the oRPC client `api` of `apps/admin/src/api.ts` with
  TanStack Query. **The first step writes the list of every route and its procedures into its
  report; the conversion steps take their screens from that list.**
- `packages/blocks-staff/src/index.ts` registers staff blocks (`registerStaffBlocks`) into the
  admin registry `apps/admin/src/blocks.ts`. `packages/blocks` and `packages/blocks-staff` import
  no API client (ARCHITECTURE §2); blocks read data only through `BlockRuntime` hooks
  (`packages/blocks/src/hooks.ts`), which `@erp/runtime` provides (`AppRuntime`, `RuntimeApi`).
- Part 4's format 2 (`@erp/config`): kinds `nav_item`, `page`, `role` with `homePageId`, `order`,
  `roles` on navigation items, pages and block nodes; `parseConfigDoc`, `stackIssues`,
  `resolveConfig`; the draft operations; `Builder` of `@erp/builder` with a `DraftSource`.
- Staff permissions are rows (T12A); `staff.me` returns the member's role and permissions; the
  gate answers `403` for a missing permission.
- If T19W is merged, `packages/blocks-staff` has the entries `.` and `./workspace`; console blocks
  go under `src/console/` either way.

## Requirements

- **Q19.60 The host hook.** `packages/blocks`: `HostCalls`, `HostQueryState`, the optional
  `BlockRuntime.host`, and the hooks `useHostQuery` and `useHostMutation` exactly as design 4.4;
  without a host they throw an error with code `NO_HOST`. `packages/blocks/test/host.test.tsx`;
  the frozen tests in `packages/blocks/test/contract/` pass unchanged.
- **Q19.61 The runtime passes it.** `AppRuntimeProps.host` reaches `BlockRuntime.host`; the client
  app passes none; a test renders a block calling `useHostQuery` with and without a host.
- **Q19.62 The console document's storage and procedures.** `platform/1940_console_layout.sql` as
  design 3.2; `packages/server-admin/src/console/store.ts`; the procedures `console.get`,
  `draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` exactly as design
  4.4; permission `console.layout` (catalog label and description); every write leaves a staff
  audit row; `console.get` stores version 1 from `defaultConsoleDoc()` when none exists, once even
  under concurrent first calls.
- **Q19.63 Validation.** `consoleIssues(doc, { staffRoleKeys })` (design 4.4): `kind_not_allowed`,
  `unknown_block`, `role_rules_not_allowed`, `unknown_staff_role`, plus every issue of
  `parseConfigDoc` and `stackIssues`; `console.publish` refuses with them and writes nothing.
- **Q19.64 Blocks, visibility, the import rule.** `CONSOLE_BLOCKS` in
  `packages/api-contract-admin/src/console-blocks.ts` (`{ type, reads, writes }` with procedure
  paths of the staff contract; a test checks every path exists) and `consoleVisibleBlocks`
  (design 2.31: a block whose `reads` need a permission the member lacks is removed, then empty
  slots, pages and navigation items; a write button the member lacks is hidden). The dependency
  rules let `packages/blocks-staff/src/console/**` import `@erp/api-contract-admin` with
  `import type` only (`dependencyTypesNot: ['type-only']` or what dependency-cruiser 18.9 names
  it); a fixture proves a value import fails `pnpm check:imports`.
- **Q19.65 The default layout.** `defaultConsoleDoc()` (`packages/server-admin/src/console/default.ts`)
  lays out every console block (design 4.4: groups, a page per screen, the tenant page as a `tabs`
  block), labels `{ en: … }` from the English admin catalog, ids from `newId()`, no profile; the
  dependency table lets `server-admin` read `@erp/i18n` catalogs. KS5: for `owner` every block type
  of `CONSOLE_BLOCKS` is reachable; for `support` exactly the screens its permissions allowed before
  (the test compares with the route list in T19SS01's report).
- **Q19.66 The console app.** `apps/admin/src/console/`: `host.ts` (paths to oRPC functions, query
  keys `['host', path, input]`, invalidation by prefix, a preview mode in which mutations answer
  `PREVIEW_READ_ONLY` with no call), `runtime-api.ts` (`me.get` from `staff.me` with the features
  `['admin.core']`, so console blocks render; record procedures answer empty), `resolve.ts` (the member's profile by role
  key, `resolveConfig`, then `consoleVisibleBlocks`), `ConsoleShell.tsx` (the runtime's navigation,
  the staff header with account, language, sign out and "Edit layout" for `console.layout`),
  `legacy.ts` (design 2.33). Routes `/p/$pageId` and `/` (the member's home page, else the first
  navigation page); `/login`, `/account` and `/templates/$templateId/edit` stay.
- **Q19.67 Every screen is a block.** Each route of the step-1 list except the four of design 2.33
  becomes a staff block type `console.<screen>` (the list of design 4.4 is the expected outcome; a
  tab of the tenant page is its own block) in `packages/blocks-staff/src/console/<name>/`, with
  `feature: 'admin.core'`, settings for the pages it opens (`x-widget: page`), data only through
  `useHostQuery` and `useHostMutation`, links as `openPage` actions, text from the admin catalog,
  `start`/`end` only. Its old route becomes a legacy redirect. The block's component keeps the
  screen's behaviour; the existing `e2e/admin/*` specs pass, with selectors changed only where the
  address changed (no assertion removed).
- **Q19.68 The console editor.** `/console/edit` (permission `console.layout`): `Builder` with a
  `DraftSource` over `console.*`, the console registry (console blocks and the layout blocks
  `text`, `tabs`, `button`), `kinds: ['nav_item', 'page']` (added to `DraftSource` as an optional
  member if part 4 has none: the builder then hides the editors of other kinds), a preview through
  the host adapter in preview mode, versions and rollback.
- **Q19.69 Profiles.** A panel on `/console/edit` lists staff roles (from `staffRoles.list`), adds a
  profile for one (a `role` object whose key is the staff role key, no rules, no grants), removes
  it, and sets its home page and order, through `console.draftApply`.
- **Q19.70 The check.** `tools/checks/console-routes.mjs` (entry in `tools/checks/index.json`,
  fixtures for `pnpm check:selftest`): fails on a route in `apps/admin/src/router.tsx` outside
  `/login`, `/account`, `/templates/$templateId/edit`, `/console/edit`, `/p/$pageId`, `/` and the
  entries of `LEGACY_REDIRECTS`; and on a call of the oRPC client `api.` in `apps/admin/src/**`
  outside `api.ts`, `console/host.ts`, `console/runtime-api.ts`, the login and account views, the
  template editor and the console editor.
- **Q19.71 Equivalence.** KS5 (Q19.65) runs in `packages/server-admin/test/console/default.test.ts`
  and `apps/admin/test/console/visible.test.ts`.
- **Q19.72 The layout cannot grant.** Tests: a published layout that places `console.staffRoles` on
  the `support` profile shows nothing of it to `support`, and every call of its procedures by
  `support` is `403`; the staff matrix and `coverage.test.ts` include the `console.*` procedures
  against `owner`, `support` and a custom role.
- **Q19.73 Browser.** `e2e/admin/console-layout.spec.ts`: the owner gives the `support` profile a
  home page with `console.alerts` and removes Templates from its navigation, publishes; a support
  member sees that home page and no Templates; an old address redirects; rollback restores the
  previous layout; the preview of a page with a write button makes no call.
- **Q19.74 Accessibility.** The console pages and the editor pass the accessibility scan (no
  serious finding).
- **Q19.75 Documents.** Added lines only: `docs/ARCHITECTURE.md` section 13 (the console document,
  the host hook, visibility, the routes that stay) and section 9 (`useHostQuery`), `docs/HOWTO.md`
  ("Add a console block" as design 10.2; "Change the console layout"), `docs/RUNBOOK.md`
  (rolling back a bad layout), `docs/THREAT_MODEL.md` (the layout hides, the API decides),
  `docs/plan/RISKS.md` is not edited (the gap closes; the BUILD_REPORT says so).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS5 default layout | `owner` reaches every console block; `support` sees exactly the screens it saw before | `pnpm test packages/server-admin/test/console apps/admin/test/console` |
| Staff matrix | every procedure × three roles as expected | `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, K7 | not worse than at the start (the client shell does not grow) | `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

Tenants: nothing. Staff: the console looks the same, built from blocks; addresses become
`/p/<page>` and old addresses redirect; an owner can give each staff role its own navigation, pages
and home page, publish, and roll back. Each person still sees only what their permissions allow.

## Frozen clauses changed

None. `host` is an optional member of `BlockRuntime`; the frozen block tests stay green.

## Out of scope

A configurable sign-in page, account page, template editor or console editor (design 2.33); staff
blocks in the client app (never); a translation editor for the layout (TF14 may add one through
`console.draftApply`).

## Decisions taken by default

- The layout is a format-2 document of three kinds on the platform (2.29).
- Staff blocks read through a host hook of `@erp/blocks`; type-only imports of the staff contract
  (2.30).
- Visibility from the procedures a block reads; the API decides (2.31).
- One block per screen or tab (2.32); four routes stay hand-built (2.33).
- The console editor is the shared builder, limited to navigation and pages, with a profiles panel
  (2.34).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. This whole track waits at the end; its screens are listed below and in
`autobuild/UI_DEFERRED.md`, and its steps above stay as written for then.
Existing screens keep working and their tests stay as they are.

The whole track is UI: its value is each staff role's own layout of the admin console (console pages built from staff blocks, the console editor and profiles). Its storage, validation and visibility rule (T19SS02 to T19SS04) exist only to serve those screens, so they wait with them. Existing admin screens keep working as they are. Track TF14 names T19S in its needs; that is reported, not changed.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T19SS01 to T19SS04 | Host hook (`useHostQuery`, `useHostMutation`) and runtime prop; console document storage and `console.*` procedures with permission `console.layout`; validation `consoleIssues`; `CONSOLE_BLOCKS` and `consoleVisibleBlocks` with the import rule (the foundation of the console screens) | admin `console.get`, `draftGet`, `draftApply`, `draftDiscard`, `publish`, `versions`, `rollback` |
| old T19SS05, T19SS06 | The console app (`apps/admin/src/console/`: host calls, runtime API, routes `/p/$pageId` and `/`, preview mode, legacy redirects) and the default layout of every console block | the staff contract's procedures through the host hook; `console.get` |
| old T19SS07 to T19SS11 | Every admin screen converted to a staff block `console.<screen>` (tenants and tenant tabs, templates, rollouts, billing, operations, integrations, staff, scripts) | the staff procedures each screen calls today |
| old T19SS12, T19SS13 | Console editor `/console/edit` with the console `DraftSource` and preview, the profiles panel per staff role (home page, order); the `console-routes` check and the final router | `console.*`, `staffRoles.list` |
| old T19SS14 | `e2e/admin/console-layout.spec.ts` (a support profile with its own home page and navigation, redirects, rollback, preview read-only) and the accessibility scans | as above |

## Step outline

"Fable" is the independent review of a change to tenant isolation, sign-in or permissions (`fable`
at `high`); "opus" a standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T19SS01 | Host hook and runtime prop | build | the `@erp/blocks` members and hooks, the `AppRuntime` prop, tests; the report lists every admin route with its procedures. Proven by `pnpm test packages/blocks packages/runtime` | opus, high | opus | Q19.60, Q19.61 |
| T19SS02 | Storage and procedures | build | `platform/1940`, Drizzle, `console/store.ts`, the `console.*` group, `console.layout`, audit, tests. Proven by `pnpm db:migrate` (twice), `pnpm test packages/server-admin/test/console` | opus, high | opus | Q19.62 |
| T19SS03 | Validation | build | `console/validate.ts`, tests. Proven by `pnpm test packages/server-admin/test/console` | sonnet, high | opus | Q19.63 |
| T19SS04 | Block list, visibility, import rule | build | `console-blocks.ts`, `consoleVisibleBlocks`, the dependency rule and its fixture, tests. Proven by `pnpm test packages/api-contract-admin`, `pnpm check:imports`, `pnpm check:selftest` | opus, high | Fable | Q19.64 |
| T19SS05 | The console app | build | `apps/admin/src/console/*`, the routes `/p/$pageId` and `/`, the legacy mechanism (old routes still live). Proven by `pnpm test apps/admin`, `pnpm test:e2e e2e/admin` | opus, high | opus | Q19.66 |
| T19SS06 | Default layout | build | `console/default.ts`, `console.get`'s first version, the i18n rule, the KS5 test (for the screens converted so far; it grows with each conversion). Proven by `pnpm test packages/server-admin/test/console` | opus, medium | opus | Q19.65 |
| T19SS07 | Conversion 1: tenants | build | `console.tenants`, `tenantHeader`, `tenantOverview`, `tenantMembers`, `tenantPlan`, `tenantBilling`, `tenantUsage`; redirects. Proven by `pnpm test:e2e e2e/admin`, KS5 | opus, medium | opus | Q19.67 |
| T19SS08 | Conversion 2: tenant tabs and templates | build | `tenantHealth`, `tenantAccess`, `tenantLifecycle`, `tenantScripts`, `templates`, `template`. Proven as S07 | opus, medium | opus | Q19.67 |
| T19SS09 | Conversion 3: rollouts and billing | build | `rollouts`, `rollout`, `changeSets`, `plans`, `billingPolicies`, `trials`, `limits`, `credits`. Proven as S07 | opus, medium | opus | Q19.67 |
| T19SS10 | Conversion 4: operations, integrations, staff | build | `alerts`, `fleetHealth`, `operations`, `connectors`, `email`, `staffRoles`, `staffUsers`, and any route of the step-1 list not yet converted except scripts. Proven as S07 | opus, medium | opus | Q19.67 |
| T19SS11 | Conversion 5: scripts | build | `scripts`, `script`, `scriptVersion`, `scriptsFlagged`. Proven as S07 | opus, medium | opus | Q19.67 |
| T19SS12 | Console editor and profiles | build | `/console/edit`, the console `DraftSource` (with `kinds`), preview mode, the profiles panel, tests. Proven by `pnpm test apps/admin packages/builder` | opus, high | opus | Q19.68, Q19.69 |
| T19SS13 | The check and the router | build | `tools/checks/console-routes.mjs`, fixtures, the final router. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, high | opus | Q19.70 |
| T19SS14 | Integration | integrate | `e2e/admin/console-layout.spec.ts`, the tests of Q19.72, a11y entries; repairs left by the reviews. Proven by `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y` | opus, medium | Fable | Q19.60 to Q19.74 |
| T19SS15 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KS5 added to `tools/accept/suites.json`; K7 read; `node tools/accept/run.mjs --floor --raise` | sonnet, medium | none | all |
| T19SS16 | Documents | docs | the added lines of Q19.75 | sonnet, medium | sonnet | Q19.75 |

Order: S01; S02 after S01; S03 after S02; S04 after S01; S05 after S01 and S04; S06 after S02 and
S05; S07 to S11 after S06, one after another (each grows KS5 and the redirects); S12 after S07;
S13 after S11; S14 after all; then S15, S16.
