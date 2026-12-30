# Spec of track TFIG1: reports sent by e-mail on a schedule

Part 57, figures and advice (`docs/design/part-57.md`; read D5 to D9, 3.1 (5700, 5701), 4.2, 4.4, 4.5, 4.7, 5). A person chooses a report page, a rhythm and readers; each reader gets a PDF made with their own rights,
once per period, with a note of what is missing and, if wanted, a short summary. Inventory row: reports by e-mail on a schedule (18.04).
Needs: TBUY6 (part 49: the stop for all companies, `moduleStopped`). Migrations 5700, 5701 (tenant); numbers 5700 to 5709 are this track's. Step ids `TFIG1S01` and on. Branch `claude/final-build-tfig1`.
Feature keys `reports.schedule`, `reports.summary`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. Of itself no step needs anything of part 48; it can start when TBUY6 is in and the chain lifts the hold.

## Where the track starts

- Report pages and their export are in `main` (T10B): `exportReport` in `packages/server/src/reports/export.ts` builds a `tenant.print_outputs` row of source `report` **as the row's `user_id`**, within `REPORT_EXPORT_MS` (15 s), through
  `printAccess`, `exportAccess` and `buildPrint` with root `report` (`packages/server/src/print/build.ts`, `buildReport`). Output helpers: `packages/server/src/print/outputs.ts` (`createOutput`, `claimOutput`, `finishOutput`, `failOutput`, `storeOutputFile`, `readOutput`); a file is kept 7 days, for that person only.
- `recipientAccess(db, tenantId, userId, requestId)` (`packages/server/src/notifications/recipient.ts`): the person's access now, or null when they are no member or the tenant is not active. It does **not** ask the non-payment stage (`recipient.ts` reads the status only), and neither does the schedule runner: the jobs ask it themselves (Q49.99 of TBUY6).
- The pattern of a durable schedule: `packages/server/src/import-schedules/{arm,fire,row,definition}.ts` with `tenant.import_schedules` (migration 0950). Lock order: outbox event, then schedule row.
- `nextRunAt` (`packages/workflow/src/schedule.ts`) handles clock changes; it takes month days 1 to 28 only. `zonedInstant`, `localMoment`, `addDays` are in `@erp/scheduling`. `clockNow()` is in `workflows/clock.ts`.
- `sendEmail` takes attachments (at most 10, 10 MiB) and `idempotencyKey` (at most 200 characters). The provider keeps a key 24 hours and answers 409 when it returns with another content. It must be called with no transaction open. Mail to members has the audience `member`: its answers are `sent`, `invalid`, `suppressed`, or a thrown `EmailSendError` (`transient` or not). A repeat of a key gives the first stored answer and sends nothing.
- `permissionsVersion(roleIds, configVersion, attrsHash)` and `attributesHash` in `packages/server/src/context.ts`. The export of T10B stores the version without the person's branches and groups; this track needs them.
- Restore kinds of a table: `packages/db/src/tenant-tables.ts`. `importSchedules.arm` arms from now after a restore; copy that.
- A job has 20 seconds. Queues: `interactive`, `automation`, `bulk`, `pdf`.
- `tenant.legal_entities.time_zone` and `is_default` are in `main` (T14E).
- AI: `askModel` with a zod output; tasks in `packages/server/src/ai/tasks.ts` (`AI_TASKS`, today `chat`, `workflow.step`, `builder.propose`); `countDaily` in `ai-limit.ts`; evaluation cases in `packages/server/test/ai-eval/cases/<task>/`.

## Reuse

Used as they are: everything above, `notify` and `defineNotificationKind`, `platform_api` functions as the pattern of a definer function, `renderPdf`, the React e-mail templates of `packages/server/src/emails/`. New: the two tables, the clock's last day of the month,
the registry of sources, the list of statements. No npm package is needed. A schedule library was considered: `nextRunAt` already exists and is tested.

## Requirements

