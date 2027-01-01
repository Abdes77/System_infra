# TPREP1: what holds for every step

Read this page before your brief. Where a brief says something else, the brief wins. The specification is `autobuild/SPEC.md`; the design is `docs/design/part-50.md` (read only the sections your brief names; they hold the exact names). `autobuild/RULES.md` holds as always.

## Main has moved on since the specification was written (read at main 4117a9995)

- **In main**: `packages/settings-registry`, `packages/units`, `module_panels` with `registerRecordPanel` (TIP14), the assistant's rules of part 46 with the check `assistant-actions`, `safePicture` (`@erp/server/images`).
- **In main since the merge of 31 December 2026**: TIP1 (`packages/industry-packs`), the check `neutral-words`, the pages `/settings/modules` and `/settings/modules/<module>` of TUI08 (HOWTO, "Show a module's settings"). **Built on this branch**: `packages/preparation`, `packages/server/src/checklists`, `packages/server/src/files/take.ts`.
- **Not in main**: TIP2, TIP8, TIP11, `packages/server/src/privacy/`, `tenant.redactions`, every track of part 60 (`@erp/module-registry`, `StandardPage`, `blockPanel`, `blocks.general`), T12I. Use nothing of them and leave no import, flag or comment that waits for them. `$t(words:…)` works only inside `packages/industry-packs`, which no package may import yet. Write "unit" as the neutral word.
- **Checks of `pnpm check` a brief may not name**: `automations-registered` (every `defineSchedule` name stands in `packages/server/src/automations/exceptions.json`); `neutral-words` (no trade word in `packages/*/src`, `apps/*/src`, `packages/*/locales`, `packages/db/migrations`, in identifiers too; list `tools/checks/neutral-words.json`; new code adds nothing to its allow list); `personal-tables`; `log-tables` (no SQL that names `tenant.audit_log` or `tenant.outbox` outside `packages/db` and tests: use `writeAuditEntry` and `writeEvent` of `@erp/db`).
- If main was merged into the branch meanwhile and one of them is there now, use it and say so under `Deviations:`.

## What is built on (existing code first)

| Need | Taken from |
| --- | --- |
| A thing that hangs on any record | the pattern of `packages/server/src/comments/store.ts` (`store.get`, `holdReadable`, refusals as `not_found`); `mayWrite` and `holdReadable` of `@erp/records` |
| Writing, repeated commands | `commitChange`; `claimCommand`, `completeCommand` (`packages/db/src/command-log.ts`) |
| Schemas | `zod`, `LocalizedText` as the configuration uses it |
| Uploads, scan, sweep, signed addresses | `packages/server/src/files/`, `procedures/files.ts`, `jobs/file-jobs.ts`, `adapters/object-store.ts` |
| Pictures in the browser and on the server | `packages/runtime/src/assistant/files.ts` (canvas, SHA-256, one PUT); `safePicture` |
| PDF | `buildDocument` of `@erp/print/html` (used in `packages/server/src/print/build.ts`), `renderPdf`; the job of `packages/server/src/print/outputs.ts` as a pattern |
| Jobs, restore | `@erp/jobs` (`defineJob`, `onEvent`, `{ again }`), `registerRestoreReplay` |
| Keyed hashes | `hkdfSync` and `createHmac` of `node:crypto`, the key ring of `connectors/secret-box.ts` |
| Screens | `@erp/ui`, `module_panels`, `registerShellEntries`, `PageFrame`, `FormDrawer`, `@dnd-kit/core` (MIT, in the catalog) |

No new package is needed. Whoever finds one is, follows builder rule 14 and `THIRD_PARTY.md`.

## Rules of the code

