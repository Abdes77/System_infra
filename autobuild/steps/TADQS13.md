# TADQS13 · Repairs of the Fable review

- Needs TADQS12: its report `autobuild/reports/TADQS12.md` is the list of work.
- With `Findings: none` this step is not issued: the orchestrator takes it out of the plan (`replan`, TADQS14 then depends on TADQS12) with a line in `docs/DECISIONS.md`. The full run of TADQS15 also covers what TADQS11's reviewer changed.

## Outcome

Each finding is closed at its cause, with a test that was red before, or refused with a reason somebody can check.

## Read

- `autobuild/reports/TADQS12.md`; `autobuild/steps/TADQ-common.md`; the files each finding names; `autobuild/SPEC.md`, the requirement it touches

## Owns

- `packages/server/src/advertising/business-profile/**`, `packages/server/test/advertising/business-profile/*.ts`
- `packages/server/src/connectors/**`, `packages/server/test/connectors/**`
- `packages/server/src/procedures/{connections,advertising/business-profile}.ts`, `packages/server-admin/src/procedures/{tenants,advertising/business-profile}.ts`
- `packages/server/src/jobs/connections-oauth-refresh.ts`
- `packages/server/test/isolation/ads-business-profile.test.ts`, `packages/server/test/isolation-inputs/advertising-business-profile.ts`
- `packages/server-admin/src/lifecycle/business-profiles.ts`, `packages/server-admin/test/lifecycle/business-profiles.test.ts`
- `packages/server-admin/test/tenants/close-business-profile.test.ts`, `packages/server-admin/test/advertising/business-profile.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`; migration 4195 once it is on `origin` (a wrong check there: report it as `STATUS: BLOCKED` with the exact change)

## Done when

- the report has for each finding a line `Finding <n>: closed: <test file, title>` or `Finding <n>: refused: <reason>`; a finding marked high is never refused
- each new test was run against the code before the repair and failed (say how you did it)
- when every finding is refused, the report has the line `Nothing to change: <why>`
- `node autobuild/steps/tadq-checks.mjs tests all packages/server/test/advertising/business-profile packages/server/test/connectors packages/server/test/workflows` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS13` exits 0; the report has `Rule 14:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Improvements nobody asked for.

## Review

Read the findings and the diff only. Is the cause closed, or just the example the finding gave?
