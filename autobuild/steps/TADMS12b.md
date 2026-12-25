# TADMS12b · Alarms, needs and states connected

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1222, Q41.1260. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1222 Q41.1260`.

## Outcome

Every alarm of the advertising server becomes a task for staff, the tenant sees in one place what it must do, and a platform without
an account shows whether it is being prepared.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.6 6.16 8`
- with `req`: Q41.1222, Q41.1260
- `packages/server/src/advertising/core/{alarm,needs}.ts`, the handler of `advertising.status` in
  `packages/server/src/procedures/advertising/core.ts`
- `packages/server/src/advertising/managed/tasks.ts`
- `packages/server/src/jobs/index.ts` (`registerServerJobs`), `packages/server-admin/src/jobs/index.ts` (`registerStaffJobs`): what
  runs at the start of the client app, the worker and the staff app

## Owns

- `packages/server/src/advertising/managed/{connect,states}.ts`
- `packages/server/test/advertising/managed/{connect,states}.test.ts`
- `packages/server/src/advertising/core/needs.ts` (the provider `registerPlatformStates`),
  `packages/server/src/procedures/advertising/core.ts` (it asks both), `packages/server/src/jobs/index.ts`,
  `packages/server-admin/src/jobs/index.ts`, `packages/server/src/index.ts` (one line each)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `connectAdsTasks()` once per process, a second call changes nothing. `setAdsAlarm`: `alarm_<code>` with tenant, platform and ids.
  `setFundsAlarm` is connected in TADM2. A listener that fails is logged by its code and never fails its
  caller.
- An alarm raised a thousand times is one open task with a count.
- `registerNeeds` gets the open tenant tasks as `{ code, platform }`. `registerPlatformStates(provider)` stands beside it in TADS's
  file: `preparing`, `waiting_for_you`, `not_used`, for platforms without an account row only. Together at most two queries
  (Q41.1272).
- **Our company's place** (TADS's `registerOurPlace`, planned in its TADSS07c; the merged code wins): registered here, read from
  the setting `ourAddress`: `<country>-<region>` in the form of ISO 3166-2 for the United States, the country alone elsewhere,
  null while it is not set. A region that is already written as `US-WA` is not doubled.
- **For the customer's overview** (TADU1), `advertising.status` answers our part without a second call: a need has the code, its
  text, the platform and our `accountId`, by which `advertising.details.lookAgain` is called; a platform without an account has
  its state, since when, and the reason in the customer's words. No reason that blames, no staff task.
- **The clock**: the handlers that the second free half gave `new Date()` take `adsNow()` now (`Clock:` in the report of TADMS01).
- The event `advertising.account.changed` of Q41.1222 is sent by TADMS13c, TADMS15b and TADMS23a: read contract section 6, point 6.

## Done when

- `connect.test.ts`: each known alarm code becomes its task; a listener that throws; called twice; the three starts call it once
  each
- `states.test.ts`: each state of a request with what the tenant sees; the number of queries; tenant B sees nothing of A
- `the overview needs no second call`: every member filled for each state of a request
- TADS's tests of `status` pass unchanged; `attacks --step TADMS12b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/connect.test.ts packages/server/test/advertising/managed/states.test.ts
  packages/server/test/advertising/procedures.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS12b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS12b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS12b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- New alarm codes: none.

## Review

By an agent that did not see the work, on Opus at high effort. Raise an alarm inside each kind of process and look for the task.
Look for an alarm that is lost when the platform database is away. A reviewer does not run the full `pnpm verify` (contract section
1).

## From steps that were built before

- TADMS12a (review): an alarm code with a digit is refused by `putAdsTask`; a listener must not fail its caller for it.
