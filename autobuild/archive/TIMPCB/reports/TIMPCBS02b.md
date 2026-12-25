STATUS: DONE

# TIMPCBS02b · Matching: proposing and revising

Added `packages/server/src/intake-setup/match.ts` (`proposeSetup`, `reviseSetup`, exported in `index.ts`; `wantedLook` for
TIMPCBS04), `packages/server/test/intake-setup/{match,revise}.test.ts`, three cases in `hostile.test.ts` and eleven lines
in `docs/DECISIONS.md`. Repairs in `names.ts` (`keyIsName`, `keyName`, `keyKeeps`) and `fields.ts` (`optionLabels`, `hasRoom`,
`widerType`; `planOptions` tells `newId` for which option it asks).

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 70 'matching:>=15' 'revise:>=9' 'hostile:>=10' 'review 5:'`
  -> `103 tests passed`, `timpcb-checks tests ok` (matching 27, revise 17, hostile 14, review 5 1)
- `matching:` rounds 1 to 5 (`matching: fields`); the four non-Latin pairs (`puts no address into the field of a phone number, in
  any script`); two wishes of one name and source, one mapped, one new; two types of one name with a live type and without, one
  field for both "Name"; a second run on hand-written operations, applied with `applyBatches`, only maps; `toEqual` for equal calls,
  also with `live` in reverse order
- `matching: options and look a map item without order has no unmatched option in optionIds`
- `revise:` every case of the brief. The helper of the file revises twice each time; the second must be equal and ask for no new id.
- `hostile:` unknown owners and targets; hostile labels and keys; 5,000 fields in one type, proposed, matched with a live type of 5,000
  fields, and revised with all of them chosen. Measured for one `proposeSetup` of 5,000 text fields without live ones: 131 ms with different
  labels, 72 ms with equal ones; revising 117 and 65 ms. As choices with 20 options each: 1.1 and 0.9 s. 20,000 text fields: 0.23 s.
- `review 5:` hidden fields and a hidden type: the items read `create`, no field note, no hidden id
- `... types` -> `timpcb-checks types ok`; `... pure` -> `timpcb-checks pure ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another -> exit 0 each
- `pnpm verify`, one full run on the final code -> `verify: ok in 1514.9 s`, `exit 0`; 50,843 tests passed, none failed, 46 skipped,
  none of them in this step's folder

Verify: exit 0

Also run, not kept (TIMPCBS05 builds the generator): about 6,000 generated set-ups, published with the real `applyOps`, then proposed again
(only `map` without `order`), and up to four random choices on each, every revision made twice. It found the case of the third settled detail.

## Settled details:

Each is also a line in `docs/DECISIONS.md`.

- "The wish's own `key` is not compared": P6's "label or key" means the wished label against the existing object's key. A wish without a
  label is called by its key, and that text is compared as a label.
- A match by key also looks at the existing labels (open point of the TIMPCBS02 review): an `x_` key counts only when no label of the
  object has a letter `slug` drops. A template's key always counts.
- When the label and the plural name of a wished type are names of two types, the lower id is used, so that a type the set-up creates does not win
  over it in the next run.
- Round 5 uses only a field that an earlier wish creates. New types and fields are found by the wish's label and by the label the person gave.
- A chosen field `map` is also void when its field is gone, its owner is left out, or the item that was to create the field no longer does. A
  chosen type `map` is never void; if it names nothing, the fields below are `leave`.
- A field below a type that is `leave` is proposed as `leave`; one set to `create` stays. An item with `leave` has no `optionIds`.
- `order` is judged by the published field (or the creating item's own options), the limit of 200 by what all items add together. An option takes the
  id it had in that field, then one it had elsewhere, then a new one.
- A new choice field beside one of its name and type without room has the note `too_many_options`, not `other_type_exists`.
- `fitsField` accepts a field with more than 200 options when it has every wished one.
- `detail` of a mapped field is the type of the field that is used; of a look, the names of its parts. A look without a name has the label `look`;
  an options item of an unknown field the key of its wish.
- A wish added on a revision stands after the last item of its kind; an item listed twice counts once.

## For TIMPC:

- Call `reviseSetup` after every saved choice, with the saved items, the wishes and what the person may see now; store what it returns.
- `chosen` (the keys the person has set) must be stored with the set-up: an item does not show whether its `create` was proposed or chosen.
- When a returned item of `chosen` has another `choice` or `mapTo` than was saved, that choice was void: take its key out of `chosen`. Else the
  replacement counts as the person's choice from then on (a field that became `leave` because its type was left out would stay so).
- `map` without `order` means "use the field as it is": nothing is added, and unmatched options are absent from `optionIds`. `map` with `order` adds what
  is missing. Without the builder, save `map` without `order` (P11). An options item with `create` adds as well.
- A person may map two wishes of one source to one field; the functions here do not refuse it, and one column would overwrite the other.

## Rule 14:

Looked for: matching of field names. This repository: `nameKey`, `keyMatches`, `labelKey`, `wantedField`, `fitsField` and `planOptions` of
TIMPCBS02, all used. Installed packages: a search of the names for fuzzy, string similarity and assignment libraries found none. npm registry, one
search ("schema matching fields"): only JSON Schema tools. Used: nothing new; no package added, no file copied.

## Deviations:

- The rounds by key look names up in a map (`keyName`, `keyKeeps`), which is `keyMatches` split in two, instead of calling it for every pair.
- `match.ts` exports `wantedLook` besides the two functions (not in `index.ts`), so TIMPCBS04 stores the same look the item shows.

## Skipped:

None.
