# Review of TS6CS15: documents of track TS6C

Six statements did not match the code. All are repaired in the documents (lines this step had added; no older line changed). No code, test or frozen contract file changed.

## Found and repaired

1. **Medium.** `docs/RUNBOOK.md`, "A dedicated database is asleep", item 4 said `worker_down` is raised together with the log line `queue.database_unlisted`. It is not: the rule looks only at databases in the registry's list (`databasesOf` in `packages/server-admin/src/fleet/alert-rules.ts`), and that line is about one that is not in it. An operator would have waited for an alert that never comes. Item 4 now names `db.credential_unusable` only; item 5 says that the unlisted case raises no alert.
2. **Medium.** `docs/ARCHITECTURE.md`, "What still wakes": only main's seven newer schedules were named. Fifteen schedules without `mayWait` run once a day, and `notifications.digest` (hourly) and `connections.oauth.refresh` (every 30 minutes) were missing. The bullet now gives the number and the three that run more often than daily.
3. **Medium.** `docs/ARCHITECTURE.md`, "The change feed": the usual effect on the lifetime of the rows was missing (about 1 h 15 min later, 2 h 30 min when a run just misses the waking; `packages/server/src/feed/expire-job.ts`). Only the rare case, one more round of the ring, was described. Both are there now.
4. **Low.** `docs/ARCHITECTURE.md`, "Sleep": the staff procedure `jobs.overview` also reads the note, and was not in the list of readers.
5. **Low.** `docs/ARCHITECTURE.md`, "What still wakes": `jobs.failures` opens the queue of every database, also of a sleeping one. Added.
6. **Low.** `docs/RUNBOOK.md`, "The nightly copy over the registry": `pnpm backup:restore --name <name>` lacks `--to`, which the command's usage line requires. Added, with the section that explains it.

## Runbook followed by hand

Local target `multi`, database `b` made `dedicated` for the time of the test, a real `pnpm worker` process with `b` known only to the registry (sealed `dispatch` credential):

- `db:databases sleep on|off`, with and without `--id`, and `list`: the output is as described (`sleep=on`, `off`, `asleep until <time>`).
- `b` was opened without a variable; `db.sleep` came 10 minutes after it was opened, with the note `jobs.sleep:worker:b`, and `jobs.serves:worker` still named `b`.
- After `database_touch('b')`, called by hand and not through a write of the app, `db.wake` with reason `touched` was in the log at the look 14 s later.
- A variable for an unknown id gave `queue.database_unlisted`; a missing credential gave `db.credential_unusable`.
- `backup:verify --registry` named `platform`, `b` and `main` as without a copy and exited 1. `backup:run` in registry mode found the three sources but copied nothing: this machine has no `erp_backup` role.

Afterwards I put `b` back to `shared`, removed the credential and the job cursors, and deleted my worker rows and all rows of `jobs.schedules` in both `multi` databases. I had not looked at those two tables beforehand; a worker writes its schedules again when it starts.

Not tried by hand: drain mode, the staff worker's sleep, the alerts, the capacity look, the switch to a standby, the AWS template. Those statements were read against the code only.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/report.mjs`: `report: ok`. `node autobuild/steps/ts6c-checks.mjs docs`: ok.
- No full `pnpm verify` (`autobuild/steps/TS6C-common.md`, section 4) and no test suite: only documents changed.

Frozen contract files changed: none.
