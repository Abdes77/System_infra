STATUS: DONE

# TS6DS09: hooks, and moves to another region

## Built
- `packages/db/src/copy/hooks.ts`: `registerMoveHook` (the answer removes the hook, a second name is a `TypeError`,
  `region` included); `moveHooks()` answers the built-in region rule first, then the registered hooks in order. The
  rule runs at `preflight` and `beforeSwitch`, asks the source only when the two regions differ, and throws
  `cross_region` when the tenant has files and no hook of the run has `crossRegion: true`.
- `packages/db/src/move-rules.ts`: `crossRegionRefusal` (pure; `{ code, message }` or null) and `tenantHasFiles`
  (one query for the transaction's tenant; it fails when no tenant is set). Both exported from `@erp/db`, listed in
  `exports.test.ts` with their reasons.
- `@erp/db/copy` exports `registerMoveHook`, `moveHooks`, `MoveHook`, `MoveHookContext`, `HookedMove`.
- `packages/db/test/copy/hooks.test.ts` (8 cases on `scratchMulti()`, `b` in region `ca`).
- `move.ts`, `window.ts` and `switch.ts` are not changed. No new job, screen, dependency or migration.

## Done when
1. `pnpm test packages/db/test/copy packages/db/test/write-path`: `Test Files 26 passed (26)`, `Tests 659 passed
   (659)`. `hooks.test.ts` covers the order, a removed hook, a second name; `cross_region` with a file object and
   with a `tenant.files` row; a file arriving after the preflight gives up the window; allowed with a `crossRegion`
   hook; a tenant without files moves and its region becomes `ca`; no hook is left (checked before each case and
   after the file). The file alone runs in about 5 s for all 8 cases, so no case is over 5 s.
2. typecheck, lint and check: inside `pnpm verify` (`Test Files 2392 passed | 34 skipped`, `Tests 97506 passed | 63
   skipped`). `ps -ef | grep -c "[v]itest"` printed 0 afterwards.

Verify: exit 0
Verify time: 2371 s

Existing code: the step is platform-specific (move engine, tenant isolation); nothing was searched for.

Deviations: none. The built-in rule needs the source's tenant database, which a hook's `ctx` does not carry:
`callHooks` hands it to the built-in hook alone (line in `docs/DECISIONS.md`). As the engine already does for any
hook, the rule applies to a run that takes its hooks from `moveHooks()` (the default); a caller that passes
`deps.hooks` of its own (tests only today) replaces the list.

Skipped: none.