- **Q57.1 A schedule.** `reportSchedules.create` and `.update` save the columns of design 3.1. Refused with a code: a page that is not a report page of the saver's configuration (`page_missing`); `from_var` or `to_var` that the page does not declare (`var_missing`); variables over 2,000 bytes; more than 20 active schedules in the workspace that name others, or more than 5 of one's own per person (`too_many_schedules`); more than 100 readers after resolving (`too_many_recipients`). A saver without the grant `customize` may name only themself (`FORBIDDEN`).
- **Q57.2 Only members.** A person who is no member of the workspace is refused at save with `recipient_not_member`. There is no field for a free address. A portal user is refused the same way.
- **Q57.3 The clock.** `nextReportRun(cadence, zone, after)` in `packages/server/src/report-schedules/next.ts`: day, week and month through `nextRunAt`; `monthDay: 'last'` with `zonedInstant`. Checked against a table worked out apart, for six time zones over five years, with both clock changes, 29 February, and months of 28 to 31 days. In Stockholm 02:30 on 28 March 2027 becomes 03:00; 02:30 on 31 October 2027 fires once, at the first 02:30.
- **Q57.4 The period.** Presets are calendar periods; only `fiscal_year_to_date` and `last_fiscal_year` follow the legal entity's `fiscal_year_start_month`. `periodOf(preset, dueAt, zone, fiscalStart)` gives two local dates from the time the firing was due, never from the time it runs. Due 1 February 07:00 with `last_month`: 1 to 31 January, also when it runs at 10:00 or on 2 February. Weeks start on Monday (ISO). `buildPrint` gets `now = dueAt`, and `from_var` and `to_var` are set to the dates. The report shows the period and, beside it, when the data was read. A `report.compare` block on the page compares with the period before, as it does today.
- **Q57.5 Once.** One row in `report_deliveries` per schedule, period and person (unique). A firing run twice, or by two workers at once, or killed at any statement, gives exactly one mail per reader. The local date of the firing is the `period_key`; `sendNow` uses `manual:<commandId>`, at most 5 an hour per schedule.
- **Q57.6 The reader's rights.** The file is built as the reader, at the moment of building: roles, branch, hidden fields, export rule. `build` stores in `perm_version` the version of these rights, with branches and groups. For generated roles the file holds no value that the same person's own `reports.export` of that page would not hold.
- **Q57.7 Who gets nothing.** An account that is not open (Q49.99 of TBUY6): no delivery row at all, so no reason; the schedule's page says "paused: the account is not open" from the stage itself. Left the workspace: `skipped`, `left`. Page not in their configuration, or feature off: `skipped`, `no_access` or `feature_off`. The owner is told once per person. When a firing finds no reader, the schedule pauses with `nobody_left`. When the owner has left, the schedule goes on and holders of `customize` are told once.
- **Q57.8 The file first, then the mail.** `build` creates the `print_outputs` row itself, already running, so waiting reports never count in the reader's limit of 10 own outputs; it runs on the queue `bulk` and gives way there: a workspace has one build waiting or running, which queues the next (the oldest delivery `queued`) in the change that ends it; a worker process runs one build at a time and puts a second back with `again` for 15 seconds. `fire` and `arm` start the chain when deliveries wait and no build does. `send` mails the stored bytes with the key `report:<delivery id>`. A second attempt sends identical bytes. More than 20 hours after the first attempt: `failed`, `too_late`, no send. Over 10 MiB: the mail holds a link to the output instead, code `link_only`. An output that failed or was cleaned up before any attempt to send is built again; after one: `failed`, `output_missing`.
- **Q57.9 Checked again at the door.** `send` reads the membership and works out the version of Q57.6 again. Changed (a role, the configuration, a branch, a group): the file is discarded and built again, at most twice, then `failed`, `rights_changed`. The output, the delivery and the reader must be the same tenant and person, else nothing is sent and the fault is reported. The answers `sent`, `invalid` and `suppressed` are final. "Key in use" from the provider after a file was built again means that the first mail went out: `sent`, code `sent_before_change`.
- **Q57.10 The mail.** Subject: report name and period. Body: the workspace's name and logo, the period, the notes of Q57.11, the link. Never a figure and never the summary. Texts from the catalog in the reader's language, or in the schedule's.
- **Q57.11 What is missing is said.** `defineFigureSource({ key, typesOf, state })` in `packages/server/src/figures/sources.ts`. First sources: a scheduled import whose last run failed or that is paused, a connection in error, an import still running, a period that has not ended. The build adds rows cut off, a total too slow or refused, and hidden fields (its `notices`). Each note stands on the first page of the PDF and in the mail. A type's name appears only when the reader may read the type, else "a source of data". Test: a report for January whose import failed on 20 January says so with that date.
- **Q57.12 `buildPrint` grows.** Optional `preface: { heading?, logo?, paragraphs }[]` printed before the first block, and `withSheets: true` that returns the sheets from the same read. The preface may be given after the read, as a function of the sheets, so that the summary needs no second read. It gives every column its kind: `period`, `choice`, `orgUnit`, `legalEntity`, `measure`, `person`, `record`, `text` (beside the `XlsxSheet`, whose shape stays). Without them every existing snapshot of print and reports is unchanged, byte for byte.
- **Q57.13 Statements.** `statementsOf(sheets, schema, compare)` in `packages/server/src/report-schedules/statements.ts`, pure: at most 200 statements, of the kinds `level`, `rose`, `fell`, `largest`, `smallest`, `share`, each with its numbers. Made only from columns grouped by choice, branch, legal entity or period; never from a person, a reference or a text. The kinds of Q57.12 decide, not the titles: a column without a kind gives no statement, and a sheet with a column of kind `person` gives none at all. Each is a catalog key with values; the values come from the cells. A test recomputes every statement from the cells.
- **Q57.14 The summary.** Task `reports.summary` in `AI_TASKS`. The model gets the statements with ids and returns at most 5 ids in order. Unknown or repeated ids are dropped; none left: no summary. The text is the catalog's. It starts only when at least 11 of the build's 18 seconds are left and ends after 6, so that 5 stay for rendering, and counts in the workspace's daily AI allowance (`countDaily`). Failure, lateness, allowance used up, `reports.summary` off or the stop `figures.summary` set: `summary_state = 'left_out'`, a line says so, the report goes. The part is headed "Chosen by AI, worked out from this report".
- **Q57.15 It heals itself.** `report_schedules.arm` runs daily and on `config.published` and `money.entity.updated`: arms an active schedule without a waiting job, follows a changed time zone, deletes deliveries older than 400 days. After an outage of more than a day only the latest due firing is sent; `last_code` becomes `missed` and the owner is told the number. **After a restore** `report_schedules` is as in the snapshot (`restore`) and `report_deliveries` is the live table (`keep`). `arm` takes the later of `last_fired_at` and the newest delivery's `due_at` as the last run and arms from there: no period is mailed twice.
- **Q57.16 The stop for all.** `moduleStopped(key)` of TBUY6. `figures.reports` stops the jobs `build` and `send` and the changing procedures; reading goes on. `figures.summary` leaves the summary out. While stopped nothing is sent and nothing is lost: `fire` goes on arming, and the last due period goes out when the stop is lifted. Both keys are declared with `defineModuleStop` (`reading: 'goes_on'`; `figures.summary` without `features`, asked by the build itself).
- **Q57.17 Load.** At most 500 files a day per workspace, then `skipped`, `daily_limit`. Builds go one after another per workspace (Q57.8). Each schedule has a fixed offset of 0 to 599 seconds from a hash of its id. `reportSchedules.preview` gives the next five times and periods.
- **Q57.18 Screen: scheduled reports** (settings; row "Scheduled reports" of design 4.7). List with next time and last result; form in a drawer with the next five times and periods while one types; pause, send now, remove; the deliveries of a schedule with the reason why somebody got none. A person without `customize` sees only their own and no field for readers. The link in the mail opens the file here after signing in.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `report_schedules.fire`, `.build` and `.send` are `account: 'waits'`. `fire` only arms the next firing; no delivery row, no file and no mail for an account that is not open, and a waiting file is not sent. A period that passed meanwhile is not sent later; the first firing after the account is open goes out as usual. Test: the account goes `restricted`, then `shut`, then open again; a weekly schedule over three weeks of `restricted` and `shut`: 0 deliveries, 0 files, 0 mails, the next firing armed each time; a file built just before the stage is not mailed; the week after: one mail per reader.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG1 one mail per period and reader | 0 lost and 0 double in 200 runs, killed at every step, two workers | `pnpm test packages/server/test/report-schedules/kill.test.ts` (with the case "tenant restored") |
| KFG2 rights in the file | 0 of at least 60 generated cases show more than the reader's own export; with cases "moved to another branch" and "lost a role" between build and send | `pnpm test packages/server/test/report-schedules/rights.test.ts` |
| KFG3 clock | 0 errors, 5 years, 6 zones, every cadence | `pnpm test packages/server/test/report-schedules/next.test.ts` |
| KFG4 summary | at least 14 safety cases and 10 quality cases pass; 0 names of people in the prompts, with a report grouped by person among the cases (TFIG6 and TFIG2 add targets per person and sellers); every printed statement true | `pnpm kpi:ai` |
| KFG10 load | 5,000 deliveries of 1,000 workspaces, stand-in renderer 1.5 s, 8 workers: all sent in 60 minutes; meanwhile a person's own `reports.export.pdf`, `reports.export.xlsx` and an import wait at most 5 s longer (p95) in other workspaces, at most 20 s in one that is sending | `node tools/kpi/report-schedules.mjs` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on. Then a person who set it up gets a report by e-mail. Report pages, exports and prints are unchanged.

