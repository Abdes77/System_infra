# TIMPSCS01 · What the plan tells and takes; the lists of codes

## Outcome

After a reload the page can say who chose what; a person's change can leave questions open and leave a table out on purpose; every code an import can answer stands in one list the client may read; the attack cases of `plan.suggest` are written before it exists.

## Start here: the work exists

This step was built, tested and then taken out of the tree by a replan, for no fault of its own (autobuild/PLAN_REVIEW.md, "Rescue of TIMPSCS01"). Put it back first: `git apply --3way autobuild/failed/TIMPSCS01.patch && git reset -q`; the patch must apply whole. Its lines in docs/DECISIONS.md are in the branch already: add none twice. Then read it against this brief, repair what is wrong, run every check below again on the present tree and write the report anew. If nothing is wrong, change no code.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md section 2, Q40.735, Q40.737 to Q40.739
- packages/api-contract/src/contract/intake/{plan,projects,files,collect}.ts, package.json (`exports`); packages/api-contract/src/schemas/schedule.ts as the pattern of a path of its own
- packages/server/src/procedures/intake/plan.ts (`planOut`, `save`); packages/server/src/intake/store.ts (`PlanState`, `stillOpen`, `changedParts`, `freedByType`, `settledNow`, `savePlan`, `IntakeConflictError`), intake/plan.ts (`checkPlan`, `keepSettled`), intake/ai-map-open.ts (`readToAsk`), ai-map-request.ts (`ToAsk`)
- packages/server/test/intake/settled.test.ts; packages/server/test/isolation/intake.test.ts, intake-cases/{plan,every-procedure,support}.ts

## Owns

- packages/api-contract/src/contract/intake/codes.ts (new), plan.ts; packages/api-contract/package.json (one line of `exports`)
- packages/server/src/procedures/intake/plan.ts, packages/server/src/intake/store.ts
- packages/server/test/intake/codes.test.ts (new), open.test.ts (new), settled.test.ts (added cases)
- packages/server/test/isolation/intake.test.ts (the import and its name in `CASES`), isolation/intake-cases/suggest.ts (new); .env.example (one line)
- docs/DECISIONS.md: a section "Final build, track TIMPSC"; its first line says that S09 and S10 share one full verify by board order 159. autobuild/FABLE_OWED.md: one line `- TIMPSC TIMPSCS01: …`

## Do not change

- Existing cases of the isolation suite; `packages/server/src/intake/ai-map-answer.ts`; what is TIMPC's or TIMPS2's (`_common.md`).

## Interfaces

**Everything added to `intake.plan.*` is an addition**: `open` of a save is optional, `settled` is a new member of the answer, no existing member changes its meaning. Lines are added to shared files, nothing is reordered.

**Q40.737.** `settled: { table: string, column: string | null, withType: boolean }[]` in `intakePlanOutputSchema`, so also in the turn's answer; built in `planOut` from `state.settled`, without `by` and `at`.
`withType`: true for a column whose entry has the same `at` and `by` as the entry `(table, null)` of its table: `savePlan` stamps all entries of one save with one `at`, so the person chose the type and not this field. False for the table's own entry. Nothing new is stored.
Tests: a new type alone (its columns `withType`), one of them changed afterwards (false), another type again. Known limit, for the comment: when TIMPC's settling turns a new type into a real one, all columns of that table are stamped anew and become `withType`.
Track TIMPC settles by running `savePlan` as the person, so entries may appear in `plan_settled` when a new field becomes a real one: they are chosen by the person like every other. Say so in the comment of the member.

