# TINBS02 review (independent; my own findings came before I read the builder's report)

No changes needed in the step's code or tests. My only edit is the row the brief asks for in `autobuild/FABLE_OWED.md`.

## Changed frozen contract files

- `docs/contracts/permissions.md`: §6.1 adds the path `packages/server/src/inbox/records.ts`, and §6.2's count changes from "six" to "seven" (this is recorded in DECISIONS).
- `packages/permissions/test/contract/system-importers.allow.json`: one entry added.
- `packages/permissions/test/contract/system-importers.test.ts`: the expected list only; the title's count is now seven.
- `tools/contract-frozen.json`: three hashes, written by `pnpm contract:record`.
- `docs/DECISIONS.md` ends with the three `CONTRACT 2026-12-10` record lines (clause, reason, this review).

## What I checked

- **Only one inbox file imports the system policy.** I grepped `packages/*/src`, `apps` and `tools` for `@erp/records/system`. Under `packages/server/src/inbox`, only `records.ts` imports it. `binding.ts` does not. The contract test passes (10/10).
- **The store cannot reach any other type id.** Each of the nine `RecordStore` methods checks the type id against the frozen set of the three bound ids before the inner store sees it. That covers `list`, `get`, `totals`, `labels`, `getMany`, `create`, `update`, `remove` and `history`.
  - For `list` and `totals`, the query is rebuilt with the id that was checked, so a getter that shows one id to the check and another to the store has no effect.
  - The record store does not expand references. A reference value is only an id, and reading or writing it never touches a row of another type.
  - The `clear`/`cascade` follow-ups in `links.ts` already run as the system for member stores too, so this store adds nothing there.
  - The test calls all nine methods with the deal id, the note id, a random id, `''` and the upper-cased lead id, and checks that no write happens.
- **The binding cannot point a write at a type the tenant did not bind.**
  - The bound ids come only from `tenant.inbox_settings`, written by `bindInbox` through `commitChange`. They are checked against the same published schema the store is built on.
  - `staleKeys` looks up each field id inside its bound type and checks the field type and the reference target by id.
  - A missing, malformed or stale binding means no store at all (`InboxBindingError`).
  - The bindings are deep-frozen.
- **Role rights.** I compared `roles.json` mechanically for admin, sales and viewer. On conversation and message, each role has exactly its rights on `note`. On lead, it has its `deal` actions with their `when` conditions and no `fields` map.
- **Record types.** Ids, keys, field order, types, required, indexed, options, `targetTypeId`, `onDelete` and label fields all match the brief. `...036110` is left free. There is no page, navigation item or layout.
- **Tests are honest.**
  - Each issue code is tested with its key.
  - A renamed label is published through the tenant's draft.
  - A field removed in a published version gives `inbox_binding_stale`.
  - The reference target is tested both pointing at the wrong type and with no target.
  - The upgrade plan says `added` for exactly the inbox objects, and the tenant's own field on deal is kept.
  - `field-options.test.ts` now asserts the exact delete rules of each document instead of "none", which is stronger.
  - The added optional output `onDelete` in `resolvedFieldSchema` is justified and recorded in DECISIONS.
- **Licences.** No copied files and no UI.

## Notes (no change made)

- Low: `inboxRecords` accepts a `schemaOf` option, as `usage-sweep.ts` does. A server caller could pass a schema that is not the published one. Only trusted server code calls it, and the bound ids still have to fit that schema, so I left it.

## Commands run

- `pnpm test packages/config/test/templates packages/config/test/integration/crm-roles.test.ts packages/server/test/inbox/binding.test.ts packages/server/test/inbox/records.test.ts packages/config/test/format/field-options.test.ts`: 6 files, 80 tests passed.
- `pnpm test:contract packages/permissions/test/contract/system-importers.test.ts`: 10 passed.
- `node tools/checks/frozen.mjs`: "frozen ok: 52 frozen files match the manifest", exit 0.
- `pnpm check:no-crm-code`: ok, 768 files.
- `pnpm verify`: the third run gave "verify: ok", exit 0 (25363 tests passed). Each of the first two runs had one failure, both in known load-flaky tests that do not touch this step's code (listed in archived reports T15XS02, TFX1S05 and TFX1S07):
  - `packages/server/test/connectors/call.test.ts`: a `40P01` deadlock.
  - `packages/server/test/security/F-14-logo-only.test.ts`: a 5000 ms timeout.

  Both pass when run alone.
