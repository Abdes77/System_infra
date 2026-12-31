# TIMPVWS06b · Screen: choose, start, follow, go on

## Outcome

In an import from a connected platform a person sees what the platform holds, chooses what to bring in, starts, and sees for each part how far it is, why it waits or has stopped, and what to do; days later too, after a reload, on a phone.

## Read

- autobuild/SPEC.md: Q40.348, "Screens"; the report of S06a
- `autobuild/RULES.md` rules 16 and 17; docs/REQUIREMENTS.md sections 4.2 and 23; the look of autobuild/designs/vanyre/BRIEF.md (boards 13, 21 v2, 25, 28)
- TIMPSC as it is in `main`: autobuild/specs/TIMPSC/SPEC.md sections 3, 4 and 6 (page, frame, steps, texts, first load) and what its archive under autobuild/archive/TIMPSC/ says of words and pictures (`steps/_common.md`). **The merged code is right where a name here differs**
- apps/client/src/views/settings/data-imports/**; packages/api-contract/src/contract/intake/{sources,collect,projects}.ts; packages/server/src/procedures/intake/sources.ts and intake/connected/{projects,outcome}.ts (what each code means for the person)
- packages/i18n/locales/en.json: `connectors.importErrors`, `connectors.importNotices`, `connectors.google_sheets` (`params`, `importNote`), `connectors.google_contacts.objects`

## Owns

- `data-imports/source/Source.tsx` with what it needs beside it (new); `steps.ts`: the entry `source` and one optional member; `Frame.tsx`: the lines that read it; `refusals.ts`; `dataImports.source` in the catalog
- `apps/client/test/data-imports-source.test.tsx` (new), `data-imports-fakes.ts`; e2e/pictures/timpvw.shots.ts

## Do not change

The server and the contract; `active-run.ts`, the steps of TIMPSC and TIMPSB, the addresses.

## Interfaces

- **The step.** `ImportStep` gets `sourceKind?: 'files' | 'connector'`: a step with it is drawn, counted and opened only in an import of that kind (`projects.get` has `sourceKind`); without it, always. `files` gets `'files'`; the new entry `{ key: 'source', labelKey, sourceKind: 'connector', runKinds: ['collect'], load, ready }` stands in its place, ready when a table is `ready`. Match, Check and Result stay as they are.
- **What there is**: `sources.objects`, page by page on "Show more"; name, count where the platform tells one ("not told" where it does not), a tick; `taken` is ticked at first. At most 200 can be chosen, and the page says so. Asking is a call to the platform: one at a time, at the person's press or once on opening, never again by itself; `rate_limited` and `connection_busy` say when to try again.
- **What must be added**: the parameters of the source from `sources.list`, a list of texts with its label and number (the links of Google Sheets). For `google_sheets` the text `connectors:google_sheets.importNote` stands beside the start, always. What the address books keep to themselves (birthday, spouse, children) is said in one sentence.
- **Start**: `sources.choose`, then `collect.start`. `other_account`: "This import belongs to another account of the platform. Make a new import for this one", with the button. `FORBIDDEN`: whom to ask. A new start over tables that are there asks first and says that their rows are read anew.
- **Following**: the frame's `useActiveRun`; each new answer of it reads `['intake', 'source', projectId]` (`sources.get`) again, so nothing here polls. For each object: its name, state in words, rows so far, what was left out and why, its notices with their numbers. Over all: at work; waiting, with the reason and the time it goes on by itself; paused, with the reason and **what the person does**: "Sign in again" (S06a's part, and then "Go on"), "Go on" for a spent quota or a platform that did not answer, both by `collect.start`; ended, with what is not in it. `reading: null` after 30 days: "How the last reading went is no longer kept."
- **Kinds of code**: errors from `connectors.importErrors`, notices from `connectors.importNotices` (or the source's own group where S06c and `google-harden.test.ts` say so); one without a text gets the general sentence with its number.
- Locked by another run, a closed import: the frame's sentence, the content without controls.
- **Rules of the page** (TIMPSC's, they hold here): loading, empty, error with "Try again", no permission; from 360 points wide; keyboard and screen reader; `start/end`; colours from tokens; texts in `packages/i18n/locales/en.json` and `pnpm i18n:test-language`; a write after a wait through `ownWork()`; an answer for another user shows and keeps nothing; the two shared query keys and no others for the same answers; only the frame's `useActiveRun` follows a run. Names from the platform are drawn as text, never as markup or a link, and go into no address, log or stored browser data. A code is a text of ours, an unknown one the general one.
- **Late code**: nothing new reaches the first load. `pnpm bundle:report` before and after: the shell grows by at most 0.3 kB and stays under its limit (`First load:` in the report); this step's chunk is at most 20 kB gzip.
- **Blocks first**: no block can read a module's data or run its operation until TBLK2, 3, 5 and 6 are in `main`. Look first: with them there, build it as a configured page and say so. Else the report has `NOT FROM BLOCKS: <screen>: <reason>, later TBLK12` for each screen, and its line in `blocks-first-allow.json` when that file is there. No new part of `@erp/ui`.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS06, TIMPVWS06a, TIMPVWS06c.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS06b.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `data-imports-source.test.tsx` passes with `objects:` (two pages, no counts, more than 200), `sheets:` (the note is there before the start; a wrong link), `start:` (first, again after a question, `FORBIDDEN`), `progress:` (three objects in three states, a wait with its time, one left out, notices), `paused:` (signed out, quota, not answering, another account signed in), `going on:` (after a sign-in, after a reload), `steps:` (an import of files has no step `source`, a connected one no `files`; the address without a step opens the right one), `other account:`
- TIMPSC's and S06a's tests pass; of them only what counts the steps was changed, named in the report
- `node autobuild/steps/timpvw-gate.mjs locked pnpm test:pictures timpvw` passes: choose, at work, paused, ended; looked at beside the boards and TIMPSC's `files`
- `static` exits 0; the report has `NOT FROM BLOCKS:` and `First load:`

## Out of scope

Match, preview, report; scheduled reads (TIMPD); the browser walk (S06c); a new procedure.

## Order 507 (holds for every screen of a platform)

- Uploading the customer's own export is the first way offered, always; a platform comes after it.
- A way in by a pasted token has its own feature key, off. No screen offers it where the vendor's terms forbid it or are unclear (`docs/HUMAN_TODO.md`, 12.TIMP-1, and the vendor notes): not even with the key on. Which entries may be offered is one list in the code, by connector, each with the terms it rests on; an entry that is not in it is shown nowhere. Tests hand in a list of their own; the browser walk uses a connection that is there already.
