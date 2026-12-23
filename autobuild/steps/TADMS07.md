# TADMS07 · What TikTok's wire lacks

- Mark: after TADT. It must be in `origin/main`, and `main` merged into this branch, before this step starts. Read the lines "TADM:
  names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1212. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1212`.

## Outcome

TikTok's list of transfers, the room for a transfer, the closing of an account, the list of trades and the list of linked TikTok
accounts can be built and read by the wire package, and of every request that moves money or closes an account it can be told whose
account it names.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.14 6.22
  7.extras 8`
- docs/research/advertising-managed-tiktok.md (TADMS01a); docs/research/advertising-wire-tiktok.md, "Paths this package does not
  have"
- with `req`: Q41.1206, Q41.1212
- `packages/ads-wire-tiktok/src/{manager,identities,bc-accounts,answer,operation,request,paging,cursor,amount,notes,index}.ts`;
  `packages/ads-wire-tiktok/test/{manager.test.ts,support.ts,conformance.test.ts}` and one fixture folder of the manager

## Owns

- `packages/ads-wire-tiktok/src/transactions.ts`; added lines in `packages/ads-wire-tiktok/src/{index,notes}.ts`;
  `packages/ads-wire-tiktok/src/identities.ts` (its reader exported, no other change)
- `packages/ads-wire-tiktok/test/transactions.test.ts`, `packages/ads-wire-tiktok/test/fixtures/`,
  `packages/ads-wire-tiktok/test/{conformance,members}.test.ts` (added lines)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `managedExtras` with the members of Q41.1206 and the rules of Q41.1212; the type is written out here, because a wire imports
  nothing of the server. `wire.ts` and `wire` do not change.
- Fixtures first, each with page and date, from TADMS01a. `WIRE_NOTES` get `confirmed: false` for what it marks so.
- Every entry of the list that moved the balance is passed on, with `transfer: true` only for the types TADMS01a calls a transfer
  and `transfer: false` for every other and unknown type (contract section 6, point 14; Q41.1206 lacks the member): so nothing
  disappears and nothing unclear is matched. Types that move no balance (a bill, a tax line that is part of another entry) are left
  out by name.
- A page shorter than announced is an error (`answer_incomplete`), as in `findAccounts`: a list that ends early proves nothing.
- `listLinkedIdentities` (contract section 6, point 22): `GET /open_api/v1.3/identity/get/` with `advertiser_id` = the `accountId`
  of the input, `identity_type` `BC_AUTH_TT` and nothing else, `identity_authorized_bc_id` = `ctx.managerId`, refused when that is
  null. It reads a row by the rules of `listIdentities` (`identities.ts`: share the reader, copy nothing); a row of another kind or
  of another Business Center is left out. `identities.ts` answers as before; its fixtures serve here too. `listIdentities` is not
  used for this.
- TADT2 adds lines to `index.ts` and `notes.ts` of this package after us: add ours as lines of their own, reorder nothing. TADH may
  have taken the row or the entry of `DISCOVERY_SHARED` for `/identity/get/` in its last step; that is TADMS07b's to see, nothing
  here depends on it.
- `targetOf`: the one account in the query, the body or the filter; two ids, or none where one belongs, is null.

## Done when

- `transactions.test.ts`: each operation built, answered and refused from fixtures; `failed_infos` with `code` 0 is a refusal; tax
  in both amounts; times in the zone of the answer; two pages; the list of linked accounts with another kind and another Business
  Center in it; an unknown type; amounts without loss of digits; `targetOf` of every request of the package
- `pnpm test packages/ads-wire-tiktok` and `contract` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadt`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/ads-wire-tiktok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS07`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS07` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Not confirmed:`

## Out of scope

- The four rows of `MANAGER_CALLS` (TADMS07b); registering the extras (TADT2).

## Review

By an agent that did not see the work, on Opus at high effort. Change one id, one sign and one page in the fixtures and see whether
the reader notices. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS01a: `docs/research/advertising-managed-tiktok.md` says which transaction types count as transfers and what TikTok does not say; its open points stay open in `Not confirmed:`.
- TADMS01a (review): build the fixtures from docs/research/advertising-managed-tiktok.md as it stands now, and give each rule there a refusing case: an amount below 0 under `POSITIVE`; `OTHER` on an unknown transaction type; a missing `timezone`; an id in neither list of the closing answer; a range over 363 days.
- TADMS01a (review): the balance page also gives `max_transferable_amount.cash_amount` ("from the ad account to the Business Center") in the same answer. Q41.1212 settles `transferable_amount`; the lower of the two would be the stricter limit.
