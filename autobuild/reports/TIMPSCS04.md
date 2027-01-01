STATUS: DONE

# TIMPSCS04: the page "Bring in data"

A member of a workspace with `intake.core` finds "Bring in data" in Settings, sees their own imports, starts one with its options, renames, closes or deletes it, and opens it at an address that survives a reload. The frame has no step yet (`STEPS` is empty, as the brief says); steps are proved with made-up ones in the tests.

First load: 341.14 kB gzip by `pnpm bundle:report`; `TIMPSC-main` has 340.96, the row of `TIMPSCS03` 341.16. Difference to that row: -0.02 kB (0.3 allowed, 350 at most).

## Done when

1. The brief's `pnpm test` command (four client test files, `packages/server/test/shell`, `packages/server/test/assistant`, `packages/i18n/test`): exit 0, `Test Files 47 passed (47)`, `Tests 1779 passed (1779)`.
   `data-imports.test.tsx` (54 tests) by its groups:
   - who may open it: without the feature the not-found page, and no call from the page or from `loadData`
   - the list: loading, empty, error with "Try again", the order, a name as text, 25 and "Show more", cards on a phone
   - rename, close and delete: rename; close with its question; delete with its sentence; both say to cancel first while something is at work
   - a new import: options with and without a company, the browser's zone shown, country empty; `too_many_projects` with an open one from the second page of 100
   - the address: each part of SPEC section 3, a step with `runKinds`, a run without such a step, a run that is not among the 50, a foreign project, a foreign run
   - the frame: `aria-current="step"`; a step that waits, "Go on" off and "Saving…", on again afterwards and after a change of step
   - the options of an import: changed later, and a refusal in our words
   - what locks an import: a collect at work, queued and paused, another kind, a closed import, one being removed
   - somebody else signs in meanwhile: a late answer leads nowhere and is not kept
2. `data-imports-run.test.tsx` (23 tests, clock injected): 2 s, then 10 s after a minute; a hidden tab; a change of step; a reload; cancel, pause and go on; both keys read once at the end.
   KIMP61, `data-imports-words.test.ts` (17 tests): every code of the lists has its text in `en` and `ar-XB`; 0 missing.
3. `pnpm test:pictures timpsc`: exit 0, `5 passed`. See `Pictures:`.
4. `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page`: `page: 10.19 kB gzip of 15`, `timpsc-gate chunks: ok`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The first run of `check` was red in two files of this step (the word `company` as an identifier in `Options.tsx`; `import (` in a comment there and an import broken over two lines in a test); the code was changed, no check was. The gate's `untouched`: ok. Its `owns TIMPSCS04` reads the line `Outside Owns:` below, so it is run right after this report is written and before the full run, which starts only when it passes.
6. The full run is started by the last command, `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS04 --detach`. It had not run when this was written.
7. The reviewer's faults, planted one at a time and taken out again (checksums of the sources and catalogs compared afterwards). All red:

| Fault | Tests red | One of them |
| --- | --- | --- |
| a foreign project as an error page | 4 | the address: is not found for an import that is not there or another's |
| the page called without the feature: `loadData` | 1 | who may open it: is not found without the feature, and nothing is asked |
| the same: the page itself | 1 | the same test |
| a code without a text (`too_wide` taken out of `en`) | 3 | the words of the codes: `INTAKE_RUN_CODES` |
| `USD` filled in without a company | 1 | a new import: without a company: no currency |
| the name of an import as markup | 1 | the list: draws a name as text |
| a paused run that locks nothing | 4 | what locks an import: a paused one |
| closing without a question | 4 | rename, close and delete: closes only after its question |
| asking that stops when the step changes | 1 | it goes on: when the person changes the step, in the same pace |

8. More than asked: `pnpm test apps/client/test packages/server/test/intake`: 242 files, 10637 tests passed. `pnpm test:e2e e2e/data-from-outside.spec.ts` (Settings of `gallery`, which has `intake.core` now): 4 passed.

