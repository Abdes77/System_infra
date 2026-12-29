# Spec of track TIMPSC: the import page from the start to the plan, and undo

Part 40 (`docs/design/part-40.md`), a new track of 29 December 2026. The design is
`docs/design/part-40-core.md` ("the design"; section numbers are its), section 7, the rows Imports list,
Files, Mapping, What the AI may see, and Undo. Written from the code of main 29de9b5eee. Step ids
`TIMPSCS01` to `TIMPSCS10`. Branch `claude/final-build-timpsc`. No migration, no online step, no new
feature key, no new package. `intake.core` stays off. The rules are `autobuild/CHAIN.md` with the differences
of `autobuild/CHAIN_D.md` and of `autobuild/CHAIN_C.md`.

For whom: any member of a workspace with the module, who brings data from an old system. They see their own
imports only (C17). An administrator alone sets what the AI may see.

**Not here**: preview, confirm, progress of a load, report (TIMPSB); documents and pictures (TIMPU, TIMPU3);
the set-up of missing types and fields, people (TIMPC, TIMPCP); learned profiles (TIMPL); connected platforms
(TIMPVW); scheduled imports (`/settings/imports`, TUI06) and the CSV dialog of a list.

## 1. What stands in main and is used

| Need | What is there |
| --- | --- |
| Procedures | `intake.projects.*`, `runs.*`, `files.*`, `collect.start`, `tables.get`, `plan.get/propose/save` (`packages/api-contract/src/contract/intake/`) |
| Page by file, gate, late chunk | `apps/client/src/screens/`, `screens.tsx`, `page-chunk.tsx`; the entry through `registerShellEntries` |
| Frame, states, problems, focus, drawer | `views/settings/parts/`: `PageFrame`, `PageStateView`, `problem.ts`, `return-focus.ts`, `FormDrawer`, `controls.ts` |
| Table, bar, dialog, badge, checkbox | `@erp/ui` (`Progress` also without a known total) |
| Hash of a file and sending it | `packages/runtime/src/assistant/files.ts` (inside the assistant's module: taken out, S03) |
| How sure a column fits a field | `matchHeaders`, `loadDictionary` of `@erp/intake`, pure and made for the browser |
| The setting and its texts | `intake/settings.ts`, `intake:ai.*` in the catalog |
| The setting's page | `/settings/modules/$module` of TUI08: **pull request 232, in the lane, not in main** |

No package is added. For dropping files the browser's own events do; a library (`react-dropzone`, MIT) would
replace about 60 lines and bring its own file rules beside the server's.

## 2. What the code lacks, found by the comparison

1. **Nobody can work out how a column is read once a person gives it another field.** `plan.save` takes a
   whole plan with each field's `transform`. Three makers exist, none for this: `transformFor` in `propose.ts` of `@erp/intake`
   (private to a proposal of whole tables), the one in `intake/ai-map-answer.ts` (bound to an item of a model's answer) and `fill` in
   `profile-plan.ts` (bound to a profile). The browser has formats (`profiles`) but at most 20 rows, too few for a map of choices, a
   reference, or proof over the column. So `intake.plan.suggest` is added (Q40.729), on `transformFor`; the other two stay as they are,
   because each starts from something a person's choice does not have.
2. **A reload forgets who chose what.** `plan.get` leaves out what a person settled, although the project keeps it. Q40.737.
3. **A save cannot say what it leaves open.** `savePlan` only shortens the old list, and empties what the model may still be asked. Q40.738.
4. **The codes are no lists.** Notices, refusals of files, of runs and of answers are types or loose words, and the client may not
   import `@erp/intake-files`. Q40.739.
5. The plan does not say how sure it is; the page reckons it (Q40.727). `ai.sends` is read with the grant `customize`, so a member is not told its value; the page says who sets it.

## 3. One import from start to end: agreed with TIMPSB

TIMPSB's spec (branch `claude/final-build-timps`) makes the page itself; this track is ready first, so it makes the
page and TIMPSB adds to it. Whichever merges second keeps the first one's files.

- **Address.** `/settings/data-imports`: the list. `/settings/data-imports?project=<id>&step=<step>`: one import.
  Steps in order: `files`, `match`, `preview`, `report`. `&run=<run id>` is optional and opens that run: at `report`
  for a load, in the frame's list of runs for every other. Without `step`, or with one that is not there, the page opens the step the
  import stands at: no table is ready, `files`; else `match`; with TIMPSB, `preview` or `report` when the newest run is of that kind. An unknown
  or foreign project or run: the not-found page. Nothing else of the import stands in the address.
- **Frame.** `views/settings/data-imports/Frame.tsx`: the name of the import, its state, the steps as a line of
  links (`StepNav`), one main button at the end: "Go on: <next step>". The frame reads two shared keys, `['intake', 'project', id]`
  (`projects.get`) and `['intake', 'plan', id]` (`plan.get`); every step reads and refreshes those and makes none of its own for them.
- **Steps are a list**: `views/settings/data-imports/steps.ts`, `{ key, labelKey, load, ready({ project, plan }) }[]`; each is a
  chunk of its own. TIMPSB adds two entries and its folders `preview/` and `report/`, and changes no other file of this
  track. A step that is not in the list is not drawn, and there is no button to it.
- **Hand-over.** The step `match` is ready when `plan` is not null (never judged by `planVersion`) and `issues` has none of
  level `error`. The preview starts with the `planVersion` of the shared key. Running preview or load: `files` and `match` show their content
  without controls and say why (`run_active`).
- **Texts.** Namespace `dataImports`; TIMPSB's under `dataImports.preview`, `.report`. `refusals.ts` holds the one table
  from code to text; TIMPSB adds lines.
- **Undo** stands in the frame's list of runs (`Runs.tsx`), so it needs no file of TIMPSB; the report may draw the same
  component.

What changes in TIMPSB's briefs (the chain session carries it there):
- S01, Owns: `views/settings/data-imports/preview/**`, two entries in `steps.ts`, lines in `refusals.ts`, `dataImports.preview`. No longer the
  page, the list, the shell entry, `data-in-access.ts` or the assistant's rules, which are made here. Its address is `?project=<id>&step=preview`.
- S02, Owns: `views/settings/data-imports/report/**`, `dataImports.report`. The `link` of the two notice kinds is
  `/settings/data-imports?project=<id>&run=<run id>`. Its walk starts from this track's helper. "Correct and send again" links to the step `files`, which exists now.

## 4. What the screens are made of

`TBLK2` to `TBLK6` are not in main (TBLK1 is being built), and no block can read a module's data or run its operation
without them. `docs/design/part-60.md`, section 11, has no line for part 40; rule R-B holds: built from general
parts now, converted later. **No block is new.** Each screen's report line, and its line in
`blocks-first-allow.json` once that file is in main, names `TBLK12`.

| Screen | Page and parts | Operations | Later, as blocks | Why not now |
| --- | --- | --- | --- | --- |
| List | `PageFrame`, `Table`, `Badge`, dialog with one field | `projects.list`, `.create`, `.remove` | `list` over a view `intake.projects`, `form` with an operation | TBLK2, TBLK3, TBLK5 |
| Files | `FileDrop` (new, `@erp/ui`), `Table`, `Progress`, `Alert` | `files.*`, `collect.start`, `runs.get`, `.cancel` | `list`; `FileDrop` is then the control of a general field "files" | TBLK3, TBLK5; bytes go straight to the store |
| Match | table of tables, `Table` of columns, `FormDrawer` | `plan.*`, `tables.get` | tables: `list`; columns: `lines` with a view that checks | TBLK5, TBLK6 |
| What the AI may see | none: TUI08's page | `settings.module.*` | the block `settings` (TBLK4) | nothing is built |
| Undo | confirmation, `Progress`, `Table` of kept records | `undo.*`, `runs.get` | `list`, a button with `runOperation` | TBLK3, TBLK5 |

New general parts of `@erp/ui`, each with its own tests and named for what it does:
- **`FileDrop`**: takes several files by dropping or choosing. Settings: `accept`, `multiple`, `maxFiles`,
  `disabled`, texts. `ImportDialog` and `ThemeEditor` have bare inputs for one file; no part takes a drop.
- **`StepNav`**: numbered steps as links, one `aria-current="step"`, done ones marked. `Tabs` does not say order or done.

## 5. Requirements

Every screen: loading, empty, error with "Try again" and no-permission states; phone width from 360 points; keyboard and
screen reader; `start/end`; tokens; both locales; the look of `autobuild/designs/vanyre/` (boards 13, 21 v2, 25, 28). A refusal
is a text of ours by its code, an unknown code a general one, never the server's words. Text of the customer's file is
drawn as text, never as markup or a link, and never goes into a log, an address or stored browser data.

- **Q40.737 Who chose.** `intake.plan.get`, `.save` and the turn of `.propose` also answer `settled: { table, column: string | null }[]`, without a
  person or a time. "Open" on the page is `open` without what is settled; a settled table or column the plan does not use is "left out by you".
- **Q40.738 Open after a save.** `intake.plan.save` takes an optional `open`: what the person's change leaves open, of the tables and columns this save
  changes and nothing else. The server refuses another kind, table or column (`VALIDATION` `unknown_open`), adds the items to `open` and the tables to what the model
  may be asked, and does not settle a `date_order` nobody answered. Without `open` a save is as today. Test: a type given, reload, the questions are still there.
- **Q40.739 Lists of codes.** The contract holds constant lists: notices, refusals of a source, of a run, plan issues, conflicts, `dropped`, `ask` and
  `cannot`. A server test holds them equal to the types and the words the server uses; the client's test walks them.
- **Q40.740 A change that breaks another.** `plan.save` refuses the whole plan for one error, so the page sends one save that also takes out what no longer
  holds, names it first, and asks when a person had settled it: a table whose file was removed; a column a replaced table no longer has; references to a table that
  gets another type or is left out; the field another column had. One test each. If the plan breaks without the person (a right taken away), the page names each part and offers to take it out.
- **Q40.741 A file added later.** New tables stand without a type and are mapped one by one through `suggest`. "Propose everything anew" runs the rules after a question that
  says every choice of the person goes. Until then the tick for the AI says why it cannot be used (`no_plan` after a new collect).
- **Q40.742 The options.** "Start a new import" also asks currency, country and time zone, filled in from the workspace where it has them (default company, else empty; time
  zone: the workspace's, else the browser's, shown to the person). They can be changed later (`projects.update`), with the sentence that columns already read stay as
  they are. The examples of Q40.728 are reckoned with the same options.
- **Q40.720 The list.** Own imports, last touched first: name, state in words, last run, day; 25 at a time, "Show more".
  "Start a new import" asks for a name (1 to 100 characters) and opens its step `files`. Rename, close, delete; delete asks and says that
  the records stay and that undo is gone. Empty: one sentence and the button. `too_many_projects` says that the workspace has reached its
  number of open imports, that colleagues' count too, and offers the person's own open ones to close.
- **Q40.721 The entry.** In Settings, for each member with `intake.core`; without the feature neither entry nor page,
  and no call. `assistant/rules/intake.ts` names the page.
- **Q40.722 Dropping files.** Up to 20 a project, several at once, at most 3 sent at a time. Before sending, a wrong extension, an empty
  file, one above 25 MB or one too many is refused by name while the others go on. The accepted extensions are one constant of
  the contract, held equal to `SOURCE_TYPES` by a test, so TIMPU's additions reach the page.
- **Q40.723 Sending.** Per file a bar in bytes, cancel, "Try again" for one that failed. The upload link and the hash are never shown,
  logged or kept. Leaving the page while a file is on its way asks first.
- **Q40.724 Reading.** "Read the files" starts the collect; how far it is, asked every 2 s while the tab is seen, slower
  (up to 10 s) after a minute; goes on after a reload; cancel; a paused run has "Go on".
- **Q40.725 What was read.** Per file its tables with rows and columns, its notices, and a refusal in words with what to do.
  Every code of the lists of Q40.739 has its text.
  Tables that replaced others say so (`replaced`: name, rows before and after). A file is removed after a question that says its tables go.
- **Q40.726 Tables to types.** After the first reading, when there is no plan, the rules propose by themselves. Per table: rows, the record type,
  what is open. The type is chosen from `targets`, or "Do not import". Another type makes the table's columns anew through
  `plan.suggest`, after a question when the person had settled any of them.
- **Q40.727 Columns to fields.** Per column: name, up to 5 examples, filled cells, the field, how sure. How sure is one of four words
  with its reason, never a number: *you chose this*, *sure* (same key, label or meaning), *likely* (similar name, or by content),
  *please check* (in `checks` or `open`). A field another column has is marked, and taking it goes by Q40.740. "Do not import" for a column, which is then listed as left out.
  50 columns drawn at a time.
- **Q40.728 How values are read.** Per column in a drawer: order of day and month, decimal and group sign, currency (one, or from a
  column), country of phone numbers, words for yes and no, each choice of the file against an option, which table a reference means. The first 5
  values stand beside what they become (`applyPlan` in the browser). When `suggest` cannot tell (`ask`), the drawer opens at that question.
- **Q40.729 `intake.plan.suggest`.** `effect: 'read'`, feature `intake.core`. It saves nothing and asks no model.
  - In: `{ projectId, expectedVersion, table, typeKey }` for a whole table, or `{ projectId, expectedVersion, table, column, to, answers? }` for one column of a table of the plan.
    `to`: `{ fieldKey }`, `{ newField: { key, type, label } }` or `{ system: 'ownerId' }`. `answers`, a closed form, each member optional: `dateFormat`, `decimal`, `thousands`, `currency`
    (`{ fixed }` or `{ column }`), `country`, `zone`, `trueValues`, `falseValues`, `separator`, `reference` (`{ table, by }`). What is chosen for each option is
    the client's: it stands in the map of the answer.
  - Out: `{ planVersion, open, … }` with `object` (a `PlanObject`) for a table, or for a column one of `field` (a `PlanField`), `ask` (`date_order`, `signs`, `currency`, `country`, `words`,
    `options`, `reference`) or `cannot` (`type_not_supported`, `too_many_values`, `not_readable`). A column's answer holds that column only, so it overwrites no other change.
  - Refusals: `NOT_FOUND` for a foreign project or a table it does not have; `CONFLICT` `project_closed`, `project_removing`, `run_active`, `version`, `object_stale`, and `no_plan` with `column`;
    `VALIDATION` `unknown_column`, `unknown_type`, `unknown_field` (also for one hidden from the person), `field_not_writable` (one they see), `too_wide`.
  - Bounds of a request, not of the job: rows through `turnRowsOf` and `TURN_BYTES_MAX` (8 MB) for this table, and for a reference also the ready tables of the target type, together within the same
    8 MB; a cap on the work of its own, measured in S02 so that a call at the cap takes at most 5 s, else `too_wide`. Choices beyond the rows read fall under `other: 'new'`, and the page says so.
  - The rule is `proposeField` of `@erp/intake`, sharing `transformFor`; `proposePlan` answers as before, byte for byte, on every existing fixture.
- **Q40.730 Saving.** Each change is saved at once with `plan.save`, one after the other, and "Saved" is said. A refusal puts back what
  stood and says why at its place. `version`: the plan is read again and the person's change offered again, never written over
  another's silently. Text a person agreed to goes into `checked`. A save that answers after the user changed shows and keeps nothing (`ownWork()`).
- **Q40.731 The AI.** With `intake.ai`, a tick "Let the AI help with what is open" and the sentence that an administrator sets what may
  be sent. Without the tick `useAi: false`. The page calls `goOn` until `stillToAsk` is empty; "Stop" keeps what is there. What it settled is
  marked until the page is left (the server keeps no such mark); `dropped` is said once, in words. `not_finished` offers another try. No call without the person's press.
- **Q40.732 What is open and what is missing.** At the top: how many tables have no type, columns no field, values to check, each a link to its place.
  Below: types, fields and options the plan names that the workspace lacks, by name, with the sentence that they are left out unless someone
  sets them up. The place for TIMPC's screen is one slot; no button without it.
- **Q40.733 What the AI may see.** Nothing hand-built. A link "What the AI may see" to `/settings/modules/intake`, drawn only when that
  route exists in the router and the person has `customize` and `settings.module`. A test asks `settings.module.get` for `intake` and finds a text in both locales
  for each label, help and option, and for `shell:moduleSettings.modules.intake.title` and `.about`, which TUI08's page shows and this track adds. With TUI08 (pull request 232) in main, a second test draws its form for `intake` and changes the choice.
- **Q40.734 Undo (needs TIMPS2 in main).** On the newest load that is not undone: "Undo this import", first what will go
  (created records removed, updated ones set back) and that later changes are kept; progress; afterwards how many were removed, set
  back and kept, each kept record with its reason in words and a link that opens it, 100 at a time; those the person may not read only as a
  number. Every refusal of `undo.start` has its text. An undone run says so.
- **Q40.735 Isolation.** `plan.suggest` has its rows in K1's inputs, the billing matrix and the assistant's rules, and attack cases: a foreign
  workspace's and a colleague's project, an administrator among them, `NOT_FOUND`; a hidden type or field is not told apart from an unknown one.
  Another user in the same tab sees nothing of the first one's import.
- **Q40.736 Client.** Section 6 holds.

## 6. First load and time of the browser tests

No limit is raised. The last readings in main: first load 344.26 kB gzip of 350, navigation p95 95 ms of 150 (29 December 2026).

- S03 measures the first load before its change and writes the row. At the end it is at most **0.3 kB** above that row and under 350; the page adds
  only the address in the list of screens. `StepNav`, `FileDrop`, the texts' use and `@erp/intake` are imported by late chunks only.
- Chunks, gzip: list and frame at most 15 kB, `files` 15, `match` 35, the drawer of Q40.728 a chunk of its own of at most 80. Measured for this spec's review: `matchHeaders` with the
  dictionaries 14 kB, with `applyPlan` 61 kB, most of it dates and phone numbers; so `match` never imports `applyPlan`. `apps/client` gets the workspace package `@erp/intake`.
- K6: navigation p95 at most 150 ms and not more than 10 ms above the row of the start.
- Browser suite: `test:e2e` is at its 2,400 s: its last whole run here was stopped by time (25 December 2026, `docs/acceptance/suites.json`); GitHub runs it in parts. One walk is added,
  `e2e/extras/data-imports-start.spec.ts`, **at most 25 s**: new import, two files dropped (one refused), read, propose, change a field, reload, still there; accessibility
  scans of three states in it, English and mirrored. Everything else is tested in jsdom. No file under `e2e/a11y`. The workspace is `gallery`, signed in with
  `adminOfGallery`; `intake.core` is on there from `tools/e2e/reset.mjs` (a switch during a test takes up to 30 s to be seen), with its line in `e2e/README.md`. The walk removes its import at the end.
- Room: S08 takes out **at least as many seconds as the walk adds**, measured before and after on one machine, by merging visits of one page in
  `data-from-outside.spec.ts` and `a11y/data-in.spec.ts`, with every assertion kept. The report lists each. A run stopped by time is said to be "not run whole here", never "met".
- No `waitForTimeout`; every wait is for something on the page.

## 7. Measured targets

| KPI | Target | Command |
| --- | --- | --- |
| KIMP60 a changed field | over every table of the `intake-map` cases of `packages/server/test/ai-eval/cases`: each column proposed by the rules, asked again through `suggest` for the same target (a field, a new field or the owner) with the same options, gives the same field in 100 %; no answer makes `plan.save` refuse | `pnpm test packages/server/test/intake/suggest.test.ts` |
| KIMP61 every code has words | 0 codes of the readers, sources, runs, plan issues, `ask`, `dropped` and conflicts without a text in either locale | `pnpm test apps/client/test/data-imports-words.test.ts` |
| KIMP62 `suggest` | one table of 200 columns and 250,000 rows, and one with a reference to a second such table: p95 of 20 calls at most 2 s; bytes of rows read at most 8 MB (counted) | `pnpm test packages/server/test/intake/suggest.slow.test.ts` |
| K1, K2 | 0 leaks, whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| K6 | section 6 | `pnpm kpi:k6 --gate` |

## 8. Steps

| Step | Title | Kind | Needs | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPSCS01 | What the plan tells and takes: `settled`, `open` of a save, the lists of codes; attack cases of Q40.735 first | build | main | opus, high | opus, high | Q40.735, Q40.737 to Q40.739 |
| TIMPSCS02 | `proposeField` and `intake.plan.suggest` | build | S01 | opus, high | opus, high | Q40.729, Q40.735 |
| TIMPSCS03 | General parts: `FileDrop`, `StepNav`; hash and sending taken out of the assistant's files, with progress; the first reading of K6 | build | main | opus, medium | opus, high | Q40.722, Q40.723 |
| TIMPSCS04 | The page: entry, list, options, frame, steps, words | build | S01, S03 | opus, medium | opus, high | Q40.720, Q40.721, Q40.742, section 3 |
| TIMPSCS05 | Files | build | S04 | opus, medium | opus, high | Q40.722 to Q40.725 |
| TIMPSCS06 | Match: tables, columns, saving, a change that breaks another | build | S02, S05 | opus, high | opus, high | Q40.726, Q40.727, Q40.730, Q40.740, Q40.741 |
| TIMPSCS07 | Match: how values are read, the AI, what is open and missing | build | S06 | opus, high | opus, high | Q40.728, Q40.731, Q40.732 |
| TIMPSCS08 | What the AI may see; the walk and its room; pictures; another user in the tab | integrate | S07 | opus, medium | opus, high | Q40.733, Q40.735, Q40.736 |
| TIMPSCS09 | Undo | build | S08, **TIMPS2 in main** | opus, medium | opus, high | Q40.734 |
| TIMPSCS10 | Acceptance on merged main: suites, K1, K2, K6, documents, the ready message | accept | all | opus, medium | opus, high | all |

- S03 owns `packages/ui` and `packages/runtime` and runs beside S01 and S02 (contract, server, `@erp/intake`). From S04 on the steps share the catalog and `refusals.ts` and run one after another.
- Opus builds every step by chain D's rule of 25 December (Opus builds, repairs, reviews and keeps records); `medium` where the step follows this spec in one app.
- S09 is last and waits for TIMPS2. The first eight steps need nothing that is not in main, so the track is claimed `--early`. TIMPS2's contract is not written yet: S09's brief is
  compared with it when it is. Q40.733's second test needs TUI08; without it in main at S10 it is reported as owed, and nothing is built in its place.
- Gates by difference 8 of `autobuild/CHAIN_C.md`: each step's own tests, typecheck, lint, check. The full `pnpm verify`, started detached,
  runs after S01, once for S02 and S03 together (no file in common), once for each of S04 to S09, and in S10. The
  sharing is by board order 159, with its line in `docs/DECISIONS.md`. Reviewers run none.
- The reviews of S01 and S02 are by an agent that did not see the work; a line goes to `autobuild/FABLE_OWED.md` (`suggest` is a new way to a member's staged rows).

## 9. Frozen clauses, people, defaults

- Frozen clauses: none expected. A new procedure adds to the generated manifest; no clause of `docs/contracts/` changes. If one must, the step stops and says so.
- What people notice: nothing while `intake.core` is off.
- `Deploy: nothing`.
- Taken by default: each change is saved at once, not with a button (a closed tab loses nothing; the server keeps who settled what);
  words, not percentages, for how sure (a percentage would claim a precision the rules do not have);
  the page stands in Settings beside "Scheduled imports", under a name of its own, "Bring in data".
