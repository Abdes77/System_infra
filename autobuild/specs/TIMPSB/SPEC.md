# Spec of track TIMPSB: the import page

Part B of TIMPS (docs/design/part-40-core.md, section 7, the rows Preview, Confirm, Progress and report). Prepared material: the planner of this run writes `plan.json` from it. It starts when part A (the server half) is in `main`.

## Why a page, and why ours

- REQUIREMENTS section 23 and CHAIN_D difference 5: a track builds its screens with its feature. No other track owns these: part 40's catalogue has no screen track, TUI06 is closed and did not cover them, TBLK8 converts T06C's schedules, part 60 section 11 has no line for part 40.
- The key `intake.core` stays off, so no customer meets the gap until then.

## Requirements

- **Q40.146 Preview and confirm.** `/settings/data-imports` lists a person's own imports, shows a preview with everything the server says about it, and a confirmation that names each consequence: updates, cleared fields, what has no home, every unused column, every table no type takes. Each refusal has its sentence.
- **Q40.147 Progress and report.** The same page shows a load at work and, at its end, what became of every row, the sums, and the skipped rows to download.
- **Q40.148 Client.** Both locales, logical directions, tokens, phone and keyboard; K6 not worse than at the start; the page is a late chunk.

(The planner checks that the three numbers are still free.)

## Steps

| Step | Title | Kind | Build | Review |
| --- | --- | --- | --- | --- |
| TIMPSBS01 | My imports, preview and confirm (`steps/TIMPSBS01.md`) | build | opus, medium | opus, high |
| TIMPSBS02 | Progress and report (`steps/TIMPSBS02.md`) | build | sonnet, medium | opus, high |
| TIMPSBS03 | Acceptance: `main` merged first; K6, the browser suite, the documents, the ready message | accept | sonnet, medium | opus, high |

- **Full verifies.** Both build steps work in `views/settings/data-imports*` and in the namespace `dataImports`, so by the ruling on board order 159 each has its own; or the planner splits the files (progress and report in files and a namespace of their own) and one run covers both. The one at acceptance on merged `main` stays.
- **Blocks first.** Look at `main` at the start: with TBLK2, 3, 5 and 6 there, both briefs are written anew for configured pages before anything is built. On 29 December 2026 none of them was.
- The review looks at what TIMPS's review left out: does the page show or keep something after the user changes?
- The run starts from the general parts of `autobuild/archive/TIMPS/steps/_common.md` (running things, reports, reviews) and its gate commands `run-verify`, `wait`, `verify`, `owns`, with lists of its own.

## Owed, not built here

"Start a new import", Files, Mapping (with the sentences on `column_not_used`, `replaced` and a foreign currency), "What the AI may see", Undo. No track owns them. A track must be given them before the module is offered to a customer: until then a person can use this page only for a project made through the API.
