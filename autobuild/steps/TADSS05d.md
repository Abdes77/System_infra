# TADSS05d · Alarms

- Mark: needs TADH. Exactly: migration `4100_ads_pace.sql` (`platform.ads_alarms`, its two checks), `platform_api.ads_alarm_note`,
  `AdsPlatformKey` and `AdsAlarmCode` of `@erp/db`, `packages/server-admin/src/fleet/ads-rules.ts`. Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Beside: one step at a time, unless the chain session decides otherwise.
- Requirements: Q41.1117, Q41.1183. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117 Q41.1183`

## Outcome

Every condition a person must hear of has a code, is counted per tenant and day, is written to the log with ids only, and reaches a
listener TADM will set.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/platform/4100_ads_pace.sql: `ads_alarms` and `ads_alarm_note`; packages/server-admin/src/fleet/ads-rules.ts
  and its test
- docs/HOWTO.md: "How to add a definer function" (5), "Add an alert rule"

## Owns

- packages/db/migrations/platform/4118_ads_alarm_codes.sql
- packages/server/src/advertising/core/alarm.ts
- packages/server/test/advertising/alarm.test.ts
- packages/db/src/contract.ts and platform-api.ts: `AdsAlarmCode`; the platform type of our own methods becomes `AdsPlatformKey`
- packages/db/test/ads-alarm-codes.test.ts

## Do not change

- 4100, 4101. The function `ads_alarm_note` keeps its signature; it is replaced only if its body must change.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `4118` replaces the check `ads_alarms_code_check` by one with the 17 codes of Q41.1183 (`wrong_account` among them); no code
  outside the spec's list. The platform check gets `all`, for the codes that have no single platform (`ceiling`, `exposure`). Add
  the new checks `not valid`, then `validate`, then drop the old: additive for the migration check (`pnpm check:migrations`).
- `adsAlarm(code, { tenantId, platform?, accountId?, changeId? }): Promise<void>` never throws and never fails its caller: one line
  `ads.alarm` with ids and code, `ads_alarm_note(platform ?? 'all', …)`, then the listener. `setAdsAlarm(listener | null)`; a
  listener that throws is logged by its code. Never called inside a transaction: a caller collects its alarms and raises them after
  the commit.
- **`wrong_account` that came from the door is already counted by the door**: core/outcome (TADSS10b) must not count it again;
  `adsAlarm` documents that.
- How often is the caller's: `exposure` is raised only when no other row of the tenant has waited for it since the UTC day began
  (Q41.1136, TADSS15c asks the journal).

## Done when

- `ads-alarm-codes.test.ts`: every code of the spec and `all` accepted, another refused, twice in a day counts 2; both `db:migrate`
  commands twice
- `alarm.test.ts`: database down, listener throwing, no text of a platform in the line
- `pnpm test packages/db packages/server-admin/test/fleet`, `pnpm kpi:k1 --gate` pass
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/alarm.test.ts
  packages/db/test/ads-alarm-codes.test.ts packages/server-admin/test/fleet` passes, and so do the other commands of the plan for
  this step: `pnpm db:migrate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS05d` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Alert rules for the new codes (TADSS24a); who raises them.

## Review

By an agent that did not see the work, on Opus at high effort. That TADH's own alarm works as before, and that no caller can be
failed by an alarm. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS05d | second look at the wider check of `platform.ads_alarms` and `adsAlarm` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS05d'` |
```
