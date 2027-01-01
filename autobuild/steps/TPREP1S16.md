# TPREP1S16 · The documents

## Outcome

The documents say how the track is built and what it does not solve, and tell the next modules how to keep a file and how to use a checklist.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` "Acceptance of the track", "What changes for people", "Deploy", "Questions answered"
- `grep -nE '^(Decision|NOT FROM BLOCKS|Left open|Skipped|Finding for the keeper)' autobuild/reports/TPREP1*.md`; the code of `packages/server/src/checklists/`, `files/take.ts`, `privacy/erasers.ts`, `jobs/{put-off,after-restore}.ts`, `packages/blocks/src/{checklists.ts,checklists/,blocks/checklist_list/}`
- the last such section of `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/THREAT_MODEL.md` for their form (`grep -n '^## ' <file> | tail -3`)

## Owns

- added sections in `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/HOWTO.md`, `docs/BLOCKS.md`, `docs/BUILD_REPORT.md`; `docs/API.md` only where a command writes it; new lines at the end of `docs/DECISIONS.md`
- `autobuild/FABLE_OWED.md`: **only** a line that is missing, in the form of the common page, when `node autobuild/steps/tprep1-checks.mjs fable` names one

## Do not change

- `packages`, `apps`, `tools`, `e2e`, `templates`: all protected, because the independent review is over and no test is new here. A fault goes into the report as `Finding for the keeper:`; one that makes a promise of the specification false is `STATUS: BLOCKED` with what repairs it. What other tracks wrote in the documents.

## Interfaces

- `acceptance.test.ts`: one `describe` per point 1 to 7, titled with its number and its words. Point 2 prints the report and hangs the checklist on a second record; point 4 tries the procedures and plain SQL as the app; point 7 searches rows, history, files, audit log, events, then restores to before the erasure and searches again.
- ARCHITECTURE, `## Checklists on any record (track TPREP1)`: tables with their restore kind, who may do what and where it is decided (`access.ts`, `can.ts`), the seven rules of a save in one sentence each, order of locks, the two ways past the lock (`erase.ts` and the raise of a restore), the version raise after a restore, held files and the sweep, the report in slices and why its unlocked form has rows of its own (`checklist_reports`), waiting jobs and the work after a restore, what loads when.
- THREAT_MODEL, `## Checklists and files outside a record (track TPREP1)`: files outside a record; the lock and what it does not stop (code that runs as the app and sets the mark `erp.checklist_removal`).
- HOWTO, two sections: `## Keep a file outside a record` (`takeFiles`, `releaseFiles`, `registerFileHolder`, one's own procedure for looking at it) and `## Use a checklist from a module` (`ensureChecklistTemplate`, `startChecklist`, `registerChecklistHolder`, `lockChecklist`, `attachChecklists`, `eraseChecklists`, `ChecklistFill`, `ChecklistView`, a line in the erasers, in `WAITING_JOBS` and in the work after a restore).
- DECISIONS, `## Final build, track TPREP1` (the review step may have begun it): every `Decision:` line, and the answers Q50.116 to Q50.120 in one line each.
- BUILD_REPORT, `## Final build, track TPREP1`: what a person sees, `NOT FROM BLOCKS` lines, not solved, and the **Deploy** paragraph of the specification with the migrations that really exist. Readings are left to TPREP1S16b, marked `reading: TPREP1S16b`.

## Done when

- `C both 'pnpm test packages/server/test/checklists/acceptance.test.ts' 'node tools/checks/owner-docs.mjs' 'node tools/checks/claude-md.mjs' 'node tools/checks/findings.mjs --report'` exits 0 (it runs typecheck, lint and check too)
- `node autobuild/steps/tprep1-checks.mjs docs` and `… fable` exit 0; every file, function and command named in the new sections exists
- the report has `Verify: exit 0`

## Out of scope

- Measuring (S16b), merging main, the archive, the "ready" message (the session writes it from the Deploy paragraph).

## Added on 31 December 2026

- From S06's report (HOWTO, "Use a checklist from a module"): `lockChecklist` takes `features`, and a module tries again on `photo_not_checked`. `docs/DECISIONS.md` takes the `Decision:` lines of the reviews before those of the builders where they differ (S05).
- From S10: the list of `REPLAY_REQUIRED` in `docs/ARCHITECTURE.md` lacks `preparation_erasures: 'preparation.erasures'`.
- From S09's review, two known limits for `docs/ARCHITECTURE.md`: a saved conversation of the assistant can quote an erased answer until it expires (owed to T12I, the erasure of a person; write it there too); a person cannot erase a checklist whose only record is deleted until the record is restored or the 30 days are over, a module can.
- From S09's report: generated record tables (design part 33) must be added to `recordTables()` before anything uses them, else the 30-day job takes a living record for one that is gone.
