# TADFS16 · Documents

## Outcome

The shared documents describe the package as built, so that TADF2, TADH and TADS can use it without reading its code, and the owner knows the two later tasks.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 728 decisions "Open points"`
- autobuild/reports/TADFS15.md; the lines `Findings:` of TADFS13.md
- packages/ads-wire-meta/src/{index,constants,notes}.ts
- for the shape: `sed -n 8,60p docs/ARCHITECTURE.md`; `sed -n 3936,3985p docs/BUILD_REPORT.md`; `sed -n "/^## Advertising (part 41)/,\$p" docs/HUMAN_TODO.md`; `tail -n 45 docs/HOWTO.md`; `tail -n 5 docs/KPI_LOG.md`

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/KPI_LOG.md, docs/HUMAN_TODO.md, docs/DECISIONS.md: **added** sections and lines only

## Do not change

- any line another track wrote; code; `docs/README.md`, `docs/design/**`, `docs/plan/**`, `docs/REQUIREMENTS.md`

## Rules

- ARCHITECTURE: a row that starts `` | `packages/ads-wire-meta` | `` in section 1; `ads-wire-meta -> (none)` in
  section 2's list; at the end `## Wire: Meta (track TADF)`: files, units of money, errors and their order, what proves a
  success, 100/33, `accountOf`, `PAGE_TOKEN_OPERATIONS`, `maxResults`, one ad set per `setEndDay`, what the binding must do
  (hand over bytes, loop, read the cap back, repeat nothing for currencies without decimals, European places), tests.
- HOWTO: `## Move the Meta wire to a new API version`: changelog, constant, tables, fixtures with new page and day,
  conformance run, notes, live check.
- BUILD_REPORT: `## Final build, track TADF` in the shape of T16V's: steps, commands, measures; not verified: each
  operation with `confirmed: false`, and that Meta itself was never called.
- KPI_LOG: one row `| <date> | TADFS15 | KAD14 | 31 of 31 operations (100 %) | target met; ... |`.
- HUMAN_TODO, at the end of "Advertising (part 41)", in the shape of its lines: `- **TADF-1** ...`: after TADF2 is merged
  and Meta has approved the app, run `node tools/ads/live-meta.mjs` (TADF2 builds it); it must answer every operation with
  `confirmed: false` and the open points of `docs/research/advertising-wire-meta.md`, how `amount_spent` counts after a
  cap change first; it spends nothing. `- **TADF-2** ...`: read the changelog when Meta names an end day for v27.0.

## Done when

- `node autobuild/steps/tadf-checks.mjs docs` passes: every part is there and no line of these files was removed
- `node tools/verify.mjs --only check` and `node tools/checks/kpi-log.mjs KAD14` exit 0
- each number in the documents stands in the report of TADFS15 or in the code
- the report has the line `Shared documents:` naming the added parts

## Out of scope

- Code. No full `pnpm verify` (it runs at closing).

## For the reviewer

- Check each statement about the package against its code; TADF2 will build on it without reading the code.
- Are the two owner lines clear to somebody who is not a developer?
