STATUS: DONE

# TSETS05: tenant procedures `settings.module.get`, `.set`, `.reset` and feature `settings.module`

## Done when

- `pnpm verify` exits 0. I ran it in the background and it ended with `verify: pnpm test ok in 758.9 s` / `verify: ok in 759.1 s`, exit 0.
- `pnpm test packages/server/test/procedures/settings-module.test.ts packages/api-contract/test/contract.test.ts`: `Test Files 2 passed (2)`, `Tests 24 passed (24)`.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`: `Test Files 2 passed (2)`, `Tests 531 passed (531)`. With `-t settings.module` on the isolation suite I got `9 passed`: 3 procedures × (valid call, A's session on B's host, an outsider on B's host).
- `pnpm kpi:k1 --gate`: I did not run it, as the brief says. `packages/server/test/isolation-inputs/settings.ts` gives a valid call for each of the three `settings.module.*` procedures.

## What was built

- **Feature key:** `settings.module` is added at the end of `FEATURES` in `packages/config/src/features.ts`, with the description the brief gives.
- **Contract:** `packages/api-contract/src/contract/settings.ts` is new and is exported as `settings` from `contract/index.ts`.
  - Each procedure has `feature: 'settings.module'`, `scope: 'tenant'` and `grant: 'customize'`. `get` has effect `read`; `set` and `reset` have effect `change`.
  - Inputs are bounded:
    - `module` and `key` must match copies of the registry's patterns.
    - `value` may be at most 16,384 bytes of JSON; a larger one gets `400`, and the store checks the size again.
    - `expectedVersion` must be from 1 to 2,147,483,647; `set` also accepts null.
  - Field descriptions and values are plain JSON (`jsonObjectSchema` and `z.unknown()`).
- **Handlers:** `packages/server/src/procedures/settings.ts` is new and wired into the router. It calls only `moduleSettingsFor(t)`, `setTenantValue(t.db, t.actor, …)` and `resetTenantValue(t.db, t.actor, …)`, so the tenant always comes from the request. Store errors map to contract errors:
  - `SettingNotFoundError` → `NOT_FOUND`
  - `SettingNotEditableError` → plain `FORBIDDEN`
  - `ValidationError` → `VALIDATION`, one issue per problem at path `value.<path>`
  - `SettingConflictError` → `CONFLICT` with reason `version`
- **Architecture table:** one row for `settings.module` added to `docs/ARCHITECTURE.md` section 10, just before the `workflows` rows.
- **Isolation inputs:** `packages/server/test/isolation-inputs/settings.ts` registers the fixture module `isolation_probe` (`greeting` can be changed by a tenant, `quota` cannot). Its valid calls return 200 whichever order they run in. The suite's fingerprint of every tenant table shows that tenant B's rows are unchanged.
- **Tests:** `packages/server/test/procedures/settings-module.test.ts` has 9 tests covering:
  - feature off → 404;
  - a member without `customize` → 403 on all three procedures;
  - an unknown module or key → 404, and a malformed name → 400;
  - `get` showing the default, preset and tenant sources, plus an invalid stored row reported as an issue without its value;
  - `set` then `get`, and the same value again giving `changed: false`;
  - a setting a tenant cannot change → plain `FORBIDDEN`;
  - an invalid value → `value.open` / `value.close` issues;
  - a value over the size limit → 400;
  - a stale version → `CONFLICT`;
  - `reset` going back to the preset value, with the tombstone version;
  - audit rows and events for a sensitive setting that hold no value.

## Deviations

- **Files edited outside the Owns list, to wire the work in:**
  - `packages/api-contract/test/contract.test.ts`: added `settings.module` to the list of feature keys.
  - `packages/server/test/billing-stage/matrix.test.ts`: added `settings.module.get` to the design's list of read procedures. Otherwise every procedure not on that list must be `change`.
  - `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`: the test plans leave `settings.module` out, the same as the other later keys, so it starts off.
- **Contract order:** in `contract/index.ts`, `settings` comes before `billing`, because `json.test.ts` expects `billing` to be the last group.
- **Extra registry read in `get`:** besides the reader's `view` and `resolve`, the handler reads `moduleSettingsRegistry()` for each setting's `labelKey`, `helpKey`, `field`, `default` and `scopes`, which the view does not carry. No change to `settings-module/**` was needed.
- **B has no row of its own:** the isolation inputs cannot seed a row for tenant B (`prepare` only gets A's ids, and `world.ts` is not mine to change). B's `tenant.module_settings` is covered by the fingerprint of every tenant table as an empty table. TSETS08's attack cases can seed one.
- **Nothing copied from the owner's repository:** the request-facing checks of the source's `viewForUser` / `updateForUser` already live in TSETS04's ported store and reader. So no code was copied and there is no `THIRD_PARTY.md` row; this is recorded in `docs/DECISIONS.md` as "reuse existing … instead of port".
- **Rule 14:** this step is not a generic or standard piece (it is platform procedures), so I did no package search.

## Skipped

- None. No live check, account or key is involved.

## UI_DEFERRED lines

- TSET | TSETS05 | Module settings form: list a module's settings with each value, its source and inherited value, edit or reset the settings a tenant may change, and show invalid stored values as issues | calls `settings.module.get`, `settings.module.set`, `settings.module.reset`
