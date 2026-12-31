# Review of TBLK1S02 "Only down, and the figure"

## Found and fixed

1. **Low, correctness: a fixture could be compared with this repository's main.** With `GIT_DIR` set (git sets it for a hook), git calls any folder the top of that repository. `GIT_DIR=$PWD/.git node tools/checks/blocks-first.mjs tools/checks/fixtures/blocks-first/ceiling-above-main` said "blocks-first ok" and exited 0 on a violation. `tools/checks/main-version.mjs` now drops `GIT_DIR`, `GIT_WORK_TREE` and `GIT_COMMON_DIR` for its git calls and also asks for a `.git` in the root. The same command now fails with "the ceiling of route is 1, above the 0 of main".
2. **Low, tests.** A comment in `tools/checks/test/blocks-first.test.ts` claimed the case "no longer staying", but no such case was there. The behaviour was right and is now proven. Added:
   - a `stays` line of main that becomes a `track` line is refused, and a line that changes its track passes;
   - a root inside a repository is not compared with that repository's main, also with `GIT_DIR` set (covers 1);
   - a file on main without a "ceiling" gives "not compared with main".

`autobuild/steps/tblk1.sh` and the frozen contract files are unchanged.

## Tried, and right as built

- Raising the number unnoticed: a renamed line, a line moved between kinds, one kind lowered and another raised are refused. A line with both `track` and `stays`, two lines with one name, and a ceiling that is not the number of lines are refused by the rules of TBLK1S01.
- Broken JSON on main: said as "not compared with main", passes. It cannot get there unseen, because the check fails on the change that breaks the file.
- No `origin/main`, and a shallow clone without a common commit: pass and say so.
- Main moved on: passes with the warning and both figures; after merging main the same file is refused. The `ci.yml` jobs that run `pnpm check` check out the whole history.
- `--count --blocks`: the page figures of the general blocks agree with a count of my own over `templates/crm/objects/pages.json` (28 pages).
- `coord.mjs`: only `view`, `progress` and `progressText` changed, with one helper beside them; no import of this repository.

## Left as it is

- When a type of `standard.ts` cannot be matched, `--count --blocks` prints that sentence twice on stderr. The figures are not affected.
- `isRepositoryRoot` of `tools/checks/frozen.mjs` has the same `GIT_DIR` weakness for its own check. That file is not of this step.

## Commands

- `bash autobuild/steps/tblk1.sh verify TBLK1S02`: "VERIFY-END exit 0 in 6636 s", on the built commit 69c8eba36e. That run does not hold the two files changed here. For them, afterwards:
- `pnpm test tools/checks/test/blocks-first.test.ts tools/autobuild/coord.test.ts`: 2 files, 101 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm check:selftest`: "selftest ok: 262 fixtures of 46 checks", 26 s.
- `node tools/checks/blocks-first.mjs --count --blocks`: "Hand-coded screens: 89 to convert, 20 stay", under 1 s.
- `node autobuild/coord.mjs progress`: exit 0; no line with the figure yet, because main does not have the file.
- `bash autobuild/steps/tblk1.sh verified TBLK1S02`: exit 0.
