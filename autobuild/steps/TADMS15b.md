# TADMS15b · Doubt, and from made to open

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1224, Q41.1225. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1224 Q41.1225`.

## Outcome

An account whose creation was not answered is found or safely asked for again, and an account opens for spending only when it can be
used, paid and shown under a name.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10
  6.21 7.look-times 7.account-doubt 6.39 8`
- with `req`: Q41.1224, Q41.1225
- `packages/server/src/advertising/managed/{account-doubt,look-times,create,job,tasks}.ts`
- `packages/server/src/advertising/sync/pages.ts` (`readPages`), `packages/server/src/advertising/core/send.ts` (`readWire`),
  `packages/server/src/advertising/accounts/life.ts`

## Owns

- `packages/server/src/advertising/managed/{find,open}.ts`, `packages/server/src/advertising/managed/job.ts`
- `packages/server/test/advertising/managed/{find,open}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `find.ts` reads all pages with `readPages`, counts complete reads only, adds the time in which reading was not allowed to
  `paused_seconds`, and lets `judgeSearch` decide. A second account: `ads_slot_extra`, the alarm, the task with its id. When it
  answers false, the id is another tenant's or was: nothing is written, alarm `wrong_account` (M2-15, M5-4).
- A request that becomes `made` by the read-back is compared with the customer's data of that moment, as TADMS14 does it (its function in
  `details.ts`): what changed during the doubt gives the task `details_changed`.
- `open.ts`: the times of Q41.1225; all conditions at once; the identity condition asks one function that TADMS16a fills (until then
  platforms that need one stay in `made`).
- **TikTok:** `readBalance` through `askManager` before `open`. A portfolio keeps the request `made`, with the task `portfolio`; an
  unclear answer opens nothing either (contract section 6, point 21).
- `smart_plus` is put and ended with our `account_id` as subject; staff's end of it sets `extra_ready_at` (TADMS26).
- Then `setAccountStatus(active)`, `open`, the event, the tasks end.
- An account that can be used again after `not_usable` opens on the same day, also the second time (contract section 6, point 32).

## Done when

- `find.test.ts`: every bullet of Q41.1224 on the simulator, a list that shows the account after 20 hours, one that never completes,
  a seal of 48 hours, data that changed during the doubt
- `an unpaid account is still looked for` (contract section 6, point 39; through the runner): in `shut` a creation in doubt is
  read back and its account recorded; `and is not opened`: usable, paid, proven, and it stays `made` until the stage is `ok`
- `open.test.ts`: each condition missing alone; `payable` null with and without the task; not usable after 5 days, `again` and
  `give_up`; TikTok with a portfolio, with an unclear balance, and with the portfolio gone
- `attacks --step TADMS15b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/find.test.ts packages/server/test/advertising/managed/open.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS15b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS15b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS15b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Accounts made by hand (TADMS15c), the Page (TADMS16a).

## Review

By an agent that did not see the work, on Opus at high effort. Make a list lie in five ways and see what is concluded. A reviewer
does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS13a: a request that holds an `external_id` cannot be sent, and no move changes or clears that id. After `unclear` with an id in the row, the answer `again` must adopt that account, or first clear the id in its own write.
- TADMS20a (review): `judgeSearch` takes only a name that ends with exactly ` [<marker>]`; when a hit holds the marker elsewhere in its name, ask staff instead of trying again. Pass account ids as bare numbers: with several hits `act_1` throws.
- TADMS20a: early complete reads followed only by broken ones answer `wait` without end: a list that has not been read completely for long opens a task for staff.
- TADMS13a (review): pass `sentAt` of your own claim with every answer of a call. It is optional in `moveRequest`, and without it a late answer can meet a later claim or round with the same number of `attempt`.
- TADMS06a (review): the function reads `opening` more loosely than `managedSetting` (it ignores a wrong value of another platform). Ask `managedSetting('opening')` too.
- TADS (270c4ba64), by the chain session: after `registerManagedAccount` call `openLimit` in a commit under `lockSettings`, then `budgetShareChanged`. A connected account that a tenant closed is not counted yet when it connects another in the same month (TADSS13 mends it).
- TADMS00: `ads_slot_used` and `ads_slot_extra` throw (`23514`) for an id, parent, currency or zone of a wrong form. Pass null for what the platform did not say, never an empty text.
- TADMS00: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- TADMS00 (review): call the `ads_*` functions through `platformApi()`, each by itself. If two must share a transaction, keep the order of `docs/ARCHITECTURE.md`; `ads_slot_used` followed by a task in one transaction can deadlock with `deleteTenant`.
