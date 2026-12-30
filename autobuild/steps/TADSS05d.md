# TADSS05d · Alarms

- Mark: needs TADH. Exactly: migration `4100_ads_pace.sql` (`platform.ads_alarms`, its two checks), `platform_api.ads_alarm_note`,
  `AdsPlatformKey` and `AdsAlarmCode` of `@erp/db`, `packages/server-admin/src/fleet/ads-rules.ts`. Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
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

- packages/db/migrations/platform/4177_ads_alarm_codes.sql (no longer 4118: see "From the real code of TADY")
- packages/server/src/advertising/core/alarm.ts
- packages/server/test/advertising/alarm.test.ts
- packages/db/src/contract.ts and platform-api.ts: `AdsAlarmCode`; the platform type of our own methods becomes `AdsPlatformKey`
- packages/db/test/ads-alarm-codes.test.ts, src/ads-lists.ts

## Do not change

- 4100, 4101, 4173 (TADY). The function `ads_alarm_note` keeps its signature **and its body**: 4173 replaced it (under `stripe` alone the tenant may be null and is counted under the nil id), and an older text of it would undo that.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `4177` replaces the check `ads_alarms_code_check` by one with the 17 codes of Q41.1183 (`wrong_account` among them) and the five
  that TADP and TADA will raise: `rule_note`, `rule_last_ad`, `brief_incomplete`, `plan_invalid`, `plan_waiting` (NOTES section 8),
  `budget_unreadable` (TADSS14b) and `change_stuck` (TADSS16b), and the nine of TADI: `scope_lost`, `leads_unbound`,
  `leads_waiting`, `leads_behind`, `leads_no_access`, `leads_maybe_lost`, `lead_missing`, `lead_unreadable`, `lead_foreign`. Values
  only, no behaviour, a DECISIONS line. The list is the constant `ADS_ALARM_CODES` in `packages/db/src/ads-lists.ts` (TADSS05a), and
  a test compares it with the check in the database; `AdsAlarmCode` is its type. The platform check gets `all`, for the codes that
  have no single platform (`ceiling`, `exposure`). Add the new checks `not valid`, then `validate`, then drop the old: additive for
  the migration check (`pnpm check:migrations`).
- `adsAlarm(code, { tenantId, platform?, accountId?, changeId?, ref? }): Promise<void>` (`ref: { scope?, form? }`, ids only: each a
  uuid or 1 to 64 characters of `A-Za-z0-9_-`, anything else is left out and logged as `bad_ref`) never throws and never fails its
  caller: one line `ads.alarm` with ids and code, `ads_alarm_note(platform ?? 'all', …)`, then the listener. `setAdsAlarm(listener |
  null)`; a listener that throws is logged by its code. Never called inside a transaction: a caller collects its alarms and raises
  them after the commit.
- **`wrong_account` that came from the door is already counted by the door**: core/outcome (TADSS10b) must not count it again;
  `adsAlarm` documents that.
- How often is the caller's: `exposure` is raised only when no other row of the tenant has waited for it since the UTC day began
  (Q41.1136, TADSS15c asks the journal).

**From the finished steps (23 December 2026, chain C):**

- `packages/server/test/isolation/definer-temp-types.test.ts` runs before the full verify too, and `pnpm kpi:k1 --gate` once at the end (docs/HOWTO.md, a new definer function): in TADSS05b a missing argument type showed only there. A new argument type gets its line in every type table of the isolation tests; typecheck does not cover test files.

**Replan of 25 December 2026** (it wins over the lines above):

- Three codes more, for steps of this replan: `account_malformed` (TADSS13: the kernel stops the whole tenant for one account it cannot
  compute; TADK point 12), `booking_late` and `refund_left` (TADSS22c) and `fees_unread` (TADSS22d).
- `AdsAlarmCode` stands in `packages/db/src/contract.ts` of `main` as the one text `wrong_account`; it becomes the type of
  `ADS_ALARM_CODES`, exported where TADH exports it, and `packages/server-admin/src/fleet/ads-rules.ts` compiles unchanged. The definer
  function is asked with `all` too: the type of its first argument in `contract.ts` widens to `AdsPlatformKey | 'all'`.
