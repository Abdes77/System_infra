# TBLK1S08 · Everything together, and a trial that is refused

## Outcome

The pieces of the track work as one, and it is shown that a new hand-coded screen cannot slip in.

## Read

- autobuild/SPEC.md; the reports TBLK1S01 to TBLK1S07 (Deviations, Count, Counted, Shell); `git diff --stat "$(git merge-base origin/main HEAD)" -- . ':!autobuild'` (`origin/main` itself moves when `coord.mjs` fetches)
- autobuild/specs/TBLK2/SPEC.md, TBLK3/SPEC.md, TBLK4/SPEC.md: "Where the track starts" and Requirements (what they take from this track)

## Owns

- any file of this track, to repair a seam; docs/ARCHITECTURE.md (new section `## Blocks first: the check and the names (track TBLK1)`: what is there, exact names, how the four pieces fit); docs/DECISIONS.md

## What to do

- **The trial.** Never in this checkout (git belongs to the orchestrator): `git clone` this folder into a scratch folder outside it, there point `refs/remotes/origin/main` at the clone's `HEAD` with `git update-ref` (so main has the file) and make a branch. Run `pnpm install --offline --frozen-lockfile` there (4 s; the check needs `@swc/core`), and bring this step's own uncommitted changes in: `git diff --binary HEAD | git -C <clone> apply --allow-empty`, and the new files of `git ls-files -o --exclude-standard`. First run the check without a case: it must pass. Then run the check on it, one case after another: (a) a new
  file in `apps/client/src/screens/` and a new `createRoute` in the staff app, without lines; (b) the same with lines naming `TBLK9` and a raised ceiling; (c) with `"track": "TBLK12", "added": "TRIAL"`; (d) as `stays` with a reason; (e) a removed screen whose line stays. (a), (b) and (e) are refused with a sentence a stranger can act on; (c) and (d) pass.
  Delete the folder afterwards.
- **The seam.** Register a made-up view and operation over procedures that exist, in the same scratch clone: `pnpm modules:catalogue`, the check, and `call` for its procedure through the test of module-call. Nothing of it stays in this checkout.
- Read the combined diff of the track for what no single step sees: names that differ between the files, two helpers for one thing, a type TBLK2 to TBLK4 cannot use.
- Is every address of the first list still right? Compare `apps/*/src` with the file once more by the check, and say in the report what the closing merge of main has to do: for each screen main brought meanwhile a line, by the rules of design section 11, and the ceiling with it.

## Done when

- the report has `Trial:` with the cases (a) to (e), command and the sentence printed, and `Seam:` with what was tried
- `node tools/checks/frozen.mjs --reviewed` exits 0 (record line and review of TBLK1S07)
- `pnpm test packages/ui packages/module-registry packages/blocks packages/runtime apps/client apps/admin tools/modules tools/autobuild tools/checks` passes
- docs/ARCHITECTURE.md has the section, and it agrees with the code
- the report has `Plan changes needed:` (or "none"), `For the chain session:` (lines main needs at the closing merge; that every other track must add its line when it merges main, with the four tables and three blocks the first list expects of T15I, T18L, TADS, TADC and TUI10 by name; that the check is run again after main is merged, because it compares with the main a branch holds) and `Shell:` (not over 350, the limit of the product, with the figure of the main it is merged with beside it)
- the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: the trial in its scratch clone beside the tests of one package. The long test command above (about 420 s) beside nothing but `pnpm lint`.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify comes
after the gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs an hour, and on GitHub machines that all tracks share, so look beyond your own
package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Repeat case (a) and one case of your own of the trial. Read the whole diff of the track once (`git diff "$(git merge-base origin/main HEAD)" -- . ':!autobuild'`): is something of the spec claimed and missing, a test weakened, a text or a request changed for people using the app?
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk1/verify-TBLK1S08.log`, it has ended (`grep -aE '^VERIFY-END| FAIL '` in it): when it is red, repair the cause, prove it
with the test that failed and say so in the review. Is there none, GitHub runs it on the code and the documents as you leave them, as soon as you have ended; nothing runs here beside you, so use the tests freely.
An earlier reviewer was stopped before its report. Its edits are in commit 5dcae2d03d and nobody has reviewed them or is known to have run their tests: `git show 5dcae2d03d -- tools docs/DECISIONS.md` (with a main that cannot be read, the sentence of `blocks-first` offers only the TBLK12 line). Judge them with the rest: keep, correct or take back, and say which.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Merging main (the track session does it at closing); any screen, view or operation.
