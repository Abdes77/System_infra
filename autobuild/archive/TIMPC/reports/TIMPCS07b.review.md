# Review of TIMPCS07b · A name that is only an id is no name, and no name twice

Three problems found and repaired, each with a test that failed before the repair. No frozen contract file and no path under "protect" was changed.

Verify: tests of the changed parts, typecheck, lint, check exit 0

## Found and repaired

1. **Medium: options were left out without a word** (`takenSince`, `usingTheirs` in `intake/setup.ts`). A person chose to have the field "Colour" made with Red and Blue; a colleague then published a field "Colour" with Red only. The next `propose` used the colleague's field, but as a `map` without `order`, which adds nothing: Blue was missing, and no note or problem said so. An item nobody chose did add it. The item now takes the `order` the matching gives.
   Test: `same name: a field the person chose to have made leaves none of its options out when theirs is used`.
2. **Medium: an id could still pass as a name** (`wantedOptions` in `intake-setup/fields.ts`, `namesIn` in `match.ts`). Options with equal text are one option, and one real name among them ended "open". So when the platform calls a stage "9" and a deleted stage has the id 9, the rows of the deleted one went to the stage "9" unasked. The same happened when a person called pipeline 1 "2" while pipeline 2 was open. The id now stays open until it is named.
   Test: `ids: an id that is also what another option is called stays open`.
3. **Low: `stale` where nothing was made twice** (`takenSince`). A person who was shown a record type "Product" and still had their own made, with a field "Name", got `stale` when somebody added "Name" to the other "Product". A field of a record type that is still to be made is no longer compared with those of another one.
   Test: `same name: a field of a record type of their own is not compared with those of another one of that name`.

`docs/ARCHITECTURE.md` (the paragraph of `intake.setup`) and `docs/DECISIONS.md` (two lines, track TIMPC) say so.

## Checked

- **Can a real name be held back?** Not in an uploaded file: it has no source info, and digits are never looked at. Every source that gives the type `reference` was read (Pipedrive, Airtable, Monday, Notion, Jobber): each writes ids into such a cell. Airtable has a fallback for a value that is no text and has no `id`; it writes the value as it is.
- **Would the tests notice?** `names_open` taken out of `setupOps`: 5 `ids:` tests failed. The search for a twin taken out of `opsOf`: 4 `same name:` tests failed. Both files were put back and compared by checksum. The other rows of the builder's table were not tried again.
- **Hidden things:** the twin is looked for in what the person may import into and write, and only after `not_allowed`. Nothing hidden is named.
- **`Done when`:** `setup-ids.test.ts` `15 tests passed`; `setup.test.ts` `28 tests passed`; `cases 53 54 55 56 57 58` ok; `static` ok (typecheck 92 s, lint 85 s, check 208 s); each exit 0.
- `pnpm test packages/server/test/intake packages/server/test/intake-setup`: `135 passed (135)` files, `7553 passed (7553)` tests, exit 0, in 797 s. A first run was cut off by my own limit of 580 s and showed nothing.
- GitHub's run on the build's commit `b0fb9394fd` was not looked at. Its result is not known to me.

## Left as it is

- **For the chain session: the gate gives `pnpm test packages/server/test/intake ...` 900 s** (`timeout_s`), and it took 797 s here. A slower machine can go over it.
- **Columns of persons** (`user` in the source info) hold ids too, and are not covered: such an id is still offered as a name if a plan makes a choice of the column. The brief speaks of stages and pipelines, and no list of names for persons reaches the set-up, so each would have to be named by hand. A decision for a later step.
- **A small gap in time:** what a person "knew of" is told by the moment the set-up was written, as `settle` already does. Something published between the reading and the writing of one call counts as known, so a chosen `create` can still make a second one. Items nobody chose are not affected.
- **An id that equals an option the field already has** uses that option, as the builder decided and wrote down.

Changed after the whole run:
- packages/server/src/intake/setup.ts
- packages/server/src/intake-setup/fields.ts
- packages/server/src/intake-setup/match.ts
- packages/server/test/intake/setup-ids.test.ts
- docs/ARCHITECTURE.md
- docs/DECISIONS.md
