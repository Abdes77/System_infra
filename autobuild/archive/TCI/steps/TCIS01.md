# TCIS01 · The workflow starts on pull requests and on pushes to `main` only, and the check holds it there

## Outcome

GitHub starts the workflow `ci` on a pull request (into any branch) and on a push to `main`
only: a push to a track's branch starts no run (QCI.1). The check `ci-workflow` requires this
trigger and refuses any `push` trigger that could run on another branch, so the cost cannot
come back unnoticed (QCI.2). Nothing else in the workflow or in the check changes.

Work test first: write the three fixtures and the test file, run them against the check as it
is (`pnpm check:selftest` prints "the check passed on a violation" for each; test rows fail) and
copy those lines into your report. Then change the check, the workflow and the old fixtures.

**The workflow.** In `.github/workflows/ci.yml` the trigger section becomes exactly

```yaml
on:
  push:
    branches: [main]
  pull_request:
```

and two comments, now untrue, become the two lines below: in line 1 only the words "on every
push and pull request" change; the second replaces the comment above `concurrency:` in job `e2e`.

```text
# CI: runs on pull requests and on pushes to `main`, in three jobs: `verify` (install, create the local
    # A newer push to a pull request replaces the run of an older one; runs on main are not cancelled.
```

No job, step, condition, service or secret changes (the gate holds a hash of the parsed `jobs`).

**The rule in `tools/checks/ci-workflow.mjs`** (still a command, no YAML parser, no exports;
comment lines are already dropped, and empty lines in the trigger section are ignored).
Trigger keys are the lines directly under the top-level line `on:`; the block of a trigger is
every following line indented deeper than the key, up to the next trigger key or the end of
the header. Each error is one line that starts with `${found}: ` and contains the text here:

- E1 `the push trigger has no "branches" filter`: the `push` block has no `branches` key.
- E2 `the push trigger must be limited to main`: the block has a `branches` key, but is not
  exactly the one line `branches: [main]`. Accepted spellings: `main` bare, in single or in
  double quotes, spaces inside the brackets or at the line end. Everything else is refused,
  also a block list and a second line under `push:`.
- E3 `the pull_request trigger must have no branch filter`: the `pull_request` block has a
  `branches` or `branches-ignore` key.
- `has no push trigger` and `has no pull_request trigger` stay word for word; an inline trigger
  section (`on: push`, `on: [push, pull_request]`) is still refused. A shape the check cannot
  read as the accepted one is an error. Every other rule and message stays byte for byte (the
  required jobs stay `verify` and `e2e`). Add one sentence on the triggers to the file's header.

**Fixtures** (`tools/checks/fixtures/ci-workflow/<case>/.github/workflows/ci.yml` plus
`expect.txt`). Three new ones, each the new workflow with one change:

| Case | Change | `expect.txt` |
| --- | --- | --- |
| `push-no-branch-filter` | the line `branches: [main]` removed | `has no "branches" filter` |
| `push-all-branches` | `branches: ['**']` under `push:` | `must be limited to main` |
| `pull-request-branch-filter` | `branches: [main]` added under `pull_request:` | `the pull_request trigger must have no branch filter` |

The twelve earlier fixtures get the new trigger section and the two comment corrections where
they have those comments (`missing-verify` has its own line 1: change only the same words).
Their jobs and `expect.txt` files stay as they are (the gate holds a hash of each).

**The test** `tools/checks/test/ci-workflow/ci-workflow.test.ts` (vitest; style of
`tools/checks/test/e2e-gate/e2e-gate.test.ts`: temporary roots, removed in `afterEach`). It
reads the repository's `.github/workflows/ci.yml` at run time, replaces the trigger section
(from the line `on:` up to the line `jobs:`), writes the result to
`<temporary root>/.github/workflows/ci.yml` and runs `node tools/checks/ci-workflow.mjs <root>`
with `spawnSync`. Do not paste workflow text into the test file: it holds words other checks
look for. Rows (`it.each`):

