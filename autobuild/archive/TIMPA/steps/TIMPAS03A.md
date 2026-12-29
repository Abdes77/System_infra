# TIMPAS03A · The answer and the merge

## Outcome

The model's answer has a schema the provider accepts, and `mergeProposal` takes from it only what fills an open item and leaves a valid plan. It works on tables that
have a type; TIMPAS03B gives one to the others. **No text the model wrote ever reaches the plan.** (Q40.62, Q40.63). `@erp/intake` is finished and here: use it as it is.

## Read

- autobuild/SPEC.md Q40.62, Q40.63; packages/server/src/intake/ai-map-request.ts lines 53 to 107 and 164 to 295 (`MapTable`, `AskedTable`, `askableColumns`)
- packages/intake/src/types.ts; src/plan.ts lines 22 to 180 (`LIMITS`, `planSchema`); src/propose.ts lines 221 to 420 (O2 to O4 with `signsHold`), 440 to 475, 545 to 640 (O7, O8); src/apply.ts from 109
- packages/server/src/adapters/model.ts lines 510 to 600 (what `output` does); packages/server/test/intake/ai-map-request.test.ts lines 31 to 110 and 313 to 347

## Owns

- packages/server/src/intake/ai-map-answer.ts, packages/server/test/intake/ai-map-answer.test.ts (new); docs/DECISIONS.md
- packages/server/test/intake/ai-map-request.test.ts: only the repair below

## Do not change

