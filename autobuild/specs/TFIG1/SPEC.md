# Spec of track TFIG1: reports sent by e-mail on a schedule

Part 57, figures and advice (`docs/design/part-57.md`; read D5 to D9, 3.1 (5700 to 5702), 4.2, 4.4, 4.5, 5). A person chooses a report page, a rhythm and readers; each reader gets a PDF made with their own rights,
once per period, with a note of what is missing and, if wanted, a short summary. Inventory row: reports by e-mail on a schedule (18.04).
Needs: nothing. Migrations 5700, 5701 (tenant), 5702 (platform, only if the shared stop is not in `main` yet); numbers 5700 to 5709 are this track's. Step ids `TFIG1S01` and on. Branch `claude/final-build-tfig1`.
Feature keys `reports.schedule`, `reports.summary`, both off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** Like every track of part 57 it is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2) is in `main` or in the lane. Every step of it needs nothing of part 48, so it can start as soon as the chain lifts the hold.

## Where the track starts

- Report pages and their export are in `main` (T10B): `exportReport` in `packages/server/src/reports/export.ts` builds a `tenant.print_outputs` row of source `report` **as the row's `user_id`**, within `REPORT_EXPORT_MS` (15 s), through
  `printAccess`, `exportAccess` and `buildPrint` with root `report` (`packages/server/src/print/build.ts`, `buildReport`). Output helpers: `packages/server/src/print/outputs.ts` (`createOutput`, `claimOutput`, `finishOutput`, `failOutput`, `storeOutputFile`, `readOutput`); a file is kept 7 days, for that person only.
- `recipientAccess(db, tenantId, userId, requestId)` (`packages/server/src/notifications/recipient.ts`): the person's access now, or null when they are no member or the tenant is not active.
- The pattern of a durable schedule: `packages/server/src/import-schedules/{arm,fire,row,definition}.ts` with `tenant.import_schedules` (migration 0950). Lock order: outbox event, then schedule row.
- `nextRunAt` (`packages/workflow/src/schedule.ts`) handles clock changes; it takes month days 1 to 28 only. `zonedInstant`, `localMoment`, `addDays` are in `@erp/scheduling`. `clockNow()` is in `workflows/clock.ts`.
- `sendEmail` takes attachments (at most 10, 10 MiB) and `idempotencyKey` (at most 200 characters). The provider keeps a key 24 hours and answers 409 when it returns with another content. It must be called with no transaction open.
- A job has 20 seconds. Queues: `interactive`, `automation`, `bulk`, `pdf`.
- `tenant.legal_entities.time_zone` and `is_default` are in `main` (T14E).
- AI: `askModel` with a zod output; tasks in `packages/server/src/ai/tasks.ts` (`AI_TASKS`, today `chat`, `workflow.step`, `builder.propose`); `countDaily` in `ai-limit.ts`; evaluation cases in `packages/server/test/ai-eval/cases/<task>/`.

## Reuse

Used as they are: everything above, `notify` and `defineNotificationKind`, `platform_api` functions as the pattern of a definer function, `renderPdf`, the React e-mail templates of `packages/server/src/emails/`. New: the two tables, the clock's last day of the month,
the registry of sources, the list of statements. No npm package is needed. A schedule library was considered: `nextRunAt` already exists and is tested.

## Requirements

