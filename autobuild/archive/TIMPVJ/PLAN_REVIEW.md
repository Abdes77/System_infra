# Plan review of track TIMPVJ

Three read-only critics read the first plan (eight steps) and its briefs on 24 December 2026: completeness and architecture (C), step design (T),
cost, models and gates (K). Each finding was checked against the code before it was applied. The plan now has ten steps; ids below are the new ones
(old S01 is TIMPVJS01 and 02, old S02 is 03, S03 is 04, S04 is 05, S05 is 06 and 07, S06 to S08 are 08 to 10). `ab.mjs validate`: no errors; two warnings on files that earlier steps create.

The gate commands moved into `autobuild/steps/timpvj-checks.mjs` (many tracks before this one did the same); every step protects that file. Each command
was tried in a scratch clone with made-up files, once green and once or more red, but for two parts that need code of the track: the kit's cases in `tests`, whose way of
reading was tried on Pipedrive's tests, and `lists`, tried green on made-up lines and red on today's main.

## Completeness and architecture

| No. | Finding | Result |
| --- | --- | --- |
| C1 MUST (= K1) | One line id in two answers fails KIMP20 | Applied: the repeat stands inside one answer (`row_repeated` 1). The case over two answers is `repeatLine()`, tried in jobber.test.ts outside the kit, with the words that the caller stores rows by id |
| C2 MUST | Order of the lists; a cursor may be a place | Applied: F10 and F11; a constant sort by creation or id where one is known; `shift()` in the fake; `total` and `seen` in the cursor and the notice `rows_fewer`; describe `rows lost`; the live check looks at the form of the cursor |
| C3 MUST | Archived rows, leads, states of users | Applied: F12 and F13; the live check compares `totalCount` with and without a filter; the head of jobber.ts and the list `Left out` say it |
| C4 MUST | Notes dropped with a made-up count | Applied: `notes(first: 1) { totalCount }`, summed page by page; the narrowing of Q40.237 is a decision line and stands in the closing report |
| C5 MUST | JOBBER_FACTS.md must be there | Applied: the check `facts` wants the file. No Jobber page could be read, so Q40.235's "not confirmed" and the live check carry it; every brief says so |
| C6 SHOULD | Three facts missing | Applied: F2, F31, F33 |
| C7 SHOULD | Other left-out content without a notice | Applied in part: `lines_not_read` is counted. Form answers, contacts and tax rate of a property, assessment, payments and further people of a client are **not** counted: whether they can be is not known, and one wrong name fails the whole document. They are named in the closing report, and the live check prints their names |
| C8 SHOULD | Custom fields of team members | Applied: their definitions are counted (`custom_fields_not_read`), unless F32 finds the member |
| C9 SHOULD | The warning on an old version | Applied: `old` from the connector, notice `version_old`, `oldVersion()` in the fake |
| C10 SHOULD | A smaller page in two-level reads | Applied: four cases in `long lists` of TIMPVJS07 |
| C11 SHOULD | K6 against the start | Applied: TIMPVJS01 writes the last row down, TIMPVJS09 reports both, the check compares. 1 kB more is allowed: rows of these days differ by over 2 kB between branches |

## Step design

| No. | Finding | Result |
| --- | --- | --- |
| T1 MUST | `pins.mjs` refuses `graphql` | Applied: TIMPVJS02 owns one line there. The dependency stays: CHAIN_D.md difference 2 lets a track add a line to the catalog, HOWTO ("Read a file of a new format", point 1) names the places, SPEC section 4 allows MIT, and the list holds other development-only packages |
| T2 MUST | One run red outside the track ends the track | Applied: full runs only at TIMPVJS07, 08 and 09; a paragraph for the orchestrator in each (`replan`, not `retry`); a file that is red on main too is a finding, and only the orchestrator can name it to the check (`--red-on-main`) |
| T3 MUST | An old run still passes | Applied: the run must have begun after the last change of each code file of the track. A file changed later passes only when the step's review names it, since a later run covers it |
| T4 SHOULD (= K15) | "May run at the same time" | Applied: sentence gone, the fake is protected in TIMPVJS04 |
| T5 SHOULD | Repairs of earlier files unchecked | Applied: `tests` and `types` take every Jobber test file that exists by the step, and the registry and contract tests |
| T6 SHOULD | `documents` passes from another file | Applied: each describe is looked for in its own file; the connector's is `fixed documents` |
| T7 SHOULD | Protected documents not named | Applied: one sentence in TIMPVJS01 to 09 |
| T8 SHOULD | FABLE_OWED against rule 11 | Applied: the exception stands in the brief |
| T9 SHOULD | Time limits | Applied: processor time, best of five; `vi.setConfig` in new files; slowness of call.ts is a known limit until TIMPVG merges |
| T10 SHOULD | The outside check passes without running | Applied: no merge base, or nothing that differs from main, is an error; `.tmp` is made first |
| T11 SHOULD | TIMPVJS01 too big | Applied: split; the marks of JOBBER_FACTS.md are mapped |
| T12 SHOULD | The connector may not repair the fields | Applied |
| T13 SHOULD | SPEC.md describes another plan | Applied: ids, table, the screens' place, the acceptance row, the owner's repository. No requirement changed |

