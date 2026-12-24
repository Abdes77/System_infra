# TS7BS16c · North America stays closed, and one bad credential costs one database

**Needs `main` (4f3f199ba) merged into this branch.** First run
`ls autobuild/reports/TS7B-merge-main-1.md autobuild/specs/TS7B-JOIN.md packages/db/src/region-sweep.ts packages/db/src/reporting.ts tools/regions/set.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. This brief was written against the branch before that merge; where the merged code differs, the code wins and the difference goes under "Deviations".
**Track TS6B is not in this branch and is not waited for**: it lands after this track and joins the two by autobuild/specs/TS7B-JOIN.md. This is the last step of the track that changes product code before the security review.

**The work of an earlier attempt is finished and only has to be put back.** Its gate failed on a wrong check in the plan (it looked for two of the four names of `OPENING_WAITS_FOR`; corrected). First: `git apply --exclude=docs/DECISIONS.md --exclude=autobuild/kpi.json autobuild/failed/TS7BS16c.patch` (its lines in docs/DECISIONS.md are in the file already; look with `grep -n "TS7BS16c" docs/DECISIONS.md`). Do not build it again: compare it with this brief, repair what is missing, run **every** command of "Done when" and one full `pnpm verify`, and write the report. In the report `Verify: exit 0 in <seconds> s` begins its line, with no space before it.

## Outcome

- North America cannot be opened by mistake: a freshly migrated platform database has it closed, a signup and a staff creation for it are refused there, and the operator's command does not open it on a hosted platform database until the tracks it needs have landed (decision of chain A, 23 December 2026).
- In a region with several databases one sealed credential that does not open costs that database alone (review of TS7BS13, "Left as it is").
- docs/HOWTO.md tells another track what a new open webhook route and a new loop over tenants or databases must do.

## Read

- tools/regions/set.mjs and tools/regions/test/set.test.ts; packages/server/src/regions/offered.ts; packages/db/migrations/platform/3110_regions.sql (its seeded rows)
- packages/server/test/signup/region.test.ts lines 1 to 150 and packages/server-admin/test/tenants/region.test.ts lines 1 to 110 (set-up of a file with a platform database of its own); packages/db/test/regions/scratch.ts
- packages/db/src/region-sweep.ts, registry.ts (`credentialOf`, `tenantDatabaseIds`), seal.ts (`SealError`), role-safety.ts (`checkClient`); packages/db/test/regions/role-safety.test.ts, packages/server/test/regions/database-loops.test.ts lines 110 to 300
- packages/db/src/tenant-db.ts (`assertServedRegion`, `copyRouteOf`), reporting.ts (`reportingRoute`); autobuild/reports/TS7B-merge-main-1.md where it speaks of the guard
- docs/HOWTO.md "Put the route limiter in front of a new open route" and "Add a schedule"; `DELIVERIES` in packages/server/test/isolation/regions.test.ts; tools/checks/region-sweeps.mjs lines 1 to 40

## Owns

- tools/regions/set.mjs and its test; packages/db/src/region-sweep.ts, packages/db/src/registry.ts, their tests packages/db/test/regions/{role-safety,local-databases,guard}.test.ts and packages/server/test/regions/database-loops.test.ts; packages/server/test/regions/closed.test.ts and packages/server-admin/test/tenants/region-closed.test.ts (new)
- for item 3 only when its case fails: packages/db/src/tenant-db.ts, `copyRouteOf`
- docs/HOWTO.md and docs/DECISIONS.md (added lines only)

## Do not change

- every migration; packages/*/test/contract/**, docs/contracts/**; the local target `regions` (tools/db/regions-target.mjs, `pnpm dev:stack --regions`) and its tests; autobuild/** but your report

## What to do

1. **Closed.** What exists already, and stays as it is: 3110 seeds `na` and `ca` closed; `signup_set_region` refuses a closed region (`REGION_CLOSED`); `signup.start` and `tenants.create` refuse a region `regionsOffered` does not name (`region_closed`); only the migrator's role can change `platform.regions`. No new setting and no feature key: the row is the switch.
   The gap: `pnpm regions:set --id na --open true` opens a hosted region as soon as an accepting database is registered, although no release migrates that database (track TS6B) and no job or nightly copy reaches it (track TS6C). So:
   - tools/regions/set.mjs gets one exported list, `OPENING_WAITS_FOR = ['TS6B', 'TS6C', 'TS7B-F2', 'TS7B-F3']`, with a comment: each track takes its own name out when it lands, a finding goes out with its repair (autobuild/specs/TS7B-JOIN.md section 8; the two findings are in autobuild/FINDINGS.md: Meta's webhook knows one address per app, and the hourly generated-migrations run reaches only the databases its environment names); when the list is empty it goes, with the refusal and its cases.
   - While it is not empty, `--open true` for any region but `eu` is refused, exit 1, one line, **before a connection is made**, unless the platform URL's host is this machine (`localhost`, `127.0.0.1`, `::1`; an empty host or several count as not this machine). The sentence names the region only when it is an id of `REGIONS`, the names left and docs/RUNBOOK.md, "Open the North American region"; no URL, no host. A URL that cannot be read keeps the error it has today.
   - `--list`, `--open false` and everything on a local platform database work as before, so no existing case of set.test.ts changes.
   - Cases in set.test.ts, with a made-up host such as `db.example.test` and a password: `na` and `ca` refused in one line without host, URL or password; a URL without a host and one with two hosts refused the same way; `--open false` and `--list` there get as far as the connection error (use a host that fails at once); `eu` is not refused by this rule; on the scratch database `na` still opens with a database.
2. **Fresh.** `closed.test.ts` and `region-closed.test.ts`: `regionScratch()` as it comes, and **no statement of the file changes `platform.regions` before the last case**. Everything else would allow `na`: an accepting `shared` database `na1` registered in it (a row nothing connects to) and a hosting project this process can use (as in region.test.ts). Cases, all on the client's and the staff's real procedures:
   - the seeded rows are closed for `na` and `ca`, `platform_api.regions_open()` as `erp_client` is `eu` alone;
   - `signup.regions` names `eu` alone; `signup.start` with `na` is 422 `region_closed` and leaves no signup and no Checkout; `signup_set_region` with `na` on an own signup is `REGION_CLOSED` and the row keeps `eu`;
   - `tenants.create` with `na` is 422 `region_closed` and leaves no signup, no user, no tenant;
   - last, in each file: the migrator opens `na`, and the same process offers it. This shows that the closed row was the only thing that refused.
3. **The guard over a reporting copy** (the merge of `main` found the hole and closed it: autobuild/reports/TS7B-merge-main-1.md; expect to add nothing here but to check its three cases against this list). `main` brought reads on a reporting copy (track TS9A): `getTenantDb(…, { copy: 'reporting' })` of role `client` takes the copy's URL from `REPORTING_TENANT_DATABASE_URL[_<ID>]`. One case in packages/db/test/regions/guard.test.ts: the `eu` deployment names a copy of `na1`, and a read of a `na` tenant with that option rejects with `WrongRegionError`, 0 connections to `na1` and to the copy, also when the state of the copy was kept as usable before (`setReportingProbeForTests`, or a read inside `withCrossRegion`).
   If it fails: `copyRouteOf` asks the guard before it asks for the copy. If the merge's report names such a case already, name it in the report and add nothing.
4. **One bad credential.** Today a credential of a served region that does not open (`SealError`) makes `localDatabaseIds` fall back to the ids of the environment, which in North America is none: no feed expiry and no role check for its healthy databases. Now that database alone is left out, with one line `regions.credential_unopened {"id":"<id>","role":"<role>"}`, and the others go on.
   - Only `SealError` counts. A list that cannot be read, a lost connection and a malformed `DATABASE_SECRET_KEYS` keep the whole-list fallback and its line `regions.list_failed`.
   - `tenantDatabaseIds` stays as it is for its other callers (staff, probe, dated parts): an option of it or a function beside it that only `localDatabaseIds` uses; no second loop over credentials.
   - An unsafe role on a healthy database is refused all the same.
   - Cases: role-safety.test.ts: the credential of `ca1` does not open, `na1` logs in as an unsafe role: refused; `na1` safe: the app starts, one line. database-loops.test.ts: with `ca1` broken, the North American cron expires the feed of `na1`. local-databases.test.ts: which ids come back, with one broken, all broken, the key ring malformed.
   - **One assertion changes, and it gets stricter**: database-loops.test.ts, "a credential of na1 that does not open …", expects exactly one line `regions.list_failed`; it becomes exactly one line `regions.credential_unopened` that names `na1`, and no `regions.list_failed`. No other.
5. **docs/HOWTO.md**, two sections (added lines only; TS7BS19 adds "Add a region"):
   - `## Add an open webhook route`: the route limiter (the section that exists); **an open route that is not a GET fails packages/server/test/isolation/regions.test.ts until its valid, signed delivery stands in `DELIVERIES`**: what the function gets (`side`, `app`), that the tenant is found through what the provider sent, that the test expects 404 with nothing touched in the other region and the route's own success at home, and what to do when the success is not 204 or the route names no tenant; the pool guard answers the 404, so the handler lets `WrongRegionError` pass to `onError`.
   - `## Loop over tenants or databases in client code`: `sweepLocalTenants`, `localDatabaseIds({ role, env })`, `localDispatchIds(env, role)` (`@erp/db/queue`), `regionCursor(name)` for a stored position, `billing_notices_claim_region`; the check `region-sweeps` with the names it refuses and its folders; staff and owner code walk every region; a test with two regions uses `twoRegions()`.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS16c: `: why the command refuses and not warns, and who takes it away; why no feature key; the one assertion; never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- No assertion of an existing test is dropped or loosened. Nothing is run against a hosted database.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test tools/regions/test/set.test.ts packages/server/test/regions/closed.test.ts packages/server-admin/test/tenants/region-closed.test.ts` passes; the last two fail when 3110 seeds `na` open (tried on the file's own scratch database: `update` first, then restored)
- `pnpm test packages/db/test/regions packages/db/test/registry packages/db/test/hosting packages/db/test/role-safety` and `pnpm test packages/server/test/regions packages/server/test/signup packages/server-admin/test/tenants packages/jobs/test/region-loops.test.ts packages/jobs/test/region-databases.test.ts` pass
- `pnpm test packages/server/test/isolation/regions.test.ts` passes with every case it had
- the two-region target still opens `na` here: `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts tools/dev/test/regions-signup.slow.test.ts` passes, both files unchanged (first run of both on the code joined to `main`)
- `pnpm kpi:k1 --gate` (0 leaks; more than 240 s is no failure, the report says how long) and `pnpm kpi:k2 --gate` exit 0: `main` brought procedures, fields and roles neither has been measured on together with the regions
- `node tools/checks/region-sweeps.mjs` and `node tools/checks/frozen.mjs --reviewed` exit 0; `git diff --numstat $(git merge-base HEAD origin/main) -- docs/HOWTO.md` shows 0 removed lines

## Out of scope

What autobuild/specs/TS7B-JOIN.md hands to TS6B (Neon's region, `addDatabase`, the warning of `pnpm db:databases set`, the CI fixtures); the RUNBOOK text (TS7BS19); opening anything. Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Is there a way left to open `na` on a hosted platform database with this repository's own commands, seeds or migrations (`git grep -n "platform.regions" -- packages apps tools`)? Does the refusal reach a person who works on this machine?
- Can a broken credential now hide an unsafe role that was seen before, or be left out without a line? Follow both HOWTO sections as if you added a route and a loop: does each name in them exist?
