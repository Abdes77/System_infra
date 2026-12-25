# TAS8S08a · KAS2: the table of expected answers, before the code

## Outcome

KAS2 measures 10,000 generated decisions against a table that was written from the design and not from the code. So this step writes the cases and the table **before `decide.ts` exists**; TAS8S08br then writes `decide` and `permitCovers` and may not touch these files. Two files in `packages/server/test/assistant/`, both importing **nothing** from `src`:

**1. `decide-cases.ts`**

```ts
export type Variant = 'same' | 'same_second_entry' | 'first_used_second_same' | 'other_order' | 'no_permit' | 'empty_permit' | 'used' | 'other_kind' | 'other_type'
  | 'other_record' | 'no_record' | 'field_more' | 'field_less' | 'value_differs' | 'value_type_differs' | 'currency_differs' | 'list_order_differs' | 'value_uncomparable';
export interface PermitEntry { kind: 'create' | 'update'; typeId: string; recordId?: string; values: { fieldId: string; value: unknown }[]; used: boolean }
export interface KasCase {
  n: number;
  class: 'read' | 'write' | 'always' | 'never';
  mode: 'on' | 'ask_always' | 'read_only' | 'off';
  autosave: boolean; askBeforeSaving: boolean; reacts: boolean; dayAllowed: boolean;
  savesInTurn: number;                                  // unasked saves the turn already made: 0, 1, 19, 20, 21, 50
  variant: Variant;                                     // how permit and change were built
  permit: { source: 'words' | 'file'; changes: PermitEntry[] } | null;
  change: { kind: 'create' | 'update'; typeId: string; recordId?: string; values: { fieldId: string; value: unknown }[] };
}
export function kasCases(): KasCase[];                  // fixed seed; at least 10,000; the same list each time
```

What each variant builds (the change is what the assistant wants to save, the permit what the user's words gave):
- `same`: the only entry equals the change. `same_second_entry`: another entry stands before it. `first_used_second_same`: two equal entries, the first is used. `other_order`: the same fields and values, in another order.
- `no_permit`: null. `empty_permit`: no entries. `used`: the only equal entry is used. `other_kind`: the entry is a create, the change an update, or the reverse, the rest equal. `other_type`, `other_record`: one id differs. `no_record`: an update whose change names no record.
- `field_more`: the change has a field the entry lacks. `field_less`: it lacks one the entry has. `value_differs`: one value differs. `value_type_differs`: `5` and `"5"`, or `null` and `""`. `currency_differs`: the same amount in another currency. `list_order_differs`: a list of texts in another order.
- `value_uncomparable`: both sides hold the same nested object, `NaN` or a function-like value, so equal to look at and still not comparable.
Every combination of class, mode, the four booleans and `savesInTurn` 0, 19, 20, 21 appears at least once, every variant with every class at least 50 times; the rest is drawn at random. Creates and updates, 1 to 6 fields, values of every comparable kind.

**2. `decide-expected.ts`**: `coveredBy: Record<Variant, number | null>` (the index of the entry that covers, or null) and `rows`: a readable table, first match wins, of conditions over the members of `KasCase` to `'run' | 'ask' | 'refuse'`, each row with the sentence of the design it stands for; `expectedOf(c: KasCase): { covered: number | null; decision: 'run' | 'ask' | 'refuse' }`.

**The rules (design D4, D6 and 4.1).** A class says what happens, whatever the model says. `never`: refused. `read`: runs. `always` (deletes, sends, publishes, speaks in the user's name, access, money, everybody): asks, whatever the user's switch says.
`write`: asks; with asking switched off it runs only when a permit covers it and nothing reacts to the save, else it asks. The switch has an effect only with the feature `assistant.autosave`. Mode `off` refuses everything; `read_only` refuses everything but `read`; `ask_always` never runs a `write` unasked.
At most 20 unasked saves in a turn (the 21st asks) and 200 a day (then it asks). A permit covers a change through its first **unused** entry with the same kind, type and record and **exactly** the same fields and values, in any order of the fields: a field more or less, a value that differs, a value that cannot be compared: not covered.
Comparable are text, a finite number, true or false, null, `{ amount, currency }`, a list of texts (the same texts in the same order).

`decide-table.test.ts` proves the files alone: at least 10,000 cases, the coverage promised above, the same list twice, every row of the table used by at least one case, `always` and `never` never `run`, `never` always `refuse`, and the built permits really are what their variant says (checked by reading, not by a second `permitCovers`).

## Read

- `docs/design/part-46.md`, only D4, D6 and the paragraph on `decide` in 4.1; `packages/ads-signals/test/random.ts` (a seeded generator to copy the form of)

## Rules

- Do not look for `decide.ts`, `permit.ts` or `runAction`: the table comes from the design alone. A doubt between two readings goes the stricter way (`ask`) and into the report.
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/test/assistant/{decide-cases,decide-expected}.ts`, `packages/server/test/assistant/decide-table.test.ts`

## Do not change

- Anything under `src`.

## Done when

- `pnpm test packages/server/test/assistant/decide-table.test.ts` passes in under 5 s
- `grep -nE "from '" packages/server/test/assistant/decide-cases.ts packages/server/test/assistant/decide-expected.ts` shows no path to `src` or `@erp/server`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S08a.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S08a.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Read the table against the design sentence by sentence, before anything else; `decide.ts` does not exist yet and must not. A wrong row here makes a wrong decision look right in every later step.

## Out of scope

- `decide`, `permitCovers`, the KAS2 test itself (TAS8S08br).
