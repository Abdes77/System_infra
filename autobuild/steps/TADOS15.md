Mark: **after TADH, TADS, TADM**. Needs `platform.ads_platforms`, `ads_exposure` (TADS). Merged code wins over the names here and in
the spec (contract section 3).

# TADOS15 · Alert rules

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1933 Q41.1930 Q41.1931 Q41.1922`
- After: TADOS05, TADOS06, TADOS09, TADOS11

## Outcome

Staff are told, with what to do, when a version ends, a quota is nearly used, a stop does not come through, the exposure is near its
ceiling or the overview is old.

## Read

- `autobuild/steps/TADO-contract.md`
- `docs/HOWTO.md` "Add an alert rule"
- `packages/server-admin/src/fleet/alert-rules.ts`, `alerts.ts` (`defineAlertRule`), `fleet/locales/en.json`
- `packages/server-admin/test/fleet/alert-rules.test.ts`
- `packages/server-admin/src/advertising/{stop-progress,versions}.ts`, `packages/server-admin/src/fleet/ads-quota.ts`

## Owns

- `packages/server-admin/src/fleet/ads-platform-rules.ts`
- `packages/server-admin/test/advertising/overview/alert-rules.test.ts`
- added lines: `alert-rules.ts`, `fleet/locales/en.json`, the lists of rules in `packages/server-admin/test/fleet/**`

## Do not change

- TADH's, TADS's, TADM's and TADI's rules; the list of alarm codes.

## Interfaces and what is settled

- The seven codes, severities and limits of Q41.1933, subject `platform`, platform tables only. `ads_stop_slow` keeps `confirmed`
  and since when in its own row of `job_cursors`, is judged while the pass is off, and gives the numbers of `Pausing`.
- The text of `ads_quota_near` says that we count requests and that it is a lower bound. The limit it compares with: contract
  section 2, "One number with TADR"; TADR's own rule `ads_pace_near` is another number.

## Done when

- each rule opens at its limit, not one unit before, and closes; 90, 31, 30 and 0 days and past the end; both reasons of
  `ads_quota_near`; each of the three reasons of `ads_stop_slow`
- a stop that stands still opens `ads_stop_slow` though watches fall due all the time
- `ads_overview_stale` stays quiet while the pass is off and for 90 minutes after it is on again
- every text says what to do and names no tenant
- `pnpm test packages/server-admin/test/fleet` passes
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS15`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- Alerts of other tracks; the runbook (TADOS19).

## Review

By an agent that did not see the work, on Opus at high. Which state that needs a person opens no alert, and which alert never
closes? No full `pnpm verify` unless you changed product code.
