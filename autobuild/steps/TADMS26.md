# TADMS26 · Staff procedures: accounts, Pages, tasks, settings

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1266, Q41.1267. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266 Q41.1267`.

## Outcome

Staff see every managed account and task and can do what the rules leave to a person, each with its right, its note and both audit
rows (the text of a note in neither of them), and later tracks reach exactly the functions they were promised.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.11 6.19
  6.25 8`
- with `req`: Q41.1266, Q41.1267, Q41.1204, Q41.1260
- TADS's staff pair as the pattern: `packages/api-contract-admin/src/advertising/tenant.ts`,
  `packages/server-admin/src/procedures/advertising/tenant.ts`, its tests, `packages/server-admin/src/audit.ts`
- `packages/server-admin/src/procedures/tenant-config.ts` (`staffTenantContext`);
  `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`
- `packages/server/src/advertising/managed/index.ts` and the functions of TADMS15c, TADMS16a, TADMS16b, TADMS23a, TADMS23b

## Owns

- `packages/api-contract-admin/src/advertising/managed.ts`, `packages/server-admin/src/procedures/advertising/managed.ts`; one line
  each in `packages/api-contract-admin/src/{contract,index}.ts`, `packages/api-contract-admin/src/advertising/`,
  `packages/server-admin/src/procedures/{index.ts,advertising/index.ts}`, `packages/server-admin/src/audit.ts`
- `packages/server-admin/test/advertising/managed.test.ts`, `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`,
  `packages/api-contract-admin/test/`
- `packages/server/src/advertising/managed/index.ts`, `packages/server/test/advertising/managed/exports.test.ts`,
  `packages/server/src/index.ts`
