# TS6CS15 · Documents of track TS6C (needs TS6A in main)

## Outcome

Somebody who runs the platform can read what is built now: which databases the worker serves, why a dedicated
one is silent, what closes a shared one, and how every database gets its nightly copy. Added lines only, true
to the code: check each statement against the file it describes.

- `docs/ARCHITECTURE.md`: a section "Worker, copies and capacity over the registry (track TS6C)" beside TS6A's: lanes and their
  60 s list; `dispatch_endpoint` and why `erp_dispatch` still reaches no platform database; `database_tenants` and its index; the
  touch (`database_touch`, once a minute, after the commit, kept alive with `waitUntil`); the sleep rule with its four times, `mayWait`,
  the switch `jobs.sleep`, the note `jobs.sleep:<kind>:<id>` and `jobs.serves:<kind>`, and who reads them; what still wakes a database (the health pass every 15 minutes, the hourly loops, the
  nightly copy; the design said hourly; main's six schedules that run once a day (the three of TS6CmergeMain.md and `sso.domains.recheck`, `webhooks.cleanup`, `assistant.files.sweep`), `api_keys.audit` hourly where the feature `api.keys` is on; the rollout gate; the GitHub job `generated-migrations`, hourly, for each tenant database whose migrator URL it is given, today `main` only;
  a staff member who opens a tenant's data, since `staffTenantDb` writes a log row first; a standby, whose watcher looks every 60 s and whose copy stays connected, so a database with a standby is never really suspended: read in the code, not tried), that the expiry of the change feed (`feed-expire`) leaves a sleeping one alone and what that does to the lifetime of its rows, how long
  a `mayWait` schedule can really wait (about 70 minutes; the line in HOWTO says an hour), and which features keep one awake (`inbox.email.poll`, and `schedule.calendars` every 5 minutes); that the client side asks for the work of all five client queues, whichever the lane or pass serves, because the cron route makes two passes (`webhooks` has its own), and that without a worker and with many awake databases the first pass can use its time every minute, so the pass over `webhooks` is not reached (finding TS6C-M2-1): a worker must run before many databases are registered; say this in the RUNBOOK too; `databaseCapacityTick`;
  `BACKUP_DATABASES=registry`. One added sentence in section 20.7 that points there; one in section 20.8: schedules ask
  `database_tenants`, and `sweep_tenants`, which the text there names, is only the fallback before migration `3022`; a row each for `database_tenants`, `database_touch` and
  `dispatch_endpoint` in the table of narrow functions (the one with `sweep_tenants(after, limit)`); one sentence where TS6A says that a pool pushed out gets 5 s: it gets the transaction limit of the process.
- `docs/RUNBOOK.md`: "A dedicated database is asleep" (how to see it: the log lines, the note; how to wake it: any write, or
  restart nothing and wait at most an hour; that a feature or plan changed by staff can take an hour to be noticed; when it is a fault:
  `worker_down`, also for a database without a usable credential), "Switch sleeping on or off" (`pnpm db:databases sleep on|off [--id <id>]`, within
  10 s, no deployment; off for everybody until switched on), "Open a closed shared database to new tenants again"
  (`db.capacity_full`, raise the limit or `pnpm db:databases set --id <id> --accepts-new true`, and that the next look closes it again
  while it is over 90 %; the last open one of a region is never closed, `lastOpen` and the alert `database_last_open`, and needs a new database), and the registry mode of the copies with `pnpm backup:verify --registry` and the names of the copies.
- `docs/HOWTO.md`: where TS6A says how to register a database, one line each for the roles `dispatch` and `backup`, and one that the sentence "Until TS6C the worker reaches only databases named by
  `DISPATCH_TENANT_DATABASE_URL_<ID>`" no longer holds; the two
  sentences on `mayWait` are there since TS6CS03.
- `docs/RUNBOOK.md`, more: in "Rotate DATABASE_SECRET_KEYS" one line for the copy job once it runs with `BACKUP_DATABASES=registry`; in the new sections: after a switch to the standby the sealed `dispatch` and
  `backup` credentials still name the old address, so set `DISPATCH_TENANT_DATABASE_URL_<ID>` and `BACKUP_DATABASE_URL_<ID>` (the environment wins) and `BACKUP_PLATFORM_URL`, or seal them anew (read in the code, not
  tried; TS7C owns the rest); a dead worker of a sleeping database that nobody writes to is reported after about 65 minutes at the latest, one that is written to about 5 minutes after the first write;
  a variable that names a retired database or a restored copy: no worker serves it, but `/ready` still reads its queue figures, so remove the variable.
  The rule of main that the credential of `erp_backup` never goes into a hosting project stays in the text on the copy job.
- Places on the merged tree: ARCHITECTURE 20.7 (about line 4631), 20.8 (4664), the table of narrow functions (352), "ended with 5 s" (850); HOWTO "Until TS6C the worker reaches only" (2041); RUNBOOK "Rotate DATABASE_SECRET_KEYS" (2543).
- `docs/HUMAN_TODO.md`: once databases are registered: `BACKUP_DATABASES=registry`, `BACKUP_PLATFORM_URL`, `DATABASE_SECRET_KEYS` in
  the copy job (its secrets, never a hosting project: the parameters `PlatformSecretArn` and `DatabaseKeysSecretArn` of the template), the command that proves it (`pnpm backup:verify --registry` the next
  morning), and that the platform and `main` are copied twice while they are one database. A second line: sleeping stays off until the workers and the
  staff app with TS6CS10 run; then `pnpm db:databases sleep on` (only worth it once a dedicated database exists).
- What a step that was not built would have made is left out, and `docs/BUILD_REPORT.md` says so (`autobuild/state.json` holds which). If TS6CS10 was
  not built, `docs/HUMAN_TODO.md` says that sleeping must stay off.
- `docs/BUILD_REPORT.md`: "Final build, track TS6C": what was built, readings against targets, what is not verified, blocked or left out.
- `docs/KPI_LOG.md` is TS6CS14b's; `.env.example` is TS6CS12's: check that both say what the code does.

## Read

- autobuild/steps/TS6C-common.md sections 1 and 3; autobuild/SPEC.md Q30.46
- `grep -h -A 4 "^Decided:\|^Deviations:\|^Schedules that wait:\|^KDB9:\|^Load:\|^Readings:\|^Worse than main:\|^Deploy:\|^Findings:" autobuild/reports/TS6CS*.md`
- in the documents only the neighbouring sections: `grep -n "TS6A\|### 20.7\|backup:" docs/ARCHITECTURE.md docs/RUNBOOK.md docs/HOWTO.md docs/HUMAN_TODO.md`
- packages/jobs/src/sleep.ts, packages/server-admin/src/databases/capacity.ts, tools/backup/databases.mjs (to check the statements)

## Owns

- the documents named above (added lines), docs/DECISIONS.md (added lines), the generated line of docs/BUILD_REPORT.md if `node tools/checks/report.mjs` asks for it

## Do not change

- packages/**, apps/**, tools/**, docs/plan/**, docs/design/**, docs/contracts/**, docs/REQUIREMENTS.md, what other tracks wrote

## Done when

- `node autobuild/steps/ts6c-checks.mjs docs` and `node tools/checks/report.mjs` pass; `node tools/verify.mjs --only check` exits 0
- the report has `Shared documents:` (each file and section) and `For the chain session:` (the `Deploy:` line; screens for
  `autobuild/UI_DEFERRED.md` or `none`; and, only when `Independent review:` in autobuild/reports/TS6CS13.review.md, TS6CmergeMain.review.md or TS6CmergeMain2.review.md does not name Fable, one line for the whole track in the form of `autobuild/FABLE_OWED.md`, else `Fable owed: none`: `| TS6C | TS6CS01, TS6CS06, TS6CS07 |
  independent review (section 12) of the functions database_tenants, database_touch and dispatch_endpoint, of the path of the sealed dispatch
  credential in registry.ts, and of the filter that keeps restored copies away from the queue; done on Opus at high | <commits of the three steps> |`)
- under `For the chain session:` also a line for track TS7B: the tests that prove that jobs and the nightly copy reach a database only the registry knows
  (`registry-added:` in packages/jobs/test/registry-databases.test.ts, `registry-copies:` in tools/backup/test/registry.test.ts; check that they do), so that TS7B can take TS6C's
  reason out of tools/regions/set.mjs. If that file is in this branch already, say so instead: the orchestrator has the line taken out
- no `Verify:` line is needed: this step changes documents only

## Out of scope

- Any code; merging and closing.

## For the reviewer

- Follow the runbook sections by hand against a local worker. A number, name or command that is not in the code is a fault.
