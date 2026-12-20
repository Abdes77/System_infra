# Spec of track T10A: print templates and PDFs made on the server

Part 10 of `docs/plan/BUILD_ORDER.md`, the print half of work group F7 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-10.md` (sections 2.3, 2.4, 2.6, 2.13 to
2.21, 3, 4.2, 5 "T10A", 6, 8, 9, 10.1); it holds the exact names and this spec points at them.
Step ids are `T10AS01` to `T10AS15`. Migration of this track: tenant `1000`; no platform
migration, no online step. Branch `claude/final-build-t10a`.
Needs, merged: T10P (`@erp/print`, the renderer adapter and stand-in), T02A (jobs, queue `pdf`,
schedules), T03 (object store, `file_objects`, `detectType`, `claimCommand`, attachments), T04
(the builder this track adds to; the published theme), T07A (`recipientAccess`, `listPeople`),
T07B (`planFormula`, `evalOnRecords`).

Words: a *print template* is a page whose root block is `print.document`; an *e-mail template*
one whose root is `email.document`. An *output* is a file made on request and kept seven days
for the person who asked. *Strict* rendering refuses instead of leaving a hidden field blank.

## Where the track starts

- `@erp/print` exists with `buildDocument`, `buildEmail`, `chartSvg`, `barcodeSvg`,
  `formatValue`, `definePrint`, `collectNeeds`, `buildTree`; `renderPdf` and its modes in
  `packages/server/src/adapters/pdf.ts`; the stand-in starts with `pnpm dev:stack`.
- Jobs: `defineJob`, `defineSchedule`, `enqueueJob`, `JobContext.commit`, `runJobsUntilIdle`,
  the K1 rule "every job has a case".
- Files: `objectStore()`, `tenant.file_objects` (free `kind`), `signDownload`, `readFile`.
- `recipientAccess(db, tenantId, userId)` builds a person's store in a job.
- The builder of part 4 (page list, page editor, preview) and its five permissions.
- The MVP's PDF of one record (`records.pdf`) works in the browser and is not touched.

## Requirements

- **Q10.20 Table.** `tenant.print_outputs` by migration `1000_print_outputs.sql` as design 3;
  protected; delete revoked; Drizzle description, row factory, `client-role.extras.json` line;
  `pnpm db:migrate` and the migration check pass.
- **Q10.21 Feature keys.** `print.templates` and `print.emails` in `FEATURES`, off.
- **Q10.22 Print definitions.** The fifteen definitions of design 4.2 in
  `packages/print/src/blocks/` (entry `@erp/print/blocks`), each with settings, `migrate`,
  needs and `print`; `print.lines` reads its rows by the condition of the design and totals money
  per currency; a label falls back to the field's name; `print.pageNumber` only in header or
  footer. Tests per block with a fake `PrintCtx`.
- **Q10.23 Build as a person.** `printAccess`, `findTemplate`, `listTemplates`, `loadPrintCtx`,
  `loadImage`, `buildPrint` as design 4.2: every read through the person's store; hidden fields
  and formulas over them print empty; images only per design 2.17; `strict` throws
  `PrintStrictError` with the field ids; `notices` count left-out blocks.
- **Q10.24 Render function.** `renderDocumentPdf` exactly as design 10.1, calling the renderer
  outside any transaction; a test with the fake renderer and one with a missing renderer.
- **Q10.25 Job and cleanup.** Jobs `print.render` (queue `pdf`) and `print.outputs.cleanup`
  (daily schedule, queue `bulk`) as design 4.2: repeatable, the claim and file id, the object
  write, the one change that adds the `file_objects` row (kind `print_output`, status `clean`)
  and marks the output `done`, retries only for renderer failures, immediate failure codes,
  expiry and stuck rows.
- **Q10.26 Procedures.** `print.templates`, `print.preview`, `print.render`,
  `print.emailPreview`, `print.outputGet`, `print.outputList`, `print.outputDownload`,
  `print.outputAttach` as design 4.2, with features, audit actions, events, refusal codes, the
  limit of 10 outputs in progress per person, and `commandId`. `print.preview` honours the draft
  preview header and reports `strictProblems` for a `legal` template.
- **Q10.27 The copy rule for outputs.** `print.outputDownload` gives a one-minute link only to
  the person who asked, only while their `permissionsVersion` equals the stored one and, for a
  print output, while `store.get` returns the record; otherwise `print_stale`. The sentences of
  design 6 are appended to `docs/contracts/permissions.md` §5.2 with their record line.
- **Q10.28 Attach.** `print.outputAttach` as design 2.21: the file becomes kind `attachment`
  and is added to the field through `store.update`; the output keeps `attached_at`; the cleanup
  leaves it.
- **Q10.29 E-mail templates.** `renderEmailTemplate` as design 10.1 (subject with `{= }`
  segments, body through `buildEmail`); `print.emailPreview`.
- **Q10.30 Hook and runtime.** `BlockRuntime.print` and `usePrint()` as design 4.2; the runtime
  provides it from `print.*` with `lang` and `timeZone`, polls an output each second while it is
  in progress (at most two minutes), downloads by navigating to the link; the frozen hooks test
  is untouched.
- **Q10.31 Blocks.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Screen definitions of the print blocks in `packages/blocks/src/blocks/print/`,
  registered in `standard.ts`, described in `docs/BLOCKS.md`; `print.document` shows the record
  picker, the preview in `<iframe sandbox="" srcdoc>` with a title, header and footer, notices
  and "Download PDF"; `email.document` shows subject, HTML and text; the other print blocks show
  placeholders; `print.button` as design 4.2 with a progress dialog (`role="status"`) and errors
  from the catalog.
- **Q10.32 My files.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Route `/outputs` (`apps/client/src/views/outputs.tsx`) and a link in the user
  menu: the person's outputs with state, download, and "Attach to record" after the notice of
  decision 021.
- **Q10.33 Builder.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: In `packages/builder/src/print/`: the starters "New print template" and "New
  e-mail template" and the "Document preview" panel as design 4.2, on the draft.
- **Q10.34 Texts and direction.** Catalog namespace `print` and the settings labels
  `records:<block type>.settings.<key>`; `ar-XB` regenerated; an Arabic document has `dir="rtl"`
  and mirrored columns; logical directions only.
- **Q10.35 Browser proof.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/print-templates.spec.ts` (starter in the builder, publish, preview,
  download, the PDF's text read back, a second person with a hidden field gets it blank),
  `e2e/outputs.spec.ts` (list, download, stale after a role change, attach),
  `e2e/a11y/print.spec.ts` pass; `minPassed` raised.
- **Q10.36 Isolation and permissions hold.** The eleven attack cases of design section 5 (T10A)
  and the two job cases are in the isolation suite; `packages/permissions/test/matrix/part-10a.test.ts`
  has at least 60 cases in both storage settings and K2 counts them.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks, with one table, eight procedures, two jobs | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `part-10a.test.ts` | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `1000` | `pnpm kpi:k4 --gate` |
| K6 shell | not worse (print definitions in the shell are settings only) | `pnpm kpi:k6 --gate` |
| K3, K5, K7 | not worse | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k7` |
| KA1 `print.render` to `done`, sample template, p95 of 10 | at most 5 s | `pnpm test packages/server/test/print/kpi.test.ts` |

## What changes for people using the app

With `print.templates` on: administrators create print templates from the builder with a live
preview; people print a record with any template they can open and download the PDF within
seconds; "My files" keeps their files for seven days; a file can be attached to a record. Fields
a person may not see are empty on their PDF. With `print.emails`: e-mail templates can be
designed and previewed. Nothing changes without the keys; the MVP's PDF button stays.

## Frozen clauses changed

`docs/contracts/permissions.md` §5.2: the sentences of design section 6 (row T10A), with a
`- CONTRACT` line in `docs/DECISIONS.md` and an independent review that names the file by its
full path.

## Out of scope

Report blocks and exports (T10B). Stored legal PDFs, PDF/A, gap-free numbers (part 15). Sending
e-mail (parts 8 and 15). Bulk printing. The `secret` check on legal templates (part 12).
Changing the MVP's browser PDF.

## Decisions taken by default

- The record printed is the page parameter `id`; a template's `typeId` is a setting of
  `print.document`.
- A page that is not a template is `NOT_FOUND`, not a validation error.
- Outputs are `clean` without a scan (design 2.20).
- `lang` falls back to `en`; `timeZone` defaults to `UTC`.
- At most 10 outputs in progress per person; outputs older than one hour in progress become
  `failed` `print_timeout`.
- If `recipientAccess` already returns the `Access`, it is used; otherwise the member `access`
  is added to its result in `packages/server/src/notifications/recipient.ts` (one line, design
  2.14).
- If `ProcedureMeta` has no `effect` member when a step starts, T10AS12 sets it after the merge
  of `main` that brings it.
- Decision 021 corrections of design 11 are recorded as lines in `docs/DECISIONS.md` by T10AS15.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T10AS10 | Screen definitions of the print blocks (`packages/blocks/src/blocks/print/`, `standard.ts`, `docs/BLOCKS.md`): `print.document` with record picker, sandboxed `srcdoc` preview with title, header and footer, notices, "Download PDF"; `email.document` with subject, HTML and text; placeholders for the other print blocks | `usePrint` → `print.templates`, `print.preview`, `print.render`, `print.emailPreview`, `print.outputDownload` |
| old T10AS11 | `print.button` with a progress dialog (`role="status"`) and catalog errors; route `/outputs` (My files) with a user-menu link: outputs with state, download, "Attach to record" after the notice of decision 021 | `print.render`, `print.outputList`, `print.outputGet`, `print.outputDownload`, `print.outputAttach` |
| old T10AS12 | Builder starters "New print template" and "New e-mail template" and the "Document preview" panel on the draft (design 4.2) | `builder.draftApply`, `print.preview`, `print.emailPreview` |
| old T10AS14 | Browser suites `e2e/print-templates.spec.ts` (starter, publish, preview, download, PDF text read back, hidden field blank), `e2e/outputs.spec.ts`, `e2e/a11y/print.spec.ts` | as old T10AS10 to T10AS12 |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T10AS13 → T10AS10, T10AS15 → T10AS11, T10AS16 → T10AS12, T10AS17 → T10AS13, T10AS18 → T10AS14, T10AS19 → T10AS15; removed: T10AS10, T10AS11, T10AS12, T10AS14.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T10AS01 | Table and keys | build | `1000_print_outputs.sql`; Drizzle; row factory; extras line; feature keys; `packages/db/test/print-outputs-table.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high (isolation) | Q10.20, Q10.21 |
| T10AS02 | Print definitions, part 1 | build | `packages/print/src/blocks/` for `print.document`, `text`, `field`, `value`, `fields`, `columns`, `divider`, `spacer`, `pageBreak`, `pageNumber`; tests. Proven by the tests | opus, high | opus, medium | Q10.22 |
| T10AS03 | Print definitions, part 2 | build | `print.lines`, `totals`, `image`, `barcode`, `email.document`; tests. Proven by the tests | opus, high | opus, medium | Q10.22 |
| T10AS04 | Build as a person | build | `packages/server/src/print/{access,template,load,images,build}.ts`; `recipientAccess` member if needed; `packages/server/test/print/{build,load,images,strict}.test.ts`. Proven by the tests | opus, high | fable, high (permissions) | Q10.23 |
| T10AS05 | Render function, job and cleanup | build | `render.ts`, `outputs.ts`; jobs `print.render`, `print.outputs.cleanup` in `registerServerJobs()`; `packages/server/test/print/{render,outputs,cleanup}.test.ts`; K1 job cases. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high (isolation) | Q10.24, Q10.25 |
| T10AS06 | Procedures and the copy rule | build | contract `print.ts`, handlers, isolation inputs; `packages/server/test/procedures/print.test.ts`; K1 cases 1 to 4, 7, 9, 11; permissions.md §5.2 sentences and record line. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm check` | opus, high | fable, high (permissions; frozen file) | Q10.26, Q10.27 |
| T10AS07 | Attach | build | `print.outputAttach`; tests; K1 case 10. Proven by the tests | opus, medium | fable, high (permissions) | Q10.28 |
| T10AS08 | E-mail templates | build | `email.ts`, `print.emailPreview`; tests. Proven by the tests | sonnet, high | opus, medium | Q10.29 |
| T10AS09 | Hook and runtime | build | `BlockRuntime.print`, `usePrint`; runtime wiring; `packages/runtime/test/print.test.tsx`. Proven by the test, `pnpm test:contract` | opus, medium | opus, medium | Q10.30 |
| T10AS10 | Texts and direction | build | catalog keys, `pnpm i18n:test-language`; Arabic sample test in `packages/server/test/print/rtl.test.ts`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q10.34 |
| T10AS11 | Permission matrix | test | `packages/permissions/test/matrix/part-10a.test.ts` (at least 60 cases, both storage settings); the K2 glob if missing. Proven by `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions) | Q10.36 |
| T10AS12 | Hardening | harden | K1 cases 5, 6, 8 if not yet present; `effect` on the eight procedures; `packages/server/test/print/kpi.test.ts` (KA1); repairs. Proven by `pnpm kpi:k1 --gate`, the kpi test | opus, high | fable, high (isolation) | Q10.36 |
| T10AS13 | Samples | build | sample templates in `tools/print/samples/` added to `pnpm print:samples` (print blocks over the e2e record types, English and Arabic). Proven by the command writing the files, `pnpm verify` | sonnet, medium | opus, medium | Q10.34 |
| T10AS14 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k7`; `node tools/accept/run.mjs --floor`; the kpi test; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T10AS15 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (print templates, outputs, the job), `docs/HOWTO.md` ("How to add a print block", "How to print from a job"), `docs/RUNBOOK.md` (outputs, cleanup, renderer failures), `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (decision 021 corrections). Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T10AS01 first. T10AS02, T10AS03 after it, in that order. T10AS04 after
T10AS03; T10AS05 after T10AS04; T10AS06 after T10AS05; T10AS07 after T10AS06; T10AS08 after
T10AS04. T10AS09 after T10AS06; T10AS10 after T10AS09. T10AS11 after
T10AS06. T10AS12 after T10AS10, T10AS07 and T10AS11. T10AS13 after T10AS10. T10AS14, T10AS15 last, in
that order.
