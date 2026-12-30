# Spec of track TIMPSB: the import page

Part B of TIMPS (docs/design/part-40-core.md, section 7, the rows Preview, Confirm, Progress and report). Prepared material: the planner of this run writes `plan.json` from it. It starts when part A (the server half) and TIMPSC (the page, its frame, start, files, mapping) are in `main`.

## What TIMPSC gives (29 December 2026; it wins over anything else here and in the two briefs)

From section 3 of `autobuild/specs/TIMPSC/SPEC.md` at 3df2d6aa51; read that section as it is in `main` at the start.

1. **The page exists.** TIMPSB makes no page, list, shell entry, `data-in-access.ts` or assistant's rule, and no code that follows a run: it uses `useActiveRun` of the frame.
2. **Its two entries in `steps.ts`** are `{ key: 'preview', labelKey, runKinds: ['preview'], load, ready }` and `{ key: 'report', labelKey, runKinds: ['load'], load, ready }`.
   `runKinds` makes the page open there by itself when the newest run of a kind that has a step is one of these, and makes `&run=` lead there.
3. **Its components get `{ projectId, locked, run?, table?, onWaiting? }`.** `run` is the id from the address, checked to be of this import, also when it is older than the newest 50. `locked` is
   `null`, `'run_active'`, `'project_closed'` or `'project_removing'`: with a value nothing can be started, and the frame has the sentence. The step whose own run is at work keeps "Cancel" and "Go on".
   `onWaiting(true)` keeps the frame's "Go on: <next step>" off, with "Saving…", until `onWaiting(false)`: for a step that saves by itself. One that does not leaves it alone.
4. **S01, Owns**: `views/settings/data-imports/preview/**`, two entries in `steps.ts`, lines in `refusals.ts` and in `intake-codes`, `dataImports.preview`. Its address is `?project=<id>&step=preview`.
5. **S02, Owns**: `views/settings/data-imports/report/**`, `dataImports.report`. The `link` of the two notice kinds is
   `/settings/data-imports?project=<id>&run=<run id>`. "Correct and send again" links to the step `files`, which exists now.
6. **Its walk** starts from `e2e/extras/data-imports-helper.ts` (made here, S08): an import with one file, read and proposed. `intake.core` is on in `gallery` already.
7. **Pictures** of its screens are added to `e2e/pictures/timpsc.shots.ts` or stand beside it.

## Why ours

- REQUIREMENTS section 23 and CHAIN_D difference 5: a track builds its screens with its feature. TIMPSC owns the page and the other import screens, not these two steps of it: TUI06 is closed and did not cover them, TBLK8 converts T06C's schedules, part 60 section 11 has no line for part 40.
- The key `intake.core` stays off, so no customer meets the gap until then.

## Requirements

- **Q40.146 Preview and confirm.** The step `preview` of `/settings/data-imports` shows a preview with everything the server says about it, and a confirmation that names each consequence: updates, cleared fields, what has no home, every unused column, every table no type takes. Each refusal has its sentence.
- **Q40.147 Progress and report.** The step `report` of the same page shows a load at work and, at its end, what became of every row, the sums, and the skipped rows to download.
- **Q40.148 Client.** Both locales, logical directions, tokens, phone and keyboard; K6 not worse than at the start; the page is a late chunk.

(The planner checks that the three numbers are still free.)

## Steps

| Step | Title | Kind | Build | Review |
| --- | --- | --- | --- | --- |
| TIMPSBS01 | Preview and confirm (`steps/TIMPSBS01.md`) | build | opus, medium | opus, high |
| TIMPSBS02 | Progress and report (`steps/TIMPSBS02.md`) | build | sonnet, medium | opus, high |
| TIMPSBS03 | Acceptance: `main` merged first; K6, the browser suite, the documents, the ready message | accept | sonnet, medium | opus, high |

- **Full verifies.** The steps own different folders and namespaces (points 4 and 5 above). They share `steps.ts` and may share `refusals.ts`: S01 makes both entries of `steps.ts`, and the planner keeps every other file on one side, so that one run covers both by board order 159; else each has its own. The one at acceptance on merged `main` stays.
- **Blocks first.** Look at `main` at the start: with TBLK2, 3, 5 and 6 there, both briefs are written anew for configured pages before anything is built. On 29 December 2026 none of them was.
- The review looks at what TIMPS's review left out: does the page show or keep something after the user changes?
- The run starts from the general parts of `autobuild/archive/TIMPS/steps/_common.md` (running things, reports, reviews) and its gate commands `run-verify`, `wait`, `verify`, `owns`, with lists of its own.

## Owed, not built here

Start, Files, Mapping (with the sentences on `column_not_used`, `replaced` and a foreign currency) and "What the AI may see" are TIMPSC's. The planner checks in TIMPSC's spec who builds the Undo button, and lists it as owed if nobody does.
