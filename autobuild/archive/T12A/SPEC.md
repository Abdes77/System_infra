# Spec of track T12A: staff roles as data

Part 12 of `docs/plan/BUILD_ORDER.md`, the staff half of work group F10 of
`docs/plan/ROADMAP.md` ("staff roles as data, as many as wanted", and the packaged command for
the first staff owner). The design is `docs/design/part-12.md`, sections 2.1 to 2.4, 3.1
(`1200_staff_roles_data.sql`), 4.2 and 10 ("For part 19"). Step ids `T12AS01` to `T12AS11`.
Migration `platform/1200`; no online step. Branch `claude/final-build-t12a`.

## Where the track starts

Main holds the MVP and track T00 (the frozen-contract guard, `--gate` on KPI commands,
`pnpm accept:run --only … --strict`). This track needs nothing else. Part 11's tracks T11B to
T11F (`docs/design/part-11.md`) add staff permissions at the same time; whichever merges second
keeps both sides, and a name they give `support` gets a migration line (design 11, "Shared with
part 11").

What is true in the code (read it first):

- `packages/api-contract-admin/src/roles.ts`: `STAFF_PERMISSIONS` (eleven names) and
  `STAFF_ROLES` (`owner` with all, `support` with six).
- `packages/server-admin/src/gate.ts`: `gateStage` asks `rolePermissions(roleKey)`; the default
  in `packages/server-admin/src/app.ts` is `seededRolePermissions`, which reads `STAFF_ROLES`
  from code, not the table.
- `staff.roles (key text primary key, permissions text[])` (`platform/0006_staff_tables.sql`),
  filled by `tools/seed/platform.mjs`, which overwrites the permissions on every run
  (`on conflict (key) do update`).
- `staff."user".role_key` references `staff.roles (key)`; `ensureStaffUser` in
  `packages/server-admin/src/auth/` creates a staff user; `docs/HUMAN_TODO.md` item 7.1 is a
  one-off command for the first owner.
- Every staff procedure not in `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`)
  writes one `platform.staff_audit` row.

## Requirements

- **Q12.1 The gate reads the table.** The default `rolePermissions` of `createAdminApp` is
  `tableRolePermissions()` (`packages/server-admin/src/staff-roles.ts`): it reads `staff.roles`
  as `erp_admin`, keeps only names of `STAFF_PERMISSIONS`, gives an unknown role no permission,
  gives the key `owner` every name of `STAFF_PERMISSIONS` whatever its row says (design 2.2, so
  a permission added later by another track reaches `owner` without a migration), and caches
  each role for 30 seconds per process (`STAFF_ROLE_CACHE_MS`;
  `clearStaffRoleCache()` for tests and after a write in the same process). A test changes a
  role's row and sees the gate follow after the cache is cleared, refuse a role key with no
  row, and ignore an unknown name in the row.
- **Q12.2 Data.** Migration `platform/1200_staff_roles_data.sql` exactly as design 3.1: the
  five columns, `owner` and `support` inserted when missing, `staff.manage` added to `owner`
  without duplicates, names set where empty. `pnpm db:migrate` passes twice; the migration
  check passes; an existing database with edited `support` keeps its edit.
- **Q12.3 The seed cannot undo an edit.** `pnpm seed:platform` inserts the roles of
  `STAFF_ROLES` with `on conflict (key) do nothing`; a test edits `support`, runs the seed and
  finds the edit intact. `STAFF_PERMISSIONS` gains `staff.manage`; `STAFF_ROLES.owner` holds it.
- **Q12.4 Roles can be listed, created, changed and removed.** Procedures `staffRoles.list`,
  `staffRoles.save`, `staffRoles.remove` with permission `staff.manage`, shapes of design 4.2.
  Refusals (`VALIDATION` with these codes, nothing written): `invalid_key` (not
  `^[a-z][a-z0-9_-]{1,39}$`), `key_taken`, `unknown_permission`, `exceeds_own_rights`,
  `owner_fixed` (any change to or removal of `owner`), `in_use` (removal while a staff user
  holds it), `last_manager`; a stale `version` is `CONFLICT`.
- **Q12.5 Staff users can be listed, added, re-roled and disabled.** `staffUsers.list`,
  `staffUsers.add`, `staffUsers.setRole`, `staffUsers.setDisabled` with permission
  `staff.manage`. Refusals: `exceeds_own_rights` (a role whose permissions the editor does not
  all hold), `own_account` (changing one's own role or disabling oneself), `last_manager` (no
  active staff user with `staff.manage` would be left), `unknown_role`, `email_taken`. A role
  change or a disable ends that person's staff sessions; disabling sets `banned`.
- **Q12.6 Every change is audited.** Each successful write leaves one `platform.staff_audit`
  row with the input (no secret); a refused one leaves none. The list procedures are in
  `READ_ONLY_PROCEDURES`.
- **Q12.7 The staff permission matrix.** A test calls every procedure of the staff contract
  with three seeded roles (`owner`, `support`, and a custom role holding only `usage.read`) and
  expects `403` exactly where the role lacks the procedure's permission. The existing
  `packages/server-admin/test/coverage.test.ts` still passes, with `staff.manage` added to its
  list of permissions refused to `support`.
- **Q12.8 The first owner is a packaged command.** `pnpm staff:owner -- --email <e> --name <n>`
  (`tools/staff/owner.mjs`, script in `package.json`) calls `ensureStaffUser` with role
  `owner`; it refuses (exit 1, one line) when an owner exists, unless `--another`; it prints
  the address of the admin app and that the authenticator is enrolled at first sign-in. Tested
  against the test database.
