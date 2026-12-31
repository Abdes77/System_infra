STATUS: DONE

# TIMPCBS04 · Operations, grants and features, equal to the builder's

`setupOps(items, w, live, room?)` is in `packages/server/src/intake-setup/ops.ts` and exported from `index.ts`. No other file of the folder
needed a repair. New tests: `ops.test.ts` (60), `expected.test.ts` (20), and `packages/builder/test/schema-editor/intake-type-ops.test.ts` (20).

## Done when

- **The folder's tests**: `node autobuild/steps/timpcb-checks.mjs tests 135 'ops:>=20' 'roles:>=4' 'cut:>=4' 'review 1:' ... 'review 6:' 'expected:>=3'`
  -> `239 tests passed`, `timpcb-checks tests ok`. Titles: 23 `ops:`, 5 `roles:`, 6 `cut:`, 11 `problems:`, 15 `review 1:` to `review 6:`, 20 `expected:`.
  `node autobuild/steps/timpcb-checks.mjs expected` -> `ok` (17 cases, 2 several, 15 names, 5 keys). The helper `run` of `ops.test.ts` applies with
  `applyBatches`, expects `unsound` to be empty, and expects no batch from a second run (see Deviations for the cases a person changed).
- **`cut:`**: two types, two roles, 254 fields, two labels, options and a look in batches of 200 and 62, cut at 14 places: between the types, without
  and with the roles, among the fields, at the end of the first batch, at the labels, at the options, before the look, and complete. The end result is
  equal except for `rev`, `customize` is named while a role update is left, and the complete result gives nothing.
- **`ops:`**: `stale` for a changed `mapTo` and for a colleague's label, each gone after `reviseSetup`; a changed label is the plural; a reference to a type
  switched to `map`; two pipelines on a new type give one `add`; a `map` without `order` gives nothing.
- **`review 1:` to `review 6:`**: as the brief lists them. 5,000 fields give 26 batches, applied with `limits: { objects: 20000 }`; with a small `room`
  there is no batch and one `too_large` at the first field that does not fit.
- **The builder's test**: `pnpm test packages/builder/test/schema-editor/intake-type-ops.test.ts` -> `Tests 20 passed (20)`. Tried once: `order` 30 changed to
  31 in the file; this test and the server's both failed on that case. The file was put back.
- `types` and `pure` -> ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another -> `exit 0` each.
- **Full `pnpm verify`**: run twice on the same files. The first ended with 1: one test of 51,045 failed, `packages/server/test/isolation/cross-cutting.test.ts`,
  "the preview parameter in production mode does not move a request to B" (`logoUrl` of `branding.get` was null in one call and set in the next). It is
  an assertion and not a time limit. Nothing outside the tests imports `src/intake-setup`, so this step cannot reach it. The file run alone passed 4 of
  4 times. I did not find the cause; a host entry cached before the test world sets its logo would explain it, but that is a guess. The
  second full run: `verify: ok in 1614.7 s`, `exit 0`; 50,999 tests passed, none failed, 46 skipped.

Verify: exit 0

Also run, not kept (TIMPCBS05 builds the generator): 6,000 random set-ups on the CRM and the small template, with things of an earlier set-up, hidden fields and
random choices, with and without `reviseSetup`. Nothing threw; no object had two updates; no body lost a member, rule or option; every value
in `optionIds` of an applied item was in its field; the same items on the result gave nothing; a cut at a random place led to the same result.
Two results were unsound, see "Known limit".

**Known limit.** `quote.total` of the CRM is `SUM(quote_line.amount)`. It becomes `invalid_formula` when `quote_line` gets a second reference to `quote`. The
builder's functions give the same `add`, so publishing refuses it there too. `setupOps` does not judge formulas; no problem code exists for it.

## Settled details:

Each is also a line in `docs/DECISIONS.md`.

1. A reference whose item has the note `became_text` stays text, whatever its target is now. Without the note it is `target_left`.
2. `parent_left` also when the item of the type is missing or refused; `unknown_type` for the fields of a type mapped to nothing.
3. `id_taken` also for an invalid id and for one an earlier `create` item has.
4. `stale` also for a wished option without an id, an id of no wished option, two labels under one id, and one new id for two fields. With the note
   `too_many_options` on the item, a missing id gives that code.
5. An options item is `not_fitting` too when its `objectId` is not the field of its wish, or that field is gone or no choice.
6. The look updates the one published theme, whatever the item says.
7. `features` is empty without operations. With `room`, the other problems stay beside `too_large`.
8. One operation that alone is over 1,000,000 bytes: no batch, `too_large` at its item.
9. An item listed twice counts once, the first. Problems come in the order of the items.

## For TIMPC:

- Hand `setupOps` the whole published configuration, and `proposeSetup` and `reviseSetup` only what the person may see.
- **After a cut, call `setupOps` with the same stored items; do not call `reviseSetup` in between** unless the `create` items are in `chosen`. Otherwise it finds
  the published type by its name and makes the item `map`, and a mapped type gets no role update and no label field.
- Call `reviseSetup` on `stale` and `target_left`, then `setupOps` again. `too_many_options`, `not_fitting` and `id_taken` need another choice of the person.
- `grants` and `features` are empty when nothing is left to publish. Checking them against the person is TIMPC's.
- Publishing can still refuse what `setupOps` gives (see "Known limit"): show the issues, as design 5.1 step 4 says.

For TIMPCBS05: give things of an earlier set-up lower ids than new ones, as `newId()` does. Otherwise the rule "the lower id is used" for two types of one
name shows false differences on a second run. References from `quote_line` to `quote` meet the known limit; make that a stated exception.

## Rule 14:

Looked for: the operations of the builder. This repository: `addTypeOps`, `addFieldOps`, `updateFieldOps`, `themeKey` and `themeOps` are the model (browser code, so
not imported); `objectKey`, `labelText`, `wantedByRole`, `fitsRole`, `optionLabels`, `wantedOptions` and `wantedLook` of this folder are used.
Nothing generic was written, so no package was looked for on the npm registry. No package added, no file copied.

## Deviations:

- The second run of the `ops:` tests is `proposeSetup` where nobody changed an item. Where the test plays a person's choice (another label, `map`,
  no `order`), it is `reviseSetup` with those keys as `chosen`: a new proposal does not know the choice and would rightly offer the rest again.

## Skipped:

None.
