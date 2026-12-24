# TAS8: hand-over at the account pause of 24 December 2026, 08:25 UTC

Resumes when the chain session says so (planned Tuesday 29 December 2026, 16:00 UTC). The run is paused (`ab.mjs pause`), the hourly check-in is off.

## Where it stands

- 15 of 17 steps are built, reviewed, gated and pushed (to TAS8S10br, clause 5.7).
- **TAS8S11r, first pass (builder, attempt 1): not finished, not gated, NOT REVIEWED.** Its work is only in `autobuild/failed/TAS8S11r.wip.patch` (base commit `c9055b6fd`) and uncommitted in the working tree of the old container. Eight findings, F-38 to F-45 (six medium, two low), repaired with cases. Details: `autobuild/reports/TAS8S11r.notes.md`, which is inside the patch.
- Its full `pnpm verify` never exited 0. Runs 1 to 3: time limits in tests outside the track. Runs 4 and 5: 62,960 tests pass, only the 10 s `beforeAll` hook of `tools/kpi/test/kpi.test.ts` fails. Attempts 6 to 9: stopped after about 30 s on the same hook.
- After that: the independent review of the whole track on Fable, then TAS8S12r (acceptance, documents), then closing.

## To carry on

1. In the old container: the tree is as left; `git fetch` and merge the remote branch (two files under `autobuild/failed/`, nothing else). In a new container: check out the branch, `git fetch --unshallow origin`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, then `git apply autobuild/failed/TAS8S11r.wip.patch` (it holds `autobuild/state.json` too).
2. The hook of `kpi.test.ts` is repaired in `main` by `5dd9cbf30`; `tools/kpi` is protected for this step, so its agent may not touch it. It has to come by a merge of `main`, and that belongs between steps: never edit a brief, the plan or a protected file while the step is open (the tamper guard then blocks it, as with TAS8S02).
3. No reviewer has seen the patch. It must not reach `main` without the review of TAS8S11r.

## For the reviewer of TAS8S11r

- The first pass did not read every `read` handler to its end (some were only searched for writes): point 2 of the brief is not covered by it.
- Three test files outside the track were set to the version of `main`: `request-path.test.ts`, `ai-eval/builder.test.ts`, ads-wire-tiktok `harden/answers.test.ts`.
- Expectations in `permit.test.ts` and `resolve.test.ts` were changed to stricter ones.

## Traps

- **Fable is in `models` and `max_attempts` is 2** (hand-over in `autobuild/PLAN_REVIEW.md`). Never `ab.mjs retry` meanwhile. Before the review read the week's usage again; at 0.70 or more use opus and add the line to `autobuild/FABLE_OWED.md`. After the review go the way back (fable out, `max_attempts` 4, that review to opus).
- `kpi:k1` needs about 280 s, its suite stops at 240 s: TAS8S12r's brief says what to do. Do not run K1 across :00 or :30.
- At the merge of `main`: row `screens.check` = `read` in `packages/server/src/assistant/rules/screens.ts` with its test (TAS10 is in `main`), rows for every other new procedure, our `Grounds` type with `ai/grounds.ts`, `pnpm contract:record`, clause 5.7 after 5.6, finding numbers from F-38 may be taken, board order 198.
- For TAS1: it must build the typed parts of a message with `typedParts`. For TAS5: its plan also names clause 5.7 and needs the next number.
