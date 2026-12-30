# Review: one full verify for a group of steps

Seven cases got past the change as it was built. All are repaired in `autobuild/steps/t18l-checks.mjs` and tested again. `autobuild/ab.mjs` is unchanged.

## Findings, all repaired

1. **High: hidden edits passed `verified`** (older than this change, single form too). `codeTree` copies git's index with its marks. A file marked `assume-unchanged` or `skip-worktree` could be edited and the answer stayed "exited 0"; a group also started on such a tree. Now it stops and names the files. Neither this worktree nor the main tree has such a file today.
2. **High: an edit of the same size in the second in which the index was written passed `verified`** (older too). The copied index got a new time, so git no longer read the file again, although `git diff` in the same tree showed the edit. The copy now keeps the time of the index, in whole seconds.
3. **Medium: a review could go on after the run had started.** The report was read in the commit, but the report at the gate could say anything except `STATUS: BLOCKED`. Now it must say what the commit says; only lines that begin with `Verify:` may be added (empty lines do not count).
4. **Medium: a later commit of the group could set an earlier step's review to `STATUS: BLOCKED`** and the run started. Now each report must be the same in the last commit as in its own step's commit.
5. **Low: two steps could change the same submodule** when `.gitmodules` says `ignore = all`. The overlap check and the clean check now count submodules always. The repository has none today.
6. **Low: a message was not true.** "No file twice" was also printed when a file under `docs/` was in two steps. It now says "No file outside autobuild/ and docs/ twice".

## What this changes in use

At the gate of a step in a group, copy its report from its commit unchanged and add only the `Verify:` line. Any other new sentence makes `verified` say no; the report must then be put back.

## What ran

Throwaway repositories with a second worktree, in a mount and process namespace with its own `/tmp`, and a stand-in `pnpm` found through `PATH`. The real lock was not touched.

- The attacks above: before the repair 4 of 11 checks held (the 7 failures are findings 1 to 5; finding 1 failed in three ways), after it 11 of 11.
- 83 further checks after the repair, 0 failed:
  - refusals: one step, same step or commit twice, wrong order, unknown step, an option as commit, extra word, untracked file, mode change on disk, HEAD further on, commit between, merge, no review, blocked review. None of them called `pnpm`, wrote a record or kept the lock;
  - overlap: content, mode only, rename in both orders, delete and restore, symbolic link, change of file type, names with a space, a quote and a line break;
  - runs: still going, red, killed, code changed meanwhile, second start, single start during a group;
  - records and logs: 12 single edits, a record of another step, a renamed log;
  - code at the gate: execute bit, line ends, untracked file, deletion, link target, contract document, code of another step; a step without a review.
- The single form, script of HEAD against the repaired one: the same 22 commands gave the same exit codes and the same text, except the longer usage line of `verify`. Findings 1 and 2 change it on purpose, only in those two cases.
- `node --check` passes. In this worktree `verified T18LS01` still ends with an ordinary answer. GitHub's proof was read, not run: its code is not in the diff, though it uses `codeTree`, so findings 1 and 2 apply to it too.
- Not run, as ordered: real `pnpm verify`, typecheck, lint, `pnpm check`. There is no permanent test: the checks above lived in a scratch folder.

No new environment variable or argument changes the command or skips a check.

## Open

- **Shared documents are not always harmless.** Tests read some of them (`docs/contracts`, `HOWTO.md`). If an earlier step breaks one and a later step repairs it, the run is green and `verified` accepts the earlier step, whose own code would be red. The same holds for code: a later step can hide the fault of an earlier one in another file. The rule accepts this; only a run per step would exclude it.
- Files that git ignores (`.env`, `dist`, names in `.git/info/exclude`) can influence a run and are not in the code tree, as before.
- Someone who rewrites record, log and report together, or uses `git replace`, can still forge a proof, as with a single run.
