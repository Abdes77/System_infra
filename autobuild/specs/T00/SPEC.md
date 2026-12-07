# Spec of run `part-00`: the checks every later part depends on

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
  updates the manifest and prints the skeleton of the record line. The check has selftest
  fixtures like the other checks (`tools/checks/selftest.mjs`). `docs/HOWTO.md` gains "How to
  change a frozen contract". No file is added under `docs/contracts/`: that folder is frozen.
- **Q0.2 The accessibility scans pass, and they scan every screen.** The four failing scans
  have one cause: the search box of the top bar (`apps/client/src/views/search.tsx`) carries an
  attribute its role does not allow. After the fix a screen-reader user still learns that
  typing opens a list of results and whether it is open. Today each scan stops at its first
  failing screen, so 8 of 12 screens were never scanned: each scan visits every one of its
  screens and reports the findings of all of them. Serious and critical findings fail the
  scan; none is silenced by an exclusion. `pnpm test:a11y` exits 0.
- **Q0.3 The whole browser suite passes.** `pnpm test:e2e` exits 0 with no test skipped that
  ran before.
- **Q0.4 GitHub runs the browser suite.** `.github/workflows/ci.yml` gains a job that runs
  `pnpm test:e2e` on every push and pull request, with PostgreSQL 16 and Chromium, needing no
  secret. On the build machine the browser stays the pre-installed one
  (`/opt/pw-browsers/chromium`; never `playwright install` there); GitHub's machine may install
  its own. `tools/checks/ci-workflow.mjs` requires the new job. A test that fails now and then
  is repaired, not retried into a pass. If writing under `.github/workflows/` is refused, the
  workflow goes to `docs/ci/` and the move is added to `docs/HUMAN_TODO.md`.
- **Q0.5 A missed KPI is never recorded as a pass.** Today `pnpm kpi:k3` exits 0 on a miss and
  `tools/accept/run.mjs` records exit 0 as `pass`. The acceptance run records a KPI suite as
  `pass` only when the KPI's verdict in `autobuild/kpi.json` is a pass; a measured miss is
  recorded with a result of its own, distinct from a failed command and from "not built".
  `tools/checks/report.mjs` and `docs/BUILD_REPORT.md` follow (K3 shows as missed). Each
  `pnpm kpi:k<n>` keeps exiting 0 when it measured, and takes a flag that makes a miss exit 1,
  for the gates of later runs.
- **Q0.6 No example among the real online steps.** `packages/db/online/0001_example.ts` runs on
  every database `pnpm db:online` reaches. It leaves the folder of real steps and lives on as
  a test fixture. A database on which it already ran keeps working: `pnpm db:online` accepts a
  recorded step whose file is gone from the real steps, and a test proves it. Nothing is
  dropped or renamed.
- **Q0.7 The build report tells the truth on security.** `docs/BUILD_REPORT.md` says in its
  summary that no finding is open, lists F-01 and F-02 as open in its table, and
  `docs/security/findings.json` has both as accepted. The owner decided that both are fixed
  before launch (`docs/DECISIONS.md`, `OWNER:` lines; `docs/HUMAN_TODO.md` items 1.1 and 1.2).
  The three places say the same: open until those items are built. A check fails when the
  summary and the table disagree.
- **Q0.8 The gate stays fast.** `pnpm verify` finishes within 900 s on the build machine and
  does not start a browser. The browser suite is a gate of its own: the GitHub job of Q0.4 and
  the acceptance step of each run.

## KPIs of this run

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0, every tenant table and procedure covered | `pnpm kpi:k1` |
| K2 permission matrix | 100 % | `pnpm kpi:k2` |
| KA browser suite | 100 % of tests pass, none skipped | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings on every scanned screen, every screen scanned | `pnpm test:a11y` |
| KC the guard catches a silent change | the check fails on each fixture of a changed, removed, added and unrecorded frozen file | the check's selftest |
| K3 to K7 | not worse than the readings in `autobuild/kpi.json` at the start (K3 stays a known miss; its repair is checklist item 1.3, in part 1) | `pnpm kpi:k3` to `pnpm kpi:k7` only if a step touched what they measure |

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
- Step ids of this run are `P00S01`, `P00S02`, and so on.
