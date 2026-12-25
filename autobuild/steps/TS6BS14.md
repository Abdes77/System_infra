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

Read in the code, by reading only; none was run. The review's verdict wins over this list; sequence, test and smallest repair of each stand in the two lists.

- **A row comes into service without the full gate.** **C2** staff open a database the operator's command parked (`disabled`, or `draining` with no check at all, the staff half of **A9**). **C3** a checkout older than the running release opens a database that is behind it, through `createDatabase` and `pnpm db:databases set`; only names are compared, not checksums. **C4** the end of `createDatabase` overwrites a state set meanwhile. **C5** staff's `acceptsNew: true` on an `active` database checks no schema. **A9** `setDatabase` asks its gate only for `active` and `--accepts-new true`.
- **A row stays in service unseen.** **C16** `set --state preparing` hides a database that serves tenants from `--all` and the gate. **A3** `platform.databases_state_guard` looks at tenants only; SQL typed by hand can take a row marked `removing` out of `retired`.
- **What the gate looks at.** **A5** it does not ask which database the `client` and `admin` credentials reach, and `set-credential` on an open database logs in with nothing. **C13** the role is read from the URL's text, and a `user` in its query wins at the driver. **C14** attributes and memberships are checked only where the roles are made. **C15** the hourly isolation check calls `erp_backup` a defect; it must not become weaker for any other role.

## One cause: weigh this before you repair one by one

C2, C3 and C16, and beside them A9, C4 and C5, share one cause: a row can become or stay serving without the full gate, because the gate stands in one function and only for two of its changes. **One check at that single transition may close them together**: for example a mark in the row that only a passed gate writes and every way into service asks for, or one function all ways go through. That is a proposal, not a decision. Write all their tests first, see them fail, and then take the one check only if you can show with those tests that it closes each point; whichever stays red gets a repair of its own. Weigh, and write the answer into the report under "Design":

- who can write such a mark: `erp_admin` has UPDATE on `platform.databases`, so a mark it can set itself proves nothing;
- when it stops being true: a credential replaced (A5), a release that added files, a row given up; and what the rows that are `active` today get in the migration, `main` first;
- what a trigger cannot do: it reads `platform.database_versions`, but it logs in nowhere and sees no checkout (C3 needs the comparison in the command);
- that a trigger which refuses `active` breaks setups: `register` (packages/db/test/migrate/databases.ts) and many tests write `state = 'active'` by plain SQL. No assertion is loosened for it; when setups would have to change by the dozen, the check belongs in the functions;
- that `preparing` belongs in the guard's list for a database with tenants in either design, and a `preparing` row with a tenant stays in `migrationTargets`.

## Read

- autobuild/reports/TS6B-security-review.md (whole). If it is missing, write `STATUS: BLOCKED` with that one reason: only the orchestrator can have it made
- for each finding or accepted point of this step: its files and tests, and its entry in autobuild/reports/TS6B-hardening-list.md (A…) or TS6B-isolation-candidates.md (C…), which name a test and a smallest repair; line numbers there are of 484b13803 or 3c9b4882b, as the list says
- docs/contracts/tenancy.md sections 1.1 to 1.8 where a finding touches a privilege

## Owns

- the files of the first column and their tests; platform migrations 3011 to 3015 (new, additive; 3115 is TS6BS13b's; a function that is replaced starts from its newest body, `git grep -n "function platform.databases_state_guard" -- packages/db/migrations`); docs/DECISIONS.md (new lines at the end)

## Do not change

- autobuild/reports/TS6B-security-review.md and the two lists; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened; no feature is added; what the review calls "no defect", "FINDINGS" or "HUMAN_TODO" is not built

## Rules

- The case named for a repair is **new or changed in this step**: the check compares it with the commit the step began at, and a case that stood there before, word for word, proves nothing.
- **The test first.** For each finding write the test that shows it and run it on the unrepaired code; the report gives the failing line. Then repair. A finding whose test passes on the unrepaired code after a real attempt is reported `not reproduced` with what was tried, and **no code is changed for it**. A critical or high one cannot end so: it is repaired, or `wrong`.
- Each line `F<n> | <severity> | …` of the review gets one line in your report:
  `F<n>: repaired | <file> | <test file> | <title of the case>`, for a low one without behaviour (a comment) `F<n>: repaired | <file> | no test: <why>`;
  `F<n>: wrong | <file:line that shows it>`; `F<n>: TS6BS14a | <file>` or `F<n>: TS6BS14b | <file>`; for medium and low only `F<n>: not reproduced | <what was tried>` or `F<n>: left | <why it would grow this step, and where it goes>`.
- Critical and high are repaired. One that cannot be: `STATUS: BLOCKED`, naming it. A `high` that is handed on must be of that step's column.
- With nothing to repair here, change no code and write `Verify: not needed, no code changed` in place of the full run.
- What needs the owner goes under `For HUMAN_TODO:`, what the threat model must say under `For THREAT_MODEL:`, what is left for another track under `For FINDINGS:` (TS6BS16 writes the three).
- Nothing is created at a real host and no live key is used: unset `NEON_API_KEY` in every command you run.
- A new test file that creates or migrates a database is named `*.slow.test.ts` (docs/HOWTO.md, "Add a dated table"); run it with `ERP_SLOW_TESTS=1 pnpm test <file>`. A new file is not in this step's gate: put the case into a file the gate names (check `gate` in autobuild/plan.json), or say in the report where it runs.
- Staff side: an answer never carries a credential or `provider_ref`, the audit row stays in the transaction of the change, and both procedures stay with `owner` only.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error of this code is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.
- Code under apps/client, apps/worker, packages/server and packages/jobs never names `sweep_tenants`, `billing_notices_claim`, `tenantDatabaseIds`, `configuredDatabaseIds` or `dispatchDatabaseIds`; the region guard of tenant-db.ts, the one on reporting copies too, is never weakened.

## Done when

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14` prints ok
- `pnpm verify` exits 0: one full run to its end (about 30 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s` (or `Verify: not needed, no code changed`, which the gate accepts only when that is so). A reviewer who changed anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`
- every slow and ordinary test file of the repaired code passes; the gate runs those of the roles, the registry, creation, the versions, the regions, the credential search, the isolation check, the staff procedures and the staff's access to tenants
- `pnpm kpi:k1 --gate` exits 0 (when it needs longer than the limit of its suite: "missed on time, complete run passed" in the report, orders 327 and 402); `node autobuild/steps/ts6b-checks.mjs frozen` prints ok

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`); the code of other tracks in main (TS6A, TS7A, T11F, T12G): a finding there is `left` with its track's name, for the trunk. A critical or high one in TS7B's code or in what the merges of this branch changed is repaired here all the same, because this track's merge would carry it. Documents (TS6BS16).

## For the reviewer

Read the security review first, then this diff. Is each critical and high finding really closed, by a test that fails without the repair (take one repair out and see)? Is every `wrong` and every `not reproduced` really so, or was the test too weak to show it? If one check was put at one place: does each of its points have its own test, and is there still a way into service (each command, staff, plain SQL as each role) that passes it by? Is what was handed on of that step's column?
