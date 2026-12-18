# Spec of track T19W: the staff workspace app

**Only UI: this track waits at the end** (owner, 9 December 2026, builder rule 16 of
`autobuild/RULES.md`). Its value is only screens; it is built from the owner's mockups after the
other tracks. Its steps stay as written for then; see "Screens for later".

Part 19 of `docs/plan/BUILD_ORDER.md`, the workspace part of work group F18 of
`docs/plan/ROADMAP.md` ("the small third app for the owner's own staff-only modules (block types),
which never ship in the client app, configurable per staff role like any other app";
`docs/REQUIREMENTS.md` sections 1 and 2). The design is `docs/design/part-19.md`: sections 2.3 and
2.35 to 2.38, 4.5, 5 (case 11), 6 (T19W row), 7, 8 (item 6) and 10. Decision record 011. Step ids
`T19WS01` to `T19WS09`. No migration (repair numbers `1950` to `1959`); no online step. Branch
`claude/final-build-t19w`.

## Where the track starts

Needs **T01A** (the host stage after custom-domain safety and the tenant domain, item 1.11;
`auth.session.host`), **T01C** (the feature key `staff`, on for tenant number one only) and **T04**
(per-role apps, and the rewrite of `apps/client/src/views/builder.tsx`, `views/shell.tsx` and the
runtime that this track refactors). It needs nothing of scripts or the console.

What is true in the code when this track starts (read it first; where a name differs, the code is
right and the planner maps it):

- `apps/client/src/views/shell.tsx` creates the block registry at module level
  (`createRegistry()`, `registerStandardBlocks`); `src/main.tsx` mounts the router;
  `apps/client/package.json` exports `.` only.
- `packages/blocks-staff` exports `.` (`registerStaffBlocks`, its marker
  `STAFF_ONLY::blocks-staff::7f3a`); the admin app registers it.
- `tools/checks/markers.mjs` checks the four staff packages' markers and builds `apps/client`,
  failing on any marker in `apps/client/dist`; `tools/checks/layout.mjs` lists the apps and
  packages; `.dependency-cruiser.cjs` holds the import rules of ARCHITECTURE §2.
- `packages/server/src/middleware/host.ts` resolves the tenant with `resolveTenant(hostname)`
  (frozen, tenancy §4.2); `createApp({ routes })` builds the client API; sessions are host-only
  cookies whose tenant must equal the host's tenant (tenancy §6).
- Part 20's design (`apps/portal`) is the model of a third hosting project (vite, server entry,
  Vercel function, headers).

## Requirements

- **Q19.80 The client app as an entry.** `apps/client/src/app.tsx` exported as `@erp/client/app`:
  `mountClientApp({ root, registry, kind: 'client' | 'workspace' })`. The registry reaches the
  shell, the runtime and the builder through `RegistryProvider` (a React context), replacing the
  module-level registry; `src/main.tsx` mounts with the standard registry and behaves exactly as
  before (every client e2e spec passes); `kind: 'workspace'` registers no service worker and no
  manifest. K6 not worse.
- **Q19.81 Two entries of `blocks-staff`.** `exports` `.` and `./workspace`;
  `src/workspace/index.ts` exports `registerWorkspaceBlocks` and `STAFF_WORKSPACE_MARKER =
  'STAFF_WORKSPACE::blocks-staff::7f3a'` and imports neither `../marker`, nor `../index`, nor any
  console code; `registerStaffBlocks` (admin) also calls `registerWorkspaceBlocks`.
- **Q19.82 The first workspace block.** `staffws.note` in `src/workspace/note/` (design 4.5):
  feature `staff`, settings `{ markdown (x-widget markdown, at most 5,000 characters), tone: 'info'
  | 'warning' }`, rendered with the `text` block's Markdown renderer, a `print` that renders the
  text, catalog namespace `staffws`, `start`/`end` only. Tests of settings, migrate and render.
