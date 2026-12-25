STATUS: DONE

The run (`tools/seed/crm-exports-run.ts`) and the command (`tools/kpi/crm-exports.ts`) are there, each with its tests. No profile exists yet, so KIMP1a reads 0 and its gate fails, as the brief expects.

## Done when

1. Typecheck, lint and check pass; no full verify was run (the brief asks for none).
   - `node tools/verify.mjs --only typecheck`: `verify: ok`, exit 0
   - `node tools/verify.mjs --only lint`: `No fixes applied`, `verify: ok`, exit 0
   - `node tools/verify.mjs --only check`: `selftest ok: 203 fixtures of 37 checks`, `verify: ok`, exit 0
   - `tools/` is outside `pnpm typecheck`; the step's own `tsc` check over the four new files (check 5) exits 0.

2. `crm-exports-run.test.ts` passes with `1a read: hubspot-en` and 10 `wiring:` tests; the tests of the scorer, the fixtures and `packages/intake/test/profile*` pass unchanged (no case was added). Check 4 of the step, over all of them and the command's test: `169 tests, every label counted`, exit 0.

3. `tools/kpi/test/crm-exports.test.ts` passes: 4 `print:`, 2 `write:` (into a temporary root), 7 `gate:` (each of the four figures missed once, an unread file, a missing profile, and one pass), 1 `flags:`.

4. `pnpm exec tsx tools/kpi/crm-exports.ts --print` exits 0; with `--gate` it exits 1.

Checks 6 to 10 of the step exit 0 as well. Check 11 reads this report, so it was not run after writing it.

The titles that wait for a profile (`1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out:`) do not run yet. They were tried once with the small profile of the test put in `templates/crm/intake/profiles/hubspot.json` for a moment (removed again): all five appeared; plan and left out passed; the three figures failed as they should, since that profile knows neither tasks nor most columns (recognised 80 %, rows 76.3 %, columns 46.2 %).

KIMP1a: the output of `--print` as it is now

