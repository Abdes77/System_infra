# Spec of track TS10S: the staff page for large record types

Part 33 of `docs/plan/BUILD_ORDER.md`, second track of work group S10 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-33.md` (sections 2.13, 4.2, 5.2); it holds the exact names and
shapes. Requirement ids `Q33.20` to `Q33.27`; step ids `TS10SS01` to `TS10SS05`. No migration, no
online step. Branch `claude/final-build-ts10s`. Track TS10B needs this one.

**What the plan changes** (`autobuild/plan.json`, `autobuild/PLAN_REVIEW.md`; where this note and the text
below differ, this note counts):

- One migration after all: platform `3310_record_type_moves_staff_permissions.sql`, additive. Staff roles are
  rows since T12A and the seed never changes a row, so `support` gets `recordTypeMoves.read` there. K4 is
  therefore part of the acceptance.
- Eight steps, `TS10SS01` to `TS10SS08`, instead of the five of the outline. Early (nothing of TS10A): 01
  permissions, 02 contract, 03 pure rules. After TS10A is in main: 04 store, 05 procedures, 06 K2, 07
  acceptance, 08 documents. The run is held after `TS10SS03` ("Where the track starts").
- `pnpm kpi:k2` does not run the staff matrix of `packages/server-admin`; the K2 rows of this track are
  `packages/permissions/test/matrix/part-33.test.ts`.

Words: a *move* is the move of one record type of one tenant to its own table. Its row in
`platform.record_type_moves` mirrors the state the tenant's jobs report and holds the staff
requests. *Staff* are the owner's employees signed in to the admin app.

## Where the track starts

- Track TS10A is merged: `platform.record_type_moves` and `platform.record_type_move_settings`
  (design 3.1) exist; the tenant jobs that fill them come with TS10B, so this track's tests write
  the rows themselves.
- **As planned on 22 December 2026, TS10A is not in main yet.** The run is held by hand; nothing in the plan
  waits by itself:
  1. When `TS10SS03` is closed: `node autobuild/ab.mjs pause "waits for TS10A in main"`.
  2. When the chain session says that TS10A is in main: `git fetch origin main && git merge --no-edit
     origin/main`, `pnpm install`, and rules 5, 6, 8 and 10 of `autobuild/CHAIN.md`, "Rules that keep
     parallel tracks from colliding". A conflict in the permission files: `autobuild/PLAN_REVIEW.md`,
     "Merges of main".
  3. Compare the briefs of `TS10SS04` to `TS10SS06` with the merged code (names, checks, grants, the
     functions of 3300, test helpers) and correct them; `node autobuild/ab.mjs validate`.
  4. `node autobuild/ab.mjs resume`, then `next`.
  The gates of `TS10SS04` to `TS10SS07` fail without migration 3300 on the branch. That is the safety net, not
  the procedure.
- Staff procedures: `packages/api-contract-admin/src/contract.ts` (`adminProcedure('<permission>')`,
  feature `admin.core`), handlers in `packages/server-admin/src/procedures/`, registered in
  `procedures/index.ts`; staff audit rows through `packages/server-admin/src/audit.ts`. Staff
  permissions and the two seeded roles: `packages/api-contract-admin/src/roles.ts`
  (`STAFF_PERMISSIONS`, `STAFF_ROLES`; `pnpm seed:platform` writes them). The staff permission
  matrix is part of `pnpm kpi:k2`.
- The admin app: `apps/admin/src/router.tsx`, `views/shell.tsx` (menu), `views/tenants/*` (the
  tenant page). Browser tests of the admin app: `e2e/admin/*.spec.ts`; accessibility scans in
  `e2e/a11y/`.
- If T02A is merged, its Operations page exists; TS10B links it to this page. If T12A (staff roles
  as data) is merged, the two new permissions join its data the way it says (rule 10 of
  `autobuild/CHAIN.md`).

## Requirements

- **Q33.20 Permissions.** `recordTypeMoves.read` (held by `owner` and `support`) and
  `recordTypeMoves.manage` (held by `owner`) are in `STAFF_PERMISSIONS` and `STAFF_ROLES`;
  `pnpm seed:platform` writes them.
- **Q33.21 Listing.** `recordTypeMoves.list` with the input and output of design 4.2: filter by
  states and tenant, keyset paging on `(updated_at desc, tenant_id, type_id)` through an opaque
  cursor, `limit` 1 to 200 (default 50, anything else refused), the tenant's name joined from
  `platform.tenants`. A page of 200 over 10,000 rows answers within 200 ms on the build machine.
- **Q33.22 Settings.** `recordTypeMoves.settings` and `recordTypeMoves.settingsSet` read and write
  the one row of `platform.record_type_move_settings` with the bounds of design 3.1; `updated_by` is
  the staff id.
- **Q33.23 Requests.** `prepare`, `confirm`, `cancel`, `retry` as design 4.2: each allowed only in
  the states named there, else `ValidationError` `{ path: 'state', code: 'invalid_state' }`; each
  sets its time and staff id; `prepare` upserts a row in state `requested` for a type with no row,
  or one in `cancelled` or `reverted`. A request never changes `state` otherwise: the tenant's job
  answers it (TS10B).
- **Q33.24 Audit.** Every `manage` call that succeeds writes one staff audit row, action
  `recordTypeMoves.<procedure>`, with the tenant and type ids; a refused call writes none.
- **Q33.25 The page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Route `/record-type-moves` and menu item "Large record types" in `apps/admin`;
  views in `apps/admin/src/views/record-type-moves/`: the list with a state filter, the progress
  (`copied` of `total`), the live count (exact, never capped) and its age, the last error in
  plain words from the catalog by code (`value_not_castable`, `table_cap`, `check_failed`,
  `index_failed`, `too_small`), the window's length after a move, and buttons "Move now",
  "Cancel", "Retry" shown only in the states that allow them, each asking once for confirmation;
  the settings panel ("Switch prepared moves by themselves", quiet hours in UTC, the table cap)
  for `manage` only; a line "A confirmed move starts within about 10 minutes". On a tenant's
  page, a small form "Prepare a move" (a type id) and the tenant's rows. Text from the admin
  catalog; logical directions; no tenant data but ids, the type's short key and counts.
- **Q33.26 Permissions proven.** The staff matrix has a row per procedure: `support` lists and
  reads settings and gets `FORBIDDEN` on the five `manage` procedures; `owner` may all; a staff
  member without either permission gets `FORBIDDEN` everywhere. No procedure opens a tenant
  database (a test asserts that `getTenantDb` is not called).
- **Q33.27 Browser and documents.** Documents as the last step says. The browser suites
  `e2e/admin/record-type-moves.spec.ts` and `e2e/a11y/record-type-moves.spec.ts` are deferred to
  UI_DEFERRED.md (owner, 9 December 2026); listing, filtering, the confirmation, the settings
  and `support`'s refusal are proven by the procedure tests and the staff matrix.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K2 permission matrix | 100 %, the new staff rows included | `pnpm kpi:k2 --gate` |
| K6 accessibility | deferred with the page (owner, 9 December 2026); K6 not worse | `pnpm kpi:k6` |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e` |
| K1, K3 to K5, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k3` to `pnpm kpi:k5`, `pnpm kpi:k7` |

## What changes for people using the app

Nothing for tenants. Staff with the owner role get the page "Large record types"; the support
role sees it without buttons.

## Frozen clauses changed

None. If a frozen test fails because of the two new staff permissions, it is changed under a record
line in `docs/DECISIONS.md` with an independent review.

## Out of scope

- Anything in a tenant database: the jobs that report, act on requests and move records (TS10B).
- Notifying tenant admins of a move.
- A link from T02A's Operations page and the placement column on the tenant page's "Record storage"
  section (TS10B, once T02B is merged).

## Decisions taken by default

- Staff act on the platform row only; the tenant's job answers within 10 minutes (design 2.13).
- `support` may read and not act; only `owner` holds `recordTypeMoves.manage`.
- The page shows the type's short key, never its label (a label is tenant text in a language map).
- `prepare` accepts any type id; the tenant's job refuses a type that does not exist or has fewer than
  25,000 records, with `last_error` `too_small` or `unknown_type`, shown on the page.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS10SS04 | Admin route `/record-type-moves` with menu item "Large record types": list with a state filter, progress, live count and its age, last error in plain words, "Move now" confirmation, cancel, settings form; rows on the tenant page; `e2e/admin/record-type-moves.spec.ts`, `e2e/a11y/record-type-moves.spec.ts` | admin `recordTypeMoves.list`, `prepare`, `confirm`, `cancel`, `retry`, `recordTypeMoves.settings`, `recordTypeMoves.settingsSet` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): TS10SS05 → TS10SS04, TS10SS06 → TS10SS05; removed: TS10SS04.

## Step outline

Tier and effort are suggestions. No step is a design step.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS10SS01 | Permissions and the contract | build | `roles.ts` (two permissions, the roles), the router `recordTypeMoves` in `contract.ts` with zod schemas, the seed. Proven by `pnpm test packages/api-contract-admin`, `pnpm check:contract` | sonnet, high | fable, high (permissions: new staff permissions and who holds them) | Q33.20 |
| TS10SS02 | The procedures | build | `packages/server-admin/src/procedures/record-type-moves.ts`, registration, audit rows, `packages/server-admin/test/record-type-moves.test.ts` (states, paging, bounds, audit, no tenant database). Proven by `pnpm test packages/server-admin` | opus, high | fable, high (permissions: each procedure's permission and state rules) | Q33.21, Q33.22, Q33.23, Q33.24 |
| TS10SS03 | Staff matrix | test | Rows of design 5.2 in the staff matrix used by `tools/kpi/k2.mjs`. Proven by `pnpm kpi:k2 --gate` | sonnet, high | opus, medium | Q33.26 |
| TS10SS04 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k2 --strict`; `pnpm kpi:k1 --gate`; `pnpm kpi:k3` to `pnpm kpi:k7` compared with the start; `node tools/checks/findings.mjs --closed TS10SS04` | sonnet, medium | none | all |
| TS10SS05 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the staff procedures and the platform rows), `docs/RUNBOOK.md` (confirming, cancelling, the settings through the staff procedures), `docs/BUILD_REPORT.md` | sonnet, medium | none | Q33.27 |

Order and dependencies: TS10SS02 needs TS10SS01; TS10SS03 needs TS10SS02; then TS10SS04, TS10SS05.

Shared files with other tracks: `packages/api-contract-admin/src/contract.ts` and `roles.ts`,
`packages/server-admin/src/procedures/index.ts`, `apps/admin/src/router.tsx` and the menu, the admin
catalog (added lines only; whichever merges later keeps both sides).