- **From the review of the merge** (25 December 2026): `main`'s test of the lock order while a tenant is deleted has no rows in our four platform tables: add them.
- **From 07d:** `core/mistake.ts` writes `our_mistake` as a log line only, because `adsAlarm` did not exist: route it through `adsAlarm` here, counted once, with a test.

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- `main` contradicts nothing here (the number is 4177 since 30 December 2026, below): `AdsAlarmCode` is still the one text (`packages/db/src/contract.ts`, about line 1257), 4100 and `fleet/ads-rules.ts` are unchanged.
- The test of the lock order is `packages/server-admin/test/trials/lock-order.test.ts`. The rows of our four platform tables (`ads_due`, `ads_exposure`, `ads_failures`, `ads_routes`) go into its first group, "two staff transactions on one tenant". Its last group fails beside another test run (TADS-F14 in autobuild/FINDINGS.md): run the file alone before you
  judge a red.
- `adsAlarm` takes the place of `noteMistake` in the files that import `core/mistake.ts`. `claim_check` is noted inside the claim's transaction, where `adsAlarm` may not be called: it is raised from the claim's catch (TADSS07d, "For later steps").

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- **The number is 4177.** TADY's `4173_ads_funds_alarms.sql` drops and writes anew both checks of `platform.ads_alarms`, with `wrong_account` alone for the advertising platforms. In a new database it runs after 4118, and every code of ours would be refused; in one that has it already, 4118 would come last and take away TADY's. 4177 is last in both.
- 4177 starts from the two checks as 4173 left them (TADY is in `main` since 30 December 2026; compared with its text, nothing differs) and holds **both** lists. Platforms: the six, `all`, and `stripe`. Codes: under `stripe` exactly `invoice_mismatch`, `paid_without_money`, `refund_failed`, `dispute`, `fee_missing`, `share_open`; under every other platform exactly ours; the form of 4173 (`case when platform = 'stripe' then … else … end`).
- `ADS_ALARM_CODES` holds our list alone. TADY's type `AdsFundsAlarmCode` and the second form of `ads_alarm_note` in `contract.ts` and `platform-api.ts` stay as they are. A tenant is null only under `stripe`: `adsAlarm` without a tenant is refused as before.
- `adsAlarm` never writes under `stripe`: the money's alarms are `fundsAlarm`'s and are counted there. TADY's listener (`setFundsAlarm`) is not touched.

## Done when

- **both lists live together**: `ads-alarm-codes.test.ts` accepts each code under its own platforms and refuses it under the other (`refund_failed` under `meta`, `pause_failed` under `stripe`), and reads the last definition of both checks from the files in the order of their numbers: planted, a file after ours that names `wrong_account` alone turns it red. TADY's own tests of the alarms (`packages/db/test/ads-pace.test.ts`, `packages/server/test/advertising/funds/alarms.test.ts`) pass unchanged
- `account_malformed`, `booking_late`, `refund_left` and `fees_unread` are accepted; `ads_wrong_account` still opens and closes as in TADH's test
- `ads-alarm-codes.test.ts`: every code of the spec and `all` accepted, another refused, twice in a day counts 2; both `db:migrate`
  commands twice
- `alarm.test.ts`: database down, listener throwing, no text of a platform in the line
- `pnpm test packages/db packages/server-admin/test/fleet packages/server/test/isolation/client-functions.test.ts` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/alarm.test.ts
  packages/db/test/ads-alarm-codes.test.ts packages/server-admin/test/fleet packages/server/test/isolation/client-functions.test.ts`
  passes, and so do the other commands of the plan for this step: `pnpm db:migrate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS05d` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Alert rules for the new codes (TADSS24a); who raises them.

## Review

By an agent that did not see the work, on Opus at high effort. That TADH's own alarm works as before, and that no caller can be
failed by an alarm. A reviewer does not run the full `pnpm verify` (contract section 1).
