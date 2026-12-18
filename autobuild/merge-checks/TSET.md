VERDICT: OK TO MERGE

Independent review of `origin/main...origin/claude/final-build-tset` (track TSET, typed module settings), read from the code only. The reviewer did not see the work being built.

## MUST

None.

## Checks

1. Tenant isolation
   - `packages/db/migrations/tenant/3790_module_settings.sql:19` has the primary key `(tenant_id, module, key)`, and `:28` has `select tenant_fn.protect('tenant.module_settings')`.
   - `packages/db/src/tenant-tables.ts:62`: `module_settings: { restore: 'restore' }` is in TENANT_TABLES. The manifest count test moves from 40 to 41 and nothing else changes (`packages/db/test/tenant-tables.test.ts:81-83`).
   - Store and reader (`packages/server/src/settings-module/store.ts:44-60, 79-91, 133-268`) take only the request's `TenantDb` and use `tx.tenantId`. Both writes go through `commitChange` (audit row plus the `settings.module.changed` outbox event). The tenant comes from the request context and never from the input (`packages/server/src/procedures/settings.ts:96-118`).
   - No SQL joins platform and tenant. Presets reach the server only through the two security-definer functions `platform_api.module_setting_presets_of` and `platform_api.module_setting_preset_name` (`3791_module_setting_presets.sql:38-60`), which have `pg_temp` last and EXECUTE only for erp_client and erp_admin.
   - erp_client has no privilege on `platform.module_setting_presets`. `client-role.extras.json` lists only the two function EXECUTEs and the tenant table, and `module-settings-tables.test.ts:373` checks that every verb gives 42501. Only staff (`authDb('admin')`, server-admin) write presets and assignments.
   - Presets are platform data that belong to no tenant. A tenant's own values live only in the protected tenant table, so presets cannot carry one tenant's settings to another. A request reader is bound to its context's `db` and refuses a swapped one (`resolver.ts:218-234`). Isolation attack cases 1, 2, 3 and 10 cover this.

2. Permissions
   - All three tenant procedures use `{ feature: 'settings.module', grant: 'customize' }` (`packages/api-contract/src/contract/settings.ts:15`). The new feature key comes last in `FEATURES` and starts off: no seed or plan grants it, and the test plans leave it out.
   - The store refuses a setting that is not `tenantEditable` (`store.ts:63-68`; FORBIDDEN). The reader also ignores a live tenant row of such a setting that was written behind the store (`resolver.ts:74-89`).
   - The staff procedures live only in `packages/server-admin` and `packages/api-contract-admin` (`list` needs tenants.read; `set`, `remove` and `assign` need plans.write), and the gate test lists them. `@erp/settings-registry` is shared and holds no staff-only code.

3. Secrets
   - The code has no setting kind for secrets or credentials, and no module declares settings yet (`modules.ts` is empty).
   - `sensitive` settings keep their values out of the tenant audit detail (`store.ts:106-114`) and out of logs. Staff audit rows redact the preset `value` (`server-admin/src/audit.ts` REDACTED_INPUT).
   - Nothing is stored that should be encrypted.

4. Contract test
   - `packages/api-contract/test/contract.test.ts` changes only additively: the title gains ", then settings.module", and `'settings.module'` is added at the end of the expected list.
   - Every clause and key from main is still there, in the same order. The change is recorded in docs/DECISIONS.md ("TSET third merge of main (T09B)").
   - Every other test edit only adds to a list or a count (gate list, client-functions SURFACE, billing read list, restore count 41). No test was removed, skipped or loosened.

5. Validation
   - On a tenant write, the contract caps the JSON at 16,384 bytes, then `validateSetting` (size, then the declared zod schema) runs in the store before the tidied value is stored (`store.ts:138-147`).
   - Staff preset writes also run through `validateSetting` and the scope check (`setting-presets.ts:107-119`).
   - The reader validates every stored row again when it resolves. The database adds size and name check constraints as a backstop.
   - No `eval`, `new Function` or dynamic import was found.

## SHOULD / NOTE

- NOTE (secrets): `packages/server/src/procedures/settings.ts:70-76` returns `default`, `value`, `inherited` and `tenant.value` for every declared setting, including `sensitive` ones and ones that are not `tenantEditable`, to any member with `customize`. As `define.ts:28` says, `sensitive` only keeps the value out of the audit detail and logs; it does not hide it from readers. The only thing that keeps credentials out of settings is the rule in `docs/HOWTO.md:943` ("Never put a secret in a setting"); nothing in code enforces it. This is harmless today because no module declares settings. If a "secret" or "staff-only, hidden" flag is ever needed, it has to be added together with redaction in `get` and in `staff.settingPresets.list`.
- NOTE: `staff.settingPresets.set` checks that a `plan:<key>` plan exists (`packages/server-admin/src/procedures/setting-presets.ts:120-125`) outside the write transaction. A plan removed at that same moment would leave an orphan preset row. This only affects staff and is harmless: an orphan preset applies to no tenant.
- NOTE: erp_client can call `platform_api.module_setting_presets_of(text)` with any preset name. The server only passes the name it derives (the assigned preset, or the plan preset `plan:<planKey>`). Presets are staff data that belong to no tenant, and threat model CF-8 admits this. Nothing tenant-scoped leaks through it.
