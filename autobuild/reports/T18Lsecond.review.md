# Second review: T18LS05 and T18LS13

No product code was changed. No fault in the two steps lets a caller past a tenant, a role or a version today: the group `ledger` is not joined and nothing calls the settings functions yet. The findings are two faults that show once accounts change or are removed, three points for later briefs, and tests that were missing (added, uncommitted).

No frozen contract file changed.

## Findings by weight

1. **Medium, T18LS13 (and T18A): the kind of a mapped account can change afterwards, and nothing checks it again.** Shown with the CRM template and the admin's own store: map an asset account to `cash`, then change its kind to `expense` (the database allows this until the account has a posted line). The role stays mapped. The comment in `setLedgerSettings` says an account may change because "posting checks every account again", but `postingIssues` (`packages/server/src/ledger/lines.ts`) checks live, active, pack and currency, never the kind a role allows. Automatic posting would then book cash as an expense.
   Smallest repair: `loadAccountMap` of T18A compares each account's kind with `ACCOUNT_ROLES` and treats a misfit as not mapped (a line in its brief, with a test); correct the comment in `settings.ts`.
2. **Medium, T18LS13 and T18LS07b: a role whose account was removed stays on the dead id, and installing the chart does not repair it.** Shown: map `bank`, remove the account, call `writeLedgerRoles` with a new live account: `rolesSet` is empty and the role still names the removed one. The brief of T18LS07b wants both "a removed account comes back" and "roles already mapped stay", so the account returns under a new id and postings by that role are refused with `unknown_account`. T18LS07b cannot solve this alone: `writeLedgerRoles` keeps every role that has an entry, and `chartPlan` does the same.
   Smallest repair, in T18LS07b: treat a role whose account is not live as unmapped, in what is given to `chartPlan` and in `writeLedgerRoles` (for example a list of roles it may replace), with a test "removed account, installed again, role points at the new one".
3. **Low to medium, for T18LS14: `ledger.settings.get` tells every member the mapped account ids.** With the feature on, `sales` and `viewer` read no account through the store, yet `ledgerSettings` gives the ids, the chart and the start day: it takes only `db`, so it cannot check the caller. Design 4.2 says "member, read", but D12 says these two roles get nothing on the ledger. Only ids leak, no name or amount.
   Smallest repair: refuse (`FORBIDDEN`) a caller who may not read the account type; or keep it and say so in `docs/DECISIONS.md`. Do not answer `null` for an unreadable account: it would read as "not mapped".
4. **Low, for T18LS14: `ledger_not_installed` cannot be the answer of `ledger.settings.*`.** From T18LS07b on, a template without the ledger types leaves the part `chart` uninstalled, and `requirePack` runs first, so both procedures answer `pack_not_applied`. `settings.get` never looks at the types at all. (By reading, not run.)
   Smallest repair: look at the types before `requirePack` in the handlers, or change the expectation in the brief of T18LS14.
5. **Low, for T18A: the start day may move back without limit** (`2027-06-01` to `0001-01-01` is accepted), and the settings of an archived entity can be changed. Design D15 uses the start day so that documents covered by the opening balances are not booked twice; after a move back `ledger.reconcile` would list them as missing. The brief of T18LS13 asks for no rule here.
   Smallest repair: a line in the brief of T18A (refuse or warn when the day moves before an existing opening entry).

### Missing tests

Each of these faults, planted in `settings.ts`, passed all 29 tests of the step. The new file catches each.

- **Medium:** the `update` without its condition on the legal entity. It would overwrite the settings of every company of the workspace. The step's "own entity only" test has a second entity without a row, so it could not see it.
- **Low:** area `invoicing` instead of `accounting` in `requirePack`, in either function; `requirePack` called again inside the change (a second connection); `updated_at` not written; an upper-case entity id written into the audit row.
- **Low:** without `for update`, the step's own race test failed in three runs of four, so it catches this by timing only. The new test with eight writers failed in four of four.

**Not provable here:** no test holds the two lines that keep `ledger.core` out of the test plans (`packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`). I did not plant that fault, because it would write into the plans of the shared database. The added plan test sees it only if that database's plan `standard` was filled while a line was missing.

## T18LS05

The metas, grants, effects, bounds and answers match design 4.2 and the brief. Of 18 planted faults 17 were caught by the step's tests and one by its type test. `ledger.core` is in `FEATURES`, the ordered list and both exclusion lists once each. The product's plan does not hold it; the test plan `isolation` does, in the shared database.

The answers of the real settings functions fit `ledgerSettingsSchema` exactly, with and without a stored row, and `accounts` holds mapped roles only, never `null`. A NUL character or lone surrogate in `description` passes the contract; the brief of T18LS10 already refuses it. The briefs of T18LS09 and T18LS16 fit the contract.

## T18LS13

