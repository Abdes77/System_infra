No changes needed.

What was checked (diff a652ec70..740605a9):

- `packages/api-contract/src/schemas/config.ts`: `fieldBodySchema` now has `unique`, `onDelete` and `autoNumber`, with the same value forms as the strict `fieldBodySchema` of `packages/config/src/format/schema.ts` (an enum and a literal, as `type` and `orgUnitDefault` already are). It adds no new limit: the `max(20)`, `int`, `min(1)` and `max(12)` limits stay in `@erp/config`. `autoNumber` is non-strict like every other API form, so members the API does not know are treated as before. `resolvedFieldSchema` extends it, so `config.resolve` now carries the three, as `ResolvedField` declares. There is no type assertion in `packages/api-contract/test/types.ts` that would have to follow.
- `packages/config/src/merge.ts`: one `whole` unit for each of the three. I checked `parsePath`: before the repair, a strict path `/unique` and the others were refused because `memberOf` gave undefined. A `whole` member replaces `autoNumber` as one value, which `applyPatch` and `rebasePatch` handle like `orgUnitDefault`.
- `packages/builder/src/schema-editor/model.ts`: `fieldBody` keeps a `required: false` that was read. It also no longer writes `targetTypeId: ''`. I checked this against `packages/records/src/model/schema.ts`: a `reference` without a target is valid, so the old `''` turned a valid field into `invalid_target` when it was edited. A `multiReference` without a target is still reported (`invalid_target`). For a new `reference`, the editor's own check (`'target'`) still blocks an empty target, and `FieldForm.tsx` reads only the draft, not the body. So the change is correct and stays inside the step.
- Tests:
  - `body-members.test.ts`: I confirmed that every strict schema it compares exposes an object shape (all seven do), so the "sets every member" assertion is not skipped silently for any kind. It covers `update` through the first-match `objectBodySchema`, `add`, `configObjectSchema`, `draftViewSchema`, `configLayerSchema` and `resolvedFieldSchema`.
  - `field-settings-patch.test.ts`: covers `diffBody`, `isObjectPatch` (after a JSON round trip), `applyPatch` both ways and `rebasePatch` for every member that may change.
  - `field-settings.test.ts`: covers every field type, and `updateFieldOps` too.
  - `builder-field-round-trip.test.ts`: has 17 `it.each(FIELD_TYPE_KEYS)` tests plus the CRM template patch test in storage 2. It checks `draftGet`, `draftApply`, `publish`, `getPublished` and `toSchemaView`, and asserts `issues` is empty, so no setting is refused as `invalid_setting`.
  - None of them mock the thing they prove.
- Protected tests: `builder-access-rules.test.ts` and `api-contract/test/access-rules.test.ts` are unchanged. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed, and nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- `docs/DECISIONS.md` ends with the three `- TPERFS01:` lines.
- Commands run:
  - `pnpm test` on the Done-when paths plus `builder-field-round-trip.test.ts`: 13 files, 204 tests, all passed.
  - `pnpm verify`: `Test Files 786 passed | 15 skipped`, `Tests 30867 passed | 25 skipped`, `verify: ok`, exit 0.
