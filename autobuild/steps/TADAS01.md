# TADAS01 · Check what was merged

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1403, Q41.1409. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1403 Q41.1409`

## Outcome

It is known, name by name, what TADK, TADS and TADW really gave, where it differs from the waiting briefs, which of TADP, TADM
and TADI are in `main`, and that the two closed lists already hold what the planner needs.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/SPEC.md: "Where the track starts", "Beside this track", "Points of NOTES.md section 8";
  autobuild/specs/part-41/NOTES.md section 8, what was added after 22 December 2026
- "Interfaces and what is settled" and "Read" of every waiting brief (`ls autobuild/steps/TADAS*.md`; those marked `after`)
- exports and comments of packages/ads/src/index.ts, packages/ads-text/src/index.ts, packages/server/src/advertising/index.ts
  and the files the briefs name; packages/server/src/ai/ads-text/index.ts
- docs/ARCHITECTURE.md, the sections of TADK, TADS, TADW; `grep -n "names that differ" docs/DECISIONS.md`

## Owns

- docs/DECISIONS.md: "TADA: names that differ from the specs" (one line per difference)
- packages/db/test/ads-planner-lists.test.ts
- a shared list the merge broke, only to join both sides (packages/db/src/{tenant-tables,contract,platform-api}.ts, the counts
  in packages/db/test/tenant-tables.test.ts, test/client-role.extras.json,
  packages/server/test/isolation-inputs/platform-api.ts)

## Do not change

- Any brief or the plan: name the change under `Plan changes needed:`; the orchestrator replans.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- A small script in `.tmp/` (deleted after use) imports each module and prints which names of the briefs it lacks, with the
  signature of those that are there. Its output stands in the report.
- **To answer, each with file and line:** does `launchPlan` take an object, and does the difference mark `set_budget` changes so
  that `keepBudgets` can leave them out; does `savePlan` pass over `dates` of a campaign that goes on (Q41.1420); the exact
  shape of `previewPlan`'s answer, of `registerNeeds`, `adsAlarm`, `setAccountLimits`, `mirrorOf`; the rule "put wakes, begin
  takes, done moves later" of `ads_due`; how a schedule names its due tenants; which event tells that the budget came into force
  and that an account changed; the module of `adsNow`; how `packages/server/test/advertising/sim/` starts a world; which staff
  router and permission names stand; `askOnce` and `withoutContent` of the ad text (they use module variables of that file:
  TADAS08); the default of `countDaily`.
- Is `packages/server/src/advertising/{pace,refresh-port}.ts` in `main` (TADP), `advertising/managed/` (TADM),
  `advertising/leads/` (TADI)? Then say which steps change: TADAS07a and TADAS12b run their tests against the file that is
  there; TADAS06 connects the three of Q41.1409.
- **Q41.1403.** TADS's plan already puts all nine kinds of `ads_due` and the five alarm codes into its own migrations
  (`ADS_DUE_KINDS`, `ADS_ALARM_CODES` of packages/db/src/ads-lists.ts). `ads-planner-lists.test.ts` reads both checks from the
  catalog and asks for `decide`, `plan` and the five codes: then `4142` is left out (one DECISIONS line). One is missing: leave
  the test out and write the migration step under `Plan changes needed:` with the two full lists as they stand; it is a step of
  its own, on opus.
- A name is missing and nothing does the same thing: name it under `Missing:` with the steps it stops. Never write a
  replacement.

## Done when

- the report has `Names:`, `Differs:`, `Missing:`, `Plan changes needed:` (brief, old words, new words), `In main:`
- docs/DECISIONS.md has a line per difference
- `node autobuild/steps/tada-checks.mjs tests packages/db/test/ads-planner-lists.test.ts packages/db/test/tenant-tables.test.ts`
  passes
- `pnpm test packages/db packages/server/test/advertising` passes
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests packages/db/test/ads-planner-lists.test.ts
  packages/db/test/tenant-tables.test.ts`, `pnpm test packages/db packages/server/test/advertising`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS01` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Names:`, `Differs:`,
  `Missing:`, `Plan changes needed:`, `In main:`

## Out of scope

- Code.

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one marked "differs",
and each answer that money rests on (`launchPlan`, `setAccountLimits`, `dates`). A reviewer does not run the full `pnpm verify`.