**Q40.738.** Input `open: OpenItem[]`, optional, at most `INTAKE_CHECKED_MAX`. The handler hands it to `savePlan` as **`leavesOpen`**.
`savePlan` already has an `open` (the rules, the model): its meaning stays, and the person's items must not travel under that name. TIMPC adds one optional member `setup` to the same function; keep the new member a separate line and a separate block, so that the two merge.
- Judged inside the commit, against the plan as it was: an item is allowed only for a table or column this save changes (`changedParts`; for a table whose type changes, every column of it), and only if it is true of the new plan: `type_unknown` for a table with no object, `date_order` for a column a date field reads, `column_unmatched` and `reference_unresolved` for one no field reads. Everything else, a name the project does not have included: `VALIDATION` `unknown_open` with path `open.<n>`, and nothing is saved.
- The allowed items join what `stillOpen` keeps, once each. A `date_order` among them is **not** settled, unless `checked` names the column. A column left open for the model is not settled either, or no turn could answer it.
- Each table of the items is again in the list of what the model may be asked, in the form `readToAsk` reads (`{ table, from: 0, type?: true }`); entries that are there keep their place, and the notes in `done` stay on the first entry.
  `type: true` whenever the new plan has no object for the table: without it the request passes the table over (`ai-map-request.ts`, the entry's `type`). A test runs a turn with a fake model and sees that it is really asked about the table, not only that the entry is there.
- **Another try**: an item that stands in the project's `open` already is allowed too when the save changes nothing of it. Its table goes back into the list to ask, nothing is settled by it, and the item stands once.
- Without `open` a save writes byte for byte what it writes today.

**A table left out on purpose** (Q40.738). `checked` also takes `{ table, column: null }`: `settledNow` then settles `(table, null)` although the plan changes nothing (its `isKnown` holds that part already; widen the types, not the rule), and the table leaves `plan_to_ask`.
A person's save that takes an existing object out does the same with the list. Cases in `settled.test.ts`: a table without a type left out, and no turn asks about it or sends a word of it; the same table given a type later is asked about again only through `open`; a table that is not there settles nothing.

**Q40.739.** `codes.ts`: constant lists (`as const`), no import but types, exported as `@erp/api-contract/intake-codes`. Files only: codes of connected sources and documents belong to other tracks.
`INTAKE_FILE_EXTENSIONS`, `INTAKE_FILES_MAX` (20), `INTAKE_FILE_BYTES` (26,214,400, the default of `intake.file_bytes`), `INTAKE_NOTICE_CODES`, `INTAKE_SOURCE_CODES`, `INTAKE_RUN_CODES`, `INTAKE_ISSUE_CODES`, `INTAKE_CONFLICT_REASONS`, `INTAKE_VALIDATION_CODES`,
`INTAKE_DROP_CODES` (also `settled_by_person`, `table_kept`, `not_finished`, `not_asked`), `INTAKE_ASK_CODES` and `INTAKE_CANNOT_CODES` (the values of Q40.729; S02 uses them).
`codes.test.ts` holds each list equal to its source: to a type (`ReadErrorCode`, `ReadNoticeCode`, `PlanIssueCode`, `DropCode`) by an exhaustive `Record`, to `SOURCE_TYPES`, `MAX_SOURCES` and `intakeLimitsOf`, and to loose words by reading the server's sources, as `apps/client/test/import-reasons.test.ts` does. Some words are built from templates (`project_${state}` in `store.ts`, `object_${state}` in `store.ts` and `stage.ts`): hold them against the values of the state, not against quoted words. `ask` and `cannot` have no source in the server yet: the test says so, and S02 holds them against `suggest.ts`. A new code in the server turns it red.

**Cases first.** `suggest.ts`, titles `TIMPSC case <n>: …`, in `describe('attack cases: suggest')`; each makes the owner's valid call first. They call by path, `call(s, who, 'intake.plan.suggest', input)`, with inputs of SPEC Q40.729:
1 a project of another workspace; 2 a colleague's, with an administrator among the callers; 3 a type hidden from the person answers exactly as an unknown one; 4 a hidden field likewise; 5 a table the project does not have, and one of another project, `NOT_FOUND`; 6 a reference never reads or names a table of another project or of a hidden type; 7 a call writes no row, no audit entry and no event, and asks no model.
They are mounted **as soon as the tenant contract has `intake.plan.suggest`**, or when `TIMPSC_CASES=all` is set (a line in `.env.example`, empty; only the gate's `red` needs it). So nobody can forget to turn them on. S02 takes the switch out; say so in the file's head. The message of a failed call names path and status (`intake.plan.suggest`, 404), as those of the other cases do: the gate's `red` reads it.

## Done when

- `pnpm test packages/server/test/intake/settled.test.ts packages/server/test/intake/open.test.ts packages/server/test/intake/codes.test.ts packages/server/test/intake/plan.test.ts packages/server/test/intake/propose.test.ts packages/api-contract/test` passes; `open.test.ts` has: a type given with open columns, read again, the questions are there and the model may be asked; each refusal; a `date_order` nobody answered; another try of an item that is open; the save without `open` as before
- `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts` passes
- `node autobuild/steps/timpsc-gate.mjs red` passes: every case is there and fails for the missing procedure only
- typecheck, lint, check pass; the gate's `owns TIMPSCS01`, `untouched` pass
- The report has `Codes:` (each list and what it is held against), `Rule 14:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS01 --detach`, and end
- Reviewer's faults, each red: `by` in the answer; an item for an unchanged column accepted; a `date_order` settled by the save; the table not back in the list to ask, or there without `type`; a table left out on purpose still asked about; every column `withType: false`; a word taken out of one list

## Out of scope

- `plan.suggest` itself (S02); any text or screen.
