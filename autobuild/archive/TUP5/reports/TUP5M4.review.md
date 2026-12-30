# TUP5M4: review of the merge of `main` into TUP5

Merge 2b04f9a59: `main` 1d977f9e2b into the track TUP5. The reviewer did not see the work.

**Verdict: the code of the merge is sound; it may stand with the repairs below.** Neither side lost anything, and nothing `main` brings reads, copies, exports or tells rows of the personal tables. One browser test of the track was red on the merge and is repaired. Three gaps in tests are closed. No product code was changed.

## Found and repaired

1. **Medium: a test of the track was red on the merge.** `apps/client/test/shell-personal.test.tsx`, "one feature taken away, or given back, reads the configuration again", failed 7 times of 7. Both sides changed something different, so git reported no conflict: `main`'s `useImportJobs` (`packages/runtime/src/data/use-import-jobs.ts:119`) reads `api.records` as soon as `me` names `records.csv`, and the fake API of the test had no `records`. The shell then failed to draw and polled `me` no more. The real client always has `records`, so no user is touched. The fake has the member now; no assertion changed.
2. **Low: no test held one of the three ways a connection goes back.** With the release for "the connection came as the limit passed" left out of `readWithin`, every test stayed green, while each such call would lose one of the four platform connections of a process. New case in `packages/db/test/ping-cancel.test.ts`.
3. **Low: no test held the limit of `database_touch`.** With 4 s in place of 5 s every test stayed green. New case in `packages/db/test/ping.test.ts`.
4. **Low: no test held `lifecycle.auto_delete` out of the two helper plans**, which the merge's record in docs/DECISIONS.md states. `packages/server/test/billing/plan-keys.test.ts` holds every key of `STAFF_ONLY_FEATURES` out now.

## Said, not changed

- Info: `ACCESS_CODE` of `tools/checks/personal-tables.mjs` (rule 5: access code imports no personal code) is a list of folders. `import-schedules/`, `datasources/`, `comments/`, `offline/`, `device/`, `portal/` and `knowledge/` of `packages/server/src` are not in it. They are older than this merge, and rules 1 and 3 (no table named, no maker imported) cover every file. For the track's close.
- Info: while a statement with parameters is being prepared, the driver (postgres 4.2.0) sends no cancel request; the connection goes back when the server answers. It was so in `main`'s `answerWithin` too.
- Info: the sweep `personal.sweep` wakes a sleeping dedicated database once a day. That is right: it goes by the calendar (30 days), so it must not carry `mayWait`.

## The questions

