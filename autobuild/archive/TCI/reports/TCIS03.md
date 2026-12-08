STATUS: DONE

# TCIS03: acceptance of track TCI, and the documents

`pg_ctlcluster 16 main start` was run first.

## Done when

- `pnpm verify` exits 0: run twice (before and after the document edits), the second one with
  `(pnpm verify > .tmp/tci-verify.log 2>&1; echo "exit=$?" >> .tmp/tci-verify.log)`; the log ends
  with `verify: ok` / `exit=0`.
- Browser suite: `(pnpm test:e2e > .tmp/tci-e2e.log 2>&1; echo "exit=$?" >> .tmp/tci-e2e.log)`.
  The log ends with `96 passed (9.7m)` / `exit=0`. `grep -niE "failed|flaky|skipped|did not run"`
  matches only test names and a stripe-mock event name (`invoice.payment_failed`, "a failed
  payment ..."), no failed, flaky, skipped or not-run count. The count 96 is in the build report.
- `node tools/checks/frozen.mjs --reviewed` -> `frozen ok: 52 frozen files match the manifest and
  are reviewed`, exit 0. `node tools/checks/e2e-gate.mjs --reviewed` -> `e2e-gate ok: 0 recorded
  exceptions are reviewed`, exit 0. `node tools/checks/ci-workflow.mjs` -> `ci-workflow ok:
  .github/workflows/ci.yml runs job verify and job e2e`, exit 0. `ls .github/workflows` -> `ci.yml`.
  `ls docs/ci/ci.yml` -> `No such file or directory`.
- The "Out of scope" `git grep ... "every push"` command prints nothing (exit 1).
- `python3 -c "import yaml;print(yaml.safe_load(open('.github/workflows/ci.yml'))[True])"` ->
  `{'push': {'branches': ['main']}, 'pull_request': None}`.
- `docs/BUILD_REPORT.md` ends with `## Final build, track TCI` (step table with `TCIS03`, command
  table, the measure line naming `push-no-branch-filter`, `push-all-branches`,
  `pull-request-branch-filter`, a `Not verified` paragraph, and the "Left to the chain session"
  paragraph naming `.claude/agents/autobuild-builder.md`). `node tools/checks/report.mjs --extras`
  -> `report: ok`.
- `docs/HUMAN_TODO.md` section 10: new item `10.3 (from TCIS03)` with "spending limit" and its
  Confirm line; item 10.2 now says "Watch the first run that migrates the hosted database."
  ("has never run on a hosted runner" is gone).
- `git status --short` -> `M autobuild/state.json` (the orchestrator's), `M docs/BUILD_REPORT.md`,
  `M docs/HUMAN_TODO.md`, plus this report.

## Reading of TCIS02's texts

`git show 474e48c` compared with `.github/workflows/ci.yml` and `tools/checks/ci-workflow.mjs`:
the ARCHITECTURE sentences (trigger, "one run per pull request, and one on `main`, at a time",
which matches the `e2e-${{ github.ref }}` concurrency group), the DECISIONS line and HUMAN_TODO
10.1 are true; nothing corrected. `grep -n -i "push\|workflow\|github" docs/RUNBOOK.md
docs/HOWTO.md` finds two HOWTO lines (114: reviewed checks on pull requests into `main`; 151:
job `e2e` browser choice); both still true, so neither file changed. `.github/workflows/ci.yml`
needed no repair.

## For the chain session

- `autobuild/RULES.md` (Environment section, "GitHub runs the workflow on ...") and the two files
  generated from it, `.claude/agents/autobuild-builder.md` and
  `.claude/agents/autobuild-reviewer.md` (`node autobuild/ab.mjs agents`), still give the old
  trigger; a track may not edit build tooling.
- `tools/checks/ci-workflow.mjs` reads `docs/ci/ci.yml` before `.github/workflows/ci.yml`
  (`candidates`), so a file put there would be checked in place of the real workflow; none exists
  today.
- Nothing broken outside the track was found.

Deviations: none.

Skipped: the checks `verify` and `e2e` of the track's pull request on GitHub (GitHub starts no
job until the billing is settled); `docs/HUMAN_TODO.md` item 10.3.
