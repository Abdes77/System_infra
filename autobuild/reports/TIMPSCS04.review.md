# Review of TIMPSCS04: the page "Bring in data"

Six small faults of the step corrected, none of them serious, and one test of another track repaired as main has it. The step and this review changed no frozen contract file, and copied no file. The full run is started as the last command, after this report: how it ended stands in `TIMPSCS04.md` (`Verify:`), not here.

## Found and corrected

My own review came first, but not blind: I had opened the patch of the second review together with the code, before I had written down my findings. Findings 1 to 5 are in that patch too. I checked each against the code, and each one of behaviour by taking it out again.

1. **Medium. Something that began and ended between two readings of the import was never followed.** The plan stayed the old one and nothing was said, so a step could go on over an old plan. `useActiveRun` now reads the plan anew and gives it as `ended` (`active-run.ts`). While the plan is read, for the time of one call, a step is free over the old one; a save there is refused by its version.
   Taken from the patch, with a guard it did not have: it would also have called the old one ended while the next one was at work already.
2. **Medium. The answer to "Start" called a person back who had left the list meanwhile** (by the browser's back, for example). The way to the new import is now given with the call, so it goes with the drawer (`List.tsx`).
3. **Low. "Taken from your company" stayed under a time zone the person had chosen** (`List.tsx`).
4. **Low. The drawer of the options said "That did not work" when nobody was signed in any more**, unlike every other part of the page (`Options.tsx`).
5. **Low. `assistant/rules/intake.ts` still said that the import has no screen**; the brief asks for that sentence to go.
6. **Low, new in this review. A question asked while an older answer was on its way was dropped.** After "Go on", that late answer could leave "paused" and its button on the screen for up to 10 s. Now it is asked once more as soon as the answer is there, still never twice at a time (`active-run.ts`).

Of the second review's patch everything is taken. Its test about a late answer to "Cancel" passes without any correction too; it is kept because it holds something true. Its line in `docs/DECISIONS.md` about `useActiveRun` stays.

Outside Owns: apps/client/test/billing-change.test.tsx, the known fault of board order 1229 that made the second full run red; exactly the two lines of main's commit 1d33df79e8 (the file is now the same as there), a wait for what the typing clears, no assertion changed. The file run five times: 109 of 109 each time.

`packages/server-admin/test/lifecycle/archive.test.ts` (board order 1297) is not touched.

## Faults planted

One at a time, against the three client test files; each taken out again, and the whole difference of the tree compared before and after. All red.

| Fault | Tests red | One that saw it |
| --- | --- | --- |
| a foreign project as an error page | 4 | its end: leads to the not-found page when the import is gone |
| called without the feature: `loadData`; the page | 1; 1 | who may open it: is not found without the feature, and nothing is asked |
| a code without a text (`too_wide`) | 3 | the words of the codes: `INTAKE_RUN_CODES` |
| `USD` filled in without a company | 1 | a new import: without a company |
| the name as markup | 1 | the list: draws a name as text |
| a paused run that locks nothing | 5 | cancel, pause and go on: a paused one ends with its cancel |
| closing without a question | 5 | a new import: when the workspace is full |
| asking that stops when the step changes | 1 | it goes on: when the person changes the step |
| `onWaiting` passed over | 1 | the frame: waits for a step that saves |
| a run older than the newest 50 not asked for | 2 | the address: asks for a run that is older than the newest 50 |
| only one of the two keys read at the end | 6 | cancel, pause and go on: a paused one ends with its cancel |
| `aria-current="page"` on the open step | 1 | the frame: draws the steps as links |
| correction 1 taken out; its guard taken out | 1; 1 | its end: is told, and the plan read; is not told of one that was never seen |
| correction 2 taken out | 1 | a new import: does not call the person back |
| correction 3 taken out | 1 | a new import: with a company |
| correction 4 taken out | 1 | the options of an import: say a refusal in our words |
| correction 6 taken out | 1 | cancel, pause and go on: asks again at once |

Correction 5 is a comment and has no test.

## Run after the corrections

- The brief's `pnpm test` command: exit 0, 47 files, 1784 tests.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- `pnpm bundle:report`, then `chunks page`: first load 341.15 kB (base 340.96, row of S03 341.16), page 10.32 kB of 15. The step's report has 341.14 and 10.19, from before the corrections.
- `pnpm test:pictures timpsc`: 5 passed. I looked at all 15 screens, wide and at 360 points, and the two mirrored ones, beside the four mock-ups: nothing cut off or outside, nothing to correct. At 360 points the refusal at the foot of the new import leaves room for one open import at a time, as the step's report says.
- The gate's `owns`, `untouched` and `report`: ok.

## Seen and left

- While `money.context` is still on its way, or when it fails, the new import shows the browser's time zone and no currency, and can be started like that. It says where the zone is from, and both can be changed later.
- The case "says the same when the server knows of a start the list does not" meets the server's refusal for closing only; for deleting, the list knows by then and asks nothing. Both answers are allowed by its assertion.

## Not checked

- The line of steps, "Go on" and a real run in a browser: `STEPS` is empty, so they are proved with made-up steps in the tests only. S05 has to look at them.
- `pnpm test:a11y` and the walk are TIMPSCS08's; `accessProblems` runs after each test of `data-imports.test.tsx`.
