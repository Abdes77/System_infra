# TADSS06 · Schedules with `due`

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1180`

## Outcome

A schedule may name the tenants that are due, so that the watchdog of a thousand tenants costs one question a minute and not a
thousand jobs. Every existing schedule sends exactly the jobs it sent before.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/jobs/src/registry.ts (`ScheduleDef`, `defineSchedule`), packages/jobs/src/schedules.ts (whole),
  packages/jobs/test/schedules.test.ts
- docs/HOWTO.md, "Add a schedule"

## Owns

- packages/jobs/src/registry.ts, src/schedules.ts, src/index.ts (only if a type must be exported),
  packages/jobs/test/schedules-due.test.ts
- docs/HOWTO.md: three lines at the end of "Add a schedule"

## Do not change

- packages/jobs/test/schedules.test.ts and every other test of the package: they prove "unchanged". `packages/db/src/queue.ts`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `defineSchedule({ name, job, everySeconds, due?, dueLimit? })` with `due?: (limit: number, databaseId: string) =>
  Promise<string[]>` (the spec has no `databaseId`): `runSchedules` runs once per queue database, and a claimed hint of another
  database's tenant would be lost. Not a function: refused when it registers. **`dueLimit`** (asked by TADO and TADI; it replaces
  "`dueLimit` is TADI's"): a whole number from 1 to 1,000, default 200, the `limit` that `due` receives; anything else, or
  `dueLimit` without `due`, is refused when it registers.
- `runSchedules`: for a claimed schedule with `due`, ask `due(dueLimit ?? 200, queue.databaseId)` once; keep only ids that are
  uuids, active tenants of this queue's database with the job's feature (`tenant_runtime`, the same `wouldRun`), inside
  `options.tenantIds` when given; each once; at most the limit. **The walk over all tenants (`tenantsOf`) is not made when every
  claimed schedule has `due`**, and is made once, as today, when one has none.
- `due` that throws is logged with the schedule's name and code only (as `logError`), sends nothing for that schedule, and the
  others go on.
- An id that `due` names and that is closed, of another database or without the feature sends nothing and is no error.
- The queue drops a send while a job of the same key runs. Leave that: the table behind `due` keeps the wake-up (TADSS05a: "put
  wakes, begin takes, done moves later"), and the tenant is asked for again 10 minutes later.

## Done when

- `schedules-due.test.ts`: sends to exactly the named tenants; the walk is not made (count the calls of `sweep_tenants`); 201 names
  give 200, with `dueLimit: 1000` 1,001 give 1,000; `dueLimit` 0, 1,001, 1.5 and one without `due` are refused; foreign, closed,
  featureless, malformed and repeated ids; a throw beside a plain schedule; two processes send once per tenant; with `scratchQueue({
  databaseId: 'main' })` and `({ databaseId: 'b' })` each `due` gets the id of its own queue's database, without a `skipIf`: an
  ordinary run knows no database `b`, so the test first sets `<ROLE>_TENANT_DATABASE_URL_B` to the URL of `main` with `vi.stubEnv`
  for `MIGRATOR`, `CLIENT`, `ADMIN` and `DISPATCH`, unless it is set (tried, it works: each queue has its own schema)
- the old file `schedules.test.ts` is untouched (`git diff --exit-code $(git merge-base origin/main HEAD) --
  packages/jobs/test/schedules.test.ts`) and passes in the run of the package (its part for `pnpm test:split` is skipped there, so
  it is not named for `tests`)
- `pnpm test packages/jobs` passes
- `node autobuild/steps/tads-checks.mjs tests packages/jobs/test/schedules-due.test.ts` passes, and so do the other commands of the
  plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS06` (the full `pnpm verify`; contract section 1) ends with
  exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The schedules of advertising and `ads_due_tenants` (TADSS05a, TADSS23).

## Review

By an agent that did not see the work, on Opus at high effort. Read `runSchedules` line by line for a tenant of another database, a
closed tenant and a missing feature. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS06 | second look at the change of `runSchedules` (which tenants get a job) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS06'` |
```
