# TIMPCBS04 · Operations, grants and features, equal to the builder's

## Outcome

`setupOps` turns the items a person confirmed into draft operations the builder accepts, and names the grants and
features they need. The rules are those of the builder's own editor; one shared file of expected operations, read by a
test on each side, proves it and fails when one side changes. The operations change roles and whole bodies of a
customer's workspace, so an update must never drop what another one wrote.

## Read

- autobuild/SPEC.md: Q40.509, Q40.512 to Q40.515, "Corrections of the review", "Settled by the plan review"
- docs/design/part-40-settings.md: P4, P10, P24; `setupOps` in 4.2; 5.1 steps 4 and 5
- packages/server/src/intake-setup/ (all files), packages/server/test/intake-setup/support.ts
- autobuild/reports/TIMPCBS02b.review.md and TIMPCBS03.review.md: "Left as it is"; what they leave to TIMPCBS04 is part of this step,
  with a test (among it: an options item whose `mapTo` is not its `objectId` is refused as `not_fitting`)
- packages/builder/src/schema-editor/model.ts: `addTypeOps`, `addFieldOps`, `updateFieldOps`, `typesOf`;
  packages/builder/src/theme-editor/model.ts: `themeKey`, `themeOps`; packages/builder/test/schema-editor/model.test.ts
- packages/config/src/ops.ts from `applyOps` on; packages/server/src/procedures/builder.ts: `grantOfKind`, `THEME_FEATURE`
- packages/builder/test/puck/pages.ts lines 1 to 40 (how a builder test reads a file outside its package)

## Owns

