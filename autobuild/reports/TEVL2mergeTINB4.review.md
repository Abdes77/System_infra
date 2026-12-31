VERDICT: CHANGES

Subject: merge commit 898e111fc (parents c2ed06c0a TEVL2 with main b069e2035, and 7c77e4878 TINB4; base d156b873f).
The resolution and the files git merged by itself are right. One fault lies between main's newer code and TINB4.

How it was checked: read from commits. No test, typecheck, build, server or database command was run, so "goes red"
below is derived from the code, not observed. The only tool run was a biome lint over TINB4's changed files, on an
extract in the scratchpad. Nothing in the repository was changed.

## Points

### 1. MUST - TINB4's new lead fields `status` and `address` collide with main's CRM import profiles
- TINB4 adds `status` (choice, required, default "new") and `address` (text) in `templates/crm/objects/lead.json`.
- Main (track TIMPPS, after d156b873f) adds the same keys to `lead` as NEW fields:
  `tools/seed/crm-new-fields.ts` (`lead: { status: 'choice', address: 'longText', ... }`), and the `leads` tables of
  `templates/crm/intake/profiles/hubspot.json` (status), `salesforce.json` and `zoho-crm.json` (status and address).
- `packages/intake/src/plan.ts:469-472` gives the error `duplicate_target` for a new field whose key the type has.
- Derived effect on tests that `pnpm test` collects (`tools/`):
  - `tools/seed/crm-profiles.test.ts:322-323`, `static: hubspot`, `static: salesforce`, `static: zoho-crm`:
    `profileIssues` is no longer `[]` (5 lines: hubspot 1, salesforce 2, zoho-crm 2).
  - `tools/seed/crm-exports.test.ts:562` on, the fixture checks of hubspot-sv, salesforce and zoho-crm (`rowFaults`, from line 385):
    4 lead rows have no status, but expect `missingRequired: []` (hubspot-sv leads 13 and 31, Salesforce Lead 5, Zoho
    Leads_001 39). In hubspot-sv 9 rows expect the new option "New" and 5 "Qualified", which are now template options.
- Derived effect on a plan (`packages/intake/src/profile-plan.ts:425`, `placeNew`):
  - the vendor's status goes into TINB4's own `status`, with new options such as "Closed - Converted", and a second
    "New" and "Qualified" beside the built-in ones. The inbox reads and writes that field
    (`packages/server/src/inbox/leads/write.ts:317`, `valuesFor`) and knows only its own options;
  - `address` has another type (text, not longText), so the import makes a second field `address_2`. The five address
    columns of the Salesforce and of the Zoho lead table then count as wrong: about 5 of 229 and 5 of 200 columns, so
    the 95 % target alone probably does not show it.
- No server or app code calls `planFromProfile` yet, so no customer import is affected today.
- To decide by the builder: which existing option each vendor status word means (or a separate key for the vendor's
  status), and `address` as the template's field; then NEW_FIELDS, the three profiles, `templates/crm/intake/README.md`
  and the expected fixture rows follow. The checks must not be loosened.
- Proof: `pnpm test tools/seed/crm-profiles.test.ts tools/seed/crm-exports.test.ts tools/seed/crm-exports-run.test.ts`,
  plus a new case: a HubSpot lead "New" gets `optionId: "new"`, and a Salesforce lead address fills `address`.

### 2. SHOULD - a required field with a default counts as missing in an import
- `tools/seed/template-intake.ts:156` passes on `required` and nothing about the default. `lead.status` is, by TINB4's
  own note (docs/DECISIONS.md:6936), the first template field with both; there TINB4 had to repair the same gap in
  `dryCheck` of `records.importCsv`.
- An imported lead without a status is therefore reported in `missingRequired` ("rows the store would refuse",
  `tools/seed/crm-exports-score.ts:61`), although the store fills in "new".
- Proof: a case in `tools/seed/template-intake.test.ts`: `fieldOf('lead', 'status')` is not required for an import (or
  says that it has a default), while `deal.stage` stays required. Settle it together with point 1.

### 3. SHOULD - a stale comment that step TEVL2S06 does not name
- `packages/server/test/inbox-eval/scenarios.ts:16-17` says the first message after hours is answered without the model.
  TINB4's `decideTurn` now asks the model after hours, to find an emergency. The scenarios themselves stay valid.
- Proof: none needed (comment only). Add it to S06, whose brief does cover `bot.ts` and `bot.test.ts`.

### 4. SHOULD - K1 is close to its time limit
- `autobuild/FINDINGS.md:488` and `:490` record 226 to 231 s for `pnpm kpi:k1 --gate` on TINB4's branch before this
  merge; the suite's limit is 240 s (`tools/accept/suites.json:109`). `:439` has 7 min 42 s on another container with
  main's newer code (3,634 cases). This merge brings the cases of both sides together. Not measured here.
- Proof: time `pnpm kpi:k1 --gate` once on the merged tree.

## Known and accepted, not a fault of the merge
- `packages/server/test/inbox-eval/bot.test.ts`: the limit case (line 427) and the after-hours case (line 523) are
  expected red. The commit message says so, and `autobuild/steps/TEVL2S06.md:81-88,105` covers both.

## Checked, no fault found
1. Resolution
   - THIRD_PARTY.md, FINDINGS.md, KPI_LOG.md, OPEN_QUESTIONS.md: a count of every line gives exactly both sides'
     additions. DECISIONS.md has one line more, the merge's own note. This proves the content, not the order.
   - `packages/db/test/tenant-tables.test.ts`: the counts equal the merged manifest (133 tables: 65 keep, 58 restore,
     5 transient, 3 guard, 2 counter), each with a row factory. Nothing loosened.
   - `packages/api-contract/test/contract.test.ts`: the title names both sides' additions; its 94 feature keys equal
     `features.ts` in the same order.
   - Left out besides the run files you listed: only TINB4's values in `autobuild/kpi.json` (the first parent's file was
     kept). It is a measurement file; no action needed.
2. Merged by git: feature keys, db contract, tenant schema and tables, client role extras, row factories, record store
   exports, inbox binding, notification kinds, English catalog, OpenAPI file, isolation inputs and world, reply test keep
   both sides. Migrations 3630 to 3634 are additive, protect their three new tables and collide with no number. Main
   changed nothing under `packages/server/src/inbox/**`: the reply turn is TINB4's. The frozen contract manifest was not
   changed by TINB4.
3. Main's newer code: job registry, stored totals, `checkWrite` of AI proposals, lifecycle export and removed exports
   hold with TINB4's changes. The lint found no floating promise in the 107 files checked;
   `packages/permissions/test/matrix/part-36.test.ts` was not in the extract and was not linted. One unused import from
   TINB4 itself is a warning: `packages/server/src/inbox/leads/match.ts:38` (`provenMailSql`).
