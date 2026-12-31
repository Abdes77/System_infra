# TIMPS1S08b · What a person settled, the model leaves alone

> **From the chain session, 24 December 2026, after S08:** "What a PERSON settled (a column in `checked`, a mapping or a date order the person
> saved in plan.save) is not changed by the model ... never into `taken` ... the plan remembers which settlements are a person's (by whom and when;
> through commitChange, so the audit row has it), the turn's writer refuses to overwrite them, a test that is red without the refusal, and an
> independent review". Today the plan cannot tell a person's settlement from a rule's: this step adds the marker.

## Outcome

A person corrects or agrees to a column, lets the model go on with the rest, and finds their own decisions exactly as they left them. Where
the model wanted something else, the answer says so.

## Read

- autobuild/reports/TIMPS1S08.md and .review.md ("Left as it is"); autobuild/SPEC.md Q40.108, Q40.109; docs/design/part-40-core.md 4.3, 5.2
- packages/server/src/procedures/intake/plan.ts (`keep`, `turnOf`, `save`); packages/server/src/intake/store.ts (`savePlan`, `startPropose`, `stillToCheck`,
  `useOf`, `planRowOf`); packages/server/src/intake/plan.ts (`openAfterTurn`); the first comment of `ai-map.ts` and `ai-map-types.ts`
- packages/db/migrations/tenant/4005_intake_propose.sql and what S08a changed beside it (`git show ae85f17d8 --stat -- packages/db`); packages/server-admin/src/restore/intake.ts

## Owns

