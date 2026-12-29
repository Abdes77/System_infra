# Review of TAS8S08cr

Problems found and repaired: 5, all in `packages/server/src/assistant/permit.ts` or its word list. In each
a permit held more than the message. Every repair has a test in `permit.test.ts` that fails on the
builder's code (6 tests, run against it) and passes now.

Verify: exit 0 in 1767.6 s

## Found and changed

1. **Serious. One word served two changes.** Within one change a word was good for one piece, but not across
   changes: "set Acme's status to Lost" also gave Acme the note "Lost" when the model listed it as a second
   change; "create deal Attic, set Roof name to Nord" also renamed Roof to "Attic"; "set Acme and Bosch to
   Lost" also renamed Acme to "Bosch". Now all pieces of an answer are placed together (`wordsSuffice`).
   Shared are only the name of a type or record, and the value of one field over several records. When the
   words do not suffice there is no permit at all.
2. **Serious. The wrong record through a filler word.** "mark" was a filler, so "set status for Mark to
   Lost" with another record open, answered as `this`, changed the open record; the same for "Can's". "mark"
   is out of the list (both catalogs, test language), and a filler counts only in small letters or at the
   start of a sentence, never with the s of possession.
3. **Medium. An empty change explained away the name of a type.** In "set deal Acme's company to Bosch" a
   change on the company Acme is dropped, because "deal" is left out. A second change `{ type: 'deal',
   values: [] }` made it pass and renamed the company. Now only a change whose own pieces stand in the
   message counts as giving a type, and it takes its words even when it is dropped.
4. **Minor. A slice of a longer telephone number.** "70) 1234567" was taken from "+46 (70) 1234567", and
   "070 123" from "070 123. 45 67". The check for neighbouring digits now looks past brackets and points.
5. **Minor. Two fields of one name.** The same value could go to both through two changes. Covered by 1.

Two lines were added at the end of `docs/DECISIONS.md`. The cost is more asking: "mark as Lost" without
"this", "Set Status To Lost" in capitals, and any answer whose changes compete for a word.

## Checked without a finding

- `resolve.ts`: the caller's own store and policy, 50 and 51 rows, next page, hidden label, errors, the
  person list limit; the store's `contains` and the equality in code.
- Look-alike letters, combining marks, zero-width characters, digits of other scripts, groups over a
  no-break space, a value that is a name of a type, a record named like a field, 10 changes with one piece.
- No frozen contract file changed, nothing copied, no dependency added, no screen built.

## Left as the brief has it, for TAS1

- `kind` is the model's word alone: "set company Acme to Lost" answered as a create gives a permit for a new
  company "Acme" with status Lost. The brief has no rule for it.
- The field is also the model's word: a single change that puts "Lost" in the note instead of the status
  passes, because the brief does not ask that the message names the field.
- "Acme" is found in "Acme Nordic" when the model points at it and such a record exists (also in the
  builder's report). So are values with words around them, as in "increase the budget by 5 SEK".
- A person called "can" or "an", written small, or "Can" as the first word, still reads as a filler.

## Commands

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 14 files, 473 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify`, once, after the last change to code and tests: exit 0, log `.tmp/verify-TAS8S08cr-review.log`.

Note on independence: the builder's report was printed together with the brief, before the brief's request
to leave it closed was read. The findings above come from the code and from trials; none is in that report
except the "Acme Nordic" limit, which is marked.
