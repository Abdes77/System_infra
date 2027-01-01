# TAB4: what every step of this track shares

The AI finds things worth testing, writes a version, starts a small test when that is allowed and can teach something, and staff read in plain words what came out. In code a test is an **experiment**. Your brief and this page are the whole task: do not read `docs/DECISIONS.md`, `autobuild/SPEC.md`, other steps' briefs or other designs unless your brief names them.

## Words

- **Kind**: a sort of thing that can be tested, registered in code (`TestKind`, packages/server/src/experiments/kinds.ts). **Subject**: the one thing a test is about. **Version** `a` is in use, `b` is the new one. **Two homes**: things of the platform (schema `platform`), a tenant's own things (schema `tenant`).
- **Proposal**: one question to the model about one subject and what became of it. Its states and the only ways between them: `due` (chosen, not asked) → `asking`; `asking` → `written`, `refused`; `written` → `refused`, `too_few`, `waits`, `started`, `declined`; `too_few` → `waits`, `refused`, `declined` (never `started`: it has no test yet); `waits` (a draft exists, a staff member has to confirm) → `started`, `refused`, `declined`. `refused`, `started` and `declined` are ends.
- **Unanswered** proposals: `due`, `asking`, `written`, `waits`. A subject has at most one. A `written` one is not an end: the next pass of the runner goes on with it.
- **Two switches**: testing is off (TAB1, for all, a kind or a tenant): nothing starts, whoever asks. The AI's own `on` (`platform.experiment_ai_settings`): the AI asks nothing and starts nothing; staff may still start a proposal.
- **A test of the AI**: its `origin` is `ai`, its `key` is the proposal's id.

## What always holds

1. **The model decides nothing.** It writes a version and a reason. Whether a test starts, wins or goes back is arithmetic and the gate `startGate` of track TAB3. Nothing goes round that gate, no code of this track repeats a rule of it.
2. **A question is asked once.** The row says `asking` before the question. A process that is killed in it leaves the row; it is closed as `refused` with the code `lost`, never asked again.
3. **Money first.** 1 US dollar (1,000,000 micro) is reserved before the question and set to the true cost after the answer, before the answer is used. The true cost is known only when every request that went out is accounted for by one model with a price; else the dollar stays. Nothing used costs nothing: a request the provider refused with an HTTP status of 400 or above gives the dollar back; an answer with status 200 that broke off does not. Months are UTC, and the only clock is the platform database's (`proposalClock`), handed on as `now`.
4. **A tenant's words stay in the tenant.** `platform.experiment_proposals` takes kinds of scope `platform` only and the writer refuses others. A tenant's proposal is a row of `tenant.experiment_proposals`. A question for a tenant's kind holds that tenant's version and results only, on that tenant's route.
5. **For a platform kind no request holds a record, name, address, text or id of a tenant or a visitor.**
6. **The route is always said.** `ask` has no default route; `stepsModelReady(route)` is asked before a row is claimed. No route known, no key: nothing is asked and nothing is written.
7. **Codes, ids and numbers only** in events, audit rows, outbox, alerts, logs and thrown errors. The content of a version and the AI's reason are in the proposal and the test alone. A failure of the model or of a shape becomes an error of our own with a code; the provider's error (it holds the request) is never logged or passed on.
8. **Lock order**: the subject (`lockSubject`), the test's row, the starts of the AI, the rows of the list, and the proposal's row **last**. A platform transaction takes no second connection (the pool has 4): `policyOf`, `baselineOf`, `prepare` and the model are asked before it.

## Why there is no tenant job (settled in the plan)

One run of a job is cut at 20 seconds (`RUN_LIMIT_MS`, packages/jobs/src/run.ts), and `tenantTick` ends at once for a tenant without tests. A question at effort `high` with 4,096 output tokens takes longer and would be cut and paid on every attempt. So all questions, of both homes, are asked by one loop of the staff worker, as playbook research is (packages/server-admin/src/playbooks/runner.ts). That process is `erp_admin`: it works in a tenant through `getTenantDb(tenantId, 'admin')`, as `closeTenantTests` does, and writes the platform's tables itself. So no function of `platform_api` is added, the workspace processes get no right on this track's platform tables, nothing that touches a platform table runs in the client role (the tenant's half of a start does run there, on the tenant's own rows), and no frozen contract changes. The loop also chooses what is asked: a row is written only where a staff worker lives and has a model.

## Rules of the repository