| Trigger section under test | Expected |
| --- | --- |
| the workflow as it is in the repository | exit 0, `ci-workflow ok` |
| `branches: ['main']`; `branches: ["main"]`; `branches: [ main ]` | exit 0 |
| the accepted section with an empty line after `push:` and one after `branches: [main]` | exit 0 |
| `push:` with nothing under it | exit 1, E1 and not E2 |
| under `push:` only `branches-ignore: [main]`; only `tags: ['v*']`; only the comment line `# branches: [main]` | exit 1, E1 |
| `branches: ['**']`; `['*']`; `[main, 'claude/**']`; `[mainline]`; `[]` | exit 1, E2 and not E1 |
| a block list (`branches:` then `- main`), with and without a second item | exit 1, E2 |
| `branches: [main]` followed by a second line `tags: ['v*']`, or by `branches-ignore: [x]` | exit 1, E2 |
| `on: [push, pull_request]`; `on: push` | exit 1 |
| under `pull_request:` the line `branches: [main]`, or `branches-ignore: [x]` | exit 1, E3 |
| each new fixture folder (run the check on it) | exit 1; exactly one line starts with two spaces, and it contains the text of the folder's `expect.txt` |

**For the reviewer.** The gate proves the fixtures and the workflow with a parser: read the
check, the test file and the workflow diff. Confirm the old check let the fixtures pass: write
`git show <first hash of the diff in your prompt>:tools/checks/ci-workflow.mjs` to
`tools/checks/zz-old.mjs`, run it on the three new fixture folders (exit 0 each), delete it.

## Read

- `autobuild/SPEC.md`, "Why", QCI.1 and QCI.2; `autobuild/PLAN_REVIEW.md`, "Deviations"
- `.github/workflows/ci.yml`, `tools/checks/ci-workflow.mjs`, `tools/checks/selftest.mjs` (whole
  files); `tools/checks/lib.mjs` (`finish`); `tools/checks/fixtures/ci-workflow/e2e-retries/`
- `tools/checks/test/e2e-gate/e2e-gate.test.ts`, lines 1 to 40 (test style only)

## Owns

- `.github/workflows/ci.yml` (the trigger section and the two comment lines only)
- `tools/checks/ci-workflow.mjs`, `tools/checks/fixtures/ci-workflow/**`
- `tools/checks/test/ci-workflow/ci-workflow.test.ts` (new)
- `docs/DECISIONS.md`: only if rule 1 of the build rules makes you record a choice, one line at
  the very end under `## Final build, track TCI` (create the heading when it is not there)

## Do not change

- `tools/checks/index.json`, `selftest.mjs`, `lib.mjs`, every other check and its fixtures;
  `package.json`; every other document (TCIS02, TCIS03). Do not create `docs/ci/ci.yml`.
- `autobuild/RULES.md`, `autobuild/CHAIN.md`, `.claude/**` (build tooling, put back by the
  gate); `apps/**`, `packages/**`, `e2e/**` (no product code in this track).

## Interfaces

- Consumes: `finish` of `tools/checks/lib.mjs`; the fixture contract of `selftest.mjs`.
- Provides: the trigger section and the error texts E1 to E3, which TCIS02 describes.

## Done when

Before the commands: `pg_ctlcluster 16 main start`; without `node_modules`, `pnpm install --frozen-lockfile`.

- `pnpm verify` exits 0 (it runs the check on the workflow, and `pnpm check:selftest`)
- `pnpm test tools/checks/test/ci-workflow` passes with every row of the table
- `node tools/checks/ci-workflow.mjs tools/checks/fixtures/ci-workflow/<case>` exits 1 on each
  new fixture with exactly one error line, which contains the text of its `expect.txt`
- The gate's parser check passes (PyYAML; the key `on` reads as `True`): the workflow has the
  keys `name`, `on`, `jobs` only; `on` equals `{push: {branches: [main]}, pull_request: null}`;
  the parsed `jobs` are those of today in the workflow and the three new fixtures; each of the
  twelve earlier fixtures has the new trigger and its own jobs and `expect.txt` of today. By
  hand: `python3 -c "import yaml;print(yaml.safe_load(open('.github/workflows/ci.yml'))[True])"`
- `git grep -n -I -i --untracked "every push" -- tools .github docs/DECISIONS.md` and
  `git grep -n -I --untracked "Every gate of every track pushes" -- .github tools` find nothing
- `git status --short` lists only paths under "Owns" (and your report)
- Your report quotes the failing selftest and test lines seen before the check was changed

## Out of scope

- Any other trigger, job or rule (`workflow_dispatch`, schedules, the `concurrency` block, the
  `if:` conditions); the documents (TCIS02); the acceptance run and the build report (TCIS03).
