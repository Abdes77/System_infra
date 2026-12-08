# TCIS02 · The documents say when GitHub runs, and the decision is recorded

## Outcome

Every document that describes the built system says the same as the workflow after TCIS01:
GitHub starts the workflow `ci` on pull requests and on pushes to `main` only (QCI.3). You
change three documents and nothing else. Three edits, each given here word for word; wrap the
lines as the file around them does (about 100 characters).

The planner searched the repository on 8 December 2026. Outside history, the build's own
folder and the two code places TCIS01 corrected, no document says "on every push":
`docs/ARCHITECTURE.md` does not say when the workflow starts at all, `docs/RUNBOOK.md` and
`docs/HOWTO.md` do not mention it, and `docs/HUMAN_TODO.md` says "on each push". So:

**1. `docs/ARCHITECTURE.md`, section 16**, the paragraph that starts "The browser suite runs in
the Chromium" (near line 936). Its second sentence ends
"`pnpm test:e2e`; no secret, no retry, one run per branch at a time)."

- Replace the words `one run per branch at a time` by
  ``one run per pull request, and one on `main`, at a time`` (the group of the `concurrency`
  block is the ref; a pull request has a ref of its own, and runs on `main` are not cancelled).
- Directly after that sentence add: The workflow starts on pull requests and on pushes to
  `main` only: a push to any other branch starts nothing, so a track sees GitHub's result on
  its pull request. Check `ci-workflow` refuses a `push` trigger that is not limited to `main`
  alone (`docs/DECISIONS.md`, "Final build, track TCI").

Change nothing else in the file.

**2. `docs/HUMAN_TODO.md`, item 10.1** (section "## 10. CI workflow"). Replace the sentence
"It runs `pnpm verify` on each push and pull request." by: It runs `pnpm verify` and the
browser suite on pull requests and on pushes to `main`; a push to any other branch starts
nothing. Keep the three-space indentation of the item. Change nothing else in the file.

**3. `docs/DECISIONS.md`, at the very end.** Add the heading `## Final build, track TCI` (after
one empty line; if TCIS01 already created it, use it) and under it this one line:

- TCIS01: GitHub starts the workflow `ci` on pull requests (into any branch) and on pushes to
  `main` only; a push to a track's branch starts nothing, and check `ci-workflow` refuses a
  `push` trigger that is not limited to `main` alone. Reason: from 7 December 2026 to the
  early hours of 8 December 2026, 255 workflow runs were made on this private repository (each
  gate of each track pushes, and each push ran `verify` and `e2e`), and GitHub then stopped
  starting jobs ("recent account payments have failed or your spending limit needs to be
  increased"). A track already proves each step on its own machine, and its pull request
  proves the whole.

Write it as one line in the file (the lines of this file are not wrapped), starting with
`- TCIS01: `. Earlier lines of the file are never changed.

None of your three texts may contain the words "every push": the acceptance search of TCIS03
looks for them in `docs/`.

**Not yours, and why.** The spec also names the Environment section of `autobuild/RULES.md`
and the generated files `.claude/agents/autobuild-builder.md` and
`.claude/agents/autobuild-reviewer.md`. A track may not edit them: `autobuild/CHAIN.md`
("Folders": the build tooling is the same on every branch, a track does not edit it), rule 11
of the build rules, and the gate, which puts those three files back and fails the attempt.
Leave them exactly as they are; the track session hands them to the chain session
(`autobuild/PLAN_REVIEW.md`, "Deviations"). `docs/design/**` and `docs/plan/decisions/**` are
history and keep their words.

## Read

- `autobuild/SPEC.md`, "Why" and QCI.3; `autobuild/PLAN_REVIEW.md`, "Deviations"
- `.github/workflows/ci.yml`, lines 1 to 10 and the `concurrency` block of job `e2e` (what you
  describe)
- `docs/ARCHITECTURE.md`, lines 930 to 950 (the paragraph named above)
- `docs/HUMAN_TODO.md`, section "## 10. CI workflow" (near line 347)
- `docs/DECISIONS.md`, the last 25 lines (the shape of a track's section and of a line)

## Owns

- `docs/ARCHITECTURE.md` (edit 1), `docs/HUMAN_TODO.md` (edit 2), `docs/DECISIONS.md` (edit 3)

## Do not change

- `docs/RUNBOOK.md`, `docs/HOWTO.md`: they hold no sentence about when GitHub runs.
  `docs/BUILD_REPORT.md`: TCIS03 writes the track's section.
- `.github/workflows/ci.yml`, `tools/checks/ci-workflow.mjs`,
  `tools/checks/fixtures/ci-workflow/**`, `tools/checks/test/ci-workflow/**`: the work of
  TCIS01. If a text cannot be made true without changing one, say so under "Deviations".
- `autobuild/RULES.md`, `autobuild/CHAIN.md`, `autobuild/specs/**`, `autobuild/archive/**`,
  `.claude/**`, `docs/design/**`, `docs/plan/**`, `CLAUDE.md`, `docs/README.md`,
  `docs/REQUIREMENTS.md`.
- No code, test, check or fixture anywhere. The gate puts the protected paths back and fails
  the attempt.

## Interfaces

- Consumes: the trigger section of `.github/workflows/ci.yml` and the rule of check
  `ci-workflow` as TCIS01 built them.
- Provides: the heading `## Final build, track TCI` at the end of `docs/DECISIONS.md` (TCIS03
  may add lines under it) and the sentence of edit 1, which the gate looks for.

## Done when

This step changes documents only, so the gate runs `pnpm check` for it, not `pnpm verify`.

- `pnpm check` exits 0 (its checks `runbook`, `claude-md` and `findings --report` read documents)
- `git grep -n -I -i --untracked -e "every push" -e "each push and pull request" -- docs CLAUDE.md ':!docs/design' ':!docs/plan/decisions'`
  finds nothing
- ``tr '\n' ' ' < docs/ARCHITECTURE.md | tr -s ' ' | grep -cF 'starts on pull requests and on pushes to `main` only'``
  prints 1; the same search for ``one run per pull request, and one on `main`, at a time`` and
  for ``limited to `main` alone`` prints 1 each; `grep -c "one run per branch at a time"
  docs/ARCHITECTURE.md` prints 0
- ``tr '\n' ' ' < docs/HUMAN_TODO.md | tr -s ' ' | grep -cF 'on pull requests and on pushes to `main`'``
  prints 1
- `grep "^## " docs/DECISIONS.md | tail -n 1` prints `## Final build, track TCI`, and
  `grep -c "^- TCIS01: GitHub starts the workflow .*255 workflow runs" docs/DECISIONS.md`
  prints 1
- `git status --short` lists only the three documents (and your report)

## Out of scope

- Any other wording in the three documents, however dated it looks.
- The build report, checklist item 10.3 and the acceptance run (TCIS03).
- `autobuild/RULES.md`, the generated agent files and `autobuild/CHAIN.md` (the chain session).