- `packages/intake/**` (finished, track TIMPK's), `packages/server/src/adapters/model.ts`, `packages/server/src/ai/**`, `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Never open** `packages/intake/test/fixtures/held-out/` or `fixtures/fresh/`, nor print a cell, header, id or miss of them: figures only.
- packages/server/src/intake/ai-map-request.ts (a needed change there: say so under `Deviations`, keep it small).

## First: one test of TIMPAS02 that fails since the merge

"samples: none cuts the targets alike, whatever the cells would say of the types". Its claim is right, its example no longer separates two files: the kind alone fills a field only for a column **without a header** now.
In its helper `file` name the column `column_1` instead of `Q` (in the columns and in the profiles' key). Tried: with samples the two files then keep the fields of `calls` and of `plain`, with `none` the bytes are equal. Every assertion stays as it is; correct the comment above it.

## Interfaces

**`mapAnswerSchema`** (zod, a constant: never built from the file or the workspace):
`{ tables: { source, typeKey, newType, fields }[], unsure: { table, why, column }[] }`. A field item is flat: `columns: string[]`, `join`, `to: 'field' | 'newField' | 'owner'`, `fieldKey`, `newFieldType`,
`values: { value, option }[]`, `format`, `decimal`, `thousands`, `currency`, `currencyColumn`, `part`, `separator`, `reference: { object, column } | null`, `transform` (the kinds of `Transform`).
- Every member required, `null` for "none"; objects closed; no `min`, `max`, length or pattern; no record, `oneOf`, recursion or `.meta()`. At most 16 members that may be null in the whole schema (the provider's documented limit; the list has 14): a test counts them in `z.toJSONSchema(mapAnswerSchema)`.
- The last member of a list's item is short and required (`column`, `transform`). `newType` is `true` or null; there is no name in it. `why` is never returned, stored or logged.

`readMapAnswer(object: unknown): MapAnswer | null` is a `safeParse` (the stand-in checks nothing); null is an empty answer.

```ts
export function mergeProposal(
  rulesPlan: IntakePlan, open: readonly OpenItem[], answer: MapAnswer, targets: readonly TargetType[], tables: readonly MapTable[],
  options: { asked: readonly AskedTable[]; dictionary: Dictionary; hints?: ProposeHints },
): { plan: IntakePlan; open: OpenItem[]; taken: Taken[]; dropped: Dropped[] };
type Taken = { table: string; column: string | null; check?: 'signs' };   // column null: the table's type; check: see rule 9
type Dropped = { table: string | null; column: string | null; code: DropCode };   // names only when they are in the file, else null
```

**What may be taken**
1. Only for a table in `asked`, and only its asked columns. **Not settled** is what `askableColumns` gives for the plan and `open`; **all else is settled and never changed**. A rules' new field: an item `field`, `owner` or a split name takes its place; when the item is dropped, the rules' new field stands; another `newField` for it is dropped.
2. **A table without an object in the plan gets no field**: its items are `no_type`. This function never reads `typeKey` and `newType` (TIMPAS03B does, before it). No answer can set or change `match` or `sourceId`.
3. `date_order`: only the pattern of the existing field changes, to one of the profile's `dateAlternatives`; on a rules' new field an item `newField` does the same. Such a new field is asked as `field`: without a pattern in the answer its date order stays open.
   A reference passes rule O7 on the whole tables: `sourceId` when all its distinct values are in that table's `sourceId` column, else the named column when its cells are all distinct and hold all of them; else `bad_reference`.
4. `field`: a `writable` key of that table's type; a key not in `targets` is `unknown_field`, the same for nonsense and for a field the caller hid. `newField`: only with `allowNewFields`. `owner`: one column a table, of kind `email`, when nothing fills it yet.
5. **Every string in the plan comes from our side**: names from `tables`, keys from `targets`, a new field's key and label from the column's header as `keyFromLabel` and `newKey` of propose.ts make them (tables of one type share a new field only when key, type and label are equal), country and zone from `hints`, word lists from the profile.
   From the answer only: `decimal` `.` or `,`; `thousands`, `separator`, `join` out of short fixed lists; `currency` an ISO code; `format` of the letters `yMdHhmsa` and the signs space `. , : / -` that passes the plan's check (no quoted text). What is null is filled from the profile's `format`.
6. Choices: our code takes every distinct value of the whole column and maps first those equal to an option's label (trimmed, lower case; **never by `normalizeHeader`: `C#` is not `C`, `-5` not `5`**), then the model's pairs, each `value` only if this request showed it (`asked.values` holds values cut to 80 characters: compare the cut form, and use none that two cells share) and `option` only an id of that field;
   the rest is `{ newOption }` with `allowNewFields`, else `other: 'error'`. Over 2,000 values, or one over 200 characters: dropped. Values equal in lower case share one entry, `__proto__` gets none, a label two options share names neither. `onError` is `skip_value`.
7. A column used twice in an answer: the first stands, **but** `name_part` `first` and `last` on one column, to two text fields, are taken together or both dropped (`half_name`).
8. A table whose profile has filled cells and that has no rows: choices, references and numbers are not made from it (`no_rows`).
9. **Open instead of guessed.**
   - A date with a year of two digits never fills a birthday (`short_year`): the field's `concepts`, or the header by `dictionary`, say `person.birthday`; a new field too. No pattern can say which century.
   - *Signs of a number or amount*, over all distinct cells of the column that hold `.` or `,`, read by `applyPlan` with the chosen signs and with the two swapped: the swapped ones read more cells: `signs_unproven`. No cell reads as two different numbers, or the chosen ones read more: taken. Neither proves it (`1,200`, `850`): taken only when the answer itself names the signs and the request showed cells of that column, and then `taken` has
     `check: 'signs'`, so that a person looks; else `signs_unproven`. No signs in answer and profile: `signs_unproven`. (Tried with `applyPlan`: 50,000 cells in 0.1 s.) The open tables `en-08` and `mx-10` have such a column.

**How.** Fields first, then references. Each item goes onto a copy that must pass `planSchema` and bring no new error in `planIssues` (compare path and code; a new field goes to the end, a replacement into the old one's place, so paths keep their meaning); else that item alone is dropped. **Of a failed `planSchema` read only `success`: the `path` of its error holds text of a cell**, so it is never logged, returned or passed on (`planIssues` names a map's entry by its number).
Names are looked up in `Map` and `Set`. Items beyond the number of asked columns are `too_many` unread. The returned `open` is the old one without what was settled. No input is changed, and an object that changed is a new object: `applyPlan` keeps what it prepared by object. `DropCode` is a closed union (TIMPAS03B adds its own).

## Working on this machine

- **A session may be cut off about every hour.** Begin with `git status --short`: what an earlier one left under "Owns" is yours, go on from it. Write every file as soon as it is thought through, the source first, then its tests group by group; keep nothing finished only in your head.
- `pg_ctlcluster 16 main start && pnpm db:setup` before any test. Run narrow checks at the same time in one call (`a & b & wait`, each with its own log and exit code) when they share no database or port.
- This step's checks (never edit autobuild/plan.json); those that read your report come after it:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS03A').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass; it takes 17 to 25 minutes and the gate does not run it:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas03a-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas03a-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile. Not again when that log ends with `exit 0` already and no file you own is newer.
  Only then write `Verify: exit 0` on a line of its own in the report; the gate reads the log too. A failing test of this track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS03A.md`. Decisions go at the very end of docs/DECISIONS.md, under `## Final build, track TIMPA`, one line each, starting `- TIMPAS03A:`.
- Reviewer: do **not** run the full `pnpm verify`; after a change run this step's checks. The next builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `pnpm test packages/server/test/intake/` passes, with the repaired test and every other assertion of its file unchanged
- `ai-map-answer.test.ts` has at least 60 tests, titles starting `schema:` (5), `take:` (17), `drop:` (28), `text:` (4), `limits:` (6)
- `drop:` each code at least once, among them: unknown table, unknown column, not asked, settled column, a new field somebody renamed, unknown and hidden field (equal results), read-only field, a table without a type, new field when not allowed, wrong transform, bad pattern, pattern with quoted text, value never shown, unknown option,
  second owner, reference to an unknown object, a cycle, a target filled twice, a reused column, half a name, no rows, a birthday `yy-MM-dd` (field and new field), signs that the cells contradict, signs nobody named; and that a good item beside a bad one is taken
- `take:` a rules' new field replaced, and kept when the item is dropped; a full name split; 20 choice values of which 5 were shown; `C#` beside an option `C`; a plan with an old error elsewhere; a date pattern of a rules' new field; `check: 'signs'`
- `text:` an answer whose every free string is a marker (500 generated answers, seeded): no marker in `plan`, `open`, `taken` or `dropped`, and the plan always passes both checks
- `limits:` 200 fields, 50 objects, 2,000 map entries, the plan's byte limit, 10,000 items (under 2 s), an empty answer
- the report has `Codes:` (every `DropCode` with its meaning) and `For TIMPK:` (rules written again here because the package does not export them)

## Out of scope

- Settling a table's type (TIMPAS03B). Calling the model and the fall-backs (TIMPAS04).
