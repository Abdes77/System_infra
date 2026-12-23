# TADCS07 · Platform side: the switch, the lists, the feature key

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1702, Q41.1722, Q41.1723, Q41.1724. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1702 Q41.1722
  Q41.1723 Q41.1724`

## Outcome

Results can be switched off for one tenant by a feature key and for all by one staff command, the due list and the alarms know
this track, and the copied wire types give way to TADS's own file.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.19` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1702, Q41.1722, Q41.1723, Q41.1724
- docs/HOWTO.md: "Add a migration", "How to add a definer function", "Add an alert rule", and how a feature key is added
- the newest migration in `main` that rewrites the check of `ads_due.kind` and of `ads_alarms.code` (TADCS01 names them);
  `packages/db/src/{ads-lists,platform-api,contract}.ts`
- `tools/ads/platform-switch.mjs`, `packages/server-admin/src/advertising/switch.ts` and their test;
  `packages/server/src/advertising/wire.ts`

## Owns

- `packages/db/migrations/platform/4161_ads_results.sql`
- `packages/db/src/platform-api.ts`
- `packages/db/src/contract.ts`
- `packages/db/src/ads-lists.ts`
- `packages/db/test/ads-results-platform.test.ts`
- `packages/db/test/client-role.extras.json`
- `packages/config/src/features.ts`
- `packages/server/test/isolation-inputs/platform-api.ts`
- `packages/server-admin/src/advertising/switch.ts`
- `packages/server-admin/src/fleet/*.ts`
- `packages/server-admin/test/fleet/*.ts`
- `tools/ads/platform-switch.mjs`
- `tools/test/ads-results-switch.test.ts`
- `packages/server/src/advertising/results/*.ts`
- `packages/server/test/advertising/results/switch.test.ts`
- `packages/server/test/advertising/results/wire-shape.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `4161`: `ads_platforms.results_off_at`; `platform_api.ads_results_off(platform)` → boolean, the row `all` counted in;
  `ads_due.kind` also `results` and `results_scan`; the alarm codes `results_unbound`, `results_gap`, `results_target`,
  `results_wrong_account`, `results_refused`; `platform.ads_results_settings` (one row, `id = 1`: `bid_min_sent` 30, 1 to 1,000;
  `bid_min_share` 80, 0 to 100; `version`, `set_by`), read by the client role through `platform_api.ads_results_settings()`,
  written by the admin role only. **The route kind `target` is not in this file** (TADS's `4119`).
- **Each closed list is taken from the newest migration in `main` and extended**: a fresh database runs the files by number, so
  the file with the highest number must hold every value of every track. New checks `not valid`, then `validate`, then drop the
  old. `ADS_DUE_KINDS` and `ADS_ALARM_CODES` get the same entries; their tests name every value.
- The table names no tenant: `RESTORE_OUTSIDE` and `tenants.delete` do not change.
- `features.ts`: `advertising.results`, starts off, one entry at the end, described as its neighbours are ("needs
  advertising.core; off unless granted").
- The tool: `--results-off [<platform>|all]` and `--results-on` in the form the merged tool has (command or option: follow it),
  with staff and reason, one transaction with its staff audit row; the logic in the importable function. **Nobody's advertising
  is stopped by it.**
- `packages/server/src/advertising/results/switch.ts`: `resultsOff(platform, now)`, kept in memory at most 30 seconds; the
  database not answering means **off**.
- `wire-shape.ts` becomes a re-export of `../wire.ts` plus `ResultPlatform` and `ResultKind`; its test follows.
  `defineAlertRule` for `results_wrong_account`.

## Done when

- both migrate commands twice without a change, on a database made anew too; every value of every other track is still accepted
  (the test names them all)
- `switch.test.ts`: one platform, all, on again, older than 30 seconds, the database down
- `ads-results-switch.test.ts` in a scratch database: each form, its audit row, repetition, an unknown staff user
- the client role reads the settings and cannot write them; the isolation input for the new functions is there
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `pnpm db:migrate`, `node autobuild/steps/tadc-checks.mjs tests
  packages/db/test/ads-results-platform.test.ts tools/test/ads-results-switch.test.ts
  packages/server/test/advertising/results/switch.test.ts`, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS07`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS07` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report also
  has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- `results.setBidding` (TADCS14b); anything that asks the switch (TADCS10b, 12a).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the two rewritten lists value by value with every
migration of part 41 in `main`. Look for a way a stopped platform still sends, and a way this switch stops spending or leads. Do
not run the full `pnpm verify` (section 1).
