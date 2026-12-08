STATUS: DONE

# TCIS01: the workflow starts on pull requests and on pushes to `main` only

## Before the check was changed (test first)

The three fixtures and the test file were written first and run against the old check.

`pnpm check:selftest`:
```
selftest failed:
  ci-workflow/pull-request-branch-filter: the check passed on a violation
  ci-workflow/push-all-branches: the check passed on a violation
  ci-workflow/push-no-branch-filter: the check passed on a violation
```

`pnpm test tools/checks/test/ci-workflow`, the rows that failed:
```
     × refuses push with nothing under it (E1, not E2)
     × refuses push without a branches filter: only branches-ignore
     × refuses push without a branches filter: only tags
     × refuses push without a branches filter: only a comment line
     × refuses a branches filter that is not main: '**'
     × refuses a branches filter that is not main: '*'
     × refuses a branches filter that is not main: main and claude/**
     × refuses a branches filter that is not main: mainline
     × refuses a branches filter that is not main: empty list
     × refuses a block list under branches: one item
     × refuses a block list under branches: two items
     × refuses a second line under push: tags
     × refuses a second line under push: branches-ignore
     × refuses a branch filter under pull_request: branches
     × refuses a branch filter under pull_request: branches-ignore
     × fails on the fixture push-no-branch-filter with exactly its one expected error
     × fails on the fixture push-all-branches with exactly its one expected error
     × fails on the fixture pull-request-branch-filter with exactly its one expected error
      Tests  18 failed | 9 passed (27)
```

## Done when

- `pnpm verify` exits 0. I ran it after the last edit: `verify: ok`, exit 0. It includes `selftest ok: 108 fixtures of 23 checks` and `ci-workflow ok: .github/workflows/ci.yml runs job verify and job e2e`.
- `pnpm test tools/checks/test/ci-workflow`: `Tests  27 passed (27)`. Every row of the table is there. The accepted spellings also include spaces at the line end.
- The new fixtures, each run with `node tools/checks/ci-workflow.mjs tools/checks/fixtures/ci-workflow/<case>`:
  ```
  push-no-branch-filter:      .github/workflows/ci.yml: the push trigger has no "branches" filter   (exit 1)
  push-all-branches:          .github/workflows/ci.yml: the push trigger must be limited to main (only "branches: [main]")   (exit 1)
  pull-request-branch-filter: .github/workflows/ci.yml: the pull_request trigger must have no branch filter   (exit 1)
  ```
  Each run prints exactly one error line, and that line contains the text of the fixture's `expect.txt`.
- Parser check (PyYAML): the workflow keys are `['name', True, 'jobs']`, and `on` is `{'push': {'branches': ['main']}, 'pull_request': None}`. The parsed `jobs` equal `git show HEAD:.github/workflows/ci.yml` (True). All twelve earlier fixtures have the new trigger, and their jobs equal their HEAD jobs (True each). The jobs of the three new fixtures equal the workflow's jobs. No `expect.txt` of the old fixtures was touched.
- `git grep -n -I -i --untracked "every push" -- tools .github docs/DECISIONS.md` and `git grep -n -I --untracked "Every gate of every track pushes" -- .github tools`: no output.
- `git status --short` lists `.github/workflows/ci.yml`, `tools/checks/ci-workflow.mjs`, `tools/checks/fixtures/ci-workflow/**` and `tools/checks/test/ci-workflow/`. It also lists `autobuild/state.json`, which was already modified when the step started (the orchestrator's file; I did not touch it).
- The failing selftest and test lines from before the change are quoted above.

## How the check reads the section

The trigger section is the lines under the top-level `on:` up to the next top-level line. Empty lines are skipped. Trigger keys are the least-indented lines, and each key's block is the deeper lines that follow it.

- E1: the `push` block has no `branches` key.
- E2: the block is anything other than the single line `branches: [main]`. That line may write main bare or in single or double quotes, with spaces inside the brackets and at the line end.
- E3: the `pull_request` block has a `branches` or `branches-ignore` key.

Other shapes give `${found}: the trigger section has a line the check cannot read: "..."`:
- an inline value on `push:` or `pull_request:`
- a line that is neither a key nor inside a block

A repeated key gives `... names "<key>" twice`. An inline `on: ...` has no keys, so both "has no push trigger" and "has no pull_request trigger" are reported, worded as before.

Deviations: The E2 message adds ` (only "branches: [main]")` after the required text. The brief's wording is kept in full, so the check still finds it. The errors for shapes the check cannot read (described above) are my own wording, because the brief gives no text for them.

Skipped: none.
