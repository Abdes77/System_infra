# TADMS14 · Creating once

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1223. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1223`.

## Outcome

An account is asked for once per round, after looking whether it is there, under a claim that tests every reason again; whatever the
answer, the request says truthfully whether something may exist.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.2 6.3 6.16
  6.17 6.20 6.39 7.answers 8`
- with `req`: Q41.1223, Q41.1220
- `packages/server/src/advertising/managed/{facts,choose,request,door,details,job}.ts`
- `packages/server/src/advertising/changes/claim.ts` (TADS: order of locks, `view`),
  `packages/server/src/advertising/accounts/managed.ts`

## Owns

- `packages/server/src/advertising/managed/create.ts`, `packages/server/src/advertising/managed/job.ts`
- `packages/server/test/advertising/managed/{create,create-kill,lock-order}.test.ts`
- `packages/server/src/advertising/managed/answers.ts`, `packages/server/test/advertising/managed/answers.test.ts` (one line, below)
- `packages/server/src/advertising/managed/details.ts`, `packages/server/test/advertising/managed/details.test.ts` (one function, below)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Look, claim, call, record, as Q41.1223 says; the order of the record: contract section 6, point 2.
- The claim takes the locks in the order of the spec and tests **every** reason and `mayStillSend` again, then the place, then
  `sending` with `claimColumns` (contract section 6, point 17). Nothing is sent with less than 17 seconds left in the run.
- `ads_slot_used` gets the parent's id (at Microsoft filled in by a second call), currency and zone: the look at closed accounts
  needs them when no tenant row is left (contract section 6, point 24).
- The table of errors is `afterCreate` of `answers.ts` (TADMS14a), whose lines are tested there; here one test per result (each
  state, reason and task) through the simulator. `ads_slot_free` only in the cases of the last paragraph of Q41.1223.
- **A build that refuses for a reason that is not the customer's data** (our manager's id, a billing id, the marker, a bug;
  ruled 25 December 2026) is our mistake: `waiting`, `mistake`, task `our_mistake`, `why` in the request's `error`; never
  `refused`, never `barred_at`, never `platform_not_possible`. The customer's are `country`, `currency`, `timeZone` and
  `advertiser.*` in `field` of the answer (TADMS09); everything else, null too, is ours. One line of `afterCreate`; a line for
  `docs/DECISIONS.md`, because it departs from the letter of Q41.1223.
- **The billing ids of `createAccount`** come from our own configuration alone (the row of our manager), never from a value of the
  tenant (TADF2-door-3, low, isolation).
- The name is `accountName(legalName, marker)` of `account-name.ts` (TADMS26b), the same that staff are told to type; null: nothing is sent.
  The legal name it was made from is stored as `advertiser.legalName`, which the staff's list reads.
- **Data that changed while the request was `sending` or `unknown`:** when it becomes `made`, what was sent (`advertiser`) is compared with the
  data of that moment; when they differ, the task `details_changed` with the account and the names of the members, after the commit. One
  function in `details.ts`, beside `followDetails`; TADMS15b uses it too.
- Between claim and record throws at a seam stand for a killed process (the real kills are TADMS29a).

## Done when

- `an unpaid account is never created` (contract section 6, point 39; through the runner): the stage becomes `restricted` between
  the look and the claim: nothing is sent, the request waits
- `create.test.ts`: every result of `afterCreate`; a build refused for the country and one for our manager's id: only the first
  bars the platform; a tenant whose every member holds a billing id: none of them is in the request; one hit is adopted instead
  of created; Microsoft's id read back; a budget currency changed meanwhile; an id that another slot has; the name
  at the simulator is the one `tasks.list` gives; the data changed between claim and record: `details_changed`, and none when they did not
- `create-kill.test.ts`: a stop at each point and two workers at once: the simulator holds one account with the marker
- `lock-order.test.ts`: two claims and a claim of TADS at once never deadlock, 50 rounds; the order is read from the statements
- `attacks --step TADMS14` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/create.test.ts packages/server/test/advertising/managed/create-kill.test.ts
  packages/server/test/advertising/managed/lock-order.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS14`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS14`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS14` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Reading back a doubt (TADMS15b).

## Review

By an agent that did not see the work, on Opus at high effort. Find an order of two workers, a kill and a late answer that ends with
two accounts or with an account nobody knows. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS13a: a request that holds an `external_id` cannot be sent, and no move changes or clears that id. After `unclear` with an id in the row, the answer `again` must adopt that account, or first clear the id in its own write.
- TADMS04: `ads_slot_take` answers `shut` without writing anything (nobody queues at a closed platform) and refuses any isolation level but read committed; `ads_slot_used` is also false when the tenant has no place or its place holds another account id.
- TADMS13a (review): pass `sentAt` of your own claim with every answer of a call. It is optional in `moveRequest`, and without it a late answer can meet a later claim or round with the same number of `attempt`.
- TADMS13a (review): a request that goes `waiting` (`slot`) to `ready` and back gets a new `reason_since` each time, so the 24 hours of Q41.1217 (passed over) would never end. Try the slot again without leaving `waiting`.
- TADMS11a: `sentAdvertiser` returns our own trade key; whoever calls `createAccount` replaces it with the platform's value.
- TADMS13b (review): `mayStillSend` false means "not now". Test the reasons of Q41.1220 first and give the request its reason; end it (`left`) only when `accountsToOpen` names it in `leave`. Otherwise a request that was asked for is lost while its platform is shut.
- TADMS00: `ads_slot_used` and `ads_slot_extra` throw (`23514`) for an id, parent, currency or zone of a wrong form. Pass null for what the platform did not say, never an empty text.
- TADMS00: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- TADMS00 (review): call the `ads_*` functions through `platformApi()`, each by itself. If two must share a transaction, keep the order of `docs/ARCHITECTURE.md`; `ads_slot_used` followed by a task in one transaction can deadlock with `deleteTenant`.
- TADMS14a: `waitMs` null with `unknown` means the times of `nextLookAt`, 0 look now. A move after `not_sent` or `refused` takes `unsent: true`; the kind of the answer says it, not the table. After `platform_not_possible` ask `accountsToOpen` again. `open_by_hand` is a task without a tenant.
