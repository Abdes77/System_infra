STATUS: DONE

Step TSCHS04a: binding by keys shared with the inbox, the schedule's system store, its frozen clause, feature keys. Attempt 2.

## What failed in attempt 1 and what I fixed

`tools/seed/platform.test.ts` expects plan `standard` to hold exactly the eight product features. Two things broke that:
- `packages/server/test/billing/support.ts` (`ensureStandardPlan`) adds every feature key to `standard` except a list of later keys. That list left out `inbox.*` but not the new `schedule.*`. It now leaves out `schedule.*` too (one filter line and its comment). This is wiring only, like the `testing.ts` filter from attempt 1.
- The local `erp_test` database still had `standard|schedule.core` and `standard|schedule.calendly` rows from attempt 1's run. I deleted those two rows. No test or seed removes extra features from a plan, so the stale rows would have made the test fail again.

## Done when

1. `pnpm verify` exits 0
   - Ran it in full, in the background: `verify: pnpm test ok in 757.0 s` / `verify: ok in 757.1 s` / exit=0 (Test Files 895 passed | 17 skipped; Tests 32536 passed | 30 skipped).
2. `pnpm test packages/server/test/schedule/binding.test.ts packages/server/test/schedule/records.test.ts packages/server/test/inbox packages/api-contract/test/contract.test.ts` passes
   - Ran it together with `tools/seed/platform.test.ts` and `packages/server/test/billing`: `Test Files 33 passed (33)`, `Tests 363 passed (363)`.
3. `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts`: `Test Files 1 passed (1)`, `Tests 10 passed (10)`. `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest` (exit 0). `docs/DECISIONS.md` ends with the three `CONTRACT 2026-12-17` record lines (clause `permissions.md §6.1, §6.2`) for `docs/contracts/permissions.md`, `system-importers.allow.json` and `system-importers.test.ts`.
4. Exactly one file names `@erp/records/system`: `grep -rl "@erp/records/system" packages/server/src/schedule packages/server/src/binding` gives `packages/server/src/schedule/records.ts` only.
5. `pnpm check:no-crm-code` gives `no-crm-code ok: 955 files`. `pnpm check:imports` gives `imports ok: 2246 files, 10877 imports`.

## What was built

- `packages/server/src/binding/by-keys.ts` (new) holds the generic part of the inbox binding: `resolveByKeys`, `readByKeys`, `bindByKeys`, `staleKeysByKeys`, `parseStored`, `publishedSchema`, `typeIdsByKeys`, the type-restricting `restrictStore` and `freezeDeep`. It is generic over the type keys and the rules, and takes the issue-code prefix as a parameter. It does not import `@erp/records/system`.
- `packages/server/src/inbox/binding.ts` and `inbox/records.ts` only delegate to it. They keep every export, name, code and order, and `packages/server/test/inbox/**` passes unchanged.
- `packages/server/src/schedule/binding.ts` provides `SCHEDULE_TYPE_KEYS`, `SCHEDULE_FIELD_KEYS`, `resolveScheduleBinding`, `readScheduleBinding`, `bindSchedule` (through `commitChange`, audit action `schedule.settings.bind`) and the four issue codes.
- `packages/server/src/schedule/records.ts` provides `scheduleRecords`, `ScheduleBindingError` and `ScheduleTypeNotBoundError`. It uses the system policy and is restricted to the bound booking type.
- Frozen clause: `docs/contracts/permissions.md` §6.1/§6.2, `system-importers.allow.json`, `system-importers.test.ts` (list and count), `tools/contract-frozen.json`.
- Feature keys `schedule.core` and `schedule.calendly` (off), with the matching update to `packages/api-contract/test/contract.test.ts`.
- Tests: `packages/server/test/schedule/{support,binding.test,records.test}.ts`.

Rule 14/15 search: not done. This step is platform-specific (tenant binding, permissions, record store), so the rules require no search. Reuse: the inbox's binding and store wrapper were moved into a shared file rather than copied (DECISIONS line "TSCHS04a: reuse existing inbox binding by keys ... instead of port").

Deviations:
- `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` are outside Owns. Each got a one-line filter so their test plans leave out `schedule.*`, as they already leave out `inbox.*`. New feature keys start off and must not enter plan `standard`; without this, `tools/seed/platform.test.ts` fails. DECISIONS line: "TSCHS04a: the test plans of ... leave out `schedule.*`".
- `scheduleRecords` takes no `requestId` option, because the brief fixes the actor's request id to `schedule`. DECISIONS line recorded.
- Removed two stale rows (`standard|schedule.*`) from the local `erp_test` database that attempt 1 left behind. This was local test data only.

Skipped: none (no live check in this step).

UI deferred: none (this step has no screen).
