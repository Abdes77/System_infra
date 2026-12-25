# TADMS26b · Staff procedures: the list of tasks, and the settings

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1266, Q41.1204, Q41.1260, Q41.1273. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266
  Q41.1204 Q41.1260 Q41.1273`.
- Beside: wave 2 (contract section 6, point 29)

## Outcome

Staff see every open task of managed accounts, oldest first, with all they need to do it, and read and change the settings that
open platforms and let money move, each with its right and its audit row.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.11 6.19
  6.29 6.33 7.views 8`
- `packages/api-contract-admin/src/advertising/managed.ts` (TADMS26a), `packages/server-admin/src/advertising/views.ts`,
  `packages/server/src/advertising/managed/{links,tasks,settings,trades}.ts`
- `packages/api-contract-admin/src/advertising/managers.ts`, `packages/server-admin/src/procedures/advertising/managers.ts` and
  its test: the pattern
- `packages/server-admin/src/audit.ts`; `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`; docs/HOWTO.md, "Set
  `effect` on a new procedure"

## Owns

- `packages/api-contract-admin/src/advertising/managed.ts` (the procedures),
  `packages/api-contract-admin/src/{contract,finder}.ts` (added lines), `packages/api-contract-admin/test/`
- `packages/server-admin/src/procedures/advertising/managed.ts`, `packages/server-admin/src/procedures/index.ts`,
  `packages/server-admin/src/audit.ts`, `packages/server-admin/src/finder/catalogue.ts` (added lines)
- `packages/server/src/index.ts` (exports)
- `packages/server-admin/src/advertising/views.ts`, `packages/server-admin/test/advertising/views.test.ts`,
  `packages/server/src/advertising/managed/locales/en.json` (the added members below)
- `packages/server-admin/test/advertising/managed.test.ts`,
  `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts,overrides/no-record-data.test.ts}`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- Only what needs no row of TADS: `tasks.list`, `tasks.add` (`verification`, `page_access`), `managedSettings.get`,
  `managedSettings.set`, in the router `advertising` as Q41.1266 names it. TADS adds its own members to that router; both sides
  stay at the merge. **`tasks.done`, `accounts.*`, `identities.*` and `details.set` are TADMS26's**, because their effects need
  jobs and accounts.
- The rows of the staff matrix first: `advertising.read`, `advertising.manage`; `managedSettings.set` of `deposits` and `slots`
  wants `advertising.money`. Every procedure names its feature key (`admin.core`, by `adminProcedure`).
- `tasks.list` answers `taskRow` of TADMS26a, filled: the customer's name, what to do, the link, the name to type, the allowed
  answers. By index and cursor, oldest first, at most 100: two queries of the platform for the page (the tasks, the names),
  never one for each row. `nameToType` and `about` stand in tenant tables: for the rows that need them the request is read once
  per tenant of the page, opened as staff do. A row whose request was not read never says `nothing_to_check`.
- Two members more: `month` of a task `invoice_mismatch` (its `params.month`, else null), and beside the list a short name for
  each kind of task, for the filter.
- `managedSettings.get` answers every key with its value, its default, its version, who set it and when (the table has no column for
  when: from the staff audit rows, else null), the places used and
  left per platform, and TikTok's list of trades beside `tiktokTrades`. `.set` checks with `settingSchemas`, `CONFLICT` with the
  present value on an old version, refuses `tiktokTradeList`, says which held trades a new list frees, and writes JSON as
  `$n::text::jsonb`.
- Each change: the staff audit row, and the tenant's where one is named; never a value of an address in it.
- `managedSettings.get` says whether managed spending is refused and why (contract section 6, point 37), beside `deposits` and
  `opening`: both can be on while the gate is shut.

## Done when

- `managed.test.ts`: `the list of tasks needs no second call` (the answer against the schema, every member filled for one task
  of each kind, two queries of the platform for 100 rows and one read per tenant that needs it; a tenant that cannot be read);
  order, cursor, each filter; a task without a tenant
- each procedure with each right and without; `manage` that reaches `deposits` or `slots` by any key, case or second member is
  refused; an old version; `jsonb_typeof(value)` after every key
- attack cases: an id of tenant B under the name of tenant A is "not found"; a setting with an unknown member, 10^15 places, an
  empty list of held trades
- the matrix, `coverage`, `gate` and `no-record-data` tests; `pnpm kpi:k2 --gate`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server-admin/test/advertising/managed.test.ts packages/server-admin/test/coverage.test.ts
  packages/server-admin/test/gate/gate.test.ts`, `pnpm test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2
  --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS26b` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS26b --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS26b` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Ending a task, accounts, Pages, money, invoices (TADMS26, 27, 25). The screens (TADU2).

## Review

By an agent that did not see the work, on Opus at high effort. Do with `read` what wants `manage`, and with `manage` what wants
`money`. Open every platform by a mistake a tired person makes. A reviewer does not run the full `pnpm verify` (contract section
1).
