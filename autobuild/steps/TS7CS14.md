# TS7CS14 · Documents of track TS7C (added lines only)

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

The shared documents say what track TS7C built, so an operator can protect every database, switch a region and come back (Q31.37). Only added lines and sections; nothing another track wrote is changed (`autobuild/CHAIN.md`, rule 4).

- `docs/RUNBOOK.md`: inside TS7A's sections "Set up the standby" and "Switch to the standby" added paragraphs, each beginning "With more than one database": which databases come from the variables and which from the registry; `pnpm db:create … --with-standby`, `pnpm standby:init --registry`, `pnpm standby:watch --registry` (with `DATABASE_SECRET_KEYS` in the watcher's container), `pnpm standby:status --registry` (a database without a standby is named);
  `pnpm db:migrate --all` in place of `pnpm standby:migrate`; `pnpm standby:switch --region eu`; the disaster order when the platform database is lost too; the job workers (stop, set the `SWITCH_WORKER_…` and `SWITCH_WORKER_STAFF_…` values, start, `--resume`; `--no-workers` when none runs), the nightly copy (`BACKUP_DATABASES` names the old side after a switch and the job would go on copying a closed database with a green heartbeat: change it, and again on the way back; when the backup reads the registry, a database without a `backup` credential on the new side has no nightly copy), the files (`SWITCH_CLIENT_FILES_S3_BUCKET`, `SWITCH_CLIENT_FILES_S3_REGION` and the `ADMIN` ones; what happens without them); an app that was not redeployed finds the new side by itself within seconds;
  the way back (`standby:cleanup --registry --old-primary`, `standby:check --registry`, `standby:init --registry --rebuild`, `--planned`); a lost or given-up standby: `--retire`, without which it holds back every release.
- `docs/ARCHITECTURE.md`, section 3: the two tables, the sealing under `erp-standby-credential:v1:<database id>:<role>`, who may read them, `tools/standby/registry.mjs` and the rule which side of the platform database is read; section 15: a standby before its primary in `pnpm db:migrate --all`, the stage `registry` of the switch, the rehearsal; section 16: the new options; section 18: which command reads `DATABASE_SECRET_KEYS` and `STANDBY_LOCAL_OWNER_URL`, and that no hosted app needs anything new.
- `docs/HOWTO.md`: `## Create a database with its standby` (each host, `--allow-restart`, an existing database, resuming with `--id`, `pnpm standby:init --registry`, how to check), the changed rows of the table "Commands" as added lines, and one sentence under "Add a migration": with a standby, `add column … default now()` and the like differ on the two sides (the limits TS7A wrote down).
- `docs/THREAT_MODEL.md`: rows for the sealed standby credentials, the swap, the watcher that now holds `DATABASE_SECRET_KEYS`, a standby's project at another host, and what autobuild/reports/TS7CS12.md lists under `For THREAT_MODEL:`.
- `docs/HUMAN_TODO.md`, in its format, ids `9.TS7C-<n>` from the next free number: the three TS7C lines of design section 8 (a standby for each North American database: `pnpm db:create --with-standby --standby-region …`; replication of the files bucket with `SWITCH_CLIENT_FILES_S3_BUCKET` and `SWITCH_ADMIN_FILES_S3_BUCKET`; "Keep a second place for the job worker in the standby's region …"); and one for **what is not verified live**:
  Neon's switch for logical replication and whether its owner role may give `REPLICATION`, `BYPASSRLS` and the memberships, with the command that checks it (`pnpm db:create --id <test id> --kind dedicated --region eu --host neon --with-standby --standby-host neon --standby-region eu-west-2 --allow-restart` on a test database, then `pnpm standby:check --registry`), the cost (two Neon projects) and that it waits for D10. The accounts exist (docs/ACCOUNTS.md): ask the owner for no key. Then the lines the reports ask for under `For HUMAN_TODO:`.
- `.env.example`: comments only: `DATABASE_SECRET_KEYS` is also read by the standby commands with `--registry`; `STANDBY_LOCAL_OWNER_URL` as an empty line for development.
- `docs/BUILD_REPORT.md`: `## Final build, track TS7C`, shaped like the newest section there: what the track adds, that people using the app notice nothing until it is switched on, a table of Q31.30 to Q31.37 (result, files, proof, step), the readings from the files, a row per new suite as `tools/checks/report.mjs` asks.

## Read

- autobuild/steps/TS7C-common.md section 1; autobuild/SPEC.md "Requirements"; of autobuild/reports/TS7CS*.md only the lines and parts `Deviations:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, `Not verified:` (grep, not whole), and the readings in TS7CS13.md; the lines `- TS7CS` of docs/DECISIONS.md (grep); docs/design/part-31.md sections 2.13, 2.14 and 8
- docs/RUNBOOK.md "Set up the standby", "Switch to the standby", "Switch back to the first region"; docs/ARCHITECTURE.md sections 3, 15, 16, 18 (where to add); docs/HOWTO.md "Commands", "Create a dedicated database"; docs/THREAT_MODEL.md "Standby copy and switch-over"; docs/HUMAN_TODO.md section 9; docs/BUILD_REPORT.md (its newest section)

## Owns

- the documents above, `.env.example` (comments and one empty variable), docs/DECISIONS.md (added lines)

## Do not change

- code, tests, tools, docs/plan/**, docs/design/**, docs/contracts/**, docs/acceptance/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/ACCOUNTS.md, CLAUDE.md

## Done when

- `node autobuild/steps/ts7c-checks.mjs docs` prints ok (it also fails on a line that main had and this track changed; correcting this step's own lines is fine)
- `node tools/checks/report.mjs` and `node tools/verify.mjs --only check` exit 0. No full `pnpm verify`: no code changes here
- every command, option, variable, file and name in the new lines exists in the code; no line holds a URL with a password or a key value

## Out of scope

North America's own deployment (TS7B). For the reviewer: check each new sentence against the code, not against the reports, and correct it in place; `Verify: only texts changed`.
