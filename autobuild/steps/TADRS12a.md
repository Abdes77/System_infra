# TADRS12a · [free] The alert that our pace at a platform nears its end

## Outcome

Staff get one warning for a platform when our own requests used, over 50 minutes, 80 % of what requests without `safety` may use, so that a higher limit is asked for before tenants wait.

## Read

- **The work of the first attempt is in the working tree** (uncommitted; `apart`, `free`, `scope` and `types` were green). Judge it against this brief; what is missing is the lifecycle test under "Owns". Its report stands too: bring it up to date, first line `STATUS: DONE`.
- `autobuild/steps/TADR-common.md`; `C req Q41.2213 Q41.2214`; `docs/HOWTO.md` "Add an alert rule" (`grep -n`)
- `packages/server-admin/src/fleet/ads-rules.ts`, its test, `packages/server-admin/src/fleet/alert-rules.ts` (the list), `packages/server-admin/test/fleet/alert-rules.test.ts` (the exact list), `packages/server-admin/src/fleet/locales/en.json`
- `packages/server/src/advertising/transport/pacing.ts` lines 20 to 50; `packages/db/migrations/platform/4100_ads_pace.sql` (table `ads_pace`, the clean-up in `ads_pace_take`)

## Owns

- `packages/server-admin/src/fleet/ads-capacity-rules.ts`, `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`
- `packages/server-admin/src/fleet/alert-rules.ts`, `packages/server-admin/test/fleet/alert-rules.test.ts`, `packages/server-admin/src/fleet/locales/en.json` (one entry each)
- `packages/server-admin/test/lifecycle/alert-rules.test.ts` (only the number of rules the fleet tick runs, 28 to 29, and the list of rules in the comment above it)
- `docs/RUNBOOK.md`

## Interfaces and what is settled

- `ADS_PACE_NEAR_RULE`: code `ads_pace_near`, `warning`, `subjectKind: 'platform'`, every 300 s, key `ads_pace_near:<platform>`, `subjectId` null, params `platform` (the five), `percent` (of our whole rate, rounded down) and `tenantRequests` (requests counted). No tenant is in it.
- **The window**: the 50 full minutes that end with the minute of `ctx.now` before the present one; rows of `platform.ads_pace` with bucket `app` and `window_start` in it; the condition is true from `used >= 0.64 × ADS_APP_RATE[platform] × 3,000`: Google and TikTok 15,360, Meta 38,400, Microsoft and LinkedIn 9,600. Compared in whole numbers (`used × 100 >= 64 × rate × 3,000`).
- **It is our own pace, not the platform's daily limit** (TADO's `ads_quota_near`); the text says so, and what staff do: look which platform, ask it for more, raise `ADS_APP_RATE` by a commit; until then changes and pauses go first and readings come later.
- `ADS_APP_RATE` comes from `@erp/server`, which exports it since TADRS06a; no number is written a second time. `importers.test.ts` must stay green.
- In `FLEET_RULES` it stands directly before `ADS_WRONG_ACCOUNT_RULE`, whose test asks for the last place. TADRS09 and TADRS12b add two more rules to the same file.
- One statement, by the primary key (`platform = any(…)`, `bucket = 'app'`, a range of `window_start`): at most 3,000 rows a platform. The other test files write buckets with a prefix; your test uses a year of its own for its clock, as `ads-rules.test.ts` does, and removes only its own rows.

## Done when

- `ads-capacity-rules.test.ts`: for each platform one request below, at and above the threshold; minutes just outside both ends; the present minute not counted; another bucket and a prefixed one not counted; two platforms, two alerts; it resolves; the text has no unfilled placeholder; one mail; the plan of the statement uses the primary key
- `packages/server-admin/test/fleet/alert-rules.test.ts` has the added entry and its number of rules one higher (17 to 18), the lifecycle test its number one higher (28 to 29) and the rule's name in the comment; nothing else in either changed; `docs/RUNBOOK.md` has its line in the list of alerts
- `C apart packages/server-admin/test/fleet packages/server/test/advertising/transport/importers.test.ts`, `C free`, `C scope TADRS12a` pass; the run of the packages (`C start TADRS12a packages`; TADR-common, section 3) ended with exit 0
- the report has `Packages: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`

## Out of scope

- `ads_capacity_near` (TADRS12b, needs `ads_routes`), `ads_money_unconfirmed` (TADRS09).
