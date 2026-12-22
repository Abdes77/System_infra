# TADAS12b · A fresh text on request

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1426, Q41.1424. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1426 Q41.1424`
- Independent of (may be built beside; contract file, section 7): TADAS13.

## Outcome

A rule can ask for a new text for a tired ad; the old one runs until the platform has approved the new one.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/{causes,stages,texts,launch,again}.ts; packages/ads/src/diff.ts (a replaced ad);
  packages/server/src/advertising/sync/structure.ts (review state in the mirror)
- autobuild/specs/TADP/SPEC.md, Q41.1319

## Owns

- packages/server/src/advertising/refresh-port.ts, packages/server/src/advertising/planner/refresh.ts, its registration in
  packages/server/src/advertising/jobs.ts
- packages/server/test/advertising/planner/refresh.test.ts, packages/server/test/advertising/refresh-port.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**. The text of the port when TADP brought it.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `refresh-port.ts` is the block of Q41.1426, word for word (TADP is in `main`: take its file, change nothing).
- `refreshAd` looks the four keys up in this tenant's running version (an unknown one: `open_already` and nothing else), adds
  the cause `refresh`, or answers `open_already` when `refreshed` holds that ad for one of the last 14 days. Two calls at once:
  one is `asked`.
- The run: one `writeGroupTexts` with the old text in `earlier`; a version in which the same ad key holds the new text and all
  else is equal; launch; cause `swap` after 24 hours, which launches the same version again without the AI until no replaced ad
  runs, at most 14 times, then `plan_waiting`.
- Refused or not valid: the old ad stays, noted, no second try within the 14 days.

## Done when

- `refresh.test.ts` on the simulated platform: new ad approved after 1 and after 3 days; never approved (14 swaps, alarm, the
  old ad still runs); refused; asked twice; the ad's campaign gone meanwhile; at no moment no active ad in the group
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/refresh.test.ts packages/server/test/advertising/refresh-port.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `pnpm test packages/server/test/advertising`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS12b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- When a text is tired (TADP). Two texts against each other (TADX).

## Review

By an agent that did not see the work, on Opus at high effort. Can the group be without an active ad? Can a refresh change
anything but one text? A reviewer does not run the full `pnpm verify`.
