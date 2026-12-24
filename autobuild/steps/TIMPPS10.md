# TIMPPS10 · Acceptance run and documents

**Waits for: TIMPKS11 and TIMPRS09 (both packages accepted, with their sections in the shared documents), merged into this branch by the orchestrator, or both tracks in `main` and `main` merged here.** Both are in the tree with `main` 6c663980e (merge 8b7a7dfc7). If `docs/ARCHITECTURE.md` has no sections of tracks TIMPK and TIMPR: `STATUS: BLOCKED`. Never merge.

## Outcome

The finished track is measured once more, the readings are written down, and the shared documents say what was built, from the code as it is. Nothing is repaired here: a failure is reported. (Q40.46, and all of Q40.40 to Q40.45)

## Read

- `autobuild/SPEC.md`: "KPIs of this track", Q40.46, "Decisions taken by default"; `autobuild/steps/TIMPP-DETAILS.md` A, B, D, G
- `packages/intake/src/profile.ts`, `profile-match.ts`, `profile-plan.ts` (heads and signatures); `templates/crm/intake/README.md`; `tools/seed/template-intake.ts`
- of the reports only: `grep -hE '^(- |## )?(STATUS|KIMP|Rows beside|Limits|Repaired|Deviations|For the chain session|Fault for the chain session)' -A6 autobuild/reports/TIMPPS*.md`
- the TIMPK sections of `docs/ARCHITECTURE.md`, `docs/HOWTO.md` and `docs/BUILD_REPORT.md` (the shape); `docs/HUMAN_TODO.md` "Part 40: switching in (imports)"
- `git grep -n '// TIMPP' -- packages` (the place where track TIMPS1 left room for us)

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/DECISIONS.md (added lines and sections of this track only)
- docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/suites.json (written by the commands below, never by hand)

## Do not change

- `packages/**`, `apps/**`, `tools/**`, `templates/**`, every root file, every line another track wrote. A measurement that misses is written as missed.

## Interfaces

**The run, in this order** (each command and its result in the report; our tests run in the full verify at the end and once in the gate, not a third time):
1. `pnpm accept:run --only check:selftest --strict`; `pnpm accept:run --only kpi:k1:selftest --strict` (about 6 minutes: `main` holds an outdated red reading of it, which makes `report.mjs` fail; on this tree the command passed on 24 December. If it is red here, that is a finding: write it down as red, change nothing, `STATUS: BLOCKED`); `node tools/checks/frozen.mjs --reviewed`; `node tools/checks/e2e-gate.mjs --reviewed`.
2. `pnpm exec tsx tools/kpi/crm-exports.ts --step TIMPPS10 --gate` (once; on a retry only if `docs/KPI_LOG.md` has no TIMPPS10 row of KIMP1a yet).
3. K6: note the reading in `autobuild/kpi.json` before the run (at the track's start: shell 319.67 kB), then once `K6_STEP=TIMPPS10 pnpm kpi:k6 --gate` (about 5 minutes, in the background; same rule for a retry). Nothing of this track is in the shell; a difference comes from merged tracks: say so with the import search that shows it.
4. The documents, then your report but for `Verify: exit 0`.
5. **Last, the full `pnpm verify`** (TIMPP-DETAILS A). It takes the place of `pnpm accept:run --only verify`, which stops it after 1,000 s, less than it needs here; no limit is raised.

**docs/ARCHITECTURE.md**: one section `## <next free number>. Profiles of known exports (track TIMPP)` beside TIMPK's: what a profile is, the way read → recognised → planned → applied, `profileSchema`, `matchProfile`, `planFromProfile` with their rules in a sentence or two (left-out tables, alternatives, the override), `concepts.json`, `readIntake` and `targetsOf`, why the data lies in `templates/crm/intake/` (M15), the
fixtures, the scorer and the runner, KIMP1a, the limits, and who calls it (nobody yet, or the place in TIMPS1's code).

**docs/HOWTO.md**: `## Add a profile of a system's export` at the end: the note first, then the fixture with its expected values, then the profile that names every column the note knows, the README section with where each name comes from and the four reasons (the rules are no safety net: with the figure of TIMPP-DETAILS A), the tests and the KPI command; how to correct a column name after a real export; that a new record type of the template needs its bindings.

**docs/HUMAN_TODO.md**: item 12.TIMP-2 already asks for one real export file per system. Add **one line of our own directly under it**, saying where the names are corrected (`templates/crm/intake/README.md`, "How to correct a name" of the HOWTO section), and change nothing of its text.

**docs/BUILD_REPORT.md**: `## Final build, track TIMPP` at the very end, like TIMPK's: what was built, that nothing changes for people using the app, the step table, the commands with results, KIMP1a per system and K6 against their targets, the rows beside the figure, K1 to K5 and K7 "not run: no tenant table, procedure, migration or online step", what is **not** verified (no real export file; which names come from memory). No table
row starts with a bare suite or KPI id of another track.

**docs/DECISIONS.md**: the spec's two "Decisions taken by default" and any settled rule the reports name that has no line yet.

The report also has: `KIMP1a:`, `K6:`, `Deploy: nothing` (no variable, start-up check or migration), and `For the chain session:` with at least:
- the follow-up at TIMPS1's `// TIMPP` line, with its place and its owner (the track that comes second, or "the chain session assigns it" if the line is not there), and how the server gets the files under `templates/crm/intake/` at run time;
- what the plan format cannot say, one line each with the rows it touches in the fixtures: a fallback for an empty required field (`missing-required`), a filter of rows (converted leads, private contacts), a parent file in several parts (`split-parent`), several ids in one cell (`ids-joined`), one client on several rows, ids of several types whose false `reference_not_found` notices trouble the person (`mixed-ids`), a missing currency
  column (`currency`), one table that gives two kinds of record;
- what the reports of TIMPPS03 and later name for others: `packages/server` reads nothing from `templates/` at run time; what `concepts.json` cannot say (a whole name in one column, the name of a sale, the date of an activity);
- every open `Fault for the chain session`, among them the web address of old Apple cards (`URL:http\://…`, report TIMPPS07b.review.md; already told to the chain session, and repaired in the merged reader) and the padded headers in `proposePlan` (told to the chain session on 24 December);
- `Money columns:` which of the 8 profiles map an amount, and for each where its currency comes from (a column of the file, a fixed one, the workspace's), read from the profiles: track TIMPA's coming step lets a currency in a header (`Price EUR`) be the column's currency;
- `Screens owed:` the screens a person needs before this track's work can be seen (from docs/design/part-40.md; build none, and add no row to autobuild/UI_DEFERRED.md);
- the notes `For the chain session:` of TIMPPS09a (private columns without a name, several addresses in a cell, owners written as names, the date order question, Swedish HubSpot exports) and the open point of its review (a Zoho file of users would become contacts).

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`)
- the commands of points 1 to 3 exit 0; `autobuild/kpi.json` has passing KIMP1a and K6, `docs/KPI_LOG.md` one TIMPPS10 row of each
- the four documents have the sections and the line above, no line of another track is removed
- over the whole track, only its own files were changed, and no file was deleted
- `node tools/checks/report.mjs` exits 0

## Out of scope

- Repairs; the merge of `main`; the pull request (the track session).