- Tenant data only through `getTenantDb`; tenant writes only through `commitChange` (audit row and outbox entry in one transaction). No SQL names a platform table and a tenant table together. Ids from `newId()` (they sort by time). Money in minor units with its currency. The clock is an argument of every function that decides by time.
- Migrations: additive, `NNNN_words.sql`, 4330 to 4339, never edited once a step that made them is committed.
- **Guards of `main` that ask for a line of yours** (each is a test or a check that turns red, or worse, stays green and leaves something out):
  - a new table or column in schema `tenant`: its name in packages/server-admin/src/lifecycle/export-columns.ts, else it is missing in the export of a workspace without a word; an id of a staff member there is written as `staff` (`REPLACED_VALUES`), with a case in packages/server-admin/test/export-delete/export-delete.test.ts; a name that looks like a secret (`token`, `hash`, `key`) stands with its reason in packages/server/test/export/export-secrets.test.ts. A new table also: `TENANT_TABLES` and the counts of packages/db/test/tenant-tables.test.ts, its row in packages/db/test/tenant-rows.ts, its rights in packages/db/test/client-role.extras.json
  - a procedure that opens a tenant: its name in the row of its access in docs/ARCHITECTURE.md (the table of `staff_access`, rows `tests_read` and `tests_write`), and its entries in packages/server-admin/test/tenant-access/logged.test.ts, which also names each file that opens one and what the files of the experiments may import
  - every staff procedure: packages/server-admin/test/{gate/gate,overrides/no-record-data,experiments/permissions}.test.ts, packages/api-contract-admin/test/contract.test.ts, and `READ_ONLY_PROCEDURES` when it changes nothing
  - an alert rule: the counts of packages/server-admin/test/{fleet,lifecycle}/alert-rules.test.ts and the texts in packages/server-admin/src/fleet/locales/en.json
  - a file that calls the model: packages/server/test/ai/model-callers.test.ts; a new AI task: packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts and its cases
  - what acts for a tenant outside a request: `accountOpen` of `@erp/jobs` with the tenant's billing stage (`tenantNow` in propose/tenants.ts since TAB4M2). While the account is not open nothing is asked, made or started; what only ends or settles goes on; staff may act in every stage
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. Built-in text from a catalog. No new feature key: `experiments.core` is the one. Nothing here may stop a hosted app from starting.
- The two pages of this track are built in TAB4S07c, by rule 16 of autobuild/RULES.md. No other step touches `apps/admin/src/routes` or `e2e`, and nobody adds a row to `autobuild/UI_DEFERRED.md`.
- `packages/server-admin` may not import `@erp/workflow` or `@erp/money` (.dependency-cruiser.cjs): what it needs of them it takes from `@erp/server/experiments`.
- Rule 14 of autobuild/RULES.md: before you write a piece that is not specific to this product, look for it in the repository, then for a maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL). Copy nothing from the projects CLAUDE.md lists. The report says what you looked at (`Rule 14:`).
- Never raise a limit, loosen, skip or delete a test. An exact list in a test may grow by the entry you add; say so in the report.
- **One row for all test files.** `platform.experiment_ai_settings`, the month's sum, the five a day and "the oldest `due` row" are shared by every test file of the database, and files run side by side. A file of this track under packages/server-admin/test that writes the settings, the use or a row of `platform.experiment_proposals`, or runs a pass, takes `await holdAiSettings()` of propose/ai-settings-lock.ts (TAB4S02b) in `beforeAll` (time limit of the hook 600 s, because files wait for each other) and gives it back in `afterAll`. It holds the lock no longer than it needs: pure cases go into a file of their own.
- Known and not yours: `packages/server/test/inbox/ai/kpi.test.ts` may be red at line 166 (order 453). Lists that page by `created_at` or `updated_at` are being repaired (orders 448, 460): page by `id` here.
- No paid model call and no request to any model: `setMockFixtures`, or `modelHooks.languageModel` with `MockLanguageModelV4` (packages/server/src/adapters/model.ts); `setModelStepListenerForTests` records the prompts.
- **A new runtime export of `@erp/server/experiments`** is two lines: in packages/server/src/experiments/index.ts by its name (never `export *`), and in the exact list in packages/server/test/experiments/kinds.test.ts (`Object.keys(index)`, sorted). Both files belong to every step that adds one; types do not count. packages/server never imports packages/server-admin.
- **docs/DECISIONS.md**: where the gate of your step asks for words there, your line holds them letter for letter, on one line and without back quotes inside them. The words are not a line by themselves: the reason stands beside them.
- Existing work of others is not changed beyond what your brief opens. A real fault there: `STATUS: BLOCKED` with file and line when you cannot go on, else a line `Findings:`.

