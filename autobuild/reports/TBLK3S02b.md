STATUS: DONE

# TBLK3S02b · The run

Rule 14: the run is platform code, no search. Used as they are: `problemOf`, `askFor`, `ownCache`, `rereadType`, `newId`, `namespacesOf`, `toast`, the guard of S02a. `fast-check` (in the catalog of the workspace already) is now a development dependency of `@erp/runtime`.
NOT FROM BLOCKS: none: no screen, only the messages of `toast`.
KB5: 500 runs each, seed 6041, 0 presses with two effects. commandId: 1676 presses, 3308 calls, 1676 effects. version: 1676 presses, 3308 calls, 878 effects. both: 1676 presses, 3308 calls, 878 effects. neither: 1676 presses, 1676 calls, 1248 effects. Nobody knew the outcome 1066 times (neither: 879); 1719 second presses while the first was under way.

## What is there

- `packages/runtime/src/data/modules-run.ts` (new, a chunk of its own of 5 kB): steps 2 to 9, *Try again*, the version, the words. It takes `form` and `question` as functions (`RunParts`); nobody gives them yet. Any `result` but `none` ends as not available.
- `packages/runtime/src/render/OperationsProvider.tsx`: the press (`createRunFor`), settled in its own tick: whose it is, the copy, the guard, then the chunk is loaded. New prop `parts` (for S03 and S04). `useOperationsOfPage` takes the place of `useBlocksOfPage`.
- `actions.ts`: `runOperation` with `then`; `reach.ts`: `openablePages` follows `then`; texts `modules.run.*`.

## Done when

1. **run.test.ts**: 155 tests passed, the file in about 5 s (limit 30 s). The order of the nine, one refusal for each, and KB5 over a server in memory that counts effects by the press they came from; two tabs, double presses, faults before and after the work, answers and *Try again* in random order. A failure prints seed and path (`fast-check`).
   Broken on purpose, each alone, every time red: the guard (KB5 red in 4 kinds), a new `commandId` for *Try again* (1), another version for it (2), the rule for an outcome nobody knows (4), *Try again* for an operation with neither (1); and outside KB5 the version of another row, the key, the question on a page that is not ours, the second look at the rights, undeclared args, the copy, nobody known, a press of the person before, the look before `then`, reading again after `CONFLICT`, `then` given the event. These were tried before a last shortening of `actions.ts` and `OperationsProvider.tsx` that changed no rule.
2. **In the same file**: undeclared args by a block, in `args` and in `ask` of a page (`extra`, `version`, `commandId`, `constructor`, `toString`, `__proto__`); a version of another row; another person, or the end of the session, while the form or the question stands, during the call, before `then` and while *Try again* is offered; a press while nobody is known; `errors` in its three forms; `then` with a `field` after `none` is null.
3. **`ours` and the key**: 16 cases, button and block, quiet and not, with and without `ours` and the key.
4. **preview.test.tsx**: 4 tests passed (read only, "Live actions", "View as", `ProposedPage`), each by a button and by `modules.run`: `api.call` 0 times. Without the stop in the run all 4 fail. The second stop, in the client of the app, is held by `module-call.test.ts` of S02a; here `call` is a stand-in that would send.
5. **The commands**, one after the other on the final code:
   - `tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`.
   - `tblk3.sh tests` with the paths of the brief: `Test Files 641 passed (641)`, `Tests 15783 passed (15783)`, `RUN-END exit 0 in 449 s`.
   - `tblk3.sh shell`: `shell 344.02 kB, at most 344.25 (main 342.25 + 2, never over 350)`. `modules-run-*.js` and the text `modules:run` are in no file of the first load (read from `bundle-report.json`).
   - `pnpm test:e2e e2e/blocks-actions.spec.ts e2e/modal.spec.ts`: `8 passed (33.0s)`.
   - `cost.test.tsx` is unchanged and passes.

Not run, as the brief says: `pnpm verify`.

## Tests of before that were changed

`operations.test.tsx`: the outcome `unavailable` of a run is now waited for, because the code of the run is loaded first. The case of `AnswerScreen` failed once in about ten runs, on the first one after many changed files: its chunk was loaded inside the one second of the wait. It is now loaded before; the assertion is the same.

## For the reviewer and the next steps

- **0.23 kB of the first load are left** for the whole track (this step took 0.71 kB: the press has to be there before the chunk). S03 to S08 have to stay in chunks of their own.
- After *Try again*, an operation with a version only, whose lost call had done the work, is answered `CONFLICT`. The person reads that the row was changed, and it is read again; nothing can tell that the change was their own.
- A new press of the same button after an unknown outcome is a new press with a new `commandId`. Only *Try again* repeats the old one, and its text says so.
- `then` still runs when the person has left the page meanwhile, with the last variables and address that page had.
- TBLK2: `modules.reread(names)` is the optional function that reads views again.
- An own `toInput` is looked up in `MODULE_PARTS`; the staff app (TBLK11) needs its own list there.

Deviations:
- `OperationOutcome` (packages/blocks/src/modules.ts) has a new member `unknown`; the type allows additions by this track, and `refused` would be untrue.
- packages/runtime/src/data/modules-operations.ts, not among "Owns": `ask()` gives a promise, so that a run can wait for the catalogue, and the look-up of an operation is one function for both callers.
- `SERVICE_UNAVAILABLE` is listed as said by the app and as an outcome nobody knows. The run does speak then: only it can offer *Try again*.
- Rights and connection are looked at once more right before the call, which the nine steps do not name.
- In `actions.ts` an operand reads own members only, and `__proto__` as the name of an arg is kept, so that it is refused and not lost. This holds for all actions.
All but the second and the last are in `docs/DECISIONS.md`.

Skipped: none