- **Q19.83 The workspace option of the client API.** `createApp`'s option `workspace: { host,
  tenantHost }` (design 2.36): a hostname other than `host` answers `404` on every route; `host` is
  resolved with `resolveTenant(tenantHost)`; `HostInfo.workspace` is `true`; the tenant-state stage
  answers `404` unless the tenant's runtime features hold `staff`. Without the option nothing
  changes. `packages/server/test/workspace/host.test.ts`.
- **Q19.84 Sessions on the workspace host.** Sign-in by email code (and by password and
  authenticator where part 5 built them) works on the workspace host and creates a session for that
  host and the resolved tenant; a session issued on the tenant's own host, or for another tenant, is
  refused there; the hand-off of passkey and social sign-in returns to the tenant's own host, and
  the workspace sign-in page says so (catalog text). `packages/server/test/workspace/session.test.ts`.
  `docs/contracts/tenancy.md` §6.1 and new §4.4 as design section 6, with the record line and
  `pnpm contract:record`.
- **Q19.85 The app.** `apps/workspace` as design 4.5 (`package.json` `@erp/workspace`,
  `index.html`, `vite.config.ts`, `src/main.tsx`, `src/marker.ts` with
  `STAFF_WORKSPACE::workspace::7f3a` re-exported by `src/index.ts`, `server/index.ts` refusing to
  start without `WORKSPACE_HOST` or `WORKSPACE_TENANT_HOST` and with an unsafe database role,
  `api/index.ts`, `vercel.json`); `pnpm dev:workspace`; `tools/dev/stack.mjs` and the browser
  suite's set-up start it (`work.localhost:5175`, API 3005, tenant one's local host). Every
  variable in `.env.example`.
- **Q19.86 The boundary.** `pnpm check:markers` also builds `apps/workspace` and fails on any
  `STAFF_ONLY::` marker in `apps/workspace/dist` and any `STAFF_WORKSPACE::` marker in
  `apps/client/dist`; the dependency rules of design 4.5 (who may import `@erp/client/app` and
  `@erp/blocks-staff/workspace`); `tools/checks/layout.mjs` lists `apps/workspace`. Fixtures for
  `pnpm check:selftest`: a console import in the workspace, a workspace import in the client.
- **Q19.87 Browser and isolation.** `e2e/workspace/workspace.spec.ts`: tenant number one's admin
  signs in at the workspace host, finds `staffws.note` in the builder's palette, places it on a
  page, publishes, sees it; on tenant one's own host (client app) the same page shows the
  placeholder of an unknown block; tenant `acme` cannot use the workspace host (`404`). K1 case 11
  of design section 5 in `packages/server/test/isolation/`.
- **Q19.88 Documents.** Added lines only: `docs/ARCHITECTURE.md` sections 1, 2 and 13 (the third
  app, its rules, its host), `docs/HOWTO.md` ("Add a workspace block"), `docs/RUNBOOK.md` (the
  workspace project), `docs/HUMAN_TODO.md` (design section 8, item 6), `docs/THREAT_MODEL.md` (the
  alias; the second bundle).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| Bundle boundary | no staff marker in `apps/workspace/dist` beyond the workspace ones; no workspace marker in `apps/client/dist` | `pnpm check:markers` |
| K1 isolation | 0 leaks; case 11 covered | `pnpm kpi:k1 --gate` |
| K6 client shell | not larger than at the start | `pnpm kpi:k6` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| Frozen guard | every changed frozen file recorded and reviewed | `node tools/checks/frozen.mjs --reviewed` |

## What changes for people using the app

Tenant number one gets a second address with the same app plus staff-only blocks, once the owner
creates the hosting project (`docs/HUMAN_TODO.md`). Its users sign in there once. Every other
tenant and the client app: nothing.

## Frozen clauses changed

`docs/contracts/tenancy.md` §6.1 (one sentence) and new §4.4, each with its `- CONTRACT` line and an
independent review. No frozen test file is edited.

## Out of scope

Business modules of the owner's company beyond `staffws.note` (later workspace blocks); a service
worker or manifest for the workspace; passkeys and social sign-in that return to the workspace
host; console blocks (T19S).

## Decisions taken by default

- A third hosting project at `WORKSPACE_HOST`, mounting the client app with its own registry (2.35).
- The address is an alias set only in the workspace deployment; tenant must hold `staff` (2.36).
- `apps/workspace` holds no staff-only code of its own; `CLAUDE.md` keeps four staff packages
  (2.37).
- The first block is an internal note (2.38).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. This whole track waits at the end; its screens are listed below and in
`autobuild/UI_DEFERRED.md`, and its steps above stay as written for then.
Existing screens keep working and their tests stay as they are.

The whole track is UI: its value is the third app (`apps/workspace`) for staff-only block types. The client app entry, the workspace block and the app are screens; the host alias and the sessions on the workspace host (T19WS03, T19WS04) serve only that app, so they wait with it (they may run earlier if the owner says so). Track TF14 names T19W in its needs; that is reported, not changed.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T19WS01, T19WS02 | Client app as an entry (`mountClientApp`, `RegistryProvider`); `blocks-staff/workspace` entry and the first workspace block `staffws.note` | none new |
| old T19WS03, T19WS04 | Server side of the workspace host: `createApp` option `workspace`, host alias stages, sign-in and sessions on the workspace host (tenancy §6.1, §4.4) | the sign-in routes on the workspace host |
| old T19WS05, T19WS06 | `apps/workspace` (build, dev script, stack and browser set-up) and the bundle boundary check (`check:markers`, dependency rules) | the client API on the workspace host |
| old T19WS07 | `e2e/workspace/workspace.spec.ts` (sign in at the workspace host, place `staffws.note`, publish; the client app shows an unknown-block placeholder) and K1 case 11 | as above |

## Step outline

"Fable" is the independent review of a change to tenant isolation, sign-in or permissions (`fable`
at `high`); "opus" a standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T19WS01 | Client app entry | build | `apps/client/src/app.tsx`, `RegistryProvider`, `main.tsx`, `exports`, a component test. Proven by `pnpm test apps/client`, `pnpm test:e2e`, `pnpm kpi:k6` | opus, high | opus | Q19.80 |
| T19WS02 | Workspace entry and first block | build | `blocks-staff` exports, `src/workspace/*`, `staffws.note`, catalog `staffws`, tests. Proven by `pnpm test packages/blocks-staff`, `pnpm check` | sonnet, high | opus | Q19.81, Q19.82 |
| T19WS03 | Host alias | build | `createApp`'s `workspace` option, the two stages, `host.test.ts`. Proven by `pnpm test packages/server/test/workspace` | opus, high | Fable | Q19.83 |
| T19WS04 | Sessions on the workspace host | build | `session.test.ts`, the sign-in page text, tenancy §6.1 and §4.4 with the record line. Proven by `pnpm test packages/server/test/workspace`, `node tools/checks/frozen.mjs` | opus, high | Fable | Q19.84 |
| T19WS05 | The app | build | `apps/workspace/*`, `pnpm dev:workspace`, stack and browser set-up, `.env.example`. Proven by `pnpm --filter @erp/workspace build`, `pnpm verify` | sonnet, high | opus | Q19.85 |
| T19WS06 | The boundary | build | markers check, dependency rules, layout list, fixtures. Proven by `pnpm check:markers`, `pnpm check:imports`, `pnpm check:selftest` | sonnet, high | opus | Q19.86 |
| T19WS07 | Integration | integrate | `e2e/workspace/workspace.spec.ts`, K1 case 11; repairs left by the reviews of S03 and S04. Proven by `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate` | opus, medium | Fable | Q19.80 to Q19.87 |
| T19WS08 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k6 --strict`; the workspace spec counted in `minPassed` (`node tools/accept/run.mjs --floor --raise`) | sonnet, medium | none | all |
| T19WS09 | Documents | docs | the added lines of Q19.88 | sonnet, medium | sonnet | Q19.88 |

Order: S01; S02 at any time; S03 at any time; S04 after S03; S05 after S01, S02 and S03; S06 after
S05; S07 after all; then S08, S09.
