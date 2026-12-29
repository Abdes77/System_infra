# TBLK1S02 · Only down, and the figure

## Outcome

The number of screens to convert can only fall: a ceiling above main's, or a new line to convert that is not an announced exception, is refused. The figure is
printed by the check and by the progress report the owner reads.

## Read

- autobuild/SPEC.md Q60.2, Q60.4; docs/design/part-60.md section 4.10 (last three points) and section 11, rule R-B
- tools/checks/blocks-first.mjs, its allow file and test (TBLK1S01); tools/checks/frozen.mjs `isRepositoryRoot` and how it calls git
- autobuild/coord.mjs: `progress` and `progressText` (about lines 700 to 852) and `view` in `store` (about line 975); tools/autobuild/coord.test.ts lines 600 to 675

## Owns

- tools/checks/blocks-first.mjs, tools/checks/fixtures/blocks-first/**, tools/checks/test/blocks-first.test.ts, tools/checks/main-version.mjs (new)
- autobuild/coord.mjs (`view`, `progress`, `progressText` only) and tools/autobuild/coord.test.ts; docs/DECISIONS.md (lines at the end). One of the lines is about this build, not this step: "TBLK1, where the full verify runs: from TBLK1S02 on the one full
  `pnpm verify` of a build step runs to its end on the committed code in a git worktree of its own while the step is reviewed, and the review's gate passes only when it is green on that code (difference 8 of
  `autobuild/CHAIN_C.md` has the builder run it before the gate). Same command, same tests, as often as before; no limit is changed."

This brief names autobuild/coord.mjs on purpose: it is the one exception to rule 11. Touch nothing else under `autobuild/` but your report.

## Interfaces

**`main-version.mjs`** exports `mainVersionOf(root, path)` → `{ state: 'unknown', why }`, `{ state: 'absent' }` or `{ state: 'present', text }`: the file as `main` had it that this tree
builds on. TBLK1S06 uses it for the catalogue.

- In a repository root: the merge base of `HEAD` and `origin/main`, then the file there. When `HEAD` holds main (after a merge, on GitHub's pull request) that is `origin/main` itself. When main has
  moved on, a track is compared with the main it holds, so that another track's conversion does not turn it red before it merges main; the merge gate still compares with the newest (DECISIONS line:
  the spec says "above that of `origin/main`"). No network, never a fetch. When the ceiling is above that of the current `origin/main` but not above the merge base's, the check passes and prints a warning with both figures per kind,
  and that the merge gate will refuse it until main is merged and the ceiling set.
- `unknown`, never an exception: no ref `origin/main`, no common commit or a missing object (a checkout may be a shallow clone or have no remote at all), no git. The check then says
  `not compared with main (<why>)` and passes.
- A root that is not a repository's top folder (a fixture sits inside this one: never read this repository's main for it): the file `main/<path>` under the root is main's version when it exists, else `unknown`.

**Only down**, when main's version is `present`; `absent` is the first merge and passes:

- a ceiling above main's, per kind, fails, unless the surplus is at most the number of new lines of that kind that are the exception;
- a line with `track` for which main has no line with a `track` under the same kind and name is new. It must be the exception: `"track": "TBLK12"` and `"added": "<track id>"`. Once
  `autobuild/archive/TBLK12` exists no exception holds. The sentence names the ways out: make it from blocks, or a `stays` line with its reason, or (until then) the exception;
- a new `stays` line, and a line that changes its track or becomes `stays`, pass.

**`--count`** prints per kind how many are to convert, how many of these are only expected (no such screen yet) and how many stay, then the line `Hand-coded screens: <n> to convert, <m> stay` (sums over the
lines of the file). With `--blocks` also, per general block, on how many pages it stands: pages of `templates/*/objects/pages.json` (tree of `root`, `children`, `slots`) and of `apps/*/src/pages/*.json`
when there are any. Both exit 0 and judge nothing. `node tools/checks/blocks-first.mjs [root] [--count [--blocks]]`; unknown options of the self-test mean nothing.

**The progress report.** `view` reads `tools/checks/blocks-first-allow.json` from main as it reads the other lists (`run(['show', …])`), missing or broken gives null; `progress` gives `screens: { convert, stay } | null`;
`progressText` prints the same sentence as `--count` on a line of its own after "In main: …", and nothing when null. `coord.mjs` stays without imports of this repository.

## Done when

- fixtures: a ceiling above main's; a new line to convert that names `TBLK9`; one that names `TBLK12` without `added`; one with both after TBLK12 is archived
- blocks-first.test.ts: the output of `--count` and of `--count --blocks` on a small root, written out; and, in temporary git repositories it makes itself: main without the file; the same file; a lower ceiling; the exception; a new `stays` line; main moved on
  (with a lower ceiling there: passes, with the warning and both figures); no `origin/main`; a
  shallow clone without a common commit: each passes, with "not compared with main" in the last two
- coord.test.ts: the line with the figure, and no line and no error when the file is missing
- `node tools/checks/blocks-first.mjs --count --blocks` exits 0 in under 3 s; its output stands in the report under `Count:`
- `node autobuild/coord.mjs progress` exits 0 (it fetches every branch: the first run may take two minutes, later ones three seconds)
- `pnpm check:selftest` passes in under 45 s here; the gate's commands exit 0; the full verify follows (below)

## Commands

While you build, run only this step's own tests. May run together in one call: `pnpm test tools/checks/test/blocks-first.test.ts tools/autobuild/coord.test.ts` beside `pnpm check:selftest`.
Never together: two commands of the browser stack (ports 3000 and up, database `erp_e2e`: `pnpm test:e2e`, `test:a11y`), two that write
`apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`).
`pg_ctlcluster 16 main start` first if PostgreSQL is down.

Give long calls `timeout: 600000`.

Last, when every code file is final, run every command named under "Done when" once more. **You do not run `pnpm verify`.** The step's one full verify starts when the gate has committed your work, in a
worktree of its own, and the step does not end before it is green. A red one costs an hour and more, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run
those tests too. Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
A line the gate looks for in the report (those named under "Done when") starts at the first column, without markup.

## For the reviewer

You did not see the work. Try to raise the number unnoticed: rename a line, move it between kinds, swap `stays` and `track`, lower one kind and raise another, a file on main that is broken JSON. Does a clone without `origin/main` pass and say so? Is a fixture ever compared with this repository's main?
**The full verify of the built code runs beside you** in a worktree of its own (`/home/user/tblk1-verify`: leave it alone). Meanwhile read and edit here as you like, but start nothing that uses a test
database, a browser, a port or many CPUs (`pnpm test`, `test:e2e`, `typecheck`, `lint`, `check`, `check:selftest`, `bundle:report`, `modules:catalogue`): it would disturb the run and give false failures.
Do all your reading first. Then `bash autobuild/steps/tblk1.sh verify TBLK1S02` (`timeout: 600000`; the same call again while it exits 3) until it shows `VERIFY-END`, and then your own commands.
If it is red: repair the cause, prove it with the test that failed, say so in the review, and give the same command again; it then runs on your repaired code. A test of another subject that fails: run
it alone, then once more with `--new`, and write both outputs into the review.
If you changed a file: after `VERIFY-END` this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass. After a green run you do not run the
full verify again; TBLK1S09 runs it on the final code.

## Out of scope

- Which screens are on the list (TBLK1S01); a rule that refuses every new `track` line for good (TBLK12, Q60.222).
