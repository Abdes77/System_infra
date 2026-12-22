# TIMPCBS02 · Names, field types and options

## Outcome

The rules every later step stands on: which text two objects share a name by, which type a wished field gets, which existing
field can take its values, and which options are missing. An address never counts as the same name as a phone number, in any
script, and no text an old system can hold makes a function throw. The matching itself follows in TIMPCBS02b.

## Read

- autobuild/SPEC.md: "Requirements", "Corrections of the review", "Settled by the plan review"
- docs/design/part-40-settings.md: P6, P7; the TIMPCB block of 4.2
- packages/server/src/intake-setup/types.ts, packages/server/test/intake-setup/support.ts
- packages/builder/src/schema-editor/model.ts: `slug`, `freeKey`, `fullKey`, `textValid`, `LABEL_TYPES`
- packages/config/src/contract.ts lines 40 to 180; packages/config/src/format/schema.ts, `localizedTextSchema`
- packages/records/src/model/values.ts, `normalizeString` (lengths a value may have)

## Owns

- packages/server/src/intake-setup/names.ts, fields.ts, index.ts (names.ts and index.ts are not in the design's list: they
  avoid an import circle and give TIMPC one entry; record it)
- packages/server/test/intake-setup/{names,fields,hostile}.test.ts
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
- `nameKey(text)`: how names are compared; not built on `slug`, which drops every letter that is not Latin. Of the clean text:
  accents of Latin letters folded (NFKD, `(?<=\p{Script=Latin})\p{M}+` removed, NFC), lower case, every run of characters outside
  `\p{L}`, `\p{N}` and `\p{M}` one `_`, none at the ends; no length limit. Marks of other scripts stay: "ハス" and "バス" are two
  words. When nothing is left (only signs), `=` plus the clean text.
- `keyMatches(label, key)`: `nameKey(label)` has only `a-z0-9_` and equals `nameKey` of the key without `x_`. So a label from
  which `slug` would drop a letter or cut the end never matches by key.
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
  `order`, then position; each label through `itemLabel(label, key, n)` before it is compared; equal `labelKey`s merged, a
  repeated option key ignored.
- `fitsField(wanted, field)`: the same type (for a reference also the same target), or one of exactly four wider pairs, which hold every
  value by the limits of values.ts: email→text (254 in 500), phone→text, text→longText and url→longText. `url` never into `text`: 2,000
  characters against 500, although design 14.3 allows the pair; record it. Never a field with `computed` or `autoNumber`. A choice fits only
  if existing and missing options together are at most 200.
- `planOptions(wished, existing, newId, pick?)`: `{ optionIds, added: { id, label }[], shared }`. An existing option is
  found by `labelKey` in any language; then `pick(option)` may name one (TIMPCBS03 uses it); the rest get a new id,
  equal labels one id. `shared`: two wished keys met in one option by label. `optionIds` must survive a key such as
  `__proto__` (`Object.fromEntries`).

`index.ts` exports by name what TIMPC needs: `wishKeys`, `fitsField`, `wantedField` and the types; later steps add theirs.

**Existing code first** (builder rule 14): before writing a piece that is not specific to this product, look at
this repository, then at the installed packages, then once at the npm registry; the report's `Rule 14:` line
says what was looked for and used. Candidates: `string-width`-like
helpers are not needed; the standard library's Unicode classes do the cleaning.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat; the test run needs the database although this code does not).
- While you work: `pnpm test packages/server/test/intake-setup` (about 20 s). `pnpm typecheck`, `pnpm lint` and
  `pnpm check` (about 1 minute each) may run side by side. `node tools/verify.mjs --only ...`, which the gate uses, may not:
  each start empties `.tmp/verify`, and it takes one phase a call. Formatting: `pnpm exec biome check --write <paths>`.
- When all is done, one full `pnpm verify` to its end, and nothing beside it. It takes 1,000 to 1,400 s here, more than one
  call may last: start `pnpm verify > /tmp/TIMPCBS02-verify.log 2>&1; echo "exit $?" >> /tmp/TIMPCBS02-verify.log` in the
  background (limit at least 1,800,000 ms) and wait with repeated calls of
  `timeout 580 sh -c 'until grep -q "^exit " /tmp/TIMPCBS02-verify.log; do sleep 10; done'; tail -3 /tmp/TIMPCBS02-verify.log`.
  Which files failed: `node -e "const j=require('./.tmp/verify/vitest.json');console.log(j.testResults.filter(f=>f.status!=='passed').map(f=>f.name))"`.
- **The `Verify:` line.** The gate wants this in your report, alone on its line, exactly: `Verify: exit 0`. Only a run
  that ended with 0 gives it. A failure is yours to look at: repair it if this step caused it; if it is a time
  limit outside the step, run that file alone, run the full verify again, and say so.
- **Reviewer:** the gate looks at what you changed in the working tree. A file outside `autobuild/` and `docs/`: run the full
  verify again the same way and put `Verify: exit 0` in your review. Only files under `docs/`: run
  `node tools/verify.mjs --only check` and put `Verify: documents only, check exit 0`. Nothing: no such line. Never write a
  line for a run you did not make.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 45 'support:>=7' 'names:>=14' 'fields:>=8' 'options:>=6' 'hostile:>=8'` exits 0
  (all tests of the folder; each text is the start of a `describe` or test title)
- `names:` pins `slug` and `freeKey` on at least 12 labels (Å and é, a digit first, 60 letters, a taken key, Cyrillic)
- `names:` `nameKey` differs for "Телефон 2"/"Адрес 2", "Телефон (SMS)"/"Адрес (SMS)", "電話1"/"住所1", "ハス"/"バス" and
  "$"/"%", and is equal for "Företag"/"foretag", "E-mail"/"E mail" and "Телефон"/"телефон"; `keyMatches` is false for "Телефон (SMS)" and `x_sms`
- `fields:` every allowed pair and at least eight refused ones, `url` into `text` among them; one test puts the longest value of
  each allowed pair through `normalizeValue` (or the function values.ts exports for it) of the wider type
- `hostile:` control characters, 10,000 characters, `=1+1`, no letter at all, an empty label and key, two options with an empty
  label (two options, not one), keys such as `__proto__` and `constructor`, 5,000 equal labels giving 5,000 keys
- `... types`, `... pure` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (one after another) exit 0
- the report has `Rule 14:`, `Settled details:` (each also a line in docs/DECISIONS.md) and the `Verify:` line

## Out of scope

- `proposeSetup` and `reviseSetup` (TIMPCBS02b); `role` and `setup.json` (TIMPCBS03); operations (TIMPCBS04).
