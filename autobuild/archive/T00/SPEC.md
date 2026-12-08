# Spec of track T00 (part 0): the checks every later part depends on

Part 0 of `docs/plan/BUILD_ORDER.md` ("Put the plan in order"), without its document work: the
plan documents are being corrected by the owner's other session and by the chain session, and
this run does not touch them.

## Where the run starts

The MVP is built and merged (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`). The audit of
7 December 2026 (`autobuild/audit/health-run.md`, `autobuild/audit/code-facts-and-contracts.md`)
measured it again: `pnpm verify` passes (3,888 tests, 21 checks, about 200 to 230 s); K1 0 leaks
in 343 cases; K2 737 of 737; `pnpm test:e2e` 89 pass and 4 fail; `pnpm test:a11y` 6 pass and 4
fail; K3 about 570 to 600 ms against a 300 ms target.

This run adds no product feature. It closes the gaps in the checks, so that every later run can
trust a green result. The finished MVP run is archived in `autobuild/archive/mvp/`.

## Requirements

- **Q0.1 Frozen contracts are guarded by `pnpm verify`.** The frozen files are every file under
  `packages/*/test/contract/` and every `docs/contracts/*.md`. A committed manifest lists each
  frozen file with a hash of its content. A check that `pnpm check` runs fails when a frozen
  file differs from the manifest, when a listed file is gone, and when a file exists in those
  folders that the manifest does not list. The owner gave standing consent for changes
  (`docs/DECISIONS.md`, `OWNER:` line D11): a frozen file may change when the work needs it, if
  the change is recorded and independently reviewed (`CLAUDE.md`: "record the clause and the
  reason in docs/DECISIONS.md, and have it independently reviewed"). So the manifest may change
  only together with a record line in `docs/DECISIONS.md`, in one fixed form the check can
  read: the date, the file with its new hash, the clause, the reason, and the path of the
  independent review report. The check fails for a manifest entry that differs from the
  baseline of this run and has no matching record line. One command (`pnpm contract:record`)
  rebuilds the manifest from the files on disk, whatever state the manifest is in (missing,
  conflict markers, not JSON), and prints the skeleton of a record line only for a path whose
  last record line does not already carry the new hash. Two tracks will change different
  clauses of one contract document: after `main` is merged the file has a third hash, and it
  gets a **merge line** (`… | sha256: <merged> | merge of: <hash A>, <hash B>`), valid without
  clause or review only when the two hashes differ, each has a complete record line, neither
  is already a parent of another merge line, and git holds a merge commit whose two parents
  have the file at exactly these hashes; `pnpm contract:record` prints the merge form only in
  such a merge. The review report is checked by `node tools/checks/frozen.mjs --reviewed`: it
  is named `<step id>.review.md`, names the changed file by its full path, and is found at
  `autobuild/reports/` or, after the track closed, at `autobuild/archive/<track id>/reports/`;
  the same command looks every merge line up in git. It runs at every track's acceptance and,
  in the GitHub workflow, on every pull request into `main` (the checkout takes the whole
  history, `fetch-depth: 0`). The check's failure messages name
  the HOWTO section, because `CLAUDE.md` only says "record the clause and the reason". The
  tests and fixtures of the check are written first, by a step of their own, and include: the
  manifest's paths equal the frozen files git knows or sees on disk (`git ls-files --cached
  --others --exclude-standard`, reduced to files that exist); a file added in a sub-folder
  and in a new package; a missing, unreadable or wrongly shaped manifest or baseline. The
  check has selftest fixtures like the other checks (`tools/checks/selftest.mjs`).
  `docs/HOWTO.md` gains "How to change a frozen contract", with what to do after merging
  `main` and for a track that was cut before the guard reached `main`. No file is added under
  `docs/contracts/`: that folder is frozen.
- **Q0.2 The accessibility scans pass, and they scan every screen.** The four failing scans
  have one cause: the search box of the top bar (`apps/client/src/views/search.tsx`) carries an
  attribute its role does not allow. After the fix a screen-reader user still learns that
  typing opens a list of results and whether it is open. Today each scan stops at its first
  failing screen, so 8 of 12 screens were never scanned: each scan visits every one of its
  screens and reports the findings of all of them. Serious and critical findings fail the
  scan; none is silenced by an exclusion. `pnpm test:a11y` exits 0.
- **Q0.3 The whole browser suite passes.** `pnpm test:e2e` exits 0 with no test skipped that
  ran before. The number of tests is recorded (`minPassed` in `tools/accept/suites.json`), and
  the acceptance run fails below it or with any failed, skipped, flaky or not-run test, so a
  failing test cannot be deleted into a pass. A later track that adds browser tests raises
  the number with `node tools/accept/run.mjs --floor --raise`, which never lowers it. A check
  in `pnpm verify` (`e2e-gate`) refuses a skipped, narrowed or retried test and an exclusion
  from a scan, unless the exception is recorded in an allow-list that starts empty, with a
  reason and an independent review; `node tools/checks/e2e-gate.mjs --reviewed` requires the
  review report, at every track's acceptance and on every pull request into `main`.
- **Q0.4 GitHub runs the browser suite.** `.github/workflows/ci.yml` gains a job that runs
  `pnpm test:e2e` on every push and pull request, with PostgreSQL 16 and Chromium, needing no
  secret. On the build machine the browser stays the pre-installed one
  (`/opt/pw-browsers/chromium`; never `playwright install` there); GitHub's machine may install
  its own. `tools/checks/ci-workflow.mjs` requires the new job. A test that fails now and then
  is repaired, not retried into a pass. Every gate of every track pushes, so the job allows
  one run per branch at a time (a newer push cancels the older run, except on `main`). The
  workflow runs on every push of the track's branch: the job is read through `gh api` after
  its first run and again at acceptance, and the id of a green run is recorded. If writing under `.github/workflows/` is refused, the
  workflow goes to `docs/ci/` and the move is added to `docs/HUMAN_TODO.md`.
- **Q0.5 A missed KPI is never recorded as a pass.** Today `pnpm kpi:k3` exits 0 on a miss and
  `tools/accept/run.mjs` records exit 0 as `pass`. The acceptance run records a KPI suite as
  `pass` only when the KPI's verdict in `autobuild/kpi.json` is a pass; a measured miss is
  recorded with a result of its own, distinct from a failed command and from "not built".
  `tools/checks/report.mjs` and `docs/BUILD_REPORT.md` follow (K3 shows as missed). Each
  `pnpm kpi:k<n>` keeps exiting 0 when it measured, and takes a flag that makes a miss exit 1,
  for the gates of later runs. The rule is one function in `tools/kpi/lib.mjs`, with unit
  tests; the seven commands only call it.
- **Q0.6 No example among the real online steps.** `packages/db/online/0001_example.ts` runs on
  every database `pnpm db:online` reaches. It leaves the folder of real steps and lives on as
  a test fixture. A database on which it already ran keeps working: `pnpm db:online` accepts a
  recorded step whose file is gone from the real steps, and a test proves it. Nothing is
  dropped or renamed. A step number is never used twice; each part uses its own block
  `<NN>00` to `<NN>99` (`autobuild/CHAIN.md`, rule 1); `0001` was the example.
- **Q0.7 The build report tells the truth on security.** `docs/BUILD_REPORT.md` says in its
  summary that no finding is open, lists F-01 and F-02 as open in its table, and
  `docs/security/findings.json` has both as accepted. The owner decided that both are fixed
  before launch (`docs/DECISIONS.md`, `OWNER:` lines; `docs/HUMAN_TODO.md` items 1.1 and 1.2).
  The three places say the same: open until those items are built. A check fails when the
  summary and the table disagree, or when the checklist item an open finding cites does not
  exist. A later track must be able to close a finding without rewriting the check: `step`
  accepts the chain's step ids (`P00S01`, `TS9S03`, `TF14S01`, `T01AS05a`, `T12BS07`; the
  pattern is `/^(P\d{2}|T[A-Z]?\d{1,2}[A-Z]?)S\d{2,3}[a-z]*$/`) beside the MVP's,
  `--closed <step>` takes any of them, and the edit that closes an open finding is defined and tested.
  `node tools/checks/findings.mjs --report --write` regenerates the summary line and the
  state cells from the findings file, so tracks do not conflict on a hand-edited line.
- **Q0.8 The gate stays fast.** `pnpm verify` finishes within 900 s on the build machine and
  does not start a browser. The browser suite is a gate of its own: the GitHub job of Q0.4 and
  the acceptance step of each run.

## KPIs of this run

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0, every tenant table and procedure covered | `pnpm kpi:k1` |
| K2 permission matrix | 100 % | `pnpm kpi:k2` |
| KA browser suite | 100 % of tests pass, none skipped, flaky or missing; at least the recorded count | `pnpm test:e2e`, then `node tools/accept/run.mjs --floor` |
| KB accessibility | 0 serious or critical findings on every scanned screen, every screen scanned | `pnpm test:a11y` |
| KC the guard catches a silent change | the check fails on each fixture of a changed, removed, added, unrecorded and wrongly recorded frozen file and of an unreadable manifest | the check's selftest |
| K3 speed at volume | reported, not judged in this run: the suite entry reads `missed`, or `fail` when the run ended without a reading, and never `pass` unless the reading itself passes (the 300 ms target is checklist item 1.3, in part 1) | `pnpm accept:run --only kpi:k3`: the runner of the online steps, which K3 calls, changes (about 2 to 4 minutes); the build report says whether a reading was recorded and compares it with 700 ms (the audit measured 570 to 627 ms with unchanged code) |
| K6 feel | navigation p95 at most 150 ms, shell at most 350 kB gzip | `pnpm accept:run --only kpi:k6`: the search box is part of the shell |
| K4, K5, K7 | not worse than the readings in `autobuild/kpi.json` at the start | K4 and K5 are not measured again (no migration and no online step is added; signup is untouched); K7 is measured by a step's check (`pnpm kpi:k7 --gate`) |
| GitHub job `e2e` | a run on the track's branch is green | read through `gh api` at acceptance; the run id goes into the build report, or the open check into `docs/HUMAN_TODO.md` |

## What changes for people using the app

Nothing visible, except that the search box is announced correctly by screen readers.

## Frozen clauses changed

None. This run changes no file under `packages/*/test/contract/` or `docs/contracts/`.

## Out of scope

- Any product feature, and every item of `docs/HUMAN_TODO.md` section 1 (they are part 1).
- These files are being rewritten elsewhere and are not edited by this run: `CLAUDE.md`,
  `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/README.md`, everything under
  `docs/plan/`, and `docs/HUMAN_TODO.md` except for adding a line a step needs.
  `docs/DECISIONS.md` only gets new lines at its end. (`main`, with the corrected plan documents,
  was merged into the build branch on 7 December 2026, after this spec was first written.)
- Making the deployment wait for the migration (part 1).
- Deploys, hosted databases, accounts: none exists and none is created.

## Decisions taken by default

- The manifest and the record lines in `docs/DECISIONS.md` are the mechanism of the guard; the old
  `tools/contract-pending.json` (tests still pending) keeps its meaning.
- The browser suite is not added to `pnpm verify`, to keep the per-step gate fast.
- Step ids of this track are `P00S01` to `P00S13`, without letter suffixes. Its branch is
  `claude/final-build-t00` and its archive `autobuild/archive/T00/`.
- Where tests can pin the behaviour (the guard, the accessibility of the search box), a
  stronger model writes them in a step of their own; the implementing step depends on that
  step and may not change them. Steps are ordered by what they depend on.
- The check of the findings report gains one changed test: `--closed` no longer takes only
  S089 and S090.
