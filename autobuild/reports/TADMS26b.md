STATUS: DONE

Built in lane 6, uncommitted. No `save`, no full verify (contract section 3). All commands ran through `lane.sh run 6`, the phases under the lock `phases`.

## Done when

- `managed.test.ts` (54 tests, in a scratch database of its own): `the list of tasks needs no second call` (one task of each kind and an alarm, against the schema; no member of the shape is empty in every row); two queries of the platform for 100 rows (one while no row has a `doneBy`) and one read for each customer that needs it; a customer that cannot be read, and one whose deletion runs; order and cursor over 230 rows whose instants differ by a microsecond; each filter; a task without a customer. Command: `node autobuild/steps/tadm-checks.mjs tests packages/server-admin/test/advertising/managed.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate/gate.test.ts`: exit 0, 3 files, 76 tests, `tadm-checks tests: ok`.
- Rights, in `who may do what`: each procedure and each of the nine settings with exactly its rights (200), without each of them (403) and without a session (401). `manage` alone reaches neither `deposits` nor `slots` in 14 tries (capitals, a blank, a zero byte, a list of keys, second members) and by a body that names `key` twice. Nothing was written. Same command.
- An old version and one nobody has had: `CONFLICT` with the present value, for every key; two first settings at once: one is stored. `jsonb_typeof(value)` after every key. Same command.
- Attack cases: the account and the place in the list of customer B under customer A bring nothing of B; an unknown customer is `NOT_FOUND`; an unknown member, 10^15 places and an empty list of held trades are refused with 422. Same command.
- `coverage`, `gate`, `no-record-data`, `logged` and the contract tests: `pnpm test packages/server-admin packages/api-contract-admin`: exit 0, 162 files passed, 3 skipped, 2631 tests passed, 8 skipped (none of the skipped is of this step). **It was red twice before that**, each time by one test that is not of this step; see "Lines for autobuild/FINDINGS.md".
- `pnpm kpi:k2 --gate`: exit 0, 23830 of 23830 cases.
- `tadm-checks.mjs needs tadh`: exit 0. `apart`: exit 0. `contract`: exit 0.
- `autobuild/steps/phases.sh`: typecheck exit 0, lint exit 0, check exit 0, on the final code.
- `packages/server/test/advertising/managed` (with the new `account-name.test.ts`) ran in the first of the two red runs, where all of it passed.
- `tadm-checks.mjs scope TADMS26b` and `report TADMS26b 'Rule 14:' 'Provides:'` were run after this file was written; the result is in the message that hands the step back.

Rule 14: nothing generic was built, so nothing was searched for. Used: `mapLimit`, `staffNames`, `staffTenantDb`, `settingSchemas`, `settingOf`, `putAdsTask`, `tradeOf`, `PLATFORM_RULES`, and the views of TADMS26a.

Provides: (from `@erp/api-contract-admin`) `taskListSchema` with the type `TaskList`, `settingConflictSchema`, `ALARM_KIND`; `taskRowSchema.month`; the refusal `not_read`.
- `advertising.tasks.list({ for?, code?, platform?, tenantId?, state = 'open', cursor? })` answers `{ tasks, nextCursor, kinds: [{ code, name, for }] }`; `code: 'alarm'` is every alarm.
- `advertising.tasks.add({ tenantId, platform, code: 'verification' | 'page_access' })` answers `{ ok: true }`.
- `advertising.managedSettings.get()` answers `settingsViewSchema`; `.set({ key, value, version })` answers `{ key, version, freedTrades: [{ key, label }] }`. The data of its `CONFLICT` is `{ reason: 'changed_since', value, version }`.
- `managedAdvertising` in `packages/api-contract-admin/src/advertising/managed.ts`: TADMS26c adds its members there; `contract.ts` spreads it into the router `advertising`, beside what other tracks bring.
- From `@erp/server`: `accountName(legalName: string, marker: string): string | null`, and now also `putAdsTask`, `PLATFORM_RULES`, `tradeOf`. From `views.ts`: `taskKindsOf()`, `aboutKindOf(code)`, `MONEY_SETTINGS`, and the fact `TaskFacts.requestRead`.
- `staff_access.advertising_read` and `staff_access.advertising_write` for `staffTenantDb`; the event and audit action `advertising.task.asked` in the customer's log; the group `task_name` in `en.json`.

Deviations:
- `spendingRefused` is always `no_invoice_comparison`. The gate that decides it is built in TADMS25b and does not exist yet, so the answer is the closed one. TADMS25b has to replace the constant `SPENDING_REFUSED` in `procedures/advertising/managed.ts` by its own answer.
- `finder.ts` and `finder/catalogue.ts` stand under "Owns" and were not changed: nothing in them concerns these procedures.
- `month` of `invoice_mismatch` is tested with a row that has it written in: the task has no such parameter before TADMS25a.
- The size is about 1,740 added lines with the tests (860 of them `managed.test.ts`, 514 the procedures), above the aim of 770.

Also changed: `packages/api-contract-admin/src/index.ts` (the new names), `packages/server-admin/src/tenant-access.ts` (the two names of access), `packages/server-admin/test/tenant-access/logged.test.ts` (a case for each of the two procedures that open a customer; one title no longer counts the files), `docs/ARCHITECTURE.md` (two rows in the table of access names), `packages/server/src/advertising/managed/account-name.ts` (new: the name to type; one rule for staff and for the server's own call) and its test `packages/server/test/advertising/managed/account-name.test.ts` (new).

Skipped: none

For the orchestrator:
- Attack case M7-12 of TADMS26 expects the exact name to type in `accounts.get` only. The briefs of TADMS26a and TADMS26b want it in `tasks.list` too, and so it is built. The case or the briefs have to give way.
- TADMS14 should use `accountName` when it makes an account, or the name that staff type and the one we send can differ.

Lines for docs/DECISIONS.md:
- TADMS26b: a change of `deposits` or `slots` wants `advertising.manage` at the gate and `advertising.money` in the handler, because a contract names one permission; money without manage changes nothing, and the view says so.
- TADMS26b: a customer's database is opened for the list only for open tasks of staff that need its request, once for each customer on the page; one that cannot be read leaves the list whole and its checks say `not_read`.
- TADMS26b: `tasks.add` refuses `page_access` for Google, Microsoft and TikTok: the first two have no page to give access to, TikTok's account is linked by an invitation.
- TADMS26b: `setAt` of a setting is the instant of the staff audit row of the same version and person, else null, because the table keeps no instant.
- TADMS26b: the staff audit row of a setting holds the new value, except for `ourAddress` and `ourLegalName`, where it says only that they were set.
- TADMS26b: `trade_value` names its trade in `about` as the checks do, because staff cannot look up a number without it; its answer does not hang on it.
- TADMS26b: the name of an account is the legal name without brackets and control characters, then the marker, 90 characters at most and never cut inside the marker.

Lines for autobuild/FINDINGS.md:
- TADMS26b (not of this step): `packages/server-admin/test/export-delete/export-delete.test.ts`, "archives the record table of the tenant's layout only", ran over its 5 s in 2 of 3 runs of `pnpm test packages/server-admin packages/api-contract-admin` while other lanes worked; alone it took 2.7 s. TADMS05d and TADMS05e saw the same. The limit was not raised. It can turn a full verify red on a busy machine.

Verify: exit 0 in 2793 s (2567 test files, 113369 tests)