- The order inside every procedure: feature on; the subject read with the **person's own** record store (`get`; else `not_found`); then in the one transaction the locks, the right again, the write, audit row and event.
- **The order of locks, everywhere in this track: (1) the rows of the records the right comes from, by type and id (`holdReadable` holds a row `for key share`; every write of a record takes it `for update`), (2) checklists by id, (3) their files by id.** A module that calls us inside its change holds records first too, so nobody waits in a circle. After (2) look again: is the checklist there, is the record still one of its subjects. `mayWrite` inside a transaction gets the handle of that transaction, `{ tenantId, read: (fn) => fn(tx) }` (as `packages/server/src/api-keys/store.ts`, `holderNow`): never a second transaction while a lock is held. No lock is taken that comes earlier in the order than one already held.
- Nobody imports `@erp/records/system`; `system-importers.allow.json` stays as it is. The same `not_found` for an unknown id, another company's id and a record one may not read.
- Tenant rows only through `getTenantDb`, writes only through `commitChange`, ids from `newId()`, times in UTC, no SQL that joins platform and tenant schemas. Never write the name of a record table by hand (HOWTO, "Name a record table in SQL").
- Audit rows, events, logs and errors hold ids, item keys, versions, counts and states: never an answer, a note, a name or an address.
- **A handler asks for the caller's context before it looks at the input** (S05's first full verify was red on this, an hour and a half lost). Every step with a new procedure runs `packages/server/test/api-keys/access.test.ts` with its own tests, before the full verify.
- **A new procedure** has in the same step: contract with `feature: 'checklists.core'` and `effect`; its K1 input in `packages/server/test/isolation-inputs/checklists.ts`; a K2 case for each right in `packages/permissions/test/matrix/part-50.test.ts` (oracle beside it, as `part-40.test.ts`); its row in `packages/server/src/assistant/rules/checklists.ts` with title and card labels in both language files (HOWTO, "Tell the assistant about a new procedure"). **The class of a changing procedure is `always`** (`never` for `.erase`): the class `write` of the design is a closed list in main, and this track adds nothing to `WRITE_ROWS`.
- **A new job** has: `feature: 'core'` (it asks for its key itself where the design says so), its `account` (`packages/server/src/jobs/accounts.ts`, `packages/jobs/src/account.ts`), its line in `registerServerJobs()`, its K1 case in `packages/server/test/isolation-jobs/checklists.ts`.
- **A new table or column** has: `TENANT_TABLES`, `schema/tenant.ts`, `tenant-rows.ts`, `client-role.extras.json`, `TENANT_COLUMNS` in `packages/server-admin/src/lifecycle/export-columns.ts` (HOWTO, "Add a tenant table"). Migrations are additive and use 5000 to 5009 only.
- A list that several tracks add to gets one line in the order of the key, and nothing there is moved or tidied.
- Texts from the catalog (`packages/i18n/locales/en.json`, then `pnpm i18n:test-language`), language maps for what a company writes, `start/end`, colours from tokens.
- **Blocks first** (builder rule 17). Each screen brief says what the screen is made of and which `NOT FROM BLOCKS` line the report carries.

## Proof, before you write the report

`C` below is `node autobuild/steps/tprep1-checks.mjs`. This machine has 4 CPUs and 15 GB.

1. `C both 'pnpm test <all paths of the step>' '<further check>'…`: the step's tests in **one** vitest run (it spreads the files over the CPUs) beside one lane of `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the further checks. Both sides run to their end; it prints every exit code and fails when one fails, or when a path holds no test. While you work, run single files with `pnpm test <file>`.
2. **Alone on the machine**: `kpi:*`, `node tools/kpi/preparation.mjs`, `pnpm test:e2e` and every other browser suite, a full verify, a second vitest run (they share `erp_test`). Not beside anything while `.tmp/verify/` is still to be read: each `--only` empties it. `pnpm bundle:report` measures bytes, not time: it may run beside one `pnpm test`, never beside typecheck, lint or check (it writes `dist`).
3. `kpi:k1` and `kpi:k2`: `C prune` first (counts the tenants, prunes, vacuums, counts again).
4. When 1 is green and the code is final: **the whole gate of `pnpm verify`, in its eleven parts** (typecheck, lint, check and the tests in eight shards, as GitHub runs them; HOWTO, "Keep pnpm verify under its limit"). A plain `pnpm verify` cannot end here: it needs over 7,200 s, after which this machine ends every process tree.
   - **Start:** `node autobuild/steps/tprep1-checks.mjs verify <id>` (answers within a minute). It prunes first.
   - **Wait:** `node autobuild/steps/tprep1-checks.mjs wait <id>`, in the foreground with the tool's timeout at 600,000 ms, **again and again while it exits 3**. It also starts the next part, each as a process of its own, so nothing goes on for long without it; never put it in the background or in a loop of one command. Exit 0: all green, its last line is `exit 0 in <seconds> s, …`. 1: a part is red, or the code changed. 4: a part died without its end; nothing runs any more.
   - A shard takes about 15 minutes, all of it a good two hours; over 1,000 s is no failure. The shards run one after another, because they share the test databases and two test workers already bring cases to their 5 s limit. Meanwhile run no other test, no `C both` and no `node tools/verify.mjs`: each empties `.tmp/verify/`.
   - **After 4, or after a red part:** `verify <id>` once more runs only the parts that are not green on this same code. A part that was red twice on the same code is refused. To stop early (a red part is yours to repair): `node autobuild/steps/tprep1-checks.mjs verify-stop <id>`.
   - Kept: `.tmp/<id>-verify.log`, `.tmp/<id>-verify.json` (the eight reports as one) and in `.tmp/<id>-verify/` the log and report of every single run; delete none of them. **The gate reads them**: all eleven parts green on one and the same code, unchanged since, and every test file of `npx vitest list --filesOnly` in the reports exactly once. So any later change of code, a comment too, means all parts again; only `tools/test/count-baseline.json` is written after it. Every build step has its own run; none is covered by another step's.
5. Fix what is red and yours. A red test of another package: alone once (`pnpm test <file>`, while no part runs), then `verify <id>` once more, both reported. Never repeat until it is green. **Every red run, and every one that did not end, stands in the report**, also when it was green later: copy the lines `Red run: …` of `.tmp/<id>-verify.log` as they are; the gate compares them.
6. Stop every server and process you started, by its id.

