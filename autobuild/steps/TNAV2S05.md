# TNAV2S05 · Acceptance of track TNAV2 (verify, browser suite, K6, guards, the new tests) and its lines in the documents

## Outcome

The track's acceptance commands have run on the finished code and their results are written down,
in added lines only (`autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding",
rule 4: what other tracks wrote is never rewritten). No product code changes in this step. If a
command fails, report `STATUS: BLOCKED` with the failing test names and the last 30 lines of its
output; never repair, skip or loosen anything.

**A retry.** Your prompt may say that an earlier attempt failed on a command of item 1. If
`git diff HEAD -- packages apps e2e templates tools` is also empty, report `STATUS: BLOCKED` at
once, quoting that failure: running it again on the same code cannot change it. Reuse the outputs
an earlier attempt left in `.tmp/tnav2-*` when no code changed, and run again only what is
missing.

**1. Run, one at a time** (after `pg_ctlcluster 16 main start` and `pnpm db:setup`). Keep each
output in `.tmp/tnav2-<name>.log`, and run the long ones in the background, then wait.

- `pnpm verify`
- `K6_STEP=TNAV2S05 pnpm kpi:k6`, once (about 10 minutes). It writes K6 to `autobuild/kpi.json`
  and one row to `docs/KPI_LOG.md` itself. Never write those two by hand.
- `pnpm test:pwa`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`
- `pnpm test apps/admin/test/page-data.test.tsx apps/client/test/page-data-builder.test.tsx packages/builder/test/store/preloaded-draft.test.tsx apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/ui/test/in-app-link.test.tsx packages/ui/test/app-shell.test.tsx packages/runtime/test/render/nav.test.tsx apps/admin/test/shell-navigation.test.tsx apps/client/test/navigation.test.tsx apps/client/test/search-links.test.tsx`
  These are TNAV2's five files, which prove KNAV2.1 (listed pages never render empty), and
  TNAV's six.

Do not run the full `pnpm test:e2e`. The gate runs it after you, timed, and fails it above
2,100 s. The gate also measures K6 again (`pnpm kpi:k6 --gate`). The `kpi.json` that is
committed is the gate's run, and its K6 row lands in `docs/KPI_LOG.md` beside yours.

**2. K6 against main.** At the plan commit (`c0ca4054`), `main`'s reading in
`autobuild/kpi.json` is navigation p95 57 ms and shell 297.79 kB gzip. "Not worse" means:

- shell at most 298.79 kB (K6 allows 1 kB; the gate checks it);
- navigation p95 at most 150 ms (the target; the gate checks it);
- navigation p95 at most 85.5 ms (1.5 times main's reading, since runs of the same code vary
  widely). This comparison is written down, not gated (`autobuild/PLANNING.md` section 11).

Report your reading against each, met or missed.

**3. Documents.** Added lines only: `git diff --numstat HEAD -- docs` shows 0 removed lines in
each file. Take the facts from the step reports.

- `docs/ARCHITECTURE.md`, section `## 14. Client platform`: one new bullet right after the bullet
  that starts `- **Navigation without page reloads (track TNAV).**`. It starts
  `- **Page data before the page shows (track TNAV2).**` and covers, for both apps:
  - route `loader`s run after the unchanged `beforeLoad` checks and fill the app's query client;
  - the previous page stays until they resolve, and no pending component is set;
  - a loader reads `me` only from the cache and copies the page's own check;
  - API errors are left to the page's error state;
  - the builder's preloaded draft;
  - how chunk pages carry their data loader.
- `docs/DECISIONS.md`: lines at the very end starting `- TNAV2S05:`.
  - One names `K6`, with your reading against main's (57 ms, 297.79 kB) and the "not worse" rule
    of item 2.
  - One names the `pending component`: none was added, so the previous page stays until the
    data is ready. A slow request shows no progress sign, which is left for the owner's mockups.
  - One per page that a step left out under QNAV2.2, if any.
- `docs/KPI_LOG.md`: besides the K6 row of the command, one row
  `| <date> | TNAV2S05 | QNAV2 page data | first paint with data: <n> tests passed | <the five TNAV2 test files> |`.
- `docs/BUILD_REPORT.md`: a new section at the very end, `## Final build, track TNAV2`. It stays
  the last `## ` heading. It holds:
  - one paragraph on what changed for people using the apps: the previous page stays until the
    next one has its data, and pages no longer flash empty or show "Loading";
  - a table `| Step | Title | Status |` with TNAV2S01 to TNAV2S05 (titles from
    `autobuild/plan.json`, status from the reports);
  - a table `| Command | Result |` with one row per command of item 1, and one row for
    `pnpm test:e2e` whose result is "exit 0, run and timed by the TNAV2S05 gate". The first cell
    is the command in backticks, never a bare KPI id such as `K6`: `tools/checks/report.mjs`
    reads the first row whose first cell is a KPI id;
  - **the client pages**: one line or row for each client route, naming the path and what was
    done. That is `/builder`, `/settings/organisation`, `/settings/members`,
    `/settings/staff-access`, `/settings/groups`, `/settings/domain`, `/settings/email`,
    `/settings/connections`, `/settings/device` and `/billing`, each with the loading text it
    showed and what its loader now loads. Add `/` and `/p/` as unchanged: `/` reads the
    configuration that `beforeLoad` already holds. A `/p/` page draws its title and blocks at
    once, and blocks get data only through the hooks of `@erp/blocks`;
  - the six admin pages and what their loaders load;
  - the loading texts left, because they come after the first paint: tabs, dialogs, the email
    page's other tabs, the builder's feature list, other admin pages and tabs;
  - "QNAV2.2: no change to sign-in, host rules, permissions, feature-key checks or frozen
    contracts", plus any page a step left out.

Rule 14 of `autobuild/RULES.md` does not come into play: no code is written.

## Read

- `autobuild/SPEC.md`; `autobuild/plan.json` (step titles)
- `autobuild/reports/TNAV2S01.md` to `TNAV2S04.md` and their `.review.md` files
- `docs/ARCHITECTURE.md` lines 1929-1975; the last 5 lines of `docs/DECISIONS.md`,
  `docs/KPI_LOG.md` and `docs/BUILD_REPORT.md`; the K6 entry of `autobuild/kpi.json`

## Owns

- Added lines in `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` and
  `docs/BUILD_REPORT.md`.
- `autobuild/kpi.json` and the K6 row of `docs/KPI_LOG.md`, as `pnpm kpi:k6` writes them.
- Your report. It ends with the lines for the trunk's `autobuild/UI_DEFERRED.md` (rule 16): "a
  progress sign while a slow page's data loads (track TNAV2)".

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/` and `tools/`, and the
  configuration files.
- `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `autobuild/FABLE_OWED.md` and
  `autobuild/UI_DEFERRED.md`.
- Any line already in a shared document.

## Done when

- `pnpm verify` exits 0.
- `K6_STEP=TNAV2S05 pnpm kpi:k6` ran once. `autobuild/kpi.json` K6 has `shellKb` at most 298.79
  and `pass: true`, and your reading against 85.5 ms is in the report.
- `pnpm test:pwa` exits 0.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- The eleven test files of item 1 pass.
- `node tools/checks/report.mjs` and `node tools/checks/findings.mjs --report` exit 0.
- The document lines of item 3 exist, with 0 removed lines (the plan checks them, the
  BUILD_REPORT section by each path named above).
- Your report gives each command, its exit code and the line of output that proves it, and the
  list of client pages with what was done for each.

## Out of scope

- Repairs of any kind: a failure is reported as BLOCKED.
- The full browser suite (the gate runs it).
- The pull request and the merge of `main` (the track session).
- Other KPIs.
