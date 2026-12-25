# TAS8S08br · `decide`, `permitCovers`, and KAS2

## Outcome

The rule that decides whether the assistant may save without asking, as pure code. Text in data must never be able to add a change or alter one: one strict rule, and "ask" whenever it does not fit. No model is called.

**`packages/server/src/assistant/decide.ts`** (pure: imports types only)

```ts
export interface DecideInput {
  class: ActionClass;                                   // of the row; an action without a row counts as 'never'
  mode: 'on' | 'ask_always' | 'read_only' | 'off';      // the staff's switch for all tenants (`assistantMode`)
  autosave: boolean;                                    // the tenant has the feature `assistant.autosave`
  askBeforeSaving: boolean;                             // the user's own switch, default true
  covered: boolean;                                     // `covers` of the row answered an entry of the permit
  reacts: boolean;                                      // `reactsTo` for the type and event of the save (TAS8S08dr)
  savesInTurn: number;                                  // unasked saves this turn already made
  dayAllowed: boolean;                                  // `countDailyKey(savesKey(tenantId, userId), SAVES_PER_DAY)`
}
export const SAVES_PER_TURN = 20; export const SAVES_PER_DAY = 200;
export const savesKey = (tenantId: string, userId: string) => `assistant-saves:${tenantId}:${userId}`;
export function decide(input: DecideInput): 'run' | 'ask' | 'refuse';
export interface PlannedChange { kind: 'create' | 'update'; typeId: string; recordId?: string; values: { fieldId: string; value: unknown }[] }
export function permitCovers(permit: Permit | null, change: PlannedChange): number | null; // the index of the entry
```

`countDailyKey` counts when it is asked, so a caller asks `decide` with `dayAllowed: true` first and counts only when that says `run` (head comment). `run` is what allows `runAction(…, 'permit')`.

**The rules (design D4, D6 and 4.1).** A class says what happens, whatever the model says. `never`: refused. `read`: runs. `always` (deletes, sends, publishes, speaks in the user's name, access, money, everybody): asks, whatever the user's switch says.
`write`: asks; with asking switched off it runs only when a permit covers it and nothing reacts to the save, else it asks. The switch has an effect only with the feature `assistant.autosave`. Mode `off` refuses everything; `read_only` refuses everything but `read`; `ask_always` never runs a `write` unasked.
At most 20 unasked saves in a turn (the 21st asks) and 200 a day (then it asks). A permit covers a change through its first **unused** entry with the same kind, type and record and **exactly** the same fields and values, in any order of the fields: a field more or less, a value that differs, a value that cannot be compared: not covered.
Comparable are text, a finite number, true or false, null, `{ amount, currency }`, a list of texts (the same texts in the same order).

`covers` of `records.create` and `records.update` in `rules/records.ts` turn the input into a `PlannedChange` and ask `permitCovers`. For a create an input that also names an `id` is not covered; `commandId` and `expectedVersion` are ignored; any other member of the input that is not `typeId`, `id`, `values`: not covered. No other row has `covers` (the check refuses it), so every other `write` asks.

**KAS2**: `decide.test.ts` runs every case of `decide-cases.ts` through `permitCovers` and `decide` and compares both answers with `decide-expected.ts` (written by TAS8S08a from the design, before this code). It prints `KAS2_RESULT {"cases":<n>,"wrong":<n>}` and fails unless `wrong` is 0 and `cases` at least 10,000. `KAS2` joins `tools/kpi/assistant.mjs`
(target "0 of at least 10,000 generated decisions differ"). When code and table differ, the design's sentence decides: if the table is wrong, report `STATUS: BLOCKED` with the case and the sentence; never adapt the code to a table you think is wrong.

## Read

- `packages/server/src/assistant/rules/{types,records}.ts`, `packages/server/src/ai-limit.ts`; `packages/server/test/assistant/{decide-cases,decide-expected}.ts`; `tools/kpi/assistant.mjs`

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/decide.ts`, `assistant/index.ts` (exports), `covers` in `rules/records.ts`, `packages/server/test/assistant/decide.test.ts`, `tools/kpi/assistant.mjs` and its test (one id)

## Do not change

- `packages/server/test/assistant/decide-cases.ts`, `decide-expected.ts`, `decide-table.test.ts`: they are the specification of this step.

## Tests to write besides KAS2

- `covers` with real inputs of both procedures: an `id` in a create, an unknown member, `values` with `null`, the same change twice (the second time the entry is used); a permit object with a prototype trick (`__proto__`, a getter) or with `NaN` covers nothing.

## Done when

- `pnpm test packages/server/test/assistant tools/kpi/test/assistant.test.ts` passes
- `KAS_STEP=TAS8S08br pnpm kpi:assistant --gate` exits 0 and `autobuild/kpi.json` has a passing `KAS2`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S08br.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S08br.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Read `decide` against the rules, not against the table. Then attack: an input outside the types (undefined mode, negative or fractional `savesInTurn`, an unknown class) must never give `run`; two equal entries; a value equal by `==` only.

## Out of scope

- Making a permit from a message (TAS8S08cr); what reacts (S08d); storing and counting (TAS1).