- packages/server/src/intake-setup/ops.ts, exports in index.ts; repairs in the other files of the folder
- packages/server/test/intake-setup/ops.test.ts, expected.test.ts, type-ops.expected.json
- packages/builder/test/schema-editor/intake-type-ops.test.ts (this one file)
- docs/DECISIONS.md: lines `- TIMPCBS04: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.

## Interfaces

`setupOps(items, w, live, room?: number): SetupOps`. Pure; it never throws; equal input gives equal operations. `live`
is the whole published configuration, hidden fields included (review line 5).

1. **Order**: types; one update per role; fields; label fields; options; look. Batches in that order, each at most 200
   operations and at most 1,000,000 bytes of JSON in UTF-8: the API refuses a request above 2 MB
   (`MAX_BODY_BYTES`, packages/server/src/app.ts), which 200 fields with 200 options each would pass. No empty batch.
2. **One update per object over all batches** (review line 1): an update replaces the whole body.
3. **Type** (`create`): `{ name, pluralName, storage: 'json' }` with `labelText`; plural label from the wish, or
   the item's label when the person changed it (it differs from the wish's `itemLabel`). **Roles are read from the state**: for every
   type item `create`, its type live already or not, each role with `grants.customize === true` that has no rule for the type lacks
   it. A role that lacks some gets one `update`: its published body plus those allow-all rules. A rule that is there stays as it is. No
   other role and no other member changes. A mapped type changes no role.
4. **Field** (`create`): `typeId`, `type`, `name`, `order` (10 after the type's last), `options`, `targetTypeId`; never `required` or
   `unique`. The name comes from the item's `label`, cleaned again: a person may have changed it.
   A target resolves through the type items, also one switched to `map`.
5. **Label field** (review line 2): a type of the workspace's own (key starts with `x_`) without `labelFieldId` gets it from
   this call's `create` field items, their fields live already or not: the first in item order of type text, email, phone or url; one
   update, after all fields. None among them: no update, even if the type has an older text field (the builder does the same).
6. **Options**: all items of one field together (field wishes mapped to it and `options` items) give one update with the
   published body and the missing options, `first` before or `last` after the existing ones (`first` if any item says so).
   An id that is there adds nothing. No option is dropped or changed. A `mapTo` may name a field
   this call creates (stages of two pipelines, two sources): its `add` carries the merged options of all. A `map` item without `order` adds nothing.
7. **Look** (review line 4): no live theme: `add` with key `x_theme` (the builder's `themeKey` rule); else one `update` of the
   published theme with its other members kept; equal values: nothing.
8. **Keys** (review line 5): `objectKey` against the keys of all live types, or of all live fields of the type, and those chosen
   before in this call. The ending of a key appears in no problem and no note.
9. **Already published**: a `create` item whose id is live with the same kind (and type and owner) gives no `add`; what is
   still missing of 3, 5 and 6 is sent. Another kind: `id_taken`. So a call after a cut, wherever it fell, gives the rest and only that.
10. **Problems**, each leaving out only its item: `unknown_item` (no wish of that key), `unknown_type`, `parent_left` (the new type
    is `leave`), `target_left`, `not_fitting` (`mapTo` missing or `fitsField` says no), `too_many_options`, and `stale`: an id in `optionIds` that the field does not have and that cannot be
    added, because the item has no `order`, because the field has the label under another id (a colleague published it), or because the id
    belongs to another live field (the person changed `mapTo`). `reviseSetup` repairs it. A type item switched to
    `map` puts its new fields into that type. An item `leave` gives nothing.
11. **`room`** (review line 6): how many entries may be added to the workspace's own configuration, if the caller knows. Counted: every
    `add`, and every update of a live object that is not yet an entry (no `x_` key and no `base`). Too many: no batch at all and one
    problem `too_large` at the first item that does not fit. Without `room` nothing is judged; the builder does.
12. **Grants** (order of `GRANT_KEYS`; none without operations): `config.edit.data` for types, fields, options; `customize` for a new type, also
    when only a role update is left, and only then, never `config.edit.roles`; `config.edit.pages` for a look; always `config.publish`. **Features**: `builder`, with a look
    also `builder.theme`.

**type-ops.expected.json** (no comment, formatted by biome): `{ "names": [{ "label", "slug" }], "keys": [{ "base", "id", "taken", "key" }],
"cases": [{ "name", "layer", "doc", "wishes", "items", "ops" }], "several": [{ "name", "layer", "doc", "wishes", "items", "objects" }] }`.
Both tests derive `live` with `effectiveConfig` and the builder's `ownIds` from `doc.objects`; the layers are small ones, not the CRM.
- `ops` is the exact flat list. At least ten cases: a new type with no, one and two `customize` roles; a number field on a template
  type; a text field on a new type (its label update); an email field on an own type that has a label; a choice; a reference;
  options added to a published field; a label with accents, one starting with a digit; a taken key;
  a number field on an own type that has a text field and no label (no update). At most one new type, and
  at most one field on a type without label, per case (else the builder's order differs).
- `several`: two new types with two `customize` roles; three fields on a new type; `objects` is the resulting live configuration.
- The builder's test makes its calls (`slug`, `freeKey`, `addTypeOps`, `addFieldOps`, `updateFieldOps`) from the items, applies each call to the
  result of the one before with `applyOps`, and compares. The server's test compares `setupOps(...)`. Neither writes the file.

**Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. (Expected: the builder's functions are the model; nothing generic is written.)

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s). `pnpm typecheck`, `pnpm lint` and
  `pnpm check` (about 1 minute each) may run side by side. `node tools/verify.mjs --only ...`, which the gate uses, may not:
  each start empties `.tmp/verify`, and it takes one phase a call. Formatting: `pnpm exec biome check --write <paths>`.
- When all is done, one full `pnpm verify` to its end, and nothing beside it. It takes 1,000 to 1,400 s here, more than one
  call may last: start `pnpm verify > /tmp/TIMPCBS04-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS04-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS04-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS04-verify.log`.
  Which files failed: `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** the gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 135 'ops:>=20' 'roles:>=4' 'cut:>=4' 'review 1:' ... 'review 6:' 'expected:>=3'` exits 0, and
  `node autobuild/steps/timpcb-checks.mjs expected` (at least 10 cases, 2 several, 12 names); every `ops:` case is applied
  with `applyBatches`, `unsound` is empty, and a second `proposeSetup` plus `setupOps` on the result gives no batch
- `cut:` with two new types, roles, fields, a label and options in more than one batch: publish up to each boundary (types without roles;
  with roles; without the label field; without options) and call `setupOps` with the same items: the end result is equal, `customize` is named
  while a role update is left, and a complete result gives nothing
- `ops:` `stale` for a changed `mapTo` and for a colleague's option of the same label, each gone after `reviseSetup`; a changed type label gives
  its plural; a reference to a type switched to `map`; two pipelines on a new type give one `add`; a `map` without `order` gives nothing
- `review 1:` two new types and two roles, one update each with both rules; one field with options from two wishes, one
  update. `review 2:` a new type with a number and two text fields: one label update, after its fields. `review 3:` and
  `review 4:` the grants and features with and without a type and a look, `add` and `update` of the theme
- `review 5:` a hidden field holds `x_phone`: the new "Phone" gets another key and nothing says why. `review 6:` one new type with 5,000
  fields without `room` (applied with `limits: { objects: 20000 }`, as the default is 5,000) and with a small one
- `pnpm test packages/builder/test/schema-editor/intake-type-ops.test.ts` passes, and fails when one value of the file is changed
  (try it once, put it back, say so in the report)
- `... types`, `... pure` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (one after another) exit 0
- the report has `Rule 14:`, `Settled details:`, `For TIMPC:` and the `Verify:` line

## Out of scope

- The 200 generated set-ups (TIMPCBS05); reading or publishing a draft, checking the person's grants (TIMPC).
