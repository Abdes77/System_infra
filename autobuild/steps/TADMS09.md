# TADMS09 · The door to our manager

- Mark: after TADS, TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1210, Q41.1211. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1210 Q41.1211`.

## Outcome

Nothing reaches a platform under our manager but through one file, which builds its own context, proves whose account a request
names before it leaves, and says for every answer whether something may have happened.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.13 6.22 6.23
  6.24 6.26 7.extras 7.answers 8`
- with `req`: Q41.1210, Q41.1211
- `packages/server/src/advertising/transport/{index,accounts,fake}.ts`; `packages/server/src/advertising/core/{send,outcome}.ts`;
  `packages/server/src/advertising/accounts/rows.ts`
- `packages/server/test/advertising/managed/attacks/swapped-ids.json`
- TADS's `packages/server/test/advertising/door-imports.test.ts`

## Owns

- `packages/server/src/advertising/managed/{door,target}.ts`, `packages/server/src/advertising/managed/answers.ts` (the member `field`)
- `packages/server/test/advertising/managed/{door,target,manager-imports}.test.ts`
- `packages/server/src/advertising/managed/connect.ts` (one line: the registration for LinkedIn)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `askManager(env, name, input)` with the closed list of eleven names, `ManagedName` of `extras.ts` (TADMS06b): the seven of `WireManager` and the five operations of
  `ManagedExtras` (contract section 6, point 22) share `closeAccount`, and the one of the extras goes first; written out, never taken from the keys of the type. It builds `ctx` itself
  (Q41.1210). Its answers: `{ kind: 'ok', value }`, `{ kind: 'error', error }`, `{ kind: 'not_sent', reason, retryAfterMs }`, `{
  kind: 'lost', code }` and `{ kind: 'refused', why }` when building threw: with TADS's table in `core/outcome.ts`, not one of its
  own.
- **`mayUse(platform, name)` is asked first**: false is `not_sent`, `not_available`. It speaks for the registration alone, so the door also looks
  whether the platform has a manager and the operation (`mayUse('amazon', 'createAccount')` is true), and it refuses a transfer or closing
  whose `targetOf(request)` is null. `managedExtrasOf(…).closeAccount` is never used without `mayUse`.
- **LinkedIn's `targetOf` is registered here**, because no other track does and the closing on day 35 (contract section 6, point 24) would be
  `not_available` for ever: in `target.ts`, the `{id}` of `POST /rest/adAccounts/{id}`, null for every other request; `connectAdsTasks()`
  registers it, once per process. It has no other member. TikTok's comes from TADT2.
- The answer type and the three tables of what an answer means are `answers.ts` (TADMS14a), used unchanged but for one member:
  `refused` also says in `field` which member of the input the build refused, where the wire names it, else null (TADMS14 needs
  it). A test over all of TADS's outcomes shows that the two never disagree on `lost` and on `outcome` `unknown`.
- `sendManager` gets `target` for every call that names something beside our manager (contract section 6, point 13): the account
  with `owned` = `ownAccount` for balance, room, transfer, list of transfers, closing and the list of linked TikTok
  accounts; the Page or organisation with `owned` = "this
  request's identity" for `requestIdentity`, `identityState` and LinkedIn's `createAccount`. Which names want one is a table in
  `target.ts`.
- **Without a tenant** (contract section 6, point 26): `env` may say so for `findAccounts`, `listTrades` and `closeAccount`; the
  last one gets as `target` the slot that `ads_watch_next` handed out, with `owned` = "it is this one". At Google, Meta and
  Microsoft nobody registers a `targetOf`, so `closeAccount` is `not_available` there and nothing is sent: people close these. The rows that take a null tenant are marked
  `noTenant: true` in `MANAGER_CALLS`.
- `askSlot(slot, name, input)`: the only caller of `sendForSlot`. Closed list: `getAccount`, `listObjects`, `readFigures`,
  `submitReport`, `pollReport`, `downloadReport`, `setStatus` (only `removed` or `paused`, only a campaign that `listObjects`
  named in this run), `setAccountCap` (only `moreMinor` 0, never at Google or Microsoft, whatever the kernel's `hardLimit` says: contract section 6, point 23). **`moreMinor` 0 alone is not enough** (TADM-F36): the door cannot
  measure a cap, so `spentMinor` is never the caller's: it is the one of the `getAccount` that this run read through
  `sendForSlot` for the same slot; no such reading, no cap. A pause, a removal and `pollReport` need `objects`. It builds `ctx`
  from the slot; anything else is a `TypeError` before a build.
- `noteRate` with the **manager's id**, never null. For `askSlot` with the account's own id.
- `target.ts`: `ownAccount(db, accountId, name)` by Q41.1211: our id, this tenant, managed, the platform, a slot with the same
  external id; what a closed account still allows. It is asked before the build; `targetOf(request)` after it; the answer's account
  last.
- A refusal sends nothing and raises `wrong_account` once (the door of TADH counts its own: not twice). Without a tenant the
  door leaves only a log line: the caller puts the task `alarm_wrong_account`.
- `manager-imports.test.ts` reads every source file: only `door.ts` imports `sendManager` and `sendForSlot`; `askManager` and
  `askSlot` are imported below `managed/` only.

## Done when

- `door.test.ts`: every name, every outcome, a `TypeError` with and without cause, a rate answer
- `target.test.ts`: for each of the five operations of Q41.1211 and for `listLinkedIdentities` the id swapped in the input, in the
  built request and in the answer; a closed account; a slot without a tenant after `force`; for **each** call that needs a `target`
  one test: right, missing, another tenant's
- `a platform that cannot say whose account it is sends nothing`: no extras, no `targetOf`, a `targetOf` that answers null, a platform without
  a manager; LinkedIn's closing goes after `connectAdsTasks()` alone, for the slot's own id only
- `askSlot`: each name; `active`, a cap with `moreMinor` 1, a cap whose `spentMinor` is above the one read, or without a reading
  in this run, or with that of another slot, a campaign nobody listed, a name beside the list: nothing is sent
- `attacks --step TADMS09` passes; the simulator's count of requests is 0 in every refusal
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/door.test.ts packages/server/test/advertising/managed/target.test.ts
  packages/server/test/advertising/managed/manager-imports.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS09`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS09`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS09` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- TADH's table (TADMS07b).

## Review

By an agent that did not see the work, on Opus at high effort. Reach another tenant's account by any input, any answer, any order of
a closing and a call. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- The chain session, from TADH: what the door gives stands in autobuild/archive/TADH/reports/TADHS17.md, section "For the chain session"; the table to copy for a call through the door is packages/server/test/advertising/transport/door.test.ts. TADH-F8: `feature_off` as the answer to a pause means "not stopped" (a token that ran out, a plan without advertising). A stop pauses campaigns, ad sets or ads, never a Google keyword or a Microsoft insertion order.
