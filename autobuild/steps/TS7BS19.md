# TS7BS19 · Documents of track TS7B, added lines only (needs main with TS6A, TS7A, TS6B)

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

The shared documents say what track TS7B built, so the owner can open North America when the first customer signs and TS7E and TS7F can build on it (Q31.50). Only added lines and sections; no line another track wrote is changed.

- docs/ARCHITECTURE.md. Section 1: regions as data, one client project per region, no router in front. Section 3: `platform.regions`, `platform.signups.region`, the four functions, how the signup's region reaches the tenant (`provision_tenant`, 3111) and `tenants_place`. Section 11: the hand-off into another region, the founder's rule at the redeem. Section 4: the host stage guard, the pool guard, `withCrossRegion` and its one caller. Section 18: `APP_REGION`, `HOSTING_PROJECT_ID_<REGION>`, a regional deployment without `TENANT_DATABASE_URL`. Section 20: which loops run per region and their cursors.
- docs/RUNBOOK.md. "## Open the North American region": it starts with "Not before track TS6C is in use for this database: without it background jobs, staff jobs and the nightly copy do not reach a database only the registry knows", and how to see it (`BACKUP_DATABASES=registry`, `pnpm backup:verify --registry`, a staff job that ran there; if TS6C is not merged yet, the section says so and that the region stays closed). Then, in order, the Vercel project from `apps/client`; its variables (`APP_REGION=na`, `PLATFORM_DATABASE_URL`, `DATABASE_SECRET_KEYS`, `DISPATCH_TENANT_DATABASE_URL_NA1` as long as the merged queue code reads it from the environment, `HOSTING_PROJECT_ID` of its own, its own files bucket, `EMAIL_REGION=us-east-1`, the AI key, its own `CRON_SECRET`; equal to the EU's: `AUTH_SECRET`, `TENANT_SECRETS_KEYS`, `APP_DOMAIN`, `TENANT_DOMAIN`, the Stripe variables, `SIGNIN_METHODS` with the Google and Microsoft keys; none: `TENANT_DATABASE_URL`);
  the host `na.<APP_DOMAIN>` on it (health, and the webhook addresses at its providers); the secret `VERCEL_CLIENT_NA_PROJECT_ID` and the same project id and `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` kept with the other `SWITCH_` values of the switch-over, then `pnpm standby:check`; on the EU client project `HOSTING_PROJECT_ID_NA` and `DATABASE_SECRET_KEYS`, on the admin project both and the `HOSTING_API_TOKEN` and `HOSTING_TEAM_ID` it does not have today (staff create tenants there); `pnpm db:create --region na --kind shared --host neon --id na1`, `pnpm db:databases set --id na1 --accepts-new true` (only once the first point holds); `pnpm regions:set --id na --open true`; how to check each; how to close it again. What does not work there yet: the customer portal, and every request still reads the EU platform database until TS7E.
  "## A request reached the wrong region": `region.misrouted`, what it means (a name on the wrong hosting project, a wrong `APP_REGION`, a provider's webhook at the wrong address), what to do; `app-region-invalid`; a signup stuck on `NO_DATABASE`; the query for rows of `platform.databases` and `platform.tenants` whose region `platform.regions` does not name. "Rebuild the job queue" gets an added line: `pnpm jobs:rebuild` once per region, with that project's variables.
- docs/HOWTO.md. "## Add a region" (a migration for the row, `REGIONS`, the hosting region in the CI step, `NEON_REGIONS`, catalog names, `targets.json`); "Loop over tenants or databases in client code" (`sweepLocalTenants`, `servedDatabaseIds`, `regionCursor`, the check); in the table "Commands": `pnpm regions:set`, `pnpm dev:stack --regions`.
- docs/HUMAN_TODO.md, in its format, ids `9.TS7B-1` to `9.TS7B-5`: (1) when the first North American customer signs (D9), and not before track TS6C serves the database: the project, secret, database and command, pointing at the RUNBOOK; (2) check at Vercel that `<name>.<TENANT_DOMAIN>` can be on the North American project while `*.<TENANT_DOMAIN>` stays on the EU one (if not, tell Claude Code: every address is then put on its project one by one); (3) the North American providers: a files bucket in `us-east-1` with malware scanning, email region `us-east-1`, the AI key; (4) Neon's region id `aws-us-east-1` at the first `pnpm db:create --region na`. (5) before the release that carries this track: the read-only query that no row of `platform.databases` and `platform.tenants` has a region other than `eu`. Plus what reports say under `For HUMAN_TODO:`.
- docs/THREAT_MODEL.md: what TS7BS16 did not write yet and what reports list under `For THREAT_MODEL:`.
- docs/BUILD_REPORT.md: "## Final build, track TS7B", shaped like the newest section: what the track adds; that nobody notices anything while only the EU is open; a table of Q31.40 to Q31.50 (result, files, proof, step; the radio group deferred, no Playwright project); the readings; a row per new suite, as `node tools/checks/report.mjs` asks.

## Read

- autobuild/SPEC.md; `grep -A8 -E '^(For docs|For HUMAN_TODO|For THREAT_MODEL|Deviations):' autobuild/reports/TS7BS*.md` (the reports are not read whole); autobuild/reports/TS7BS18.md; docs/design/part-31.md section 8
- the named sections of docs/ARCHITECTURE.md; docs/HOWTO.md "Commands"; the newest sections of docs/RUNBOOK.md and docs/BUILD_REPORT.md; docs/HUMAN_TODO.md section 9 (its last items); docs/ACCOUNTS.md

## Owns

- the documents above; .env.example (comments); docs/DECISIONS.md

## Do not change

- code, tests, tools, docs/plan/**, docs/design/**, docs/contracts/**, docs/acceptance/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/ACCOUNTS.md, CLAUDE.md; no existing line of a shared document

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS19: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.

## Done when

- every command, option, variable, file and name in the new lines exists in the code; no line holds a password, a key or a value of a secret
- `git diff --numstat origin/main -- docs/ARCHITECTURE.md docs/RUNBOOK.md docs/HOWTO.md docs/HUMAN_TODO.md docs/THREAT_MODEL.md docs/BUILD_REPORT.md` shows 0 removed lines in each
- `node tools/checks/runbook.mjs` and `node tools/verify.mjs --only check` exit 0; `node tools/checks/report.mjs` exits 0 (it failed on main for "no row for suite kpi:ai", another track's; if it still does, add that row from docs/acceptance/suites.json and say so)
- the report lists for the trunk: the screen still deferred (autobuild/UI_DEFERRED.md has its line), what TS7E takes away (`withCrossRegion`), and that the North American portal is missing

## Out of scope

Any code; the documents of TS6A, TS6B and TS7A.

## For the reviewer

- You did not see the work. Check each new sentence against the code, not against the reports, and correct it in place. No full `pnpm verify` is needed for documents.
