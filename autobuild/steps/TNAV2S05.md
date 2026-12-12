# TNAV2S05 · Acceptance of track TNAV2 (verify, browser suite, K6, guards, the new tests) and its lines in the documents

## Earlier attempts (rescue replan, 12 December 2026)

The earlier attempts' work is saved in `autobuild/failed/TNAV2S05.patch` (document lines, K6
reading); lines they added to `docs/DECISIONS.md` are still in place (do not add them twice).
Start with `git apply autobuild/failed/TNAV2S05.patch` and check it against this brief.
`pnpm verify` failed only on a calendar-dependent test that is not this track's:
`packages/db/test/platform/fx-rates.test.ts`, "a second put of a stored day returns 0 and leaves
the row, fetched_at included" (about lines 229-244). It uses `w[5]` and expects only its own
`QAH`/`QAI` rows on that day, but "still compares with a day exactly 10 days earlier" picks its
`QAL` day by weekday, and on a Saturday that day is `w[5]`. This step may change only that one
test: scope its two `ownRows()` filters to the test's own rows
(`r.day === day && ['QAH', 'QAI'].includes(r.currency)`), so it still proves that the second put
leaves those rows, `fetched_at` included, unchanged. Change nothing else under `packages/`; do
not skip or loosen anything. The track session added the `DECISIONS.md` line for it. Name it in
the report under a heading "Outside this track" for the chain session. Then run every "Done
when" item and write the report. The early-stop rule (empty code diff) counts this test edit as
the only allowed code change.

## Outcome

The track's acceptance commands have run on the finished code and their results are written down,
in added lines only (`autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding",
rule 4: what other tracks wrote is never rewritten). No product code changes in this step. If a
command fails, report `STATUS: BLOCKED` with the failing test names and the last 30 lines of its
output; never repair, skip or loosen anything.

**A retry.** If your prompt says an earlier attempt failed on any command, yours or the gate's
(the timed full `pnpm test:e2e`, its 2,100 s cap, `pnpm kpi:k6 --gate`, `pnpm test:pwa`, a test
file), and `git diff HEAD -- packages apps e2e templates tools` is empty, report
`STATUS: BLOCKED` at once, quoting that failure (for a timing miss, the seconds against the
2,100 s cap): running it again on the same code cannot change it. Only a failed document check
is yours to fix on a retry. Reuse the outputs an earlier attempt left in `.tmp/tnav2-*` when no
code changed, and run again only what is missing.

**1. Run, one at a time** (after `pg_ctlcluster 16 main start` and `pnpm db:setup`). Keep each
output in `.tmp/tnav2-<name>.log`, and run the long ones in the background, then wait.

- `pnpm verify` (12 to 14 minutes: in the background, then wait)
- `K6_STEP=TNAV2S05 pnpm kpi:k6`, once (about 2 minutes). It writes K6 to `autobuild/kpi.json`
  and one row to `docs/KPI_LOG.md` itself. Never write those two by hand.
- `pnpm test:pwa`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`
- `pnpm test apps/admin/test/page-data.test.tsx apps/client/test/page-data-builder.test.tsx packages/builder/test/store/preloaded-draft.test.tsx apps/client/test/page-data-settings.test.tsx apps/client/test/page-data-chunks.test.tsx packages/ui/test/in-app-link.test.tsx packages/ui/test/app-shell.test.tsx packages/runtime/test/render/nav.test.tsx apps/admin/test/shell-navigation.test.tsx apps/client/test/navigation.test.tsx apps/client/test/search-links.test.tsx`
  These are TNAV2's five files, which prove KNAV2.1 (listed pages never render empty), and
  TNAV's six.

Do not run the full `pnpm test:e2e`. After you, the gate measures K6 again
(`pnpm kpi:k6 --gate`), then runs the full suite, writes its seconds to
`.tmp/tnav2-e2e-seconds` and fails a reading above 2,100 s in a check of its own. The `kpi.json` that is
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
  - `gcTime: 0` on those routes, so every visit waits; the previous page stays until they
    resolve, and a client route whose page has a loading text shows that text as its pending
    component after the router's default delay (admin pages have none);
  - a loader reads `me` only from the cache and copies the page's own check;
  - API errors are left to the page's error state; `UNAUTHENTICATED` is removed from the cache
    so the app still goes to `/login`;
  - the builder's preloaded draft;
  - how chunk pages carry their data loader (`apps/client/src/page-chunk.tsx`).
- `docs/DECISIONS.md`: lines at the very end starting `- TNAV2S05:`.
  - One names `K6`, with your reading against main's (57 ms, 297.79 kB) and the "not worse" rule
    of item 2.
  - One names `/` and `/p/` as left under QNAV2.2: `/` with a configured home page draws
    nothing and goes on in an effect (`apps/client/src/views/home.tsx` line 24); doing it in the
    route needs a `redirect(`, which QNAV2.2 forbids. A `/p/` page draws its title at once while
    its blocks show their own loading texts (for example
    `packages/blocks/src/blocks/list/Component.tsx` line 267); blocks get data only through the
    hooks of `@erp/blocks` and the runtime is out of this track's scope.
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
    showed and what its loader now loads. Add `/` and `/p/` as left under QNAV2.2, with the
    reasons of the DECISIONS line above (not as "unchanged and fine");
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

- `packages/db/test/platform/fx-rates.test.ts`: only the one assertion described under "Earlier attempts".

- Added lines in `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` and
  `docs/BUILD_REPORT.md`.
- `autobuild/kpi.json` and the K6 row of `docs/KPI_LOG.md`, as `pnpm kpi:k6` writes them.
- Your report (no `UI_DEFERRED.md` line: no screen was left out).

## Do not change

- Everything under `packages/`, `apps/`, `e2e/`, `templates/` and `tools/`, and the
  configuration files.
- `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `autobuild/FABLE_OWED.md` and
  `autobuild/UI_DEFERRED.md`.
- Any line already in a shared document.

## Done when

- `pnpm verify` exits 0 (in the background, then wait).
- `K6_STEP=TNAV2S05 pnpm kpi:k6` ran once. `autobuild/kpi.json` K6 has `shellKb` at most 298.79
  and `pass: true`, and your reading against 85.5 ms is in the report.
- `pnpm test:pwa` exits 0.
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
- The eleven test files of item 1 pass.
- `node tools/checks/report.mjs` and `node tools/checks/findings.mjs --report` exit 0.
- The document lines of item 3 exist, with 0 removed lines (the plan checks them, the
  BUILD_REPORT section by each path named above).
- Before reporting, run every command of this step's `checks` in `autobuild/plan.json` except the
  K6 gate run and the full browser suite (the `node -e` line of `autobuild/steps/TNAV2S01.md`
  with `TNAV2S05`) and fix what is yours to fix (the documents).
- Your report gives each command, its exit code and the line of output that proves it, and the
  list of client pages with what was done for each.

## Out of scope

- Repairs of any kind: a failure is reported as BLOCKED.
- The full browser suite and the K6 gate run (the gate runs them).
- The pull request and the merge of `main` (the track session).
- Other KPIs.
