STATUS: DONE

TPERFS01 · A draft round trip keeps every field setting

Lost at: (1) `fieldBodySchema` of `packages/api-contract/src/schemas/config.ts` lacked `unique`, `onDelete` and `autoNumber`, so `.parse` stripped them from `builder.draftGet` (`draftViewSchema`, `configLayerSchema`) and `builder.draftApply` (`draftOpSchema`, `newObjectSchema`); repaired by adding `unique: boolean`, `onDelete: 'clear' | 'block' | 'cascade'` and `autoNumber: { prefix?: string, digits?: number }` (non-strict, no new limits: `@erp/config` still judges the content). `resolvedFieldSchema` extends it, so `config.resolve` now carries the three too, as the contract type `ResolvedField = FieldBody & { id, key, readonly }` already declared (asserted in `body-members.test.ts`). (2) `MEMBERS.field` of `packages/config/src/merge.ts` had no unit for the three: `diffBody` wrote `/unique`, `/onDelete`, `/autoNumber/...` paths that `isObjectPatch` refused, so in storage 2 an `update` of a template field made a patch entry the reader refused (`invalid_shape`); repaired with one `whole` unit each (as `orgUnitDefault`). (3) `fieldBody` of `packages/builder/src/schema-editor/model.ts` already spread the previous body (kept the three) but dropped a `required: false` that was read and wrote `targetTypeId: ''` for a reference without a target; repaired so a field opened and saved unchanged is sent back exactly as read. `packages/builder/src/source.ts` and `packages/server/src/procedures/builder.ts` pass bodies through untouched; no other writer loses a member.
Other kinds: `recordTypeBodySchema`, `navItemBodySchema`, page head (params, variables), `roleBodySchema` (type rule, action rule) and `themeBodySchema` (`colors`, `icons`) of the API name every member of the strict forms of `@erp/config`, one nested level included, and a full body of every kind comes back unchanged from `draftOpSchema` (`update`, through the first-match `objectBodySchema`), `newObjectSchema` and `configObjectSchema`; no member was missing, nothing changed there.
Test time: body-members.test.ts 0.05 s, field-settings-patch.test.ts 0.03 s, field-settings.test.ts 0.01 s, builder-field-round-trip.test.ts 8.84 s (vitest JSON reporter, per-file run time; the four together 12.9 s wall clock including startup and migration check).

## Done when

- `pnpm verify` exits 0: ran it in the background, log ends `Test Files 786 passed | 15 skipped (801)`, `Tests 30867 passed | 25 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/api-contract/test packages/config/test/field-settings-patch.test.ts packages/builder/test/schema-editor packages/server/test/procedures/builder-access-rules.test.ts`: `Test Files 12 passed (12)`, `Tests 186 passed (186)`. `git status` shows `builder-access-rules.test.ts` and `api-contract/test/access-rules.test.ts` unchanged.
- `pnpm test packages/server/test/procedures/builder-field-round-trip.test.ts`: JSON reporter gives `passed 18 failed 0 skipped 0` (17 `it.each(FIELD_TYPE_KEYS)` tests plus the CRM template patch test).
- Each new test fails before the repair: the three source files were set to their `HEAD` versions, the four files run, then the repaired files put back (`git diff --stat` identical afterwards). Result: body-members.test.ts 10 of 29 failed (field member comparison, field update/add round trip, `fieldBodySchema`, `resolvedFieldSchema`, draft view); field-settings-patch.test.ts 24 of 51 failed (unique, onDelete, autoNumber patches); field-settings.test.ts 2 of 24 failed (`required: false` kept, reference without target); builder-field-round-trip.test.ts 9 of 18 failed (every type with `unique`/`onDelete`/`autoNumber`, and the template patch test).
- Report lines `Lost at:`, `Other kinds:` and `Test time:` are above, each at the start of a line.
- `docs/DECISIONS.md` ends with three `- TPERFS01:` lines, one per place repaired (`tail` checked).

Deviations: in the builder model, besides confirming that the three settings were kept, two small losses on the editor's round trip (`required: false`, `targetTypeId: ''`) were repaired, since the brief asks that every writer send back what it read.

Skipped: none.

Use existing code (rule 14): no search, as the brief says (this platform's own configuration format); zod and the existing helpers only.

UI deferred: none new (no screen in scope; `autobuild/UI_DEFERRED.md` already lists the settings controls).
