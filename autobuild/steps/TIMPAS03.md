# TIMPAS03 · The answer and the merge

Needs from TIMPK: `proposePlan`, merged just before this step. **First command:** `grep -q proposePlan packages/intake/src/index.ts`; if it fails, report `STATUS: BLOCKED` with
"TIMPK is not merged". Tests take the rules' plan and `open` from it on the open fixture tables, and by hand only where a case cannot be made that way.

## Outcome

The model's answer has a schema the provider accepts, and `mergeProposal` takes from it only what fills an open item and
leaves a valid plan. It works on tables that have a type; TIMPAS03B gives one to the others. **No text the model wrote ever reaches the plan.** (Q40.62, Q40.63)

## Read

- autobuild/SPEC.md Q40.62, Q40.63; docs/design/part-40.md 14.3; packages/server/src/intake/ai-map-request.ts (`AskedTable`, `MapTable`)
- packages/intake/src/propose.ts (O2 to O10 as built), src/types.ts, src/plan.ts (`planSchema` and its limits, `planIssues`), src/date-format.ts (what a pattern may be), test/plan-samples.ts
- packages/server/src/adapters/model.ts: only what `output` does (`sdkTurn`, `declinedStructured`, `mockTurn`)

## Owns

- packages/server/src/intake/ai-map-answer.ts, packages/server/test/intake/ai-map-answer.test.ts (new); docs/DECISIONS.md

## Do not change