## Cost, models and gates

| No. | Finding | Result |
| --- | --- | --- |
| K2 MUST | The fake on a dearer model | Applied: sonnet, medium |
| K3 MUST | The source is too big | Applied: two steps, sonnet, medium. Until the second, the source names eight objects, all `full`, so it is true at every commit |
| K4 MUST | The `\u` gap is lost | Applied: medium, owner TIMPVG, in J11 (cells and labels), in TIMPVJS05, in the KIMP22 row, in items 2 and 7 of the owner's list and in the threat model. No test expects the leak |
| K5 SHOULD | Too many full runs | Applied: three, none by a reviewer |
| K6 SHOULD | The floor of 45,000 tests | Applied otherwise: main's test count could not be read (`vitest list` stops on files without a suite), and a whole green run of TIMPVG had 73,192, so 80,000 is refused. The check compares the **number of test files** with what vitest lists on that day (2,400 now), and wants 70,000 tests beside it |
| K7 SHOULD | Harden repeats the connector's tests | Applied: a row may point to a test by file and full name; the check looks whether it passed |
| K8 SHOULD | One odd error restarts an object | Applied: F26 maps fault codes to `unavailable` if one is known (none is so far); a known limit in TIMPVJS08 and the threat model: TIMPVW bounds the restarts |
| K9 SHOULD | Constant documents not measured by the kit | Applied: the `query` of every request is compared with the connector's set, in both source steps |
| K10 SHOULD | Page size of `import_rest` | Applied, with a test |
| K11 SHOULD | Facts came after the briefs | Applied. The fake now cuts `first` to 100 as Jobber does; the connector never asks more. LINK values are not asked for: two forms are told, and a wrong name fails the document |
| K12 SHOULD | An empty `assignedUsers` | Applied: notice `assigned_users_unseen` when nobody is named on a whole page of visits; a known limit; the live check |
| K13 SHOULD | The threat model | Applied: one paragraph in TIMPVJS10 |
| K14 SHOULD | FABLE_OWED written before the review | Applied: "review runs on Opus at high"; the reviewer completes it |

## Second round

One critic read the ten-step plan again; the report and the review of TIMPVJS01 brought nine corrections; board order 507 came on 24 December 2026. All was checked against the code or the report first and put in after TIMPVJS01 was judged. Its brief is unchanged.

| No. | Finding | Result |
| --- | --- | --- |
| R1 MUST | Custom values find no column: a number with a unit is dropped, and `joinFields` renames columns | Applied in TIMPVJS04: key, label and the match by kind and rebuilt label, never by column; the cases in the data of TIMPVJS03 and in TIMPVJS06 |
| R2 SHOULD | The connection test is green on an error inside a 200 (`procedures/connections.ts` looks at the status) | Applied: `current_account` throws `ConnectorInputError`; a case through `connections.test` |
| R3 SHOULD | "A used cursor" is ambiguous and can restart a read without end | Applied in TIMPVJS06, with a case |
| R4 SHOULD | A read made only for a count can stop an object | Applied. One change: a refused `team` call gives its own code `custom_fields_hidden`, not `custom_fields_not_read` with count 1, which would say that one field exists. The live test asks again without the counts; the app's list names notes and properties |
| R5 SHOULD | Two ways to lose rows without a word | Applied: no `totalCount` is `bad_answer`; jobs read by change compare each `total` with the one before |
| R6 SHOULD | A made-up count comes back | Applied in TIMPVJS04: counted only where the document asks for the sum |
| R7 SHOULD | TIMPVJS04 depends on TIMPVJS01 only | Applied: on TIMPVJS03 |
| R8 SHOULD | `waitMs` rests on an ambiguous number | Applied: `requestedQueryCost`, and a case where the two costs differ |
| R9 SHOULD | A test that expects the workflow gap turns red with TIMPVH | Applied in TIMPVJS05 and J10 of TIMPVJS08: named, not tested |
| R10 SHOULD | `full` fails on a file written anew without a change | Applied in the script: a file newer than the run passes when it equals the step's build commit. Not while the step is being built, and not when the run is younger than that commit |
| R11 SHOULD | Order of report and checks against builder rule 13 | Applied: one line in the gate notes of TIMPVJS05, 07, 08, 09 and 10. TIMPVJS01 is done |

