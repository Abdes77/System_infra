# TADAS00 · The free half together

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: It joins what the free steps already proved.
- Requirements: Q41.1401, Q41.1404, Q41.1432. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1404 Q41.1432`
- Independent of (may be built beside; contract file, section 7): none.

## Outcome

What could be built without the missing tracks works together on the database for every invented business, is proven for
isolation, and is written down, so that another session can go on from the documents alone.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- the reports by one command: `grep -nE -A8 "^[-*\` ]*(STATUS|Provides|Deviations|Changed after):" autobuild/reports/TADAS*.md`
- the head comments of packages/server/src/advertising/planner/*.ts; docs/ARCHITECTURE.md: the last sections, for the form
- "Interfaces and what is settled" of autobuild/steps/TADAS{04d,05,08,09b,10d}.md

## Owns

- packages/server/test/advertising/planner/free-half.test.ts; files of the free steps, to mend a seam at its cause
- docs/ARCHITECTURE.md: a new last section `## Advertising: the planner (track TADA)`: tables, who writes them, the life of a
  run, how facts are read, what waits

## Do not change

- packages/server/test/advertising/planner/cases/**; briefs and plan: name what no longer fits under `Plan changes needed:`.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `free-half.test.ts`: for each of the 25 businesses a tenant with its facts, source, pages and entity in the database;
  `readBusiness` gives the case's facts back; the readers give the expected answers from the database as from the file; a run is
  opened, taken and carried through three stages with those answers in `work`, and ended. Two tenants with the same trade at
  once: neither's text appears in the other's.
- Split the 25 over several tests, so that each ends in under 5 s.
- Two functions that do the same become one.

## Done when

- `T` and `pnpm test packages/db` pass
- `pnpm kpi:k1 --gate` passes
- `node autobuild/steps/tada-checks.mjs clean` passes
- the report has `Plan changes needed:` (brief by brief, or none) and `Merge notes:` (each shared list we added to, and how to
  join it with TADS, TADH and TADW)
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/free-half.test.ts packages/server/test/advertising/planner`, `pnpm test packages/db`,
  `pnpm kpi:k1 --gate`, `node autobuild/steps/tada-checks.mjs clean`, `node autobuild/steps/tada-checks.mjs free`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS00` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Plan changes needed:`, `Merge notes:`

## Out of scope

- Merging `main`; anything that needs a missing track.

## Review

By an agent that did not see the work, on Opus at high effort. Read the free half as one piece for tenant isolation, and compare
three waiting briefs with what was built. A reviewer does not run the full `pnpm verify`.
