# TS6BS16 · Documents of track TS6B (added lines only)

**Needs TS6A in main and main merged into this branch.** If `packages/db/src/registry.ts` is absent, stop:
write `STATUS: BLOCKED` with that one reason and change nothing (`node autobuild/steps/ts6b-checks.mjs ready`
says it). Names below were read on TS6A's branch before it was merged; where the merged code differs, the
code wins and the difference goes under "Deviations".

## Outcome

The shared documents say what track TS6B built, so an operator can create a database and a later track (TS6C to TS6E, TS7A, TS7B) can build on it (Q30.32). Only added lines and sections; nothing another track wrote is changed (`autobuild/CHAIN.md`, rule 4).

- `docs/ARCHITECTURE.md`, section 3: how a tenant database is made (the seven stages, `packages/db/src/hosts/`, `DATABASE_ROLES`, which credential names the pooled host and that `dispatch` names the direct one, one server per database, the loopback rule, `accepts_new` false until opened by hand), `platform.database_versions`. Section 13: `databases.list`, `databases.update`, `databases.read`, `databases.manage` (owner only), the conflicts. Section 15: `migrationTargets` as the one ordered list,
  `pnpm db:migrate --all`, `--database`, `--parallel`, the versions row, `pnpm db:versions --gate` with its five statuses, `ahead` as a warning, the CI job (`pnpm standby:migrate --all`, then the gate; with a standby it refuses while the registry holds databases without one, until track TS7C), online steps over registry databases. Section 16: `pnpm db:create`, `pnpm db:versions`. Section 18: which process reads `NEON_API_KEY` and `NEON_API_URL` and that none needs them to start.
- `docs/HOWTO.md`: `## Create a dedicated database` (the command for each host, resuming with the same `--id`, what each stage did, `pnpm db:versions`), `## Add a login role` (the line in `DATABASE_ROLES`, `tools/db/lib.mjs`, the test that compares them, existing databases need the role by hand first), the two commands in the table "Commands".
- `docs/RUNBOOK.md`: "Create a dedicated database" (before: `DATABASE_SECRET_KEYS`, the host's key or owner URL; the exact commands; how to check; a stopped run; one PostgreSQL server holds one database of ours; a server that logs its statements writes the new role passwords into its own log, so statement logging is off while a database is created; `verify-full` and, for RDS, `NODE_EXTRA_CA_CERTS`; and this paragraph, with these words: "Put no tenant on a database that only the registry knows, a dedicated one included, before track TS6C is merged": background jobs with the invitation emails, the feed's expiry and the nightly copy do not reach it; `erp_backup` where the owner may not grant `BYPASSRLS`), "A database holds a release back" (the CI job is red: `pnpm db:versions`, `pnpm db:migrate --database <id>`, a database that serves nobody can be set `disabled`, a creation that broke off, `preparing`, too: its id is then spent; and must be migrated before it is
  `active` again: `pnpm db:migrate --database <id>`, then `pnpm db:logs switch`, because the online steps that ran meanwhile left it out and do not run again), "Retire and remove a database" (what refuses, the cases that may be removed, a removal that stopped: run it again, a creation that broke off: `disabled`, `retired`, then removed, what `postgres` leaves at the host).
- `docs/THREAT_MODEL.md`: added rows for a new database's roles, the owner's access in a command, a wrongly adopted project, a server shared by two databases, a credential that points elsewhere at removal, role passwords in a server's own statement log, staff changes of registry settings; and what autobuild/reports/TS6BS14.md lists under `For THREAT_MODEL:`.
- `docs/HUMAN_TODO.md`, in its format: "For `pnpm db:create --host neon`: …" (design section 8, but the key exists: docs/ACCOUNTS.md; so: check that the stored key is one of the organization and may create projects, check the plan's restore history (30 days are asked for; the free plan has less) and the project limit of the plan (open question E3) and ask Neon for more before it is near; Claude then runs `pnpm test:live neon` at go-live); "When the first tenant requires Canadian hosting: create an Amazon RDS for PostgreSQL 16 instance in
  `ca-central-1` (smallest size that fits, encrypted, automated backups 30 days), an empty database, and run `pnpm db:create --host postgres --region ca --kind dedicated --id <id> --owner-url-stdin`."; the GitHub Actions secret `DATABASE_SECRET_KEYS` before the first stored credential, if TS6A's line does not say it already; and the owner-side lines the reports of TS6BS12 and TS6BS14 (`For HUMAN_TODO:`) ask for.
- `docs/OPEN_QUESTIONS.md` is never edited by a step (autobuild/RULES.md): what the build found on E3 (one project per dedicated database; the limit is the plan's; host `postgres` is the way out) goes into the HUMAN_TODO line, and into your report as `For the trunk: E3 …`.
- `.env.example`: the comments of `NEON_API_KEY` and `NEON_API_URL` also name the operator's machine for `pnpm db:create --host neon`; never a value.
- `docs/BUILD_REPORT.md`: `## Final build, track TS6B`, shaped like the newest section there: what the track adds, that people using the app notice nothing, a table of Q30.20 to Q30.32 (result, files, proof, step; Q30.31 deferred), the readings from the files, a row per new suite as `tools/checks/report.mjs` asks. That check failed on main already for "no row for suite kpi:ai" (another track's suite): if it still does, add that row from docs/acceptance/suites.json and say so in the report.

## Read

- autobuild/SPEC.md (the step ids of its outline are void: autobuild/plan.json holds), autobuild/plan.json (requirements and steps); autobuild/reports/TS6BS01.md to TS6BS15.md (what was built, deviations); docs/design/part-30.md sections 2.9, 2.10, 8
- docs/ARCHITECTURE.md sections 3, 13, 15, 16, 18 (where to add); docs/HOWTO.md "Commands"; the newest sections of docs/RUNBOOK.md, docs/BUILD_REPORT.md; docs/HUMAN_TODO.md sections 3 and 10; docs/ACCOUNTS.md

## Owns

- the documents above, `.env.example` (comments), docs/DECISIONS.md (added lines)

## Do not change

- code, tests, tools, docs/plan/**, docs/design/**, docs/contracts/**, docs/acceptance/**, docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/ACCOUNTS.md, CLAUDE.md

## Done when

- `node autobuild/steps/ts6b-checks.mjs ready` prints ok
- `node autobuild/steps/ts6b-checks.mjs docs` prints ok (it also fails on any line that main had and this track changed; correcting this step's own lines is fine); `node tools/checks/report.mjs` and `node tools/verify.mjs --only check` exit 0. No full `pnpm verify`: no code changes here
- every command, option, variable, file and name in the new lines exists in the code; no line holds a URL with a password or a key value

## Out of scope

The page (deferred), TS6C to TS6E. For the reviewer: check each new sentence against the code, not against the reports, and correct it in place. A changed document needs no full `pnpm verify`.
