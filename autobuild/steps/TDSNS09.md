# TDSNS09 · Independent review of the design selection (TDSNS07, TDSNS08): settings, permissions, feature key, tenant isolation

## Outcome

TDSNS07 and TDSNS08 added a platform setting chosen by staff, a tenant setting behind a new feature
key, a definer function the client role may call, a tenant table and four procedures.
`docs/REQUIREMENTS.md` section 12 requires that a change to permissions and tenant isolation is
reviewed by an agent that did not see the work (QDSN.7); you are that agent. When you are done, no
way is left open for a tenant to read or change another tenant's choice, for a tenant to change the
platform default, for a staff member without `design.manage` to change it, or for a pack choice to
put anything but a built-in pack's validated values into a page; each way you tried is closed by a
test, or the report says what you tried. Judge from the briefs, the diff and the code, not from the
step reports.

**Find the work.** `git log --format='%H %s' --grep='^TDSNS0[78]'` lists the commits. Read each diff
(`git show <sha>`), then the files it touched.

**Answer each item in the report as a line `Item <n>: tried how, result, the test that holds it`:**

1. Feature gate: `design.settingsGet`/`settingsSet` without `design.packs` (`NOT_FOUND`), with the
   feature but without `customize` (`FORBIDDEN`), in a support session, in the read-only and shut
   stages; the feature starts off (in no seeded plan, left out of the test plan of
   `packages/server/src/testing.ts`).
2. Tenant isolation of `tenant.design_settings`: `tenant_fn.protect`, the client role's privileges
   (no delete), purge; `designOf` and `tenantDesignPack` read only through `getTenantDb`; a request
   on tenant A's host never reads or answers B's choice (procedures and `/api/branding/colors`).
3. `platform_api.design_default()`: definer rules (search path with `pg_temp` last, qualified types),
   grants exactly `erp_client, erp_admin`, no argument, nothing but a pack key returned; the platform
   table gives `erp_client` nothing (`docs/contracts/tenancy.md` §1.5).
4. Staff: `design.platformSet` only with `design.manage` (owner yes; support and a custom role no);
   `design.platformGet` read-only and in `READ_ONLY_PROCEDURES`; the staff audit row written in the
   same transaction; a tenant user's session refused by the staff API.
5. Input: only keys of the built-in registry are stored or answered; an unknown, oversized or
   malformed key (upper case, `../`, 41 characters, an object) is refused before any write; the API
   never takes or returns a pack body, so no CSS from a request reaches a page.
6. `commitChange`: the row, the audit row and the outbox event in one transaction; two first writes
   at once leave one row and two audit rows with the right `before`.
7. Migrations: additive; both files give the same catalog whether they run before or after the
   `0090`/`0095`/`01xx` files; no SQL joins the platform and tenant schemas.
8. K1 coverage: the new table, procedures and function have their isolation inputs.
9. Anything else the diff opens.

**Repair** each real problem with a test that fails before your fix. Keep every passing test as it
is. If a fix would need a frozen contract file, do not change it: report it as high severity with
what should change.

Rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code).

## Read

- `autobuild/steps/TDSNS07.md`, `autobuild/steps/TDSNS08.md`, `autobuild/SPEC.md` (QDSN.3, QDSN.7);
  the diff of the TDSNS07 and TDSNS08 commits
- `docs/contracts/tenancy.md` §1.4, §1.5, §2.2 (read only); `docs/HOWTO.md` "How to add a definer function"
- Read `autobuild/reports/TDSNS07*.md` and `TDSNS08*.md` only at the end, to compare with your findings.

## Owns

- The files TDSNS07 and TDSNS08 changed, for repairs only; new test files under
  `packages/server/test/design/`, `packages/server-admin/test/design/`, `packages/db/test/security/`
- `docs/DECISIONS.md`: `- TDSNS09:` lines at the end, one per repair
- `autobuild/reports/TDSNS09.md`: lines `Item 1:` to `Item 9:`, a line starting `Findings:` (one
  entry per finding: what, severity high/medium/low, the test, the fix or why none) and a line
  starting `Changed sensitive files:` (every changed file under `packages/db/migrations`,
  `packages/server/src/middleware`, `packages/server-admin/src`, `packages/api-contract-admin/src`,
  or `none`). Your own repairs are reviewed after you by an Opus reviewer, which reads that line.

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, the checks (`tools/checks`), the shared guards (the staff matrix and coverage tests,
  the billing-stage matrix, the isolation procedure walk, the definer-function security tests), the
  owner's documents. An applied migration is never edited: a repair of the SQL is a new file
  `0061_…` in the same folder.

## Interfaces

- Consumes: what TDSNS07 and TDSNS08 added (their `- TDSNS07:`/`- TDSNS08:` lines in `docs/DECISIONS.md`).
- Provides: `autobuild/reports/TDSNS09.md` for TDSNS12, TDSNS13 and the track session (Fable owed row).

## Done when

- `pnpm verify` exits 0.
- The first check of this step in `autobuild/plan.json` passes (the design, staff and isolation tests).
- The report has `Item 1:` to `Item 9:`, `Findings:` and `Changed sensitive files:`.
- Each repair has a test that failed before it and a `- TDSNS09:` line; `node tools/checks/frozen.mjs` exits 0.

## Out of scope

- The packs, the provider and the shell (TDSNS01 to TDSNS06, TDSNS10); the apps (TDSNS11);
  refactors for taste; new features.
