# TDSNS10 · Independent review of the design selection (TDSNS07 to TDSNS09 and the isolation lines of the merge of main): settings, permissions, feature key, tenant isolation

## Outcome

TDSNS07 to TDSNS09 added a platform setting chosen by staff, a tenant setting behind a new feature
key, a definer function the client role may call, a tenant table, four procedures, a staff
permission and two public routes that answer a pack key. When `main` was merged into the track
(commit `50e31bd2`, "Merge remote-tracking branch 'origin/main' into claude/final-build-tdsn"), the
track classified its tenant table in main's restore manifest (`TENANT_TABLES`); that line, and
TDSNS07's change to the K1 test `packages/server/test/isolation/platform-api.test.ts`, touch tenant
isolation too and are part of this review (item 10). `docs/REQUIREMENTS.md` section 12 requires
that a change to permissions and tenant isolation is reviewed by an agent that did not see the work
(QDSN.7); you are that agent. When you are done, no way is left open for a tenant to read or change
another tenant's choice, for a tenant to change the platform default, for a staff member without
`design.manage` to change it, or for a pack choice to put anything but a built-in pack's validated
values into a page; each way you tried is closed by a test, or the report says what you tried. Judge
from the briefs, the diff and the code, not from the step reports.

**Find the work.** `git log --format='%H %s' --grep='^TDSNS0[789]'` lists the commits. Read each
diff (`git show <sha>`), then the files it touched. The merge's own lines on the track's side:
`git diff 50e31bd2^2 50e31bd2 -- packages/db/src/tenant-tables.ts packages/db/test/tenant-tables.test.ts
packages/server/test/isolation-inputs/platform-api.ts packages/server/test/isolation/client-functions.test.ts
packages/db/test/client-role.extras.json`, and the `TDSN merge` lines at the end of the TDSNS07 block
of `docs/DECISIONS.md`.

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
   same transaction (and the `- TDSNS09:` line saying it stands for `commitChange`, which the platform
   lacks); a tenant user's session refused by the staff API; the exact edits of the shared staff
   tests are only these: `'design.manage'` added in `coverage.test.ts`, `'design.platformGet'` and
   `'design.platformSet'` added in `packages/server-admin/test/gate/gate.test.ts`, `'design'` added
   to the groups in `packages/api-contract-admin/test/contract.test.ts`.
5. The two `/api/design/default` routes (client and admin hosts) and the `design` member of
   `/api/branding/colors`: no session needed, nothing but a registry key answered, no tenant data,
   the admin route behind the same settings refusal as `/api/health`.
6. Input: only keys of the built-in registry are stored or answered; an unknown, oversized or
   malformed key (upper case, `../`, 41 characters, an object) is refused before any write; the API
   never takes or returns a pack body, so no CSS from a request reaches a page.
7. `commitChange`: the row, the audit row and the outbox event in one transaction; two first writes
   at once leave one row and two audit rows with the right `before`; the billing-stage edit is only
   `design.settingsGet` added to `reads`.
8. Migrations: additive; both files give the same catalog whether they run before or after the
   `0090`/`0095`/`01xx` files and main's later ones (platform `3600_inbox_routes`,
   `3800_tenant_restore_runs`; tenant `08xx` workflow files, `1000_print_outputs`, `36xx` inbox
   files, `3810_restore_stage`): on the track's database 0060 ran first, on main's it runs last; no
   SQL joins the platform and tenant schemas; every test touching the platform row uses
   `withPlatformDesignPack`.
9. Anything else the diff opens; K1 and K2 still pass (the checks of this step run them).
10. The merge's isolation lines: (a) `design_settings` is classified `restore: 'keep'` in
   `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`): judge it against the kinds of
   `docs/design/part-38.md` 2.4 (a tenant restore must never bring back or keep another tenant's
   choice, and a kept table needs no restore write: erp_admin holds only `select` on it); the only
   change to `packages/db/test/tenant-tables.test.ts` is the `keep` count 21 → 22 with its title and
   the one `design_settings` assertion; (b) TDSNS07's change to
   `packages/server/test/isolation/platform-api.test.ts`: only entries with `args: []` are exempt from
   the "swaps no id" rule, each gets its own case (called as erp_client it succeeds, answers nothing of
   tenant B, changes nothing of B), and since the merge `design_default` is still the only such entry
   among main's added ones (`inbox_route_*`, `inbox_routes_of` swap ids); no entry with arguments lost
   a case.

**Repair** each real problem with a test that fails before your fix. Keep every passing test as it
is. If a fix would need a frozen contract file, do not change it: report it as high severity with
what should change.

Rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code).

## Read

- `autobuild/steps/TDSNS07.md`, `TDSNS08.md`, `TDSNS09.md`, `autobuild/SPEC.md` (QDSN.3, QDSN.7);
  the diff of the TDSNS07 to TDSNS09 commits
- `docs/contracts/tenancy.md` §1.4, §1.5, §2.2, §2.5 (read only); `docs/HOWTO.md` "How to add a definer function"
  and "Add a tenant table"; `docs/design/part-38.md` 2.4; `autobuild/CHAIN.md` "Tenant tables and the
  restore manifest"
- Read `autobuild/reports/TDSNS07*.md` to `TDSNS09*.md` only at the end, to compare with your findings.

## Owns

- The files TDSNS07 to TDSNS09 changed, for repairs only; `packages/db/src/tenant-tables.ts` (the
  `design_settings` entry) and the matching count in `packages/db/test/tenant-tables.test.ts`, only
  if item 10 finds the kind wrong (with a `- TDSNS10:` line giving the reason);
  `packages/server/test/isolation/platform-api.test.ts`, only to make it stricter; new test files under
  `packages/server/test/design/`, `packages/server-admin/test/design/`, `packages/db/test/security/`
- `docs/DECISIONS.md`: `- TDSNS10:` lines at the end, one per repair
- `autobuild/reports/TDSNS10.md`: lines `Item 1:` to `Item 10:`, a line starting `Findings:` (one
  entry per finding: what, severity high/medium/low, the test, the fix or why none) and a line
  starting `Changed sensitive files:` (every changed file under `packages/db/migrations`,
  `packages/server/src/middleware`, `packages/server-admin/src`, `packages/api-contract-admin/src`,
  `packages/db/src/tenant-tables.ts`, or `none`). Your own repairs are reviewed after you by an Opus reviewer, which reads that line.

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: frozen contract files, the
  browser suite, the checks (`tools/checks`), the shared guards (the staff matrix, coverage and gate
  tests, the staff contract test, the billing-stage matrix, the isolation procedure walk, the
  definer-function security tests), the
  owner's documents. An applied migration is never edited: a repair of the SQL is a new file
  `0061_…` in the same folder.

## Interfaces

- Consumes: what TDSNS07 to TDSNS09 added (their `- TDSNS07:` to `- TDSNS09:` lines in `docs/DECISIONS.md`).
- Provides: `autobuild/reports/TDSNS10.md` for TDSNS13, TDSNS14 and the track session (Fable owed row).

## Done when

- `pnpm verify` exits 0.
- The checks of this step in `autobuild/plan.json` pass (the design, staff and isolation tests, the
  restore manifest test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`).
- The report has `Item 1:` to `Item 10:`, `Findings:` and `Changed sensitive files:`.
- Each repair has a test that failed before it and a `- TDSNS10:` line; `node tools/checks/frozen.mjs` exits 0.

## Out of scope

- The packs, the provider and the shell (TDSNS01 to TDSNS06, TDSNS11); the apps (TDSNS12);
  refactors for taste; new features.
