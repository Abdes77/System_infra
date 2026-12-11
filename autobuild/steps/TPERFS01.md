# TPERFS01 · A draft round trip keeps every field setting

## Outcome

A field that is read with `builder.draftGet` and written back unchanged with `builder.draftApply`
is stored exactly as it was, whatever its type and settings (QPERF.1 of `autobuild/SPEC.md`).
Today `unique`, `onDelete` and `autoNumber` are lost on that way: silent data loss in the builder,
found by the T12CS06 review. After this step no place between the stored configuration and the
builder drops, refuses or skips a member of a field body, and tests keep it so.

**What is known (read on 11 December 2026; confirm each before you change it).**

1. `fieldBodySchema` of `packages/api-contract/src/schemas/config.ts` is a plain `z.object`
   without `unique`, `onDelete` and `autoNumber`, so `.parse` drops them. It is the form of every
   answer and input that carries a field body: `draftViewSchema` and `configLayerSchema`
   (`builder.draftGet`), `draftOpSchema` (`builder.draftApply`, `add` and `update`),
   `resolvedFieldSchema`. So the three are lost when a draft is read, and cannot be set through
   the API at all, although `docs/HOWTO.md` ("Mark a field unique, numbered or with a delete
   rule") says to set them with `builder.draftApply`.
2. `MEMBERS.field` of `packages/config/src/merge.ts` has no unit for the three. Find out what a
   patch entry does with them (`diffBody`, `isObjectPatch`, `applyPatch`, `rebasePatch`): in
   storage 2 an `update` of a field that is live below writes a patch entry
   (`docs/contracts/configuration.md` §6.2).
3. The field editor's model rebuilds a body from the one it read (`fieldBody(…, previous)` in
   `packages/builder/src/schema-editor/model.ts`), so it sends back what `draftGet` gave it. Check
   it and every other writer of a field body in `packages/builder/src` the same way.

T12CS06 added `orgUnitDefault` to both places:
`git show 11feb9ca -- packages/api-contract/src/schemas/config.ts packages/config/src/merge.ts`.

**What to build.**

- The repair, at each place that loses a member. The members of a field body are those of
  configuration.md §2.3: `typeId`, `type`, `name`, `order`, `required`, `indexed`, `column`,
  `options`, `targetTypeId`, `unique`, `onDelete`, `autoNumber` (`prefix`, `digits`),
  `orgUnitDefault`. Do not change how a member the API does not know is treated, and add no new
  rule on what a setting may be: `@erp/config` judges the content, as before.
