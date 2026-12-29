STATUS: DONE

# TLFCmerge: `finder-catalogue.yml` on the list of check `ci-workflow`

## What changed

- `.github/workflows/finder-catalogue.yml`: the plain form the copies are read in. The cron value has no quotes, the empty default is `''` (with a `biome-ignore`, as the hourly workflow has), and the version of each pinned action stands in the line above it. Read with the installed `yaml` 2.9.1 before and after: the same content, in the same order.
- `tools/checks/ci-workflow/finder-catalogue.yml`: its reviewed copy. `tools/checks/ci-workflow.mjs`: the name on the list, the head comment and the closing line.
- `tools/checks/test/ci-workflow/ci-workflow.test.ts`:
  - the literal of every key;
  - the two shared rules (no job keyed or named `verify` or `e2e`; every action pinned) over all three files;
  - seven rules of the import: its triggers; `main` only and in `finder-import`; read only; its own secrets, only in the env of the two steps that need them; no expression in a script and an input only in a step's env; the check of the secrets first, with every later step waiting for it; one run at a time, in a group of its own;
  - 39 cases that break a rule, 11 that differ from what was reviewed, 2 of the check itself (changed, missing).
- The parser is not widened. No rule, case or fixture that was there is weakened; a workflow that is not on the list is still refused (test and fixture `other-workflow`).
- `tools/finder/test/workflow.test.ts`: each `uses:` with the line above it must be a pair `ci.yml` has: 40 hex digits, the version named, no `@v` anywhere, comments included. This is stricter than before, when the tag alone was compared. Two literals follow the new quotes.
- `docs/HOWTO.md` (what a new workflow needs) and `docs/ARCHITECTURE.md` name the three files.

## Red first

- The check of `main`: `finder-catalogue.yml is not on the list`; now `ci-workflow ok`.
- The workflow in its old form as the copy: 101 of 174 tests red (the parser refuses it).
- The rules given the reviewed literal instead of the changed file: exactly the 39 rule cases red, so each depends on its rule.

## Run

- `node tools/checks/ci-workflow.mjs`: ok.
- `pnpm test` of the two named files, `tools/test/e2e-shards.test.ts` and `tools/test/shards.test.ts` (they read `ci.yml`): green, 174 tests in `ci-workflow.test.ts`.
- `node tools/verify.mjs --only lint`, `--only check`, `--only typecheck`: exit 0 each. biome: no error.

Deviations: none.

Not verified: the workflow was not run on GitHub, and nothing here can see whether the environment `finder-import` exists and is limited to `main` (`docs/HUMAN_TODO.md`, 39.TLFC-1). The whole test phase was not run.

Skipped: none.
