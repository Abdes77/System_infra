# TSETS09 · Independent review of the whole track (isolation, permissions)

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation and permissions have their independent review
(`docs/REQUIREMENTS.md` section 12) before the merge. You are that agent: you start fresh, with
this brief only. This review would have run on Fable; under the owner's rule of 9 December 2026
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable
pass is owed.

Examine, in this order, each with the code path named:

1. Storage (`packages/db/migrations/tenant/3790_module_settings.sql`,
   `packages/db/migrations/platform/3791_module_setting_presets.sql`, `packages/db/src/platform-api.ts`):
   the tenant table's key and protection; the client role's reach into the presets table and
   `tenant_overrides.setting_preset` (only the two functions, read-only); both definer rules.
2. The data path (`packages/server/src/settings-module/{store,resolver,registry}.ts`): only the
   request's `TenantDb`, writes only through `commitChange`, the per-request reader cannot be
   shared across tenants or outlive its request, invalid stored values never reach a caller.
3. The tenant API (`packages/api-contract/src/contract/settings.ts`,
   `packages/server/src/procedures/settings.ts`): feature, scope, grant `customize`, `effect`;
   only `tenantEditable` settings writable; the tenant only from the request.
4. The staff API (`packages/api-contract-admin/src/contract.ts` `staff.settingPresets`,
   `packages/server-admin/src/procedures/setting-presets.ts`): permissions, validation against the
   declaration, `assign` touching one tenant's row, audit; nothing staff-only outside the four
   staff packages (`pnpm check:markers` is part of `pnpm check`).
5. Values in the open: no setting value in a log line, an error text, an event payload, or the
   audit summary of a sensitive setting.
6. The pure package (`packages/settings-registry/src/**`): no prototype pollution through keys or
   object values, strict objects, size limit before any parse of a large value.

This review also stands in for a review of TSETS08 (the hardening step has none of its own):
read TSETS08's diff (its repairs and `packages/server/test/isolation/settings-module.test.ts`)
as part of points 1–6. Before your own reading, spot-check TSETS08's attack cases: for at least cases 1, 2, 4 and 10 of
`packages/server/test/isolation/settings-module.test.ts`, remove the guarding line, see the case
fail, restore it (say in the report which line each case guards). A case that still passes is a
finding: make it assert what its title says.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` (format of
`docs/HOWTO.md` "Close a security finding"; `"step": "open"` with a reason) with one item in
`docs/HUMAN_TODO.md`; each finding you repair is recorded with `"step": "TSETS09"` and `closedBy`
naming the test file that contains its id, and `docs/security/findings.lock.json` gets the same
step. Run `node tools/checks/findings.mjs --report --write` after any change to the findings.
Problems outside this track go into your report under `For the chain session:` (not repaired
here, `autobuild/CHAIN.md` rule 7). Finally append two rows to the table of
`autobuild/FABLE_OWED.md`, in its format:
`| TSET | TSETS08 | hardening pass (13 attack cases, repairs) reviewed inside the independent whole-track review TSETS09 on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |` and
`| TSET | TSETS09 | independent whole-track review (isolation and permissions of the settings registry) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |`.

## Read

- `docs/design/part-37.md` sections M6, M9, 3, 5; `autobuild/SPEC.md` Q37.121–Q37.125
- `git diff origin/main...HEAD --stat` (three dots: the track's own changes), then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/settings-registry/src/**`, `packages/server/src/settings-module/**`,
  `packages/server/src/procedures/settings.ts`, `packages/api-contract/src/contract/settings.ts`,
  `packages/server-admin/src/procedures/setting-presets.ts`, `packages/server-admin/src/audit.ts`,
  the `settingPresets` member of `packages/api-contract-admin/src/contract.ts`, a new additive migration (tenant `3792_…`,
  platform `3793_…`) if a database guard is missing; tests under `packages/*/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TSETS08 (add
  cases, never loosen one); applied migrations; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TSETS09`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/settings-module.test.ts packages/server/test/settings-module packages/server-admin/test/settings-presets` passes
- K1 is not this step's check; do not run `pnpm kpi:*` (the acceptance step does)
- your report lists each of the six points with what you checked and found, the spot-checks,
  and `For the chain session:`

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TSETS08's commit): each is correct, has a
test that fails without it, weakens no earlier test, and every finding entry is honest. If that
diff holds no code or test change (only findings files, `FABLE_OWED.md` or nothing), write
`No changes needed.` with what you checked. Leave K1, K2 and K4 to the gate. Do not
read `autobuild/reports/TSETS09.md` before you have formed your own findings.

## Out of scope

- New features; style changes; the acceptance run (TSETS10).