- `packages/api-contract/test/body-members.test.ts` (new): for every object kind, the API's body
  form has every member name of the strict form of `@erp/config`
  (`packages/config/src/format/schema.ts`: `recordTypeBodySchema`, `fieldBodySchema`,
  `navItemBodySchema`, `pageHeadSchema`, `roleBodySchema`, `themeBodySchema`), one level of nested
  objects included (an option, `autoNumber`, a page param and variable, the theme's `colors` and
  `icons`, a role's type rule and action rule); and `fieldBodySchema.parse(body)` equals `body`
  for a field body with every member set. For a full body of **every** kind (every member set),
  `draftOpSchema.parse({ op: 'update', id, body })` and `newObjectSchema.parse({ id, kind, key,
  body })` give the body back unchanged: `update` bodies go through `objectBodySchema`, a
  first-match union of non-strict objects, so an earlier member of the union may take a body of
  another kind and strip it. The other kinds were compared by reading and miss nothing; if the
  test shows a missing member in another kind, add it the same way and name it in the report.
- `resolvedFieldSchema` extends `fieldBodySchema`, so after the repair `config.resolve` answers
  with `unique`, `onDelete` and `autoNumber` too. That is intended: the contract type
  `ResolvedField = FieldBody & { id, key, readonly }` (`packages/config/src/contract.ts`) already
  declares them, and the schema was the part out of step. Assert it in `body-members.test.ts`
  (`resolvedFieldSchema.parse` keeps the three), and name it in the report line `Lost at:` and in
  a `- TPERFS01:` line of `docs/DECISIONS.md`.
- `packages/config/test/field-settings-patch.test.ts` (new): for each field member that may
  change, `diffBody` of a body with and without it gives a patch that `isObjectPatch` accepts,
  `applyPatch` gives the changed body back (also when the member is taken away), and
  `rebasePatch` keeps the tenant's change when the template changes another member.
- `packages/builder/test/schema-editor/field-settings.test.ts` (new): `fieldBody(typeId,
  draftOf(key, body), order, body)` equals `body` for a body of every field type with every
  setting that type accepts.
- `packages/server/test/procedures/builder-field-round-trip.test.ts` (new), through the API as
  `builder-access-rules.test.ts` calls it (the tenant needs the feature `access.rules` for the
  type `orgUnit`). One test per entry of `FIELD_TYPE_KEYS` (`it.each`, 17 today), each with every
  setting the type accepts set (`required`, `indexed`, `options`, `targetTypeId`, `unique`,
  `onDelete`, `autoNumber` with `prefix` and `digits`, `orgUnitDefault`; where two settings
  exclude each other, as `unique` and `autoNumber` on `text`, one body for each): `draftApply`
  adds the field; `draftGet` shows the body equal to what was sent; `draftApply` updates it with
  exactly the body read; `draftGet` is equal again; after `builder.publish`, `getPublished`
  (`@erp/config/server`) holds the same body and `toSchemaView` gives the settings to the record
  store. One more test does the same for a field of the CRM template (an `update` of an object
  that is live below, the patch form in storage 2), setting and then removing each setting. No
  setting may be refused as `invalid_setting` in a valid case: read the rules in
  `packages/config/src/format/stack.ts` first.
- **Time budget.** `pnpm verify` runs every test and is near its limit: each new test file adds at
  most 30 seconds to `pnpm test` (read the file's duration in the vitest output; share one tenant
  per file where the tests allow). Write the four durations into the report line `Test time:`.

Builder rule 14 of `autobuild/RULES.md` (use existing code): everything here is this platform's
own configuration format, so no search is needed; use zod and the helpers that are there.

## Read

- `autobuild/SPEC.md` (QPERF.1, QPERF.5); `docs/contracts/configuration.md` §2.3, §3.6, §6.2 (read only)
- `packages/api-contract/src/schemas/config.ts`; `packages/api-contract/test/access-rules.test.ts`
- `packages/config/src/contract.ts` (`FieldBody`), `packages/config/src/format/schema.ts`,
  `packages/config/src/merge.ts` (`MEMBERS`, `parsePath`, `diffBody`, `applyPatch`,
  `isObjectPatch`), `packages/config/src/format/stack.ts` (`fieldDef`, `invalid_setting`)
- `packages/builder/src/schema-editor/model.ts`, `packages/builder/src/source.ts`
- `packages/server/src/procedures/builder.ts` (`draftGet`, `draftApply`);
  `packages/server/test/procedures/builder-access-rules.test.ts` and `support.ts` (the test style)

## Owns

- `packages/api-contract/src/schemas/config.ts`, `packages/config/src/merge.ts`, and only the
  other source files under `packages/api-contract/src`, `packages/config/src`,
  `packages/builder/src` (no visual part) and `packages/server/src/procedures/builder.ts` that the
  loss is found in; the four new test files; `packages/api-contract/test/types.ts` if a type
  assertion must follow
- `docs/DECISIONS.md`: lines `- TPERFS01: …` at the end, one per place repaired

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: every frozen contract file
  (`packages/*/test/contract/**`, `docs/contracts/**`; configuration.md §2.3 already names the
  three members, so none has to change; if one truly must, do not change it: report
  `STATUS: BLOCKED` with the file, the clause and the change needed), the existing tests
  `packages/server/test/procedures/builder-access-rules.test.ts` and
  `packages/api-contract/test/access-rules.test.ts` (they must pass as they are), `apps/`, `e2e/`,
  `templates/`, migrations and online steps.

## Interfaces

- Consumes: `FieldBody` and `fieldBodySchema` of `@erp/config`; `FIELD_TYPE_KEYS` of `@erp/records`.
- Provides: the four test files, which TPERFS06 runs again as the track's round-trip KPI.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/api-contract/test packages/config/test/field-settings-patch.test.ts packages/builder/test/schema-editor packages/server/test/procedures/builder-access-rules.test.ts`
  passes, the two protected tests unchanged.
- `pnpm test packages/server/test/procedures/builder-field-round-trip.test.ts` passes with at
  least 17 tests, none skipped (the gate counts them).
- Each new test fails on the code as it was before your repair (try it once; say so in the report).
- The report has a line `Lost at:` naming every place that lost a member and how it was repaired
  (and that `config.resolve` now carries the three), a line `Other kinds:` with the result of the
  member comparison for the other kinds, and a line `Test time:` (each new file at most 30 s).
- `docs/DECISIONS.md` ends with your `- TPERFS01:` lines.

## Out of scope

- Any screen or control for these settings (builder rule 16; `autobuild/UI_DEFERRED.md` has them);
  no browser test.
- What `unique`, `onDelete` and `autoNumber` do in the record store (track T03); documents
  (TPERFS07).