- **Q12.9 Screens.** `apps/admin/src/views/staff/roles.tsx` (list, create, edit with one
  checkbox per permission, its catalog label and description; owner shown read-only) and
  `staff/users.tsx` (list, add, change role, disable), reached from the shell's "Staff" entry
  shown only with `staff.manage`. Built-in text from the staff catalog; `start`/`end` only; the
  new screens pass the accessibility scan. `e2e/admin/staff-roles.spec.ts` creates a role with
  one permission, gives it to a second staff user, and that user sees only what the permission
  allows.
- **Q12.10 Documents.** Added lines only: `docs/ARCHITECTURE.md` section 13 (the roles are rows),
  `docs/HOWTO.md` ("Add a staff permission": `owner` has it at once; a migration adds the name
  to `support` or another seeded role where it belongs, as design 2.2), `docs/RUNBOOK.md` (the command; recovering when the last manager is lost: the
  command with `--another`), `docs/HUMAN_TODO.md` item 7.1 rewritten to the command,
  `docs/THREAT_MODEL.md` (staff self-escalation closed).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| Staff matrix | every procedure × three roles as expected | `pnpm test packages/server-admin/test/staff-roles` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K1, K2 | not worse than at the start (no tenant table or procedure is added) | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| K7 staff screens | not worse than at the start | `pnpm kpi:k7` |

## What changes for people using the app

Tenants: nothing. Staff: an owner sees a Staff screen and can create roles; a role change
reaches a signed-in staff member within 30 seconds. Re-running the seed no longer resets edited
roles.

## Frozen clauses changed

None. A step that finds a frozen pin it must change records it in `docs/DECISIONS.md` with
`pnpm contract:record` and names it in its report.

## Out of scope

The console layout per staff role and staff block types (part 19); access grants (T12G);
staff passkeys (T05); per-tenant scoping of a staff role (not asked).

## Decisions taken by default

- The vocabulary of permissions stays code; roles are rows (design 2.1).
- `owner` cannot be edited and always holds every permission (2.3).
- Nobody hands out a permission they do not hold; nobody changes their own role (2.3).
- The cache is 30 seconds, as for tenant roles.

## Step outline

"Fable" is the independent review of a change to permissions (`fable` at `high`); "opus" is a
standard review (`opus` at `high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12AS01 | Migration and seed | build | `platform/1200_staff_roles_data.sql`; Drizzle columns in `packages/db/src/schema/staff.ts`; `staff.manage` in `STAFF_PERMISSIONS` and `owner`; the seed's `do nothing`; tests of Q12.2 and Q12.3. Proven by `pnpm db:migrate` (twice), `pnpm check`, `pnpm test tools/seed packages/db` | sonnet, high | opus | Q12.2, Q12.3 |
| T12AS02 | The gate reads the table | build | `staff-roles.ts` (`tableRolePermissions`, cache, `clearStaffRoleCache`); default in `app.ts`; `packages/server-admin/test/staff-roles/gate.test.ts`. Proven by `pnpm test packages/server-admin` | opus, high | Fable | Q12.1 |
| T12AS03 | Rules of a staff change | build | `packages/server-admin/src/staff-rules.ts` (pure: `staffCovers(editorPermissions, permissions)`, the key pattern, `owner_fixed`, `own_account`; `lastManagerLeft(tx, change)` in SQL with `for update` on the rows it reads); `test/staff-roles/rules.test.ts` with concurrent demotion of two managers. Proven by `pnpm test packages/server-admin/test/staff-roles` | opus, high | Fable | Q12.4, Q12.5 |
| T12AS04 | Role procedures | build | Contract entries in `packages/api-contract-admin/src/contract.ts`, handlers `procedures/staff-roles.ts`, audit and `READ_ONLY_PROCEDURES`; `test/staff-roles/roles.test.ts`. Proven by the test, `pnpm check` | opus, medium | opus | Q12.4, Q12.6 |
| T12AS05 | Staff user procedures | build | `procedures/staff-users.ts` (with `ensureStaffUser`, session ending, `banned`); `test/staff-roles/users.test.ts`. Proven by the test | opus, medium | Fable | Q12.5, Q12.6 |
| T12AS06 | Staff permission matrix | test | `test/staff-roles/matrix.test.ts` (every procedure × three roles); repairs. Proven by the test and `coverage.test.ts` | sonnet, high | opus | Q12.7 |
| T12AS07 | The first-owner command | build | `tools/staff/owner.mjs`, script `staff:owner`, `tools/staff/test/owner.test.ts`. Proven by the test | sonnet, medium | opus | Q12.8 |
| T12AS08 | Staff screens | build | `apps/admin/src/views/staff/roles.tsx`, `users.tsx`, router and shell entry, catalog text, `e2e/admin/staff-roles.spec.ts`, the screens in the a11y scan. Proven by `pnpm test:e2e e2e/admin/staff-roles.spec.ts`, `pnpm test:a11y`, `pnpm kpi:k7` | sonnet, high | opus | Q12.9 |
| T12AS09 | Integration | integrate | The whole staff flow from the command to a custom role in the browser; repairs of what the reviews of S02, S03 and S05 left open. Proven by `pnpm verify`, `pnpm test:e2e` | opus, medium | Fable | Q12.1 to Q12.9 |
| T12AS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; the staff matrix suite added to `tools/accept/suites.json`; K7 read; `node tools/accept/run.mjs --floor --raise` | sonnet, medium | none | all |
| T12AS11 | Documents | docs | The added lines of Q12.10 | sonnet, medium | sonnet | Q12.10 |

Order: S01, S02, S03; S04 and S05 after S03; S06 after S04 and S05; S07 after S01; S08 after
S04 and S05; S09 after S06, S07, S08; then S10, S11.
