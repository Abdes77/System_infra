# TADPS10b · [after TADS] The daily job, its key and its cleaning
Mark: after TADS. It needs of TADS `advertising/jobs.ts`, the schedule member `due` with `ads_due_put`, `ads_due_begin`,
`ads_due_done`, and the daily figures read that gives the hint.

Requirements: Q41.1313, Q41.1324, Q41.1325, Q41.1327, Q41.1329, Q41.1330. Print them: `node autobuild/steps/tadp-checks.mjs req
Q41.1313 Q41.1324 Q41.1325 Q41.1327 Q41.1329 Q41.1330`

## Outcome

Once a day, after its figures are complete, each account of a tenant with the key is decided. Nothing runs for a tenant without
it, and old rows go away in small steps.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1313, Q41.1324, Q41.1325, Q41.1327, Q41.1329, Q41.1330
- packages/server/src/advertising/policies/{store,rules}.ts, packages/server/src/advertising/jobs.ts,
  packages/server/src/advertising/sync/figures.ts, and one job of TADS that uses `due`
- docs/HOWTO.md "Add a job", "Add a schedule", "Do bulk work in slices"
- packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/advertising/policies/job.ts, packages/server/test/advertising/policies/job.test.ts,
  packages/server/test/advertising/policies/kill.test.ts (and its child file)
- one line each: packages/server/src/advertising/jobs.ts, packages/server/src/advertising/sync/figures.ts (`decide` is due after a
  complete daily read)
- packages/server/test/isolation-jobs/advertising-tadp.ts: this job
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/jobs/src/**; more than one line in the files of TADS
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `advertising.decide` waits in an account that does not pay: once `defineJob({ account })` is in main (packages/jobs/src/account.ts,
  board order 684) it names `account: 'waits'`; until then the wanted value stands in the report.
- `advertising.decide`: queue `automation`, feature `advertising.policies` (TADPS06b made it). One job per tenant, accounts one
  after another in order of id, at most 4 seconds before `again`.
- Due, as TADS runs it: `ads_due_begin` is the first act, `ads_due_done` the last, with 26 hours ahead; a tenant without the key
  is moved 26 hours ahead by the schedule's `due` function and gets no job. At most 200 tenants a minute.
- `figures_missing`: due again in one hour, for that day only; no row.
- Rules off (Q41.1329) or the set invalid: nothing is decided, nothing is stored; what was stored before is still handed over only
  as far as Q41.1329 says (cuts and pauses).
- Cleaning (Q41.1327): one slice of 1,000 rows a run, by the index on `(tenant_id, day)`.

## Done when

- the report says for each job of the track in which billing stages it runs (board order 652: in a restricted or shut account no
  tenant job runs unless its name is on the explicit list of `runJob`; `advertising.decide` is not to be on it)
- a child process killed with `SIGKILL` before step 2, between 3 and 4 and in the middle of 4 (started once in `beforeAll`): after
  the repeat each account day has one `_day` row and each change is in the journal once
- a lost hint: decided at the latest 26 hours after the last run
- the tenant without the key: no job, no row; the key switched off between two accounts: the second is not decided
- 3 accounts, one with a broken figure: the others are decided
- rows of 90 days and 25 months: exactly the older ones go
- the case of the job in `isolation-jobs`
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/job.test.ts
  packages/server/test/advertising/policies/kill.test.ts packages/jobs/test/schedules.test.ts
  packages/server/test/isolation/jobs.test.ts` passes, and so do `pnpm test packages/jobs`, `node autobuild/steps/tadp-checks.mjs
  proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS10b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS10b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Reading words (TADPS11b). Staff.

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