**Corrections of TIMPVJS01**: 1 in TIMPVJS02; 2 to 4 in TIMPVJS04; 5 and 8 in TIMPVJS09; 6, 7 and 9 in TIMPVJS10, all as the report words them. Facts brought into line beside them: no sort by creation or id (F11, TIMPVJS02); the code of a server fault (F26, TIMPVJS05); no custom values on a `User` (F32, TIMPVJS06); `discount_type` and `category` as text (F33, TIMPVJS04).

**Board order 507**: `secrets: []` in the connector, so no pasted token and no key for one (check `lists`); the four answers, each "not read at the source", in the report of TIMPVJS09 (check `readings`) and first in docs/HUMAN_TODO.md (TIMPVJS10, check `documents`).

## Third round: the hardening list

A security reading of 25 December 2026 gave 14 suspicions; each was compared with the code before it was put in. What belongs to the track is built right in its step, and TIMPVJS08 confirms it.

| Point | Result |
| --- | --- |
| 2 one fat parent ends the object | Applied in TIMPVJS07 (input `ids_only` in TIMPVJS05, `setNotes` in TIMPVJS03). The runner allows it: a page without rows and with a new cursor is good. Better than leaving the parent out: its rows are read one at a time, and only a single row over 4 MiB costs the rest of that parent (`parent_cut`). The kit wants `too_large` at size 1 for the object with the most rows only, clients, which this does not touch |
| 4 `fields` and `users` have no end | Applied in TIMPVJS06: 200 and 1,000 pages. The lost wait lies in the type `Paged`: P4 of the shared table |
| 9 a customer's text in notices | Applied in TIMPVJS04: no `column` for a custom field. The field's key in its place was tried by reading and does not work: the kit refuses a `column` that is no column |
| 10, 11, 12 totals, names, ids | Applied in TIMPVJS04, 05 and 06. An impossible `totalCount` of a list stays `bad_answer` (R5); only nested counts never cost a row. Exchanged names of two custom fields are a known limit (F31) |
| 13 what a cell carries | A test in TIMPVJS04, J16, and a note for TIMPVW |
| 7 another account in the middle of a read | Known limit in TIMPVJS08, owner TIMPVW; since the fifth round J2 shows that `account` gives the other id |
| 1, 3, 5, 6, 8, 14 main's own code | `## Shared code` in the report of TIMPVJS08: tried with a throwaway test that the check wants gone, nothing repaired. TIMPVJS10 writes the proved ones into autobuild/FINDINGS.md, a named exception to builder rule 11 as other tracks had it (TIMPV1-F2) |

## Fourth round: briefs 03 to 07 against the code

One reader compared them with the code, the kit and the reports of TIMPVJS01 and 02. All eleven findings were checked and applied: 1 (nested `totalCount`, `left`, `rows_fewer` for lines) in TIMPVJS05 and 07a; 2, 3, 4, 5 and 9 in the data of TIMPVJS03, 4 also in 05 and 06; 6 and 7 in 07a, 7 also in J13; 8 in 04 and 07a; 9 also in 07b; 10 in 07b,
and the same contradiction in 08 and 09; 11 in 06. TIMPVJS02's documents of `quote_lines` and `client_notes` ask no nested `totalCount`; TIMPVJS05 adds it and says that it wins. In finding 1 an answer with `gone` has no `total`, and `left` never falls below 0.

**TIMPVJS07 is split.** With the counter of lines it had grown past what one step of its tier should carry: TIMPVJS07a has the long lists, all objects still `full`; TIMPVJS07b what changed, the kit and the first full run. "TIMPVJS07" in the earlier rounds, and in the briefs of TIMPVJS01 and 02, means both, and for the full run 07b.

## Fifth round: briefs 08 to 10 and the check script

One adversarial reader. All twelve findings were checked and applied:

| No. | Result |
| --- | --- |
| 1 high | `Open at high: 0` counts this track's files only. A second line names the rows of main's code proved at high; `harden` fails when it and the table differ, and `documents` wants their ids in items 2 and 7 of the owner's list and in the threat model, as conditions for granting the key |
| 2 high | Attacks are numbered and each number has its test or `not tried: <why>`; jobber-harden.test.ts must exist with passing tests; a test another row names needs `as in J3: <why>`. Whether a test shows the attack no script can tell: the reviewer holds each number against its test |
| 3, 4 | How a test is named, as vitest joins it; `proved` always means that the fault exists, with the severity beside it; P14 asks one thing |
| 5 | No false 403: the Developer Center's own terms were never asked for |
| 6, 7, 8 | The live test's body runs once on the fake in a throwaway test; `quote_lines` never above 40 parents; how to get the token |
| 9, 10, 12 | The duration as reckoned; the shell also beside the merge base; `notes_not_read` as an upper bound |
| 11 | J2 signs in a second account |

## Sixth round: the built module of TIMPVJS04

