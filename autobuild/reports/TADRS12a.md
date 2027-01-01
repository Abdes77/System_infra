STATUS: DONE

The alert `ads_pace_near` is built (`packages/server-admin/src/fleet/ads-capacity-rules.ts`), stands directly before `ADS_WRONG_ACCOUNT_RULE` in `FLEET_RULES`, and has its text and its RUNBOOK line. The first attempt was blocked only because the brief did not own the lifecycle test; it does now, and that test has its count (28 to 29) and the rule's name in the comment.

## Done when

- `ads-capacity-rules.test.ts` (11 tests, all pass): each of the five platforms one request below, at and above the threshold; minutes just outside both ends and the present minute not counted; another bucket and a prefixed one not counted; two platforms, two alerts; it resolves; the text has no unfilled placeholder; one mail for each alert and none on the next look; the plan of the statement uses `ads_pace_pkey`.
- `test/fleet/alert-rules.test.ts` has the added entry and 17 to 18; `test/lifecycle/alert-rules.test.ts` has 28 to 29 and the rule in the comment; `docs/RUNBOOK.md` has its line in the list of alerts.
- `node autobuild/steps/tadr-checks.mjs apart packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server/test/advertising/transport/importers.test.ts`: 22 files and 259 tests passed, `tadr-checks apart: ok`.
- `... free`: `tadr-checks free: ok`. `... scope TADRS12a`: `tadr-checks scope: ok`. `... types`: `tadr-checks types: ok`.
- The run of the packages (`node autobuild/steps/tadr-checks.mjs start TADRS12a packages`): started after this report; the session adds its result line. The run of the first attempt was red in the lifecycle test's count alone (1 of 11,063 tests), which is repaired.

Rule 14: nothing generic in this step

Provides: `ADS_PACE_NEAR_RULE: AlertRule` and `ADS_PACE_USED_SQL: string` from `packages/server-admin/src/fleet/ads-capacity-rules.ts`; params `{ platform: 'tiktok'|'google'|'microsoft'|'linkedin'|'meta', percent: count, tenantRequests: count }`, key `ads_pace_near:<platform>`.

For the screens: to staff, the warning "Our pace at <platform> is nearing its end" with the percent and the requests counted, in the list of alerts (the existing reading of `platform.alerts` and `alertText`); no new procedure.

Deviations: the mail-and-resolve test stores its alerts under a rule code and keys of its own, so that another test file's run of all fleet rules cannot resolve them. The plan test switches sequential scans off for its one transaction, because the table is nearly empty there.

Skipped: none.

Packages: exit 0