Pictures: 14 screens in `e2e/pictures/timpsc.shots.ts`, each wide and at 360 points, and the list and an import at work also mirrored (ar-XB). Looked at beside boards 13, 21 v2, 25 and 28. The test fails when something is drawn outside the window; nothing is.
- Corrected: the three buttons of a row broke into two lines and "Nothing yet" into two; the state stood far from the name of the import; on a phone the open imports offered after `too_many_projects` were easily missed, so that list takes the focus when it appears.
- Seen and left: at 360 points the refusal at the foot of the drawer leaves room for one of the open imports at a time, and the rest is scrolled to. That place belongs to `FormDrawer`.
- "At work" is drawn from the server's own answer with runs put in by the browser test, because no step can start one yet. The line of steps is in no picture, because `STEPS` is empty: S05 has to look at it.

NOT FROM BLOCKS: the list of imports: no block can read a module's data or run its operation yet (TBLK2, TBLK3, TBLK5), later TBLK12
NOT FROM BLOCKS: the frame of an import: the same, and no block draws steps that hold each other back or follows a run, later TBLK12
`blocks-first-allow.json` is not in the tree.

Rule 14: no search on the registry; nothing here is a format, a protocol or a known algorithm. Reused: `PageFrame`, `PageStateView`, `FormDrawer`, `return-focus`, `controls`, `countries`, `contextQuery` of the currencies page, `ownWork`, `pageChunk`, `loadFresh`, `StepNav`, `Table`, `Badge`, `Dialog`, `Alert`. No package added, no file copied.

Outside Owns: packages/i18n/test/i18n.test.ts, it holds the exact list of `NAMESPACES`, and the brief adds a word to that list; one line added, nothing loosened
Outside Owns: apps/client/test/billing-change.test.tsx, a known fault of that test (board order 1229) made the second full run red; taken over from main, commit 1d33df79e8, in the review: after typing it waits for what the typing clears, no assertion changed

Deviations:
- `&run=` wins over `&step=` when a step has the run's kind; SPEC does not say which. The step an import opens at by itself stays the same while it is open.
- An option once chosen can be changed but not emptied: `projects.update` has no word for that, and the contract may not change here.
- "Go on" is offered for a paused `collect` only, the one kind that pauses and that something can let go on.
- The run counts as at work until both keys were read anew, so a step does not get its controls back over an old plan.
- `refusals.ts` also has `droppedOf(code)`, for why a proposal of the AI was dropped: `too_many` means something else there.
- Commands run after this report: the gate's `owns` and the detached `run-verify`. The brief asks for the second; rule 13 foresees neither.

Skipped: no live check. The scan with `pnpm test:a11y` and the walk in the browser are TIMPSCS08's by its brief; here `accessProblems` runs after every test of `data-imports.test.tsx`.

For the next steps:
- A step is a row in `steps.ts`. It reads the run with `useRunAtWork()` (`run`, `ended`, `isCancelling`, `cancel()`, `goOn`) and never asks by itself. After it started a run it invalidates `projectKey(projectId)`, and the frame finds the run.
- The two shared keys are `projectQuery` and `planQuery`. A refusal is drawn with `said(refusalFrom(error), t)`.
- Tests: `mount(search, { steps, clock })`, `stepOf`, `handClock` and `hold` of `apps/client/test/data-imports-fakes.ts`.

For S10:
- `docs/ARCHITECTURE.md`: the page `/settings/data-imports`, its entry (`intake.core`, no right), the four parts of its address, `locked`, and that the frame alone follows the run.
- `docs/HOWTO.md`: "Add a step to an import", from the three lines above.
- `tools/test/count-baseline.json`: 94 new tests in three client files, and the new cases of `packages/server/test/shell/entries.test.ts`.
- `docs/DECISIONS.md` has eight lines `TIMPSCS04:`.
Tenants: 146 -> 146
Verify: exit 0 in 3556 s, 173555 tests