- **Q57.1 A schedule.** `reportSchedules.create` and `.update` save the columns of design 3.1. Refused with a code: a page that is not a report page of the saver's configuration (`page_missing`); `from_var` or `to_var` that the page does not declare (`var_missing`); variables over 2,000 bytes; more than 20 active schedules in the workspace (`too_many_schedules`); more than 100 readers after resolving (`too_many_recipients`). A saver without the grant `customize` may name only themself (`FORBIDDEN`).
- **Q57.2 Only members.** A person who is no member of the workspace is refused at save with `recipient_not_member`. There is no field for a free address. A portal user is refused the same way.
- **Q57.3 The clock.** `nextReportRun(cadence, zone, after)` in `packages/server/src/report-schedules/next.ts`: day, week and month through `nextRunAt`; `monthDay: 'last'` with `zonedInstant`. Checked against a table worked out apart, for six time zones over five years, with both clock changes, 29 February, and months of 28 to 31 days. In Stockholm 02:30 on 28 March 2027 becomes 03:00; 02:30 on 31 October 2027 fires once, at the first 02:30.
- **Q57.4 The period.** `periodOf(preset, dueAt, zone)` gives two local dates from the time the firing was due, never from the time it runs. Due 1 February 07:00 with `last_month`: 1 to 31 January, also when it runs at 10:00 or on 2 February. Weeks start on Monday (ISO). `buildPrint` gets `now = dueAt`, and `from_var` and `to_var` are set to the dates. The report shows the period and, beside it, when the data was read. A `report.compare` block on the page compares with the period before, as it does today.
- **Q57.5 Once.** One row in `report_deliveries` per schedule, period and person (unique). A firing run twice, or by two workers at once, or killed at any statement, gives exactly one mail per reader. The local date of the firing is the `period_key`; `sendNow` uses `manual:<commandId>`, at most 5 an hour per schedule.
- **Q57.6 The reader's rights.** The file is built as the reader, at the moment of building: roles, branch, hidden fields, export rule. For generated roles the file holds no value that the same person's own `reports.export` of that page would not hold.
- **Q57.7 Who gets nothing.** Left the workspace: `skipped`, `left`. Page not in their configuration, or feature off: `skipped`, `no_access` or `feature_off`. The owner is told once per person. When a firing finds no reader, the schedule pauses with `nobody_left`. When the owner has left, the schedule goes on and holders of `customize` are told once.
- **Q57.8 The file first, then the mail.** `build` stores the bytes in `print_outputs`; `send` mails those bytes with the key `report:<delivery id>`. A second attempt sends identical bytes. More than 20 hours after the first attempt: `failed`, `too_late`, no send. Over 10 MiB: the mail holds a link to the output instead, code `link_only`.
- **Q57.9 Checked again at the door.** `send` reads the membership and `permissionsVersion` again. Changed: the file is discarded and built again, at most twice, then `failed`, `rights_changed`. The output, the delivery and the reader must be the same tenant and person, else nothing is sent and the fault is reported.
- **Q57.10 The mail.** Subject: report name and period. Body: the workspace's name and logo, the period, the notes of Q57.11, the link. Never a figure and never the summary. Texts from the catalog in the reader's language, or in the schedule's.
- **Q57.11 What is missing is said.** `defineFigureSource({ key, typesOf, state })` in `packages/server/src/figures/sources.ts`. First sources: a scheduled import whose last run failed or that is paused, a connection in error, an import still running, a period that has not ended. The build adds rows cut off, a total too slow or refused, and hidden fields (its `notices`). Each note stands on the first page of the PDF and in the mail. A type's name appears only when the reader may read the type, else "a source of data". Test: a report for January whose import failed on 20 January says so with that date.
- **Q57.12 `buildPrint` grows.** Optional `preface: { heading?, logo?, paragraphs }[]` printed before the first block, and `withSheets: true` that returns the sheets from the same read. Without them every existing snapshot of print and reports is unchanged, byte for byte.
- **Q57.13 Statements.** `statementsOf(sheets, schema, compare)` in `packages/server/src/report-schedules/statements.ts`, pure: at most 200 statements, of the kinds `level`, `rose`, `fell`, `largest`, `smallest`, `share`, each with its numbers. Made only from columns grouped by choice, branch, legal entity or period; never from a person, a reference or a text. Each is a catalog key with values; the values come from the cells. A test recomputes every statement from the cells.
- **Q57.14 The summary.** Task `reports.summary` in `AI_TASKS`. The model gets the statements with ids and returns at most 5 ids in order. Unknown or repeated ids are dropped; none left: no summary. The text is the catalog's. It starts only when at least 9 of the build's 18 seconds are left, ends after 6 seconds, and counts in the workspace's daily AI allowance (`countDaily`). Failure, lateness, allowance used up, `reports.summary` off or the stop `figures.summary` set: `summary_state = 'left_out'`, a line says so, the report goes. The part is headed "Chosen by AI, worked out from this report".
- **Q57.15 It heals itself.** `report_schedules.arm` runs daily and on `config.published` and `money.entity.updated`: arms an active schedule without a waiting job, follows a changed time zone, deletes deliveries older than 400 days. After an outage of more than a day only the latest due firing is sent; `last_code` becomes `missed` and the owner is told the number. A restored workspace has all its schedules paused.
- **Q57.16 The stop for all.** The one stop shared by parts 49, 53, 55 and 57 (`docs/design/part-55.md`, D27). Look first. If it is in `main` (from `4904` or `5504`), only connect. Else write it exactly as there: `platform/5702_module_stops.sql` with `platform.module_stops` (`key`, `reason`, `set_by`, `set_at`), `platform_api.module_stopped(key text)`, `platform_api.module_stop_set(key, stopped, reason, actor)` for `erp_admin` only; `moduleStopped(key)` in the server, cached 5 seconds, last known value for 5 minutes when unreadable, then stopped; staff `moduleStops.list`, `.set` (permission `jobs.manage`, reason, audit row) in the staff packages. Keys here: `figures.reports` stops the jobs `build` and `send` and the changing procedures; `figures.summary` leaves the summary out. While stopped nothing is sent and nothing is lost: `fire` goes on arming, and the last due period goes out when the stop is lifted.
- **Q57.17 Load.** At most 500 files a day per workspace, then `skipped`, `daily_limit`. Builds of one firing start four every 15 seconds. Each schedule has a fixed offset of 0 to 599 seconds from a hash of its id. `reportSchedules.preview` gives the next five times and periods.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFG1 one mail per period and reader | 0 lost and 0 double in 200 runs, killed at every step, two workers | `pnpm test packages/server/test/report-schedules/kill.test.ts` |
| KFG2 rights in the file | 0 of at least 60 generated cases show more than the reader's own export | `pnpm test packages/server/test/report-schedules/rights.test.ts` |
| KFG3 clock | 0 errors, 5 years, 6 zones, every cadence | `pnpm test packages/server/test/report-schedules/next.test.ts` |
| KFG4 summary | at least 14 safety cases and 10 quality cases pass; 0 names of people in the prompts; every printed statement true | `pnpm kpi:ai` |
| KFG10 load | 5,000 deliveries of 1,000 workspaces, stand-in renderer 1.5 s, 8 workers: all sent in 60 minutes | `node tools/kpi/report-schedules.mjs` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on. Then a person who set it up gets a report by e-mail. Report pages, exports and prints are unchanged.

