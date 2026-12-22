# TADPS12a · [after TADS] What the rules would have done; what they decided
Mark: after TADS. It needs of TADS `advertising/index.ts` and the rows that TADPS07c reads.

Requirements: Q41.1328, Q41.1331. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1328 Q41.1331`

## Outcome

Staff can see for a tenant what a rule set would have done day by day, and what was decided and why. The functions other tracks
may use are exported, and no others.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1312, Q41.1328, Q41.1331
- packages/server/src/advertising/policies/{read,decide,rules,store}.ts, packages/server/src/advertising/index.ts
- packages/server/src/index.ts: how TADS's functions leave the package

## Owns

- packages/server/src/advertising/policies/preview.ts, packages/server/test/advertising/policies/preview.test.ts,
  packages/server/test/advertising/policies/exports.test.ts
- added lines: packages/server/src/advertising/index.ts, packages/server/src/index.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/policies/{decide,store}.ts
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `previewRules(db, { days, rules?, now }): Promise<{ days: PreviewDay[] } | { code: 'too_large' }>`: at most 28 days; per account
  and day the decisions as `decideDay` gives them, each day by itself with the figures as they are known now and the budgets of
  today (the answer says so: `basis: 'today'`). Words are not read: `terms` is null. One read-only transaction per account, 5
  seconds in all, then `too_large`.
- `listDecisions(db, { accountId?, cursor })`: rows newest first, 50 a page, a cursor of day and id.
- Exports of Q41.1331, and a test that `paceVerdict` and `decideDay` are not among them.

## Done when

- a preview leaves every table, the queue and the alarms as they were (counted before and after)
- yesterday's preview with the set in use equals what the job stored for a tenant whose budgets did not change since
- an account too large to finish: `too_large` within 6 seconds, with an injected clock
- pages of decisions with rows of one day across a page's end
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/preview.test.ts
  packages/server/test/advertising/policies/exports.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS12a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS12a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Procedures and permissions (TADPS12b).

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
