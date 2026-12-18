# Spec of track T09D: API reference and versioning

Part 9 of `docs/plan/BUILD_ORDER.md`, the reference and versioning half of work group F6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-09.md`; it holds the exact names and this
spec points at its sections. Step ids `T09DS01` to `T09DS06`. Requirement ids `Q9.1` to `Q9.9`.
No migration, no online step. Branch `claude/final-build-t09d`.

Words: a *public procedure* is a procedure of the API contract that programs may call with an
API key (track T09A builds the keys). The *OpenAPI document* is the standard, machine-readable
description of an HTTP API.

## Where the track starts

Needs no other track; `main` holds the MVP and T00. The API contract is
`packages/api-contract` (oRPC 1.17.3 contract, Zod 4); `ProcedureMeta` is in `src/meta.ts`;
`pnpm contract:export` writes `contracts/<date>-<buildId>[-admin].json` and `pnpm check:contract`
(`tools/checks/contract.mjs`) refuses breaking changes against exports of the last 30 days. No
OpenAPI document exists; there is no `/api/v1`. From T00 it uses `pnpm accept:run`, the
frozen-contract guard (this track changes no frozen file) and the KPI commands. Tracks beside
it add lines to `meta.ts` (T01A `effect`, T06C `quota`), `contract/records.ts` (T02B, T03, T10B),
`features.ts`, the client router and the settings menu: single lines, keep both sides.

## Requirements

- **Q9.1 The mark.** `ProcedureMeta.publicApi?: true` (design 4.1). `records.list`, `get`,
  `totals`, `labels`, `create`, `update`, `remove` and `search` carry it.
  `packages/api-contract/src/public.ts` exports `PUBLIC_API_VERSION = 'v1'`, `publicPaths` and
  `publicContract` (design 4.1), tested.
- **Q9.2 The rule of public procedures.** Check `public-api` (`tools/checks/public-api.mjs`, entry
  in `tools/checks/index.json`, self-test fixtures) fails when a public procedure has a scope other
  than `tenant`, a `grant` or `lockExempt` (design 2.4).
- **Q9.3 The generated document.** `pnpm api:openapi` writes
  `packages/api-contract/openapi/v1.json` from `publicContract` with `@orpc/openapi` and the Zod 4
  converter of `@orpc/zod` (pinned to the oRPC release in the catalog, licences checked and
  recorded), with the info, servers, bearer security, error responses and `x-feature` of design
  4.1. The step checks the oRPC documentation for package names and the default route if it can be
  reached, else keeps them and adds the line of design section 8.
- **Q9.4 Fixed routes.** Every operation of the document is `POST /<group>/<name>` (design 2.5);
  where the library's default differs, the public procedures carry `.route()` with that path.
  `public-api` fails on any other path and when the committed document differs from
  `pnpm api:openapi --stdout`.
- **Q9.5 Kept for a year.** `pnpm contract:export` also writes `-public.json`;
  `pnpm check:contract` compares each `-public` export of the last 365 days with today's public
  procedures and fails on any breaking change or on a procedure that lost the mark (design 2.6).
  Self-test fixtures for both. The other exports keep 30 days.
- **Q9.6 Served.** `GET /api/v1/openapi.json` (route module, stage `open`) answers the committed
  document with `cache-control: public, max-age=300` on every host.
- **Q9.7 Feature key.** `api.keys` in `packages/config/src/features.ts`, off by default.
- **Q9.8 The reference page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/settings/api/reference` (design 4.1), lazy route, shown with `api.keys`
  and grant `manageMembers`: every operation with input and output field tables, errors, how to
  send the key, rate-limit headers, the versioning rule, a copyable `curl` example. Text from
  catalog namespace `api`; `start`/`end` layout; it passes the accessibility scan; a settings
  menu item "API".
- **Q9.9 Documents.** `docs/API.md` (design 4.1); added lines in `docs/ARCHITECTURE.md` section
  10 (the mark, the document, the 365-day rule), `docs/HOWTO.md` ("Make a procedure public":
  mark, regenerate, never remove within a year), `docs/HUMAN_TODO.md` (the line of design section 8
  only if the oRPC documentation could not be reached), `THIRD_PARTY.md` (nothing copied is
  planned).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KC6 public procedures kept | the check refuses a breaking change or a dropped mark within 365 days; fixtures pass | `pnpm check:contract`, `pnpm check:selftest` |
| Document in step with the contract | 0 differences | `pnpm check` (rule `public-api`) |
| K1 isolation | 0 leaks (no table or procedure added; the route serves no tenant data) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 first load | not worse (lazy route) | `pnpm kpi:k6` |
| K3, K5, K7 | not worse | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k7` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on `api.keys`. Then administrators see Settings, API, Reference: the
documentation of the API their programs will call once keys exist (T09A).

## Frozen clauses changed

None.

## Out of scope

- API keys, the `/api/v1` handler and the procedures `publicApi.*` and `apiKeys.*` (T09A, which
  regenerates the document).
- A public documentation site outside the app.

## Decisions taken by default

Each is decided in the design with its reason.

- Plain JSON at `/api/v1` served by oRPC's OpenAPI handler from the same contract (2.3).
- Only marked procedures are public; scope tenant, no grant, no lock exemption (2.4).
- Routes fixed as `POST /<group>/<name>`, the document committed and checked (2.5).
- Public procedures kept 365 days by the existing contract check (2.6).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T09DS04 | `/settings/api/reference` (design 4.1), lazy, with `api.keys` and grant `manageMembers`: every operation with input and output field tables, errors, how to send the key, rate-limit headers, versioning rule, copyable `curl` example; settings menu item "API"; namespace `api` in every locale folder; browser and accessibility tests | the OpenAPI document served by `routes/openapi.ts` |

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09DS01 | The mark and the rule | build | `meta.ts` member; marks on the eight `records` procedures; `src/public.ts` and `test/public.test.ts`; `tools/checks/public-api.mjs` (scope, grant, lock rule), index entry, fixtures; feature key `api.keys`. Proven by `pnpm test packages/api-contract`, `pnpm check`, `pnpm check:selftest` | sonnet, high | opus, medium | Q9.1, Q9.2, Q9.7 |
| T09DS02 | The generated document | build | Catalog pins of `@orpc/openapi`, `@orpc/zod` (documentation checked if reachable; licences); `tools/api/openapi.mjs` and `pnpm api:openapi`; `packages/api-contract/openapi/v1.json`; the document and path rules of `public-api` with fixtures; `.route()` where needed. Proven by `pnpm api:openapi`, `pnpm check`, `pnpm check:selftest` | opus, high | opus, medium | Q9.3, Q9.4 |
| T09DS03 | Kept for a year | build | `tools/contract/export.mjs` `-public` file; `tools/checks/contract.mjs` 365-day rule and "lost the mark" rule; fixtures. Proven by `pnpm check:contract`, `pnpm check:selftest` | opus, medium | opus, medium | Q9.5 |
| T09DS04 | Served | build | `packages/server/src/routes/openapi.ts` and its line; `test/routes/openapi.test.ts`. Proven by `pnpm test packages/server/test/routes` | sonnet, high | opus, medium | Q9.6 |
| T09DS05 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) through `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; K3, K5, K7 read once | sonnet, medium | none | all |
| T09DS06 | Documents | docs | The added lines of Q9.9 and `docs/API.md` | sonnet, medium | sonnet, medium | Q9.9 |

Order: S01, S02, S03 (S03 needs only S01), S04 (after S02), then S05, S06.