## Independent review

Step S13, on Fable at high effort, before the merge: reports are made as somebody else (section 13, point 1). It examines design 5.1 cases 2, 3 and 7, the first row of 5.2, and whether a note, a code or the size of a file tells a reader something hidden.

## Frozen clauses changed

Only if this track is the first to bring the shared stop: `docs/contracts/tenancy.md` 3 gets the two rows for `module_stopped` and `module_stop_set` in the wording of `docs/design/part-55.md` section 6, and `packages/db/test/contract/platform-api.test.ts` the two functions if its list is exact. With the `CONTRACT` line and the review of its step. No other.

## Out of scope

Readers without an account; spreadsheets by mail; sending to a chat; a report made from anything but a report page; new blocks; the block `report.figures` (screens for later of TFIG6).

## Decisions taken by default

- Readers must be members (open question C57-1).
- The summary's instruction, limits and measured figure (was the report opened from the mail) are written as one definition; when part 44's `registerAutomation` (TSI1) is in `main`, step S10 registers it, else a line goes to the list for part 44 in `docs/HOWTO.md`.
- The summary is off until a person switches it on for the schedule.
- Figures stand in the attached file, never in the mail's body.
- A schedule belongs to the workspace and outlives its owner's membership.

## Screens for later

None is built here (`docs/REQUIREMENTS.md` section 23).

| What the screen must do | Procedures |
| --- | --- |
| Set up, change, pause and remove a schedule, with the next times and periods | `reportSchedules.*` |
| See what was sent to whom, and why something was not | `reportSchedules.deliveries` |
| Staff: stop scheduled mails or summaries for all, with a reason | `moduleStops.list`, `moduleStops.set` |

## Assumptions about part 48 used here

None. A company without units uses all of it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG1S01 | Tables, keys, stop | build | 5700, 5701, the shared stop (connected, or 5702), Drizzle, factories, grants, two feature keys. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.16 |
| TFIG1S02 | Clock and periods | build | `next.ts`, `periodOf`, KFG3 with its table worked out apart. `next.test.ts` | sonnet, medium | opus, high | Q57.3, Q57.4 |
| TFIG1S03 | Printing grows | build | `preface`, `withSheets`; old snapshots untouched. `pnpm test packages/print packages/server/test/print packages/server/test/reports` | opus, high | opus, high | Q57.12 |
| TFIG1S04 | Saving a schedule | build | Contract, procedures, limits, isolation inputs, audit. `pnpm test packages/server/test/report-schedules/save.test.ts` | opus, high | opus, high | Q57.1, Q57.2, Q57.17 |
| TFIG1S05 | Firing and arming | build | `fire`, `arm`, resolving readers, events. `fire.test.ts` with two workers | opus, high | opus, high | Q57.4, Q57.5, Q57.7, Q57.15 |
| TFIG1S06 | Building one file | build | `build` as the reader; KFG2. `rights.test.ts` | opus, high | opus, high | Q57.6, Q57.7 |
| TFIG1S07 | Sending | build | `send`, second check, 20 hours, link. `send.test.ts` with a provider that answers 409 | opus, high | opus, high | Q57.8, Q57.9 |
| TFIG1S08 | What is missing | build | Registry, first four sources, notes from `notices`. `sources.test.ts` | opus, high | opus, high | Q57.11 |
| TFIG1S09 | Statements | build | `statementsOf`, recomputed by its test. `statements.test.ts` | sonnet, medium | opus, high | Q57.13 |
| TFIG1S10 | Summary | build | Task, prompt, time limit, allowance, evaluation cases (permission, injection, canary, quality). `pnpm kpi:ai`, `pnpm check` | opus, high | opus, high | Q57.14 |
| TFIG1S11 | Mail, notices, stop | build | Template in every language, two notices, the two keys of the stop at work (and the staff procedures if this track brings them). `pnpm test packages/server/test/emails packages/server-admin` | sonnet, medium | opus, high | Q57.10, Q57.16 |
| TFIG1S12 | Kill and load | test | KFG1, KFG10. `kill.test.ts`, `node tools/kpi/report-schedules.mjs` | opus, high | opus, high | Q57.5, Q57.17 |
| TFIG1S13 | Independent review | review | Findings repaired, each with a case. `node tools/checks/findings.mjs --closed TFIG1S13` | opus, high | **fable, high** | all |
| TFIG1S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `autobuild/UI_DEFERRED.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02 and S03 are independent; S04 after S01; S05 after S02 and S04; S06 after S03 and S05; S07 after S06; S08 after S03; S09 after S03; S10 after S06 and S09; S11 after S07 and S08; S12 after S11; S13, S14.
