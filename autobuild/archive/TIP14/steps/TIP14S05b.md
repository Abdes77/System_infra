# TIP14S05b · Acceptance and documents

## Outcome

The track is measured on its final code, and the documents tell the modules that come next how to add a panel. **The session has merged `origin/main` between TIP14S04 and this step.**

## Read

- `grep -nE -A6 '^[-*# ]*(Verify|Browser|Left open|Decision|Finding for the keeper)' autobuild/reports/TIP14S*.md`
- packages/blocks/src/panels.ts, packages/blocks/src/blocks/module_panels/**, packages/config/src/locked-modules.ts, `BlockView` in packages/builder/src/puck/config.tsx
- docs/ARCHITECTURE.md section 9, about lines 2677-2849 (`grep -n '^## 9\. \|^## 10\. ' docs/ARCHITECTURE.md`)
- docs/BUILD_REPORT.md and docs/DECISIONS.md: `grep -n '^## Final build, track' <file> | tail -2`, only the last such section of each; docs/KPI_LOG.md: `head -8`, `tail -4`, `grep -n '| K3 \|| K6 ' docs/KPI_LOG.md | tail -4`
- docs/HOWTO.md, the section `## Add a component to answers` for its form; docs/design/part-54.md:742-772 (`grep -n 'panel .work_'`) and part-50.md:563-569 for the orders
- apps/client/src/pwa/sw.ts:1-20 and :56-82

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md (added sections or rows; in ARCHITECTURE's printed `BlockDefinition` the one line `shown?`), docs/DECISIONS.md (new lines at the end)
- what the commands write: autobuild/kpi.json, docs/acceptance/suites.json, and `minPassed` in tools/accept/suites.json through `--floor --raise`

## Do not change

- packages/**, apps/**, e2e/**, templates/**, any limit. A failure is reported, not repaired here.
- docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, docs/plan/**, docs/design/**, autobuild/specs/**, autobuild/archive/**.

## Interfaces

**This step ran once as TIP14S05 and stopped, because a browser test of this track left a record behind; TIP14S05a repaired that, and `main` was merged again.** Its documents are saved: first run `git apply --3way --include='docs/ARCHITECTURE.md' --include='docs/HOWTO.md' --include='docs/BUILD_REPORT.md' --include='docs/KPI_LOG.md' autobuild/failed/TIP14S05.patch` (look into the patch for exact paths; if a file does not apply, take its text from the patch by hand), then `git restore --staged .`. Read them against the code and put in the new readings; rows and numbers of the first run that are replaced go, except one line in BUILD_REPORT that says what was red and why. Every measurement starts anew. Also for the documents:

- BUILD_REPORT: Q48.1403 is **not fully met** (no quote page in `main`); for "no byte" say exactly: without a panel a page makes the same requests and loads no code of the block's component or of a panel; the definition and its texts are in the standard registry and the catalog, and the K6 reading before and after is the measure of that.
- HOWTO: a panel somebody may see but that has nothing to show keeps its tab and says so in its own empty state; the tab follows the right, never the content. An error message of a panel holds no record value (React prints it in the person's console).


**Measure**, one after another, never two at once, each in the background with its log in `.tmp/` and a last line `exit <code>`; wait with `timeout 590 sh -c 'until grep -q "^exit " <log>; do sleep 5; done'`, repeated:

1. `git rev-parse --is-shallow-repository`; if `true`, `git fetch --unshallow origin`. `git fetch origin main`; report `Main: origin/main <sha>, merge base <sha>` (`git rev-parse origin/main`, `git merge-base origin/main HEAD`). The expected merge base is the last commit of `main` that the session merged (`git log --merges --first-parent -1`), not older than `f91b68c12`; that `origin/main` has moved on since is no fault. If the merge base is still `b069e2035` (where the track began) although `origin/main` has moved on, `main` was not merged: stop with `STATUS: BLOCKED`. `pnpm install --frozen-lockfile` (`main` brought packages), `pg_ctlcluster 16 main start`.
2. `pnpm verify` to its end (35 to 60 minutes; over 1,000 s is no failure). A red only in a test that compares ids or their times, green alone, has a known cause (order 591: packages/db/test/id/id.test.ts sets the year 2103 in its worker): name it, then the one repeat. **Right after it: `cp -p .tmp/verify/vitest.json .tmp/tip14s05-verify.json`** (the gate reads the copy; the next test run overwrites the original). If only a test of another package fails: run it alone, repeat the full run once, and report both runs. **Red a second time is `STATUS: BLOCKED`; never repeat until it is green.**
3. `K5_STEP=TIP14S05b K6_STEP=TIP14S05b pnpm accept:run --only test:e2e,test:a11y,kpi:k2,kpi:k5,kpi:k6,kpi:k7 --strict` (about 55 minutes; `test:e2e` must stay under its 2,400 s, and `main` brought 16 browser tests; its last recorded run took 1,960.8 s with 199 passed, the floor is 199), then `node tools/accept/run.mjs --floor --raise`. K6 is measured here and nowhere else. The same rule: one repeat of a failed suite, both reported, then `BLOCKED`. **`kpi:k2` on time only** (the keeper's ruling, orders 327 and 402: this container cannot meet its 100 s, no limit is raised): when it is stopped at its limit, do not repeat it; with nothing else running, `pnpm kpi:k2 --gate > .tmp/tip14s05-k2.log 2>&1; echo "exit $?" >> .tmp/tip14s05-k2.log`, to its end, and report `K2: missed on time, complete run passed` with both readings (cases, percent, seconds of the limit). Never call the suite passed then: BUILD_REPORT says it under *Not met*. A wrong case is a failure like any other.
4. `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`; `git diff --name-status origin/main...HEAD -- 'packages/*/test/contract' docs/contracts` and `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` print nothing.

