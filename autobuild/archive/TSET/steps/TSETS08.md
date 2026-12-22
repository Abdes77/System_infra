# TSETS08 · Hardening: the attack cases of Q37.125

## Outcome

The isolation and permission promises of the settings registry are pinned by attack cases that
fail when a guard is removed (`autobuild/SPEC.md` Q37.125; design part 37 section 5: "settings
layers: a tenant cannot write a preset"). One file,
`packages/server/test/isolation/settings-module.test.ts`, run by `pnpm kpi:k1` (it is in the K1
suite folder), each case titled `TSET attack <n>: <what>` (one `it('TSET attack <n>: ...')` per case), against the test app
and two tenants A and B with its own fixture module `tset_attack`, registered in `beforeAll`
through `registerModuleSettings` and removed in `afterAll` with the helper of
`packages/server/src/testing.ts` (TSETS05's `isolation_probe` is a different module):

1. A's `settings.module.set` and `.reset` never change B's row of the same module and key, and
   B's `get` never shows A's value (and the reverse).
2. A tenant cannot write a preset: no tenant procedure reaches `platform.module_setting_presets`;
   as `erp_client`, insert, update, delete and select on it are refused; the two
   `platform_api.module_setting_*` functions write nothing.
3. A tenant cannot change its preset assignment: no tenant procedure or client function writes
   `platform.tenant_overrides.setting_preset`.
4. A setting that is not `tenantEditable` can be neither set nor reset by a tenant (`FORBIDDEN`),
   and a row of it written behind the store's back is ignored by the resolver with an issue.
5. A value is validated on write (`VALIDATION`, paths) and on read: an invalid tenant row falls
   back to the preset, an invalid preset row to the default, each reported as an issue and by the
   warn line, which holds no value.
6. Size: a value of exactly 16,384 bytes of canonical JSON is accepted and one byte more is
   refused by the contract and the store; a row over the database backstop (32,768 bytes of
   `value::text`) written by plain SQL is refused by the check.
7. An unknown module or key, and keys like `__proto__` or `constructor`, answer `NOT_FOUND` and
   write nothing.
8. A member without `customize` gets `FORBIDDEN` from all three procedures; a tenant without
   `settings.module` gets `NOT_FOUND`.
9. A stale `expectedVersion` gets `CONFLICT` and changes nothing; two concurrent sets naming the
   same `expectedVersion` give exactly one success and one `CONFLICT`; two racing first sets
   (`expectedVersion` null) the same, never a 500; after a reset, the version before the reset
   gets `CONFLICT`.
10. The per-request reader: a reader made for A's request, if reused with B's database by
    mistake, is refused or reads B's own rows, never A's (prove the cache key cannot cross
    tenants); a new request sees a value written by the previous one.
11. Staff: the `support` role may `staff.settingPresets.list` but not `set`, `remove` or
    `assign` (`FORBIDDEN`); a preset value that fails its declaration is refused; `assign` of A
    leaves B's resolution unchanged.
12. A sensitive setting's value appears in no audit summary (tenant and staff), no outbox
    payload, no log line and no error text.
13. In the read-only billing stage `set` and `reset` answer `402 TENANT_READ_ONLY` and `get`
    answers.

Each case must fail without its guard: for at least cases 1, 2, 4, 5 and 10, temporarily
remove the guarding line, see the case fail, restore it, and name the line in your report.
A defect found here is repaired, with the case that found it, in the paths listed under
"Owns". A defect rated medium or higher that cannot be repaired here goes to
`docs/security/findings.json` as `"step": "open"` with a reason naming its `docs/HUMAN_TODO.md`
item (`docs/HOWTO.md` "Close a security finding"); run
`node tools/checks/findings.mjs --report --write` after any change to the findings.

Rule 14 does not apply (platform-specific isolation code).

## Read

- `autobuild/SPEC.md` Q37.125; `docs/design/part-37.md` section 5
- `packages/server/test/isolation/inbox.test.ts` lines 1–80 (an attack file to copy the set-up from)
- `packages/server/test/procedures/settings-module.test.ts` (TSETS05), `packages/server-admin/test/settings-presets/` (TSETS06) for their set-ups
- `docs/HOWTO.md` "Close a security finding"

## Owns

- `packages/server/test/isolation/settings-module.test.ts` (new)
- Repairs in `packages/server/src/settings-module/**`, `packages/server/src/procedures/settings.ts`,
  `packages/api-contract/src/contract/settings.ts`, the `settingPresets` member of
  `packages/api-contract-admin/src/contract.ts`, `packages/server-admin/src/audit.ts`,
  `packages/server-admin/src/procedures/setting-presets.ts`, `packages/settings-registry/src/**`,
  with tests; a new additive migration `packages/db/migrations/tenant/3792_…` or
  `platform/3793_…` only if a database guard is missing
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only), `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; applied migrations; `e2e/**`.

## Interfaces

- Consumes everything of TSETS01–TSETS06. Provides the attack cases TSETS09 spot-checks and
  TSETS10 runs.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/settings-module.test.ts` passes with at least 13 cases titled `TSET attack`
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are run by the gate after you finish; do not run
  them yourself
- `node tools/checks/findings.mjs --schema` exits 0

## Out of scope

- New features; the independent review (TSETS09); the acceptance run (TSETS10).

## Review

This step has no review of its own: TSETS09, the independent whole-track review, spot-checks
these cases, reviews the repairs and writes the `autobuild/FABLE_OWED.md` row for this step.
