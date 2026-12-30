# TIMPVJS05b · Fields and cells: repairs after an adversarial reading

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS05b`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS05b`
- `pnpm test packages/server/test/intake/sources`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Break the module yourself, one line at a time (a path, a type, a link, an option, `two`, the guard on an empty id): every such change must turn a test red. Look for a value that stands in a wrong column, or vanishes, without a notice.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

No value of Jobber stands in a wrong column or vanishes without a notice, as far as the module can see it, and its tests turn red when a path, a type, a link or an option is wrong.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- packages/server/src/intake/sources/jobber-fields.ts and its test, whole; autobuild/steps/TIMPVJS04.md "Interfaces" (what it was built from; this brief wins where it says otherwise); autobuild/reports/TIMPVJS04.md and TIMPVJS04.review.md
- packages/server/src/intake/sources/cells.ts (`joinFields`, `choiceCell`, `hasOption`) and the constant `SOURCE_LIMITS` in define.ts

## Owns

- packages/server/src/intake/sources/jobber-fields.ts and packages/server/test/intake/sources/jobber-fields.test.ts; `- TIMPVJS05b:` lines in docs/DECISIONS.md
- packages/server/test/intake/sources/fakes/jobber.ts: the lines of its expected `notices` that rule 2 changes, nothing else

## Do not change

Everything else: cells.ts, define.ts and run.ts, the rows of the fake, the exports of the module and their types. **No existing test is changed or loosened**: all of them pass with the rules below, which was tried.
Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

Each rule was seen broken in a run on the built module. Members that are missing (`undefined`) stay silent, as before: Jobber answers every member asked for or refuses the document.

1. **Parts of a member** (`amounts`, `discount`, `billingAddress`, `address`, `name` of a user). A parent that is there but is no object (`amounts: 1200`) fills a column of type `money` or `number` no longer: the cell is empty. Columns of text keep the parent's text, as an existing test wants.
   New notice `value_not_read`, one for each row and parent, with the column of the parent's first part (`amounts_subtotal`): when a parent that is no object has a part of type money or number, and when a parent that is an object has none of the parts asked for (`{ totalAmount: 1200 }`, `{}`). `null` is an empty value and gives none
2. **A list that is `null`**, whole or in its `nodes`, was silent; by GraphQL's own rule one hidden entry can make it so. `tags`, `jobs` of an invoice and `assignedUsers` then count one `list_cut` with the column, `customFields: null` one `custom_value_not_read`. The made-up client whose members are all `null` now adds one to each of these two notices of `clients` in the fake: `list_cut` 2, `custom_value_not_read` 3
3. **A list of another shape.** An empty array in the place of the object with `nodes` is an empty cell, not `[]`. Text that is not made from entries and holds a `|` (`jobs: { nodes: 'a|b' }`, `jobs: 'a|b'`) would read as two ids: an empty cell and `list_cut`; for `tags` the `|` is written `/`.
   `assigned_users_unseen` is said unless an entry of a real list gave an id (one left out for its `|` counts as given) or the list goes on: `{}`, `[]` or a text in its place names nobody
4. **Dropdown.** The label is looked up with the cell already made, not with the raw member: an option `1e999` and its value give `Infinity`, not an empty cell
5. **Two kinds, one key.** A NUMERIC definition whose id ends in `_length` or `_width` makes no field: with an AREA `a` beside a NUMERIC `a_length` of the name `Yard (length)` the area's length was written into both. Its own values count as `custom_value_unplaced`
6. **A list of fields cut at 500.** `joinFields` keeps the first `SOURCE_LIMITS.fields`; a definition behind the cut may have the name of one before it, and its value then stands in that one's column. Only the kind of the last saved field can be concerned: earlier kinds came whole, later ones have no field.
   So when the saved list holds that many fields and the last is a custom one, every value placed in a field of its kind (length and width are one kind) counts one `custom_value_unsure`, no column, unless `custom_value_unplaced` counts it already (an area cut between its sides, an existing test). The value stays: dropping it would lose the right ones too
7. **Two sentences are wrong.** The head says that a value which could belong to two is not guessed: say "to two of the saved fields", and that a definition renamed, added or cut after the saving cannot be seen here. The comment on a definition without an id, and the `- TIMPVJS04:` line in docs/DECISIONS.md, say that its values are counted:
   they fall to another definition of that name if there is one. TIMPVJS06 refuses such a page. Correct the comment; the decision by a line of your own

## Done when

- describe `whole rows`: for each of the ten objects one row in which every member has a value of its own that stands nowhere else in it (each part of a name, an address and of `amounts`, each link, each time; for a boolean one test with it `true` alone), and the whole table row typed by hand. Exchanged paths turn it red
- describe `types and options`: `type` and `refersTo` of every standard column of every object, and the options of each choice, whole and in order, typed by hand; a second call after a change to a returned option gives the unchanged one
- describe `two definitions`: two definitions of one name and **one** value in the row (nothing placed, one `custom_value_unplaced`); a definition without an id makes no field, alone and beside one of its name; rule 5; rule 6 with 500 saved fields, with 499, and with 500 whose last is of another kind
- describe `wrong shapes`: rules 1 to 4, each with its notice, none at `null` where rule 1 says so; `hasNextPage` as a text or a number counts as going on; `primary: 'yes'` and `primary: 1` do not mark a value as the main one; a notice names the **saved** column when that is not the key
- `noticesOf` on 1,000 rows with 470 custom values each takes under 2 s of processor time (`process.cpuUsage`), the best of five
- the report has a list `Broken on purpose:` with each line you changed in the module to try the new tests, and the test that turned red; nothing of it stays
- the type check, the tests of the folder and the phases pass

## Out of scope

The source, cursors and pages of definitions (TIMPVJS06); a better `joinFields`, which is main's.
