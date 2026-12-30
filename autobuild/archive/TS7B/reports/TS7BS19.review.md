# Review of TS7BS19 (documents of track TS7B)

The new sentences were compared with the code, not with the reports. Six problems found, all in documents, all corrected in place. No code or test changed, no frozen contract file changed.

## Problems found and corrected

1. **Medium, docs/RUNBOOK.md, "Open the North American region", step 3.** `DATABASE_SECRET_KEYS` and `PLATFORM_DATABASE_URL` stood under "Its own". The credentials of `na1` are sealed once, in the one platform database, and `openSecret` (`packages/db/src/seal.ts`) opens them only with the ring that sealed them. An operator who made a new ring for the North American project would have a deployment in which no workspace answers. Both now stand under "Equal to the EU's", with the reason. docs/ARCHITECTURE.md section 18 says "the same key ring in every region".
2. **Medium, same step: variables missing from the list.**
   - `HOSTING_API_TOKEN`, `HOSTING_TEAM_ID`, `HOSTING_CNAME_TARGET`: without the token this deployment's own client project is answered by the mock, also in production (`projectAvailable`, `providerConfig` in `packages/server/src/adapters/hosting.ts`), so no workspace's own domain would ever connect. With the token and no target it answers 503.
   - `APP_ENV=production`.
   - `FILES_SCAN=guardduty`: empty means the stand-in scanner (`packages/server/src/adapters/scan.ts`). Also added to docs/HUMAN_TODO.md 9.TS7B-3.
   - `EMAIL_WEBHOOK_SECRET`: unset, every delivery event is refused.
3. **Low, same section, steps 4 and 5.** The steps are "in this order", but the health check of step 4 cannot pass before the secret of step 5 lets CI deploy the project. The check now says "once step 5 has deployed the project", and step 5 says that the next run of job `deploy` does it.
4. **Low, docs/RUNBOOK.md, "A request reached the wrong region".** "A missing or wrong `DATABASE_SECRET_KEYS` shows as `SealError`" hid the case that matters. A well-formed wrong ring leaves `/api/health` at 200, with `regions.credential_unopened` for each database and `SealError` on requests. A missing or malformed one is `database-keys-missing`.
5. **Low, the switch-over (docs/RUNBOOK.md, docs/ARCHITECTURE.md section 15).**
   - `pnpm standby:check` asks for `DATABASE_SECRET_KEYS` only when the region has tenants, and for the project variable when it is open or has tenants (`regionItems`).
   - The report prints a command to run by hand only for a failed `jobs:rebuild` of `na`. For a target left out it says to set the values and redeploy by hand (`targetWarnings`).
6. **Low, two inexact sentences.**
   - docs/HOWTO.md, "Loop over tenants or databases in client code", item 2, said that an unreadable list falls back to all ids the environment names. Since TS7BS17 it is only those known to be the deployment's own. That line is this track's own (TS7BS16c) and is not on `main`, so it was corrected in place.
   - docs/THREAT_MODEL.md, RG-1: the founder's rule at the redeem also requires that the person is still a member (`founderAtRedeem`). Added.

## Checked and right

- Migrations 3110 to 3114, the four functions and their error codes, the grants and triggers, `provision_tenant`, `tenants_place`.
- The host guard, the pool guard, `withCrossRegion`, the health answers, the log lines and their fields, the loops and cursors, the 30 s relisting of the worker.
- `regions:set`, `region-env.mjs`, the CI step, `targets.json`, `jobs:rebuild`, `dev:stack --regions`, `db:databases`.
- Signup, staff creation, staff deletion and export; findings `TS7B-F2` to `TS7B-F7`.
- Every file and variable the new lines name exists, but for `packages/db/src/hosts/regions.ts` and `pnpm db:versions --gate`, both marked as coming with track TS6B.
- RUNBOOK, HUMAN_TODO, ARCHITECTURE and BUILD_REPORT each say that North America is closed until TS6B and TS6C have landed. No added line holds a secret or links to autobuild/specs/TS7B-JOIN.md.
- The readings in BUILD_REPORT match autobuild/reports/TS7BS18.md, and the results of the added suite rows match docs/acceptance/suites.json.

## Left as it is

- docs/BUILD_REPORT.md has two rows `kpi:k1:selftest`, `fail` above `pass`. `report.mjs` reads the first, which matches suites.json; the older row belongs to `main`. The next recorded run of that suite should leave one row.
- docs/RUNBOOK.md, "Rebuild the job queue", step 1 still quotes the old last line without `region=`. It is an older track's line; the added paragraph below it gives the new one.

## Commands, after the corrections

- `node tools/checks/runbook.mjs`: ok. `node tools/checks/report.mjs`: ok. `node tools/verify.mjs --only check`: exit 0 (49.8 s).
- `git diff --numstat $(git merge-base HEAD origin/main)` over the six documents: ARCHITECTURE 56/1 (the `signup` row of TS7BS06), BUILD_REPORT 49/0, HOWTO 87/0, HUMAN_TODO 11/0, RUNBOOK 80/0, THREAT_MODEL 39/0.
- `pnpm test` over `tools/regions/test` and seven test files that mention these documents and read files: 8 files, 173 tests passed.
- The full `pnpm verify` was not run: the brief asks for none, and only documents changed.
