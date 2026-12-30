STATUS: DONE

# TS7BS04 · Loops over tenants stay in the deployment's region

Verify: exit 0 in 1159 s

(`pnpm verify`, one full run, output in `.tmp/ts7b-verify.log`: 1533 files passed, 26 skipped; 59343 tests passed, 48 skipped.)

## Done when

- `pnpm verify` exits 0: `verify: ok in 1158.6 s`, `EXIT 0 in 1159 s`.
- `pnpm test packages/server/test/regions/loops.test.ts`: exit 0, 10 passed. The file has a database of its own (`regionScratch`), so its walks are not narrowed and it claims no other file's notices.
  - The cron route with `APP_REGION` unset visits exactly the active `eu` tenants, with `na` exactly those of `na` and `ca`; closed tenants are not visited.
  - Two deployments in turn, one tenant per call, on one cursor name: each keeps its own position (`<name>` and `<name>.na`); one walk ending does not move the other. The default names are `cron.sweep` and `cron.sweep.na`.
  - `sweepUsage` measures only the deployment's tenants.
  - `runBillingAdvance`: the EU hands on the three `eu` notices and leaves the `na` and `ca` ones without a row; a minute later the `na` run, not held back by the EU's cursor, claims and hands on those; each notice has one attempt and one event.
  - `feed.expire` of one region does not hold back the other; within ten minutes the same region rests.
  - With the function renamed away in the database (a real `42883`): the EU visits every tenant with one log line over several calls; `na` fails (`42883`; the cron route answers 500 and visits nobody). Any other error stands.
- `pnpm test packages/jobs/test/region-loops.test.ts`: exit 0, 3 passed: a due schedule and `rebuildPointers` without the seam `tenantIds` reach the region's tenants only; the role `admin` reaches every region in either deployment.
  `pnpm test tools/jobs`: exit 0, 5 passed: `jobs:rebuild ok region=eu (client): ...`, `region=na`, `region=all (admin)`, `tenant=<id>`.
- The listed existing tests (`background/cron.test.ts`, `usage-sweep`, `feed/expire-job.test.ts`, `billing`, `schedules.test.ts`, `rebuild.test.ts`), run in one command with the new ones, `exports.test.ts` and `security/F-12-scrub.test.ts`: exit 0, 26 files, 296 passed, 1 skipped.
- `node tools/checks/region-sweeps.mjs`: exit 0, `region-sweeps ok: 513 files`. `pnpm check:selftest`: `direct-sweep`, `direct-sql` and `direct-notices` fail as expected, `selftest ok: 206 fixtures of 38 checks`.
- docs/DECISIONS.md: five lines `- TS7BS04: `, among them the place of `sweepLocalTenants`, the fallback and the cursors per region.

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The two new server and jobs test files under `ERP_TEST_ENV=split`: exit 0, 13 passed.

Eleven changes made to the code by hand, one at a time, and put back; each made at least one test fail: the four converted loops, the three cursors, the claim by region, and in `sweepLocalTenants` the regional refusal and the single log line. (`rebuild.ts` was tried by dropping its role. My first attempt at the claim changed only a comment and passed; repeated on the code, it failed.)

Flaky: none

Deviations:
- `packages/server/src/feed/expire-job.ts`: besides the cursor's name, its import from `@erp/db` is now spread over several lines (the formatter requires it once `regionCursor` is added) and the constant has a comment line. Its header still says "for the whole installation".
- `billing_notices_claim_region` has no fallback on `42883`; the brief names one for the tenant sweep only. Between a release and its migration the billing job fails, is reported, and claims ten minutes later.
- `--staff` prints `region=all` and `--tenant` prints `tenant=<id>`, since neither run is limited to one region. An unfit `APP_REGION` stops `jobs:rebuild` over a region, without printing the value.
- The check looks for the two names anywhere in code and strings, which is wider than the call forms in the brief.
- `cron.test.ts` and `advance-support.ts`: only the narrowing and its comments changed; the narrowing loop is shared by the old and the new function. No assertion or case changed.

Skipped: none

Known limits:
- The fallback also makes `jobs:rebuild` visit every region while it prints `region=eu`; the line `region.sweep_fallback` is then in the same output.
- The brief's other walks (drain, worker, the list of `feed-expire`) go over databases and are left to TS7BS13.

Reuse (rule 14): platform-specific, nothing searched. Reused: `regionCursor`, `appRegion`, `appRegionProblem`, `regionScratch`, `tokens` and `isTestPath` of `tools/checks/lib.mjs`.

UI deferred: none

For docs: ARCHITECTURE, scheduled work: every loop over tenants in client code uses `sweepLocalTenants(after, limit, { role?, api?, env? })` of `@erp/db` (`packages/db/src/region-sweep.ts`), the role `admin` gets every region; cursors per region through `regionCursor`: `cron.sweep`, `billing.advance`, `feed.expire` (`<name>.na`), while `usage.sweep:<tenant>` and `money.rates.fetch` keep one name; notices are claimed with `billing_notices_claim_region(appRegion(), 200)`. HOWTO: a new loop over tenants uses `sweepLocalTenants` and `regionCursor` when its work runs once per region; the check `region-sweeps` refuses `sweep_tenants` and `billing_notices_claim` in apps/client, apps/worker, packages/server and packages/jobs. RUNBOOK "pnpm jobs:rebuild" (its step 1 quotes the old last line): run it once per region, with that project's variables; it ends with `jobs:rebuild ok region=<id> (client): <n> tenant(s), <n> pointer(s)`; `--staff` once for all regions (`region=all`); `--tenant` prints `tenant=<id>`. RUNBOOK, the log line `region.sweep_fallback`: the platform migrations have not run; until they do, the EU's deployment visits the tenants of every region.
For HUMAN_TODO: none
For THREAT_MODEL: a deployment with an unfit `APP_REGION` visits no tenant, and its value becomes part of a cursor name in `platform.job_cursors` (`regionCursor` takes it as it is), so a secret pasted there by mistake would be stored in that table; `/api/health` already reports the unfit value without showing it. A fit but wrong `APP_REGION` makes the scheduled work run for the tenants of the region it names.
