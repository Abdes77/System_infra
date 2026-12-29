STATUS: DONE

# TS7BS16: the isolation cases of regions

`packages/server/test/isolation/regions.test.ts` holds 17 cases (6 before this step, 11 new). No case found a hole, so no source file and no migration changed. Also changed: docs/THREAT_MODEL.md (section "Regions (track TS7B)", rows RG-1 to RG-6) and four DECISIONS lines.

## Done when

1. `pnpm verify`, one full run to its end with nothing beside it, output in `.tmp/ts7b-verify.log`: 1629 files passed, 26 skipped; 66472 tests passed, 48 skipped.
Verify: exit 0 in 1529 s
   An earlier start of mine was stopped after about a minute and does not count: a file `.tmp/ts7b-verify.exit` left by an earlier step looked like its result, and I had begun taking a rule out beside it. The run above started from clean files after that, and nothing was changed during or after it but this report.
2. `pnpm test packages/server/test/isolation/regions.test.ts`: 1 file, 17 tests passed, 12.3 s. All 17 titles are written out as `regions: …` (KRG2: 12 asked).
3. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2565 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 227 of 227; tenant jobs covered 49 of 49)`. `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (18774 of 18774 matrix cases pass, 0 fail)`. The track's functions and `signup.regions` already had their entries in `isolation-inputs`.
4. `node tools/checks/frozen.mjs --reviewed`: exit 0, `53 frozen files match the manifest and are reviewed` (the repository is not shallow).
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Flaky: none

## Each case and the rule it was proven against

Each rule was taken out alone, the whole file run, and the rule put back (`git diff` shows no source file). SQL rules were taken out of the functions in the test database and in the scratch template, then restored from their own definition.

| Case (`regions: …`) | Design 5.4 | Taken out; the case then failed |
| --- | --- | --- |
| signup_set_region refuses … | 4 | 3110: the `REGION_CLOSED` condition; separately the `SIGNUP_PROVISIONED` condition |
| regions_open tells a client … | 6 | 3110: `r.open and` in `regions_open`; separately the closed grants (see note 1) |
| signup.regions names only open regions, signup.start … | 6 | procedures/signup.ts: the `regionsOffered` test of `start`; separately `na` added to the list of `regions` |
| getTenantDb of a na tenant throws … | 2 | tenant-db.ts `assertServedRegion`: the condition |
| withCrossRegion opens no database of the eu for a na process … (new) | 2 | region-scope.ts: the refusal of a regional client process; separately `insideCrossRegion` true for everybody while any scope is open |
| a na signup is provisioned in a na database … | 5 | workspace-host.ts: `hostingFor(serving)` made the control plane's; separately 3111 `v_region := v_signup.region` made `'eu'` |
| a sweep names no tenant … one whole cron run … | 3 | region-sweep.ts: `sweep_region_tenants` made `sweep_tenants`; queue.ts: `servedIds` in `localDispatchIds`; regions.ts: `regionCursor` without its suffix; 3110: the region condition of `sweep_region_tenants` |
| every procedure … na tenant in the eu app / … eu tenant in the na app (2, new) | 1 | middleware/host.ts: `if (refusedHere(ref)) return fail(…)`; also guard.ts: `refusedHere` always false |
| every host route and sign-in route … (2, new) | 1 | the same line; separately the line for the hostname's own tenant behind a preview name |
| every portal procedure and route … (2, new) | 1 | portal/host.ts: `|| refusedHere(ref)` |
| a support hand-off … (new) | brief 2 | the line of host.ts; separately handoff.ts: `handoff.tenantId !== tenant.id` together with the membership test behind it (see note 2) |
| a member's hand-off … (new) | brief 2 | the line of host.ts; separately auth/handoff.ts: `if (features.includes(FEATURE_SIGNIN_POLICY)) return null` |
| an invitation to a na tenant … (new) | none | the line of host.ts; separately auth/instance.ts: the test that the invitation is of the host's tenant |
| a signed delivery to every open webhook … (new) | brief 2 | tenant-db.ts `assertServedRegion`; separately app.ts: the `wrongRegionRefusal` line of `onError` (then 500) |

Design 5.4 case 2 also asks for the test that guards `withCrossRegion`: with the name added to regions/offered.ts, `cross-region-callers.test.ts` fails and names that file.

Notes:
1. The case on `regions_open` did not notice two single grants at first. `grant select on platform.regions` alone changes nothing, because `erp_client` has no usage on the schema; with usage added the case fails. `serving_region` called with execute and usage still failed at the table it reads, so the case now asks for that grant by name, and fails when it is given.
2. For the support hand-off only the two tests together were taken out, so I did not prove that each one alone is needed.
3. Requests are compared with an unknown host's answer and may ask one thing of any database: the lookup of the hostname. With the guard out, many procedures still answer 404 (the pool guard, a feature that is off). With the comparison of the answers also taken out, all nine cases that rest on `refusedHere` still failed on the statements alone.
4. The lists come from the contracts, the mounted routers and `AUTH_ALLOWED`. Each direction ends with the same session served in its own region.

## What the named reviews left open

- TS7BS02, a fit but wrong `APP_REGION`: hosts and pools are now refused. A project that names the wrong region and holds that region's settings is not detected: RG-5, residual.
- TS7BS02, the job worker with an unfit value: closed by the review of TS7BS04 (`runSchedules` throws before it claims) and by TS7BS13 (no database is served).
- TS7BS02, `openQueue` without an id means `main`: unchanged; every caller passes an id. Readiness without a dispatch URL: by design, a RUNBOOK matter.
- TS7BS03, sign-in options and `tenants.handoff` on the platform address: closed by TS7BS03b, now attacked here. Open webhooks: closed by TS7BS12, now attacked here with valid signatures.
- TS7BS03b, a policy stored between the check and the session: accepted, the same 60 seconds as in one region. The removed founder: track T12D.
- TS7BS04, a schedule is claimed before its tenants are read: unchanged, as before the track; RG-4, residual. Loops over databases: closed by TS7BS13, in the cron case here.
- TS7BS09, a database that closes between the check and `provision_tenant`: closed by TS7BS12 (`tenants.create` deletes its own unprovisioned signup).
- TS7BS12, `assertSafeDbRole('client')` opened every URL: closed by TS7BS13; no case here for it, `packages/db/test/regions/role-safety.test.ts` has it.
- TS7BS13, one broken credential makes a whole region's list fall back: not decided here, since it opens no other region. Its review names TS7BS16b or TS7BS19.
- TS7BS13, an unreadable list lets the dispatcher use every URL its environment names: accepted by that brief; RG-4, residual. A dispatch URL without a registry row is left out without a line: see "For docs".

Ways without a case in this file: the platform's Stripe webhook (it writes platform rows; a regional process making a workspace is refused in `provision.test.ts`), the OAuth callback on the platform address (it reads the state row and redirects; its finish is a host route and is covered), tenants of `ca` (`host-guard.test.ts`, `loops.test.ts`), and an unfit `APP_REGION` (`setting.test.ts`).

Deviations:
- More than the brief's two cases: the invitation and `withCrossRegion`, for the reasons in DECISIONS.
- The support hand-off is written by the helper `handoffTicket`, which inserts the row as `support.start` of the staff API does; the staff API itself is not called. The redeem is the real route.
- A new open route that takes anything but GET now fails the webhook case until its delivery is added. Other tracks that add a webhook will meet this.
- `autobuild/kpi.json` changed through the KPI commands. `autobuild/state.json` was already changed before I began.

Skipped: none

Reuse (rule 14): no search, as the brief says. Reused: `twoRegions`, `recording.ts`, `cron-run.ts`, the contract lists of `registry.ts`, `handoffTicket`, `signTestWebhook`, the Calendly fixtures.

UI deferred: none

For docs: ARCHITECTURE, isolation suite: `packages/server/test/isolation/regions.test.ts`, 17 cases. HOWTO, a new open webhook route: add its signed delivery to `DELIVERIES` there. RUNBOOK (it does not mention `APP_REGION` yet): the value each client and portal project needs; an environment never names a dispatch or tenant URL of another region; register a database before naming its dispatch URL; delivery events of the email provider that reach the EU for a North American tenant are answered 404 and not passed on, so its bounces are recorded only if the North American deployment gets the events too.
For HUMAN_TODO: none
For THREAT_MODEL: none beyond rows RG-1 to RG-6, already added
