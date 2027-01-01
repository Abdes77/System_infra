Review of TWS1S08d "The website of a company that does not pay: a staff setting". The reviewer did not see the work. One real fault was found and repaired; the setting itself held against every attack below.

No full `pnpm verify` was run (order 1007). The builder's `Verify: exit 0` is of the code **before** this repair, which changes three source files.

## Findings

**1. Serious, repaired: orders that begin together locked each other out.** `preparePayment` runs inside the caller's change and asked the address question in the middle of it; the gate then read the site over a second connection. The builder's open point is a different fault from the one described:

- Is the question asked inside the caller's transaction? **Yes**, always: `preparePayment(tx, input)` calls `checkOwnAddresses` between two of its own statements.
- Cap of 1 place for the tenant, enforced (`db.concurrent` 1, `limits.enforce` 1): **no fault.** Tried on the builder's code with nothing kept: one order, then three at once, all started, no `TenantBusyError`. A transaction opened inside one of the same tenant runs under the place the outer one holds (`inTenantTransaction`, packages/db/src/tenant-db.ts).
- The connections of the pool: **a fault.** Tried on the builder's code, no cap enforced, site not kept: 9 orders at once all started; **10 at once: all 10 failed** with `TransactionTimeoutError` after the time limit (10 s in the tests, 5 s by default), and 20 at once: all 20 failed. Each held one of the pool's 10 connections and waited for one more. By the code a tenant with a database of its own has a pool of 3, so 3 orders would do; that was not tried.
- Repair: `SiteGate.live(hostname, within?)` reads the site in the caller's open transaction. `preparePayment` passes its `tx` through `isActiveSiteAddress`. What is read that way is not kept (the transaction may be rolled back), and a site of another tenant than the transaction's is `unknown` before anything of it is read. 20 at once now all start. No rule for the callers is needed.
- Tests: `prepare.test.ts`, "many orders at once, more than the pool has connections" (20 at once, and a cap of 1); `gate.test.ts`, "asked inside an open transaction". Taking the `tx` out again, or the tenant check, turned them red.

`packages/server/src/tenant-payments/prepare.ts` is not under the step's "Owns" (nor under "Do not change"): one argument is passed on there, without which the seam cannot know the transaction.

**2. Documents, repaired.** `staffOnly` is named in docs/HOWTO.md ("Declare a module setting") and in the settings part of docs/ARCHITECTURE.md. The sentence on the seams, the line in docs/HUMAN_TODO.md and one new line in docs/DECISIONS.md follow the repair.

**3. Small, not repaired: a customer can learn that such a setting exists, not what was chosen.** Its label, help text and the three choices lie in `locales/en.json` (`admin:siteUnpaid`), and the build puts that file into the client app (seen in `apps/client/dist/locales/en.json`). The brief asks for these texts there, and it holds for every staff text of the namespace. HOWTO now says so. The name of a named preset stands in the customer's export, as the brief and RUNBOOK say.

## The payer's way back (seams.ts, app.ts): tried, result

| Tried | Result |
| --- | --- |
| own site online, by free name and own domain | accepted |
| another tenant's site, at once and in turn, same site ids | refused |
| pending, unknown, removed, never published; paused, stopped; switch, feature, `sites.domains` off; closed company; another region | refused |
| `restricted` with `until_restricted`; `shut` with `keep` and without a choice | refused |
| a reading that fails | throws, not kept, no payment |
| a port, loopback names | refused |
| planted: the check of `pages` out; the check of the tenant out | each turned a test red |
| one gate for site app and payments (`processSiteGate`) | read: no circle of imports; tests with a clock keep their own gate |

Result: right, after repair 1. The repair itself has been read by nobody but its author.

## What a tenant may read of a staff setting: tried, result

| Tried | Result |
| --- | --- |
| `settings.module.get` for each choice, none, and an invalid value | the same bytes: no key, value, issue or other hash |
| `get`, `set`, `reset` on `sites`, also with an invalid value | exactly the answer of an unknown module |
| a row planted in `tenant.module_settings` | not shown, changes nothing in the gate |
| every other module | same settings, same hash as before |
| planted: hash over all settings; issues not filtered; module not hidden; `staffOnly` not asked in the store | each turned a test red |
| the other readers of module settings (`me`, shell locks, recordings, intake plan, assistant card) | read: each asks for fixed keys of its own module, or hides what is not `tenantEditable` |

Result: neither the choice nor a trace of it is readable, but for finding 3.

## The gate: tried, result

- In `shut` with `keep`, 12 spellings of an address by 8 methods (`%73end`, double and closing slashes, `..`, `%2f`, `?goesOn=true`, override headers and a `_method` body, a path with both `GET` and `POST`): no request but a real `GET` of the `GET` route reached a route. This file was thrown away again.
- Closed by staff, closed after an unpaid trial, deleted, paused, stopped, with `keep`: offline (the step's tests, run and read).
- Another company's choice, the old plan's choice, a change later than 20 s, a read more for a company that pays: none found (the step's tests, run and read).

## Run

- The step's tests on the builder's code: 826 passed. After the repair: all test groups of "Done when", 1,547 passed.
- Then only the name of an imported type was changed, after a red typecheck. After that: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0; `sites`, `tenant-payments`, both isolation files and `tools/test`, 1,541 passed. The settings tests were not run again after it.
- Eight planted faults, all taken out again.

Read: the brief, FACTS, the builder's report; all changed source; `prepare.ts`, `tenant-work.ts`, `db-limits.ts`, the transaction part of `tenant-db.ts`, the settings resolver and store, `setting-presets.ts`; the new tests.
Not done: no browser; the console call in docs/RUNBOOK.md was not tried; `ar-XB.json` and docs/SETTINGS.md only through `pnpm check`; no run with `setDbLimits`, which the website server is to use.

No frozen contract file and none of the paths closed to the builder was changed. Nothing was copied from elsewhere.

For the chain session:
- The builder's line to TWS10 about `TenantBusyError` with a cap of 1 no longer holds: callers of `preparePayment` have nothing to mind.
- TWS9: `prepare.ts` passes its transaction to `isActiveSiteAddress`, which has an optional third argument.
- Repair 1 needs one look by somebody else before `payments.tenant` is switched on; docs/HUMAN_TODO.md says so.
- Whoever asks the gate from inside a transaction gives it as `within`, or meets the same lock.
