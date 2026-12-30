# TIMPSCS07 · Match: how values are read, the AI, what is open and missing

## Outcome

A person sees for each column what its first values become, answers what the rules could not know, lets the AI help when they want it, and sees at a glance what is still open and what the workspace lacks.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.728, Q40.731, Q40.732, section 2 point 5, section 6 (chunks); reports of S02, S06a, S06b
- packages/api-contract/src/contract/intake/plan.ts (`propose` with `goOn`, `suggest`), codes.ts; packages/server/src/procedures/intake/plan.ts (`turnOf`: what it refuses, when it answers nothing)
- packages/intake/src/{index.ts (`applyPlan`),apply.ts,types.ts (`Transform`)}; packages/i18n/locales/en.json `intake.ai`
- apps/client/src/views/settings/data-imports/{Match.tsx,match/**}, views/settings/parts/FormDrawer.tsx

## Owns

- apps/client/src/views/settings/data-imports/ReadDrawer.tsx (new, a chunk of its own), Match.tsx, match/**, refusals.ts, packages/i18n/locales/**
- apps/client/test/data-imports-read.test.tsx, data-imports-ai.test.tsx (new), data-imports-fakes.ts; e2e/pictures/timpsc.shots.ts

## Do not change

- The server, the contract, `packages/intake`; `changes.ts` and `sureness.ts` keep their behaviour, their tests stay.

## Interfaces

- **Drawer** (Q40.728): per kind of transform only what applies: order of day and month (each choice shown with a value of the column), decimal and group sign, currency (one, or from a column), country, words for yes and no, each choice of the file against an option or "a new option", for a reference the table and how it is found; the words of `_common.md`. The map of choices is shown as the answer has it, with the person's `choices` laid over it.
- **The drawer is the one exception to saving at once.** Each answer goes as `answers` to `plan.suggest`; only the newest call counts, older answers are dropped; the examples are of the suggested field, and nothing is saved yet. "Save" puts one change into S06b's queue; "Cancel" leaves the plan as it was, and asks first when something was answered (`FormDrawer`).
  **The change is `{ table, column, to, answers, choices }`.** For a column that keeps its field, `answers` starts from the transform in the plan and `choices` from its map, so that one new answer resets nothing else. Left out at the start is what is still a question: `dateFormat` when `open` has the column's `date_order` and it is not settled, the signs when `checks` has `signs`; else the guess would pass for an answer and the question would never come.
  `choices` are by the text of the cell. They are laid over the map of **every** new answer, in the drawer and again at the change's turn in the queue (`withChoices` of S06b): a fresh map must not undo them. One whose text the new map does not have (another separator) is not written, but comes back when the text does. With another field or type both start empty.
  An open question (`ask`) keeps "Save" off and says why. Afterwards the focus is on the column's button again.
  An `ask` opens the drawer at that question. `isWhole: false` says that only the first rows were read and that other choices become new options.
- **Examples**: the first 5 values beside what they become, by `applyPlan` with the options of the project (Q40.742; a test each: a phone field without a country and an empty cell of a currency column change with new options, a field with its own does not); it caches by the identity of the object, so give it a fresh one for each change. A value it cannot read is said in words. All cells are drawn as text.
- **The AI** (Q40.731), only with `intake.ai`: a tick, off at first, "Let the AI help with what is open", and the sentence that an administrator sets what may be sent (the value itself is not told to a member). No call without the press. Then `plan.propose` with `goOn: true, useAi: true`, one after the other, each with the `planVersion` of the last answer, until `stillToAsk` is empty; "Stop" ends after the call that runs and keeps what is there. Without the tick no such call is made.
  What it settled (`taken`) is marked with `Badge` `signal` and the word until the page is left; `check` in it is *please check*. `dropped` is said once, grouped, in words; `not_finished` offers "Try again": first one save that changes nothing and names in `open` the table's open items and, as `column_unmatched`, the columns whose only field is a new one (S01, S02: the table comes back into the list to ask), then `goOn` at once.
  **Known limit** (SPEC section 9; S02's `List kept:`): a person's save that answers the last open question empties the list. When that happens between two turns, the tables that were still on it and have new fields nobody settled are named as not asked, with the same "Try again"; never "done".
  **Never a part that stands in `settled`**, `withType` or not: `open` of `plan.get` still lists those, and naming one hands back to the model what the person decided. Where nothing is left to name there is no "Try again"; the page says that the table stays as it is.
  **When the tick cannot be used**: the page knows it from `runs` of `projects.get`, without a call, by the server's rule (`isProposed` in `store.ts`): of the runs that are a `collect` in any state or a `propose` that is `done`, the newest must be the `propose`. So a collect that failed or was cancelled switches it off too. Then it says why and offers "Propose everything anew".
  **The person's own changes** made while it runs are saved between two turns, never only after the last one: the turn that runs ends, the queue empties, the next turn takes the `planVersion` the save answered. Until then the change says "Saving…" at its place, and leaving asks (S06b).
- **At the top** (Q40.732): tables without a type, columns without a field, values to check, three numbers, each a button that opens the next such place: its table (`&table=`), its block of 50, the focus on it; never a list of links, for there may be thousands.
  Tables without a type are counted from `tables` (`target === null`, no settled `(table, null)`), not from `open`: a file read later adds nothing there. Below: the types, fields and options the plan names that the workspace lacks, **by name**, read from the plan's `newType`, `newField`, `newOption` (`needs` has numbers only; the two must agree), with the sentence that they are left out unless someone sets them up. One slot, `match/SetUpSlot.tsx`, empty now, is the place for TIMPC's screen; no button.

- **From the review of S02** (`autobuild/reports/TIMPSCS02.review.md`, notes 1 and 2), a test each: (a) opening a column that is in the plan can be answered with `cannot: not_readable`; the drawer says that its values cannot be read this way, and the field stays until the person changes it. (b) `date_order`, `signs` or `currency` can be asked again after every answer, when the cells hold two ways of writing; after an answer that brings the same question back the drawer says that the cells rule it out and offers to take the column as text or to leave it out.

## Done when

- `pnpm test apps/client/test/data-imports-read.test.tsx apps/client/test/data-imports-ai.test.tsx apps/client/test/data-imports-match.test.tsx apps/client/test/data-imports-words.test.ts` passes: each kind of transform with its answers; each `ask` opens its question and keeps "Save" off; two answers whose calls come back in the wrong order; cancel saves nothing; **a choice, then another separator, and the choice stands; a choice saved behind a waiting change is in the saved plan; a reopened column with one new answer keeps its others**; an open order of day and month still asks when the column is opened; one save for several answers; examples follow a change; no call without the press; stop; `version` in the middle; `not_finished` tried again, for a table with an open item, for one with only new fields, and never with a settled part; the last open question answered between two turns; a change made during a turn saved before the next; a cancelled collect switches the tick off without a call; the counts with a plan and a second collect; the button to column 180 of a late table; a workspace without `intake.ai`; names of what is missing equal `needs` in number
- `pnpm test:pictures timpsc` passes with the drawer (a question, examples), the AI at work and what is open, looked at
- A test holds that text with markup in a cell, a header and an option is drawn as text in drawer and lists
- `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page files match read` passes; the shell at most 0.3 kB over S03's row
- typecheck, lint, check pass; the gate's `owns TIMPSCS07`, `untouched` pass
- The report has `NOT FROM BLOCKS:`, `First load:`, `Pictures:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS07 --detach`, and end
- Reviewer's faults, each red: `useAi: true` without the tick; a call after "Stop"; an example from the cache after a change; `applyPlan` imported by `Match.tsx`; a dropped item said twice; an older `suggest` that wins; a person's change that waits for the last turn; a choice lost in the queue; "Try again" that names a column the person left out

## Out of scope

- The link "What the AI may see" (S08); setting up what is missing (TIMPC); learned profiles (TIMPL).
