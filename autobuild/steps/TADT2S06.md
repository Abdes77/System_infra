# TADT2S06 · The door

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1579, Q41.1509. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1579 Q41.1509`.

## Outcome

TikTok's ad create passes the door for a managed account with that tenant's own TikTok account, and only then. Everything else that names our Business
Center stays shut out.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.7 7` (the contract file: short names, gate, rules, what the plan settled)
- The report of TADT2S05, `Behaviours:` point 1; the lines "names that differ" in `docs/DECISIONS.md`
- `packages/server/src/advertising/transport/accounts.ts`: `MEMBERS`, `NamedRole`, `checkTenant`, `checkManager`, `MANAGER_CALLS`, `DISCOVERY_SHARED`;
  `packages/server/src/advertising/transport/reach.ts` whole; `packages/server/test/advertising/transport/{accounts,reach,requests}.test.ts`,
  `requests.ts`
- `packages/server/test/advertising/platforms/tiktok/attacks/door.json`;
  `packages/ads-wire-tiktok/test/fixtures/createAd/build-website-bc-auth-tt.json`

## Owns

- `packages/server/src/advertising/transport/{accounts,reach}.ts`
- `packages/server/test/advertising/transport/{accounts,reach,requests}.test.ts`, `packages/server/test/advertising/transport/requests.ts` (added
  samples)
- `packages/server/test/advertising/platforms/tiktok/door.test.ts`

## Do not change

- Every line of another platform; `transport/{index,managed,discovery,fake,page,request,platforms}.ts`; TADM's rows and samples
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Look first, build only what is missing.** For each entry: does the merged door hold it (TADHS16d, TADMS07b)? Then only its attack test is written.
  The report says entry by entry `held by <track>` or `built here`.
- Entry 1: `identity_authorized_bc_id` has the role **`manager`** and must equal the row's `parentExternalId` (`other_manager`), in connected and
  managed accounts. TikTok's `tiktok()` in `reach.ts` refuses every id of that role for a managed row, with **one** opening: method `POST`, path
  exactly `/open_api/v1.3/smart_plus/ad/create/`, the member stands in the **body** (`place: 'body'`), `vouched` is true, and it is the only id of
  role `manager` (no `bc_id` beside it). Nowhere in a query, on no other path, not with a path that only looks the same (`//`, another version, a
  trailing word, an encoded letter).
- Entry 2: `call_to_action_id` is an `object`: a portfolio that is not in `objects.ids` is `other_object`.
- Entry 3, the closed ways: `/bc/`, `/oauth2/`, `/user/` and **`/identity/get/`** for a managed row, whatever `objects` and `owned` say and whatever
  kind is asked (contract section 4, isolation 1: TADMS07b builds it; if it is not there, build it). Connected rows and `sendDiscovery` list their own
  identities as before.
- TADM's row of `sendManager` for `/identity/get/` still passes with its sample after the role changed, and is refused in each swapped form. If its
  test needs another expectation, stop: `STATUS: BLOCKED`.
- **Every request of Q41.1579 point 3** in one table in `door.test.ts`: built by the real wire, sent through both `checkAccount` and `staysInAccount`,
  managed and connected, with the right `objects`, with each id left out of `objects`, with each id swapped for T2's.
- An entry changes nothing for Google, Meta, Microsoft and LinkedIn: their samples run unchanged.

## Done when

- `cases --step TADT2S06` passes: every case of `attacks/door.json`
- `door.test.ts`: the table above over every operation of the wire, `tiktokAds` included; for each entry one test that fails when the entry is taken
  out (planted by a copy of the table, not by editing the file)
- 2,000 generated requests to `/identity/get/` and to the ad create for a managed row (members in any order, twice, nested, as number, in query and
  body): the first never passes, the second only in the one form
- every older test of `transport/` passes unchanged
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok/door.test.ts
  packages/server/test/advertising/transport`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S06`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S06` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S06` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Entries:`, `Provides:`

## Out of scope

- Which identity belongs to whom (TADT2S12); a lead file (TADT2S16).

## Review

By an agent that did not see the work, on Opus at high effort. As a frozen contract. Read both files from the top, not the diff alone. Try: two
Business Centers, the right one in the query, `objects` with an empty list, `owned` true for a foreign id, a second member that ends in `bc_id`. Fable
review 1 reads the same two files again (TADT2S20). A reviewer does not run the full `pnpm verify` (contract section 1).
