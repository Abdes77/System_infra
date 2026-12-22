STATUS: DONE

# TSETS04 · Store, per-request resolver and the server's module registry

## Done when

- `pnpm verify` exits 0: ran in full (in the background), `verify: pnpm test ok in 772.2 s`, `verify: ok in 772.4 s`, `exit 0`.
  (The first run failed only on `check:env-example`: the KT1 variable the test reads was not in
  `.env.example`. It is now documented there, and the second full run passed.)
- `pnpm test packages/server/test/settings-module`: `Test Files 3 passed (3)`, `Tests 26 passed (26)`.
  - store.test.ts (ported cases): versions, actor, audit (`settings.module.set`, object `<module>.<key>`) and an event without the value; every kind of JSON value stored and read unchanged (explicit null too); text that looks like JSON stays text; no write when the value is in force; stale `expectedVersion` conflicts (also non-integers and 0); **five sets with one `expectedVersion`: exactly one succeeds, four `SettingConflictError`**; **five racing first sets with null: same**; refusals (unknown module or key, `__proto__`, not `tenantEditable`, `ValidationError` with `value.<path>` issues, nothing written); a sensitive setting's audit says `changed: true` only, events never carry a value; reset keeps a tombstone (value null, `cleared_at`, version+1), versions keep counting, an old `expectedVersion` (and null) conflicts after it, the tombstone's version writes; reset of an absent value writes nothing; an invalid raw row can be reset; concurrent resets: one removes, the others conflict.
  - resolver.test.ts: defaults without rows; precedence default → plan preset (`plan:<planKey>`) → tenant, and an assigned preset (`tenant_overrides.setting_preset`) replaces the plan's; the job path through `platformApi().tenant_runtime(...).planKey`; rows written behind the store's back are skipped (invalid value, wrong type, preset-only scope, unknown key, extra property) and each issue is warned once per reader, never with the value; tenants A and B with the same module and key never see each other's values; each source is read once per reader (counting platform wrapper and counting `TenantDb.read`: `{ name: 1, presets: 1, reads: 1 }`, then `reads: 2` with a second module, concurrent calls included); unknown module or key refused before any read; `moduleSettingsFor` gives one reader per context; KT1 with the loose bound.
  - registry.test.ts: MODULE_SETTINGS registered on load, twice refused, the testing.ts seam removes, server entry exports the names (not the seam), registry.ts and modules.ts import only `@erp/settings-registry` and `./modules.ts`.
- `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts`: `Tests 8 passed (8)`, printed `KT1 median 0.535 ms` (bound 5 ms; the output shows with `--reporter=verbose`).
- `pnpm check:db-access`: `db-access ok: 2050 files outside packages/db`; `pnpm check:imports`: `imports ok: 2253 files, 10887 imports`.

## What was built

`packages/server/src/settings-module/`: `errors.ts`, `modules.ts` (empty `MODULE_SETTINGS`), `registry.ts`
(`registerModuleSettings`, `moduleSettingsRegistry`, test seam `unregisterModuleSettings` re-exported only from
`src/testing.ts`), `store.ts` (`readTenantValues`, `setTenantValue`, `resetTenantValue`), `resolver.ts`
(`presetNameOf`, `createModuleSettingsReader`, `moduleSettingsFor`), `index.ts`. `src/index.ts` re-exports the names
the brief lists. `packages/server/package.json` depends on `@erp/settings-registry` (lockfile updated).

Ported, not rewritten (rule 15): the source's `store.ts` (`write`, `applySettingChanges`), `resolver.ts`, `rows.ts`
and the applying cases of `settings.db.test.ts` (commit 5e75fe36…, cloned into the scratchpad), adapted as the
brief says. Three `THIRD_PARTY.md` rows; the replaced concurrency case is noted in the change cell. Reuse
before port: nothing on main already stored or resolved module settings (the package of TSETS01/02 and the tables
of TSETS03 were used as they are). Rule 14: no generic search needed (platform-specific code).

## Deviations

- The first insert is `insert ... on conflict do nothing` (no row → `SettingConflictError`) rather than catching
  the primary-key violation; the outcome is the same, with no failed statement in the transaction (DECISIONS).
- Inside the change, the row is locked with `select ... for update` before the versioned update. This lets the
  "unchanged" check and the audit's `before` see the current row. The row count of
  `update ... where version = <expected>` still decides the conflict (DECISIONS).
- `createModuleSettingsReader` and `presetNameOf` take an optional `platform` (the two `platform_api` functions),
  so the test counts reads without mocking modules (DECISIONS).
- `.env.example` gained `KT1=` with a comment, outside "Owns": `check:env-example` requires every variable a
  file reads, and the brief's KT1 switch is read in resolver.test.ts.

## Skipped

None. No live check; no account needed.

## UI deferred

None: this step has no screen.