## Working quickly

- Start the database with `pg_ctlcluster 16 main start`. Test with your own files first: `pnpm test <file> …`.
- Commands that share no state run at the same time, at most what 4 CPUs carry: one `pnpm test a b c` for several suites (vitest spreads them), `pnpm db:migrate`, then `--target test` and `--target split` side by side. Two KPI runs never, nothing beside a full verify.
- The three phases: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after the other.
- **Your gate runs exactly the commands under "The gate" at the end of your brief.** `tab4-checks.mjs tests` is one run for stories, attacks and counts; run it yourself before you report. While you build, run single files.
- **Order 1263**: TAB4S04a, S04b, S05e, S07b, S08a and S08b have no whole verify. You run the package tests of the gate yourself, one part at a time, detached, and the report has `Verify: none at this step (order 1263)` and a line for each part with its exit code and counts.
- At TAB4M3, S05c, S07c and S09a last of all one full `pnpm verify`. **The track session starts it and waits for it, you do not** (chain A, 29 December 2026: no agent waits for a run of 90 minutes). When your code is final and every other point of "Done when" is proven, write the report with the line `Verify: runs, the session records its end here` and end with nothing of yours still running. The session runs it on exactly your code and puts `Verify: exit 0 in <n> s` in that place. Red: a builder gets the failing part of the log. Red only in tests the step does not touch, each green alone (KINB9 in packages/server/test/inbox/ai/kpi.test.ts is one): their messages are written down and it runs once more; red again is `STATUS: BLOCKED`.

## The attacks

A security reading of the design named what could go wrong. Each point has one owner; its case is titled `TAB4 attack <n>: …` and stays green to the end (TAB4S08b runs all 20). Those marked T have a second case for a tenant, `TAB4 attack <n> (tenant): …`, written by TAB4S05c.

| n | What must not happen | Step |
| --- | --- | --- |
| 1 | two tenants' questions side by side mix their words | TAB4S05b |
| 2 | a tenant's words end in schema `platform` or in another tenant | TAB4S05b |
| 3 | a workspace process reads or writes this track's platform tables; a tenant reaches another's proposal | TAB4S02a |
| 4 | a price starts on a confirmation of other amounts, also when no code is missing any more | TAB4S07b |
| 5 T | a declined proposal is started | TAB4S04a |
| 6 T | declining after 30 days stops a running test or takes back a winner | TAB4S04a |
| 7 | starting a `too_few` proposal goes round the limits of the AI | TAB4S07b |
| 8 | the AI tests a plan nobody of the staff made while the list is incomplete | TAB4S04b |
| 9 T | a second test starts within the rest, beside a waiting proposal, or after testing or the AI was switched off | TAB4S04b |
| 10 | a forecast that cannot be made counts as "go ahead" | TAB4S03c |
| 11 T | a process killed after `prepare`, the draft or the start makes a second version or test | TAB4S04b |
| 12 | questions at once pass the month's amount | TAB4S02b |
| 13 | an aborted or malformed answer costs nothing in the books | TAB4S05d |
| 14 | a tenant's question goes over the default route in silence | TAB4S05b |
| 15 | text in the data is read as an instruction | TAB4S03a |
| 16 | a platform question shows who a company is | TAB4S03c |
| 17 | proposals or results of a tenant are read without the record, or by a role that may not | TAB4S07a |
| 18 | content reaches a log, an audit row, an event or an alert | TAB4S05d |
| 19 | a slow answer holds up returns and the watch | TAB4S05d |
| 20 | a tenant without any test is never asked for | TAB4S05b |

## For every reviewer

You did not see the work. Read the brief, this page and the diff. A second copy of code this repository already has is a MUST. If you changed a file, run the commands under "The gate" of the brief that the change can touch, and the three phases, until they pass. You do not run the full `pnpm verify`: this replaces 'keep "pnpm verify" passing' of your prompt, because the full run of the next building step covers your change. A repair of an applied migration is a new migration in 4332 to 4339. Your report names the review's result per question of the brief, with file and line.

## The report

autobuild/reports/<step>.md as rule 13 of autobuild/RULES.md says, and these lines: `Verify: runs, the session records its end here`, `Rule 14: …`, `Settled details: …` (what the brief left open and you decided), `For later steps: …` (names, signatures, seams), `Findings: …` or `Findings: none`. Before you build: `grep -nE '^(## )?For later steps' -A15 autobuild/reports/TAB4*.md` and follow what names your step or your files.
