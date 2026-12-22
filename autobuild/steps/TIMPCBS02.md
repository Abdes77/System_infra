# TIMPCBS02 · Names, types and matching

## Outcome

`proposeSetup` turns wishes into a list of items: this type is new, that field exists already, these choices are
missing. A field that fits is used and never doubled, and the same input gives the same list. A second run on the
result of the first maps everything. No text an old system can hold makes it throw. Stages, tags and pipelines
(`role`) follow in TIMPCBS03; until then a field with a `role` is handled as any other.

## Read

- autobuild/SPEC.md: "Requirements", "Corrections of the review"
- docs/design/part-40-settings.md: P4, P6, P7, P10; the TIMPCB block of 4.2
- packages/server/src/intake-setup/types.ts, packages/server/test/intake-setup/support.ts
- packages/builder/src/schema-editor/model.ts: `slug`, `freeKey`, `fullKey`, `textValid`, `LABEL_TYPES`
- packages/config/src/contract.ts lines 40 to 180; packages/config/src/format/schema.ts, `localizedTextSchema`
- packages/records/src/model/schema.ts lines 100 to 155 (what makes a field unsound)

## Owns

- packages/server/src/intake-setup/names.ts, fields.ts, match.ts, index.ts (names.ts and index.ts are not in the
  design's list: they avoid an import circle and give TIMPC one entry; record it)
- packages/server/test/intake-setup/{names,fields,match,hostile}.test.ts
- docs/DECISIONS.md: lines `- TIMPCBS02: ...` at the very end, under `## Final build, track TIMPCB` (add the heading if it is missing)

## Do not change

- Everything outside "Owns", above all `packages/builder/src`, `packages/config`, `templates/crm/objects`, `tools`,
  `packages/server/test/limits` and every frozen contract. The checks passed on 21 December 2026 with this folder
  added, so no shared list needs a line; if one turns out to, stop and report it.
- Do not create or import `packages/intake`, `packages/intake-files`, `packages/intake-docs` or
  `packages/server/src/intake`: other tracks build them now. `autobuild/steps/timpcb-checks.mjs`: read it, never edit it.

## Interfaces

**names.ts**
- `slug(label, max = 30)` and `freeKey(base, id, taken)`: the same results as the builder's, for every input.
- `cleanLabel(raw, max = 200)`: control characters, lone surrogates, bidirectional controls and U+FEFF become
  spaces (joiners U+200C and U+200D stay: names and emoji need them), runs of white space one space, trimmed, NFC,
  cut so that neither `length` nor the number of code points is above `max` and no pair is split. A formula stays text.
- `itemLabel(label, key, n)`: the first that is not empty of the cleaned label, the cleaned key, `#<n>`.
- `labelText(label, language)`: `{ en }` and the language too, when it matches `LANGUAGE_PATTERN`.
- `nameKey(text)`: `slug` of the clean text without a length limit; when that is empty (a label without a Latin letter
  or digit), `=` plus the lower-cased clean text. So "Телефон" and "Адрес" are not the same name.
- `labelKey(text)`: the lower-cased clean text, for options ("C" and "C++" stay two).
- `objectKey(label, id, taken, fallback: 'type' | 'field')`: `x_` plus `slug(label)`, or plus `fallback` when the slug is
  empty, through `freeKey`; if that is taken too (5,000 equal labels: five digits collide), the last 12 digits of the
  id, then a counter; always a `KEY_PATTERN` match that is not in `taken`. Only `setupOps` calls it (review line 5).
- `wishKeys(w)`: `{ types, fields, options }`, the item keys by position: `type:<key>`, `field:<typeId>:<key>`,
  `field:new:<type key>:<key>`, `options:<key>`; a repeated one gets `~2`, `~3`. The look is `look`.

**fields.ts**
- `wantedField(wish, ownerId, target)`: `{ type: FieldTypeKey, targetTypeId?, options, notes }`. `other`, `orgUnit`, a
  reference (single or multi) without a known target, and a choice without an option become `text` with
  `became_text`; more than 200 different options `text` with `too_many_options` and `became_text`. `options`: sorted by
  `order`, then position; labels cleaned, equal `labelKey`s merged, a repeated option key ignored.
- `fitsField(wanted, field)`: the same type (for a reference also the same target), or a wider one a value may go
  into (design 14.3): `text` into `longText`; `email`, `phone` and `url` into `text`. Never a field with `computed` or
  `autoNumber`. A choice fits only if existing and missing options together are at most 200.
- `planOptions(wished, existing, newId, pick?)`: `{ optionIds, added: { id, label }[], shared }`. An existing option is
  found by `labelKey` in any language; then `pick(option)` may name one (TIMPCBS03 uses it); the rest get a new id,
  equal labels one id. `shared`: two wished keys met in one option by label. `optionIds` must survive a key such as
  `__proto__` (`Object.fromEntries`).

**match.ts**
- `proposeSetup(w, live, hints, newId)` as the design. One item per wish, in the order types, fields, options, look.
  It gets only what the person may see. It writes no key and says nothing about a hidden object.
- Matching is one to one: an existing type or field is used by one wish at most. Rounds: (1) the label equals a label,
  the type is the same; (2) the label, a wider type; (3) the label equals the object's key without `x_`, same type;
  (4) the key, wider type. Each round takes all wishes in order before the next starts; candidates by `order`, then id.
  Names are compared with `nameKey` in every language; for a type also `pluralName`. The wish's own `key` is not
  compared: two equal wishes would then not be exchangeable and a second run could add a field. Record this reading of P6.
- Every type, field and look item gets an id from `newId`, mapped ones too (P4: the person may switch it to `create`).
- Type: `create` with note `needs_roles_grant`, or `map`. `detail`: the plural label.
- Field: owner and target resolve through the type items (mapped: the existing id; new: `objectId`; a repeated type
  key: the first). `parent`: the type item's key for `newType`. An owner that is not in the wishes or in `live`:
  `leave`. `detail`: the type of the field, a key and no sentence. Note `other_type_exists` when a visible field of
  the same name exists and is not used because its type does not fit. A choice has `optionIds`; a mapped field whose
  field lacks some options stays `map`, with `order: 'last'` when there are any to add.
- Options (`w.options`): `objectId` is the field's id; `create` when an option is missing, else `map` with `mapTo`;
  `order: 'last'`; `detail`: the labels to add, at most 200 characters. An unknown field, or one without options:
  `leave`; more than 200 together: `leave` and `too_many_options`. Two wishes for one field (a field wish that maps to
  it, too) share one plan, so an equal new label has one id.
- Look: `appName` cleaned to 60 code points, `logoFileId` only if it matches `ID_PATTERN`; nothing left: no item.
  `create` when no theme is live; else `map` with `mapTo` the theme. `label`: the name.
- `index.ts` exports by name what TIMPC needs: `proposeSetup`, `wishKeys`, `fitsField`, `wantedField`, `planOptions` and the types.

Linear work: 5,000 fields in one type under 2 s (use maps, no search per wish). **Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. Candidates: `string-width`-like
helpers are not needed; the standard library's Unicode classes (`\p{Cc}`) do the cleaning.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s), `node tools/verify.mjs --only
  typecheck`, `--only lint`, `--only check` (about 1 minute each; formatting: `pnpm exec biome check --write <paths>`).
- When all is done, one full `pnpm verify` to its end. It takes 1,000 to 1,400 s here, more than one call may
  last: start `pnpm verify > /tmp/TIMPCBS02-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS02-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS02-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS02-verify.log`.
  Run nothing else meanwhile: `--only` empties `.tmp/verify`. Which files failed:
  `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** if you change a file outside `autobuild/`, run the full verify again the same way and put the
  line in your review too.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 45 'names:' 'matching:' 'fields:' 'options:' 'hostile:' 'review 5:'` exits 0
  (all tests of the folder; each text is the start of a `describe` or test title)
- `names:` pins `slug` and `freeKey` on at least 12 labels (Å and é, a digit first, 60 letters, a taken key, Cyrillic)
- `matching:` covers each round, two wishes of one name (one mapped, one new), a second run on the result (built with
  `applyBatches` from hand-written operations) that only maps, and `toEqual` for two calls with equal input
- `hostile:` covers control characters, 10,000 characters, `=1+1`, no letter at all, an empty label and key, two labels
  with one slug, keys such as `__proto__` and `constructor`, unknown owners and targets, 5,000 fields in under 2 s
- `review 5:` a field the person cannot see (absent from `live`) is not named in any item: the item reads `create` without a note
- `... types`, `... pure`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the report has `Rule 14:`, `Settled details:` (each also a line in docs/DECISIONS.md) and the `Verify:` line

## Out of scope

- `role` of a field and `setup.json` (TIMPCBS03); operations and keys of objects in them (TIMPCBS04).