Not run, each with its reason in BUILD_REPORT: K1 (no table, procedure or job), K4 (no migration or online step), K3 `not measured: no record path changed`, beside `main`'s last reading.

**Write**:

5. docs/ARCHITECTURE.md, a new section `## Panels of modules on a record's page (track TIP14)`: the registry, the block, `shown` and the three places that load blocks (Boundary.tsx draws nothing; prefetch.ts loads neither code nor data of an absent block or of blocks inside it; device.ts skips only the block itself and still loads the code of nested ones, no data), how needs are judged, what is absent and why, `panel.<on>` in the address and the pinned tab, the class reader for TIP12 (`undefined` loading, `null` none), `lockedModules` for TUI01 and TIP8, that showing is not the guard, that printing does not ask `shown` (a block with both `print` and `shown` needs that change first; also a line in docs/DECISIONS.md), and the exception of point 9.
6. docs/HOWTO.md, a new section `## Add a panel to a record's page`:
   - a folder `packages/blocks/src/panels/<module>/`, the exported panel with every member, `Component: () => import(...)`, the one line in `packages/blocks/src/standard.ts`; data only through the hooks of `@erp/blocks`; the procedure's own check; a test
   - `labelKey` is `<namespace>:<key>`; the namespace must be in `NAMESPACES` (packages/i18n/src/init.ts)
   - who puts the block on a page sets `on`, `typeId` and `recordId`; a new place is one line in `PANEL_PLACES`, with its text
   - **a need on an action other than create, read, update, delete, export is refused when registering**: the browser is never told of others; ask for a field or a type instead (a tag such as `cost` is asked for by the keys of its fields)
   - the orders in use, a table by place, read from the designs: `unit` 10 overview, 20 costs and price, 30 checklists, 32 process, 34 transports, 40 work_orders, 50 work_advice, 60 equipment, 70 checks, 90 files, 95 timeline; `customer` and `person` 30 checklists, 32 process, 40 work_orders; `purchase` 30 checklists; `work_order` 20 work_estimates, 30 checklists and work_parts (a tie: by key), 50 work_unit_cost, 60 work_loans, 70 work_report; `invoice` 40 work_billed
