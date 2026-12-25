STATUS: DONE

The step on the merged tree: `main` cc4631227 (the keeper's batch 5) and, before it, `main` 6eb2b25d1 and track TIMPA's cd799445b. Everything under "Done when" holds. The full `pnpm verify` named below ran before cc4631227 was merged (see "Verify"). This closing pass corrected `docs/BUILD_REPORT.md` and this report, and ran the step's checks 2 to 14; it did not run the first check (the gate does) or the full verify.

## Done when

**`pnpm verify` exits 0:** yes, on the tree with `main` 6eb2b25d1; see "Verify" at the end.

**The commands of points 1 to 3 exit 0; kpi.json and KPI_LOG.md:**

| Command | Run | Result |
| --- | --- | --- |
| `pnpm accept:run --only check:selftest --strict` | second | exit 0 (`pass 19.2 s check:selftest`, 201 fixtures of 38 checks) |
| `node tools/checks/frozen.mjs --reviewed` | second | exit 0 (`frozen ok: 53 frozen files match the manifest and are reviewed`) |
| `node tools/checks/e2e-gate.mjs --reviewed` | second | exit 0 (`e2e-gate ok: 0 recorded exceptions are reviewed`) |
| `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate` | second | exit 0 (KIMP1a holds with TIMPA's rules) |
| `pnpm exec tsx tools/kpi/crm-exports.ts --step TIMPPS10 --gate` | first | exit 0, not repeated |
| `K6_STEP=TIMPPS10 pnpm kpi:k6 --gate` | first | exit 0, not repeated |

`autobuild/kpi.json` has passing KIMP1a and K6; `docs/KPI_LOG.md` has one TIMPPS10 row of each.

**The four documents:** ARCHITECTURE section 29 (second run: the paragraph "Money", the limit on unnamed columns, "Who calls it"), HOWTO "Add a profile of a system's export" (unchanged), BUILD_REPORT "Final build, track TIMPP", still the last section (the row of TIMPPS10, the self-test's rows, the merges, "Deleted files", the imports of `@erp/intake`, K6's age), HUMAN_TODO (unchanged, one line under 12.TIMP-2), and one more DECISIONS line naming 6eb2b25d1 and cd799445b. The check of removed lines now compares with `main` itself, because the merges moved its base; no line of another track is removed.

**Only the track's own files changed, none deleted:** yes (checks 7 and 8 exit 0). The corrected check 7 leaves out c1c5c97ca, the track session's repair of a merge, and proves its outcome instead: `pnpm-workspace.yaml` equals `main`'s, and `.dependency-cruiser.cjs` differs only by the added line `T('intake')`, which came with TIMPA. No file of `main` is deleted.

**Protect lists:** every path of the `protect` lists of all 17 steps exists (995 entries, 0 missing), so 0 closed steps were unprotected.

**The step's checks (`autobuild/plan.json`), run in this closing pass on the tree with cc4631227 and the corrected BUILD_REPORT:**

| Check | What it proves | Result |
| --- | --- | --- |
| 1 | the track's tests and their labels | not run here (the gate runs it); exit 0 with 503 tests in the second run, before cc4631227 |
| 2 | a passing `check:selftest` reading of this track | exit 0 |
| 3 | frozen files and recorded e2e exceptions reviewed | exit 0 (53 files; 0 exceptions) |
| 4 | KIMP1a and K6 at target in `kpi.json` | exit 0 |
| 5 | one TIMPPS10 row of each in `KPI_LOG.md` | exit 0 |
| 6 | no line removed from the shared documents | exit 0 |
| 7 | only the track's own files changed | exit 0 |
| 8 | no file deleted | exit 0 |
| 9 | the TIMPP section of ARCHITECTURE | exit 0 |
| 10 | HOWTO, HUMAN_TODO, BUILD_REPORT (ours last) | exit 0 |
| 11 | `node tools/checks/report.mjs` | exit 0 (`report: ok`) |
| 12, 14 | the words this report must hold, and `Verify: exit 0` | read this report; its words were matched on the draft before it was put in place |
| 13 | typecheck, lint, check after a review that changed code | exit 0 (nothing to run: no review, no changed code) |

ARCHITECTURE section 29 still holds after cc4631227: `packages/server` imports `@erp/intake`, no app or server source names `matchProfile`, `planFromProfile` or `profileSchema`, and there is no `// TIMPP` line.

KIMP1a: all targets met on the merged tree, unread none, no profile missing.

    hubspot: recognised 100 % (10 of 10), wrong 0, rows 100 % (387 of 387), columns 100 % (123 of 123)
    pipedrive: recognised 100 % (5 of 5), wrong 0, rows 100 % (220 of 220), columns 100 % (47 of 47)
    salesforce: recognised 100 % (9 of 9), wrong 0, rows 100 % (259 of 259), columns 100 % (131 of 131)
    zoho-crm: recognised 100 % (7 of 7), wrong 0, rows 100 % (256 of 256), columns 100 % (131 of 131)
    jobber: recognised 100 % (1 of 1), wrong 0, rows 100 % (47 of 47), columns 100 % (30 of 30)
    google-contacts: recognised 100 % (2 of 2), wrong 0, rows 100 % (92 of 92), columns 100 % (106 of 106)
    outlook-contacts: recognised 100 % (5 of 5), wrong 0, rows 100 % (230 of 230), columns 100 % (338 of 338)
    vcard: recognised 100 % (1 of 1), wrong 0, rows 100 % (46 of 46), columns 100 % (20 of 20)
    beside the figures: ids-joined 4, client-rows 2; missing required 82 rows (last_name 46, name 19, stage 4, title 10, body 3)

K6: navigation p95 63.5 ms, shell 321.49 kB gzip (gate 150 ms, 350 kB), read before the last three merges (6eb2b25d1, TIMPA, cc4631227). `autobuild/kpi.json` now holds the later reading that came with `main` (102.9 ms, 331.26 kB), passing. At the track's start the shell was 319.67 kB. Nothing of this track is in it: no file of `apps/` imports `@erp/intake` or `templates/crm/intake`, and the only package that imports `@erp/intake` is `packages/server` (TIMPA), which is not part of the shell.

Deploy: nothing (no variable, start-up check or migration of this track).

## TIMPA's money rules and the six profiles with money columns

Tried with `planFromProfile` on small invented tables (Pipedrive profile, workspace USD), and read in `profile-plan.ts` (`fill`, `proposeUnknown`):

- **Named money columns** are filled by `planFromProfile` itself: the currency column, else the workspace's. TIMPA's header rules do not touch them. A cell marked `€` with no currency column gives the issue `unknown_currency` and no value, so nothing is loaded in the wrong currency.
- **Unknown column with marks in its cells** (`Extra fee` `$12.00`; `Fee` or `Fee EUR` `€12.00`): a new money field with the mark's currency as `fixed`. With `€` that is EUR in a USD workspace, and `open` is empty. The screen must show it to the person.
- **Unknown column of plain numbers with a currency or scale in its header** (`Price EUR`, `Cost (kSEK)`): a new number field, the header as its label; no money, no open item.
- **Unknown column whose header gives a scale or contradicts its cells** (`Cost (kSEK)` with `kr`, `Revenue EUR` with `$`): `column_unmatched`.
- **A header of 10,001 signs:** `column_unmatched`, no field.

## For the chain session:

**Who calls the profiles**
- TIMPS1's `// TIMPP` line is not in the tree (`git grep -n '// TIMPP' -- packages` finds nothing), so the chain session assigns the follow-up: call `matchProfile`, then `planFromProfile`, before `proposePlan`. TIMPA's `proposeWithModel` (`packages/server/src/intake/ai-map.ts`, head comment) expects the profile's plan as `goOn` and its `open` added. That path was not run here.
- `packages/server` reads nothing from `templates/` at run time. `templates/crm/intake/` (`concepts.json`, `profiles/*.json`) has to reach the server, bundled at build time or handed in as data by whoever loads the template; `readIntake` and `targetsOf` are in `tools/seed/` and the server cannot import them as they stand.

**What the plan format cannot say** (rows of the fixtures)
- `missing-required`, a fallback for an empty required field: 82 rows (hubspot 18, pipedrive 8, salesforce 11, zoho-crm 11, jobber 3, google-contacts 8, outlook-contacts 20, vcard 3).
- `row-filter`, a filter of rows: converted leads (9 rows of Salesforce `Lead`), private contacts (6 rows each in `google-contacts-outlook`, `outlook-contacts-en`, `outlook-contacts-sv`). They are marked, not left out.
- `split-parent`, a parent file in several parts: no fixture row; a named limit of HubSpot, Pipedrive, Salesforce and Zoho CRM.
- `ids-joined`, several ids in one cell: 4 rows (2 contacts in each HubSpot export).
- `client-rows`, one client on several rows: 2 rows of Jobber.
- `mixed-ids`, ids of several types whose false `reference_not_found` notices trouble the person: filled cells of Salesforce `Task.WhatId` 41 and `Note.ParentId` 40, Zoho `Tasks.Related To.id` 40 and `Notes.Parent ID` 40.
- `currency`, a missing currency column, amounts taken in the workspace's currency: HubSpot companies (29 rows in each export), Salesforce accounts 43 and leads 43, Zoho accounts 43 and leads 41.
- One table that gives two kinds of record: Jobber `clients` with `Is Company?` yes (2 rows) become contacts.

**Named by earlier reports for others**
- `concepts.json` cannot say: a whole name in one column (a required `last_name` then gets nothing), the name of a sale apart from `Name`, the date of an activity. Also without a concept: done, direction, channel, last message, the author of a note.
- With an override, a choice whose own cell is blank and whose deciding cells match no word is no value and no issue (TIMPPS06).

**Faults for the chain session**
- Old Apple web addresses (`URL:http\://…`, TIMPPS07b.review.md): told, and repaired in the merged reader (`packages/intake-files/src/vcard.ts`). Nothing open.
- Padded or very long headers in `proposePlan` (TIMPPS09b.review.md, told on 24 December): `propose.ts` in the merged tree takes no field from a header over 10,000 signs. Read in the code; nothing open as far as that goes.
- TIMPPS02b reported a TIMPR memory test over its 5 s limit under one full verify; see "Verify" for this run.
- K1's self-test: `docs/acceptance/suites.json` holds `main`'s red reading of 23 December (570 s; the fault `membership` not named by two cases). Not this track's and not run again. In the first run, on the tree before `main` 6eb2b25d1, it passed when run directly (377 s) and timed out under `accept:run` at its limit of 300 s.

**From TIMPPS09a**
- Private columns no profile names become new fields without a question; a check of private words in the rules would be the general answer (HubSpot's export of all properties is the worst case).
- Several addresses in one cell lose both (Jobber, Google). One separator for a multi-choice: Outlook's `Categories` under American settings become one tag.
- An owner written as a name stays open: the format finds a user by e-mail or id only.
- A date column that fits day-month and month-day is asked as `date_order`; common with Zoho and Pipedrive.
- A Swedish HubSpot export is recognised for contacts alone.
- Open point of its review: a Zoho file of users would become contacts. One real backup settles it.

## Money columns:

Six of the eight profiles map an amount; none states a fixed currency code.

| Profile | Table, field | Currency |
| --- | --- | --- |
| hubspot | companies `annual_revenue` | the workspace's |
| hubspot | deals `amount` | column `currency`; without it the workspace's |
| pipedrive | organizations `annual_revenue` | the workspace's |
| pipedrive | deals `amount` | column `deal currency`; without it the workspace's |
| salesforce | accounts, leads `annual_revenue`; opportunities `amount` | column `currencyisocode`; without it the workspace's |
| zoho-crm | accounts, leads `annual_revenue`; deals `amount` | column `currency`; without it the workspace's |
| jobber | clients `account_balance` | the workspace's |
| google-contacts, outlook-contacts, vcard | none | |

A currency written in a header of a named column is not possible: the header must be an alias of the profile. Should a later step let `Price EUR` be a column's currency, it reaches only unknown columns unless `planFromProfile` is changed too.

## Screens owed:

From `docs/design/part-40.md` section 10; none built and no row added to `autobuild/UI_DEFERRED.md`: the source picker and file drop; the mapping view (the system recognised, column, proposed field and currency, examples, change, the left-out tables with their reason); the preview (counts, examples, issues, rows the store would refuse); progress; the report with undo. This track has no procedure for them to call.

## History

**First run:** ended `BLOCKED` (`autobuild/reports/TIMPPS10.first-run.md`): `accept:run --only kpi:k1:selftest` stopped at its limit of 300 s, and three reports of `main` were missing from the branch. Its full `pnpm verify` exited 0 in 1736.8 s, and K1's self-test run directly exited 0. (The orchestrator's note says twice; the first report records one direct run.)

**Second run:** ended `BLOCKED` on check 7 alone, which counted `.dependency-cruiser.cjs` and `pnpm-workspace.yaml` as the track's work. Both came from c1c5c97ca "Merge repair: one entry each in the shared lists", a plain commit on the first-parent line after merging main, TIMPK and TIMPR. The orchestrator corrected the check (b9b57e559); the reviewer judges that correction.

## Deviations

- Points 2 and 3 and K1's self-test were not run again, as the brief's second-run section says.
- A throwaway script in the scratchpad tried the money cases; it is not part of the tree.
- The closing pass followed the orchestrator's message and the brief's "After the second run": no full verify, no first check, no measurement.

Skipped: none.

Use of existing code (rule 14): documents only, nothing was built, nothing searched.

## Verify

**The `Verify: exit 0` below is the second run's, on the tree with `main` 6eb2b25d1 and TIMPA's cd799445b, not on the present tree.** It ran in the background after that run's documents were final. Last lines: `Test Files  2157 passed | 33 skipped (2190)`, `Tests  85184 passed | 62 skipped (85246)`, `verify: ok in 2576.3 s`, `exit 0`. No test of this track's files was skipped or failed; the TIMPR memory test raised no failure.

Since then `main` cc4631227 was merged (4653e7127), and `docs/BUILD_REPORT.md` and this report were corrected. The full verify on that final tree runs in the track's closing and had not run when this was written.

Verify: exit 0
Verify time: 2576 s
