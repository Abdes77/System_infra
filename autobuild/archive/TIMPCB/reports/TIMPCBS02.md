STATUS: DONE

# TIMPCBS02 · Names, field types and options

Added `packages/server/src/intake-setup/{names,fields,index}.ts`,
`packages/server/test/intake-setup/{names,fields,hostile}.test.ts` and seven lines in `docs/DECISIONS.md`.

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 45 'support:>=7' 'names:>=14' 'fields:>=8' 'options:>=6' 'hostile:>=8'`
  -> `55 tests passed`, `timpcb-checks tests ok` (support 9, names 17, fields 11, options 7, hostile 11)
- `names:` pins `slug` on 16 labels and `freeKey` on 5 cases, each also compared with the builder's own function,
  which the test imports: `names: slug and freeKey` (3 tests)
- `names:` the pairs of the brief that differ and that are equal, and `keyMatches('Телефон (SMS)', 'x_sms')` false:
  `names: comparing` (5 tests)
- `fields:` every pair of types is tried, and exactly the four wider ones fit; eleven refused pairs are named, `url` into
  `text` among them; the longest value of each allowed pair goes through `normalizeValue` of both types, and one
  character more is refused by the narrower one: `fields: fitting` (7 tests)
- `hostile:` every case the brief lists. Labels and keys made from 25 hostile texts are accepted by `parseConfigDoc`. 5,000
  equal labels give 5,000 valid keys, also with ids that share their last five or twelve digits.
- `node autobuild/steps/timpcb-checks.mjs types` -> `timpcb-checks types ok`; `... pure` -> `timpcb-checks pure ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another -> exit 0 each
- `pnpm verify`, the full run on the final code -> `verify: ok in 1037.0 s`, `exit 0`; 50,795 tests passed, none failed,
  46 skipped, none of them in this step's folder

Verify: exit 0

## Settled details:

- **From the review of this step (added by the orchestrator), open for TIMPCBS02b**: `keyMatches('SMS', 'x_sms')` is true even when that field is called "Телефон (SMS)". `match.ts` must also check the existing labels, with a test; details in autobuild/reports/TIMPCBS02.review.md.

Each is also a line in `docs/DECISIONS.md`.

- `names.ts` and `index.ts` are added to the design's list of files.
- `url` never fits `text` (2,000 characters against 500), although design 14.3 allows the pair.
- `wantedField(wish, ownerId, target)`: `ownerId` and `target` are record type ids found by the caller (`target` is
  `undefined` when there is none). The result also has `typeId` (the owner), and `fitsField` refuses a field of another type.
- `wantedField(...).options` has one entry per label with `keys`, all wished keys of that label (`WantedOption`).
  `planOptions` takes these entries or the plain options of a wish and gives every key its id. A merged option takes the
  first outcome that is set.
- `shared` is also true for two wished options of one new label; an option met through `pick` does not count. An id from
  `pick` that the field does not have counts as none.
- Compare names after `itemLabel`: `nameKey` has no length limit, but the stored label is cut to 200. A raw longer label would not
  find its field on a second run. `nameKey` and `labelKey` normalize to NFC after the lower case.
- The last counter of `objectKey` starts at the number of taken keys. Counting from 2 took over 5 s for the 5,000-label test when
  all ids ended alike. A repeated item key of `wishKeys` skips an ending another wish already has.

For TIMPCBS02b and TIMPCBS03: `planOptions` ignores a repeated option key, so options of several wishes must not be put into one call:
two pipelines may both have a key `1`. Call it once per wish, with what the calls before added counted as existing.

## Rule 14:

Looked for: a slug, a label cleaner and a name comparison. This repository: `slug` and `freeKey` of the builder are browser
code the server may not import, so they are written again and tested against the originals; `cleanText` of
`packages/knowledge` may not be imported under the `pure` check. Installed packages: a search of the package names for slug, sanitize,
transliterate, diacritic and confusable found none. npm registry, one search: `slug` 12.0.1 came up; not used, because
keys must equal the builder's and names need the letters of every script. Used: the standard library's Unicode classes and
`normalize`. No package added, no file copied.

## Deviations:

- `typeId` in the result of `wantedField` and `keys` in its options are more than the brief names (see above): without `keys` a merged
  option would lose the key that rows hold.
- NFC is applied after the lower case in `nameKey`, not before; the results the brief lists are the same.

## Skipped:

None.
