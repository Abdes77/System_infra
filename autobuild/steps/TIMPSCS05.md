# TIMPSCS05 · Files

## Outcome

A person drops their files, sees each go up, has them read, and learns in plain words what was found in each and what was not read and why.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md Q40.722 to Q40.725, section 6 (chunks); reports of S03, S04
- packages/api-contract/src/contract/intake/{files,collect,projects,codes}.ts; packages/server/src/intake/uploads.ts, collect.ts (`noticesOf`, `sourceStaged`)
- packages/ui/src/components/file-drop.tsx; packages/runtime/src/files/send.ts; apps/client/src/views/settings/data-imports/{Frame,Runs}.tsx, queries.ts, refusals.ts
- apps/client/src/views/settings/scheduling/leave.tsx (`LeaveGuard`), views/settings/scheduling.tsx and its tests; data-imports/active-run.ts

## Owns

- apps/client/src/views/settings/data-imports/Files.tsx, files/** (new); steps.ts (the entry `files`), refusals.ts, packages/i18n/locales/**
- apps/client/src/views/settings/data-imports/Frame.tsx (the uploads live there); apps/client/src/views/settings/parts/LeaveGuard.tsx (new, by moving), scheduling/leave.tsx, scheduling.tsx
- apps/client/test/data-imports-files.test.tsx (new), data-imports-fakes.ts; e2e/pictures/timpsc.shots.ts

## Do not change

- The server, the contract. `packages/ui` and `packages/runtime` only for a real fault, named under `Outside Owns:`.

## Interfaces

- **Before sending**: `sortFiles(chosen, there)` in `files/`, pure: refused by name with a code of `INTAKE_VALIDATION_CODES` for a wrong extension (`INTAKE_FILE_EXTENSIONS`), an empty file, one above `INTAKE_FILE_BYTES`, one over `INTAKE_FILES_MAX` with those already there; the others go on. A workspace's own smaller limit comes back from the server and has the same text.
- **Sending**: `files.start` → `putFile` → `files.complete`; at most 3 at a time, hashing included (a file is whole in memory while it is hashed); a bar in bytes; cancel; "Try again" makes a new `files.start`. A cancelled or failed one is removed with `files.remove`. The link and the hash stay in the function that uses them: not in a query, state, log or error.
- **Uploads belong to the frame, not to the step**: they go on when the person changes the step, and are seen again when they come back. What sends (`loadFileSending`) stays late code.
- **Leaving**: the body of `LeaveGuard` moves to `parts/LeaveGuard.tsx`; its texts and its rule "is this leaving?" become settings, because it takes a move within one path for none, and list and steps of this page share one path. The page of scheduling keeps its texts, its behaviour and its tests as they are.
  Here it asks while a file is on its way: when the person leaves the import (also for the list or another import), the page, or the tab; not when only the step changes; not otherwise.
- **Reading**: "Read the files" → `collect.start`, then the run of `useActiveRun` (S04), which has pace, reload and the end; no asking of its own. Cancel; a paused run has "Go on" (`collect.start`). `locked` (S04): no dropping, removing or reading, with the frame's sentence.
- **What was read**: per file its tables with rows and columns, its notices with their number and table, or its refusal with what to do; tables that took the place of others (`replaced`: name, rows before and after). Remove asks and says that the file's tables go. `more_notices` says how many more.
- The step is `ready` when at least one table is `ready`.

- **From S03 and its review** (`autobuild/reports/TIMPSCS03.md`, `TIMPSCS03.review.md`): `FileDrop` wants the text `over`. `putFile` tells progress only when `onProgress` is given, and `onProgress` only sets state: it never throws. Progress can reach the whole size before a refusal comes, so a full bar is not yet a sent file: "sent" is said only after `files.complete`, with a test of a refusal after the last byte.

## Done when

- `pnpm test apps/client/test/data-imports-files.test.tsx apps/client/test/data-imports-words.test.ts apps/client/test/data-imports.test.tsx` passes: each refusal beside a good file; never more than 3 on the way; progress, cancel, again; the question on leaving the import, and none on changing the step, with the upload going on; a reload in the middle; the step while locked; pause and go on; `replaced`; a run ended by each code of a run
- `pnpm test apps/client/test/scheduling.test.tsx apps/client/test/scheduling-calendly.test.tsx` passes, both files unchanged; `pnpm test:pictures timpsc` passes with files on their way, read, refused, looked at
- A test finds neither link nor hash in the query cache, the page, `localStorage`, `sessionStorage` and the console
- `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page files` passes
- typecheck, lint, check pass; the gate's `owns TIMPSCS05`, `untouched` pass
- The report has `NOT FROM BLOCKS:`, `First load:`, `Pictures:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS05 --detach`, and end
- Reviewer's faults, each red: one wrong file stops all; an upload that ends with the change of step; the link kept in state after the end; a removed file without a question; a late answer after another user signed in

## Out of scope

- Documents and pictures (TIMPU3), connected platforms (TIMPVW), the plan (S06a, S06b).
