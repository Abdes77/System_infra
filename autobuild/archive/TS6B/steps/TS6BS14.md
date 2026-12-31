# TS6BS14 · Repairs of the security review: how a database comes into service and stays there, regions, the staff side

## Outcome

Before this step an agent that built nothing read the whole security path of this track and of its join with TS7B (roles, credentials, hosts, regions, staff permissions) and wrote `autobuild/reports/TS6B-security-review.md`: its own findings first, then a verdict on each open point of two reading lists. This step, TS6BS14a and TS6BS14b repair what it found or accepted, so that nothing critical or high is open at the merge (docs/REQUIREMENTS.md section 12). You did not write the code and you do not judge the report in your own favour: a finding you think is wrong is answered with the code lines that show it, and the reviewer decides.

**The split, by the file that is repaired.**

| TS6BS14: into service, and staying there | TS6BS14a: the release and owner work | TS6BS14b: making and removing |
| --- | --- | --- |
| packages/db/src/registry-write.ts (but `resealCredentials`), registry.ts, tenant-db.ts, region-*.ts, regions.ts, role-safety.ts, role-check.ts, isolation-probe.ts, hosts/roles.ts; in create.ts the stages `safe` and `active` and the run without the owner URL; tools/db/databases.mjs, tools/regions/**; the staff side: packages/server-admin/src/**, packages/api-contract-admin/src/**; platform migrations 3011 to 3015 | packages/db/src/env.ts, url-scrub.ts, migrate.ts, migrate-targets.ts, versions.ts, online.ts, archive-drop.ts, dated-parts.ts, logs-switch.ts, records-split.ts, snapshot.ts, generated/**; the comment of point A7; the other files of tools/db/**, tools/standby/**, tools/neon-mock/**; tools/checks/ci-workflow.mjs, the two workflows | the rest of packages/db/src/create.ts; hosts/** but roles.ts; `resealCredentials`; tools/db/create.mjs; platform migrations 3016 to 3019 |
| A3, A5, A9, C2, C3, C4, C5, C13, C14, C15, C16 | A1, A4, A7, A8, C1, C12, C17, C18, C19, C20, C21, C22 | A2, A6, C6, C7, C8, C9, C10, C11, C23 |

A point goes to the step its row names, whatever other file its repair touches (C16's line in migrate-targets.ts is yours). Any other finding goes by its file; one in several columns, or in a file the table does not name, is this step's when it is critical or high, else the first later step's that fits. Hand on with `F<n>: TS6BS14a | <file>` or `F<n>: TS6BS14b | <file>`; one with a half in another column is handed on after your half is repaired, and the line says so (`F<n>: TS6BS14b | <file> | here: <test file>, <case>`). Never hand on a critical one that this table gives to you. A point the review did not accept is not built.

## What the points were on 25 December 2026

Read in the code, by reading only; none was run. The review's verdict wins over this list; sequence, test and smallest repair of each stand in the two lists. **Where an entry there has a line "Corrected on 25 December 2026", that line wins over the test and the repair idea above it.**

- **A row comes into service without the full gate.** **C2** staff open a database the operator's command parked (`disabled`, or `draining` with no check at all, the staff half of **A9**). **C3** a checkout older than the running release opens a database that is behind it, through `createDatabase` and `pnpm db:databases set`; only names are compared, not checksums. **C4** the end of `createDatabase` overwrites a state set meanwhile. **C5** staff's `acceptsNew: true` on an `active` database checks no schema. **A9** `setDatabase` asks its gate only for `active` and `--accepts-new true`.
- **A row stays in service unseen.** **C16** `set --state preparing` hides a database that serves tenants from `--all` and the gate. **A3** `platform.databases_state_guard` looks at tenants only; SQL typed by hand can take a row marked `removing` out of `retired`.
- **What the gate looks at.** **A5** it does not ask which database the `client` and `admin` credentials reach, and `set-credential` on an open database logs in with nothing. **C13** the role is read from the URL's text, and a `user` in its query wins at the driver. **C14** attributes and memberships are checked only where the roles are made: read them in the statement that C13's repair makes on the connection; role-check.ts, role-safety.ts and `UnsafeDbRoleReason` (a frozen contract) stay as they are. **C15** the hourly isolation check calls `erp_backup` a defect: it is compared with its own expected line, tested with names that are not `erp_*`; it must not become weaker for any other role, and `erp_owner` gets a line `For HUMAN_TODO:`, no exception: **before the first hosted `pnpm db:create`** the attributes of that role are read on a trial project, because one of them that the strict rule refuses would raise a standing alert on the first Neon database and hide its real defects.

## One cause: one check, or several small ones

C2, C3 and C16, and beside them A9, C4 and C5, share one cause: a row can become or stay serving without the full gate, because the gate stands in one function and only for two of its changes. One check at that transition may close them together; **several small checks are as good, and they are the way when one cannot hold every condition below**. Write all their tests first and see them fail. Each point has its own test either way.

**What into service means:** `state` to `active` from anything; to `draining` from `preparing`, `disabled` or `retired`; `accepts_new` to true. **Out of service:** `active` to `draining`; `active` or `draining` to `disabled` or `retired`; `accepts_new` to false; giving up a `preparing` row. Whatever you build, the builder proves with a case each, and "Design" in the report names the case:

1. **Closing is always possible.** Each step out of service passes for a database whose credentials are missing, do not open or do not connect, that is `behind`, and that has no mark, by the command and by staff. (registry-write.slow.test.ts, "closes a database whatever its credentials are", covers `disabled` and `accepts-new false`; add `active` to `draining`.) Only tenants on it stop `disabled`, `retired` and now `preparing`.
2. **No login while the row is locked.** The gate logs in to a remote database; `tenants_place` waits for the row of `platform.databases`, and every sign-up with it. So: look first, without a transaction; then one short update that holds only if the state is the one that was judged and the credentials are the ones that were looked at (C4). A case changes one of the two between look and update: refused, nothing changed.
3. **No path passes it by:** `createDatabase`, `setDatabase` with each change, staff with each change, an insert (the column defaults are `active` and `accepts_new true`, and the guard fires on `update of state` only), plain SQL as `erp_admin`. For plain SQL as the migrator, say what stops it or that nothing does.
4. **Staff cannot run the gate.** Their procedure runs as `erp_admin` in a transaction that holds the row, and that role cannot read the migrator's credential. So staff open only what a passed gate has left behind, in a place `erp_admin` can read and not write (it has UPDATE on `platform.databases`: a column there proves nothing without a guard; `platform.database_versions` shows how a table is taken from it). `wasGivenUp` stays or is replaced by it, with its cases green.
5. **It stops being true** when `set-credential` stores another `client`, `admin` or `migrator` credential (in the same transaction), and when the creation is given up. `reseal` changes no URL and leaves it. A database that is open goes on serving; `pnpm db:databases set --state active` on it runs the gate again and brings it back. A release that adds files is what `schemaIsOk` asks already.
6. **The rows of today**, in the migration: `active` and `draining` ones are taken as passed, `main` among them, or nobody could close and open them again; `disabled` ones are not, because nobody knows, and staff get a refusal whose way out is the operator's `pnpm db:databases set --state active`, which runs the gate. `preparing` and `retired` ones: not.
7. **Setups, not assertions.** `register` (packages/db/test/migrate/databases.ts) and many tests write `state = 'active'` by plain SQL, and `bfewer` and `twice` in databases.test.ts are opened by staff afterwards: their setups may write what a passed gate leaves. When a trigger would need setups changed by the dozen, the check belongs in the functions.

The small checks, when one does not hold: C16 `preparing` in the guard's list, and `readTargets`; C3 a comparison with `platform.database_versions` in `requireMigrated`; C4 the condition in the update; A9 the gate for `draining` into service; C2 what staff may open (4 to 6); C5 `schemaIsOk` also for `acceptsNew: true`.

**When this gets too much for one context:** the points above and C13 come first. `left`, with the prepared line of the candidates list, are then allowed when the review calls them low: A5's first half (P8), C14 (P9). C3's sequence B is P2 in any case. A half finished repair is worse than a point that is left.

## Read

- autobuild/reports/TS6B-security-review.md (whole). If it is missing, write `STATUS: BLOCKED` with that one reason: only the orchestrator can have it made
- for each finding or accepted point of this step: its files and tests, and its entry in autobuild/reports/TS6B-hardening-list.md (A…) or TS6B-isolation-candidates.md (C…), which name a test and a smallest repair; line numbers there are of 484b13803 or 3c9b4882b, as the list says
- docs/contracts/tenancy.md sections 1.1 to 1.8 where a finding touches a privilege

## Owns

- the files of the first column and their tests; platform migrations 3011 to 3015 (new, additive; 3115 is TS6BS13b's; a function that is replaced starts from its newest body, `git grep -n "function platform.databases_state_guard" -- packages/db/migrations`); packages/db/src/schema/platform.ts, when `platform.databases` gets a column or a check (packages/db/test/registry/functions.test.ts compares the two); docs/DECISIONS.md (new lines at the end)

## Do not change

- autobuild/reports/TS6B-security-review.md and the two lists; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened; no feature is added; what the review calls "no defect", "FINDINGS" or "HUMAN_TODO" is not built

## Rules

- The case named for a repair is **new or changed in this step**: the check compares it with the commit the step began at, and a case that stood there before, word for word, proves nothing.
- **The test first.** For each finding write the test that shows it and run it on the unrepaired code; the report gives the failing line. Then repair. A finding whose test passes on the unrepaired code after a real attempt is reported `not reproduced` with what was tried, and **no code is changed for it**. A critical or high one cannot end so: it is repaired, or `wrong`.
- Each line `F<n> | <severity> | …` of the review gets one line in your report:
  `F<n>: repaired | <file> | <test file> | <title of the case>`, for a low one without behaviour (a comment) `F<n>: repaired | <file> | no test: <why>`;
  **Each accepted point of this step's row in the table gets a line of its own beside it, in the same form with the point's id** (`C3: repaired | <file> | <test file> | <title>`), also when several points are one finding; no two points name the same case, and the check refuses a point without its line.
  `F<n>: wrong | <file:line that shows it>`; `F<n>: TS6BS14a | <file>` or `F<n>: TS6BS14b | <file>`; for medium and low only `F<n>: not reproduced | <what was tried>` or `F<n>: left | <why it would grow this step, and where it goes>`.
- Critical and high are repaired. One that cannot be: `STATUS: BLOCKED`, naming it. A `high` that is handed on must be of that step's column.
- With nothing to repair here, change no code and write `Verify: not needed, no code changed` in place of the full run.
- What needs the owner goes under `For HUMAN_TODO:`, what the threat model must say under `For THREAT_MODEL:`, what is left for another track under `For FINDINGS:` (TS6BS16 writes the three).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"); run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. A case that proves a repair stands in a file this step's gate names (check `gate` in autobuild/plan.json) or, when it is not a slow one, in any file the full `pnpm verify` runs; the check refuses a slow file outside the gate, because nobody would have run it.
- Staff side: an answer never carries a credential or `provider_ref`, the audit row stays in the transaction of the change, and both procedures stay with `owner` only.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- Code under apps/client, apps/worker, packages/server and packages/jobs never names `sweep_tenants`, `billing_notices_claim`, `tenantDatabaseIds`, `configuredDatabaseIds` or `dispatchDatabaseIds`; the region guard of tenant-db.ts, the one on reporting copies too, is never weakened.

## Done when

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14` prints ok
- `pnpm verify` exits 0: one full run to its end (about 50 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s` (or `Verify: not needed, no code changed`, which the gate accepts only when that is so). A reviewer who changed anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- every slow and ordinary test file of the repaired code passes; the gate runs those of the roles, the registry, creation, the versions, the regions, the credential search, the isolation check, the staff procedures and the staff's access to tenants
- `pnpm kpi:k1 --gate` exits 0 (when it needs longer than the limit of its suite: "missed on time, complete run passed" in the report, orders 327 and 402); `node autobuild/steps/ts6b-checks.mjs frozen` prints ok

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`); the code of other tracks in main (TS6A, TS7A, T11F, T12G): a finding there is `left` with its track's name, for the trunk. A critical or high one in TS7B's code or in what the merges of this branch changed is repaired here all the same, because this track's merge would carry it. Documents (TS6BS16).

## For the reviewer

Read the security review first, then this diff. Is each critical and high finding really closed, by a test that fails without the repair (take one repair out and see)? Is every `wrong` and every `not reproduced` really so, or was the test too weak to show it? Take the seven conditions of "One cause" one by one: can a broken database always be closed, does a sign-up ever wait for a login, is there still a way into service (each command, staff, an insert, plain SQL as each role) that passes the check by? Is what was handed on of that step's column?
