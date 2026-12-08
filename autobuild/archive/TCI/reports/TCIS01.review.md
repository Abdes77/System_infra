# Review of TCIS01

## Problems found

1. **A second top-level `on` key went unread (minor).** The check read only the first top-level
   `on:` line. A workflow with the accepted section followed by a second `on: push` (or a quoted
   `"on":` block) passed the check; a YAML reader that keeps the last key (PyYAML, which the gate
   uses) would see the unfiltered `push` trigger. GitHub itself rejects duplicate keys, so this
   could not bring the cost back on GitHub, but the brief says "a shape the check cannot read as
   the accepted one is an error".
   Changed: `tools/checks/ci-workflow.mjs` now adds the error
   `${found}: the workflow has more than one top-level "on" key` when the header has more than one
   top-level `on`/`'on'`/`"on"` key. Two test rows in
   `tools/checks/test/ci-workflow/ci-workflow.test.ts` prove it (inline and quoted second key);
   before the fix both shapes printed `ci-workflow ok`.

No other problems found.

## What I checked

- The old check (`git show 403ec55…:tools/checks/ci-workflow.mjs` written to
  `tools/checks/zz-old.mjs`, then deleted) passes all three new fixtures: exit 0 each,
  `ci-workflow ok`. The new check fails each with exactly one error line holding its `expect.txt`.
- Parser check (PyYAML): the workflow keys are `name`, `True`, `jobs`; `on` is
  `{'push': {'branches': ['main']}, 'pull_request': None}`; parsed `jobs` equal the base commit's
  for the workflow, the twelve earlier fixtures (each with the new trigger) and the three new
  fixtures. No earlier `expect.txt` changed. Each new fixture differs from the workflow by exactly
  the one line in the brief's table.
- Workflow diff: only the trigger section and the two comment lines changed, worded as the brief
  says. Both `git grep` commands of "Done when" find nothing.
- Check logic for E1/E2/E3 against the brief, plus probes: 4-space trigger indent, reordered
  triggers, `workflow_dispatch` (accepted); `push: # x`, inline values, `branches: [main] # c`,
  `on: push`, `on: [push, pull_request]` (refused). `has no push trigger` and
  `has no pull_request trigger` are unchanged. The E2 message adds ` (only "branches: [main]")`
  after the required text; the report records that as a deviation and it is harmless.
- Tests: every row of the brief's table is there, uses temporary roots removed in `afterEach`,
  reads the workflow at run time and asserts exit codes and messages. Nothing is mocked.
- `pnpm test tools/checks/test/ci-workflow`: 29 passed. `pnpm check:selftest`: `selftest ok: 108
  fixtures of 23 checks`. `pnpm verify`: `verify: ok`, exit 0 (the two biome `useOptionalChain`
  hints it prints are in lines that were already there before this step).
- `git status --short`: only `tools/checks/ci-workflow.mjs`, the test file and
  `autobuild/state.json` (the orchestrator's file). No frozen contract file
  (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step.