The report has, each at the start of a line: `Verify: exit 0 in <seconds> s` (the seconds of the log's last line); `Test tenants: before <n>, after <m>` (the log's first line); each `Red run: …` of the log; for a screen `NOT FROM BLOCKS: …`; `Decision: …` for each choice the brief left to you (TPREP1S16 copies them to `docs/DECISIONS.md`).

**Size of the first load** (steps with a screen): `pnpm bundle:report` after your work. "Before" may be taken from the report of the previous screen step only if that reading was made at the very commit you start from (`git diff --quiet <its commit> HEAD -- packages apps`); else measure it. Both with their commit in the report.

**Main as the track knows it**: `C base` prints the commit the track is compared with (the last `main` merged into the branch, else `4117a9995` where it began). `origin/main` is not there in this checkout.

## Tests

- A test fails without the step's code. Use `tools/test/work.ts` to count work; no test compares wall-clock time. No sleep: an injected clock or the event.
- A file that builds an index concurrently calls `ownDatabase()` (`packages/db/test/migrate/support.ts`); one that shows the visual editor ends with `afterAll(puckTimersOver)`; one that changes process-wide things (a `register…` seam, an environment variable, a mock) undoes them in an after hook, as `ISOLATION_PATTERNS` of `vitest.config.ts` asks.
- New test files: after the full run write the count baseline anew from its report: `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/<id>-verify.json` first (nothing lost), then `--write tools/test/count-baseline.json .tmp/<id>-verify.json`.
- Every register function answers a function that removes what it registered.

## For the reviewer

You did not see the work. Follow the rules for reviewers of `autobuild/RULES.md`. Run point 1 of "Proof" with the step's paths, **never a whole verify**; `C report <id>` before you write your own report says whether the builder's full verify is real and of this code. A change of yours after it is named in your report with the tests you ran for it. List every changed file under `packages/*/test/contract/**` and `docs/contracts/**` by its full path.

**Where the brief says "Owed on Fable"**: this review belongs on Fable by the rules and is done by you on Opus, high. Besides your report you add **one line at the end of `autobuild/FABLE_OWED.md`**, which that brief allows you: `- TPREP1 <step id>: <what Fable was to do> (ran on opus high) — commits: git log --oneline --grep '^<step id>'; report autobuild/archive/TPREP1/reports/<step id>.review.md`.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- Old: "Not in main: … every track of part 60 (`@erp/module-registry`, `StandardPage`, `blockPanel`, `blocks.general`)". New: **TBLK1 is in main, and only TBLK1.**
  - There: `packages/module-registry` with an empty list (`packages/module-registry/src/modules/index.ts:6`), the types and hooks of `BlockRuntime.modules` (`packages/blocks/src/modules.ts`), the feature key `blocks.general` (off, in no plan), `@erp/ui/page-parts`, `@erp/ui/problem`, the checks `blocks-first` and `module-catalogue` (`tools/checks/index.json`).
  - **Still not there**: `StandardPage` and `blockPanel` (the names occur only in `tools/checks/blocks-first.mjs` and its test), the blocks `layout`, `lines`, `summary`, `settings`, `list` over a module's view, every `views.*` procedure. Nothing gives a block `modules` (`docs/ARCHITECTURE.md`, "Blocks first: the check and the names (track TBLK1)"). So no screen of this track can be made of them.
- The rule that applies is therefore **R-B** of `docs/design/part-60.md` section 11 ("as planned, converted later", for a step that starts before TBLK5 and TBLK6 are in main); row TPREP1 is line 405: filling in stays code; panel and template editor as planned, converted by TBLK12.
- Add to "Checks of `pnpm check` a brief may not name":
  - `blocks-first`: every coded address, module block, record panel and settings table needs its line in `tools/checks/blocks-first-allow.json` (HOWTO, "Hand-coded screens: the list and its check"). It concerns S13 and S14.
  - `module-catalogue`: concerns nobody here. Declare no view and no operation: a view is refused without its procedure `views.<module>.<name>` (`tools/modules/catalogue.ts:140`), and a name is permanent once in main (`:196`).
- Old: "`origin/main` is not there in this checkout". New: it is there (76bcacd23a), and `blocks-first` compares with it. `C base` now prints 76bcacd23a.
- First load of the client, limit 350 kB (`tools/bundle/report.mjs:23`): last documented readings 341.96 kB (`docs/KPI_LOG.md`, TINB4S10a, K6) and 342.57 kB (TBLK1S09). None is of 76bcacd23a itself, so measure "before".
- New: the page runtime is also in `apps/portal`. `pnpm bundle:report --app portal` has limits of its own, 250 kB and 330 kB with the runtime (`tools/bundle/report.mjs:25-26`); last reading 194.9 and **320.59 kB** (`docs/KPI_LOG.md:3542-3543`).