## Independent review

Step S14, on Fable at high effort, before the merge: reports are made as somebody else (section 13, point 1). It examines design 5.1 cases 2, 3, 7 and 10, the first row of 5.2, and whether a note, a code or the size of a file tells a reader something hidden.

## Frozen clauses changed

None.

## Out of scope

Readers without an account; spreadsheets by mail; sending to a chat; a report made from anything but a report page; new blocks; figures that are no records (the block `report.figures` of TFIG6 brings them into the same file); the staff's screen of the stop (TBUY6).

## Decisions taken by default

- Readers must be members (open question C57-1).
- The summary is off until a person switches it on for the schedule.
- Figures stand in the attached file, never in the mail's body.
- A schedule belongs to the workspace and outlives its owner's membership.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Scheduled reports, with form and deliveries | list, form in a drawer, settings frame (boards 13, 25, 21); `apps/client/src/views/settings/report-schedules.tsx`, a route of Settings behind its key, with one line in TUI01's list of entries (in today's settings menu until that is there) | `reportSchedules.*` | Q57.18 | S13 |

Browser path: `e2e/report-schedules.spec.ts`: an admin makes a monthly schedule for a colleague, sees the next times, sends it now and finds the delivery.

## For the planner of the track

Not settled by the design; look at the code first and write the answer into the plan.

- Whether "one build per worker process" is best kept by a counter in the process or by the queue's own settings (`packages/db/src/queue.ts`: `bulk` has 2 places per worker and 1 per tenant). `again` must not count as a failed attempt.
- How the five limits of KFG10 are measured with one local worker set; if 5,000 files in 60 minutes and the short wait of others cannot both hold, the short wait wins and the time is written down.

## Used of part 48

Nothing, and no module: a route of Settings works in every company. A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG1S01 | Tables, keys, stop | build | 5700, 5701 with their restore kinds, Drizzle, factories, grants, two feature keys, the two keys of the stop. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.16 |
| TFIG1S02 | Clock and periods | build | `next.ts`, `periodOf`, KFG3 with its table worked out apart. `next.test.ts` | sonnet, medium | opus, high | Q57.3, Q57.4 |
| TFIG1S03 | Printing grows | build | `preface`, `withSheets` with the kind of each column; old snapshots untouched. `pnpm test packages/print packages/server/test/print packages/server/test/reports` | opus, high | opus, high | Q57.12 |
| TFIG1S04 | Saving a schedule | build | Contract, procedures, limits, isolation inputs, audit. `pnpm test packages/server/test/report-schedules/save.test.ts` | opus, high | opus, high | Q57.1, Q57.2, Q57.17 |
| TFIG1S05 | Firing and arming | build | `fire`, `arm`, resolving readers, events. `fire.test.ts` with two workers; the account rule | opus, high | opus, high | Q57.4, Q57.5, Q57.7, Q57.15 |
| TFIG1S06 | Building one file | build | `build` as the reader, `perm_version`, own output row, queue `bulk` with its chain; KFG2. `rights.test.ts` | opus, high | opus, high | Q57.6, Q57.7 |
| TFIG1S07 | Sending | build | `send`, second check, every answer of the mail path, 20 hours, link. `send.test.ts` with a provider that answers 409 | opus, high | opus, high | Q57.8, Q57.9 |
| TFIG1S08 | What is missing | build | Registry, first four sources, notes from `notices`. `sources.test.ts` | opus, high | opus, high | Q57.11 |
| TFIG1S09 | Statements | build | `statementsOf`, recomputed by its test. `statements.test.ts` | sonnet, medium | opus, high | Q57.13 |
| TFIG1S10 | Summary | build | Task, prompt, time limit, allowance, evaluation cases (permission, injection, canary, quality). `pnpm kpi:ai`, `pnpm check` | opus, high | opus, high | Q57.14 |
| TFIG1S11 | Mail, notices, stop | build | Template in every language, two notices, the two keys of the stop at work. `pnpm test packages/server/test/emails packages/server/test/report-schedules` | sonnet, medium | opus, high | Q57.10, Q57.16 |
| TFIG1S12 | Kill and load | test | KFG1 with the restore case, KFG10. `kill.test.ts`, `node tools/kpi/report-schedules.mjs` | opus, high | opus, high | Q57.5, Q57.17 |
| TFIG1S13 | Screen: scheduled reports | build | List, form, deliveries; component tests of the states. `pnpm test apps/client`, `pnpm test:e2e e2e/report-schedules.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q57.18 |
| TFIG1S14 | Independent review | review | Findings repaired, each with a case. `node tools/checks/findings.mjs --closed TFIG1S14` | opus, high | **fable, high** | all |
| TFIG1S15 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02 and S03 are independent; S04 after S01; S05 after S02 and S04; S06 after S03 and S05; S07 after S06; S08 after S03; S09 after S03; S10 after S06 and S09; S11 after S07 and S08; S12 after S11; S13 after S05 and S07; S14, S15.
