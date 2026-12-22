# TADPS01 · [after TADS] Check what was merged
Mark: after TADS. It needs TADS in `main` (with TADK and TADH), because it checks their merged names, shapes and rows against this
track's spec and briefs.

Requirements: Q41.1302, Q41.1309, Q41.1319. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1302 Q41.1309 Q41.1319`

## Outcome

Every name the waiting steps use is known to exist in the merged code, or its replacement is written down. The briefs that follow
can be corrected before anybody builds on a wrong name.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md: "Where the track starts", "Points of NOTES.md section 8", and Q41.1304 to Q41.1324 with `req`
- autobuild/specs/part-41/NOTES.md section 8 as it is in `origin/main`
- packages/ads/src/index.ts and the files it exports from; packages/server/src/advertising/{index,jobs}.ts,
  changes/{claim,journal,record}.ts, sync/{structure,figures}.ts, plans/, accounts/rows.ts
- packages/db/migrations/{tenant,platform}/41*.sql; packages/db/src/ads-lists.ts; packages/jobs/src/registry.ts
- every brief of a step after this one

## Owns

- docs/DECISIONS.md: "TADP: names that differ from the spec"
- a throw-away script, deleted after use
- packages/server/src/advertising/pace.ts, packages/server/src/advertising/refresh-port.ts and their tests: only if TADA was
  merged first (then its files win and ours are deleted)
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Product code, but for the merge repairs named under Owns.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Check by a script that imports each name and by reading each type, not by its spelling alone: `CAPABILITIES`, `changeKey`,
  `guardChanges`, `largestMovableDaily`, `AdsPlatform`, `Change`; `proposeChanges`, `setAccountLimits`, `figuresOf`, `mirrorOf`,
  `readWire`, `adsAlarm`, `adsNow`, `registerOutcomeFigures`; the claim, the journal's states and wait reasons, `record.ts`,
  `launchPlan`, `previewPlan`; `advertising.manage`; `due` of a schedule and `ads_due_put`, `ads_due_begin`, `ads_due_done`; the
  KAD2 tool and its histories.
- Read on TADS's branch on 22 December 2026 and to be confirmed: `4110` already has `ads_accounts.first_active_at` and `record.ts`
  sets it (TADSS03a, TADSS16); `ads_reads.kind` already allows `terms` (TADSS04); `ADS_DUE_KINDS` and `ADS_ALARM_CODES` already
  hold our entries (TADSS05a, TADSS05d); a due kind is run as "put wakes, begin takes, done moves later". What is there is not
  made again: Q41.1307 and Q41.1309 shrink.
- Which levels of figures a daily read stores (ad group, ad, keyword) and from which day on; which currency rate `ads_months`
  holds and how it is written; how a campaign tells its kind, its plan's goal and its target cost.
- A name differs: the merged code wins, with a line. Nothing does what a brief needs: the report says so under `Plan changes
  needed:` and, when a step cannot be built at all, the first line is `STATUS: BLOCKED`.
- Where `main` moved a shared list or the line for `@erp/ads-signals`, repair the merge only.

## Done when

- a table in the report: name, where it is, equal or different, which brief it changes
- `Plan changes needed:` lists for each later brief the exact lines to correct, or "none"
- the free half still passes with `main` merged in
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies
  packages/server/test/advertising/pace.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Plan changes needed:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS01` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Changing a brief: the orchestrator does it from the report.

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one the claim and the
job stand on. A reviewer does not run the full `pnpm verify` (contract section 1).
