# Review of TSCHS04a (independent; written before reading the builder's report)

No changes needed.

## Changed frozen contract files

- `/home/user/System_infra/docs/contracts/permissions.md` (§6.1 adds `packages/server/src/schedule/records.ts`; §6.2 "seven" becomes "eight")
- `/home/user/System_infra/packages/permissions/test/contract/system-importers.allow.json` (one entry added, in sorted position)
- `/home/user/System_infra/packages/permissions/test/contract/system-importers.test.ts` (the exact list and the count in the title only)
- `tools/contract-frozen.json` was re-recorded for these three. `docs/DECISIONS.md` ends with their three `CONTRACT 2026-12-17` record lines, clause `permissions.md §6.1, §6.2`.

## What I checked

- **The only schedule importer of the system policy.** `grep -rl "@erp/records/system" packages/server/src/schedule packages/server/src/binding` gives only `packages/server/src/schedule/records.ts`. `by-keys.ts` names `systemPolicy` only in a comment. The contract test passes (10/10).
- **The store cannot reach another type id.** `restrictStore` checks the type id before the inner store is called, in every one of the nine `RecordStore` methods (`list`, `get`, `totals`, `labels`, `getMany`, `create`, `update`, `remove`, `history`). A type id that is not a string is refused too. For a query object, the spread is evaluated first and `typeId` is then replaced by the checked value, so a getter cannot show one id to the check and another to the store. The record store itself scopes `get`, `getMany`, `labels` and `history` by `r.type_id = $1`, so an id of another type under the bound type id finds nothing. The store and the bindings are deep-frozen. `records.test.ts` covers each method with other type ids (the inbox's lead included), with values that are not strings, and with a query object whose getter changes its answer.
- **The binding cannot point a write at a type the tenant did not bind.** The bound set comes only from `spec.typeKeys` of the stored binding. Extra keys in the stored JSON are ignored. Each stored id is checked against the published schema by id (`staleKeysByKeys`), and a stale or missing binding gives no store. The stored binding is written only by `bindByKeys` through `commitChange`, and the table name is a constant checked against a strict pattern before it goes into the SQL text.
- **The inbox is unchanged.** Exports, names and order in `inbox/binding.ts` and `inbox/records.ts` are the same as before. The only difference is that `publishedSchema` is now a re-export with the same signature. Line by line, the delegated logic (resolve, fits, parseStored, staleKeys, readBinding, the bind upsert, the audit and outbox, the restricted store, freezeDeep) matches the removed code. `packages/server/test/inbox/**` is unchanged and passes.
- **No duplicate.** The generic code was moved, not copied, and no other binding-by-keys or type-restricted store exists in `packages/*/src`. The DECISIONS line "reuse existing … instead of port" is present.
- **Schedule binding.** It has the eleven fields with the TSCHS02 types and the four issue codes. `bindSchedule` upserts with `version + 1` and keeps `rules`, with audit and outbox `schedule.settings.bind`. Tests cover each issue code with its key, a renamed label, a removed field, a stored key that is missing, and a type id that is gone.
- **Feature keys.** `schedule.core` and `schedule.calendly` were added at the end of the list with descriptions, and they start off. The api-contract list and title were updated. Two files outside Owns (`packages/server/src/testing.ts` and `packages/server/test/billing/support.ts`) changed by one filter line each, so test plans leave out `schedule.*` as they leave out `inbox.*`. This is wiring that `tools/seed/platform.test.ts` needs, and it is recorded in DECISIONS.
- **Tests are honest.** Nothing was skipped or loosened. The test support reuses `grantFeatures`, `inChange` and `unique` from the inbox support rather than copying them. Nothing was copied from outside the repository, so `THIRD_PARTY.md` needs no row.
- **Owed review row.** I appended the requested row to `autobuild/FABLE_OWED.md`.

## Notes for later steps (not defects of this step)

- TSCHS04b (`schedule.settings.set`) must never write `bindings`. Only `bindSchedule` may write them, otherwise the type the store serves could be set from outside the bind.
- With the system policy, a booking's reference fields, if the template adds any, would show the labels of their target records. The inbox store behaves the same way, and the booking type of TSCHS02 has none today.

## Commands run

- `pnpm test packages/server/test/schedule/binding.test.ts packages/server/test/schedule/records.test.ts packages/server/test/inbox packages/api-contract/test/contract.test.ts`: 23 files, 270 tests passed.
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts`: 10 passed.
- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `pnpm check:no-crm-code` and `pnpm check:imports`: ok.
- `pnpm verify` (full run, in the background): `verify: ok in 793.1 s`, exit 0.