- `packages/intake/**` (track TIMPK's; never a stand-in for it either), `packages/server/src/adapters/model.ts`,
  `docs/contracts/**`, `**/test/contract/**`, `apps/**`, `templates/**`. No migration, online step, procedure or screen.
- **Do not open packages/intake/test/fixtures/held-out/** or **fixtures/fresh/**, nor print a cell, header, id or miss of them.
- `packages/server/src/ai/**`, `packages/server/src/intake/ai-map-request.ts` (a needed change there: say so under `Deviations`, keep it small).

## Interfaces

**`mapAnswerSchema`** (zod, a constant: never built from the file or the workspace, the provider keeps schemas in a cache of its own):
`{ tables: { source, typeKey, newType, fields }[], unsure: { table, why, column }[] }`. A field item is flat:
`columns: string[]`, `join`, `to: 'field' | 'newField' | 'owner'`, `fieldKey`, `newFieldType`, `values: { value, option }[]`, `format`, `decimal`, `thousands`,
`currency`, `currencyColumn`, `part`, `separator`, `reference: { object, column } | null`, `transform` (the kinds of `Transform`).

- Every member required, `null` for "none"; objects closed; no `min`, `max`, length or pattern; no record, `oneOf`, recursion or `.meta()`.
- **At most 16 members that may be null** in the whole schema, and none optional: the provider's documented limits for models up to version 5.5
  (24 optional, 16 union-typed). A test counts them in `z.toJSONSchema(mapAnswerSchema)`. The list above has 14.
- The last member of a list's item is short and required (`column` in `unsure`, `transform` in a field): the documentation for newer
  models says a list may stop early when an item ends in free text.
- `newType` is `true` or null; there is no name in it. `why` is for the model only: it is never returned, stored or logged.

`readMapAnswer(object: unknown): MapAnswer | null` is a `safeParse`: the stand-in does **not** check an object against the schema,
and a live answer may fail to match it. Null is an empty answer.

```ts
export function mergeProposal(
  rulesPlan: IntakePlan, open: readonly OpenItem[], answer: MapAnswer, targets: readonly TargetType[], tables: readonly MapTable[],
  options: { asked: readonly AskedTable[]; dictionary: Dictionary; hints?: ProposeHints },
): { plan: IntakePlan; open: OpenItem[]; taken: Taken[]; dropped: Dropped[] };
type Taken = { table: string; column: string | null };   // column null: the table's type
type Dropped = { table: string | null; column: string | null; code: DropCode };   // names only when they are in the file, else null
```

The spec's signature has five arguments and no `open` in the answer; the sixth argument and `open` are needed by the rules below. Write that as a decision.

**What may be taken**
1. Only for a table in `asked`, and only its asked columns. **Not settled** is what `askableColumns` (TIMPAS02) gives for the plan and `open`: what is open, and a column **the rules** made a new field of. **Settled, and never changed**, is all else: what fills
   a field, `ownerId` or `sourceId`, and a new field that a profile or a person made or renamed. For the rules' new fields (spec Q40.63 protects matches by key, label and concept only): an item `field`, `owner` or a split name takes the new field's place; when the item is dropped, **the rules' new field stands**. Another `newField` for it is dropped.
2. **A table without an object in the plan gets no field**: its items are `no_type`. This function never reads `typeKey` and `newType`: settling a type is a function of its own that runs before it (TIMPAS03B), so nothing here is
   provisional and nothing is left as a stub. No answer can set or change `match` or `sourceId`.
3. `date_order`: the rules ask it when a field that reads dates has two or more `dateAlternatives`, **a new field of theirs too**. Only the pattern of the existing field changes, to one of them; on a new field of the rules an item `newField` does the same, and an item `field` takes its place as in 1. A reference passes TIMPK's rule O7, on the whole tables: by `sourceId` when all its distinct values are in that table's `sourceId` column, else by the named
   column when its cells there are all distinct and hold all of them; else `bad_reference`.
4. `to: 'field'`: a key of that table's type that is `writable`. A key that is not in `targets` is `unknown_field`, the same whether it is nonsense or a real field
   the caller hid. `to: 'newField'`: only with `allowNewFields`. `to: 'owner'`: only one column a table, of kind `email`, when nothing fills it yet.
5. **Every string in the plan comes from our side**: names from `tables`, keys from `targets`, the key and label of a new field from the column's
   header (cut to 200, key by `normalizeHeader`, a letter first, at most 40, `_2` and on when taken, as `keyFromHeader` and `newKey` of propose.ts; tables of one type share a new field only when key, type and label are equal, else `planIssues` refuses it), country and
   zone from `hints`, word lists from the profile. From the answer only: `decimal` `.` or `,`; `thousands`, `separator` and `join` out of short fixed lists; `currency` an ISO code
   `planIssues` knows; `format` when it has only the letters `yMdHhmsa` and the signs space `. , : / -` and passes the plan's check (no quoted text).
   What is null is filled from the profile's `format`.
6. Choice values, as rule O4 does it: our code takes every distinct value of the whole column and maps first those equal to an option's label (trimmed, lower case); then the model's pairs, each `value` only if this request showed it (`asked.values`) and
   `option` only an option id of that field; the rest is `{ newOption }` with `allowNewFields`, else left to `other: 'error'`. Over 2,000 values, or with one over 200 characters, the item is dropped; values equal in lower case share one entry, `__proto__` gets none, a label two options share names neither. `onError` is `skip_value`.
7. There is no constant in the schema. A column used twice in an answer: the first stands, **with one exception**: two items
   `name_part` `first` and `last` on one column, to two text fields, are taken together, or both dropped (`half_name`). So a full name can be split.
8. When a table has a profile with filled cells and no rows, the caller broke the contract: choices and references are not made from it (`no_rows`), never guessed.

**How.** Fields first, then references. Each item goes onto a copy, which must pass `planSchema` and have no error in `planIssues` **that the plan did not have before** (compare path and code; an old plan may carry an error of its own); else that item
alone is dropped with its code and what stood stays. Names are looked up in `Map` and `Set`, never in plain objects (`__proto__`, `constructor`). Items beyond the number of asked columns are
`too_many` unread. The returned `open` is the old one without what was settled. No input is changed.
`DropCode` is a closed union (TIMPAS03B adds its own codes); no code or message carries text of the file or the model.

## Rule 14

`planSchema`, `planIssues`, `matchHeaders` and `normalizeHeader` are the package's. Its rules that make transforms are not exported (they come inside `proposePlan`):
write only the few lines the merge needs, and name them in the report under `For TIMPK:` in case the package should export them later.

## Working on this machine

- Run `pg_ctlcluster 16 main start` and then `pnpm db:setup` before any test or verify.
- **Speed.** Run independent narrow checks at the same time in one shell call (`a & b & wait`, each with its own log and exit
  code), as long as they do not share a database or port: typecheck, lint and one test file without a database go together.
  A new measuring script takes about a minute at most. This never means leaving out a check.
- Print this step's checks (never edit autobuild/plan.json); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPAS03').checks)console.log(c.cmd||c)"`
- **Full verify**, last and once, after your own checks pass. It takes 20 to 25 minutes and the gate does not run it for this step:
  `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpas03-verify.log 2>&1 &`, then, repeated until it ends,
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpas03-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing meanwhile.
  Keep the log: the gate reads its last line. Only when that is `exit 0`, write `Verify: exit 0` on a line of its own in the report. A failing test of this
  track: repair the code. One elsewhere: run its file alone; if it passes, run the whole again and name it under
  `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised limit, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPAS03.md`. Decisions go at the very end of docs/DECISIONS.md under
  `## Final build, track TIMPA` (add the heading if it is missing), one line each, starting `- TIMPAS03:`.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks. The next
  builder's full verify covers what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `ai-map-answer.test.ts` passes with at least 56 tests, titles starting `schema:` (5), `take:` (16), `drop:` (25), `text:` (4), `limits:` (6)
- `drop:` each code at least once, among them: unknown table, unknown column, table not asked, settled column, a new field somebody renamed, unknown and hidden field (equal results), read-only field,
  a table without a type, new field when not allowed, wrong transform for the type, bad pattern, pattern with quoted text, value never shown, unknown option,
  second owner, reference to an unknown object, a cycle, a target filled twice, a reused column, half a name, a table without rows; and that a good item beside a bad one is taken
- `take:` a rules' new field replaced, and kept when the item is dropped; a full name split; a choice with 20 values of which 5 were shown: labels equal to an option are matched; an item taken although the plan had an error elsewhere; a date pattern of a rules' new field
- `text:` an answer whose every free string is a marker (500 generated answers, seeded): no marker in `plan`, `open`, `taken` or `dropped`, and the plan always passes both checks
- `limits:` 200 fields, 50 objects, 2,000 map entries, the plan's byte limit, 10,000 items in an answer (under 2 s), an empty answer
- the report has `Codes:` (every `DropCode` with its meaning) and `For TIMPK:`

## Out of scope

- Settling a table's type (TIMPAS03B). Calling the model and the fall-backs (TIMPAS04).