**1. Did either side lose anything? No.** For all 27 files changed on both sides, every line a parent added was looked for in the merge, and every line a parent removed was looked for as well. Missing are only lines the merge joined: the title of the contract test (it names both sides' keys), `answerWithin` with its comment, the two one-sided forms of `features:` in `me.ts`, the old signature of the interceptor in `apps/client/src/api.ts`, the filter written out in `billing/support.ts` (now `PLAN_FEATURES`) and the two old hashes. No removed line came back. No key stands twice in `contract-frozen.json` or `client-role.extras.json`.

**2. The features a browser is told: both cuts hold.** `packages/server/src/procedures/me.ts:101` cuts both. `device.open` answers through the same `buildMe` (`procedures/device.ts:28`). `billing.plans` cuts the staff-only keys (`procedures/billing.ts:144`); it describes what a plan holds, not what works now, so the stop is not its matter. The portal tells only `core` and keys starting with `portal` (`portal/procedures.ts:54`). `workflows` answers the keys a workflow needs, none of either kind. No other output of the contracts has `features`.

**3. `readWithin` equals `main`'s `answerWithin`.** `packages/db/src/platform-api.ts:212` to 259, compared line by line with both parents: the same reservation, race, order of reject and cancel, and release after the cancel was served. Parameters are bound (`unsafe(statement, params)`), and `pingDb` and `personal_switch` pass none. Limits: ping 5 s, touch 5 s (`:1149`), switch 4 s (`:1477`). `touch.ts` still imports `TOUCH_LIMIT_MS`.

**4. What `main` newly brings: nothing reaches the personal tables.**
- Migrations 3020 to 3023 touch `platform.databases`, `platform.tenants` and `platform.database_credentials` only. The three functions have their entries in `isolation-inputs/platform-api.ts`, `client-functions.test.ts` and `client-role.extras.json`. There is no new tenant table.
- No new procedure and no new route: the contracts gained optional `staffId` members and comments.
- Jobs: no new job. Five schedules carry `mayWait`; `personal.sweep` does not, and `schedules-may-wait.test.ts` holds that. The runner's 20 s, `again` and the lanes leave the sweep's 12 s as they were.
- Members: `seats.ts` and the ways in only add checks before a membership is written; `tenantMember`, by which the sweep judges who is gone, is unchanged.
- Deletion and restore: `lifecycle/delete.ts` changed when it may begin, not what it removes; `restore/` is unchanged by this merge, and the cut of `versions` in the tenant's log holds (`procedures/audit.ts`, `withoutPersonalCounts`).
- Log, export, assistant, search: no new reader of the audit log; the assistant's change is the reading of CSV files and one setting name; `csv-import.ts` changed the text of a cell; `limits.list` counts portal users.
- Backup copies whole databases, as before, and names no table.
- The check `personal-tables` passes over 6,399 files.

**5. Lists: complete and right.** `features.ts` holds `main`'s key, then the four of the layer, and the contract test names them in the same order. Both helper plans leave out both kinds. `client-role.extras.json` holds `main`'s three functions and the track's two lines. All 54 hashes of `contract-frozen.json` match their files; `permissions.md` was changed by the track alone, and `configuration.md` is the sum of both sides (5.14 of the track; 7.3 and 7.15 of `main`), as its line `CONTRACT` says.

## Tests

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/isolation packages/server/test/isolation-inputs` | 77 files, 4,004 passed |
| `pnpm test packages/db/test/platform packages/db/test/client-role.test.ts` | 15 files, 271 passed |
| `pnpm test` of `packages/db/test/`: `ping`, `registry`, `personal`, `logs/quiet.test.ts`, `tenant-tables.test.ts`, `write-path/exports.test.ts`, `database-tenants.test.ts` | 20 files, 222 passed |
| `pnpm test` of `packages/server/test/`: `personal`, `billing/plan-keys`, `billing/self-service`, `device/open`, `settings-module`, `background`, `webhooks/events`; `packages/records/test/owner/callers`, `packages/config/test/personal`, `packages/api-contract/test`, `packages/api-contract-admin/test` | 53 files, 623 passed |
| `pnpm test` of `packages/server-admin/test/`: `personal-switch`, `logs`, `gate`, `overrides/no-record-data`, `restore`, `lifecycle` | 41 files, 501 passed |
| `pnpm test` of `apps/client/test/`: `shell-personal`, `api-personal`, `search-refusal`, `imports`; `tools/checks/test/personal-tables`, `tools/kpi/test/personal` | 7 files, 123 passed, 1 failed (finding 1) |
| `pnpm test apps/client/test/shell-personal.test.tsx` after the repair | 13 passed |
| `pnpm test packages/db/test/ping packages/server/test/billing/plan-keys.test.ts` after the repairs | 12 passed |
| `pnpm check` | exit 0 |
| `pnpm verify` | no result: stopped by the coordinator after about 53 minutes (chain E parked), so never exit 0. Up to then red: two cases of `tools/seed/platform.test.ts`, from the row named below. After the row was deleted that file and the four repaired files pass together: 5 files, 35 tests |

## Planted faults

Each was planted alone and taken back; `git diff` of the file was empty after each.

| Fault | Caught by |
| --- | --- |
| `me.ts` without `customerFeatures` | `device/open.test.ts`, "names no staff-only key in `me`" |
| `me.ts` without `toldFeatures` | `personal/me.test.ts`, 6 cases |
| `readWithin` drops the parameters | `registry/touch.test.ts`, 14 cases |
| no release after an answer | `touch.test.ts` and `personal-switch.test.ts` among others, 17 cases |
| no release after a timeout | `ping.test.ts`, "a read that takes longer than 4 s ..." |
| no cancel after a timeout | `ping.test.ts` and `touch.test.ts`, 9 cases |
| no release when the connection comes too late | **green**; now `ping-cancel.test.ts` |
| `database_touch` with the limit of the switch | **green**; now `ping.test.ts` |
| `lifecycle.auto_delete` in the plan of `seedTenant` | **green**; now `plan-keys.test.ts` |
| the same in the plan of the billing tests | **green**; now `plan-keys.test.ts` |
| `withoutPersonalCounts` leaves `versions` | `audit-quiet.test.ts`, 3 cases |
| `personal.sweep` with `mayWait` | `schedules-may-wait.test.ts` |
| `api.ts` raises no `personal-refused` | `api-personal.test.ts`, 4 cases |
| `api.ts` without `QUOTA_SHOWN_BY_CALLER` | `api-limits.test.ts`, 2 cases |
| `billing.plans` without `customerFeatures` | `self-service.test.ts` |

The fault in the plan of the billing tests wrote one row into the local test database (`lifecycle.auto_delete` in the plan `standard`), which outlived the fault and made two cases of `tools/seed/platform.test.ts` red in the `pnpm verify` that followed. The row is deleted.

## Not verified

- The browser suites (`pnpm test:e2e`) and the measures (`pnpm kpi:*`, `tools/kpi/personal.mjs`) were not run.
- The 852 files of `main` were not all read: read were the migrations, the code of `packages/db`, `packages/server`, `packages/server-admin` and `packages/jobs` where it touches the questions above, and the client's data layer. The rest was searched for names of tables, readers of the log, routes and procedures.
- `main`'s own changes (seats, deletion, rate limits, lanes) were judged only where they meet the personal layer.
