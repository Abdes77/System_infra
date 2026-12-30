# TADMS23a · Leaving

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1250, Q41.1251, Q41.1252. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1250 Q41.1251
  Q41.1252`.

## Outcome

When a customer leaves, its account is paused, settled, emptied and closed in this order and in the platform's own way, and a
customer that comes back gets a new one.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.3 6.5 6.10
  6.17 6.23 6.27 6.28 6.39 8`
- with `req`: Q41.1250 to Q41.1252, Q41.1220
- `packages/server/src/advertising/managed/{request,job,deposit-back,door,identity-store,tasks}.ts`
- `packages/server/src/advertising/accounts/{life,routes,disconnect}.ts`, `packages/server/src/advertising/core/state.ts`

## Owns

- `packages/server/src/advertising/managed/leave.ts`, `packages/server/src/advertising/managed/{job,index}.ts`
- `packages/server/test/advertising/managed/leave.test.ts`
- `packages/server/src/advertising/managed/request.ts` (one function each that notes, under the lock of the request, that step (4) began and when a closing was first sent; within one leaving neither is moved once it stands, a cancelled leaving clears `close_tried_since`)
- `packages/server/src/advertising/managed/deposit-store.ts` (one function that notes `closed_at` of the balance row; closing a TikTok account calls it)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `leaveManaged(db, actor, { platform | null, cause })`; the order, the conditions, the times and `mayCancel` are `leave-rules.ts`
  (TADMS06b, part TADMS23c), used unchanged; here the facts are read and the step is done; the job goes on where it was.
- **What the facts must say:**
  - `paused.at` is when the last pause was confirmed, never the time of a later read; `lastChange` is a change of a campaign, no closing.
  - `account.usable` is null from the moment a closing is sent until its result is known. After a certain refusal for an account that is not
    usable it stays null until the next day's try: not usable alone would count as closed.
  - A `task` in an answer is put, and `byHandTask` is then true for the rest of this leaving, also after staff ended it. It is one fact for two
    reasons: a task put for a campaign does not count for the closing, so that ten days of refused closings put it again.
  - `leadsAskedAt` has no column; the job keeps it in its own payload.
  - The structure is read anew right before `end`: up to 13 days may lie between the removal and the end.
- **At TikTok leaving goes on** after ten days of closings that failed, with `close_by_hand` put, though the account is still usable; the look at
  closed accounts closes it on day 30 (contract section 6, point 24). `by_hand` of `afterClose`: the task at once, and it is not sent again.
- Closing the row follows contract section 6, point 3: `routeClaims` before the closing commit, `releaseRoutes` after it; the
  account's own route stays. When TADI is in `main`, its `beforeClose` is asked first, for at most an hour.
- **Step (4) begins with the removal** (contract section 6, point 23): `proposeChanges` with `set_status` `removed`, basis `runner`,
  for each campaign of the account that is not removed, whoever made it. TADS's claim lets lowering changes pass while the tenant is
  stopped; when `main` does not take this basis there, the smallest addition in TADS's file, named under `Also changed:`. Done when
  a complete structure read after the last change shows none that is not `removed`. `close_sent_at` is set before the first removal,
  also when there is nothing to remove: from then on nothing is cancelled. A campaign that cannot be removed for 10 days: the task `close_by_hand`, and leaving goes on,
  because the daily look tries again.
- Then the platform's own way by `closes`: TikTok `api`; LinkedIn `later` (TADMS24b); Meta's cap is set by TADMS24b too, right after
  closing, because TADS takes no cap for a stopped account. `ads_slot_free` sets `closed_at`, and from there the platform's job
  looks. It is called after the row `closed` is committed, never before (contract section 6, point 28).
- `set_account_cap`, which TADS renews daily, is not proposed for an account that leaves: a test runs `advertising.end-days` between
  steps (1) and (5).
- `close_tried_since` and `close_sent_at` say what was tried and whether step (4) has begun. A lost answer to `closeAccount`:
  `getAccount`, never a second closing blindly. A request that ends without an account gives its Page back in the same transaction.
- Coming back: Q41.1252, `barred_at`, and a `wantAccount` that waits for `left`.

## Done when

- `an unpaid customer's leaving goes to its end` (contract section 6, point 39; through the runner): at each platform, `shut` from
  before step (1): paused, settled, emptied, removed, closed, the Page back
- `leave.test.ts`: each platform's way; at every platform no row says `closed` while a campaign is only paused; a campaign made at
  the platform during leaving is removed too; each step held up by its condition; a leaving cancelled before and after step 4;
  TikTok refuses with each of its five reasons, for ten days, and for certain while the account
  is only suspended; a campaign made in the last minute before `end`; the Page goes back in every end; a stop between the row and the slot is put right
  by the next run; `removed twice on one day`: a removal that failed, or a campaign that came back, is sent again the same day
  (contract section 6, point 32); a round after the leaving
- `attacks --step TADMS23a` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/leave.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS23a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS23a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS23a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `tenants.close`, deletion, `force` (TADMS23b).

## Review

By an agent that did not see the work, on Opus at high effort. Close an account with money in it, with a running campaign, or one
that already belongs to a new round. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS13a: for a request in `unclear` the `external_id` may be another tenant's account (case M5-1). Close only an account that has a row of this tenant.
- TADMS13a (review): a request that was `made`, then given up (`refused`) and is `leaving` goes back to `made` when a wish cancels the leaving, with an account that was not usable. Decide whether such a leaving is cancelled or the wish waits for `left`.
- The chain session, from TADH: what the door gives stands in autobuild/archive/TADH/reports/TADHS17.md, section "For the chain session"; the table to copy for a call through the door is packages/server/test/advertising/transport/door.test.ts. TADH-F8: `feature_off` as the answer to a pause means "not stopped" (a token that ran out, a plan without advertising). A stop pauses campaigns, ad sets or ads, never a Google keyword or a Microsoft insertion order.
- TADMS14a: `by_hand` of `afterClose` is only what can never work through the interface; that ten days of `again` end in `close_by_hand` is counted here (`close_tried_since`). After `conflict` or `notFound`: `getAccount`.
- TADMS06c (review): this step closes the first account: it writes `closed_at` of the balance row. Without it `blindSince` counts no word of staff and no failed look, and what TikTok keeps is never written off.
- TADMS06c (review): `money.depositEnded` is the last `endedAt` of the rows whose cause is not `loss`, as `leftAtMostOf` has it; else a write-off would ask for one more reading. After `end` the job of leaving sends nothing: LinkedIn's `do: 'close'` on day 35 is sent by TADMS24b alone.
