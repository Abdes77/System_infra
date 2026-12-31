# TS9CS09 · Independent review of the whole track

## Outcome

An agent that did not see the work has read the whole change of this track as an attacker and as a person whose report is wrong, repaired what it found, and
written down what it could not check. This is the review `docs/REQUIREMENTS.md` section 12 asks for: the track changes what a person gets from stored totals (two keys), the handle an export reads
through, and what staff may ask.

## Read

- autobuild/steps/TS9C-common.md; autobuild/SPEC.md, "Requirements"
- the diff of the track's product code, without what came from main: `git fetch origin main`, then `git diff $(git merge-base HEAD origin/main) HEAD -- packages tools apps docs/contracts docs/THREAT_MODEL.md`. Not by commit messages: the commits named `TS9C: ...` changed code and tests too
- `grep -n 'TS9C-' autobuild/FINDINGS.md` (what earlier readings of this track found and left)
- docs/contracts/permissions.md §3, §5.2 and §6; docs/contracts/tenancy.md §4.1; docs/contracts/records.md §6.7
- the `Deviations:` of autobuild/reports/TS9CS01.md to TS9CS08.md, their `.review.md` and `.fable.review.md`

## Owns

- any file of the track, only to repair a finding, each with a test; docs/DECISIONS.md (added lines)

## Do not change

- contract tests, limits, `minPassed`, another track's behaviour

## Attack, and say for each what you did and saw

1. **The wrong policy.** Does all code that reads a policy directly get the effective one (the CSV columns `MemberAccess.policy`; `buildPrint` and its loader in an export the `policy` of `exportAccess`)? Does the option `rollups` of `exportAccess` reach only `exportReport`, and do both of its stores count exportable records only? Is there a way in which `storeDeps` (the CSV export) differs from what `store` was built with (hidden and computed fields, a preview, a member who lost a role)? Does anything but `exportReport` and the CSV export build a store on a reporting handle?
2. **Another tenant.** Pools, the reporting handle's tenant setting, stored rows of a tenant with the same type ids and definition hash, the job with another tenant's output id.
3. **Two keys.** A hidden or unknown second key, a second key that is a dimension only because of another role's rule, equal keys, null keys, the limit of pairs, a time zone with half hours, a rollup switched off between plan and answer.
4. **Time.** "Figures as of" and "Data as of" never say a later time than the data has: a copy that is behind, a fall-back in the middle of an export, a copy still preparing, a block that mixes stored and live results. TS9B refused stored totals on a reporting handle (`!readsCopy(ctx)` in packages/records/src/store/index.ts) and TS9CS05b lifted that: is every reason it had covered now (`computedAt` against `tx.asOf`, the age of the last pass, the kept readiness of computed fields, the totals memory)?
5. **Writes** through a reporting handle; an export that fails because the copy fails.
6. **Staff.** What `reporting.status` tells about hosts, tenants or errors; who may call it.
7. **Starting.** No new variable, check or import that can stop a hosted app from starting.
8. **Honest tests.** Could the matrix and the store tests pass with everything answered live? Is a test weaker than before this track (`git log -p` of changed existing tests)? A second implementation of something that existed? `memory-separate` in packages/records/test/rollup/store-answer.test.ts was put together by hand in the merge of main (362b85f53).
9. **Two builds side by side (TS9CS05c).** A file mixed from both; a notice, `asOf` or `computedAt` of one build in the other's file; what both share in the process (the totals memory, the kept readiness, the kept roles) giving the copy's build a figure newer than its `asOf`; an unhandled rejection or a timer left; the entry of a read given up that never goes, or that hits another tenant; the places of the cap; `TenantBusyError` as an empty table; an export without a copy that gets less time; the CSV export through the changed `trackingAsOf`; rights changed within the lag (`replica-rights:`).

**Known already, repair it first** (review of TS9CS05e, finding 2, by reading): when the copy's build met the work limit and the second build ends with a definite error of its own (`report_too_large`), `firstWhole` in packages/server/src/reports/export.ts throws the `TenantBusyError` of the copy. The job runner tries that again without using an attempt (packages/jobs/src/run.ts), so an export that is really too large runs again for up to a day. The second build has the last word, as TS9CS05c had it: its own error is the export's error unless that build met the work limit itself; the refusal of the copy's build is thrown only when the second gave no error of its own. No file with an empty table may come of it (`copy-cap:` and `copy-cap-other:` stay as they are; a case that pins the present order may change, with the reason in the report). Test `copy-cap-last-word:` in packages/server/test/reports/export-reporting.test.ts, red first; and correct the lines on this in docs/DECISIONS.md by an added line.

## Done when

- each finding is in the report with its weight, the repair and the test, or why it stays open; a finding of weight high is repaired
- `pnpm test:rollups`, `pnpm test:replica`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass. If the sandbox refuses the standby (`test:replica` exits 3): the line `TS9CS09: the local standby could not run in this sandbox` in docs/DECISIONS.md, and it stands under `Not checked:`
- `pnpm test packages/print packages/server/test/reports packages/server/test/totals packages/server/test/csv packages/server-admin/test/reporting-status.test.ts tools/kpi/test` passes
- `node tools/checks/frozen.mjs`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Findings:`, `Duplicates:`, `Not checked:`, `Changed code:` (files, or none), and after a change of code the line `Verify: exit 0` of a full run

## Out of scope

- New features, taste, documents.

## For the reviewer

This step may have changed isolation or permission code that no second agent has seen. Read its repairs as new code: `Changed code:` in the report and the step's diff. Name each changed frozen file by its full path (the record line needs your report). When the report says `Changed code: none`, check that each answer under `Findings:` holds in the code, and stop. If **you** change code: run the full `pnpm verify` as the common file shows, and put the line `Verify: exit 0` and the files into autobuild/reports/TS9CS09.review.md.