- **Tenant and entity:** another tenant's entity answers like a random one, its account is `unknown_account`.
- **Accounts:** removed, unreadable, inactive, of the wrong kind or of another pack are refused at their role. A field hidden from the caller never passes as good.
- **Two writers:** one winner with one version, also with eight writers and for the first row. Sets, installs and unchanged patches sent together ended at the right version, with no deadlock.
- **Odd input:** `__proto__`, `constructor`, NUL, lone surrogates, impossible days, `infinity` and `now` are all refused cleanly, never as a database error.
- **The template:** the functions work with the real record types and the admin's store; the step's own tests used a made schema. All 28 roles take an account of an allowed kind and refuse every other kind.
- **Who may change:** the functions do not check it (`sales` can switch `autoPost` off through the function). The grant in the contract must, as the brief of T18LS14 says.
- **Audit:** a reader of the log sees the account ids in the rows of kind `ledger_settings`. That is no more than `settings.get` tells; decide it together with finding 3.

## What I ran

All in this worktree, with `H=autobuild/steps/t18l-checks.mjs`.

- `node $H alone pnpm exec vitest run` on `settings.test.ts`, `api-contract/test/ledger.test.ts` and `contract.test.ts`: 88 passed.
- `node $H beside packages/server/test/ledger packages/api-contract/test packages/config/test`, with the new file: exit 0, 72 files, 1,969 tests, with typecheck, lint and check.
- A throwaway file of attacks (5 cases, removed again): the source of findings 1, 2, 3 and 5.
- No full `pnpm verify`, no K1, no billing tests.

Planted faults, `packages/server/src/ledger/settings.ts` ("first" is the step's file, "new" is mine):

| Fault | Caught by |
| --- | --- |
| read without the entity condition | first, new |
| read without the tenant condition | nobody; row-level security still holds the row back, and `requirePack` refuses a foreign entity before it |
| update without the entity condition | new only |
| no row lock | first (3 of 4 runs), new (4 of 4) |
| version judged before the lock | first, new |
| no version check | first, new |
| account of another pack accepted | first |
| inactive account accepted | first |
| kind of the role not checked | first, new |
| role looked up in a plain object | first, new |
| unknown account not reported | first |
| area `invoicing` in `set` | new only |
| area `invoicing` in `get` | new only |
| no pack check in `get` | first, new |
| a patch drops the chart | first, new |
| `requirePack` again inside the change | new only |
| year 0 accepted | first |
| impossible day accepted | first |
| install overwrites mapped roles | first, new |
| `updated_at` not written | new only |
| `updated_by` not written | first |
| wrong member in the event | first |
| unchanged patch writes | first, new |
| the caller's id, not the stored one, in the audit row | new only |

Planted faults, T18LS05, against the tests of `api-contract` (`ledger`, `contract`) and `config`. All were caught: no grant on `install` and `set`; grant `manageMembers`; feature `core`; `reverse` as a read; upper-case ids; year 0; unknown members of a patch dropped; 501 characters; entry version 0; 101 accounts; whole numbers only in `check`; role key of 41 characters; answer without `null` accounts; issue without its code; values leaving the index; schemas joined; key listed twice; and `version` optional in the answer (passes the tests, refused by `tsc` through the type test).

Every fault was taken out again; `git diff` is empty.

## What I read

- Rules and design: `CLAUDE.md`; both briefs; the briefs of T18LS07b, T18LS09 and T18LS14, parts of T18LS10 and T18LS16; `docs/design/part-18.md` D11 to D15, 3.1 (part), 4.2, 4.3 and the country-pack re-cut; `autobuild/SPEC.md` Q18.20 to Q18.36; the T18LS05 and T18LS13 lines of `docs/DECISIONS.md`; parts of `autobuild/reports/OPEN_POINTS.md`.
- Contract: `contract/ledger.ts`, `schemas/ledger.ts`, `meta.ts` and both tests in `packages/api-contract`.
- Server: `ledger/{settings,context,lines,chart-plan}.ts`, `packs/index.ts`, most of `packs/apply.ts`, `money/entities.ts` (most), `procedures/audit.ts` (most), the start of `procedures/money.ts`, `testing.ts` (part), `test/billing/support.ts` (part), and in `test/ledger` `settings.test.ts` and parts of `roles`, `template` and `support`.
- Below: `packages/db/src/write-path.ts` (most), parts of `tenant-db.ts`; migration 1803, the account guard in 1802; `getMany` of the record store; `packages/ledger/src/accounts.ts`; `templates/crm/objects/ledger_account.json`; `tools/seed/platform.mjs` and its test (part), `tools/checks/feature-keys.mjs` (part).
- Callers, by search over the repository: nothing outside its own test calls `settings.ts`; `ledger.core` is named only in the contract, the key lists and tests.
- Only at the end: the first reviews of both steps and the report of T18LS13.

## Tests added

- `packages/server/test/ledger/settings-second.test.ts` (11 cases, uncommitted)
