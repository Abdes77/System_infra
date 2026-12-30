STATUS: DONE

# TADSS05d: alarms

Verify: exit 0 in 5348 s (3845 test files, 174294 tests)

## Done when

- **Both lists live together**: `packages/db/test/ads-alarm-codes.test.ts`, 6 tests, green. Each of our 37 codes is taken under `all` and under one of the six platforms (every platform has some), each of TADY's six under `stripe`; `refund_failed` under `meta` and `pause_failed` under `stripe` are refused, and so is every code of ours under `stripe` and every one of TADY's under `all`. The last text of both checks is read from the files in the order `migrate` applies them; with the text of 4173 planted behind ours, or one line that names `wrong_account` alone, the reading differs. The planting is in memory, so that no test database gets the file.
- **TADY's own tests pass unchanged**: `packages/db/test/ads-pace.test.ts` and `packages/server/test/advertising/funds/alarms.test.ts`, green.
- **`account_malformed`, `booking_late`, `refund_left`, `fees_unread` accepted**: in the same loop. **`ads_wrong_account` opens and closes as in TADH's test**: `ads-rules.test.ts`, its five cases unchanged, one more.
- **Every code and `all` accepted, another refused, twice in a day counts 2**: `ads-alarm-codes.test.ts`. **Both `db:migrate` commands twice**: applied once, then "0 file(s) applied" each. **`pnpm check:migrations`**: "migrations ok: 302 migration files".
- **`alarm.test.ts`**: 25 tests, green: the count fails or throws at once, the listener throws (an error, one whose name is a text, a bare text), no text of a platform in any line, attack case A9-4.
- **`pnpm test packages/db`**: exit 0, 236 files, 5677 tests.
- **`tads-checks.mjs tests`** with the four paths of the brief: exit 0, 22 files, 274 tests.
- **`node autobuild/steps/phases.mjs`**: typecheck, lint and check exit 0. **`scope`**, **`attacks --step TADSS05d`**, **`needs tadk tadh`**: ok.
- **`pnpm kpi:k1 --gate`**: "0 leaks (5022 cases, 0 failed; tenant tables covered 177 of 177; ...)". After it only two test files, documents and the count baseline changed.

Also run, all node projects, green: `packages/server/test/advertising`, `packages/server-admin/test/fleet`, `trials/lock-order.test.ts` and the two files of `packages/db` (128 files, 6368 tests); `packages/server/test/isolation/{definer-temp-types,platform-api,advertising-transport,whole}.test.ts`, `packages/server-admin/test/{export-delete,restore/outside.test.ts}`.

Rule 14: no search; the alarm, its list and its count are specific to this platform. Used from the repository: `ads_alarm_note`, `scrubError`, the pattern of `fundsAlarm`.

Provides: `adsAlarm(code: AdsAlarmCode, at: AdsAlarmAt): Promise<void>`, `setAdsAlarm(listener: ((alarm: AdsAlarm) => void | Promise<void>) | null): void`, types `AdsAlarm`, `AdsAlarmAt`, `errorName(error)` (`core/alarm.ts`); `noteMistake(where, at, error?): Promise<void>` and `mistakeLine(where, at, error?): void` (`core/mistake.ts`); `ClaimCheckError.at: AdsAlarmAt` (`changes/checks.ts`); `ADS_ALARM_CODES`, `AdsAlarmCode` of `@erp/db`

- **For TADSS15c**: the claim's catch raises `await adsAlarm('our_mistake', error.at)` for a `ClaimCheckError`, after the transaction that writes `error.hold`. `askChecks` writes the line `ads.our_mistake` and counts nothing. `checks.test.ts` shows it, with the count.
- `readBalance`, `needsOf`, `platformStatesOf` and `holdsLeadTask` now raise an alarm for a mistake: never call them inside a transaction. `capUnitsConfirmed` may be asked there, as TADSS13b plans.
- `adsAlarm` waits for its listener and sets it no time limit: TADM's listener must end by itself.

Deviations:

- **A mistake of ours is two lines** (`ads.our_mistake` with the place and the class of the error, then `ads.alarm`) and one count. `adsAlarm` carries ids alone, so the place would be lost without the first.
- **Two mistakes are a line and not counted**: `cap_units` (asked inside the claim's transaction, of no tenant) and `need_link` (no tenant is known there). `ads_alarm_note` counts nothing without a tenant.
- **`fleet/ads-rules.ts` compiles unchanged, but I changed it**: its list of platforms has `all` too, and `alert-rules.test.ts`, which writes that list out, has the same one value more. `adsAlarm` may leave the platform out; a `wrong_account` under `all` would then not fit the rule's params, and the rule would throw for every tenant. The type of `adsAlarm` does not force a platform for this code.
- `adsAlarm` checks the tenant, the platform, the account and the change like `ref`: what is no id is left out and named in `bad_ref`. Without a tenant's uuid it writes the line and stops, so neither count nor listener. A platform it does not know, `stripe` too, is counted under `all`.
- The new checks are added under a second name, validated, the old ones dropped, then renamed to the old names, as in TADSS04b.
- In `lock-order.test.ts` the rows of `ads_due`, `ads_exposure`, `ads_failures` and `ads_routes` went into the case "a deletion that waits for the tenant holds no other row of it", which looks at every table that names a tenant.
- Outside "Owns": the schema mirror of the two checks, a section in `docs/ARCHITECTURE.md`, three lines in `docs/DECISIONS.md`.

Count baseline: written for the four files whose tests are new or more (`ads-alarm-codes`, `alarm`, `needs`, `ads-rules`); no name of them is gone. Seen and left alone: the baseline lacks files that came with `main` (42 of them in the folders I ran, 40 below `advertising/funds/`), and `accounts/rows.test.ts` has random ids in two test names.

Skipped: none