7. docs/DECISIONS.md, `## Final build, track TIP14`, one line each (the sections TIP14S01 to TIP14S04 exist already: do not repeat them), plus the `Decision:` lines of the reports: three pages carry the block, because a quote has none; `typeId` and `recordId` in the settings beside `on`; `Component` is a loader; `shown` in the block definition; the block has the feature `core`; actions the browser is not told of are refused at registering; partly on is not locked; the first tab counts as opened, and an opened tab is pinned; `panel.<on>`; the wait of 3 s for a class; the strip and the tabs block are unified after TUI09; **a company whose page is stored as a whole body (storage 1) keeps it without the block at the upgrade and adds the block by hand, one stored as a patch gets it**.
8. docs/BUILD_REPORT.md, `## Final build, track TIP14`: suites and measures before and after, and `Deploy: nothing` (no migration, variable or online step; `crm` gets a new template version, which companies receive by the usual upgrade). *Not solved*: the quote's page, with the node for whoever builds it (T15Q, T10D, part 52): `module_panels` with `on: 'offer'`, `typeId` the quote's type `0190f200-0000-7000-8000-000000000106`, `recordId: { "var": "page.item" }`; named actions; the place for the page of a deal (design part 52, A48-52-2, asks for `deal` in `PANEL_PLACES`; the check `no-crm-code` refuses that word in packages/*/src, so TSAL2 needs a neutral word and then changes the node of `deal_detail`, which stands on the place `sale` today); storage-1 companies; the two strips; the open panel tab stays cut at the edge after a window is narrowed until a tab is chosen; the detail block (older than this track) scrolls a phone page sideways when a long value cannot break, also one line in autobuild/FINDINGS.md under TIP14. *Not verified*: point 9.
9. docs/KPI_LOG.md, rows `| <date> | TIP14S05b | <KPI> | <reading> | <note> |`: `KTIP14A` (target 0: the page asks for no code or data of a panel before its tab is opened; loader calls and requests counted by module-panels.test.tsx and the browser test), `KTIP14B` (serious findings of the scan, target 0, `pnpm test:a11y`); K6's row is written by its command. **The exception, in KPI_LOG, ARCHITECTURE and "Not verified": the service worker (sw.ts) fetches every file of the build after installing, lazy chunks too, so a panel's code reaches the device in the background; the page did not ask for it.**

The report has, each at the start of a line: `Main:`, `Verify: exit 0 in <seconds> s`, `E2E:`, `A11y:`, `K2:`, `K5:`, `K6:`, `K7:`, `Frozen:`, `Deleted files:`, `Deploy: nothing`, `Finding for the keeper:` (the test and both runs, or `none`), and `For the chain session:` (what TIP12, TIP3, TIP7, TPREP1, TWRK1, TUI01, TUI05, TUI06, TUI09, TUI10 and part 52 must know, and that the printed `BlockDefinition` of docs/ARCHITECTURE.md also lacks TUI17's `ahead?`, which this step only reports, and the four pictures in `.tmp/tip14-pictures/`).

## Done when

- the full `pnpm verify` ended with exit 0 on the code as committed, and `.tmp/tip14s05-verify.json` is its copy
- docs/acceptance/suites.json has `pass` from this step for `test:e2e`, `test:a11y` (31 passed or more: `main`'s floor is 30 and this track adds one; its limit is 566 s), `kpi:k5`, `kpi:k6` and `kpi:k7`; `kpi:k2` has `pass`, or the line `K2: missed on time, complete run passed` with its log ending in `exit 0`
- `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0; no frozen file changed and no file of `main` deleted
- docs/KPI_LOG.md has rows of step TIP14S05b for `KTIP14A`, `KTIP14B` and `K6`
- the four documents have their sections, and every name in them exists in the code
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the lines above; no server or browser is left running

## Out of scope

- Merging `main`, the archive, the pull request, the board (the session does them); repairs.
