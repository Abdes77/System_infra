STATUS: DONE

# One full verify for a group of steps (tool of track T18L)

## What

`node autobuild/steps/t18l-checks.mjs verify <id>=<commit> <id>=<commit> ...` starts one full `pnpm verify` on HEAD for all named steps. Everything is in `autobuild/steps/t18l-checks.mjs`; `autobuild/ab.mjs` is unchanged.

**It refuses before anything starts** when there are fewer than two steps; an id is not in the plan or named twice; a commit does not exist, is a merge or is named twice; the commits are not on one line in the given order; a commit of no named step lies between them; HEAD is not the last one; the tree is not clean (untracked files count); a commit does not itself bring the review report of its step, or the report is empty or says `STATUS: BLOCKED` (the build report when the plan gives the step no review); two steps change the same file outside `autobuild/` and `docs/` (a rename counts with both names, and the files are named).

**It prints** the table for the reports: step, commit, files, and "No file twice".

**It writes** one log, `T18L-group-verify-<run>.log`, and per step the usual record `<id>-review-verify.json` (`<id>-verify.json` without a review). The log begins with the run, the tree of the last commit and each step with its commit and tree; its end line has the known form, with the run id and the tree of the last commit.

**`verified <id>`** keeps every condition of the single form. For a group it also works out the group again from git with the same function as the start (`groupOf`), and asks that the record holds the tree of this step's own commit, that the log begins with exactly this group and that the end line has the tree of the last commit. The tree of a commit comes from the existing `codeTreeOf`, which shares `treeOf` with `codeTree`: one definition. One condition is new for a single record too: it cannot name the log of a group.

## How it is used

1. In the worktree, clean, with the last step's commit as HEAD: the `verify` command above. The script stands in that worktree too, so it must be committed below the first step.
2. `node autobuild/steps/t18l-checks.mjs wait <any id of the group> review for=14400`.
3. Copy the records of all steps and the one log into `.tmp` of the main tree.
4. At the review gate of each step its review report gets the line `Verify: exit 0 in <n> s, run <id>`: the same line for every step of the group.

## How it was tested

A throwaway script (not in the repository: `autobuild/steps` has no place for tests, and a file under `tools/` would count as code) built a small git repository with a second worktree and called the real script as a process. It ran in a mount and process namespace with an empty `/tmp` of its own, so it neither saw nor touched the machine's lock or the full verify that ran beside it. `pnpm` was a shell script found first in `PATH`, inside the namespace only. The checked script got no new seam: no variable or argument changes its command.

Result: 79 checks, 0 failed.

- Every refusal above, and that none of them called `pnpm`, wrote a record or kept the lock.
- Good path: five steps run in the worktree, records and log copied, then `verified` for each step in the main tree on that step's code, before its commit.
- `verified` says no: run still going, exit not 0, killed, code changed during the run, code or a contract document changed since, the code of another step of the group, no line or the line of another run in the report, a review blocked since, a step outside the group (also with a copied record), and each field of the record and each line of the log changed one at a time.
- A second start and a single start during the run are refused.
- A group with a step without a review.
- The single form: the script before and after this change gave the same 14 answers to the same sequence of `verify`, `wait` and `verified`.

`node --check` passes. `biome check` ignores this folder by its configuration, so it says nothing about the file. Not run: a real `pnpm verify`, typecheck, lint, `pnpm check`; GitHub's proof was not tried again, its code is unchanged.

## Limits

- The run proves the code of the last commit. The code of an earlier step alone, without the later ones, was not run: the rule of order 159 accepts that.
- Files under `docs/` and `autobuild/` may be in two steps, as the rule says, although tests read some of them (`docs/contracts`, `HOWTO.md`). They still count in the code tree of each step.
- "The review was finished before the run" is proved by the report in the commit, not by who wrote it: git cannot show that.
- The records are written at the start, as for a single run, because `wait` needs them; without the end line of the log they prove nothing.
- Whoever rewrites record, log and report together can forge a proof, as with a single run.
- `verified` needs the commits of the group in the repository of the main tree. Worktrees share them; keep the worktree until the last step is closed, or git may clear them away.
- A commit changed after the run (amend, rebase) has another id. The old commits still prove the step as long as the code is the same to the byte.

Deviations: none beyond the records being written at the start. Skipped: none.
