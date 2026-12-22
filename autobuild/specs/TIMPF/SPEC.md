# Spec of track TIMPF: files of imported records from an export bundle

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track takes the files of a zip the person uploaded and puts
them on the records the load made. Step ids are `TIMPFS01` to `TIMPFS11`. Migration `4020`; `4021`
to `4029` are free for repairs. No online step. Branch `claude/final-build-timpf`. Needs: TIMPS and
TIMPFB in `main`. Not TIMPC: without it an existing attachment field must be chosen (P22). The chain
rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/kept-files/` (TIMPFB) stores, scans, attaches and drops a file.
- `@erp/intake-files` (TIMPR) opens a zip and passes over entries that are not tables. The zip stays in
  the object store as long as staging (30 days).
- TIMPS writes links and the ledger; `isQuiet` knows a write by its ledger row, `writtenBy` what became of it.
- A field of type `attachment` holds at most 20 files. The CRM template has none.
- `intake.files.*` are the uploads of TIMPS1; the procedures here are called `intake.attachments.*`.

## Requirements

- **Q40.557 Table.** `tenant.intake_files` as section 3; the kind `files` is in core's `4000`.
- **Q40.558 Feature key and limit.** `intake.files`, off, needs `intake.core`; `intake.attachments` 50,000.
- **Q40.559 Reading the bundle.** `listBundleFiles` and `readBundleFile` in `@erp/intake-files` as 5.3,
  step 1, with TIMPR's rules and hostile files.
- **Q40.560 The plan's `files`.** `FilePlan` in `@erp/intake`, optional, version stays 1; `checkPlan`
  tests objects, columns and that the target is an attachment field the person may write.
- **Q40.561 The proposal** by rules as 5.3, step 2. A file name is never sent to the AI.
- **Q40.562 Matching.** Whole path first, then a unique last part; an address gives `link_only`.
- **Q40.563 Procedures.** `intake.attachments.get`, `.start`, `.skipped` as 4.3.
- **Q40.576 Files of a platform are listed** from `files` of source info as 5.5, `FilePlan`
  `{ kind: 'source' }`; the test fills the table. The bytes come with TIMPFV; until then
  `source_refused`.
- **Q40.564 The run.** `intake.attachments` as 5.3, steps 3 to 6; one file that fails stops no other. A
  file whose attaching is refused is dropped; one without a verdict ends as `scan_failed`.
- **Q40.565 Each once.** Stopped anywhere and started again, each file is attached once.
- **Q40.566 Room.** P23, in every slice; what no longer fits is `storage_full`.
- **Q40.567 The report.** Attached plus skipped equals listed; every skip has a code of 5.4.
- **Q40.568 A second run** and one after undo and a new load, as 5.3.
- **Q40.569 Quiet and undo.** The updates start no workflow; the link's version follows them, so undo
  removes the records with their files.
- **Q40.570 Left-overs.** The added call in `intake.sweep` as 5.3, step 7.
- **Q40.571 Isolation and permissions.** K1 rows; attack cases 64 to 68 and 81; the K2 case of an attachment.
- **Q40.572 Documents.** The lines of the acceptance step, with those of section 8.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1, K2 | whole; cases 64 to 68, 81 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KIMP42 files | 100 % attached once or skipped with a reason; stopped at 50 seeded points: the same end, 0 orphans after the sweep | `pnpm test packages/server/test/intake/attachments.test.ts` |
| KIMP43 speed | 1,000 files of 200 KB from ten bundles (a bundle has at most 25 MB) within 20 minutes of job time | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/attachments.slow.test.ts` |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing: the key is off. With it on, imported records show their old files in the chosen field, opened
as any other attachment.

## Independent review

Step TIMPFS10, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPF points of section 6. The track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- The bytes of a connected platform's files (TIMPFV). Files at an address in the data (P20).
- Pictures inside a spreadsheet or document. Making the field (TIMPC).
- Any screen: the line of section 7a marked [TIMPF] goes to `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

P18, P19, P21, P22, P23 and P25 of the design, with their reasons there. Files run after the load, never within it.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPFS01 | What exists | build | A report on TIMPR's zip reader, TIMPS's runs and links, TIMPFB; the feature key and the limit with their lists | sonnet, medium | opus, medium | Q40.558 |
| TIMPFS02 | Table | build | `4020_intake_files.sql` and its lists, restore class `restore` | sonnet, medium | opus, medium | Q40.557 |
| TIMPFS03 | Attack cases first | test | `test/isolation/intake-files.test.ts`, inputs, jobs; they fail until S04 to S08 | opus, high | opus, high | Q40.571 |
| TIMPFS04 | Reading the bundle | build | `bundle-files.ts` with hostile zips | opus, high | opus, high | Q40.559 |
| TIMPFS05 | Plan, proposal, matching | build | `FilePlan` in `@erp/intake`; `intake/file-plan.ts`; `checkPlan` | opus, high | opus, high | Q40.560 to Q40.562 |
| TIMPFS06 | Procedures and listing | build | `intake/attachments.ts`, contract, procedures, the first phase of the job | opus, high | opus, high | Q40.563, Q40.566, Q40.576 |
| TIMPFS07 | The run | build | `jobs/intake-files.ts`: keep, scan, attach | opus, high | opus, high | Q40.564, Q40.566, Q40.567, Q40.569 |
| TIMPFS08 | Again, undone, left over | build | Second run, new load, `files.sweep` in between, the call in `intake.sweep` | opus, high | opus, high | Q40.568 to Q40.570 |
| TIMPFS09 | Stops and speed | test | KIMP42 and KIMP43 | opus, high | opus, high | Q40.565 |
| TIMPFS10 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.557 to Q40.571, Q40.576 |
| TIMPFS11 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, HUMAN_TODO, UI_DEFERRED, DECISIONS; the "ready" message with its `Deploy:` line (one additive migration, no variable) and the deleted-files reading | sonnet, medium | opus, medium | Q40.572 |

Order: as numbered; S04 and S05 do not depend on each other.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
