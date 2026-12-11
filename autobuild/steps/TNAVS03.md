# TNAVS03 · Acceptance of track TNAV (verify, browser suite, K6, guards) and its lines in the documents

## Outcome

The track's acceptance commands have run on the finished code and their results are written down,
in added lines only (`autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding",
rule 4: what other tracks wrote is never rewritten). No product code changes in this step: if a
command fails, report `STATUS: BLOCKED` with the failing test names and the last 30 lines of its
output; never repair, skip or loosen anything.

**1. Run, one at a time** (after `pg_ctlcluster 16 main start` and `pnpm db:setup`). The long ones
in the background, then wait; they start and stop their own servers. Keep each output in `.tmp/`.

- `pnpm verify`
- `pnpm test:e2e` (about 35 minutes; it must exit 0 with no failed, flaky or skipped test)
- `K6_STEP=TNAVS03 pnpm kpi:k6` (about 10 minutes): writes K6 to `autobuild/kpi.json` and one row
  to `docs/KPI_LOG.md` itself. Never write those two by hand.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`
- `pnpm test packages/ui/test/in-app-link.test.tsx packages/ui/test/app-shell.test.tsx apps/admin/test/shell-navigation.test.tsx apps/client/test/navigation.test.tsx apps/client/test/search-links.test.tsx`
  (the "nav click without document load" KPI: proven by these tests)

**2. K6 against main.** At the plan commit (`ad109c5`, the same as `main`'s reading in
`autobuild/kpi.json`): navigation p95 58.1 ms, shell 296.14 kB gzip. Not worse means: shell at most
297.14 kB (K6 allows 1 kB), and navigation p95 at most 150 ms (the target) and at most 87.2 ms
(1.5 times main's reading; earlier runs of the same code varied from 40 to 109 ms). If the
navigation p95 is above 87.2 ms, run `K6_STEP=TNAVS03 pnpm kpi:k6` up to two more times and judge
by the median of the runs; report every run. A miss is reported plainly, not hidden. The gate runs
`pnpm kpi:k6 --gate` once more afterwards; its row lands in the same log.

**3. Documents** (added lines only; `git diff --numstat HEAD` shows 0 removed lines in each):

- `docs/ARCHITECTURE.md`, section `## 14. Client platform`: one new bullet right after the bullet
  that starts `- **Code splitting and prefetch.**`, starting `- **Navigation without page reloads
  (track TNAV).**`: the click rule `inAppHref` of `@erp/ui` (primary button, no modifier, no
  `download`, `target` empty or `_self`, same origin, not a hash), `AppShell`'s `onNavigate` (admin:
  the router; client: `RuntimeShell` and the runtime's `navigate`), the `Suspense` inside the
  shell's content area, and lazy pages loaded by the router before they are shown, so the previous
  page stays until the next is ready. Take the exact names from the TNAVS01 and TNAVS02 reports.
- `docs/DECISIONS.md`: exactly one line at the very end starting `- TNAVS03:`, naming `K6`: the
  K6 readings of this track against main's (58.1 ms, 296.14 kB) and the "not worse" rule of item 2.
- `docs/KPI_LOG.md`: besides the K6 row of the command, one row
  `| <date> | TNAVS03 | QNAV nav click | no document load: <n> tests passed | <the five test files> |`.
- `docs/BUILD_REPORT.md`: a new section at the very end, `## Final build, track TNAV`
  (it must stay the last `## ` heading): one paragraph on what changed for people using the apps
  (clicking a page no longer reloads the admin app; the shell stays and the previous page stays
  visible while the next loads, in both apps); a table `| Step | Title | Status |` with TNAVS01,
  TNAVS02, TNAVS03 (titles from `autobuild/plan.json`, status from the reports); a table
  `| Command | Result |` with one row per command of item 1 (first cell the command in backticks,
  never a bare KPI id such as `K6`: `tools/checks/report.mjs` reads the first row whose first cell
  is a KPI id); the QNAV.3 list from `autobuild/reports/TNAVS02.md`; and "QNAV.4: no change to
  sign-in, host rules or permissions".

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (step titles)
- `autobuild/reports/TNAVS01.md`, `TNAVS02.md` and their `.review.md` files
- `docs/ARCHITECTURE.md` lines 1798-1830; the last 5 lines of `docs/DECISIONS.md`,
  `docs/KPI_LOG.md` and `docs/BUILD_REPORT.md`; the K6 line of `autobuild/kpi.json`

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`,
  `docs/BUILD_REPORT.md`; `autobuild/kpi.json` and the K6 rows of `docs/KPI_LOG.md` as
  `pnpm kpi:k6` writes them; your report.

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/`, `tools/`; the configuration files;
  `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `autobuild/FABLE_OWED.md`; any line
  already in a shared document.

## Done when

- `pnpm verify` exits 0.
- `pnpm test:e2e` exits 0 (your run; the gate runs it again).
- `K6_STEP=TNAVS03 pnpm kpi:k6` ran; `autobuild/kpi.json` K6 has `shellKb` at most 297.14 and
  `pass: true`; the verdict against main (item 2) is in your report with every reading.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- The five test files of item 1 pass.
- `node tools/checks/report.mjs` and `node tools/checks/findings.mjs --report` exit 0.
- The document lines of item 3 exist, with 0 removed lines (the plan checks them).
- Your report: each command, its exit code and the line of output that proves it.

## Out of scope

- Repairs of any kind (a failure is reported as BLOCKED); the pull request and the merge of `main`
  (the track session); other KPIs.
