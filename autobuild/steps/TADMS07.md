# TADMS07 · What TikTok's wire lacks

- Mark: after TADT. It must be in `origin/main`, and `main` merged into this branch, before this step starts. Read the lines "TADM:
  names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1212. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1212`.
- Beside: one at a time of TADMS01, TADMS06b, TADMS11b, TADMS12b, TADMS08a, TADMS08b, TADMS09a, TADMS10, TADMS10r, TADMS13c,
  TADMS14, TADMS15b, TADMS15c, TADMS16a, TADMS16b, TADMS17, TADMS17r, TADMS18c, TADMS19a, TADMS19b, TADMS20c, TADMS21, TADMS22,
  TADMS22r, TADMS23a, TADMS23b, TADMS24, TADMS26, TADMS27, TADMS28, TADMS29a, TADMS29b, TADMS30a, TADMS30b, TADMS25.

## Outcome

TikTok's list of transfers, the room for a transfer, the closing of an account and the list of trades can be built and read by the
wire package, and of every request that moves money or closes an account it can be told whose account it names.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- docs/research/advertising-managed-tiktok.md (TADMS01a); docs/research/advertising-wire-tiktok.md, "Paths this package does not
  have"
- with `req`: Q41.1206, Q41.1212
- `packages/ads-wire-tiktok/src/{manager,bc-accounts,answer,operation,request,paging,cursor,amount,notes,index}.ts`;
  `packages/ads-wire-tiktok/test/{manager.test.ts,support.ts,conformance.test.ts}` and one fixture folder of the manager

## Owns

- `packages/ads-wire-tiktok/src/transactions.ts`; added lines in `packages/ads-wire-tiktok/src/{index,notes}.ts`
- `packages/ads-wire-tiktok/test/transactions.test.ts`, `packages/ads-wire-tiktok/test/fixtures/`,
  `packages/ads-wire-tiktok/test/{conformance,members}.test.ts` (added lines)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `managedExtras` with the members of Q41.1206 and the rules of Q41.1212; the type is written out here, because a wire imports
  nothing of the server. `wire.ts` and `wire` do not change.
- Fixtures first, each with page and date, from TADMS01a. `WIRE_NOTES` get `confirmed: false` for what it marks so.
- A transaction type that TADMS01a does not call a transfer is left out of `listTransfers`; an unknown type is passed on as an entry
  of its account only when its amount moved the balance, so that nothing disappears: the server writes it as `outside`.
- A page shorter than announced is an error (`answer_incomplete`), as in `findAccounts`: a list that ends early proves nothing.
- `targetOf`: the one account in the body or filter; two ids, or none where one belongs, is null.

## Done when

- `transactions.test.ts`: each operation built, answered and refused from fixtures; `failed_infos` with `code` 0 is a refusal; tax
  in both amounts; times in the zone of the answer; two pages; amounts without loss of digits; `targetOf` of every request of the
  package
- `pnpm test packages/ads-wire-tiktok` and `contract` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadt`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/ads-wire-tiktok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS07`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS07` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Not confirmed:`

## Out of scope

- The three rows of `MANAGER_CALLS` (TADMS09b); registering the extras (TADT2).

## Review

By an agent that did not see the work, on Opus at high effort. Change one id, one sign and one page in the fixtures and see whether
the reader notices. A reviewer does not run the full `pnpm verify` (contract section 1).
