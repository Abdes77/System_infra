STATUS: BLOCKED

Two "Done when" items do not hold, and neither can be repaired by this step. Everything else is done: the measurements, the four documents and the full verify.

## Blockers

1. **`pnpm accept:run --only kpi:k1:selftest --strict` is red** (exit 1). The runner stopped it at the suite's limit of 300 s (`tools/accept/suites.json`, `"timeout": 300`; reading in `docs/acceptance/suites.json`: `seconds: 300.1, timedOut: true`). No isolation check failed: the same command run directly afterwards, alone, exited 0 after **377 s** (`k1-selftest ok: green without a fault, red for each of the four, and for a job without a case`; no fault: 3026 cases, 0 failed). So on this machine the check needs more than its limit. Recorded as red, as the brief says; no limit raised, no second `accept:run`. Because of it `node tools/checks/report.mjs` exits 1: `suite kpi:k1:selftest result should be "fail" as in suites.json`.
2. **Three files of `main` are missing from this branch.** `autobuild/reports/K1-policy-cases.md`, `autobuild/reports/T15P-merge.review.md` and `autobuild/reports/T15P-startup.review.md` are in `main` 6c663980e (second parent of merge 8b7a7dfc7) and not in the merge or HEAD (`git diff --diff-filter=D --stat origin/main HEAD`: 3 files, 107 deletions). Merged as it is, the pull request would delete them from `main`. The orchestrator's note that `git diff origin/main` shows only this track's files is wrong on this point. Not restored: under `autobuild/` this step writes only its report.

## Done when

- **`pnpm verify` exits 0:** see the last lines of this report.
- **Commands of points 1 to 3 exit 0:** no, one does not.

| Command | Result |
| --- | --- |
| `pnpm accept:run --only check:selftest --strict` | exit 0 (`pass 15.2 s`, `selftest ok: 191 fixtures of 37 checks`) |
| `pnpm accept:run --only kpi:k1:selftest --strict` | **exit 1** (`fail 300.1 s`, timed out) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0 (`frozen ok: 53 frozen files match the manifest and are reviewed`) |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 (`e2e-gate ok: 0 recorded exceptions are reviewed`) |
| `pnpm exec tsx tools/kpi/crm-exports.ts --step TIMPPS10 --gate` | exit 0 |
| `K6_STEP=TIMPPS10 pnpm kpi:k6 --gate` | exit 0 |