An adversarial reader ran the module and mutated it. The rules of TIMPVJS05b were tried on a copy of it before they were written: all tests of TIMPVJS02 to 04 stay green, unchanged.

| No. | Result |
| --- | --- |
| 1 twin cut at 500 fields | TIMPVJS05b, not 06: `joinFields` cuts in the caller, so the source sees neither the cut nor the names on its earlier pages. Only the kind of the last saved field can be concerned; its values are placed and counted `custom_value_unsure` |
| 2 renamed or added after the saving | No notice is possible, since a value carries the name only. Asking the definitions before each read was refused: five calls more for every object and read, and a rename during the read still passes. TIMPVJS06 proves that a fresh list places rightly; known limit in TIMPVJS08 and 10, owner TIMPVW (Q40.337 has "fields first") |
| 3 definition without an id | TIMPVJS06: the page is `bad_answer`, as for a row without an id; the two wrong sentences in TIMPVJS05b |
| 4 to 8 and the test gaps | TIMPVJS05b. For 4 the text of a wrong parent stays in columns of text, which an existing test wants; money and numbers stay empty and count `value_not_read` |

## Seventh round: two reviews of the connector

No high finding. The step's own reviewer changed nothing; the second reader's eight points were compared with the code.

| No. | Result |
| --- | --- |
| 1 medium, main's `call.ts` | P15 of `## Shared code` in TIMPVJS08, measured by both readers; owner TIMPVG, together with TIMPVGS10a |
| 2, 3, 4 low, the connector | R1 to R3 in TIMPVJS08: at most 100 rows a list, an account id and label of bounded length, status 200 only |
| 5, 6, 7 low, tests | R4 to R7 there. `harden` wants a passing test for each. R4 uses the refresh token only: the access token's `\u` form stays the known gap |
| 8 note for the source | The same `next` in one read was in TIMPVJS06, now with its tests, and for `import_rest` in 07a; waits of pages without rows; a hidden row ends the object (known limit); `gone` never means deleted (07a) |

## Eighth round: a source built from the briefs

A reader built a throwaway source from briefs 06, 07a and 07b over the real connector and the fake. Its seven findings were checked against that source and applied: 1 and 2 (high), 3, 4 and 7 in TIMPVJS06, 1 to 3 also in 07a, 1, 3, 5 and 6 in 07b, 5 in all three.

- **`rows_moved` on an unchanged account:** tried in that source with every object, whole and since a time, with ordinary cursors and `shift()`, `repeatLine` twice, page sizes 1 to 100: 280 reads, no `rows_moved` and no `rows_fewer`. It compares rows of the lists only, never lines or notes, which Jobber may give twice. So the kit's exact comparison of notices keeps its present list. `seen` counts a repeated row, as the fake's quote 1 shows: its sum counts the line twice. The fake could add no row to a list; TIMPVJS06 brings `insertRow`, tried there.
- **A smaller total is a sign at once,** so a deletion before our place gives `rows_fewer` though nothing was passed over: the sentence of the notice says "may".
- **TIMPVJS06 goes to Opus high.** Its rules now act on each other (three signs in one cursor, an empty answer by our cursor and not Jobber's, the ends of two questions the runner does not end), and 07a and 07b build on them; both high findings were in this logic. Splitting would not help, since the runner takes a source only with `fields`, `users` and `read` together.
  TIMPVJS07a stays on Sonnet medium: one mechanism, every case written out, on code that was reviewed, and this round changes one rule in it and adds a few cases.

## Ninth round: a second reading of the source of TIMPVJS06

Commit e2a4d1278, read and run by an agent that had not seen the work. No high finding. Three medium, one low, four gaps of the tests.

| No. | Result |
| --- | --- |
| 1 medium, a neighbour lost when a row moves | The source cannot see it. TIMPVJS07b corrects the head before reading by time goes in; test and known limit in TIMPVJS08 J6, owner TIMPVW |
| 2 medium, definitions lost between two pages | Repair in TIMPVJS08 J6, connector and source |
| 3 medium, the user's own `status` | Repair in TIMPVJS08 J4 |
| 4 low, two cursors in turn with rows | No repair: the proposed end trusts `totalCount`, and a sum that is too small would cut an honest read. The runner ends it; known limit in J5 |
| 5 and 7, tests | TIMPVJS07b |
| 6 and 8, tests | TIMPVJS08 J6 and J15 |

## One reading of a decision, for the coordinator

"Earlier steps run every test file of the packages they touch": packages/server has 875 test files, more than a third of the suite. TIMPVJS05, which changes shared lists, runs them all once, plus
packages/config, i18n and api-contract. TIMPVJS02, 03, 04 and 06 add files that nothing outside `test/intake/sources` loads (06 also one line in the list of sources), so they run that folder, 06 also `test/connectors`.
