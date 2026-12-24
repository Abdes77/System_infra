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

## One reading of a decision, for the coordinator

"Earlier steps run every test file of the packages they touch": packages/server has 875 test files, more than a third of the suite. TIMPVJS05, which changes shared lists, runs them all once, plus
packages/config, i18n and api-contract. TIMPVJS02, 03, 04 and 06 add files that nothing outside `test/intake/sources` loads (06 also one line in the list of sources), so they run that folder, 06 also `test/connectors`.
