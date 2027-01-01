# TIMPSS02 · Attack cases and matrix first

## Outcome

The attack cases of preview, load and report, and the permission matrix over them, stand as tests before the code. They fail now because the procedures are missing, and for no other reason.

## Read

- autobuild/steps/_common.md, above all "The procedures, exactly"; the design, sections 5.3, 5.4, 6; autobuild/reports/TIMPSS01.md
- packages/server/test/isolation/intake.test.ts and intake-cases/support.ts, mark.ts, settle.ts, every-procedure.ts; test/isolation/world.ts (`seedIntake`)
- packages/server/test/intake/support.ts; packages/permissions/test/matrix/part-40.test.ts, part-40-oracle.ts

## Owns

- packages/server/test/isolation/intake.test.ts (mounting and the comment only); in intake-cases/ the new preview.ts, load.ts, report.ts, ready.ts
- packages/permissions/test/matrix/part-40-load.test.ts, part-40-load-oracle.ts (new)

## Do not change

- Product code; the existing files of cases; `part-40.test.ts` and its oracle; any frozen test.

## Interfaces

- **Titles** `TIMPS case <n>: …`, in the group its file is mounted as (`attack cases: preview`, `load`, `report`). Cases 7 and 13 stand in `preview.ts`, 14 in `report.ts`, 2, 4, 5, 6, 17, 18 in `load.ts`, 16 has a half in `preview.ts` and one in `load.ts`.
- **The switch.** `ready.ts` reads every `*.json` of the folder `intake-cases/ready/` (none yet; a missing folder is no error). Each holds entries like `["preview:7", "preview:16"]`. A case registers only when named there or with `TIMPS_CASES=all`. Never `skip`, `todo` or `fails`.
  The matrix does the same with the folder `part-40-load-ready/` and the entries `preview` and `load`. A comment says S12a removes both.
- **No group is ever empty** (vitest fails an empty `describe`). Each of the three files always registers one ordinary test, `the cases of preview are listed: <n>`: it checks the file's numbers and that each entry of the switch names a case that exists. The matrix file has the same for each of its parts, with at least 100 cases a part.
- **Inputs** are those of `_common.md`, word for word: nobody may correct a case later but a reviewer. No case imports from `src/intake/`. They see procedures by path (`callAs`), events, jobs and rows.
- **Each case and each matrix test makes the owner's valid call first**, through `okOf(answer, '<path>')`, so that today's failure reads `intake.…: expected 404 to be 200`. The gate asks for the 404 and the path.
- `preview.ts`: **7** link to a record the person cannot read any more, one deleted, and the same as a reference: `record_gone` / `reference_gone`, answers alike; **13** `preview.get` shows no field or record hidden since the run;
  **16** `preview.start` under a configuration preview and under "as other roles": `FORBIDDEN`, no run.
- `load.ts`: **2** a forged `records.import.done|fail|cancel` that names an import of another project, another member and another workspace; **4** the role loses a field, then (a run of its own) the right to create while it keeps read and update, between two batches: `failed` with `plan_refused`, no later row;
  **5** the person leaves during a load; **6** `sourceId` cells that are ids of records of this and another workspace; **16** `load.start`, also in a support session; **17** two members import the same type at once; **18** a restore to a moment inside a load, then a new
  preview creates nothing that is there (through the restore's hook `intake.stop`; the undo half is TIMPS2's).
- `report.ts`: **14** no cell of the skipped-rows file is run by a spreadsheet; also the header, and values starting with `=`, `+`, `-`, `@`, tab and carriage return.
- **Matrix**, titles `TIMPS matrix preview: …` and `TIMPS matrix load: …`: roles with every mix of read, create and update on a type (all, own, none), **create without read among them**, new and linked rows, a field hidden, a field read-only, on both storage settings. The oracle says what `records.create` and `records.update` give that role;
  the outcome of a preview row and of a loaded row must equal it. It is written from the design and permissions.md, never from the code under test.
  Create without read: a new row is `create` and becomes a record; a linked one is `record_gone`. Read without create: a new row is skipped as `forbidden`, the linked ones go on. A role for which the plan itself is refused (neither read nor create, though it may update) gets `VALIDATION` from `preview.start`: that counts as refused.

## Done when

- `node tools/verify.mjs --only typecheck` passes
- `node autobuild/steps/timps-gate.mjs red` passes: each case and at least 100 matrix tests a part are there and fail for the missing procedure; the cases of TIMPS1 pass
- Without the switch `pnpm test packages/server/test/isolation/intake.test.ts packages/permissions/test/matrix/part-40-load.test.ts` passes
- The report has `Red:` with each case and the line it fails at
- The reviewer reads each case for whether a wrong implementation would pass it, writes the weakest three down, and compares every input with `_common.md`. A reviewer never runs the full verify

## Out of scope

- Cases 1, 3, 8 to 12, 15 (TIMPS1's and TIMPS2's). Case 1 runs over each new procedure by itself. The full verify: S05's covers this step.
