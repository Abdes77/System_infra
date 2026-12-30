# TIMPSCS06b · Match, the screen: tables, columns, saving

## Outcome

A person sees what each table becomes and what each column fills, how sure that is, and changes any of it; each change is saved at once, keeps everything else valid and is never written over another's, nor over their own.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.726, Q40.727, Q40.730, Q40.740, Q40.741, section 3 (address, hand-over), section 6 (chunks); reports of S02, S04, S05, S06a
- packages/api-contract/src/contract/intake/plan.ts whole, tables.ts; packages/server/src/procedures/intake/plan.ts, intake/plan.ts (`checkPlan`)
- apps/client/src/views/settings/data-imports/**, own-api.ts, views/settings/parts/{LeaveGuard.tsx,controls.ts (`usePhone`),return-focus.ts}; packages/ui/src/components/ui/{popover,command}.tsx

## Owns

- apps/client/src/views/settings/data-imports/Match.tsx, match/** (new); steps.ts (the entry `match`), refusals.ts, packages/i18n/locales/**
- apps/client/test/data-imports-match.test.tsx (new), data-imports-fakes.ts; e2e/pictures/timpsc.shots.ts

## Do not change

- The server, the contract, `packages/intake`; the tests of S06a. `match/changes.ts` and `match/sureness.ts` only for a real fault, with a new case.

## Interfaces

- **First plan** (Q40.726): tables ready, `plan` null, and **no propose run since the newest collect**: the step starts `plan.propose` by itself. Else, after a cancelled, failed or `too_wide` one, it says why there is no plan and has the button "Try again" (`too_wide`: split the files). So a reload never starts it anew. The run is that of `useActiveRun`.
- **Tables, a list first**: name, rows, what it becomes, how many places are open. Opening one shows its columns and "Back to the tables"; the address has `&table=<n>`, its place from 1 among `objects` of `projects.get`, so reload and Back work. A number that is not there, or whose table is not `ready`, opens the list. The table's name never goes into the address.
- **What a table becomes** comes from `targets`, or "Do not import" (S06a sends `checked` with `column: null`). Another type goes through `plan.suggest` with `typeKey`, after a question when a column of the table is settled without `withType`; it is one save of its own, never together with a column that was looked at.
  A type that is new to the workspace is shown as "new: <label>", with the sentence that it is left out unless someone sets it up; it is no choice in the list of others.
- **Columns**, 50 at a time: name, up to 5 examples (`tables.get`), filled cells, **every field that reads it**, "together with <column>" where several are joined, how sure (S06a). Another field goes through `plan.suggest` with `column` and `to`; an `ask` or a `cannot` is shown in words at the column (S07 opens the drawer for an `ask`). A new field's key comes from `newFieldKey` of `@erp/intake`, and once in the plan it is kept.
  `matchHeaders` runs for the table that is shown, never for all. **`Match.tsx` never imports `applyPlan`.** It hands `isWhole: false` on in words.
- **The choice of a field** is one searchable list (`Popover` with `Command`), made only for the row that is open: never 50 selects. It holds the fields of the type, "a new field", the owner, "Do not import".
- **On a phone** (`usePhone`) each row is a card, nothing scrolls sideways.
- **Focus**: after a change it stays on the control; after "Show more" it goes to the first new row; after something was taken out it goes to the notice that names it; after "Back to the tables" to the table one came from.
- **Saving** (Q40.730), one queue in `match/queue.ts`: **it holds changes, never plans.** When a change's turn comes, `plan.suggest`, `withChange` and `plan.save` are all made on the plan and the version the last answer gave; only then comes the next. A plan made when the change was queued would undo the person's own change before it, and the server could not see it.
  A change carries everything the person said, also `answers` and `choices` (S07): at its turn `suggest` gets the `answers`, and the `choices` are laid over the map of what it answers (`withChoices(field, choices)`, pure, here).
  A change may need several `suggest` calls: another type for a shared new field needs one for each column with the same key (S06a, case 9). All are made in its one turn, on one version, before the one save.
  "Saved" is said to a screen reader; a change that waits or runs shows "Saving…" at its place. While the queue is not empty, `onWaiting(true)` keeps the frame's "Go on" off (S04), and leaving asks (`LeaveGuard`). **Leaving is here also another step**, which would take the queue away with it (S05's rule for uploads is another: they live in the frame); going to a table and back to the list is not.
  A refusal puts back what stood and says why at its place. `version`: read again, offer the person's change again, never write over the other's silently. All through `ownWork()`.
- **What is taken out** (`takesOut`) is named first, and asked about when the person had settled it. When the plan is wrong without the person (a right taken away: `issues` of level `error`), the page names each part and offers to take it out.
- **`locked`** (S04): everything can be read, nothing changed.
- **A file added later** (Q40.741): new tables stand without a type and go one by one. "Propose everything anew" asks first and says that every choice goes.
- **Ready**: `plan !== null` and no issue of level `error`; never judged by `planVersion`.

## Done when

- `pnpm test apps/client/test/data-imports-match.test.tsx apps/client/test/data-imports-changes.test.ts apps/client/test/data-imports-sureness.test.ts apps/client/test/data-imports-words.test.ts` passes, with: **two changes while the first save hangs, both in the last plan**; a `suggest` that waits for a save of ours; a refused save; `version`; leaving with a change that waits; "Go on" while a change waits; another step while a change waits, which asks, and a table and back, which does not; a shared new field that gets another type, with one `suggest` for each table and one save; an answer after another user signed in; the first plan started once, and not after a cancelled one; each form of `&table=`; a table left out that never had a type; a table of a new type; a joined column; a collect at work and a closed import; a second file with a plan there; the focus rules; the phone
- `pnpm test:pictures timpsc` passes with the list of tables, the columns, the choice of a field and a change that takes something out, looked at
- `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page files match` passes
- typecheck, lint, check pass; the gate's `owns TIMPSCS06b`, `untouched` pass
- The report has `NOT FROM BLOCKS:`, `First load:`, `Pictures:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS06b --detach`, and end
- Reviewer's faults, each red: the plan computed when the change is queued; two saves side by side; the list read by `planVersion`; a settled column taken away without a question; the question asked for a `withType` column; the rules started again by a reload; a change of step that drops a waiting change without a question

## Out of scope

- The drawer, the AI, "what is open" at the top (S07). The set-up of missing types (TIMPC).
