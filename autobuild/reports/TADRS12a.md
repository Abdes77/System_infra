STATUS: BLOCKED

The alert `ads_pace_near` is built (`packages/server-admin/src/fleet/ads-capacity-rules.ts`), stands directly before `ADS_WRONG_ACCOUNT_RULE` in `FLEET_RULES`, and has its text and its RUNBOOK line.

## Blocked: the brief lacks a file under "Owns"

- File: `packages/server-admin/test/lifecycle/alert-rules.test.ts`, line 461: `expect(report?.units).toBe(28);`. The run of the packages is red in this one test of ours (`deletion_due: a queued automatic deletion within 7 days, through the fleet tick`).
- Cause: `ads_pace_near` is one more rule in `FLEET_RULES`, and the default `rules` part of the fleet tick runs it too, so `units` is 29. It is the same kind of count as the 17 to 18 in `packages/server-admin/test/fleet/alert-rules.test.ts`.
- Need: the brief must own this file, for the count (28 to 29) and for the list of rules in the comment above it (the lines before `const rules = defaultFleetParts()...`). The file is not edited here.
- The work of the step is complete and kept in the working tree for the replan.

## Done when

- `ads-capacity-rules.test.ts` (11 tests, all pass): each of the five platforms one request below, at and above the threshold; minutes just outside both ends and the present minute not counted; another bucket and a prefixed one not counted; two platforms, two alerts; it resolves; the text has no unfilled placeholder; one mail for each alert and none on the next look; the plan of the statement uses `ads_pace_pkey`.
- `alert-rules.test.ts` has the added entry (and the count of evaluated rules, see Deviations); `docs/RUNBOOK.md` has its line in the list of alerts.
- `node autobuild/steps/tadr-checks.mjs apart packages/server-admin/test/fleet packages/server/test/advertising/transport/importers.test.ts`: exit 0, 21 files and 242 tests passed, `tadr-checks apart: ok`.
- `... free`: `tadr-checks free: ok`. `... scope TADRS12a`: `tadr-checks scope: ok`. `... types`: `tadr-checks types: ok`.
- The run of the packages (`node autobuild/steps/tadr-checks.mjs start TADRS12a packages`): NOT met. It ran red in the one test named above. No new run is started.

Rule 14: nothing generic in this step

Provides: `ADS_PACE_NEAR_RULE: AlertRule` and `ADS_PACE_USED_SQL: string` from `packages/server-admin/src/fleet/ads-capacity-rules.ts`; params `{ platform: 'tiktok'|'google'|'microsoft'|'linkedin'|'meta', percent: count, tenantRequests: count }`, key `ads_pace_near:<platform>`.

Deviations: `alert-rules.test.ts` also has `units: 17` changed to 18 (the rules part evaluates one rule more; "nothing else changed" could not hold with it). The mail-and-resolve test stores its alerts under a rule code and keys of its own, so that another test file's run of all fleet rules cannot resolve them. The plan test switches sequential scans off for its one transaction, because the table is nearly empty there.

For the screens: to staff, the warning "Our pace at <platform> is nearing its end" with the percent and the requests counted, in the list of alerts (the existing reading of `platform.alerts` and `alertText`); no new procedure.

Skipped: none.
