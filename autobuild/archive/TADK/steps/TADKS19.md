# TADKS19 · Licences, acceptance, documents

## Outcome

The finished track is measured once more, and the documents say what was built, why a cut can be a raise,
how to change a platform's rule, and how to read a failing history. Nothing in the code changes.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 740 to 761 (Q41.134, KPIs) and 777 to 804 (decisions 1 to 6)
- autobuild/reports/TADKS*.md and *.review.md: the lines `Settled details:`, `Mended:`, `Violations
  found:`, `Finds:`, `KAD1:`, `Planted faults:`, `Pages read:`, `Deviations:`
- docs/ARCHITECTURE.md lines 36 to 130 (the package list) and its last two sections (the form);
  docs/HOWTO.md: "Commands" (the rows of `kpi:`) and its last section; docs/BUILD_REPORT.md: the last
  section, `## Final build, track T17P` (the form to follow); docs/HUMAN_TODO.md: the entries `41-1` to
  `41-15`; docs/DECISIONS.md from `## Final build, track TADK`

## Owns

Added lines only, in: docs/ARCHITECTURE.md, docs/HOWTO.md, docs/DECISIONS.md (at the end),
docs/BUILD_REPORT.md (at the end), docs/HUMAN_TODO.md; THIRD_PARTY.md only if a step copied a file from
outside this repository; autobuild/kpi.json, docs/KPI_LOG.md and docs/acceptance/ as commands write them.

## Do not change

- packages/**, tools/**, every configuration file, every existing line of a document. A failing check
  is reported, not repaired here: `STATUS: BLOCKED` with the command and its output.

## Interfaces

- docs/ARCHITECTURE.md: in section 2 the line `ads           -> money, workflow (canonical only)` and a
  bullet on `packages/ads`; at the end `## The kernel of advertising (track TADK)`: what the package
  holds, what the guard adds up, why a lower budget can cost more, what the caller owes the guard
  (Q41.110), how the total is summed at a month end and why a raise waits then (Q41.114, Q41.118), why a campaign without an end day counts next month as the dearest (Q41.119), the four functions beside the design (`itemAfter`, `largestBudget`,
  `largestMovableDaily`, `planVersionProblems`) and which budget to plan with at Google, what the caller of
  `planChanges` and `planVersionProblems` owes (every saved version, `dates` at a running `startDay`, a last
  day that is over), `@erp/ads/simulate` for tests only, how KAD1 and the independent histories
  prove it, and what they cannot prove (design 4.10). What the caller owes also names: the margin of 10 % on exchange rates and
  that beyond it only the watchdog holds the total; a change sent again after a lost answer is one change for `itemAfter`
  (TADKS16 review); a refused second attempt is read back 60 seconds later at the earliest (TADKS17). And from TADKS18 and its
  review: ask `watchSpend` once more, with the raise in `inFlight`, before a raise is sent; `days` of an item hold the
  highest budget of all changes on their way, each worked or lost (not one applied after the other); a campaign is "in
  doubt" while nobody knows when its last change worked, at Google for the rest of a month in which an end day was moved:
  then a harmless cut can be refused at a full limit, and over a limit (as after a tenant lowers it) every cut is refused
  and `largestBudget` is 0, so the caller pauses; a pause is never refused.
- docs/HOWTO.md, at the end: `## Change a platform's spending rule` and `## Read a failing KAD1 history`
  (Q41.134); in "Commands" one row for `node tools/kpi/ads-kernel.mjs`.
- docs/DECISIONS.md, under the track's heading: `- TADKS19 (spec decision 1): ...` to
  `(spec decision 6): ...`, each in one or two plain sentences with the reason; and one line for each
  settled detail of a report that has no line yet.
- docs/BUILD_REPORT.md, at the end: `## Final build, track TADK`, the form of T17P: what was added, the 28
  steps, commands with results, KPIs (KAD1 with the planted faults, the watchdog's 2,000 histories of TADKS16B, K6;
  K1 to K5 and K7 "not run: no table, procedure, job or migration, nothing imports the package") and
  "Not verified" (values with `confirmed: false`; a platform that breaks its own rule; `pnpm test:e2e`
  and GitHub's checks, which the closing runs). KAD1's readings are those of TADKS18 while
  `git log -1 --format=%H -- packages/ads/src` is not newer than TADKS18; the gate measures again with
  another seed. The BUILD_REPORT table also names steps that were replaced (`<id>a`).
  "Not verified" also names: the time of the package's tests (`time 30`) depends on the machine, 19 to 33 s on the same
  tree on 24 December, and why it is not much cheaper (second part of autobuild/reports/TADKS18.review.md); 3,000 changes on
  one campaign take 2.9 s in `guardChanges`.
- docs/HUMAN_TODO.md, after `41-15`: `- **TADK-1** ...` as Q41.134 says, with the names of the values that
  are still `confirmed: false`.
- The report has the line `Ready message: ` with every point of the list "For the ready message" in
  autobuild/PLAN_REVIEW.md that still holds, corrected where the code came out otherwise.
- **The full verify of this track**: run `pnpm verify` to its end after your last edit (only its own
  result and time may be filled into docs/BUILD_REPORT.md afterwards), then at once
  `mkdir -p .tmp/tadk && cp .tmp/verify/vitest.json .tmp/tadk/verify.json`; the gate reads that file.
  (`pnpm accept:run --only verify` stops at 1,000 s on this machine, a limit nobody raises; six tracks
  met it.) Do not run the KPI commands or `accept:run`: the gate does.

## Done when

- `node autobuild/steps/tadk-checks.mjs verified` and `... docs` pass
- `pnpm check:licences`, `node tools/checks/frozen.mjs --reviewed` and
  `node tools/checks/e2e-gate.mjs --reviewed` pass
- the report has the lines `Copied files: ` (each with its THIRD_PARTY.md row, or `none`),
  `Requirements: ` (Q41.101 to Q41.134, each met or what is missing) and `Deploy: nothing: no app imports
  the package, no variable, no start-up check, no migration`
- typecheck, lint and check pass; the report lines of TADK-common.md
- every `Outside failure:` of a report stands in autobuild/FINDINGS.md and in "Not verified" of the section
- (the gate also runs both KAD1 commands with seed 19, the slow calendar test, `pnpm kpi:k6 --gate` and
  `pnpm accept:run --only check:selftest --strict`)

## Out of scope

- Any repair; merging `main`, `pnpm test:e2e` and the message to the chain session (the track session).

For the reviewer: compare every number in the documents with the report or file it came from, and read
the two HOWTO sections as someone who must follow them. This step changes only documents: a correction
needs no second full verify if it touches docs only; then write `No changes needed.` followed by "in the
code" and the list of corrected lines.