- packages/db/migrations/tenant/4006_intake_plan_settled.sql, packages/db/src/schema/tenant.ts, packages/db/test/intake-tables.test.ts (and what else counts the columns)
- packages/server/src/intake/{plan,store}.ts, packages/server/src/procedures/intake/plan.ts, packages/api-contract/src/contract/intake/plan.ts (comments and codes)
- packages/server/test/intake/{settled.test.ts (new),plan.test.ts,propose.test.ts,propose-job.test.ts,support.ts}; docs/ARCHITECTURE.md section 10 (row); docs/DECISIONS.md (a line)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'), `packages/server/src/intake/ai-map*.ts` (TIMPA's); nothing under `packages/server/src/intake/sources/`, no file
  `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `docs/contracts/**`, `**/test/contract/**` (if a frozen clause seems to need a change, report BLOCKED); `apps/**` and every other screen (builder rule 16);
  `packages/server/test/isolation/intake-cases/**`.

## Interfaces

**The marker.** `tenant.intake_projects.plan_settled jsonb not null default '[]'`, additive: one entry `{ table, column, by, at }` for each thing a person settled. `column` null: the
table itself. `by` is the user's id, `at` the time in UTC of the save. It holds names of tables and columns and never a cell; give it the comment `Personal data possible: …` as `plan_checks` has.
One entry a table and column: a newer save of the same thing takes its place.

**When a person settles something**: only in `plan.save`, in the same `commitChange` that saves the plan (`savePlan` without `turn` and without `ends`), from the plan before and the plan after:

- a column, when what the plan makes of it changed: which fields read it, how (`transform`, so the format of a date and the signs of a number too) and where to; also when it was left out on purpose, and when it became or stopped
  being the source's own id or the column of a currency. `useOf` sees the fields only, so it is not enough as it is; find the whole list in `planSchema`;
- a table, when its type, or another member of its own that is no matter of one column, changed, or when it was taken out of the plan or put in;
- every column in `checked`, also when nothing of the plan changed.

A save of the plan as it was, without `checked`, settles nothing: the rules' choices do not become the person's because a screen sends the whole plan. Names of tables and columns that cannot be imported now
(not `ready`) are passed over, so the list never grows beyond the tables there are. The audit row says how many things were settled in this save, and the actor and time are its own: a number only, since a plan's names come from the customer's file.

**When it is emptied**: when a run of the rules (`ends`) saves a new plan in the place of the old one, for that is a new start the person asked for. Not at the start of that run: when it fails or is
cancelled the old plan stays, and so do its settlements. A new collect leaves plan and settlements as they are. A restore brings the column back with the project's row; check that the restore's hook needs no change and test it.

**What the turn does.** One pure function in `intake/plan.ts` compares the plan before the turn with the model's by the same reading of "what the plan makes of it", for every settled entry, **from the plans themselves and not from
`taken`** (a change of a type maps a whole table again through `proposePlan`, and a new field can take the place another one had):

- a settled column whose use changed is put back as it was, and what the model filled in the place of its field goes;
- a settled table, or a table in which a settled column cannot be put back alone (the model gave the table another type, or the plan put together again has an error by `checkPlan`), is put back whole;
- what is put back leaves `taken`, gets no `checks` mark, and is in `dropped` with the new code `settled_by_person`, `{ table, column, code }` (`column` null for a table put back whole);
- where a whole table goes back, each other column of it that the model rightly settled in this turn goes too: it leaves `taken` and stands in `dropped` by its own name with a second new code, `table_kept`. Nothing goes
  without a word (chain session). Where such a column can be kept, keep it;
- everything else of the answer stands. A turn after which nothing is left of `taken` saves only the list, as today.

**It is not put back into `stillToAsk`.** The ruling allows that ("may only put it back into `stillToAsk` with its reason (the screen then asks the person again)"), but the list means what the model is still to be asked: a client repeats until it
is empty, so an entry that came back each time would never end and cost a turn each time. The reason reaches the screen in `dropped`, once a turn. What the person agreed to does not come back into `open` either. Write this as the line `- TIMPS1S08b:` in docs/DECISIONS.md.

**The writer refuses too.** `savePlan` with `turn` reads `plan_settled` inside its transaction, under the lock, and throws before it writes when the plan it is given changes a settled entry: so a caller that forgets the function
above fails, and never overwrites. This is an error of our code, not a `CONFLICT` for the person. Use one function for the comparison in both places.

**The contract**: comments of `propose` and `save`, and of `dropped` (the new code). No new member of an answer: a screen has all it needs in `dropped`. No new input.

**Rule 14.** Nothing generic is needed; `isDeepStrictEqual` compares.

## Done when

- `pnpm test packages/server/test/intake/settled.test.ts` passes, through the procedures and the real `proposeWithModel` with `setMockFixtures`, and for the pure function by itself:
  - a guessed order of day and month agreed to by `checked`, then a turn in which the model turns it round: the plan keeps the person's, `taken` lacks it, `dropped` names it `settled_by_person`, no mark; the same for an order the person saved in the plan;
  - a mapping, a column left out on purpose, an own id and a currency column the person saved, each against an answer that changes it; a type of a table the person saved or a table they took out, against an answer that names another;
  - a settled column in a table whose type the model changes: the whole table stays; a new column of the model that takes the field of a settled one: the settled one stays;
  - what the person did not settle in the same table is still taken;
  - a save of the unchanged plan settles nothing (the model may then change it); a second save by the person takes the place of the first and is not refused;
  - a new proposal empties the list when it is done, and not when it fails or is cancelled; a new collect keeps it; `by` and `at` are those of the save, the audit row holds a number and no name of the file;
  - a client that repeats until `stillToAsk` is empty still ends when every answer goes against a settlement.
  - a whole table put back in which the model also settled other columns: each of them is in `dropped` with `table_kept` or is kept; none is missing from both `taken` and `dropped`;
  - the erasure of a project takes the column with it, and the tenant export treats it as it does `plan_checks`: a test of each, and a line in the report. The report also says how K1's fingerprint sees the column.
- **A test is red without each refusal**: take out the function's call in `keep`, then the check in `savePlan`, one after the other; report which test failed for each, put them back.
- `pnpm test packages/server/test/intake/propose.test.ts packages/server/test/intake/plan.test.ts packages/server/test/intake/propose-job.test.ts packages/db/test/intake-tables.test.ts packages/server-admin/test/restore/intake.test.ts` passes
- `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exits 0; `pnpm test packages/server/test/isolation/procedures.test.ts packages/api-contract` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `For the chain session:` (the two new codes, what counts as settled, why nothing goes back into `stillToAsk`) and the `Verify:` line

## Out of scope

- A screen; showing who settled what; `ai-map*.ts` (a settled column may still be asked about, only its answer is not taken).

## Note for the reviewer

This guards a person's decisions: you did not see the work, so do not go by the report. Run the step's own tests and try to break them: take a condition out, see a test fail, put it back. Look for ways a turn changes a settled thing that the comparison does not see (a
member of the plan nobody listed, two tables of one type, a reference to a settled table, a repeated column name, `match`). Follow each new function to all its callers, and every caller of `savePlan`.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

**Two repairs asked of the reviewer** (orchestrating session, 24 December 2026, after the build; each with a test that is red before it):

1. **`settled_by_person` only where the model wanted something else.** The build gives it also when the model only agreed with the person. The screen shows this code at the column as "the assistant would have read this the
   other way", which would then be untrue. An answer that leaves a settled column or table exactly as it is stands neither in `taken` nor in `dropped`: nothing was lost, so no word is owed. Correct the comment of `dropped`, the
   line of docs/DECISIONS.md and the report's text with it.
2. **A person who corrects the type of a table has not left its columns out on purpose.** The build counts every column in use as settled then; when the screen drops the fields of the old type, the model never maps
   those columns again, and mapping them for the new type is just what the person wants next. So: in a save that changes the type of a table that stays in the plan, a column that had fields before and has none after is not settled by that save
   (and an earlier settlement of it, which was about the old type, goes), unless `checked` names it. The type itself is settled, and so is every column the person gave a field under the new type. A column left out while the type stays is settled as built.
   Show with a test through the procedures that after such a save the next turn may map those columns when they are asked about. If the model's side does not ask about them because the stored list has no open item for them, say so in the report under
   `For the chain session:`, with what a screen has to do instead; build nothing for it here.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes about 3,100 s here; `autobuild/CHAIN_C.md` difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it. Before it, with no test running: `su postgres -c "dropdb erp_test"`, `pnpm -s db:setup`, `pnpm -s db:migrate`.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S08b.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S08b` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S08b` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