```
hubspot: recognised 0 % (0 of 5), wrong 0, rows 0 % (0 of 173), columns 0 % (0 of 53): missed
  limits: ids-joined 2
  missing required: 8 rows (last_name 3, name 2, stage 1, title 2)
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Record ID" (sourceId), row 1: expected "60211734051", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "City" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Company name" (company_name), row 1: expected "Brindlefax Joinery", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Contact owner" (owner), row 1: expected {"user":{"by":"email","key":"ingrid.vale@northfold.example"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Country/Region" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Email" (email), row 1: expected "asa.nordahl@brindlefaxjoinery.example", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "First name" (first_name), row 1: expected "Åsa", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Job title" (job_title), row 1: expected "Head of Purchasing", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Last contacted" (last_contacted), row 1: expected "2025-01-14T14:12:00.000Z", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Last name" (last_name), row 1: expected "Nordahl", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Lifecycle stage" (lifecycle_stage), row 1: expected {"option":{"newOption":"Lead"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Mobile phone number" (mobile_phone), row 1: expected nothing, got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Phone number" (phone), row 1: expected "+12125550100", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Postal code" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "State/Region" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Street address" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-contacts-2025-03-14 "Associated Company IDs" (company), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-companies-2025-03-14","key":"18844120907"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Record ID" (sourceId), row 1: expected "18844120907", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "City" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Company name" (name), row 1: expected "Brindlefax Joinery", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Company owner" (owner), row 1: expected {"user":{"by":"email","key":"marcus.tell@northfold.example"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Country/Region" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Industry" (industry), row 1: expected {"option":{"newOption":"Construction"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Number of employees" (employees), row 1: expected 1221, got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Phone number" (phone), row 1: expected "+14155550100", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Postal code" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "State/Region" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Street address" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Street address 2" (address), row 1: expected "138 Larkspur Lane, Austin, TX, 78701, United States", got no row
  wrong column hubspot-en hubspot-crm-exports-all-companies-2025-03-14 "Website URL" (website), row 1: expected "https://www.brindlefaxjoinery.example", got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Record ID" (sourceId), row 1: expected "29120348116", got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Amount" (amount), row 1: expected {"amount":1580000,"currency":"USD"}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Close date" (expected_close), row 1: expected nothing, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Closed lost reason" (lost_reason), row 1: expected nothing, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Currency" (currency), row 1: expected nothing, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Deal description" (description), row 1: expected "Wants the work done before the summer holidays.", got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Deal name" (name), row 1: expected "New kitchen, Brindlefax Joinery", got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Deal owner" (owner), row 1: expected {"user":{"by":"email","key":"ingrid.vale@northfold.example"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Deal stage" (stage), row 1: expected {"option":{"newOption":"Decision maker bought-in"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Pipeline" (pipeline), row 1: expected {"option":{"newOption":"Sales Pipeline"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Associated Company IDs" (company), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-companies-2025-03-14","key":"18844120907"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-deals-2025-03-14 "Associated Contact IDs" (contact), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-contacts-2025-03-14","key":"60211734051"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Record ID" (sourceId), row 1: expected "74471092833", got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Assigned to" (assignee), row 1: expected {"user":{"by":"email","key":"sanna.ohrn@northfold.example"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Due date" (due), row 1: expected "2025-02-09", got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Priority" (priority), row 1: expected {"option":{"optionId":"high"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Task notes" (description), row 1: expected "Said \"yes, but not this month\"; try again later.", got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Task status" (done), row 1: expected true, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Task title" (title), row 1: expected "Call about the dates", got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Task type" (activity_type), row 1: expected {"option":{"newOption":"Call"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Associated Company IDs" (company), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-companies-2025-03-14","key":"18844120907"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Associated Contact IDs" (contact), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-contacts-2025-03-14","key":"60211734051"}}, got no row
  wrong column hubspot-en hubspot-crm-exports-all-tasks-2025-03-14 "Associated Deal IDs" (deal), row 1: expected {"reference":{"object":"hubspot-crm-exports-all-deals-2025-03-14","key":"29120348116"}}, got no row
all: recognised 0 % (0 of 5), wrong 0, rows 0 % (0 of 173), columns 0 % (0 of 53): missed
  limits: ids-joined 2
  missing required: 8 rows (last_name 3, name 2, stage 1, title 2)
unread: none
no profile: hubspot-en
READINGS {"hubspot":{"recognised":0,"wrong":0,"rows":0,"columns":0},"all":{"recognised":0,"wrong":0,"rows":0,"columns":0},"unread":[],"noProfile":["hubspot-en"]}
```

Repaired: none. `profile-plan.ts` is unchanged. The run showed no fault there, with a small profile over `hubspot-en` only; the real profiles will ask more of it.

Fixture findings: none

Deviations:
- `crm-exports-run.ts` exports more than `runExport`: `readExport` and `planExport` (its first two parts), `mappedOf`, `crmProfiles` and `crmTargets`. An `ExportRun` holds neither the tables nor the plan, which `1a read:`, `1a plan:` and `left out:` have to look at.
- A file that cannot be read makes `runExport` reject with export, file and the reader's code, so the command then stops with exit 1 and prints no figures. The brief says "an exception"; this is the reading chosen.
- The figures shown and written are per cent, rounded down to one decimal. The scorer's own shares decide whether a target is met.
- These choices, and that an export no profile recognises gets no plan from the rules, are in `docs/DECISIONS.md` (4 lines).

Existing code (rule 14): nothing was searched. The step is wiring of `@erp/intake`, `@erp/intake-files`, the scorer and the KPI writer; `logRow`, `writeReading` and `gateExit` are reused.

UI deferred: none

Skipped: none

Plan changes needed:
- TIMPPS06, "Done when": it says the zips of Salesforce and Zoho CRM are unread and go in by the generator's tables. A small zip and a vCard given to `readSource` today were both read. So `1a read: salesforce` and `1a read: zoho-crm` will appear as soon as TIMPPS04c adds the exports, and must pass then.
- TIMPPS04c and TIMPPS07a: for the same reason `1a read:` comes for the zips too, not only for the CSV exports they count. A table name in a zip is the entry's path without extension (`a/Lead.csv` gave `a/Lead`), so the fixtures must name their tables that way.
- TIMPPS08b: the wait for TIMPRS06 is over, and its sentence that the two zips went in by the generator's tables will not be true.
