# TIMPSCS09 · Undo

> **This step waits for TIMPS2 in `main`**, merged into this branch by the session. The gate's `undo` says whether it is there; if not, `STATUS: BLOCKED`, not yours to build.
> The contract below is that of TIMPS2's plan (its branch `claude/final-build-timps2`, step TIMPS2S05). **Compare it with the code first**; where they differ the code holds, and the report says so under `Contract:`.

## Outcome

The person who made an import takes its last load back, knows before what will happen, sees it go, and reads afterwards what was removed, set back and kept, and why.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.734, section 3 ("Undo stands in the frame's list of runs"); docs/design/part-40-core.md 5.6; reports of S04, S08
- packages/api-contract/src/contract/intake/undo.ts, projects.ts (`counts.undo`, `undoneByRunId`); packages/server/src/procedures/intake/undo.ts, intake/undo.ts (every refusal and reason)
- apps/client/src/views/settings/data-imports/{Runs.tsx,refusals.ts,files/**} (how a run is shown), active-run.ts; how another screen links to a record

## Owns

- apps/client/src/views/settings/data-imports/Runs.tsx, undo/** (new, late), refusals.ts, packages/i18n/locales/**
- apps/client/test/data-imports-undo.test.tsx (new)
- packages/api-contract/src/contract/intake/codes.ts and packages/server/test/intake/codes.test.ts: only when TIMPS2 or TIMPS brought codes the lists do not have

## Do not change

- TIMPS2's files; the server otherwise. A fault there: `STATUS: BLOCKED` with a case that shows it.

## Interfaces

- `intake.undo.start { projectId, runId }` → `{ runId }`; refusals `run_active`, `project_removing`, `nothing_to_undo`, `already_undone`, `newer_run`, `too_old`, and `FORBIDDEN` from a preview.
- `intake.undo.kept { projectId, runId, cursor? }` → `{ kept: { typeId, recordId, reason }[], hidden, nextCursor }`; `runId` is the load or its undo; a page may be empty and still have a `nextCursor`; `hidden` counts the ones of that page the person may not read. Reasons: `changed`, `in_use`, `forbidden`, `gone`, `rights_changed`, `cannot_restore`; `reference_cleared` if the code has it.
- **"Undo this import"** on the newest load that is not undone and whose end is at most 30 days ago; the server has the last word. First the question: how many records were created and will be removed, how many were changed and will be set back, that later changes by people are kept, that it cannot be taken back.
- Then the run is followed by `useActiveRun` (S04; cancel; cancelled or failed: "Go on with the undo", a new `undo.start`). Afterwards: removed, set back, kept by reason, from `counts.undo`; the kept ones 100 at a time, each with its reason in words and a link that opens the record by its type and id (no name of it is asked for, none is stored); the hidden ones only as a number, added up over the pages.
- An undone run says so, with the day. Lists and records the person has open elsewhere learn of the change by the usual events; nothing is emptied by hand.
- Every code has its text (`refusals.ts`; `data-imports-words.test.ts` finds the missing ones).

## Done when

- `node autobuild/steps/timpsc-gate.mjs undo` passes
- `pnpm test apps/client/test/data-imports-undo.test.tsx apps/client/test/data-imports-words.test.ts apps/client/test/data-imports.test.tsx packages/server/test/intake/codes.test.ts` passes: the question with its numbers; each refusal; progress, reload, cancel, go on; kept over several pages with an empty one and hidden ones; each reason; an undone run; another user in the tab
- `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page` passes
- typecheck, lint, check pass; the gate's `owns TIMPSCS09`, `untouched` pass
- The report has `Contract:`, `NOT FROM BLOCKS:`, `First load:`
- **This step starts no full run**: S10 holds the one of both on the final tree (board order 159: no file in common), and repairs here what is red there. So run the touched suites with care, `apps/client/test` whole once included
- Reviewer's faults, each red: paging stops at an empty page; `hidden` named by id; undo offered on an older load; no question before the start

## Out of scope

- What undo does (TIMPS2). The report of a load (TIMPSB); it may draw this component. A browser walk: none is added.
