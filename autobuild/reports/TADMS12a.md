STATUS: DONE

# TADMS12a · Tasks and their alert rules

Built in lane 2: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is uncommitted.

## Done when

- **`tasks.test.ts`** (49 tests, passed): the list against the table of the spec, copied by hand into the test; put twice counts up, new params replace, null keeps; 24 forbidden params, 8 forbidden subjects or addresses, a bad time, each refused before a write, and no error repeats a value; ended by staff's answer and by itself; a tenant sees only its own open tenant tasks. Cases M7-1 and M8-8.
- **Every code has a text, every text a code**: same file. It also checks that a text names exactly the answers its task takes, and says "ends by itself" exactly where that is so.
- **`ads-task-rules.test.ts`** (11 tests, passed): each rule at its threshold (3 days exactly: nothing; 1 ms more: counted) and below; opened, mailed once, updated, resolved; no unfilled placeholder; no external id in an alert; tasks without a tenant. **`alert-rules.test.ts`** with the new list: 12 passed.
- `tadm-checks.mjs tests` on the three files: 72 passed, exit 0. `free`, `contract`, `attacks --step TADMS12a`, `scope TADMS12a`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Besides: `pnpm test packages/server-admin/test/fleet`: 119 passed. `pnpm test packages/server/test/advertising packages/server/test/isolation/fleet.test.ts`: 462 passed.

One red run on the way: a test of mine read two tasks that were opened at the same instant and expected an order. Mended at its cause (two instants); the two new test files then passed six times in a row.

Rule 14: nothing generic to look for (our own list of codes and our own alert engine), no package added. Used what exists: `inbox/text.ts` as the pattern of `managedText`, `defineAlertRule`, `platformApi`, `millis`, the test support of `managed/`.

Provides: `managed/tasks.ts`, `managed/text.ts` and `fleet/ads-task-rules.ts`:
- `TASKS`: `Record<ListedTaskCode, AdsTaskRule>`, `ALARM_TASK`, `taskRule(code: string): AdsTaskRule | null` (use this one: it knows `alarm_<code>` too). `AdsTaskRule` = `{ for, hand, answers, endedBy, subject: 'external_id' | 'account_id' | null, platformOnly, params, text }`.
- `putAdsTask({ tenantId, platform, code, params, subject?, now }): Promise<void>`; `params` null keeps those that stand. `endAdsTask({ tenantId, platform, code, subject?, how, now }): Promise<boolean>`; `how` null: by itself or by a procedure. `tenantTasks(tenantId): Promise<AdsTask[]>`.
- `mayEnd(code: string, answer: AdsTaskAnswer | null): boolean`; null means done without an answer. `taskText(code): string`; `managedText(key, vars?): string`.
- **Params that pass**: on every code but `center_empty` `accountId`, `depositId`, `changeId`, `chargeId` (`TASK_IDS`, our own uuids). Also `advertiser_data` `{ missing: ADVERTISER_MEMBERS[] }`, `open_by_hand` `{ waiting }`, `center_empty` `{ needUnits }` (only with `tenantId` null), `close_by_hand` `{ why: 'spending' | 'unread' }`. Another param is one more entry in `RULES`.
- `ADS_TASK_RULES`, `ADS_TASK_OLD_RULE`, `ADS_DEPOSIT_UNCLEAR_RULE`, `ADS_ACCOUNT_TWICE_RULE`, `ADS_TASK_OLD_DAYS`.

Deviations:
- `taskText` of an alarm is one text for all of them, which names the alarm's code.
- `attach_billing` may be ended as done, with `again` or with `give_up`: the table of Q41.1260 names no answer for it, Q41.1220 gives the reason `billing` both.
- `deposit_unclear` and `deposit_loss` are *hand*, but `mayEnd` refuses everything for them: only `deposits.settle` and `deposits.writeOff` end them, with `how` null. "Done" in the task list would hide money in doubt.
- The number of `center_empty` is a figure of money. Q41.1244 asks for it by name; it is the sum for our own Business Center and names no customer: the task is refused with a tenant and with any of `TASK_IDS`.

For the later steps (nothing was changed for them):
- TADMS25: TADY's alarms carry Stripe's ids (`in_…`), which are no uuids and are refused; `chargeId` passes. An `invoice_mismatch` without a charge therefore has no id in its task: decide there whether a strict form for Stripe's ids is added to `tasks.ts`. TADY's contract also has a sixth code, `share_open`, which is not in the table.
- TADMS23b: `close_by_hand` needs the platform's id as subject. A request forced from `unknown` may have none, and then has no such task: decide there what staff get.
- TADMS12b, TADMS26: `alarm_<code>` is checked for its form only (lower case letters and underscores, no digit), because the alarm codes belong to other tracks. Never build one from data.

Also changed: none.

Screens for later: the alert texts send staff to a list of advertising tasks in the admin app (TADMS26 brings its procedures).

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS12a: a param of an advertising task passes only when `tasks.ts` declares its name and form for that code (our uuids, a closed list of codes or member names, a whole number); the error repeats neither the name nor the value, because it may be logged.
- TADMS12a: `deposit_unclear` and `deposit_loss` cannot be ended from the task list, only by `deposits.settle` and `deposits.writeOff`, because what staff say there changes how much money counts as paid in.
- TADMS12a: `attach_billing` takes done, `again` and `give_up`: Q41.1260 names no answer for it, Q41.1220 names both for the reason `billing`.
- TADMS12a: `ads_deposit_unclear` and `ads_account_twice` make one alert per open task (`<code>:<task id>`), so that a second one is mailed too; the alert holds the ids of the task and the tenant, never the platform's id of the account.

Lines for autobuild/FINDINGS.md: none

Verify: exit 0 in 1502 s (1570 test files, 60023 tests)
