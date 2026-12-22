# TADSS10a · Whose object

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1108. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1108`

## Outcome

One function answers whether every platform id a request would name belongs to this tenant and this account, from our rows alone.
TADSS10b gives it to the door.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/tenant/4113_ads_objects.sql, platform/4119_ads_routes.sql
- packages/server/src/advertising/accounts/{rows,routes}.ts
- docs/design/part-41.md lines 938 to 942
- for the forms of ids: `git show origin/claude/final-build-tadh:packages/server/src/advertising/transport/accounts.ts` lines 1 to
  120, read only; do not copy from it
- packages/server/test/advertising/attacks/{cases.ts,foreign-ids.json}

## Owns

- packages/server/src/advertising/core/owned.ts
- packages/server/test/advertising/owned.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `makeOwned(input: { sameId?(a, b): boolean; earlier?: readonly string[] })` gives `owned(db, accountId, ids): Promise<boolean>`,
  the shape the door asks for. True only when **every** id is known: a row of `ads_objects` of that tenant and account (any status,
  also `removed`), the account's `identity_id`, a route of kind `page` or `form` whose tenant **and** account are these, a row of
  `ads_assets` of that account, or an id in `earlier` (what the same change got back in an earlier step).
- The default `sameId` is equal text. A given one is asked only against candidates of the same account; to find candidates for
  Google's `<campaign>~<budget>~<kind>` the rows of kind `campaign` are read when an id has no exact match.
- An empty list answers true and is logged nowhere: the door alone decides when an empty list is allowed (Meta's `/search` and
  `/me`). More than 200 ids, an empty text, or a text over 500 characters: false.
- One read transaction; at most one statement per table; `ads_route_find` only for ids nothing else explains.
- `noteAsset(tx, { accountId, kind, key, platformId, label, state, now })` writes `ads_assets`; the account must be the tenant's.
  `assetKey(kind, description)`: kind and SHA-256 of `canonicalJson` (`@erp/workflow/canonical`).

## Done when

- `owned.test.ts`: each source of a yes; the same id at tenant B, at another account of A, and mixed in as one of ten: no; a removed
  object; Google's form with another budget and with another campaign; an id of `earlier`; a route of the tenant with another
  account
- `noteAsset` twice keeps one row; another tenant's account is refused
- the attack cases of group `foreign-ids` that need no platform are run; `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/owned.test.ts` passes, and so do the other commands
  of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS10a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Calling the door (TADSS10b); finding places and uploads (TADSS09b).

## Review

By an agent that did not see the work, on Opus at high effort. Isolation of object ids: look for a yes that rests on the caller's
word. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10a | second look at `owned` (whose object a request names) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10a'` |
```