- **`autobuild/kpi.json` has passing KIMP1a and K6, `docs/KPI_LOG.md` one TIMPPS10 row of each:** yes (`KIMP1a.pass` true, `K6.pass` true; two rows dated 2026-12-24).
- **The four documents have the sections and the line, no other line removed:** ARCHITECTURE section 29, HOWTO "Add a profile of a system's export" (with "How to correct a name"), BUILD_REPORT "Final build, track TIMPP", one line under 12.TIMP-2 of HUMAN_TODO (placed after that item's "Confirm" line, so the item is not split). Additions only. Three lines in DECISIONS.
- **Only the track's own files changed, none deleted:** no, see blocker 2. The other differences from `main` are the track's code, data, tests and documents and the orchestrator's own files under `autobuild/`.
- **`node tools/checks/report.mjs` exits 0:** no, exit 1, the one line in blocker 1.

KIMP1a: all targets met, unread none, no profile missing.

    hubspot: recognised 100 % (10 of 10), wrong 0, rows 100 % (387 of 387), columns 100 % (123 of 123)
    pipedrive: recognised 100 % (5 of 5), wrong 0, rows 100 % (220 of 220), columns 100 % (47 of 47)
    salesforce: recognised 100 % (9 of 9), wrong 0, rows 100 % (259 of 259), columns 100 % (131 of 131)
    zoho-crm: recognised 100 % (7 of 7), wrong 0, rows 100 % (256 of 256), columns 100 % (131 of 131)
    jobber: recognised 100 % (1 of 1), wrong 0, rows 100 % (47 of 47), columns 100 % (30 of 30)
    google-contacts: recognised 100 % (2 of 2), wrong 0, rows 100 % (92 of 92), columns 100 % (106 of 106)
    outlook-contacts: recognised 100 % (5 of 5), wrong 0, rows 100 % (230 of 230), columns 100 % (338 of 338)
    vcard: recognised 100 % (1 of 1), wrong 0, rows 100 % (46 of 46), columns 100 % (20 of 20)
    beside the figures: ids-joined 4, client-rows 2; missing required 82 rows (last_name 46, name 19, stage 4, title 10, body 3)

K6: navigation p95 63.5 ms, shell 321.49 kB gzip; the gate passes (150 ms, 350 kB). Before this run `kpi.json` had 70.3 ms and 319.91 kB; at the track's start the shell was 319.67 kB, so against "not worse than at the start" it is 1.82 kB larger. Not from this track: `git grep -nE "from ['\"]@erp/intake|intake/profiles|templates/crm/intake" -- apps 'packages/*/src'` finds nothing, and the track's difference from `main` holds no file of `apps/` and, in `packages/`, only `packages/intake`. It comes with merged tracks.

Deploy: nothing (no variable, start-up check or migration).

## For the chain session:

**Before the pull request**
- Restore the three deleted reports from `main` (blocker 2).
- `kpi:k1:selftest` needs about 377 s here and its suite limit is 300 s. Either its limit is raised by whoever owns `tools/accept/suites.json`, or it is read on a faster machine. The acceptance budget is nearly full (DECISIONS, T09F and T13AS10).

**Who calls the profiles**
- TIMPS1's `// TIMPP` line is not in the tree (`git grep -n '// TIMPP' -- packages` finds nothing), so the chain session assigns the follow-up: call `matchProfile`, then `planFromProfile`, before `proposePlan`.
- `packages/server` reads nothing from `templates/` at run time. The files under `templates/crm/intake/` (`concepts.json`, `profiles/*.json`) have to reach the server, either read at build time and bundled or handed in as data by whoever loads the template; `readIntake` and `targetsOf` are in `tools/seed/` and cannot be imported by the server as they stand.

**What the plan format cannot say** (rows of the fixtures)
- A fallback for an empty required field (`missing-required`): 82 rows (hubspot 18, pipedrive 8, salesforce 11, zoho-crm 11, jobber 3, google-contacts 8, outlook-contacts 20, vcard 3).
- A filter of rows: converted leads (9 rows of Salesforce `Lead`), private contacts (6 rows each in `google-contacts-outlook`, `outlook-contacts-en`, `outlook-contacts-sv`). They are marked, not left out.
- A parent file in several parts (`split-parent`): no fixture row; named as a limit for HubSpot, Pipedrive, Salesforce and Zoho CRM.
- Several ids in one cell (`ids-joined`): 4 rows (2 contacts in each HubSpot export).
- One client on several rows (`client-rows`): 2 rows of Jobber.
- Ids of several types whose false `reference_not_found` notices trouble the person (`mixed-ids`): filled cells of Salesforce `Task.WhatId` 41 and `Note.ParentId` 40, Zoho `Tasks.Related To.id` 40 and `Notes.Parent ID` 40.
- A missing currency column (`currency`), amounts taken in the workspace's currency: HubSpot companies (29 rows in each export), Salesforce accounts 43 and leads 43, Zoho accounts 43 and leads 41.
- One table that gives two kinds of record: Jobber `clients` with `Is Company?` yes (2 rows) become contacts.

**Named by earlier reports for others**
- `concepts.json` cannot say: a whole name in one column (a required `last_name` then gets nothing; `proposePlan` could split it with `name_part`), the name of a sale apart from `Name`, the date of an activity. Also without a concept: done, direction, channel, last message, the author of a note.
- With an override, a choice whose own cell is blank and whose deciding cells match no word is no value and no issue (settled in TIMPPS06); the other blank cases are in DECISIONS.

**Faults for the chain session**
- Old Apple web addresses (`URL:http\://…`, TIMPPS07b.review.md): already told, and repaired in the merged reader (`packages/intake-files/src/vcard.ts` reads `\:`). Nothing open.
- Open: `proposePlan` puts a header into the plan as written, whatever its length, and its `fitBytes` then takes fields from the last tables (TIMPPS09b.review.md, from reading the code; told on 24 December).
- TIMPPS02b reported a TIMPR memory test that exceeded its 5 s limit under a full verify; not seen again by this step's report readings.

**From TIMPPS09a**
- Private columns no profile names become new fields without a question; a check of private words in the rules would be the general answer (HubSpot's export of all properties is the worst case).
- One value for a cell: two e-mail addresses in a cell (Jobber, Google) lose both. One separator for a multi-choice: Outlook's `Categories` under American settings become one tag.
- An owner written as a name stays open: the format finds a user by e-mail or id only.
- A date column that fits day-month and month-day is asked as `date_order`; common with Zoho and Pipedrive.
- A Swedish HubSpot export is recognised for contacts alone.
- Open point of its review: a Zoho file of users would become contacts. One real backup settles it.

## Money columns:

Six of the eight profiles map an amount; none states a fixed currency code.

| Profile | Table, field | Currency |
| --- | --- | --- |
| hubspot | companies `annual_revenue` | the workspace's |
| hubspot | deals `amount` | column `currency` (or `valuta`); without it the workspace's |
| pipedrive | organizations `annual_revenue` | the workspace's |
| pipedrive | deals `amount` | column `deal currency`; without it the workspace's |
| salesforce | accounts, leads `annual_revenue`; opportunities `amount` | column `currencyisocode`; without it the workspace's |
| zoho-crm | accounts, leads `annual_revenue`; deals `amount` | column `currency`; without it the workspace's |
| jobber | clients `account_balance` | the workspace's |
| google-contacts, outlook-contacts, vcard | none | |

For track TIMPA: a currency written in a header (`Price EUR`) is not read by any profile today.

## Screens owed:

From `docs/design/part-40.md` section 10; none built and no row added to `autobuild/UI_DEFERRED.md`: the source picker and file drop; the mapping view (the system recognised, column, proposed field, examples, change, the left-out tables with their reason); the preview (counts, examples, issues, rows the store would refuse); progress; the report with undo. This track has no procedure for them to call.

## Deviations

- One extra run of `pnpm kpi:k1:selftest` outside `accept:run`, to tell a time limit from a failing check. It writes no reading; the red reading stands.
- Two throwaway counting scripts in `.tmp/`, removed again, gave the row counts above; they ran while the red `accept:run` was running (light load, no test suite beside it).

Skipped: none.

Use of existing code (rule 14): nothing was built, so nothing was searched.

## Verify

Run once, in the background, after a rebuild of `erp_test`, with the documents as they are handed over; only this report was written after it. Last lines: `Test Files  1935 passed | 28 skipped (1963)`, `Tests  79388 passed | 51 skipped (79439)`, `verify: ok in 1736.8 s`, `exit 0`. No skipped test is in this track's files.

Verify: exit 0
Verify time: 1736.8 s
