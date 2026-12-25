# TADQS06 · [free] Nothing older than 28 days

- Requirement: Q41.2304. Needs TADQS05. Kind `integrate`: it ends milestone M1. **The run pauses after it**, until TADS is in `main`; your report orders the pause (last item but one of "Done when").

## Outcome

No copy of a profile lives longer than 28 days, in whatever state the row is, whatever key is off, and whichever way the tenant was closed. Where copies stand is one list in one place, so that the planner's tables, which do not exist yet,
are added there later and cannot be forgotten.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3 (T4, T5, "Writing", "Copies of the profile's words"); `autobuild/SPEC.md`, Q41.2304
- the files of TADQS05 in `P`; `packages/server/src/jobs/assistant-files-sweep.ts` (a daily job with the key `core`); `CONNECTION_USE_EXCEPTIONS` in `packages/server/src/connectors/uses.ts`
- `packages/server-admin/src/procedures/tenants.ts` (`tenantsClose`); `packages/server-admin/src/lifecycle/index.ts`, `createExportExpiry` and `DERIVED_TABLES` in `lifecycle/export.ts`; `updateCursor` in `packages/server-admin/src/fleet/cursors.ts`
- `platform_api.billing_advance` in `packages/db/migrations/platform/0644_billing_notices.sql`: it closes a trial without `tenants.close`, and the jobs of a closed tenant never run again
- `packages/server/test/connectors/leak-support.ts` (`tenantRows`, `otherSchemas`, `captureOutput`); `packages/server-admin/test/lifecycle/runners.test.ts`; `docs/HOWTO.md`, "Write a test that runs beside the whole suite"

## Owns

- `packages/server/src/advertising/business-profile/{copies,clean-job,forget,index,jobs,store}.ts`, `packages/server/package.json`
- `packages/server-admin/src/procedures/tenants.ts`, `packages/server-admin/src/lifecycle/{index,export,business-profiles}.ts`
- `packages/server/test/advertising/business-profile/{clean-job,copies,day-29}.test.ts`, `packages/server/test/isolation-jobs/advertising-business-profile.ts`
- `packages/server-admin/test/tenants/close-business-profile.test.ts`, `packages/server-admin/test/lifecycle/business-profiles.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Interfaces and what is settled

- `copies.ts`: `interface ProfileCopy { table: string; forget(tx, before: Date | null): Promise<number> }`; `before` null means everything. `PROFILE_COPIES` holds one entry today, our own row: with a date lines T4 and T5, **in every state**; with null the row is deleted. The
  job, the closing, the hourly part and the test of day 29 go through this list and know no table themselves.
- `COPY_EXCEPTIONS`: `{ table, reason }[]`, empty today. `copies.test.ts` reads every table `tenant.ads_*` from the catalog: each is in `PROFILE_COPIES` or an exception, else it fails with a text that names Q41.2304 point 2. `ads_briefs` and `ads_planner_state` may be exceptions
  only while `advertising/planner/brief-source.ts` does not exist: without the port no word of a profile can get there. The test prints `planner copies: not covered, waits for TADA`. **Say the same in the report; do not say they are covered.**
- `clean-job.ts`: `advertising.business-profile.clean`, daily, queue `bulk`, key `core`, handler with the clock as in TADQS05. One query looks whether something is too old; only then one change by key. No word in audit or event.
  It runs in every billing stage: it wants `account: 'records'` (TADQ-common, "An account that does not pay"). When `defineJob` takes `account`, name it there. Until then nothing is to do: today `run.ts` and `schedules.ts` ask no stage, so the job runs in a `restricted` and a `shut` account.
- `forget.ts`: `forgetBusinessProfile(tenantId, actor)`, `getTenantDb(tenantId, 'admin')`, one transaction, writing nothing when there is nothing. It imports nothing of the connectors or the gate. `P/index.ts` hands it to server-admin as `@erp/server/advertising/business-profile`.
- `tenants.close`: `forget` first, then the status, then `forget` once more. An unknown tenant still answers `NOT_FOUND`; the staff audit row stays one; closing twice works. TADS, TADM and others add to this handler: our two calls stand alone.
- **The hourly part** `lifecycle/business-profiles.ts`, one line in `LIFECYCLE_HOURLY`: for tenants with status `closed`, whichever way they were closed, `forgetBusinessProfile`. In order of id from a cursor of its own (`updateCursor`), at most 200 an hour, one read each when there is
  nothing, stops when `ctx.left()` is under a second, starts over at the end; a tenant that is gone or fails is counted and passed over. It heals a failed second call and a run that wrote late.
- The export of a tenant is kept for 7 days, so facts of day 27 would live to day 34: `ads_business_profiles` joins `DERIVED_TABLES` with that reason, and the list in the export's test grows.
- `readFresh(db, now)` in `store.ts`: facts and candidates only while they are younger than 28 days and not older than the sign-in (C5). TADQS08 and TADQS09 use it.
- The checks of migration 4195 (TADQS04): `ready` needs facts, `choose` candidates without a cursor, `closed` a location, `lost` none; facts stand only with a location, candidates only without one. So a state and what belongs to it change in one `update`, or the write is refused.

## Done when

- the cases of step `TADQS06` run with their ids
- `day-29.test.ts`: a profile with a text of its own in every member, 29 days later (injected clock): no text of it stands in any table of the tenant **or of another schema** (queue, failures), nor in the captured output; in `ready`, `failed`, `choose`, `listing` with a cursor, with the key
  off, and after a run whose write a check constraint refused; on day 27 it is still there, so the test can fail
- a `restricted` and a `shut` account: the clean job, started by its schedule and run by the runner (not by a call of the handler), deletes there too. This test turns red when `main` brings the stages and the job is not named
- closing through `tenants.close` and through `billing_advance`; a reading job that still runs; a row written between the two calls; a second call that throws, healed by the hourly part; a first call that fails leaves the tenant open. **Tenant B with the same `location_id` stays byte for byte**, in
  all of them. The hourly part with 450 closed tenants (a seam for the list) goes on where it stopped
- `node autobuild/steps/tadq-checks.mjs tests TADQS06 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts` and `... tests - packages/server-admin` exit 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS06` exits 0; the report has `Rule 14:`, `Provides:`, `Account: advertising.business-profile.clean records`, `Not covered:` (the planner's tables, database backups)
- the report has this line, word for word up to the last full stop: `Plan changes needed: PAUSE: run "node autobuild/ab.mjs pause waits for TADS in main" now, never "next".` and behind it the corrections of later briefs, or "No corrections."
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- The planner's tables: TADQS09. Copies in database backups: named in the report, settled in the runbook by TADQS14.

## Review

Look for a copy the test does not look at, and for a text of a profile that a failing statement writes into an error. No full run follows before the pause: **if you change a code file, run `full TADQS06` again** and replace the line `Verify: ...` in
`autobuild/reports/TADQS06.md` by the new one.

## For the screens

Your report has one line starting `For the screens:` and going on in the same line: what the screen of the profile must do and which procedures it calls (sign in, choosing among several profiles, the state of the read, when it was last read, what was deleted after 28 days, remove, how to remove the app at Google). Nothing is added to `autobuild/UI_DEFERRED.md`; the tracks TADU1 and TADU2 build the screens. Procedures come in TADQS08: name them as the spec does (Q41.2306). The orchestrator sends these lines to the chain session.
