# TADMS07c · A door for accounts no tenant looks after

- Mark: after TADH. It must be in `origin/main`, with its step TADHS16e, and `main` merged into this branch, before this step
  starts. Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1210, Q41.1261. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1210 Q41.1261`.

## Outcome

Our own jobs can read, stop and close an account under our manager when its tenant is closed, deleted or gone, and nothing else gets
through because no tenant stands behind the request.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.13 6.23 6.24
  6.26 8`
- with `req`: Q41.1210, Q41.1261
- `packages/server/src/advertising/transport/{index,connected,managed,accounts,reach,reduces,pacing}.ts` and their tests;
  `packages/server/test/advertising/transport/requests.ts` (a sample of every operation of the five wires)
- `packages/db/migrations/platform/4100_ads_pace.sql`: what `ads_pace_take` does with a null tenant
- the test that lets only `advertising/managed/` import `sendManager`

## Owns

- `packages/server/src/advertising/transport/own.ts`
- `packages/server/src/advertising/transport/{index,connected,managed,accounts,pacing}.ts` (the lines named below)
- `packages/server/test/advertising/transport/{own,managed,accounts,pacing}.test.ts`, the import test of `sendManager`
- `packages/server/test/advertising/managed/own-door.test.ts` (the attack case of this step)
- `packages/ads-wire-tiktok/src/account-of.ts`, `packages/ads-wire-tiktok/test/{account-of,transactions}.test.ts` (TADM-F34 only)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **`tenantId: null`** in `ManagerInput`, `Call` and `takeSlot`: the question for feature keys is not asked, everything else is, in
  its order: the platform is available, the stop that TADS registers (also right before the request leaves), the table, the
  credential, the app's window. `sendManager` takes null only for rows with `platform: true` in `MANAGER_CALLS`: the five lists of
  accounts, TikTok's list of trades, the closings of TikTok and LinkedIn; for any other row null is `wrong_account`.
- **`sendForSlot({ slot, hosts, request, accountOf, objects?, priority? })`**, `slot` = `{ id, platform, externalId,
  parentExternalId }`. It makes the row (`origin` `managed`, no connection) and calls the same functions in the same order as
  `sendWire` does for a managed row; no check is copied. `objects.owned` takes the ids alone. The tenant is null.
- **The account id has one form here**, the strictest of the three in the tree: digits, 1 to 30 (`managed/tasks.ts`). A slot takes
  any visible character (4121) and `transport/index.ts` letters too; an id beside this form is `wrong_account` before anything is
  built, with a test.
- **`own.ts`**: `mayOwn(platform, request)`, pure, reads the finished request alone, asked before everything else. True for: a read
  on the platform's list (account, campaigns, figures; at Google the search below one customer; at Microsoft campaigns by account,
  the three requests of a report, its download without a credential); `onlyReduces` of `reduces.ts`; at Meta a POST to the account
  itself whose body has `spend_cap` and no other member. Anything unknown, or with one member more, is false. The words of the
  caller are never asked.
- `wrong_account` without a tenant: one log line with our slot id and the platform, no call of `ads_alarm_note`; the caller puts the
  task.
- `sendForSlot` is exported for `advertising/managed/` only, by the test that guards `sendManager`.
- Lines in `docs/DECISIONS.md`: what changed in TADH's files, why no tenant's share is borrowed, and that it was reviewed as a
  contract.

## Done when

- `own.test.ts`: over **every** sample of `requests.ts` the list of those that pass is written out and compared; each change that is
  no removal, no pause and no cap is refused at all five platforms; `spend_cap` beside another member, twice, in the query; a status
  `active`
- `sendForSlot`: another account's id in address, body and header is refused, as for `sendWire`; our manager's own id too; platform
  stopped: nothing leaves; with every feature key gone it passes; the window counts, no tenant's share is written
- `sendManager` with null: passes for each marked row, `wrong_account` for each other; every older test of `transport/` passes
  unchanged
- `attacks --step TADMS07c` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/transport
  packages/server/test/advertising/managed/own-door.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS07c`, `pnpm
  kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS07c` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS07c --report` when your work is joined. Only when you are
  told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS07c` yourself, last, and copy its
  line `Verify: exit 0 in <s> s`

## Out of scope

- Who asks (TADMS09), which slot (TADMS05c), when (TADMS24b).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1; `account-of.ts` decides whose account a request is). As a frozen contract: find a request that raises, starts or makes
something and passes, and one that reaches another account than the slot's, or our manager itself. A reviewer does not run the full
`pnpm verify` (contract section 1).

## From steps that were built before

- The chain session, from TADH: what the door gives stands in autobuild/archive/TADH/reports/TADHS17.md, section "For the chain session"; the table to copy for a call through the door is packages/server/test/advertising/transport/door.test.ts. TADH-F8: `feature_off` as the answer to a pause means "not stopped" (a token that ran out, a plan without advertising). A stop pauses campaigns, ad sets or ads, never a Google keyword or a Microsoft insertion order.
- Replan of 25 December 2026: TADH is in `main` with `onlyReduces` (`transport/reduces.ts`) and `registerPlatformStop`, so this step runs right after TADMS07b and waits for nothing. It adds no row for a TikTok identity: the row of TADMS07b serves every kind a managed account can have (contract section 6, point 34).
- TADMS07b, open finding TADM-F34 (`grep TADM-F34 autobuild/FINDINGS.md`): repair it here. `accountOf` of TikTok's wire answers null for `GET /bc/industry/get/` and still throws when an account or a Business Center stands in it; the two comments that say "two paths" are corrected. Done when the list of trades, built by the real wire, passes `sendManager` without a target, one case each way in `account-of.test.ts`, and `the requests` in `transactions.test.ts` expects null for `listTrades`.