- `packages/server-admin/src/advertising/views.ts`, `packages/server-admin/test/advertising/views.test.ts` (the member `changed`)
- `packages/server/src/advertising/managed/deposit-store.ts` (one function that notes `closed_by_hand_at`), `packages/server/src/advertising/managed/request.ts` (one function that notes `extra_ready_at`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Built already (TADMS26b):** `tasks.list`, `tasks.add`, `managedSettings.*`, and the files of the pair; the shapes are
  TADMS26a's and their views TADMS26a's and 26c's; they stay as they are, but for the member
  `changed` below. Here: `accounts.*`, `identities.enter`, `details.set`,
  `tasks.done`. They join `managedAdvertising` in `packages/api-contract-admin/src/advertising/managed.ts`, which the router spreads.
- `details.set` calls `followDetails` (TADMS11b) after its commit, with the members that changed.
- **`details_changed` says what to compare:** `taskRow` gets the member `changed`, built like `missing`, from the task's `params.changed`.
- The name to type (`accountName`, TADMS26b) stands in `accounts.get` and `tasks.list` and in no other answer (attack case M7-12).
- **Complete for the staff's screens in one call** (TADMS35, now TADU2): `accounts.list` and `accounts.get` fill `accountRow` and
  `accountDetail` with no member left out: names, the name to type, currency and zone, the Page and its proof, what waits for
  whom, which keys are missing, what may be done and why not.
- **The pause and why** (`pause`): from TADS's stop of the account and the last pause of the change path: the cause as one of our
  closed list, since when, and what ends it. `funds` says `money_received`. An account that is paused for a cause we do not know
  says `unknown`, never "running".
- **How well an account is protected:** `accounts.list` and `accounts.get` carry the answer of TADS's `protectionOf`
  (`limit_and_guard`, `guard`, `unknown`; planned on 25 December 2026, the merged code wins). It is asked, never computed here,
  and `unknown` is shown as such with its reason. If the shape of TADMS26a lacks this member, it is added there as optional.
- The rows of the staff matrix first, from the table of Q41.1266. `accounts.close` with `force` wants `advertising.money`;
  `managedSettings.set` of `deposits` and `slots` too.
- Every id is looked up under the **named** tenant. Each change: the tenant's audit row and the staff audit row; what needs a
  platform writes a row and queues a job.
- `tasks.done` runs what the answer means in the same transaction where rows suffice: `allow` and `refuse` for `trade_check` and
  `page_check`, `again` and `give_up`; codes that end by themselves are refused. `smart_plus` sets `extra_ready_at` when a request
  of that tenant has the `account_id` of its subject; without one (a connected account, TADT2) it only ends the task.
- **An answer is for what staff saw.** `tasks.done` for `trade_check` and `page_check` wants `about` as `tasks.list` gave it
  (TADMS26a). Under the lock of the request it is compared with the trade or Page that stands there now; another one: `CONFLICT`
  with the present `about`, nothing written, no proof, the task stays. This is a rule of the server and not of a screen (it stood
  in TADMS35).
- `accounts.list` and `tasks.list` by index and cursor, at most 100. `managedSettings.get` shows TikTok's list of trades beside
  `tiktokTrades` (point 19); `.set` refuses that key. `tasks.done` on `close_by_hand` of a TikTok account sets `closed_by_hand_at`.
- `accounts.list` shows closed accounts by `ads_closed_accounts()` too: since when, the last whole reading, `new_minor`, `running`.
- `exports.test.ts`: exactly the names of Q41.1267; `askManager`, the claims and `takeIdentity` cannot be reached from outside.
- Reads go into `READ_ONLY_PROCEDURES`. If `pnpm check:contract` asks for a record: docs/HOWTO.md, "How to change a frozen
  contract".

## Done when

- `managed.test.ts`: each procedure with each right and without; foreign ids "not found"; an old version of a setting `CONFLICT`;
  both audit rows; no secret, message or lead in an answer; `smart_plus` ended for a managed and for a connected account;
  `ourLegalName` set and read
- `the staff's screens need no second call`: the table of TADMS26a against real answers, for an account in every state
- `paused for lack of money says so`: the watchdog's `funds`, an unpaid account (`unpaid`), the feature gone (`module_off`), the
  plan's last day (`plan_over`), a stop of the tenant, of staff, of the platform, `portfolio`, a lost
  Page, two at once (the one that must end first), and none
- `allow is for the Page that was seen`: staff read P1, the customer names P2 (tenant B's), staff allow: `CONFLICT`, P2 has no
  proof; the same for a trade; without `about`: refused
- `why no money may go in`: `spendingRefused` in `accounts.get` while no comparison is registered
- the matrix, `coverage` and `gate` tests; `exports.test.ts` (with `linkedIdentity`, contract section 6, point 34)
- `attacks --step TADMS26`, `pnpm test packages/server-admin packages/api-contract-admin` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server-admin/test/advertising/managed.test.ts packages/server/test/advertising/managed/exports.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS26`, `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm
  kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS26`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS26` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `deposits.*` (TADMS27), `invoices.*` (track TADM2).

## Review

By an agent that did not see the work, on Opus at high effort. Do with `read` what wants `manage`, and with `manage` what wants
`money`. Name tenant A and an id of B in every procedure. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS13a (review): `wantRequest` and `barRequest` write no audit row or event themselves; your change must.
- TADMS05a: whoever writes `platform.ads_tasks` directly: `done` needs `done_at`; `done_by`, `answer` and `note` stand only on a done task; the open one is unique by the index `ads_tasks_open_key` on expressions, so `on conflict` must name `(coalesce(tenant_id, zero uuid), coalesce(platform, ''), code, subject) where state = 'open'`. `ads_task_put` refuses (23514) an open task that is for somebody else. `ads_task_end`'s `p_how` is stored as `answer`; null means that it ended by itself.
- TADMS12a: `deposit_unclear` and `deposit_loss` end only by `deposits.settle` and `deposits.writeOff`, never from the task list; `attach_billing` takes done, `again` and `give_up`.
- TADMS05a (review): staff code that ends a task by a direct `update` and then calls a platform function for the same tenant locks the tenant's row first.
- TADMS06a (review): a list of `heldTrades` replaces the default whole, so one without `other` frees `other`: show that to staff.
- TADMS12a (review): done without an answer on `attach_billing` does not free a request that waits with the reason `billing`: ask for `again` or `give_up` there, and for done when the account is made.
- TADMS12a (review): staff who end `deposit_outside` in the task list leave the row counted; show `deposits.settle` first.
- TADMS11a (review): `managedSettings.set` refuses such an `ourAddress` at the path `region` or `street`.
- TADMS00: `ads_task_end` throws for an answer that is none, also when there is no such task.
- Order 344 (24 December 2026): write JSON as `$n::text::jsonb`; `platform.ads_managed_settings.value` has no check of its form, so a text encoded twice would be stored as a JSON string and `ads_managed_setting` would read the platform as closed. A test asks `jsonb_typeof(value)` after `managedSettings.set`.
- TADMS26c (review): `accountRowOf` needs the row of `tenant.ads_account_requests` or of `ads_closed_accounts()`: `accounts.list` reads it per customer, not from slots and tasks alone. `AccountFacts.currency` is the account's own currency, not today's budget; for a request without an account it is the budget's.
- TADMS26c (review): a closed account without a customer goes in with `tenant: null`, unless the request has the same `externalId`. Give the open tasks of this very account only: they decide who is waited for in every state but `waiting`.
- TADMS26c (review): of two stops an unknown one hides `funds`: name each cause that is known. `accounts.request` on a waiting request still does something (`wanted_by` becomes `asked`), while the view says `done`: open the action there if staff shall use it.
- TADMS26c: `AccountDetailFacts.money.freeMinor` is null when a figure is unknown; `freeMinor()` answers 0 then, and that 0 is not passed on. `changed` of a task is added here, in `views.ts` too.
- TADMS06c (review): `spendingRefused` of each account's facts is what `managedSpendingRefusal()` answered for the top of the same answer.
