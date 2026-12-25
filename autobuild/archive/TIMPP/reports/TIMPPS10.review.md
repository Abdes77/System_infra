# Review of TIMPPS10 · Acceptance run and documents

Three wrong statements in the shared documents were corrected. No code, test, check or measurement was changed. The full `pnpm verify` has **not** run on the present tree (see "Verify").

## Found and changed

1. **Medium: `docs/ARCHITECTURE.md`, section 29, "Money".** It said that an unknown column with currency marks in its cells always becomes a money field with the mark's own currency as `fixed`. That holds only in a table without a currency column. In a table that has the profile's currency column (the sales of HubSpot, Pipedrive, Salesforce and Zoho CRM), the new field reads its currency from that column: `€12.00` in a SEK row is `unknown_currency` and not loaded, and nothing is open. `Fee EUR` in such a table is `column_unmatched` once the table holds another code. Whoever builds the screen would have planned for the wrong case. Corrected from my own runs of `planFromProfile` and `applyPlan`, with and without the column, and from `currencyOf` in `propose.ts`. Two facts added: a row with an empty currency cell takes the workspace's currency without an issue, and `Price EUR` becomes a text, not a number, when its cells are all whole numbers.
2. **Low: `docs/HOWTO.md`, "Add a profile of a system's export".** It said "no code changes". A field the template lacks must stand in `tools/seed/crm-new-fields.ts`, or `crm-exports.test.ts` and `profileIssues` refuse the fixture and the profile. Added to the introduction and to step 3.
3. **Low: `docs/BUILD_REPORT.md`, "Not verified".** "Private and bookkeeping columns of every profile" come from memory: not so for Jobber, Outlook and the vCard, whose README rows all name a note. Corrected.

## Wrong in the builder's report, not changed there

`autobuild/reports/TIMPPS10.md` is the builder's. Its part "TIMPA's money rules" has fault 1 too: the two lines on an unknown column with marks, and on `Price EUR` as a number, hold only as section 29 now says. The chain session should take the money rules from section 29.

## The corrected check 7 ("changed outside the track's files")

**The correction is right.** c1c5c97ca changes only `.dependency-cruiser.cjs` (4 lines removed) and `pnpm-workspace.yaml` (1 line added), and it is a repair of a merge. The new proof is stronger than the old exemption would be: the first file may differ from `main` only by `T('intake')`, the second not at all. Both hold.

Two limits of the check, neither a fault of this tree:

- It uses `--no-merges`, so it does not see what was edited inside a merge commit. I compared the result instead. Every file outside the track's list that differs from `main` cc4631227 is either identical to TIMPA's cd799445b or, for the files both sides changed, holds TIMPA's added entries on top of `main`'s. No file of `main` is deleted.
- It demands TIMPA's line as a difference from `main`. Once TIMPA is in `main` and `main` is merged here, that difference is gone and the check goes red without a fault.

## Ran

- All 14 checks of the step after my edits: exit 0, among them 503 tests with every label counted.
- `node tools/verify.mjs --only check`, `--only lint`, `--only typecheck`: exit 0. `pnpm check:selftest` directly: 201 fixtures of 38 checks.
- `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate`: exit 0; every figure equals the tables in BUILD_REPORT and the report.
- Four faults put into the code one at a time and taken out again (workspace currency fixed to USD; the currency column not handed to the rules; the currency column ignored; a tie between two profiles accepted). The track's tests went red for each.
- Money cases on invented Pipedrive tables, and the counts of `mixed-ids`, `currency`, `row-filter`, `ids-joined`, `client-rows` and `missing-required` recounted from the fixtures: all as reported.
- The `protect` lists: 995 entries of 17 steps, each matches at least one file.

## Read

- `profile-plan.ts` (most of it), the end of `profile-match.ts`, `currencyOf` in `propose.ts`, `template-intake.ts`, `crm-exports-run.ts`, parts of `crm-profiles.test.ts`, `profile-issues.ts`, the head of `ai-map.ts`, and the sections of this track in the shared documents.
- Callers: `matchProfile`, `planFromProfile` and `profileSchema` are used only in `packages/intake` and `tools/`. No app names `@erp/intake`; of the packages only `packages/server` imports it (TIMPA). There is no `// TIMPP` line.
- The step's own commits change documents, readings and files under `autobuild/` only. The other changes in the range I was given came with the merges of `main` and TIMPA; I did not review them as such.

Frozen contract files: the step's own commits change none, and the branch has no difference from `main` in any. The range given to me holds five that came with `main`: `docs/contracts/permissions.md`, `docs/contracts/records.md`, `docs/contracts/tenancy.md`, `packages/db/test/contract/client-role.allow.json`, `packages/db/test/contract/sql-isolation.test.ts`.

`THIRD_PARTY.md`: the step copied nothing.

## Verify

`Verify: exit 0` in the builder's report is the second run's, on the tree before `main` cc4631227, and the report says so. I did not run the full verify: `TIMPP-DETAILS.md` A forbids it to the reviewer, and the brief leaves it to the closing. Until it has run there, "`pnpm verify` exits 0" is unproven for the final tree. K6's TIMPPS10 row is likewise from before the last three merges.
